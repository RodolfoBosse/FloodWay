import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const ler = (p) => readFileSync(join(raiz, p), 'utf8');
const json = (p) => JSON.parse(ler(p));

let testes = 0;
const ok = (nome, fn) => { fn(); testes += 1; console.log('ok -', nome); };

// Manifesto principal: atalho de tela inicial sem trocar a identidade do app
const manifest = json('public/manifest.json');
ok('manifest principal mantém identidade e ganha atalhos', () => {
  assert.equal(manifest.id, '/');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 1);
  assert.equal(manifest.shortcuts[0].url, '/widget.html?origem=atalho');
  for (const s of manifest.shortcuts) {
    assert.ok(s.name && s.url.startsWith('/'), 'atalho dentro do escopo');
    assert.ok(s.icons?.[0]?.src.endsWith('.png'), 'ícone PNG do atalho');
  }
});

// Manifesto do widget: app leve separado, abrindo direto na tela do nível
const mw = json('public/manifest-widget.json');
ok('manifest do widget é instalável e separado', () => {
  assert.equal(mw.id, '/widget.html');
  assert.ok(mw.start_url.startsWith('/widget.html'));
  assert.equal(mw.scope, '/');
  assert.equal(mw.short_name, 'Rio hoje');
  const tamanhos = mw.icons.map((i) => i.sizes);
  assert.ok(tamanhos.includes('192x192') && tamanhos.includes('512x512'));
  assert.ok(mw.icons.some((i) => i.purpose === 'maskable'));
  assert.equal(mw.shortcuts[0].url, '/widget.html?origem=atalho');
});

// Página leve: nível oficial + previsão da fonte já usada, sem número inventado
const html = ler('public/widget.html');
ok('widget busca nível oficial e previsão Open-Meteo de Lajeado', () => {
  assert.ok(html.includes("fetch('/api/cota'"));
  assert.ok(html.includes('api.open-meteo.com/v1/forecast?latitude=-29.4669&longitude=-51.9611'));
  assert.ok(html.includes('forecast_days=1'));
  assert.ok(html.includes('rel="manifest" href="/manifest-widget.json"'));
});
ok('widget usa os limiares oficiais 15/17/19', () => {
  assert.ok(html.includes('atencao: 15, alerta: 17, inundacao: 19'));
  assert.ok(html.includes('15 m Atenção') && html.includes('17 m Alerta') && html.includes('19 m Inundação'));
});
ok('widget declara leitura antiga e ausência de dado', () => {
  assert.ok(html.includes('leitura_desatualizada'));
  assert.ok(html.includes('Leitura antiga'));
  assert.ok(html.includes('Sem leitura oficial agora'));
  assert.ok(html.includes('Previsão indisponível agora'));
  assert.ok(html.includes('não inventa número'));
});
ok('widget não carrega anúncio nem analytics', () => {
  assert.ok(!html.includes('adsbygoogle'));
  assert.ok(!html.includes('googletagmanager'));
});
ok('widget orienta adicionar à tela inicial', () => {
  assert.ok(html.includes('beforeinstallprompt'));
  assert.ok(html.includes('Adicionar à tela inicial'));
  assert.ok(html.includes('Adicionar à Tela de Início'));
});

// Rota curta e cache revalidável
const vercel = json('vercel.json');
ok('vercel expõe /widget e /nivel para a página leve', () => {
  const fontes = vercel.rewrites.map((r) => r.source);
  assert.ok(fontes.indexOf('/widget') < fontes.indexOf('/(.*)'));
  assert.equal(vercel.rewrites.find((r) => r.source === '/nivel').destination, '/widget.html');
});

console.log(`\n${testes} testes do widget passando`);
