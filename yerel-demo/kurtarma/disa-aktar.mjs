// KAYNAK bilgisayarda çalışır: yeni yedek alır, doğrular, şifreli yedekleri bir klasöre, anahtarları AYRI bir klasöre kopyalar.
// Hiçbir şey silmez, ağa bir şey göndermez. Klasörlerin başka bir makinede ya da bağımsız depolamada olması sizin seçiminizdir:
// aynı bilgisayardaki başka bir sürücü, bilgisayar kaybolduğunda birlikte gider.
//   node disa-aktar.mjs --proje goverhub-pilotfix --yedek-hedef <klasör> --anahtar-hedef <başka klasör>
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { bagla, docker, icinde, secenekler } from './ortak.mjs';

const o = secenekler();
const proje = o.proje, yedek = o['yedek-hedef'], anahtar = o['anahtar-hedef'];
if (![proje, yedek, anahtar].every(x => typeof x === 'string' && x)) { console.error('Kullanım: node disa-aktar.mjs --proje <compose projesi> --yedek-hedef <klasör> --anahtar-hedef <klasör>'); process.exit(2); }
if (icinde(anahtar, yedek) || icinde(yedek, anahtar)) { console.error('Anahtar klasörü ile yedek klasörü birbirinin aynısı ya da içinde olamaz.'); process.exit(2); }

const t0 = Date.now();
const app = `${proje}-app-1`;
const imaj = docker(['inspect', `${proje}-db-1`, '--format', '{{.Config.Image}}']).trim();
console.log(docker(['exec', app, 'goverhub-yedek', 'al']).trim().split('\n').slice(-4).join('\n'));
const dogrulama = docker(['exec', app, 'goverhub-yedek', 'dogrula']);
if (!dogrulama.includes('SONUÇ: TAMAM')) { console.error(dogrulama); console.error('Yedek doğrulanamadı; kopyalanmadı.'); process.exit(1); }
const kimlik = docker(['exec', app, 'goverhub-yedek', 'listele']).trim().split('\n').at(-1).trim().split(/\s+/)[0];
const sonGoc = docker(['exec', app, 'sh', '-c', 'ls /app/server/migrations | sort | tail -1']).trim();

mkdirSync(yedek, { recursive: true }); mkdirSync(anahtar, { recursive: true });
const kopyala = (args) => docker(['run', '--rm', '--user', '0', ...args]);
// Linux'ta kopyalar kapsayıcının kullanıcısına ait kalmasın: klasörü isteyen kişi okuyup taşıyabilmeli.
const sahip = process.getuid ? `chown -R ${process.getuid()}:${process.getgid()} /to` : 'true';
// Yedek deposu yalnız eklenir (yeni nesneler ve yeni manifest); var olan dosyalar silinmez.
kopyala(['-v', `${proje}_yedek:/from:ro`, ...bagla(yedek, '/to'), '--entrypoint', 'sh', imaj, '-c', `cp -a /from/. /to/ && ${sahip}`]);
// Farklı bir anahtarın üstüne yazılmaz: eski yedekler o anahtarla açılıyor olabilir.
kopyala(['-v', `${proje}_ayar:/from:ro`, ...bagla(anahtar, '/to'), '--entrypoint', 'sh', imaj, '-c',
  'for f in yedek.key mfa.key; do [ -s /from/$f ] || { echo "$f kaynakta yok" >&2; exit 1; }; if [ -e /to/$f ] && ! cmp -s /from/$f /to/$f; then echo "$f hedefte farklı; üzerine yazılmadı" >&2; exit 1; fi; done; cp /from/yedek.key /from/mfa.key /to/ && ' + sahip]);
if (!existsSync(path.join(anahtar, 'yedek.key'))) { console.error('Anahtar kopyalanamadı.'); process.exit(1); }

const bilgi = { proje, yedekKimligi: kimlik, sonGoc, aktarim: new Date().toISOString(), sure_sn: Math.round((Date.now() - t0) / 100) / 10 };
writeFileSync(path.join(yedek, 'kurtarma-bilgisi.json'), JSON.stringify(bilgi, null, 2));
console.log(`\nAktarıldı: yedek ${kimlik} · şema ${sonGoc} · ${bilgi.sure_sn} sn`);
console.log(`  yedek   → ${path.resolve(yedek)}\n  anahtar → ${path.resolve(anahtar)}`);
console.log('Bu klasörler hâlâ bu bilgisayardaysa bilgisayar kaybına karşı koruma YOKTUR.');
