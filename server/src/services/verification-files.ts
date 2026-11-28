import type { Db } from '../db/pool';
import type { Tx } from '../db/pool';
import { AppError, conflict, forbidden, notFound } from '../domain/errors';
import type { Principal } from '../domain/permissions';
import { contentMatchesMime, sha256Hex, type EvidenceStore } from '../storage/local';
import { appendAudit } from './audit';
import { FileReadError, renderPdfPage } from './filetext';

/*
 * The document file behind a professional verification record. Readable by the expert who sent it and by a marketplace
 * reviewer, nobody else: businesses see the outcome of a check, never the identity document itself.
 */

async function ownRecord(tx: Tx, p: Principal, id: string) {
  const v = (await tx.query(
    `SELECT v.id, v.profile_id, v.status, v.file_sha256, pp.status AS profile_status FROM professional_verifications v
       JOIN professional_profiles pp ON pp.id = v.profile_id WHERE v.id = $1 AND pp.user_id = $2`, [id, p.userId])).rows[0];
  if (!v) throw notFound('Belge kaydı');
  return v;
}

const decided = () => conflict('INVALID_STATE', 'Bu kayıt karara bağlanmış; dosya eklenemez. Belgeyi yeni bir kayıt olarak gönder.');

/** Stores the file only if the bytes match the digest the expert's device declared and the declared type. */
export async function uploadVerificationFile(db: Db, store: EvidenceStore, p: Principal, id: string, b: { mime: string; declaredSha256: string; bytes: Buffer }) {
  const v = await db.system(tx => ownRecord(tx, p, id));
  if (v.profile_status !== 'active') throw forbidden('Profil askıya alınmış.');
  const actual = sha256Hex(b.bytes);
  if (actual !== b.declaredSha256) throw new AppError(422, 'UPLOAD_REJECTED', 'Yüklenen dosyanın özeti beyan edilen özetle eşleşmiyor (yarım veya değişmiş yükleme).');
  if (!contentMatchesMime(b.mime, b.bytes)) throw new AppError(422, 'UPLOAD_REJECTED', 'Dosya içeriği bildirilen türle uyuşmuyor.');
  const done = { id, status: 'stored' as const, sha256: actual };
  // The same file sent again (the first answer was lost) changes nothing and records nothing twice.
  const attached = (sha: string) => {
    if (sha === actual) return done;
    throw conflict('FILE_ALREADY_ATTACHED', 'Bu kayda zaten bir dosya eklenmiş; dosya değiştirilmez. Yeni belgeyi ayrı bir kayıt olarak gönder.');
  };
  if (v.file_sha256) return attached(v.file_sha256);
  if (v.status !== 'pending') throw decided();

  // The digest is part of the key: an unfinished earlier attempt with other bytes never blocks or gets overwritten.
  const key = `professional/${v.profile_id}/${id}/${actual}`;
  try { await store.put(key, b.bytes); } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    const existing = await store.get(key);
    if (!existing || sha256Hex(existing) !== actual) throw conflict('EVIDENCE_FILE_CONFLICT', 'Bu kayıt için farklı içerikte bir dosya zaten var; kayıt değiştirilmedi.');
  }
  return db.system(async tx => {
    const cur = (await tx.query(`SELECT status, file_sha256 FROM professional_verifications WHERE id = $1 FOR UPDATE`, [id])).rows[0];
    if (cur.file_sha256) return attached(cur.file_sha256);
    if (cur.status !== 'pending') throw decided();
    await tx.query(`UPDATE professional_verifications SET file_mime = $2, file_sha256 = $3, file_size = $4, file_storage_key = $5, file_stored_at = clock_timestamp() WHERE id = $1`,
      [id, b.mime, actual, b.bytes.length, key]);
    await appendAudit(tx, { companyId: null, actorId: p.userId, eventType: 'pro.verification_file_stored', entityType: 'professional_verification', entityId: id, payload: { sha256: actual, size: b.bytes.length, mime: b.mime } });
    return done;
  });
}

/** A file is served only while it still matches its recorded digest; a reviewer's look at someone's document is itself recorded. */
export async function readVerificationFile(db: Db, store: EvidenceStore, p: Principal, id: string, as: 'owner' | 'reviewer', opts: { record?: boolean } = {}) {
  if (as === 'reviewer' && !p.platformRoles.includes('marketplace_reviewer')) throw forbidden();
  const v = await db.system(async tx => {
    if (as === 'owner') await ownRecord(tx, p, id);
    const r = (await tx.query(`SELECT file_mime, file_sha256, file_storage_key FROM professional_verifications WHERE id = $1`, [id])).rows[0];
    if (!r) throw notFound('Belge kaydı');
    if (!r.file_storage_key) throw conflict('EVIDENCE_NOT_STORED', 'Bu kayda belge dosyası eklenmemiş.');
    return r;
  });
  const bytes = await store.get(v.file_storage_key);
  if (!bytes) throw notFound('Belge dosyası');
  if (sha256Hex(bytes) !== v.file_sha256) throw conflict('EVIDENCE_FILE_CONFLICT', 'Saklanan dosya kayıttaki özetle eşleşmiyor; bu dosyaya dayanarak karar verme.');
  if (as === 'reviewer' && opts.record !== false) {
    await db.system(tx => appendAudit(tx, { companyId: null, actorId: p.userId, eventType: 'pro.verification_file_opened', entityType: 'professional_verification', entityId: id, payload: { sha256: v.file_sha256 } }));
  }
  return { mime: v.file_mime as string, bytes, sha256: v.file_sha256 as string };
}

/** A page of the PDF as a picture for the reviewer's screen. Opening the document is recorded once, with its first page. */
export async function verificationFilePage(db: Db, store: EvidenceStore, p: Principal, id: string, page: number) {
  const f = await readVerificationFile(db, store, p, id, 'reviewer', { record: page === 1 });
  if (f.mime !== 'application/pdf') throw conflict('NOT_A_PDF', 'Bu dosya PDF değil.');
  let r;
  try { r = await renderPdfPage(f.bytes, page); } catch (e) {
    if (e instanceof FileReadError) throw new AppError(422, 'PREVIEW_UNAVAILABLE', 'Bu PDF sayfa olarak gösterilemiyor; dosyanın kendisini aç.');
    throw e;
  }
  if (!r) throw notFound('Sayfa');
  return { mime: 'image/png', bytes: r.png, sha256: f.sha256, pages: r.pages };
}
