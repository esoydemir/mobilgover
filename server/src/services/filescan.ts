import { open, stat } from 'node:fs/promises';
import { connect } from 'node:net';
import { join } from 'node:path';
import type { Db, Tx } from '../db/pool';
import { AppError, conflict, forbidden, invalid, notFound } from '../domain/errors';
import { sha256Hex, type EvidenceStore } from '../storage/local';
import { appendAudit } from './audit';
import type { Principal } from '../domain/permissions';

/*
 * One server rule for every uploaded file: nobody opens it, downloads it, has it read by OCR or decides on it until a scan
 * engine inside the installation has said "clean" about exactly these bytes. No answer is not a clean answer: an engine that is
 * missing, unreachable or silent leaves the file waiting.
 */

export type ScanProblem = 'not_configured' | 'unreachable' | 'timeout' | 'no_result' | 'file_missing' | 'digest_mismatch'
  | 'signature_not_loaded' | 'signature_old' | 'signature_unknown' | 'probe_failed';
export type ScanState = { status: 'pending' | 'clean' | 'blocked'; problem: ScanProblem | null; attempts: number; queuedAt: string | null;
  scannedAt: string | null; finding: string | null; engine: string | null; signatureVersion: string | null; signatureDate: string | null;
  /** For a closed file: why, who can act, whether trying again helps. */
  message: string | null };
export type EngineInfo = { engine: string; signatureVersion: string | null; signatureDate: string | null };
export type Verdict = { clean: true } | { clean: false; finding: string };

export interface Scanner {
  /** Throws ScanError when the engine cannot answer or has no signature data loaded. */
  info(): Promise<EngineInfo>;
  /** Resolves only with a definite verdict; everything else throws ScanError. */
  scan(bytes: Buffer): Promise<Verdict>;
  /** Asks the engine to load the signature data it has on disk. */
  reload?(): Promise<void>;
}

/** The signature data the updater has put on disk, which is not necessarily what the engine has loaded. */
export type Downloaded = { version: number; builtAt: string | null; downloadedAt: string };

/** Reads the 512-byte header of the daily signature database ("ClamAV-VDB:build time:version:…"). Null: nothing readable there. */
export async function readDownloaded(dir: string): Promise<Downloaded | null> {
  let newest: Downloaded | null = null;
  for (const name of ['daily.cvd', 'daily.cld']) {
    try {
      const path = join(dir, name), file = await open(path, 'r');
      try {
        const head = Buffer.alloc(512); await file.read(head, 0, 512, 0);
        const [magic, built, version] = head.toString('latin1').split(':');
        if (magic !== 'ClamAV-VDB' || !/^\d+$/.test(version ?? '')) continue;
        // "29 Nov 2026 06-25 +0000"
        const at = new Date((built ?? '').replace(/ (\d{2})-(\d{2}) /, ' $1:$2 '));
        if (!newest || Number(version) > newest.version) newest = { version: Number(version), builtAt: Number.isNaN(at.getTime()) ? null : at.toISOString(), downloadedAt: (await stat(path)).mtime.toISOString() };
      } finally { await file.close(); }
    } catch { /* this form of the file is not there */ }
  }
  return newest;
}

/** The policy an installation's configuration describes. */
export const installedPolicy = (c: { dir: string | null; maxAgeDays: number }): ScanPolicy =>
  ({ downloaded: c.dir ? () => readDownloaded(c.dir!) : undefined, maxSignatureAgeDays: c.maxAgeDays, probe: true });

/**
 * What has to be true before the engine's "clean" is believed. The defaults check nothing beyond the engine answering;
 * an installation sets them from its configuration.
 */
export type ScanPolicy = {
  /** Reads what the updater downloaded; absent: the installation cannot see it. */
  downloaded?: () => Promise<Downloaded | null>;
  /** Loaded signature data older than this closes the gate; 0 = no limit. */
  maxSignatureAgeDays?: number;
  /** Scan the harmless industry test string and require a finding. */
  probe?: boolean;
  /** How long the updater's own notification gets before the application asks for a reload. */
  reloadGraceMs?: number;
  reloadCooldownMs?: number;
  now?: () => number;
};

// The standard harmless antivirus test string, assembled in memory only: it is never written to disk.
const PROBE = () => Buffer.from(['X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-', 'ANTIVIRUS-TEST-FILE!$H+H*'].join(''), 'latin1');

export type Readiness = {
  ready: boolean; problem: ScanProblem | null; message: string | null;
  /** What the engine itself says it has loaded. */
  engine: string | null; signatureVersion: string | null; signatureDate: string | null;
  downloaded: Downloaded | null; signatureAgeDays: number | null; maxSignatureAgeDays: number;
  probe: { ok: boolean; at: string } | null; reload: { requests: number; lastAt: string } | null; checkedAt: string;
};
export class ScanError extends Error {
  constructor(readonly problem: 'unreachable' | 'timeout' | 'no_result', message: string) { super(message); }
}

/** ClamAV's daemon protocol (clamd, TCP). Bytes go to the engine on the private network and nowhere else. */
export class ClamdScanner implements Scanner {
  constructor(readonly host: string, readonly port: number, readonly timeoutMs = 60_000) {}

  private talk(send: (write: (b: Buffer | string) => void) => void, timeoutMs: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const socket = connect({ host: this.host, port: this.port });
      const parts: Buffer[] = []; let done = false, connected = false;
      const end = (e: ScanError | null, answer = '') => { if (done) return; done = true; clearTimeout(timer); socket.destroy(); if (e) reject(e); else resolve(answer); };
      // Never having connected (a stopped service often just stays silent) is "unreachable", not a slow answer.
      const timer = setTimeout(() => end(connected ? new ScanError('timeout', 'Tarama motoru zamanında yanıt vermedi.') : new ScanError('unreachable', 'Tarama motoruna ulaşılamıyor (bağlantı kurulamadı).')), timeoutMs);
      socket.on('connect', () => { connected = true; send(b => { socket.write(b); }); });
      socket.on('data', d => { parts.push(d); const all = Buffer.concat(parts); const z = all.indexOf(0); if (z >= 0) end(null, all.subarray(0, z).toString('utf8')); });
      // A connection that closes without the terminating byte gave no result, whatever it sent.
      socket.on('end', () => end(new ScanError('no_result', 'Tarama motoru yanıtı yarıda kesti.')));
      socket.on('error', e => end(new ScanError('unreachable', `Tarama motoruna ulaşılamıyor (${(e as NodeJS.ErrnoException).code ?? 'bağlantı hatası'}).`)));
    });
  }

  async info(): Promise<EngineInfo> {
    const answer = await this.talk(w => w('zVERSION\0'), Math.min(this.timeoutMs, 5000));
    // "ClamAV 1.4.3/27800/Mon Nov 30 08:22:10 2026" — without the two signature parts no database is loaded.
    const m = /^(ClamAV [^/]+)\/(\d+)\/(.+)$/.exec(answer.trim());
    if (!m) throw new ScanError('no_result', 'Tarama motorunun imza verisi yüklü değil.');
    const date = new Date(`${m[3]!.trim()} UTC`);
    return { engine: m[1]!, signatureVersion: m[2]!, signatureDate: Number.isNaN(date.getTime()) ? null : date.toISOString() };
  }

  async reload() {
    const answer = (await this.talk(w => w('zRELOAD\0'), Math.min(this.timeoutMs, 5000))).trim();
    if (answer !== 'RELOADING') throw new ScanError('no_result', `Tarama motoru yeniden yüklemeyi kabul etmedi: ${answer.slice(0, 80) || 'boş yanıt'}`);
  }

  async scan(bytes: Buffer): Promise<Verdict> {
    const answer = (await this.talk(w => {
      w('zINSTREAM\0');
      for (let i = 0; i < bytes.length; i += 64 * 1024) {
        const chunk = bytes.subarray(i, i + 64 * 1024); const len = Buffer.alloc(4); len.writeUInt32BE(chunk.length); w(len); w(chunk);
      }
      w(Buffer.alloc(4));
    }, this.timeoutMs)).trim();
    if (answer === 'stream: OK') return { clean: true };
    const found = /^stream: (.+) FOUND$/.exec(answer);
    if (found) return { clean: false, finding: found[1]!.slice(0, 200) };
    throw new ScanError('no_result', `Tarama sonucu alınamadı: ${answer.slice(0, 120) || 'boş yanıt'}`);
  }
}

// ── The queue ──

/** Registers stored bytes for scanning. The same content is scanned once, however often it is sent. */
export async function enqueueScan(tx: Tx, sha256: string, storageKey: string) {
  await tx.query(`INSERT INTO file_scans (sha256, storage_key) VALUES ($1,$2) ON CONFLICT (sha256) DO NOTHING`, [sha256, storageKey]);
}

const COLUMNS = `sha256, status, last_problem, attempts, queued_at, scanned_at, finding, engine, signature_version, signature_date`;
const worded = (s: Omit<ScanState, 'message'>): ScanState => ({ ...s, message: s.status === 'clean' ? null : scanMessage(s) });
const view = (r: any): ScanState => worded({ status: r.status, problem: r.status === 'pending' ? r.last_problem : null, attempts: r.attempts, queuedAt: r.queued_at, scannedAt: r.scanned_at,
  finding: r.finding, engine: r.engine, signatureVersion: r.signature_version, signatureDate: r.signature_date });
const unqueued = () => worded({ status: 'pending', problem: null, attempts: 0, queuedAt: null, scannedAt: null, finding: null, engine: null, signatureVersion: null, signatureDate: null });

/** Scan states for lists; content without a record is waiting. */
export async function scanStates(tx: Tx, shas: (string | null | undefined)[]): Promise<(sha: string | null | undefined) => ScanState | null> {
  const wanted = [...new Set(shas.filter((s): s is string => !!s))];
  const rows = wanted.length ? (await tx.query(`SELECT ${COLUMNS} FROM file_scans WHERE sha256 = ANY($1::text[])`, [wanted])).rows : [];
  const by = new Map(rows.map(r => [r.sha256 as string, view(r)]));
  return sha => (sha ? by.get(sha) ?? unqueued() : null);
}

const WHY: Record<ScanProblem, string> = {
  not_configured: 'bu kurulumda tarama hizmeti tanımlı değil',
  unreachable: 'tarama hizmetine şu an ulaşılamıyor',
  timeout: 'tarama zaman aşımına uğradı',
  no_result: 'tarama motoru sonuç vermedi',
  file_missing: 'dosya saklama alanında bulunamadı',
  digest_mismatch: 'saklanan dosya kayıttaki özetle eşleşmiyor',
  signature_not_loaded: 'indirilen güncel imza verisi tarama motoruna henüz yüklenmedi',
  signature_old: 'tarama motorunun imza verisi izin verilenden eski',
  signature_unknown: 'imza verisinin sürümü ya da tarihi doğrulanamıyor',
  probe_failed: 'tarama motoru zararsız deneme örneğini tanıyamadı',
};

/** Why the file is closed, who can act and whether trying again helps — one wording for every screen. */
export function scanMessage(s: Pick<ScanState, 'status' | 'problem' | 'finding'>): string {
  if (s.status === 'blocked') return `Engellendi: güvenlik taraması bu dosyada zararlı içerik buldu (${s.finding}). Dosya açılamaz ve üzerinde karar verilemez. Yeniden deneme sonucu değiştirmez; yükleyen kişi temiz bir kopya göndermeli.`;
  const base = 'Tarama bekliyor: güvenlik taraması tamamlanmadan dosya açılamaz, indirilemez, okunamaz ve üzerinde karar verilemez.';
  if (!s.problem) return `${base} Tarama kendiliğinden yapılır; birkaç saniye sonra yeniden dene.`;
  if (s.problem === 'file_missing' || s.problem === 'digest_mismatch') return `${base} Neden: ${WHY[s.problem]}. Sistem yöneticisi saklama alanını denetlemeli; yeniden deneme tek başına çözmez.`;
  return `${base} Neden: ${WHY[s.problem]}. Dosya güvenle bekliyor; hizmet dönünce kendiliğinden taranır, “Yeniden dene” ile hemen de denenebilir. Sürerse sistem yöneticisi tarama hizmetini çalıştırmalı.`;
}

export const scanError = (s: ScanState) => new AppError(409, s.status === 'blocked' ? 'FILE_BLOCKED' : 'FILE_SCAN_PENDING', scanMessage(s),
  { scan: { status: s.status, problem: s.problem, finding: s.finding }, retry: s.status === 'pending' });

/** The gate. Call it wherever stored bytes are about to be used for anything. */
export async function assertClean(tx: Tx, sha256: string) {
  const s = (await scanStates(tx, [sha256]))(sha256)!;
  if (s.status !== 'clean') throw scanError(s);
  return s;
}

/** "Try now": brings a waiting file to the front of the queue. A verdict is never reopened. */
export async function retryScan(tx: Tx, sha256: string) {
  await tx.query(`UPDATE file_scans SET next_attempt_at = clock_timestamp() WHERE sha256 = $1 AND status = 'pending' AND next_attempt_at > clock_timestamp()`, [sha256]);
}

const LEASE_S = 120;
const backoffSeconds = (attempts: number) => Math.min(60, 5 * 2 ** Math.min(attempts, 4));

export class FileScans {
  private running: Promise<void> | null = null;
  private again = false;
  private timer: NodeJS.Timeout | null = null;

  private probed: { version: string; at: number; ok: boolean } | null = null;
  private reloading: { version: number; requests: number; lastAt: number } | null = null;
  private watchedAt = 0;

  /** `inline` makes an upload wait for its own scan; only automated tests use it. */
  constructor(private db: Db, private store: EvidenceStore, readonly scanner: Scanner | null, private log: (line: Record<string, unknown>) => void = () => {}, private inline = false,
    private policy: ScanPolicy = {}) {}

  /**
   * Is the engine's answer worth believing right now? It answers, the data it has loaded is the data that was downloaded,
   * that data is not older than the limit, and it recognises the test sample. A downloaded but unloaded update is
   * repaired here with the engine's own reload command, at a limited rate.
   */
  async readiness(): Promise<Readiness> {
    const now = this.policy.now?.() ?? Date.now(), max = this.policy.maxSignatureAgeDays ?? 0;
    const r: Readiness = { ready: false, problem: null, message: null, engine: null, signatureVersion: null, signatureDate: null, downloaded: null,
      signatureAgeDays: null, maxSignatureAgeDays: max, probe: null, reload: null, checkedAt: new Date(now).toISOString() };
    const no = (problem: ScanProblem, message: string): Readiness => ({ ...r, ready: false, problem, message: `${message} Yüklenen dosyalar beklemede kalır.` });
    if (!this.scanner) return { ...r, problem: 'not_configured', message: 'Tarama hizmeti tanımlı değil (SCANNER_ADDRESS boş). Yüklenen dosyalar beklemede kalır.' };
    r.downloaded = this.policy.downloaded ? await this.policy.downloaded().catch(() => null) : null;
    let info: EngineInfo;
    try { info = await this.scanner.info(); } catch (e) {
      const err = e instanceof ScanError ? e : new ScanError('no_result', 'Tarama motoru yanıt vermedi.');
      return no(err.problem, err.message);
    }
    Object.assign(r, info);
    r.signatureAgeDays = info.signatureDate ? Math.floor((now - Date.parse(info.signatureDate)) / 86_400_000) : null;
    if (this.policy.downloaded) {
      if (!r.downloaded) return no('signature_unknown', 'İndirilen imza verisi okunamıyor; motorun güncel veriyi yükleyip yüklemediği doğrulanamıyor.');
      if (!(Number(info.signatureVersion) >= r.downloaded.version)) {
        const tried = await this.askReload(r.downloaded, now);
        r.reload = tried ? { requests: tried.requests, lastAt: new Date(tried.lastAt).toISOString() } : null;
        // Without a reload method (the status command) the attempts are the running application's, not this reader's.
        const how = !this.scanner.reload ? 'Çalışan uygulama motordan yeniden yükleme ister; deneme sayısı yönetici ekranında ve uygulama günlüğündedir.'
          : !tried ? 'Güncelleyicinin bildirimi bekleniyor; gelmezse yeniden yükleme istenecek.'
          : tried.requests < 3 ? `Motordan yeniden yükleme istendi (${tried.requests}. kez).`
            : `Yeniden yükleme ${tried.requests} kez istendi ve sonuç vermedi; sistem yöneticisi tarama hizmetinin günlüğünü ve belleğini denetlemeli. Deneme aralıklarla sürer.`;
        return no('signature_not_loaded', `Güncel imza indirildi (${r.downloaded.version}) ama motor ${info.signatureVersion} sürümünü kullanıyor. ${how}`);
      }
      this.reloading = null;
    }
    if (max > 0) {
      if (r.signatureAgeDays === null) return no('signature_unknown', 'Motorun yüklü imza verisinin tarihi okunamıyor.');
      if (now - Date.parse(info.signatureDate!) > max * 86_400_000) return no('signature_old', `Yüklü imza verisi (${info.signatureDate!.slice(0, 10)}) izin verilen ${max} günden eski. İmza güncellemesinin neden gelmediği denetlenmeli.`);
    }
    if (this.policy.probe) {
      const key = String(info.signatureVersion);
      if (!this.probed || this.probed.version !== key || !this.probed.ok || now - this.probed.at >= 30_000) {
        try { const v = await this.scanner.scan(PROBE()); this.probed = { version: key, at: now, ok: !v.clean }; } catch (e) {
          const err = e instanceof ScanError ? e : new ScanError('no_result', 'Tarama motoru yanıt vermedi.');
          return no(err.problem, err.message);
        }
      }
      r.probe = { ok: this.probed.ok, at: new Date(this.probed.at).toISOString() };
      if (!this.probed.ok) return no('probe_failed', 'Tarama motoru zararsız deneme örneğini (EICAR) tanımadı; "temiz" sonucuna güvenilemez.');
    }
    return { ...r, ready: true };
  }

  /** One request per cooldown, the cooldown doubling for the same download (at most 10 minutes): never a loop. */
  private async askReload(d: Downloaded, now: number) {
    if (this.reloading?.version !== d.version) this.reloading = null;
    if (now - Date.parse(d.downloadedAt) < (this.policy.reloadGraceMs ?? 30_000)) return this.reloading;
    const wait = Math.min(600_000, (this.policy.reloadCooldownMs ?? 60_000) * 2 ** Math.max(0, (this.reloading?.requests ?? 1) - 1));
    if (this.reloading && now - this.reloading.lastAt < wait) return this.reloading;
    if (!this.scanner?.reload) return this.reloading;
    this.reloading = { version: d.version, requests: (this.reloading?.requests ?? 0) + 1, lastAt: now };
    try {
      await this.scanner.reload();
      this.log({ level: 'warn', event: 'file_scanner_reload_requested', downloaded: d.version, requests: this.reloading.requests });
    } catch (e) { this.log({ level: 'error', event: 'file_scanner_reload_failed', message: String((e as Error).message) }); }
    return this.reloading;
  }

  async uploaded() { if (this.inline) await this.drain(); else if (this.scanner) this.kick(); }

  start(everyMs = 5000) {
    if (this.timer) return;
    this.timer = setInterval(() => this.kick(), everyMs); this.timer.unref();
    this.kick();
  }
  async stop() { if (this.timer) clearInterval(this.timer); this.timer = null; await this.running; }

  /** Works through whatever is due, in the background; one pass at a time per process (the claim below also holds across processes). */
  kick() {
    if (this.running) { this.again = true; return; }
    this.running = (async () => {
      do { this.again = false; await this.drain(); } while (this.again);
    })().catch(e => this.log({ level: 'error', event: 'file_scan_failed', message: String((e as Error).message) })).finally(() => { this.running = null; });
  }

  async drain(max = 500) {
    const due = await this.db.system(async tx => (await tx.query(`SELECT 1 FROM file_scans WHERE status = 'pending' AND next_attempt_at <= clock_timestamp() LIMIT 1`)).rowCount);
    // With nothing waiting the engine is still looked at now and then, so a stale one is repaired before the next upload.
    if (!due && Date.now() - this.watchedAt < 30_000) return;
    this.watchedAt = Date.now();
    const state = await this.readiness();
    if (!due) return;
    if (!state.ready) {
      // The engine is not usable for anyone: say why on every waiting file and try again shortly, without counting an attempt per file.
      await this.db.system(tx => tx.query(
        `UPDATE file_scans SET last_problem = $1, last_attempt_at = clock_timestamp(), next_attempt_at = clock_timestamp() + interval '10 seconds' WHERE status = 'pending' AND next_attempt_at <= clock_timestamp()`,
        [state.problem]));
      this.log({ level: 'warn', event: 'file_scan_engine_not_ready', problem: state.problem });
      return;
    }
    for (let i = 0; i < max; i++) {
      const job = await this.db.system(async tx => (await tx.query(
        `UPDATE file_scans SET next_attempt_at = clock_timestamp() + make_interval(secs => $1) WHERE sha256 =
           (SELECT sha256 FROM file_scans WHERE status = 'pending' AND next_attempt_at <= clock_timestamp() ORDER BY next_attempt_at, queued_at LIMIT 1 FOR UPDATE SKIP LOCKED)
         RETURNING sha256, storage_key, attempts`, [LEASE_S])).rows[0] as { sha256: string; storage_key: string; attempts: number } | undefined);
      if (!job) return;
      const failed = async (problem: ScanProblem) => {
        await this.db.system(tx => tx.query(
          `UPDATE file_scans SET attempts = attempts + 1, last_attempt_at = clock_timestamp(), last_problem = $2, next_attempt_at = clock_timestamp() + make_interval(secs => $3)
            WHERE sha256 = $1 AND status = 'pending'`, [job.sha256, problem, backoffSeconds(job.attempts)]));
        this.log({ level: 'warn', event: 'file_scan_waiting', problem, attempts: job.attempts + 1 });
      };
      if (!this.scanner) { await failed('not_configured'); continue; }
      const bytes = await this.store.get(job.storage_key);
      if (!bytes) { await failed('file_missing'); continue; }
      if (sha256Hex(bytes) !== job.sha256) { await failed('digest_mismatch'); continue; }
      let info: EngineInfo, after: EngineInfo, verdict: Verdict;
      try { info = await this.scanner.info(); verdict = await this.scanner.scan(bytes); after = await this.scanner.info(); } catch (e) {
        const problem = e instanceof ScanError ? e.problem : 'no_result';
        await failed(problem);
        // The engine is down for everyone: leave the rest queued instead of failing them one by one.
        if (problem === 'unreachable') {
          await this.db.system(tx => tx.query(`UPDATE file_scans SET last_problem = 'unreachable' WHERE status = 'pending' AND attempts = 0`));
          return;
        }
        continue;
      }
      // The data changed under this scan, or fell behind since the check above: the answer is not recorded; the file is taken again.
      const disk = this.policy.downloaded ? await this.policy.downloaded().catch(() => null) : null;
      if (after.signatureVersion !== info.signatureVersion || Number(info.signatureVersion) < Number(state.signatureVersion) || (disk && !(Number(info.signatureVersion) >= disk.version))) {
        await this.db.system(tx => tx.query(`UPDATE file_scans SET next_attempt_at = clock_timestamp() + interval '2 seconds' WHERE sha256 = $1 AND status = 'pending'`, [job.sha256]));
        return;
      }
      await this.db.system(async tx => {
        const upd = await tx.query(
          `UPDATE file_scans SET status = $2, finding = $3, engine = $4, signature_version = $5, signature_date = $6, scanned_at = clock_timestamp(),
             last_attempt_at = clock_timestamp(), last_problem = NULL, attempts = attempts + 1 WHERE sha256 = $1 AND status = 'pending'`,
          [job.sha256, verdict.clean ? 'clean' : 'blocked', verdict.clean ? null : verdict.finding, info.engine, info.signatureVersion, info.signatureDate]);
        if (!upd.rowCount) return;
        await appendAudit(tx, { companyId: null, actorId: null, eventType: verdict.clean ? 'file.scan_clean' : 'file.scan_blocked', entityType: 'file', entityId: job.sha256,
          payload: { sha256: job.sha256, engine: info.engine, signatureVersion: info.signatureVersion, signatureDate: info.signatureDate, finding: verdict.clean ? null : verdict.finding } });
      });
    }
  }

  /** For the administrator: what "ready" rests on, and what is waiting. */
  async status() {
    const engine = await this.readiness();
    const q = await this.db.system(async tx => (await tx.query(
      `SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending, count(*) FILTER (WHERE status = 'clean')::int AS clean,
              count(*) FILTER (WHERE status = 'blocked')::int AS blocked, min(queued_at) FILTER (WHERE status = 'pending') AS "oldestPendingAt",
              max(scanned_at) AS "lastVerdictAt",
              (SELECT json_build_object('at', l.scanned_at, 'status', l.status, 'signatureVersion', l.signature_version) FROM file_scans l WHERE l.scanned_at IS NOT NULL ORDER BY l.scanned_at DESC LIMIT 1) AS "lastVerdict"
         FROM file_scans`)).rows[0]);
    return { engine, files: q as { pending: number; clean: number; blocked: number; oldestPendingAt: string | null; lastVerdictAt: string | null;
      lastVerdict: { at: string; status: string; signatureVersion: string | null } | null } };
  }
}

// ── Scanning a file again ──

export const RESCAN_BASIS = ['newer_signature', 'suspected_file'] as const;
export type RescanBasis = (typeof RESCAN_BASIS)[number];
const platformAdmin = (p: Principal) => { if (!p.platformRoles.includes('platform_admin')) throw forbidden('Yeniden taramayı yalnız platform yöneticisi isteyebilir.'); };

/** The verdicts a file has had: the current state and every earlier one, with who asked for it to be looked at again and why. */
export async function scanRecord(tx: Tx, p: Principal, sha256: string) {
  platformAdmin(p);
  const current = (await scanStates(tx, [sha256]))(sha256)!;
  const history = (await tx.query(
    `SELECT h.status, h.finding, h.engine, h.signature_version AS "signatureVersion", h.signature_date AS "signatureDate", h.scanned_at AS "scannedAt",
            h.superseded_at AS "supersededAt", h.basis, h.note, u.display_name AS "requestedBy"
       FROM file_scan_history h LEFT JOIN users u ON u.id = h.requested_by WHERE h.sha256 = $1 ORDER BY h.superseded_at`, [sha256])).rows;
  return { sha256, current, history };
}

/**
 * Puts a decided file back in the queue. Allowed when the engine now has newer signature data than the verdict was given
 * with (either verdict), or when there is a concrete suspicion about a file that passed. The old verdict moves to the
 * history; reviews and decisions made on the file stay as they are. Until the new verdict the file is closed again.
 */
export async function requestRescan(tx: Tx, p: Principal, scans: FileScans, sha256: string, basis: RescanBasis, note: string) {
  platformAdmin(p);
  if (note.trim().length < 10) throw invalid('Yeniden tarama gerekçesi en az 10 karakter olmalı.');
  const row = (await tx.query(`SELECT * FROM file_scans WHERE sha256 = $1 FOR UPDATE`, [sha256])).rows[0];
  if (!row) throw notFound('Bu özetle kayıtlı dosya yok.');
  if (row.status === 'pending') throw conflict('SCAN_ALREADY_WAITING', 'Dosya zaten tarama bekliyor.');
  if (basis === 'suspected_file' && row.status !== 'clean') throw conflict('RESCAN_NOT_ALLOWED', 'Engellenen dosya şüphe gerekçesiyle yeniden taranmaz; yalnız daha yeni imza verisiyle denenebilir.');
  if (basis === 'newer_signature') {
    const now = await scans.readiness();
    if (!now.ready) throw conflict('SCANNER_NOT_READY', `Tarama motoru hazır değil: ${now.message}`);
    if (!(Number(now.signatureVersion) > Number(row.signature_version))) throw conflict('RESCAN_NOT_ALLOWED', `Motorun imza sürümü (${now.signatureVersion}) bu dosyanın tarandığı sürümden (${row.signature_version}) yeni değil.`);
  }
  await tx.query(
    `INSERT INTO file_scan_history (sha256, status, finding, engine, signature_version, signature_date, scanned_at, requested_by, basis, note)
     SELECT sha256, status, finding, engine, signature_version, signature_date, scanned_at, $2, $3, $4 FROM file_scans WHERE sha256 = $1`, [sha256, p.userId, basis, note.trim()]);
  await tx.query(
    `UPDATE file_scans SET status = 'pending', finding = NULL, engine = NULL, signature_version = NULL, signature_date = NULL, scanned_at = NULL,
       attempts = 0, last_attempt_at = NULL, last_problem = NULL, queued_at = clock_timestamp(), next_attempt_at = clock_timestamp() WHERE sha256 = $1`, [sha256]);
  await appendAudit(tx, { companyId: null, actorId: p.userId, eventType: 'file.rescan_requested', entityType: 'file', entityId: sha256,
    payload: { sha256, basis, note: note.trim(), previous: { status: row.status, finding: row.finding, signatureVersion: row.signature_version, scannedAt: row.scanned_at } } });
}
