/** Desktop >=1024px (opção B, 2026-12-18): painel lateral fixo,
 * mapa fora da coluna, zoom visível, Guia em coluna editorial centrada.
 * Mobile intocado: toda regra desktop dentro do media query. */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(raiz, 'src/styles/nacota.css'), 'utf8');
const painel = readFileSync(join(raiz, 'src/components/mobile/MetricsBottomSheet.jsx'), 'utf8');
const mapa = readFileSync(join(raiz, 'src/components/MapaInterativo.jsx'), 'utf8');
let passou = 0, falhou = 0;
const ok = (n, c) => { c ? passou++ : falhou++; console.log(`${c ? 'ok' : 'FALHOU'} - ${n}`); };

const blocoDesktop = css.slice(css.indexOf('@media (min-width:1024px)'));
ok('bloco desktop >=1024 existe', blocoDesktop.length > 500);
ok('coluna lateral definida', /--nc-lateral:400px/.test(blocoDesktop));
ok('painel vira coluna fixa', /\.nc-painel\{[^}]*width:var\(--nc-lateral\)/.test(blocoDesktop));
ok('mapa fora da coluna', /\.nc-mapa-root\{margin-left:var\(--nc-lateral\)/.test(blocoDesktop));
ok('navegacao no pe da coluna', /\.nc-nav\.nc-nav-mapa\{[^}]*width:var\(--nc-lateral\)/.test(blocoDesktop));
ok('zoom visivel no desktop', /\.leaflet-control-zoom\{display:block!important/.test(blocoDesktop));
ok('guia coluna centrada 880', /\.nc-portal-conteudo\{max-width:880px/.test(blocoDesktop));
ok('guia sem grid duas colunas', !/nc-portal-conteudo\{[^}]*grid-template-columns/.test(blocoDesktop));
ok('nav guia barra inteira', /\.nc-nav:not\(\.nc-nav-mapa\)\{left:0;right:0;width:100%/.test(blocoDesktop));
ok('alca de arrasto some no desktop', /\.nc-painel-alca\{display:none!important\}/.test(blocoDesktop));
// Nada de regra desktop fora do media query: classes novas só aparecem nele
const antes = css.slice(0, css.indexOf('@media (min-width:1024px)'));
ok('mobile sem regra desktop vazada', !/nc-lateral|nc-mapa-root|nc-zona-topo|nc-portal-conteudo/.test(antes));
ok('painel expandido no desktop', /ehDesktop \? true/.test(painel) && /ehDesktop \? false/.test(painel));
ok('zoom control no mapa', mapa.includes('<ZoomControl position="bottomright" />'));

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
