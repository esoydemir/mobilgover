import { connect } from 'node:net';
import type { Db, Tx } from '../db/pool';
import { AppError } from '../domain/errors';
import { sha256Hex, type EvidenceStore } from '../storage/local';
import { appendAudit } from './audit';

/*
 * One server rule for every uploaded file: nobody opens it, downloads it, has it read by OCR or decides on it until a scan
 * engine inside the installation has said "clean" about exactly these bytes. No answer is not a clean answer: an engine that is
 * missing, unreachable or silent leaves the file waiting.
 */

export type ScanProblem = 'not_configured' | 'unreachable' | 'timeout' | 'no_result' | 'file_missing' | 'digest_mismatch';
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
}
export class ScanError extends Error {
  constructor(readonly problem: 'unreachable' | 'timeout' | 'no_result', message: string) { super(message); }
}

/** ClamAV's daemon protocol (clamd, TCP). Bytes go to the engine on the private network and nowhere else. */
export class ClamdScanner implements Scanner {
  constructor(readonly host: string, readonly port: number, readonly timeoutMs = 60_000) {}

  private talk(send: (write: (b: Buffer | string) => void) => void, timeoutMs: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const socket = connect({ host: this.host, port: this.port });
      const parts: Buffer[] = []; let done = false;
      const end = (e: ScanError | null, answer = '') => { if (done) return; done = true; clearTimeout(timer); socket.destroy(); if (e) reject(e); else resolve(answer); };
      const timer = setTimeout(() => end(new ScanError('timeout', 'Tarama motoru zamanında yanıt vermedi.')), timeoutMs);
      socket.on('connect', () => send(b => { socket.write(b); }));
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

  /** `inline` makes an upload wait for its own scan; only automated tests use it. */
  constructor(private db: Db, private store: EvidenceStore, readonly scanner: Scanner | null, private log: (line: Record<string, unknown>) => void = () => {}, private inline = false) {}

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
      let info: EngineInfo, verdict: Verdict;
      try { info = await this.scanner.info(); verdict = await this.scanner.scan(bytes); } catch (e) {
        const problem = e instanceof ScanError ? e.problem : 'no_result';
        await failed(problem);
        // The engine is down for everyone: leave the rest queued instead of failing them one by one.
        if (problem === 'unreachable') {
          await this.db.system(tx => tx.query(`UPDATE file_scans SET last_problem = 'unreachable' WHERE status = 'pending' AND attempts = 0`));
          return;
        }
        continue;
      }
      await this.db.system(async tx => {
        const upd = await tx.query(
          `UPDATE file_scans SET status = $2, finding = $3, engine = $4, signature_version = $5, signature_date = $6, scanned_at = clock_timestamp(),
             last_attempt_at = clock_timestamp(), last_problem = NULL, attempts = attempts + 1 WHERE sha256 = $1 AND status = 'pending'`,
          [job.sha256, verdict.clean ? 'clean' : 'blocked', verdict.clean ? null : verdict.finding, info.engine, info.signatureVersion, info.signatureDate]);
        if (!upd.rowCount) return;
        await appendAudit(tx, { companyId: null, actorId: null, eventType: verdict.clean ? 'file.scan_clean' : 'file.scan_blocked', entityType: 'file', entityId: job.sha256,
          payload: { sha256: job.sha256, engine: info.engine, signatureVersion: info.signatureVersion, finding: verdict.clean ? null : verdict.finding } });
      });
    }
  }

  /** For the administrator: is the engine there, does it have signature data, and what is waiting. */
  async status() {
    let engine: (EngineInfo & { ready: true }) | { ready: false; problem: ScanProblem; message: string };
    if (!this.scanner) engine = { ready: false, problem: 'not_configured', message: 'Tarama hizmeti tanımlı değil (SCANNER_ADDRESS boş). Yüklenen dosyalar beklemede kalır.' };
    else try { engine = { ready: true, ...await this.scanner.info() }; } catch (e) {
      const err = e instanceof ScanError ? e : new ScanError('no_result', 'Tarama motoru yanıt vermedi.');
      engine = { ready: false, problem: err.problem, message: `${err.message} Yüklenen dosyalar beklemede kalır.` };
    }
    const q = await this.db.system(async tx => (await tx.query(
      `SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending, count(*) FILTER (WHERE status = 'clean')::int AS clean,
              count(*) FILTER (WHERE status = 'blocked')::int AS blocked, min(queued_at) FILTER (WHERE status = 'pending') AS "oldestPendingAt",
              max(scanned_at) AS "lastVerdictAt" FROM file_scans`)).rows[0]);
    return { engine, files: q as { pending: number; clean: number; blocked: number; oldestPendingAt: string | null; lastVerdictAt: string | null } };
  }
}
