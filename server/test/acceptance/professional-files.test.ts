import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkRestored } from '../../src/ops/backup';
import { seedDemoCompany, seedPlatform } from '../../src/seed/demo';
import { createSession } from '../../src/services/principal';
import { client, freshEnv, type Env } from '../support/env';

/** The document file behind an expert's verification record. Real HTTP + real PostgreSQL; documents are synthetic. */
let env: Env;
let platform: Awaited<ReturnType<typeof seedPlatform>>;
let demo: Awaited<ReturnType<typeof seedDemoCompany>>;
let pro: string, other: string;
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const pdf = (seed: string) => Buffer.from(`%PDF-1.4\n% sentetik belge ${seed}\n%%EOF`);
const newUser = (name: string) => env.db.system(async tx => createSession(tx, (await tx.query(`INSERT INTO users (display_name) VALUES ($1) RETURNING id`, [name])).rows[0].id));
const reviewer = () => client(env, platform.marketReviewer.token);
const upload = (token: string, id: string, bytes: Buffer, declared = sha(bytes), mime = 'application/pdf') =>
  client(env, token).put(`/pro/verifications/${id}/content?sha256=${declared}`, bytes, mime);
const submit = async (documentRef: string) => (await client(env, pro).post('/pro/verifications', { kind: 'identity', issuer: 'Örnek kurum', documentRef })).body.id as string;
const events = async (id: string, type: string) => (await env.ownerDb.query(`SELECT count(*)::int AS n FROM audit_events WHERE entity_id = $1 AND event_type = $2`, [id, type])).rows[0].n;

beforeAll(async () => {
  env = await freshEnv();
  platform = await seedPlatform(env.db);
  demo = await seedDemoCompany(env.db);
  pro = await newUser('Usta Ali');
  other = await newUser('Gazcı Veli');
  for (const [t, n] of [[pro, 'Usta Ali'], [other, 'Gazcı Veli']] as const) await client(env, t).post('/pro/profile', { kind: 'individual', displayName: n, headline: '', city: 'İstanbul' });
});
afterAll(async () => { await env?.close(); });

describe('verification document files', () => {
  let id: string;
  const doc = pdf('kimlik-1');

  it('only the sender can attach, and the bytes must match the declared digest and type', async () => {
    id = await submit('K-1');
    expect((await upload(other, id, doc)).status).toBe(404);
    expect((await upload(demo.users.owner.token, id, doc)).status).toBe(404);
    expect((await upload(pro, id, doc, sha(pdf('başka')))).body.error.code).toBe('UPLOAD_REJECTED');
    expect((await upload(pro, id, Buffer.from('düz metin'))).body.error.code).toBe('UPLOAD_REJECTED');
    expect((await client(env, pro).get('/pro/verifications')).body[0]).toMatchObject({ id, file_mime: null });
    expect((await upload(pro, id, doc)).body).toMatchObject({ status: 'stored', sha256: sha(doc) });
    expect((await client(env, pro).get('/pro/verifications')).body[0]).toMatchObject({ id, file_mime: 'application/pdf', file_size: doc.length });
  });

  it('sending the same file again records nothing twice; a different file is a new version and the earlier one is kept', async () => {
    expect((await upload(pro, id, doc)).status).toBe(200);
    expect(await events(id, 'pro.verification_file_stored')).toBe(1);
    const rec = await submit('K-surum');
    await upload(pro, rec, pdf('surum-1'));
    expect((await upload(pro, rec, pdf('surum-2'))).body).toMatchObject({ status: 'stored', version: 2 });
    expect((await upload(pro, rec, pdf('surum-1'))).body.error.code).toBe('FILE_ALREADY_ATTACHED');
    const old = await client(env, pro).get(`/pro/verifications/${rec}/content?v=${sha(pdf('surum-1'))}`);
    expect(old.headers['x-content-sha256']).toBe(sha(pdf('surum-1')));
    const kept = (await env.ownerDb.query(`SELECT version, sha256 FROM professional_verification_files WHERE verification_id = $1 ORDER BY version`, [rec])).rows;
    expect(kept).toEqual([{ version: 1, sha256: sha(pdf('surum-1')) }, { version: 2, sha256: sha(pdf('surum-2')) }]);
    await expect(env.ownerDb.query(`UPDATE professional_verifications SET file_sha256 = $2 WHERE id = $1`, [id, sha(pdf('x'))])).rejects.toThrow(/immutable/);
  });

  it('the sender and a marketplace reviewer read it; businesses and other experts do not; a reviewer look is recorded', async () => {
    const mine = await client(env, pro).get(`/pro/verifications/${id}/content`);
    expect(mine.status).toBe(200);
    expect(Buffer.compare(mine.body as Buffer, doc)).toBe(0);
    expect(mine.headers['cache-control']).toBe('private, no-store');
    for (const t of [other, demo.users.owner.token]) {
      expect((await client(env, t).get(`/pro/verifications/${id}/content`)).status).toBe(404);
      expect((await client(env, t).get(`/admin/marketplace/verifications/${id}/content`)).status).toBe(403);
    }
    const seen = await reviewer().get(`/admin/marketplace/verifications/${id}/content`);
    expect(seen.headers['x-content-sha256']).toBe(sha(doc));
    expect(await events(id, 'pro.verification_file_opened')).toBe(1);
    const queued = (await reviewer().get('/admin/marketplace/queue')).body.verifications.find((v: any) => v.id === id);
    expect(queued).toMatchObject({ file_mime: 'application/pdf', file_sha256: sha(doc) });
    expect(queued).not.toHaveProperty('file_storage_key');
    const profile = (await client(env, pro).get('/pro/profile')).body;
    expect(JSON.stringify(profile)).not.toContain(sha(doc));
  });

  it('no other platform role and no unrelated business opens, compares, decides or reaches an earlier version', async () => {
    const rec = await submit('K-roller');
    await upload(pro, rec, pdf('rol-1')); await upload(pro, rec, pdf('rol-2'));
    const old = `?v=${sha(pdf('rol-1'))}`;
    const rival = await seedDemoCompany(env.db, { name: 'İkinci İşletme (DEMO)' });
    const outsiders = [platform.admin.token, platform.author.token, platform.reviewer.token, rival.users.owner.token, rival.users.manager.token, rival.users.staff.token, rival.users.expert.token];
    for (const t of outsiders) {
      for (const url of [`/admin/marketplace/verifications/${rec}/content`, `/admin/marketplace/verifications/${rec}/content${old}`, `/admin/marketplace/verifications/${rec}/pages/1`,
        `/admin/marketplace/verifications/${rec}`, '/admin/marketplace/queue', '/admin/marketplace/decisions']) expect([url, (await client(env, t).get(url)).status]).toEqual([url, 403]);
      expect((await client(env, t).get(`/pro/verifications/${rec}/content${old}`)).status).toBe(404);
      expect((await client(env, t).post(`/admin/marketplace/verifications/${rec}/decide`, { decision: 'verified', checkMethod: 'yetkisiz deneme', notes: '', fileSha256: sha(pdf('rol-2')) })).status).toBe(403);
      expect((await upload(t, rec, pdf('yabancı'))).status).toBe(404);
    }
    expect((await client(env, pro).get('/pro/verifications')).body.find((v: any) => v.id === rec).versions).toHaveLength(2);
    expect((await reviewer().get(`/admin/marketplace/verifications/${rec}/content${old}`)).headers['x-content-sha256']).toBe(sha(pdf('rol-1')));
    expect(await events(rec, 'pro.verification_decided')).toBe(0);
  });

  it('the reviewer gets PDF pages as pictures; the look is recorded once, and nobody else gets them', async () => {
    const paged = await submit('K-sayfa');
    const bytes = await new Promise<Buffer>(done => { const d = new PDFDocument(); const parts: Buffer[] = []; d.on('data', (c: Buffer) => parts.push(c)); d.on('end', () => done(Buffer.concat(parts))); d.text('Sentetik belge, sayfa 1'); d.addPage().text('sayfa 2'); d.end(); });
    await upload(pro, paged, bytes);
    const page = (token: string, n: number) => client(env, token).get(`/admin/marketplace/verifications/${paged}/pages/${n}`);
    const first = await page(platform.marketReviewer.token, 1);
    expect(first.status).toBe(200);
    expect(first.headers).toMatchObject({ 'content-type': 'image/png', 'x-page-count': '2', 'x-content-sha256': sha(bytes) });
    expect((first.body as Buffer).subarray(1, 4).toString()).toBe('PNG');
    expect((await page(platform.marketReviewer.token, 2)).status).toBe(200);
    expect((await page(platform.marketReviewer.token, 3)).status).toBe(404);
    expect((await page(pro, 1)).status).toBe(403);
    expect((await page(demo.users.owner.token, 1)).status).toBe(403);
    expect(await events(paged, 'pro.verification_file_opened')).toBe(1);
    const broken = await submit('K-bozuk');
    await upload(pro, broken, pdf('yapısı bozuk'));
    expect((await reviewer().get(`/admin/marketplace/verifications/${broken}/pages/1`)).body.error.code).toBe('PREVIEW_UNAVAILABLE');
  });

  it('a decision taken on a screen without the newly attached file is refused', async () => {
    const late = await submit('K-2');
    const decide = (fileSha256: string | null) => reviewer().post(`/admin/marketplace/verifications/${late}/decide`, { decision: 'verified', checkMethod: 'belge dosyası incelendi', fileSha256 });
    await upload(pro, late, pdf('geç'));
    expect((await decide(null)).body.error.code).toBe('FILE_CHANGED');
    expect((await decide(sha(pdf('geç')))).body.error.code).toBe('FILE_NOT_OPENED');
    expect((await reviewer().get(`/admin/marketplace/verifications/${late}/content`)).status).toBe(200);
    expect((await decide(sha(pdf('geç')))).status).toBe(200);
  });

  it('a decided record never gains a file; a record without one says so', async () => {
    const bare = await submit('K-3');
    expect((await reviewer().get(`/admin/marketplace/verifications/${bare}/content`)).body.error.code).toBe('EVIDENCE_NOT_STORED');
    await reviewer().post(`/admin/marketplace/verifications/${bare}/decide`, { decision: 'rejected', checkMethod: 'belge gönderilmedi', fileSha256: null });
    expect((await upload(pro, bare, pdf('sonradan'))).body.error.code).toBe('INVALID_STATE');
  });

  it('the integrity check covers these files, and an altered file is neither served nor reported intact', async () => {
    const check = () => checkRestored({ ownerUrl: process.env.TEST_DATABASE_OWNER_URL!, evidenceDir: env.evidenceDir });
    expect((await check()).checks.filter(c => !c.ok)).toEqual([]);
    const key = (await env.ownerDb.query(`SELECT file_storage_key AS k FROM professional_verifications WHERE id = $1`, [id])).rows[0].k as string;
    await writeFile(join(env.evidenceDir, key), pdf('değiştirildi'));
    const after = await check();
    expect(after.ok).toBe(false);
    expect(after.checks.find(c => c.name.startsWith('kayıtlı kanıtların dosyaları'))!.detail).toContain(id);
    expect((await reviewer().get(`/admin/marketplace/verifications/${id}/content`)).body.error.code).toBe('EVIDENCE_FILE_CONFLICT');
  });
});
