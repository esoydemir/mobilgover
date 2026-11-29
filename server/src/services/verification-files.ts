import type { Db } from '../db/pool';
import type { Tx } from '../db/pool';
import { AppError, conflict, forbidden, notFound } from '../domain/errors';
import type { Principal } from '../domain/permissions';
import { contentMatchesMime, sha256Hex, type EvidenceStore } from '../storage/local';
import { appendAudit } from './audit';
import { FileReadError, renderPdfPage } from './filetext';
import { assertClean, enqueueScan, scanStates, type ScanState } from './filescan';

/*
 * The document file behind a professional verification record. Readable by the expert who sent it and by a marketplace
 * reviewer, nobody else: businesses see the outcome of a check, never the identity document itself.
 * While the application is open the expert may add a newer version; earlier versions, who sent them and every decision stay.
 * Nothing here is opened before its scan is clean (filescan.ts).
 */

async function ownRecord(tx: Tx, p: Principal, id: string) {
  const v = (await tx.query(
    `SELECT v.id, v.profile_id, v.status, v.file_sha256, pp.status AS profile_status FROM professional_verifications v
       JOIN professional_profiles pp ON pp.id = v.profile_id WHERE v.id = $1 AND pp.user_id = $2`, [id, p.userId])).rows[0];
  if (!v) throw notFound('Belge kaydı');
  return v;
}

export type FileVersion = { version: number; sha256: string; mime: string; size: number; fileName: string | null; uploadedBy: string; uploadedAt: string; scan: ScanState };
export type DecisionRecord = { decision: 'verified' | 'rejected' | 'changes_requested'; fileVersion: number | null; fileSha256: string | null; checkMethod: string | null; notes: string; decidedBy: string; decidedAt: string };

/** Every version and every decision of the given applications. */
export async function verificationHistory(tx: Tx, ids: string[]) {
  const files = ids.length ? (await tx.query(
    `SELECT f.verification_id, f.version, f.sha256, f.mime, f.size, f.file_name, f.uploaded_at, u.display_name AS uploaded_by FROM professional_verification_files f
       JOIN users u ON u.id = f.uploaded_by WHERE f.verification_id = ANY($1::uuid[]) ORDER BY f.version`, [ids])).rows : [];
  const decisions = ids.length ? (await tx.query(
    `SELECT d.verification_id, d.decision, d.file_version, d.file_sha256, d.check_method, d.notes, d.decided_at, u.display_name AS decided_by FROM professional_verification_decisions d
       JOIN users u ON u.id = d.decided_by WHERE d.verification_id = ANY($1::uuid[]) ORDER BY d.decided_at`, [ids])).rows : [];
  const scan = await scanStates(tx, files.map(f => f.sha256));
  return (id: string) => ({
    versions: files.filter(f => f.verification_id === id).map((f): FileVersion => ({ version: f.version, sha256: f.sha256, mime: f.mime, size: Number(f.size), fileName: f.file_name,
      uploadedBy: f.uploaded_by, uploadedAt: f.uploaded_at, scan: scan(f.sha256)! })),
    decisions: decisions.filter(d => d.verification_id === id).map((d): DecisionRecord => ({ decision: d.decision, fileVersion: d.file_version, fileSha256: d.file_sha256, checkMethod: d.check_method,
      notes: d.notes, decidedBy: d.decided_by, decidedAt: d.decided_at })),
  });
}

const decided = () => conflict('INVALID_STATE', 'Bu başvuru karara bağlanmış; dosyası değişmez. Yenilenen belge için bu kaydın yerine geçen yeni bir başvuru gönder.');
const open = (status: string) => status === 'pending' || status === 'changes_requested';
/** The name as the expert's device gave it, kept only for recognising the file. */
const cleanName = (name: string | null | undefined) => name?.replace(/[\u0000-\u001f\u007f\\/]+/g, ' ').trim().slice(0, 160) || null;

/** Stores a version only if the bytes match the digest the expert's device declared and the declared type. */
export async function uploadVerificationFile(db: Db, store: EvidenceStore, p: Principal, id: string, b: { mime: string; declaredSha256: string; bytes: Buffer; fileName?: string | null }) {
  const v = await db.system(tx => ownRecord(tx, p, id));
  if (v.profile_status !== 'active') throw forbidden('Profil askıya alınmış.');
  const actual = sha256Hex(b.bytes);
  if (actual !== b.declaredSha256) throw new AppError(422, 'UPLOAD_REJECTED', 'Yüklenen dosyanın özeti beyan edilen özetle eşleşmiyor (yarım veya değişmiş yükleme).');
  if (!contentMatchesMime(b.mime, b.bytes)) throw new AppError(422, 'UPLOAD_REJECTED', 'Dosya içeriği bildirilen türle uyuşmuyor.');

  /** The same file sent again (the first answer was lost) changes nothing and records nothing twice. */
  const settled = async (tx: Tx, current: { status: string; file_sha256: string | null }) => {
    const known = (await tx.query(`SELECT version FROM professional_verification_files WHERE verification_id = $1 AND sha256 = $2`, [id, actual])).rows[0];
    if (known && current.file_sha256 === actual) return { id, status: 'stored' as const, sha256: actual, version: known.version as number };
    if (known) throw conflict('FILE_ALREADY_ATTACHED', `Bu dosya bu başvuruya daha önce sürüm ${known.version} olarak gönderildi. Güncel belge farklıysa onu seç.`);
    if (!open(current.status)) throw decided();
    const elsewhere = (await tx.query(`SELECT o.document_ref FROM professional_verification_files f JOIN professional_verifications o ON o.id = f.verification_id
       WHERE o.profile_id = $1 AND o.id <> $2 AND f.sha256 = $3 AND o.file_sha256 = $3 AND o.status IN ('pending','changes_requested') LIMIT 1`, [v.profile_id, id, actual])).rows[0];
    if (elsewhere) throw conflict('FILE_IN_OTHER_APPLICATION', `Bu dosya açık olan “${elsewhere.document_ref}” başvurunda zaten var; aynı belge için ikinci başvuru açılmaz.`);
    return null;
  };
  const already = await db.system(tx => settled(tx, v));
  if (already) return already;

  // The digest is part of the key: an unfinished earlier attempt with other bytes never blocks or gets overwritten.
  const key = `professional/${v.profile_id}/${id}/${actual}`;
  try { await store.put(key, b.bytes); } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    const existing = await store.get(key);
    if (!existing || sha256Hex(existing) !== actual) throw conflict('EVIDENCE_FILE_CONFLICT', 'Bu kayıt için farklı içerikte bir dosya zaten var; kayıt değiştirilmedi.');
  }
  return db.system(async tx => {
    const cur = (await tx.query(`SELECT status, file_sha256 FROM professional_verifications WHERE id = $1 FOR UPDATE`, [id])).rows[0];
    const raced = await settled(tx, cur);
    if (raced) return raced;
    const version = (await tx.query(`SELECT COALESCE(max(version), 0) + 1 AS n FROM professional_verification_files WHERE verification_id = $1`, [id])).rows[0].n as number;
    await tx.query(`INSERT INTO professional_verification_files (verification_id, version, file_name, mime, sha256, size, storage_key, uploaded_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, version, cleanName(b.fileName), b.mime, actual, b.bytes.length, key, p.userId]);
    // A requested correction is answered: the application waits for review again. The request itself stays in the decisions.
    await tx.query(`UPDATE professional_verifications SET file_mime = $2, file_sha256 = $3, file_size = $4, file_storage_key = $5, file_stored_at = clock_timestamp(),
        status = 'pending', check_method = NULL, notes = NULL, checked_by = NULL, checked_at = NULL WHERE id = $1`, [id, b.mime, actual, b.bytes.length, key]);
    await enqueueScan(tx, actual, key);
    await appendAudit(tx, { companyId: null, actorId: p.userId, eventType: 'pro.verification_file_stored', entityType: 'professional_verification', entityId: id,
      payload: { sha256: actual, size: b.bytes.length, mime: b.mime, version, previousSha256: cur.file_sha256 } });
    return { id, status: 'stored' as const, sha256: actual, version };
  });
}

/** A version (the newest unless one is named) is served only after a clean scan and while it still matches its digest; a reviewer's look is recorded. */
export async function readVerificationFile(db: Db, store: EvidenceStore, p: Principal, id: string, as: 'owner' | 'reviewer', opts: { record?: boolean; sha256?: string | null } = {}) {
  if (as === 'reviewer' && !p.platformRoles.includes('marketplace_reviewer')) throw forbidden();
  const v = await db.system(async tx => {
    if (as === 'owner') await ownRecord(tx, p, id);
    const r = (await tx.query(
      `SELECT v.file_sha256 AS current, f.version, f.mime, f.sha256, f.storage_key FROM professional_verifications v
         LEFT JOIN professional_verification_files f ON f.verification_id = v.id AND f.sha256 = COALESCE($2, v.file_sha256) WHERE v.id = $1`, [id, opts.sha256 ?? null])).rows[0];
    if (!r) throw notFound('Belge kaydı');
    if (!r.current) throw conflict('EVIDENCE_NOT_STORED', 'Bu kayda belge dosyası eklenmemiş.');
    if (!r.storage_key) throw notFound('Belge sürümü');
    await assertClean(tx, r.sha256);
    return r;
  });
  const bytes = await store.get(v.storage_key);
  if (!bytes) throw notFound('Belge dosyası');
  if (sha256Hex(bytes) !== v.sha256) throw conflict('EVIDENCE_FILE_CONFLICT', 'Saklanan dosya kayıttaki özetle eşleşmiyor; bu dosyaya dayanarak karar verme.');
  if (as === 'reviewer' && opts.record !== false) {
    await db.system(tx => appendAudit(tx, { companyId: null, actorId: p.userId, eventType: 'pro.verification_file_opened', entityType: 'professional_verification', entityId: id,
      payload: { sha256: v.sha256, version: v.version } }));
  }
  return { mime: v.mime as string, bytes, sha256: v.sha256 as string, version: v.version as number };
}

/** A page of the PDF as a picture for the reviewer's screen. Opening the document is recorded once, with its first page. */
export async function verificationFilePage(db: Db, store: EvidenceStore, p: Principal, id: string, page: number, sha256?: string | null) {
  const f = await readVerificationFile(db, store, p, id, 'reviewer', { record: page === 1, sha256 });
  if (f.mime !== 'application/pdf') throw conflict('NOT_A_PDF', 'Bu dosya PDF değil.');
  let r;
  try { r = await renderPdfPage(f.bytes, page); } catch (e) {
    if (e instanceof FileReadError) throw new AppError(422, 'PREVIEW_UNAVAILABLE', 'Bu PDF sayfa olarak gösterilemiyor; dosyanın kendisini aç.');
    throw e;
  }
  if (!r) throw notFound('Sayfa');
  return { mime: 'image/png', bytes: r.png, sha256: f.sha256, pages: r.pages };
}
