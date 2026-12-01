// Tatbikat için SENTETİK kayıt üretir (yalnız demo kipi): limit dışı ölçümle açılan bir vaka ve fotoğrafı,
// iki dosya sürümü olan ve ikinci sürümü karara bağlanmış bir uzman belgesi. Beklenen kimlik ve özetleri yazar.
//   node ornek-veri.mjs http://127.0.0.1:8080 <beklenen.json> [yalniz-belge]
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [adres = 'http://127.0.0.1:8080', cikti = 'beklenen.json', kip] = process.argv.slice(2);
mkdirSync(path.dirname(path.resolve(cikti)), { recursive: true });
const base = `${adres.replace(/\/$/, '')}/api`;
const sha = b => createHash('sha256').update(b).digest('hex');
const wait = ms => new Promise(r => setTimeout(r, ms));
async function api(method, path, { token, json, bytes, mime } = {}) {
  const r = await fetch(base + path, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(json ? { 'content-type': 'application/json' } : mime ? { 'content-type': mime } : {}) }, body: json ? JSON.stringify(json) : bytes });
  const body = (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : null;
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${body?.error?.code ?? ''} ${body?.error?.message ?? ''}`);
  return body;
}
async function login(email) {
  await api('POST', '/auth/email/start', { json: { email } });
  const code = JSON.stringify(await api('GET', `/dev/outbox/latest?email=${encodeURIComponent(email)}`)).match(/\b\d{6}\b/)?.[0];
  return (await api('POST', '/auth/email/verify', { json: { email, code } })).token;
}
function pdf(title) {
  const text = `BT /F1 20 Tf 60 760 Td (SENTETIK DENEME - ${title}) Tj ET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${text.length} >>\nstream\n${text}\nendstream`];
  let out = '%PDF-1.7\n'; const at = [];
  objects.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
/** 1×1 JPEG with a comment unique to this run. */
function jpeg(note) {
  const b = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
  const text = Buffer.from(`SENTETIK DENEME ${note}`);
  return Buffer.concat([b.subarray(0, 2), Buffer.from([0xff, 0xfe, 0, text.length + 2]), text, b.subarray(2)]);
}

const run = randomBytes(3).toString('hex');
const reviewer = await login('pazar@demo.goverhub.test');
for (let i = 0; ; i++) {
  const s = await api('GET', '/admin/scanner', { token: reviewer });
  if (s.engine?.ready) break;
  if (i > 180) throw new Error(`tarama motoru hazır olmadı: ${s.engine?.message}`);
  await wait(2000);
}

// ── Vaka: sahibin işletmesinde sıcaklık görevi, limit dışı ölçüm ve fotoğraf ──
const vakaKaydi = kip === 'yalniz-belge' ? {} : await (async () => {
  const owner = await login('sahip@demo.goverhub.test');
  const companies = await api('GET', '/companies', { token: owner });
  const co = companies[0].id;
  const listed = await api('GET', `/companies/${co}/tasks`, { token: owner });
  let task, req;
  for (const t of (Array.isArray(listed) ? listed : listed.tasks ?? listed.items ?? [])) {
    if (t.status !== 'open') continue;
    const d = await api('GET', `/companies/${co}/tasks/${t.id}`, { token: owner });
    // Yalnız bu betiğin sağlayabildiği kanıtları (ölçüm, fotoğraf, not) isteyen görev seçilir; belge ya da onay
    // isteyen sıcaklık görevi kapatılamaz ve listede hangisinin önce geldiği güne göre değişir.
    const gerekler = d.requirements ?? [];
    const olcum = gerekler.find(r => r.kind === 'measurement' && r.quantity === 'temperature');
    if (olcum && gerekler.every(r => r === olcum || r.kind === 'note' || (r.kind === 'photo' && r.min <= 1))) { req = olcum; task = t.id; break; }
  }
  if (!task) throw new Error('açık sıcaklık görevi bulunamadı');
  await api('POST', `/companies/${co}/tasks/${task}/measurements`, { token: owner, json: { quantity: 'temperature', value: 9, unit: req.unit ?? '°C', measuredAt: new Date().toISOString() } });
  const photo = jpeg(run);
  const ev = await api('POST', `/companies/${co}/tasks/${task}/evidence`, { token: owner, json: { kind: 'photo', mime: 'image/jpeg', sha256: sha(photo), sizeBytes: photo.length } });
  await api('PUT', `/companies/${co}/evidence/${ev.id}/content`, { token: owner, bytes: photo, mime: 'image/jpeg' });
  await api('POST', `/companies/${co}/tasks/${task}/evidence`, { token: owner, json: { kind: 'note', text: 'Sentetik tatbikat: dolap limit dışında ölçüldü.' } });
  await api('POST', `/companies/${co}/tasks/${task}/complete`, { token: owner, json: {} });
  const ncrs = await api('GET', `/companies/${co}/nonconformities`, { token: owner });
  const ncr = (Array.isArray(ncrs) ? ncrs : ncrs.items ?? ncrs.nonconformities).find(n => n.task_id === task || n.taskId === task);
  if (!ncr) throw new Error('limit dışı sonuçla tamamlanan görevden vaka açılmadı');
  return { vaka: ncr.id, kanitOzeti: sha(photo) };
})();

// ── Uzman belgesi: iki sürüm, karar ikinci sürümde ──
const expert = await login(`kurtarma-${run}@demo.goverhub.test`);
await api('POST', '/pro/profile', { token: expert, json: { kind: 'individual', displayName: `Kurtarma Tatbikatı ${run}`, headline: '', city: 'İstanbul' } });
const rec = await api('POST', '/pro/verifications', { token: expert, json: { kind: 'identity', issuer: 'Sentetik deneme kurumu', documentRef: `KURTARMA-${run}` } });
const clean = async digest => {
  for (let i = 0; i < 90; i++) {
    const v = (await api('GET', '/pro/verifications', { token: expert })).find(x => x.id === rec.id).versions.find(x => x.sha256 === digest);
    if (v?.scan.status === 'clean') return;
    await wait(1000);
  }
  throw new Error('belge taraması sonuçlanmadı');
};
const upload = async bytes => { await api('PUT', `/pro/verifications/${rec.id}/content?sha256=${sha(bytes)}&name=belge.pdf`, { token: expert, bytes, mime: 'application/pdf' }); await clean(sha(bytes)); return sha(bytes); };
const decide = async (decision, fileSha256) => {
  await api('GET', `/admin/marketplace/verifications/${rec.id}/content`, { token: reviewer });
  await api('POST', `/admin/marketplace/verifications/${rec.id}/decide`, { token: reviewer, json: { decision, checkMethod: 'sentetik deneme dosyasi', notes: 'Kurtarma tatbikati.', fileSha256 } });
};
const v1 = await upload(pdf(`surum 1 ${run}`));
await decide('changes_requested', v1);
const v2 = await upload(pdf(`surum 2 ${run}`));
await decide('verified', v2);

const beklenen = { ...vakaKaydi, belge: rec.id, belgeSurumu: 2, belgeOzeti: v2, kararSayisi: 2, uretim: new Date().toISOString() };
writeFileSync(cikti, JSON.stringify(beklenen, null, 2));
console.log(JSON.stringify(beklenen));
