// Gerçek tarama motoruyla uçtan uca denetim (yalnız DEMO_MODE ortamı; sentetik dosyalar, gerçek kişi yok).
//   node tarama-denetimi.mjs http://127.0.0.1:8080 [-- docker compose argümanları]
// "--" sonrası verilirse tarayıcı durdurulup yeniden başlatılarak kesinti ve toparlanma da denenir, ör.:
//   node tarama-denetimi.mjs http://127.0.0.1:8080 -- -f compose.yaml
// Standart zararsız deneme imzası (EICAR) yalnız bellekte bir PDF'in içine konur; diske yazılmaz.
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';

const argv = process.argv.slice(2);
const base = `${(argv[0] ?? 'http://127.0.0.1:8080').replace(/\/$/, '')}/api`;
const compose = argv.includes('--') ? argv.slice(argv.indexOf('--') + 1) : null;
const sha = b => createHash('sha256').update(b).digest('hex');
const wait = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); if (!ok) failed++; };

async function api(method, path, { token, json, bytes, mime } = {}) {
  const res = await fetch(base + path, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(json ? { 'content-type': 'application/json' } : mime ? { 'content-type': mime } : {}) },
    body: json ? JSON.stringify(json) : bytes });
  const type = res.headers.get('content-type') ?? '';
  return { status: res.status, headers: res.headers, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}
async function login(email) {
  await api('POST', '/auth/email/start', { json: { email } });
  const outbox = await api('GET', `/dev/outbox/latest?email=${encodeURIComponent(email)}`);
  const code = JSON.stringify(outbox.body).match(/\b\d{6}\b/)?.[0];
  const r = await api('POST', '/auth/email/verify', { json: { email, code } });
  if (!r.body.token) throw new Error(`giriş yapılamadı (${r.status})`);
  return r.body.token;
}

/** A small, valid one-page PDF; `attachment` is placed in it as an embedded file. */
function pdf(title, attachment) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R' + (attachment ? ' /Names << /EmbeddedFiles << /Names [(ek.com) 6 0 R] >> >>' : '') + ' >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const text = `BT /F1 20 Tf 60 760 Td (SENTETIK DENEME - ${title}) Tj ET`;
  objects.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  if (attachment) objects.push('<< /Type /Filespec /F (ek.com) /EF << /F 7 0 R >> >>', `<< /Type /EmbeddedFile /Length ${attachment.length} >>\nstream\n${attachment}\nendstream`);
  let out = '%PDF-1.7\n'; const at = [];
  objects.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
/** A small real JPEG (a drawn rectangle) with a comment unique to this run, so it is scanned afresh. */
function jpeg(note) {
  const base = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAoAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDu6KKxNF0jS5dEsJJNNs3d7aNmZoFJJKjJJxWZJt0VR/sXSf8AoF2P/gOn+FH9i6T/ANAux/8AAdP8KAL1FUf7F0n/AKBdj/4Dp/hR/Yuk/wDQLsf/AAHT/CgC9RVH+xdJ/wCgXY/+A6f4UaF/yANO/wCvWL/0EUAXqo6F/wAgDTv+vWL/ANBFXqo6F/yANO/69Yv/AEEUAXqKKKYBRRRQAVR0L/kAad/16xf+gir1UdC/5AGnf9esX/oIpAXqo/2LpP8A0C7H/wAB0/woopgH9i6T/wBAux/8B0/wo/sXSf8AoF2P/gOn+FFFIA/sXSf+gXY/+A6f4Uf2LpP/AEC7H/wHT/CiigA/sXSf+gXY/wDgOn+FXI0SKNY40VEQBVVRgADoAKKKYH//2Q==', 'base64');
  const text = Buffer.from(`SENTETIK DENEME ${note}`); const head = Buffer.from([0xff, 0xfe, 0, text.length + 2]);
  return Buffer.concat([base.subarray(0, 2), head, text, base.subarray(2)]);
}
const eicar = ['X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-', 'ANTIVIRUS-TEST-FILE!$H+H*'].join('');

const run = randomBytes(3).toString('hex');
const expert = await login(`tarama-${run}@demo.goverhub.test`);
const reviewer = await login('pazar@demo.goverhub.test');
await api('POST', '/pro/profile', { token: expert, json: { kind: 'individual', displayName: `Tarama Denemesi ${run}`, headline: '', city: 'İstanbul' } });

async function send(label, bytes, mime = 'application/pdf') {
  const rec = await api('POST', '/pro/verifications', { token: expert, json: { kind: 'identity', issuer: 'Sentetik deneme kurumu', documentRef: `TARAMA-${run}-${label}` } });
  const t0 = Date.now();
  const up = await api('PUT', `/pro/verifications/${rec.body.id}/content?sha256=${sha(bytes)}&name=${label}.${mime === 'image/jpeg' ? 'jpg' : 'pdf'}`, { token: expert, bytes, mime });
  return { id: rec.body.id, sha: sha(bytes), status: up.status, uploadMs: Date.now() - t0, t0 };
}
const current = async id => (await api('GET', '/pro/verifications', { token: expert })).body.find(v => v.id === id).versions.at(-1).scan;
async function verdict(f, seconds) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end;) { const s = await current(f.id); if (s.status !== 'pending') return { ...s, ms: Date.now() - f.t0 }; await wait(700); }
  return { ...(await current(f.id)), ms: Date.now() - f.t0 };
}
const open = f => api('GET', `/admin/marketplace/verifications/${f.id}/content`, { token: reviewer });
const decide = f => api('POST', `/admin/marketplace/verifications/${f.id}/decide`, { token: reviewer, json: { decision: 'verified', checkMethod: 'sentetik deneme dosyasi', notes: '', fileSha256: f.sha } });

let ready;
for (let i = 0; i < 180; i++) { ready = (await api('GET', '/admin/scanner', { token: reviewer })).body; if (ready.engine?.ready) break; await wait(2000); }
check('motor ve imza verisi hazır', !!ready.engine?.ready, ready.engine?.ready ? `${ready.engine.engine} · imza ${ready.engine.signatureVersion} · ${ready.engine.signatureDate}` : ready.engine?.message);
const basis = ready.engine ?? {};
check('"hazır" ölçüme dayanıyor: indirilen = yüklü, yaş sınır içinde, deneme örneği tanındı', basis.downloaded?.version <= Number(basis.signatureVersion) && basis.probe?.ok === true && basis.signatureAgeDays <= basis.maxSignatureAgeDays,
  `indirilen ${basis.downloaded?.version} (${basis.downloaded?.downloadedAt}) · yaş ${basis.signatureAgeDays}/${basis.maxSignatureAgeDays} gün · örnek ${basis.probe?.at}`);

const clean = await send('temiz', pdf(`temiz ${run}`));
const v1 = await verdict(clean, 90);
check('temiz PDF "temiz" olur', v1.status === 'clean', `${v1.status} · yükleme ${clean.uploadMs} ms · sonuç ${v1.ms} ms`);
check('temiz dosya açılır ve karar verilir', (await open(clean)).status === 200 && (await decide(clean)).status === 200);

const photo = await send('foto', jpeg(run), 'image/jpeg');
const vp = await verdict(photo, 90);
check('temiz fotoğraf "temiz" olur', vp.status === 'clean', `${vp.status} · yükleme ${photo.uploadMs} ms · sonuç ${vp.ms} ms`);
const seen = await open(photo);
check('temiz fotoğraf açılır ve karar verilir', seen.status === 200 && seen.headers.get('content-type') === 'image/jpeg' && (await decide(photo)).status === 200);

const bad = await send('eicar', pdf(`deneme imzasi ${run}`, eicar));
const v2 = await verdict(bad, 90);
check('EICAR içeren PDF engellenir', v2.status === 'blocked', `${v2.status}${v2.finding ? ` · ${v2.finding}` : ''}`);
const closed = await open(bad), refused = await decide(bad);
check('engellenen dosyada önizleme ve karar kapalı', closed.body.error?.code === 'FILE_BLOCKED' && refused.body.error?.code === 'FILE_BLOCKED');

if (compose) {
  const dc = (...a) => execFileSync('docker', ['compose', ...compose, ...a], { stdio: 'pipe' });
  dc('stop', 'tarama');
  try {
    const waiting = await send('kesinti', pdf(`kesinti ${run}`));
    await wait(12_000);
    const s = await current(waiting.id);
    check('motor kapalıyken dosya beklemede kalır, "temiz" denmez', s.status === 'pending' && s.problem === 'unreachable', `${s.status} · ${s.problem} · deneme ${s.attempts}`);
    check('beklerken önizleme ve karar kapalı', (await open(waiting)).body.error?.code === 'FILE_SCAN_PENDING' && (await decide(waiting)).body.error?.code === 'FILE_SCAN_PENDING');
    const health = await api('GET', '/health');
    const st = (await api('GET', '/admin/scanner', { token: reviewer })).body;
    check('uygulama sağlıklı; durum ekranı motoru hazır değil gösteriyor', health.status === 200 && st.engine.ready === false, st.engine.message);
    const back = Date.now();
    dc('start', 'tarama');
    const v3 = await verdict({ ...waiting, t0: back }, 300);
    check('motor dönünce bekleyen dosya kendiliğinden taranır', v3.status === 'clean', `${v3.status} · dönüşten ${Math.round(v3.ms / 1000)} sn sonra · toplam deneme ${v3.attempts}`);
    await wait(8000);
    check('dosya bir kez sonuçlanır', (await current(waiting.id)).attempts === v3.attempts);
    check('toparlanınca karar bir kez yazılır', (await open(waiting)).status === 200 && (await decide(waiting)).status === 200 && (await decide(waiting)).body.error?.code === 'INVALID_STATE');
  } finally { dc('start', 'tarama'); }
}
console.log(failed ? `SONUÇ: ${failed} SORUN` : 'SONUÇ: TAMAM');
process.exit(failed ? 1 : 0);
