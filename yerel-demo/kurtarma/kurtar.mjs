// HEDEF bilgisayarda çalışır: dışa aktarılmış yedek + anahtar klasöründen BOŞ bir kurulum geri getirir ve kullanıcı gibi doğrular.
// Kaynak bilgisayara başvurmaz. Var olan bir kurulumun üzerine yazmaz, hiçbir şey silmez.
//   node kurtar.mjs --yedek <klasör> --anahtar <klasör> [--proje goverhub-kurtarma] [--port 8120] [--altag 172.30.84]
//                   [--yedek-kimligi <id>] [--cikti <klasör>] [--derlemeden]
//                   [--beklenen <dosya>]   kaynakta kaydedilmiş vaka/belge kimlik ve özetleriyle karşılaştırır (tatbikat)
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DEMO, DEPO, bagla, docker, dockerDene, secenekler } from './ortak.mjs';
import { dogrula } from './dogrula.mjs';

const o = secenekler();
const yedek = o.yedek, anahtar = o.anahtar;
if (typeof yedek !== 'string' || typeof anahtar !== 'string') { console.error('Kullanım: node kurtar.mjs --yedek <klasör> --anahtar <klasör> [--proje ad] [--port 8120] [--altag 172.30.84]'); process.exit(2); }
const proje = o.proje ?? 'goverhub-kurtarma', port = String(o.port ?? 8120), altag = o.altag ?? '172.30.84';
const cikti = path.resolve(o.cikti ?? `kurtarma-sonucu-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}`);
mkdirSync(cikti, { recursive: true });
const gunluk = path.join(cikti, 'gunluk.txt');
const yaz = s => { console.log(s); appendFileSync(gunluk, s + '\n'); };
const dur = s => { yaz(`DURDU: ${s}`); process.exit(2); };

for (const f of ['yedek.key', 'mfa.key']) if (!existsSync(path.join(anahtar, f))) dur(`${f} anahtar klasöründe yok. Anahtarlar olmadan yedek açılamaz.`);
if (!existsSync(yedek)) dur('Yedek klasörü yok.');
const bilgi = existsSync(path.join(yedek, 'kurtarma-bilgisi.json')) ? JSON.parse(readFileSync(path.join(yedek, 'kurtarma-bilgisi.json'), 'utf8')) : null;
if (bilgi && !existsSync(path.join(DEPO, 'server', 'migrations', bilgi.sonGoc))) dur(`Bu kod kopyası yedeğin şemasından (${bilgi.sonGoc}) eski. Depoyu güncel sürüme alın.`);
if (dockerDene(['compose', 'version']).status !== 0) dur('Docker (compose v2) çalışmıyor.');
const birimler = docker(['volume', 'ls', '--format', '{{.Name}}']).split('\n').filter(v => v.startsWith(`${proje}_`));
if (birimler.length) dur(`"${proje}" adında kayıtlı veri zaten var (${birimler.join(', ')}). Üzerine yazılmaz; --proje ile boş bir ad seçin.`);

const aglar = docker(['network', 'ls', '-q']).split(/\s+/).filter(Boolean);
const dolu = aglar.length ? docker(['network', 'inspect', ...aglar, '--format', '{{range .IPAM.Config}}{{.Subnet}} {{end}}']).split(/\s+/).filter(s => s.startsWith(`${altag}.`)) : [];
if (dolu.length) dur(`${altag}.0/24 ağı bu makinede kullanımda; --altag ile boş bir aralık verin (örnek 172.30.97).`);

// Geri yükleme kurulumu: ayrı imaj adları, yalnız bu makineden erişim, planlı mevzuat taraması kapalı.
const ek = path.join(cikti, 'kurtarma.yaml');
writeFileSync(ek, ['services:', '  db:', `    image: ${proje}-db:kurtarma`, '  app:', `    image: ${proje}-app:kurtarma`, '    environment:', '      LEGISLATION_SCAN_ENABLED: "0"', '  proxy:', `    image: ${proje}-proxy:kurtarma`, ''].join('\n'));
const env = { ...process.env, AYRI_PORT: port, AYRI_ALTAG: altag };
const temel = ['compose', '-p', proje, '--project-directory', DEMO, '-f', path.join(DEMO, 'compose.yaml'), '-f', path.join(DEMO, 'ayri-ortam.yaml'), '-f', ek];
const compose = (args, extra = {}) => docker([...temel, ...args], { env, ...extra });
const adimlar = [];
const t0 = Date.now();
const adim = async (ad, is) => { const t = Date.now(); const r = await is(); const sn = Math.round((Date.now() - t) / 100) / 10; adimlar.push([ad, sn]); yaz(`· ${ad}: ${sn} sn`); return r; };
const calistir = args => { const r = dockerDene([...temel, ...args], { env }); appendFileSync(gunluk, `$ compose ${args.join(' ')}\n${r.stdout ?? ''}${r.stderr ?? ''}\n`); if (r.status !== 0) dur(`komut başarısız: compose ${args.join(' ')} (ayrıntı ${gunluk})`); return r.stdout; };
const sql = q => compose(['exec', '-T', 'db', 'psql', '-U', 'postgres', '-d', 'goverhub_demo', '-At', '-F', '\t', '-c', q]).split('\n').filter(Boolean).map(l => l.split('\t'));
let sorun = 0;
const check = (ad, tamam, ayrinti = '') => { yaz(`${tamam ? '✓' : '✗'} ${ad}${ayrinti ? ` — ${ayrinti}` : ''}`); if (!tamam) sorun++; };

yaz(`GoverHub kurtarma · ${new Date().toISOString()} · proje ${proje} · http://127.0.0.1:${port}`);
if (o.derlemeden !== true) await adim('uygulama imajlarının derlenmesi', () => calistir(['build', 'db', 'app', 'proxy']));
await adim('yedek ve anahtarların boş birimlere kopyalanması', () => {
  for (const v of ['yedek', 'ayar']) docker(['volume', 'create', '--label', `com.docker.compose.project=${proje}`, '--label', `com.docker.compose.volume=${v}`, `${proje}_${v}`]);
  const kopya = (kaynak, birim, komut) => docker(['run', '--rm', '--user', '0', ...bagla(kaynak, '/from', true), '-v', `${proje}_${birim}:/to`, '--entrypoint', 'sh', `${proje}-db:kurtarma`, '-c', komut]);
  kopya(yedek, 'yedek', 'cp -a /from/. /to/ && chown -R 1000:1000 /to');
  kopya(anahtar, 'ayar', 'cp /from/yedek.key /from/mfa.key /to/ && chown -R 1000:1000 /to && chmod 600 /to/*.key');
});
await adim('boş veritabanının başlatılması', () => calistir(['up', '-d', '--wait', '--no-deps', 'db']));
const geri = await adim('geri yükleme', () => calistir(['run', '--rm', '--no-deps', '--entrypoint', 'goverhub-yedek', 'app', 'geri-yukle', ...(typeof o['yedek-kimligi'] === 'string' ? [o['yedek-kimligi']] : [])]));
check('geri yükleme kendi denetimlerinden geçti (satır sayıları, denetim zinciri, dosyalar)', geri.includes('SONUÇ: TAMAM'));
// Uygulama başlamadan okunur: başladıktan sonra kendi olaylarını da yazar.
const [son] = sql(`select to_char(occurred_at at time zone 'Europe/Istanbul', 'DD.MM.YYYY HH24:MI:SS'), event_type, (select count(*) from audit_events) from audit_events order by occurred_at desc, id desc limit 1`);
const kimlik = typeof o['yedek-kimligi'] === 'string' ? o['yedek-kimligi'] : compose(['run', '--rm', '--no-deps', '--entrypoint', 'goverhub-yedek', 'app', 'listele'], { stdio: ['pipe', 'pipe', 'pipe'] }).trim().split('\n').at(-1).trim().split(/\s+/)[0];
yaz(`Geri gelen son işlem: ${son?.[0]} (İstanbul) · ${son?.[1]} · toplam ${son?.[2]} denetim olayı · yedek ${kimlik}`);
await adim('uygulama ve vekilin hazır olması', () => calistir(['up', '-d', '--wait', '--no-deps', 'app', 'proxy']));
// Tarama motoru beklenmez: daha önce taranmış dosyalar kayıtlı sonucuyla açılır; motor imzasını internetten indirip sonra hazır olur.
calistir(['up', '-d', '--no-deps', 'tarama']);
const bulgu = await adim('kullanıcı doğrulaması', () => dogrula({ taban: `http://127.0.0.1:${port}`, sql, compose, cikti, check }));
const toplam = Math.round((Date.now() - t0) / 100) / 10;
if (typeof o.beklenen === 'string') {
  const b = JSON.parse(readFileSync(o.beklenen, 'utf8'));
  check('geri gelen vaka, kaynakta kaydedilen vakadır', bulgu.vaka?.id === b.vaka, `${bulgu.vaka?.id} / ${b.vaka}`);
  check('geri gelen kanıt dosyasının özeti kaynaktakiyle aynı', !!bulgu.kanitOzetleri?.includes(b.kanitOzeti), b.kanitOzeti.slice(0, 12));
  check('uzman belgesi güncel sürümü, özeti ve karar sayısı kaynaktakiyle aynı', bulgu.uzmanBelgesi?.id === b.belge && bulgu.uzmanBelgesi.surum === b.belgeSurumu && bulgu.uzmanBelgesi.ozet === b.belgeOzeti && bulgu.uzmanBelgesi.karar === b.kararSayisi,
    `sürüm ${bulgu.uzmanBelgesi?.surum} · karar ${bulgu.uzmanBelgesi?.karar} · ${b.belgeOzeti.slice(0, 12)}`);
}
const rapor = { zaman: new Date().toISOString(), proje, port, yedekKimligi: kimlik, sonIslem: { istanbul: son?.[0], olay: son?.[1] }, denetimOlayi: Number(son?.[2]), adimlar_sn: Object.fromEntries(adimlar), toplam_sn: toplam, dogrulama: bulgu, sorun };
writeFileSync(path.join(cikti, 'sonuc.json'), JSON.stringify(rapor, null, 2));
yaz(`Toplam kurtarma süresi: ${toplam} sn (${(toplam / 60).toFixed(1)} dk)`);
yaz(sorun ? `SONUÇ: ${sorun} SORUN` : 'SONUÇ: TAMAM');
yaz(`Kurulum çalışır durumda bırakıldı: http://127.0.0.1:${port} · sonuçlar ${cikti}`);
process.exit(sorun ? 1 : 0);
