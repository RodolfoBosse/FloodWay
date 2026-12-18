/** Marca final: public/ e assets-src/ idênticos, tamanhos e og 1200x630.
 * Regressão 15/12/2026: public/ guardava a arte antiga azul ("olha na cota")
 * e só o build (assets-src) servia a marca final; og era 1200x464 com meta 630. */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let passou = 0, falhou = 0;
const ok = (n, c) => { c ? passou++ : falhou++; console.log(`${c ? 'ok' : 'FALHOU'} - ${n}`); };

const tamanhos = {
  'favicon.png': [64, 64],
  'icon-192.png': [192, 192],
  'icon-512.png': [512, 512],
  'icon-pwa-512.png': [512, 512],
  'apple-touch-icon.png': [180, 180],
  'avatar-nacota.png': [512, 512],
  'logo-pin.png': [512, 512],
  'logo-nacota.jpg': [1200, 464],
  'og-nacota.jpg': [1200, 630],
};

function dimensoes(nome, dados) {
  if (nome.endsWith('.png')) return [dados.readUInt32BE(16), dados.readUInt32BE(20)];
  let i = 2; // JPEG: procura SOF0/SOF2
  while (i < dados.length - 9) {
    if (dados[i] !== 0xff) { i++; continue; }
    const marcador = dados[i + 1];
    if (marcador === 0xc0 || marcador === 0xc2) return [dados.readUInt16BE(i + 7), dados.readUInt16BE(i + 5)];
    i += 2 + dados.readUInt16BE(i + 2);
  }
  return [0, 0];
}

const arquivos = readdirSync(join(raiz, 'assets-src')).filter((n) => n.endsWith('.b64')).sort();
ok('assets-src tem os 9 assets de marca', arquivos.length === 9);
for (const arquivo of arquivos) {
  const nome = arquivo.slice(0, -4);
  const fonte = readFileSync(join(raiz, 'assets-src', arquivo), 'utf8').replace(/\s/g, '');
  const publico = readFileSync(join(raiz, 'public', nome), 'utf8').replace(/\s/g, '');
  ok(`${nome}: public/ idêntico a assets-src/ (sem arte antiga)`, fonte === publico);
  const dados = Buffer.from(fonte, 'base64');
  const [l, a] = dimensoes(nome, dados);
  const [el, ea] = tamanhos[nome] || [0, 0];
  ok(`${nome}: ${el}x${ea} (real ${l}x${a})`, l === el && a === ea);
}

const index = readFileSync(join(raiz, 'index.html'), 'utf8');
ok('index declara og:image 1200x630', index.includes('og:image:width" content="1200"') && index.includes('og:image:height" content="630"'));
ok('index usa a frase final', index.includes('sempre de olho na cota') && !index.includes('>olha na cota<'));
const manifest = JSON.parse(readFileSync(join(raiz, 'public', 'manifest.json'), 'utf8'));
ok('manifest referencia icon-192/512/pwa', ['/icon-192.png', '/icon-512.png', '/icon-pwa-512.png'].every((s) => manifest.icons.some((i) => i.src === s)));

console.log(`\nmarca-assets: ${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
