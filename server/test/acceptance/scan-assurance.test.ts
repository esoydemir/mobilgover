import { createHash } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signatureConfig } from '../../src/config';
import { seedPlatform } from '../../src/seed/demo';
import { ClamdScanner, FileScans, readDownloaded, ScanError, type Downloaded, type ScanPolicy, type Scanner, type Verdict } from '../../src/services/filescan';
import { createSession } from '../../src/services/principal';
import { client, freshEnv, type Env } from '../support/env';

/*
 * When is the engine's "clean" believed, and asking about a file again. Real HTTP + real PostgreSQL; the engine, its
 * signature data and the clock are STAND-INS (the real ClamAV is exercised against a running installation).
 */
let env: Env;
let platform: Awaited<ReturnType<typeof seedPlatform>>;
let pro: string;
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const pdf = (seed: string) => Buffer.from(`%PDF-1.4\n% sentetik belge ${seed}\n%%EOF`);
const DAY = 86_400_000;
const T0 = Date.parse('2026-03-10T09:00:00Z');

// The stand-in installation.
const at = { now: T0, loaded: 100, loadedDate: new Date(T0 - DAY).toISOString() as string | null, disk: 100, diskSeen: true, diskAt: T0 - DAY,
  reloadWorks: true, reloads: 0, blindToProbe: false, down: false, changeDuringScan: false, finds: [] as string[] };
const scanned: string[] = [];
const engine: Scanner = {
  info: async () => { if (at.down) throw new ScanError('unreachable', 'Tarama motoruna ulaşılamıyor.'); return { engine: 'Taklit', signatureVersion: String(at.loaded), signatureDate: at.loadedDate }; },
  scan: async (bytes): Promise<Verdict> => {
    if (bytes.includes('EICAR-STANDARD')) return at.blindToProbe ? { clean: true } : { clean: false, finding: 'Eicar-Test-Signature' };
    scanned.push(sha(bytes));
    if (at.changeDuringScan) { at.changeDuringScan = false; at.loaded += 1; at.disk = at.loaded; }
    return at.finds.includes(sha(bytes)) ? { clean: false, finding: 'Sonradan-Taninan' } : { clean: true };
  },
  reload: async () => { at.reloads++; if (at.reloadWorks) { at.loaded = at.disk; at.loadedDate = new Date(at.now).toISOString(); } },
};
const downloaded = async (): Promise<Downloaded | null> => (at.diskSeen ? { version: at.disk, builtAt: null, downloadedAt: new Date(at.diskAt).toISOString() } : null);
const policy = (extra: ScanPolicy = {}): ScanPolicy => ({ downloaded, maxSignatureAgeDays: 7, probe: true, now: () => at.now, ...extra });
const guard = (extra: ScanPolicy = {}) => new FileScans(env.db, env.store, engine, () => {}, false, policy(extra));

const as = (t: string) => client(env, t);
const reviewer = () => as(platform.marketReviewer.token);
const admin = () => as(platform.admin.token);
let seq = 0;
async function submit(seed: string) {
  const id = (await as(pro).post('/pro/verifications', { kind: 'identity', issuer: 'Örnek kurum', documentRef: `G-${++seq}` })).body.id as string;
  const bytes = pdf(seed);
  await as(pro).put(`/pro/verifications/${id}/content?sha256=${sha(bytes)}&name=belge.pdf`, bytes, 'application/pdf');
  return { id, sha: sha(bytes) };
}
const row = async (s: string) => (await env.ownerDb.query(`SELECT status, last_problem, attempts, finding, signature_version FROM file_scans WHERE sha256 = $1`, [s])).rows[0];
const count = async (sql: string, p: unknown[] = []) => (await env.ownerDb.query(`SELECT count(*)::int AS n FROM ${sql}`, p)).rows[0].n as number;
const due = () => env.ownerDb.query(`UPDATE file_scans SET next_attempt_at = now() WHERE status = 'pending'`);
const run = async (scans: FileScans) => { await due(); await scans.drain(); };

beforeAll(async () => {
  env = await freshEnv({ scanner: engine, inlineScan: false });
  platform = await seedPlatform(env.db);
  pro = await env.db.system(async tx => createSession(tx, (await tx.query(`INSERT INTO users (display_name) VALUES ('Uzman Deniz') RETURNING id`)).rows[0].id));
  await as(pro).post('/pro/profile', { kind: 'individual', displayName: 'Uzman Deniz', headline: '', city: 'İstanbul' });
});
afterAll(async () => { await env?.close(); });

describe('downloaded is not loaded', () => {
  it('files wait with the reason; the application asks for a reload after a grace period and then scans once', async () => {
    const scans = guard(), f = await submit('indi ama yuklenmedi');
    Object.assign(at, { disk: 101, diskAt: at.now - 5_000, reloads: 0, reloadWorks: true });
    // Inside the grace period the updater's own notification is given its chance.
    await run(scans);
    expect(at.reloads).toBe(0);
    expect(await row(f.sha)).toMatchObject({ status: 'pending', last_problem: 'signature_not_loaded', attempts: 0 });
    expect((await reviewer().get(`/admin/marketplace/verifications/${f.id}/content`)).body.error.message).toContain('henüz yüklenmedi');
    at.now += 40_000;
    scanned.length = 0;
    await run(scans);           // asks for the reload; this pass still does not scan
    expect(at.reloads).toBe(1);
    expect(scanned).toHaveLength(0);
    await run(scans); await run(scans);
    expect(await row(f.sha)).toMatchObject({ status: 'clean', signature_version: '101', attempts: 1 });
    expect(scanned.filter(s => s === f.sha)).toHaveLength(1);
    expect(at.reloads).toBe(1);
  });

  it('a reload that changes nothing is retried at a falling rate, never in a loop, and the status says so', async () => {
    const scans = guard(), f = await submit('yuklenemiyor');
    Object.assign(at, { disk: at.loaded + 1, diskAt: at.now - 60_000, reloads: 0, reloadWorks: false });
    scanned.length = 0;
    // Two hours of 10-second passes.
    for (let i = 0; i < 720; i++) { at.now += 10_000; await scans.readiness(); }
    expect(at.reloads).toBeGreaterThanOrEqual(10);
    expect(at.reloads).toBeLessThanOrEqual(16);
    await run(scans);
    expect(await row(f.sha)).toMatchObject({ status: 'pending', last_problem: 'signature_not_loaded', attempts: 0 });
    expect(scanned).toHaveLength(0);
    const state = await scans.readiness();
    expect(state).toMatchObject({ ready: false, problem: 'signature_not_loaded', signatureVersion: String(at.loaded), downloaded: { version: at.disk } });
    expect(state.reload!.requests).toBe(at.reloads);
    expect(state.message).toContain('sistem yöneticisi');
    at.reloadWorks = true; at.now += 700_000;
    await scans.readiness(); await run(scans);
    expect((await row(f.sha)).status).toBe('clean');
  });

  it('an answer given while the data was changing is not recorded', async () => {
    const scans = guard(), f = await submit('tarama sirasinda guncelleme');
    at.changeDuringScan = true; scanned.length = 0;
    await run(scans);
    expect(await row(f.sha)).toMatchObject({ status: 'pending' });
    await run(scans);
    expect(await row(f.sha)).toMatchObject({ status: 'clean', signature_version: String(at.loaded) });
    expect(scanned.filter(s => s === f.sha)).toHaveLength(2);
    expect(await count(`audit_events WHERE entity_id = $1 AND event_type = 'file.scan_clean'`, [f.sha])).toBe(1);
  });
});

describe('what else has to hold before "clean" is believed', () => {
  it('old data, unreadable data and a missed test sample each keep the file waiting; the age limit is configuration', async () => {
    const f = await submit('kosullar');
    const keep = at.loadedDate;
    const closed = async (scans: FileScans, problem: string) => {
      await run(scans);
      expect(await row(f.sha)).toMatchObject({ status: 'pending', last_problem: problem, attempts: 0 });
      expect((await scans.status()).engine).toMatchObject({ ready: false, problem });
    };
    at.loadedDate = new Date(at.now - 9 * DAY).toISOString();
    await closed(guard(), 'signature_old');
    at.loadedDate = null;
    await closed(guard(), 'signature_unknown');
    at.loadedDate = keep; at.diskSeen = false;
    await closed(guard(), 'signature_unknown');
    at.diskSeen = true; at.blindToProbe = true;
    await closed(guard(), 'probe_failed');
    at.blindToProbe = false; at.down = true;
    await closed(guard(), 'unreachable');
    at.down = false; at.loadedDate = new Date(at.now - 9 * DAY).toISOString();
    expect((await guard({ maxSignatureAgeDays: 10 }).readiness())).toMatchObject({ ready: true, signatureAgeDays: 9, maxSignatureAgeDays: 10 });
    await run(guard({ maxSignatureAgeDays: 0 }));
    expect((await row(f.sha)).status).toBe('clean');
    at.loadedDate = keep;
  });

  it('the limit is 7 days unless written otherwise', () => {
    expect(signatureConfig(undefined, undefined)).toEqual({ dir: null, maxAgeDays: 7 });
    expect(signatureConfig(' /imza ', '3')).toEqual({ dir: '/imza', maxAgeDays: 3 });
    expect(signatureConfig('', '0').maxAgeDays).toBe(0);
    for (const bad of ['-1', '1.5', 'yedi', '400']) expect(() => signatureConfig(undefined, bad)).toThrow(/SCANNER_MAX_SIGNATURE_AGE_DAYS/);
  });

  it('reads the downloaded version from the database header, the newer of the two forms', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gh-imza-'));
    expect(await readDownloaded(dir)).toBeNull();
    const head = (v: number) => `ClamAV-VDB:29 Nov 2026 06-25 +0000:${v}:355838:90:X:X:builder:1795933542`.padEnd(512, ' ') + 'gövde';
    await writeFile(join(dir, 'daily.cvd'), head(28191));
    await writeFile(join(dir, 'daily.cld'), head(28196));
    expect(await readDownloaded(dir)).toMatchObject({ version: 28196, builtAt: '2026-11-29T06:25:00.000Z' });
    await writeFile(join(dir, 'daily.cld'), 'yarım');
    expect((await readDownloaded(dir))!.version).toBe(28191);
  });

  it('asks the real protocol to reload and accepts only the expected answer', async () => {
    for (const [reply, ok] of [['RELOADING\0', true], ['UNKNOWN COMMAND\0', false]] as const) {
      const seen: string[] = [];
      const server = createServer(s => s.once('data', d => { seen.push(d.toString().replace('\0', '')); s.end(reply); }));
      await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
      const done = new ClamdScanner('127.0.0.1', (server.address() as AddressInfo).port, 500).reload();
      if (ok) await done; else await expect(done).rejects.toThrow(/yeniden yüklemeyi/);
      expect(seen).toEqual(['zRELOAD']);
      server.close();
    }
  });
});

describe('scanning a file again', () => {
  const note = 'Yeni imza verisiyle denetim isteniyor.';
  const ask = (s: string, basis: string, text = note) => admin().post(`/admin/file-scans/${s}/rescan`, { basis, note: text });
  const record = async (s: string) => (await admin().get(`/admin/file-scans/${s}`)).body;
  const decide = (f: { id: string; sha: string }) => reviewer().post(`/admin/marketplace/verifications/${f.id}/decide`, { decision: 'verified', checkMethod: 'belge dosyası incelendi', notes: '', fileSha256: f.sha });
  const open = (id: string) => reviewer().get(`/admin/marketplace/verifications/${id}/content`);

  it('needs the platform administrator, a reason and an allowed basis', async () => {
    // The application in this test scans with the stand-in and no policy; "newer signature" asks that engine.
    at.loadedDate = new Date().toISOString();
    const f = await submit('yeniden tarama kurallari');
    expect((await ask(f.sha, 'newer_signature')).body.error.code).toBe('SCAN_ALREADY_WAITING');
    await run(env.scans);
    for (const t of [platform.marketReviewer.token, pro]) {
      expect((await as(t).post(`/admin/file-scans/${f.sha}/rescan`, { basis: 'suspected_file', note })).status).toBe(403);
      expect((await as(t).get(`/admin/file-scans/${f.sha}`)).status).toBe(403);
    }
    expect((await ask(f.sha, 'suspected_file', 'kısa')).status).toBe(422);
    expect((await ask(f.sha, 'because')).status).toBe(422);
    expect((await ask(f.sha, 'newer_signature')).body.error.code).toBe('RESCAN_NOT_ALLOWED');
    expect((await ask('0'.repeat(64), 'suspected_file')).status).toBe(404);
    await expect(env.ownerDb.query(`UPDATE file_scans SET status = 'pending', finding = NULL, scanned_at = NULL WHERE sha256 = $1`, [f.sha])).rejects.toThrow(/final/);
  });

  it('keeps the earlier verdict and decision, closes the file until the new one, and can end differently', async () => {
    const f = await submit('sonradan taninan');
    await run(env.scans);
    expect((await open(f.id)).status).toBe(200);
    expect((await decide(f)).status).toBe(200);
    const first = (await row(f.sha)).signature_version;
    at.loaded += 5; at.disk = at.loaded; at.finds.push(f.sha);
    expect((await ask(f.sha, 'newer_signature')).status).toBe(200);
    expect(await row(f.sha)).toMatchObject({ status: 'pending', attempts: 0, finding: null });
    expect((await open(f.id)).body.error.code).toBe('FILE_SCAN_PENDING');
    await run(env.scans);
    expect(await row(f.sha)).toMatchObject({ status: 'blocked', finding: 'Sonradan-Taninan', signature_version: String(at.loaded) });
    expect((await open(f.id)).body.error.code).toBe('FILE_BLOCKED');
    const r = await record(f.sha);
    expect(r.current).toMatchObject({ status: 'blocked' });
    expect(r.history).toEqual([expect.objectContaining({ status: 'clean', signatureVersion: first, basis: 'newer_signature', note, requestedBy: 'Platform Yöneticisi (demo)' })]);
    const kept = (await reviewer().get(`/admin/marketplace/verifications/${f.id}`)).body;
    expect(kept.status).toBe('verified');
    expect(kept.decisions).toHaveLength(1);
    expect(await count(`audit_events WHERE entity_id = $1 AND event_type = 'file.rescan_requested'`, [f.sha])).toBe(1);
    expect((await ask(f.sha, 'suspected_file')).body.error.code).toBe('RESCAN_NOT_ALLOWED');
    expect((await ask(f.sha, 'newer_signature')).body.error.code).toBe('RESCAN_NOT_ALLOWED');
    await expect(env.ownerDb.query(`DELETE FROM file_scan_history WHERE sha256 = $1`, [f.sha])).rejects.toThrow(/append-only/);
    await expect(env.db.system(tx => tx.query(`UPDATE file_scan_history SET note = 'değiştirildi...' WHERE sha256 = $1`, [f.sha]))).rejects.toThrow();
  });

  it('a concrete suspicion sends a passed file back even without newer data', async () => {
    const f = await submit('supheli');
    await run(env.scans);
    expect((await ask(f.sha, 'suspected_file', 'Kaynağından şüpheli bildirimi geldi.')).status).toBe(200);
    expect((await open(f.id)).body.error.code).toBe('FILE_SCAN_PENDING');
    await run(env.scans);
    expect((await open(f.id)).status).toBe(200);
    expect((await record(f.sha)).history).toHaveLength(1);
  });
});
