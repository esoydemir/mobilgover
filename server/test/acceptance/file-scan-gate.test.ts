import { createHash } from 'node:crypto';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ClamdScanner, FileScans, ScanError, type Scanner, type Verdict } from '../../src/services/filescan';
import { seedDemoCompany, seedPlatform } from '../../src/seed/demo';
import { createSession } from '../../src/services/principal';
import { client, freshEnv, type Env } from '../support/env';

/*
 * The one server rule for uploaded files, and versions of a verification document. Real HTTP + real PostgreSQL;
 * the scan engine here is a STAND-IN (the real ClamAV is exercised against a running installation, outside these tests).
 */
let env: Env;
let platform: Awaited<ReturnType<typeof seedPlatform>>;
let demo: Awaited<ReturnType<typeof seedDemoCompany>>;
let pro: string, secondReviewer: string;
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const pdf = (seed: string) => Buffer.from(`%PDF-1.4\n% sentetik belge ${seed}\n%%EOF`);

/** Switchable engine: 'ok' | 'down' | 'timeout' | 'silent'; content containing "ZARARLI" is reported as found. */
let mode: 'ok' | 'down' | 'timeout' | 'silent' = 'ok';
const scanned: string[] = [];
const engine: Scanner = {
  info: async () => { if (mode === 'down') throw new ScanError('unreachable', 'kapalı'); return { engine: 'Taklit', signatureVersion: '42', signatureDate: null }; },
  scan: async (bytes): Promise<Verdict> => {
    if (mode === 'timeout') throw new ScanError('timeout', 'süre doldu');
    if (mode === 'silent') throw new ScanError('no_result', 'sonuç yok');
    scanned.push(sha(bytes));
    return bytes.includes('ZARARLI') ? { clean: false, finding: 'Test-Bulgusu' } : { clean: true };
  },
};

const newUser = (name: string) => env.db.system(async tx => createSession(tx, (await tx.query(`INSERT INTO users (display_name) VALUES ($1) RETURNING id`, [name])).rows[0].id));
const as = (t: string) => client(env, t);
const reviewer = () => as(platform.marketReviewer.token);
const submit = async (documentRef: string, extra: object = {}) => as(pro).post('/pro/verifications', { kind: 'identity', issuer: 'Örnek kurum', documentRef, ...extra });
const upload = (id: string, bytes: Buffer, name = 'belge.pdf') => as(pro).put(`/pro/verifications/${id}/content?sha256=${sha(bytes)}&name=${encodeURIComponent(name)}`, bytes, 'application/pdf');
const decide = (id: string, fileSha256: string | null, decision = 'verified', extra: object = {}) =>
  reviewer().post(`/admin/marketplace/verifications/${id}/decide`, { decision, checkMethod: 'belge dosyası incelendi', notes: '', fileSha256, ...extra });
const open = (id: string, v?: string) => reviewer().get(`/admin/marketplace/verifications/${id}/content${v ? `?v=${v}` : ''}`);
/** Runs whatever is due, ignoring back-off waits. */
const rescan = async () => { await env.ownerDb.query(`UPDATE file_scans SET next_attempt_at = now() WHERE status = 'pending'`); await env.scans.drain(); };
const scanRow = async (s: string) => (await env.ownerDb.query(`SELECT status, last_problem, attempts, finding FROM file_scans WHERE sha256 = $1`, [s])).rows[0];
const count = async (sql: string, p: unknown[] = []) => (await env.ownerDb.query(`SELECT count(*)::int AS n FROM ${sql}`, p)).rows[0].n as number;

beforeAll(async () => {
  env = await freshEnv({ scanner: engine, inlineScan: false });
  platform = await seedPlatform(env.db);
  demo = await seedDemoCompany(env.db);
  pro = await newUser('Uzman Ayşe');
  await as(pro).post('/pro/profile', { kind: 'individual', displayName: 'Uzman Ayşe', headline: '', city: 'İstanbul' });
  secondReviewer = platform.marketReviewer.token;
});
afterAll(async () => { await env?.close(); });

describe('a file is closed until the scan says clean', () => {
  const doc = pdf('temiz');
  let id: string;

  it('arrives as waiting: no preview, download, page, or decision for anyone', async () => {
    id = (await submit('B-1')).body.id;
    expect((await upload(id, doc)).body).toMatchObject({ status: 'stored', version: 1 });
    expect(await scanRow(sha(doc))).toMatchObject({ status: 'pending', attempts: 0 });
    for (const res of [await open(id), await as(pro).get(`/pro/verifications/${id}/content`), await reviewer().get(`/admin/marketplace/verifications/${id}/pages/1`)]) {
      expect(res.status).toBe(409);
      expect(res.body.error).toMatchObject({ code: 'FILE_SCAN_PENDING', details: { retry: true } });
      expect(res.body.error.message).toContain('Tarama bekliyor');
    }
    for (const d of ['verified', 'rejected', 'changes_requested']) expect((await decide(id, sha(doc), d, { notes: 'Belgenin ön yüzü eksik görünüyor.' })).body.error.code).toBe('FILE_SCAN_PENDING');
    expect(await count(`audit_events WHERE entity_id = $1 AND event_type IN ('pro.verification_file_opened','pro.verification_decided')`, [id])).toBe(0);
    const mine = (await as(pro).get('/pro/verifications')).body.find((v: any) => v.id === id);
    expect(mine.versions[0]).toMatchObject({ version: 1, fileName: 'belge.pdf', scan: { status: 'pending' } });
  });

  it('an engine that is down, slow or answers nothing never yields "clean", and says why', async () => {
    for (const [m, problem] of [['down', 'unreachable'], ['timeout', 'timeout'], ['silent', 'no_result']] as const) {
      mode = m; await rescan();
      expect(await scanRow(sha(doc))).toMatchObject({ status: 'pending', last_problem: problem });
      expect((await open(id)).body.error.details.scan).toMatchObject({ status: 'pending', problem });
    }
    mode = 'down';
    const status = (await reviewer().get('/admin/scanner')).body;
    expect(status.engine).toMatchObject({ ready: false, problem: 'unreachable' });
    expect(status.files.pending).toBeGreaterThanOrEqual(1);
    expect((await as(pro).get('/admin/scanner')).status).toBe(403);
    expect((await as(demo.users.owner.token).get('/admin/scanner')).status).toBe(200);
  });

  it('when the engine returns, the file is processed exactly once', async () => {
    mode = 'ok'; scanned.length = 0;
    expect((await as(pro).post(`/file-scans/${sha(doc)}/retry`)).status).toBe(200);
    await rescan(); await rescan();
    await Promise.all([env.scans.drain(), env.scans.drain()]);
    expect(scanned.filter(s => s === sha(doc))).toHaveLength(1);
    expect(await count(`audit_events WHERE entity_id = $1 AND event_type = 'file.scan_clean'`, [sha(doc)])).toBe(1);
    await expect(env.ownerDb.query(`UPDATE file_scans SET status = 'blocked', finding = 'x' WHERE sha256 = $1`, [sha(doc)])).rejects.toThrow(/final/);
    expect((await open(id)).status).toBe(200);
  });

  it('no second application and no second decision for the same document', async () => {
    expect((await upload(id, doc)).body).toMatchObject({ version: 1 });
    expect((await submit('B-1')).body.error.code).toBe('APPLICATION_OPEN');
    expect((await submit(' b-1 ')).body.error.code).toBe('APPLICATION_OPEN');
    const other = (await submit('B-2')).body.id;
    expect((await upload(other, doc)).body.error.code).toBe('FILE_IN_OTHER_APPLICATION');
    expect((await decide(id, sha(doc))).status).toBe(200);
    expect((await decide(id, sha(doc))).body.error.code).toBe('INVALID_STATE');
    expect(await count(`professional_verification_decisions WHERE verification_id = $1`, [id])).toBe(1);
  });

  it('a found file stays closed for good; a clean new version opens the way', async () => {
    const bad = pdf('ZARARLI'), good = pdf('düzeltilmiş');
    const a = (await submit('B-3')).body.id;
    await upload(a, bad); await rescan();
    expect((await open(a)).body.error).toMatchObject({ code: 'FILE_BLOCKED', details: { retry: false } });
    expect((await decide(a, sha(bad), 'rejected')).body.error.code).toBe('FILE_BLOCKED');
    await rescan();
    expect(await scanRow(sha(bad))).toMatchObject({ status: 'blocked', attempts: 1, finding: 'Test-Bulgusu' });
    expect((await upload(a, good)).body.version).toBe(2);
    await rescan();
    expect((await open(a)).status).toBe(200);
    expect((await open(a, sha(bad))).body.error.code).toBe('FILE_BLOCKED');
    expect((await decide(a, sha(good))).status).toBe(200);
  });
});

describe('versions of one application', () => {
  const v1 = pdf('sürüm 1'), v2 = pdf('sürüm 2'), v3 = pdf('sürüm 3');
  let id: string;

  it('a decision from a window that still shows v1 is refused after v2 arrives, and nothing is written', async () => {
    id = (await submit('S-1')).body.id;
    await upload(id, v1, 'ilk.pdf'); await rescan();
    expect((await open(id)).headers['x-content-sha256']).toBe(sha(v1));
    await upload(id, v2, 'ikinci.pdf'); await rescan();
    const stale = await decide(id, sha(v1));
    expect(stale.body.error).toMatchObject({ code: 'FILE_CHANGED', details: { currentVersion: 2, currentSha256: sha(v2) } });
    expect(await count(`professional_verification_decisions WHERE verification_id = $1`, [id])).toBe(0);
    // Naming v2 without having opened it is not "having seen it".
    expect((await decide(id, sha(v2))).body.error.code).toBe('FILE_NOT_OPENED');
    // The stale window can still read v1 as v1; the newest one is v2.
    expect((await open(id, sha(v1))).headers['x-content-sha256']).toBe(sha(v1));
    expect((await open(id)).headers['x-content-sha256']).toBe(sha(v2));
  });

  it('a correction is asked on the same application; the next version goes back to review and keeps the history', async () => {
    expect((await decide(id, sha(v2), 'changes_requested', { notes: 'kısa' })).status).toBe(422);
    expect((await decide(id, sha(v2), 'changes_requested', { notes: 'Geçerlilik tarihi okunmuyor, yeniden tara.' })).status).toBe(200);
    expect((await decide(id, sha(v2))).body.error.code).toBe('INVALID_STATE');
    expect((await upload(id, v2)).body.version).toBe(2);
    expect((await upload(id, v1)).body.error.code).toBe('FILE_ALREADY_ATTACHED');
    expect((await upload(id, v3, 'üçüncü.pdf')).body.version).toBe(3);
    expect((await as(pro).get('/pro/verifications')).body.find((v: any) => v.id === id).status).toBe('pending');
    await rescan(); await open(id);
    expect((await decide(id, sha(v3))).status).toBe(200);
    const record = (await reviewer().get(`/admin/marketplace/verifications/${id}`)).body;
    expect(record.versions.map((v: any) => [v.version, v.sha256, v.fileName, v.uploadedBy])).toEqual(
      [[1, sha(v1), 'ilk.pdf', 'Uzman Ayşe'], [2, sha(v2), 'ikinci.pdf', 'Uzman Ayşe'], [3, sha(v3), 'üçüncü.pdf', 'Uzman Ayşe']]);
    expect(record.decisions.map((d: any) => [d.decision, d.fileVersion, d.fileSha256])).toEqual([['changes_requested', 2, sha(v2)], ['verified', 3, sha(v3)]]);
    expect(record.decisions.every((d: any) => d.decidedBy && d.decidedAt)).toBe(true);
    const decided = (await reviewer().get('/admin/marketplace/decisions')).body.filter((d: any) => d.verificationId === id);
    expect(decided).toHaveLength(2);
    await expect(env.ownerDb.query(`DELETE FROM professional_verification_decisions WHERE verification_id = $1`, [id])).rejects.toThrow(/append-only/);
    await expect(env.ownerDb.query(`UPDATE professional_verification_files SET file_name = 'x' WHERE verification_id = $1`, [id])).rejects.toThrow(/append-only/);
    await expect(env.ownerDb.query(`UPDATE professional_verifications SET status = 'pending' WHERE id = $1`, [id])).rejects.toThrow(/final/);
    void secondReviewer;
  });

  it('a renewal of an approved document is a new application that inherits nothing', async () => {
    expect((await upload(id, pdf('onaydan sonra'))).body.error.code).toBe('INVALID_STATE');
    const next = (await submit('S-1', { replacesId: id })).body.id as string;
    const record = (await reviewer().get(`/admin/marketplace/verifications/${next}`)).body;
    expect(record).toMatchObject({ status: 'pending', file_sha256: null, versions: [], decisions: [], replaces_id: id });
    expect(record.replaces.decisions.at(-1)).toMatchObject({ decision: 'verified', fileSha256: sha(v3) });
    const old = (await reviewer().get(`/admin/marketplace/verifications/${id}`)).body;
    expect(old).toMatchObject({ status: 'verified', file_sha256: sha(v3) });
  });

  it('an old application without a file opens, shows no scan or review state, and follows the normal flow once a file arrives', async () => {
    const bare = (await submit('S-eski')).body.id as string;
    const record = (await reviewer().get(`/admin/marketplace/verifications/${bare}`)).body;
    expect(record).toMatchObject({ status: 'pending', file_sha256: null, file_scan: null, versions: [], decisions: [] });
    const file = pdf('sonradan eklenen');
    await upload(bare, file);
    expect((await open(bare)).body.error.code).toBe('FILE_SCAN_PENDING');
  });
});

describe('without a configured engine, and the engine protocol', () => {
  it('nothing becomes clean when no scanner is configured', async () => {
    const none = new FileScans(env.db, env.store, null);
    const id = (await submit('N-1')).body.id as string;
    const file = pdf('motorsuz');
    await upload(id, file);
    await env.ownerDb.query(`UPDATE file_scans SET next_attempt_at = now() WHERE status = 'pending'`);
    await none.drain();
    expect(await scanRow(sha(file))).toMatchObject({ status: 'pending', last_problem: 'not_configured' });
    expect((await none.status()).engine).toMatchObject({ ready: false, problem: 'not_configured' });
  });

  /** A fake daemon that answers each command with a fixed reply (or never). */
  const daemon = (reply: (command: string) => string | null) => new Promise<{ server: Server; port: number }>(done => {
    const server = createServer(socket => {
      let seen = Buffer.alloc(0);
      socket.on('error', () => {});
      socket.on('data', d => {
        seen = Buffer.concat([seen, d]);
        const command = seen.subarray(0, seen.indexOf(0)).toString();
        if (command === 'zINSTREAM' && !seen.subarray(-4).equals(Buffer.alloc(4))) return;
        const out = reply(command);
        if (out !== null) socket.end(out);
      });
    });
    server.listen(0, '127.0.0.1', () => done({ server, port: (server.address() as AddressInfo).port }));
  });

  it('only an exact "OK" is clean; anything else is a finding or no result', async () => {
    const cases: [string | null, string][] = [['stream: OK\0', 'clean'], ['stream: Eicar-Signature FOUND\0', 'found'], ['INSTREAM size limit exceeded. ERROR\0', 'no_result'],
      ['stream: OK', 'no_result'], ['', 'no_result'], [null, 'timeout']];
    for (const [reply, expected] of cases) {
      const { server, port } = await daemon(() => reply);
      const result = await new ClamdScanner('127.0.0.1', port, 400).scan(pdf('x')).then(v => (v.clean ? 'clean' : 'found'), (e: ScanError) => e.problem);
      expect([reply, result]).toEqual([reply, expected]);
      server.close();
    }
    await expect(new ClamdScanner('127.0.0.1', 1, 400).scan(pdf('x'))).rejects.toMatchObject({ problem: 'unreachable' });
  });

  it('readiness needs signature data', async () => {
    const ready = await daemon(() => 'ClamAV 1.4.3/27800/Mon Nov 30 08:22:10 2026\0');
    expect(await new ClamdScanner('127.0.0.1', ready.port, 400).info()).toEqual({ engine: 'ClamAV 1.4.3', signatureVersion: '27800', signatureDate: '2026-11-30T08:22:10.000Z' });
    const empty = await daemon(() => 'ClamAV 1.4.3\0');
    await expect(new ClamdScanner('127.0.0.1', empty.port, 400).info()).rejects.toMatchObject({ problem: 'no_result' });
    ready.server.close(); empty.server.close();
  });
});
