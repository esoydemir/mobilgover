// Kurtarma betiklerinin ortak parçaları. Yalnız Node 18+ ve Docker (compose v2) ister; npm paketi kullanmaz.
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const BURASI = path.dirname(fileURLToPath(import.meta.url));
export const DEMO = path.resolve(BURASI, '..'); // yerel-demo
export const DEPO = path.resolve(DEMO, '..');

export function secenekler(argv = process.argv.slice(2)) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) throw new Error(`Anlaşılmayan seçenek: ${argv[i]}`);
    const [ad, ...deger] = argv[i].slice(2).split('=');
    o[ad] = deger.length ? deger.join('=') : argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  }
  return o;
}
export const docker = (args, extra = {}) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, ...extra });
export const dockerDene = (args, extra = {}) => spawnSync('docker', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...extra });
/** `child` içinde ya da `child`ın kendisi mi? */
export const icinde = (child, parent) => { const r = path.relative(path.resolve(parent), path.resolve(child)); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
export const bagla = (kaynak, hedef, saltOkunur = false) => ['--mount', `type=bind,source=${path.resolve(kaynak)},target=${hedef}${saltOkunur ? ',readonly' : ''}`];
