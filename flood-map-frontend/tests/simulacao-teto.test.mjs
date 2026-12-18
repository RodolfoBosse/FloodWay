/** Simulação sobe até a pior enchente: a animação (play) para em 33,67 m
 * (maio/2024), não em 32,00 m. Pedido do Rodolfo em 2026-12-18. */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIMIARES_COTA } from '../src/services/cotas.js';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const painel = readFileSync(join(raiz, 'src/components/mobile/MetricsBottomSheet.jsx'), 'utf8');
let passou = 0, falhou = 0;
const ok = (n, c) => { c ? passou++ : falhou++; console.log(`${c ? 'ok' : 'FALHOU'} - ${n}`); };

ok('pico maio/2024 é 33,67 m', LIMIARES_COTA.maio24 === 33.67);
ok('animação para no pico maio/2024', /atual >= LIMIARES_COTA\.maio24/.test(painel));
ok('animação fixa o nível em 33,67 ao parar', /setCotaSimulada\(LIMIARES_COTA\.maio24\)/.test(painel));
ok('passo da animação não passa do pico', /Math\.min\(LIMIARES_COTA\.maio24, Math\.round\(\(atual \+ 0\.2\)/.test(painel));
ok('sem teto antigo de 32,00 m na animação', !/atual >= 32\.0/.test(painel) && !/setCotaSimulada\(32\.0\)/.test(painel));

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
