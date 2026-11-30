// Geri yüklenen ortamda, kullanıcı gibi: giriş → son vaka → kanıt dosyası → uzman belgesinin güncel sürümü → denetim PDF'i.
// Yalnız geri yüklenen ortama başvurur. Yalnız demo kipinde çalışır (giriş kodu demo posta kutusundan okunur).
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const sha = b => createHash('sha256').update(b).digest('hex');
const PDF_METNI = `
import { createRequire } from 'node:module'; import path from 'node:path';
const parts = []; for await (const c of process.stdin) parts.push(c);
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
const dir = path.join(path.dirname(createRequire('/app/server/package.json').resolve('pdfjs-dist/package.json')), 'standard_fonts') + '/';
const doc = await pdfjs.getDocument({ data: new Uint8Array(Buffer.concat(parts)), standardFontDataUrl: dir, verbosity: 0 }).promise;
let out = ''; for (let i = 1; i <= doc.numPages; i++) out += (await (await doc.getPage(i)).getTextContent()).items.map(x => x.str).join(' ') + ' ';
process.stdout.write(JSON.stringify({ sayfa: doc.numPages, metin: out.replace(/\\s+/g, ' ') }));
`;

/** @param sql (sorgu) => satır dizisi · @param compose (argümanlar, seçenekler) => çıktı */
export async function dogrula({ taban, sql, compose, cikti, check }) {
  const api = async (yol, { token, json, method = json ? 'POST' : 'GET' } = {}) => {
    const r = await fetch(`${taban}/api${yol}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(json ? { 'content-type': 'application/json' } : {}) }, body: json ? JSON.stringify(json) : undefined });
    const tur = r.headers.get('content-type') ?? '';
    return { status: r.status, body: tur.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  const giris = async email => {
    await api('/auth/email/start', { json: { email } });
    const posta = await api(`/dev/outbox/latest?email=${encodeURIComponent(email)}`);
    const kod = JSON.stringify(posta.body).match(/\b\d{6}\b/)?.[0];
    const r = await api('/auth/email/verify', { json: { email, code: kod } });
    if (!r.body?.token) throw new Error(`giriş yapılamadı (${r.status}). Bu doğrulama yalnız demo kipindeki ortamda çalışır.`);
    return r.body.token;
  };
  const sonuc = {};

  const [vaka] = sql(`select n.id, n.company_id, u.email, n.status, n.detected_at from nonconformities n
    join memberships m on m.company_id = n.company_id and m.role = 'owner' and m.status = 'active' join users u on u.id = m.user_id
    where u.email like '%@demo.goverhub.test' order by greatest(coalesce(n.closed_at, n.detected_at), n.detected_at) desc, n.id limit 1`);
  if (!vaka) { check('geri yüklenen veride bir vaka var', false, 'vaka bulunamadı'); return sonuc; }
  const [ncr, co, eposta, durum, tespit] = vaka;
  const sahip = await giris(eposta);
  const kayit = await api(`/companies/${co}/nonconformities/${ncr}`, { token: sahip });
  check('işletme sahibi giriş yaptı ve son vakayı açtı', kayit.status === 200 && kayit.body.id === ncr, `vaka ${ncr.slice(0, 8)} · ${durum}`);
  sonuc.vaka = { id: ncr, durum };

  const dosyalar = sql(`select e.id, e.sha256 from evidence e where e.company_id = '${co}' and e.status = 'stored' and e.storage_key is not null
    and (e.ncr_id = '${ncr}' or e.task_id = (select task_id from nonconformities where id = '${ncr}')) order by e.stored_at desc limit 3`);
  for (const [id, beklenen] of dosyalar) {
    const f = await api(`/companies/${co}/evidence/${id}/content`, { token: sahip });
    check('vakanın kanıt dosyası indi, özeti veritabanındakiyle aynı', f.status === 200 && sha(f.body) === beklenen, f.status === 200 ? `${f.body.length} bayt · ${beklenen.slice(0, 12)}` : `${f.status} ${f.body?.error?.code ?? ''}`);
  }
  if (!dosyalar.length) check('vakada kanıt dosyası var', false, 'bu vakada saklanmış dosya yok');
  sonuc.kanitOzetleri = dosyalar.map(d => d[1]);

  const [belge] = sql(`select f.verification_id, f.version, f.sha256, v.status from professional_verification_files f join professional_verifications v on v.id = f.verification_id
    where f.version = (select max(version) from professional_verification_files x where x.verification_id = f.verification_id) order by f.uploaded_at desc limit 1`);
  if (!belge) check('geri yüklenen veride uzman belgesi var', false, 'sürümlü uzman belgesi yok');
  else {
    const [vid, surum, beklenen, bdurum] = belge;
    const inceleyici = await giris('pazar@demo.goverhub.test');
    const f = await api(`/admin/marketplace/verifications/${vid}/content`, { token: inceleyici });
    check('uzman belgesinin güncel sürümü indi, özeti veritabanındakiyle aynı', f.status === 200 && sha(f.body) === beklenen,
      f.status === 200 ? `başvuru ${vid.slice(0, 8)} · sürüm ${surum} · ${bdurum} · ${beklenen.slice(0, 12)}` : `${f.status} ${f.body?.error?.code ?? ''}`);
    const kararlar = sql(`select count(*) from professional_verification_decisions where verification_id = '${vid}'`)[0][0];
    sonuc.uzmanBelgesi = { id: vid, surum: Number(surum), ozet: beklenen, durum: bdurum, karar: Number(kararlar) };
  }

  const from = new Date(Date.parse(tespit.replace(' ', 'T').replace(/\+00$/, 'Z')) - 3 * 864e5).toISOString(), to = new Date(Date.now() + 864e5).toISOString();
  const pdf = await api(`/companies/${co}/audit-report?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&linkBase=${encodeURIComponent(taban)}&format=pdf`, { token: sahip });
  let metin = { sayfa: 0, metin: '' };
  if (pdf.status === 200) {
    writeFileSync(path.join(cikti, 'denetim-kurtarilan.pdf'), pdf.body);
    metin = JSON.parse(compose(['exec', '-T', '-w', '/app/server', 'app', 'node', '--input-type=module', '-e', PDF_METNI], { input: pdf.body }));
  }
  check('denetim PDF’i yeniden üretildi ve aynı vakayı içeriyor', pdf.status === 200 && metin.metin.includes(ncr.slice(0, 8)), pdf.status === 200 ? `${metin.sayfa} sayfa · ${pdf.body.length} bayt` : String(pdf.status));
  return sonuc;
}
