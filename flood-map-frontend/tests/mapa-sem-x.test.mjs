/** Mapa sem marcadores X: trechos bloqueados aparecem só como rua vermelha.
 * Decisão do Rodolfo em 2026-12-18 — os X poluíam o mapa. */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mapa = readFileSync(join(raiz, 'src/components/MapaInterativo.jsx'), 'utf8');
let passou = 0, falhou = 0;
const ok = (n, c) => { c ? passou++ : falhou++; console.log(`${c ? 'ok' : 'FALHOU'} - ${n}`); };

ok('sem iconeBloqueio', !mapa.includes('iconeBloqueio'));
ok('sem barricadas', !mapa.includes('barricadas'));
ok('sem custom-barrier-icon', !mapa.includes('custom-barrier-icon'));
ok('rua alagada continua vermelha', /alagada:.*#b42318/.test(mapa));

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
