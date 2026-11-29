import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { Db } from '../../src/db/pool';
import { migrate } from '../../src/db/migrate';
import { buildApp } from '../../src/http/app';
import { DevOutboxMailer } from '../../src/services/mail';
import { LocalStore } from '../../src/storage/local';
import { FileScans, type Scanner } from '../../src/services/filescan';

/**
 * Stand-in for the scan engine in tests: every file is clean, answered at once. Tests of the gate pass their own scanner;
 * the real engine is exercised separately against a running installation.
 */
export const cleanScanner: Scanner = {
  info: async () => ({ engine: 'Test tarayıcısı (taklit)', signatureVersion: '1', signatureDate: null }),
  scan: async () => ({ clean: true }),
};

/**
 * Acceptance tests run against a real PostgreSQL. Point them at a throwaway
 * database: the schema is dropped and rebuilt for every test file.
 *   TEST_DATABASE_URL        runtime role (not table owner, so RLS applies)
 *   TEST_DATABASE_OWNER_URL  owner role used for migrations and DB-level checks
 */
export function testUrls() {
  const app = process.env.TEST_DATABASE_URL, owner = process.env.TEST_DATABASE_OWNER_URL;
  if (!app || !owner) throw new Error('Set TEST_DATABASE_URL and TEST_DATABASE_OWNER_URL (see server/README.md).');
  return { app, owner };
}

export async function freshEnv(opts: { demoMode?: boolean; allowExampleRules?: boolean; mfaRequiredForPlatform?: boolean; demoLoginDomain?: string; legislation?: import('../../src/services/legislation').LegislationConfig; llm?: import('../../src/services/llm').LlmConfig | null;
  /** null: no scanner configured. `inlineScan: false` leaves scanning to the test (call scans.drain()). */
  scanner?: Scanner | null; inlineScan?: boolean } = {}) {
  const urls = testUrls();
  const owner = new pg.Client({ connectionString: urls.owner });
  await owner.connect();
  await owner.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await owner.end();
  await migrate(urls.owner);
  const db = Db.connect(urls.app);
  const dir = await mkdtemp(join(tmpdir(), 'gh-evidence-'));
  const store = new LocalStore(dir);
  const config = {
    demoMode: opts.demoMode ?? true, allowExampleRules: opts.allowExampleRules ?? true, maxUploadBytes: 15 * 1024 * 1024,
    // Test-only key; real deployments read MFA_ENCRYPTION_KEY from the environment.
    mfaEncryptionKey: Buffer.alloc(32, 7).toString('base64'),
    mfaRequiredForPlatform: opts.mfaRequiredForPlatform ?? false,
    demoLoginDomain: opts.demoLoginDomain,
    llm: opts.llm ?? null,
  };
  const scans = new FileScans(db, store, opts.scanner === undefined ? cleanScanner : opts.scanner, () => {}, opts.inlineScan ?? true);
  // Without inline scanning nothing runs behind the test's back: no scan starts until it calls drain().
  if (opts.inlineScan === false) scans.kick = () => {};
  const app = buildApp({ db, store, mailer: new DevOutboxMailer(db), config, legislation: opts.legislation, scans });
  /** Direct connection as the owner, for assertions the API deliberately cannot make. */
  const ownerDb = new pg.Client({ connectionString: urls.owner });
  await ownerDb.connect();
  return {
    db, app, store, scans, evidenceDir: dir, ownerDb,
    async close() { await app.close(); await db.close(); await ownerDb.end(); },
  };
}

export type Env = Awaited<ReturnType<typeof freshEnv>>;

/** Tiny HTTP helper around fastify.inject. */
export function client(env: Env, token: string) {
  const call = async (method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, body?: unknown, headers: Record<string, string> = {}) => {
    const isBuf = Buffer.isBuffer(body);
    const res = await env.app.inject({
      method, url, payload: isBuf ? body : body === undefined ? undefined : JSON.stringify(body),
      headers: { authorization: `Bearer ${token}`, ...(isBuf ? {} : body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    });
    const json = String(res.headers['content-type'] ?? '').includes('json');
    return { status: res.statusCode, body: res.body ? (json ? JSON.parse(res.body) : res.rawPayload) : null, headers: res.headers };
  };
  return {
    get: (url: string) => call('GET', url),
    post: (url: string, body?: unknown, headers?: Record<string, string>) => call('POST', url, body ?? {}, headers),
    put: (url: string, body: Buffer, mime: string) => call('PUT', url, body, { 'content-type': mime }),
    patch: (url: string, body: unknown) => call('PATCH', url, body),
    putJson: (url: string, body: unknown) => call('PUT', url, body),
  };
}

/** A minimal valid JPEG header followed by arbitrary bytes. */
export const fakeJpeg = (seed: string) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(seed)]);

/** GH-07: a cold-chain case in a product sector closes only after a product decision. These tests are about other things, so they record the authorized "no product effect" assessment. */
export async function noProductEffect(by: ReturnType<typeof client>, ncrPath: string, assessorId: string) {
  const a = await by.post(`${ncrPath}/product-assessments`, { product: 'Etkilenen ürün yok', quantity: 0, unit: 'adet', quantityUnknown: false, firstAction: 'İçerik kontrol edildi, ürün etkilenmedi.', assessorId });
  if (a.status !== 201) throw new Error(`product assessment failed: ${a.status} ${JSON.stringify(a.body)}`);
  const d = await by.post(`${ncrPath}/product-assessments/${a.body.id}/decision`, { decision: 'no_product_effect', rationale: 'Ürün sıcaklığı ölçüldü; güvenli aralıktan çıkmadı, ürün etkilenmedi.' });
  if (d.status !== 200) throw new Error(`product decision failed: ${d.status} ${JSON.stringify(d.body)}`);
}
