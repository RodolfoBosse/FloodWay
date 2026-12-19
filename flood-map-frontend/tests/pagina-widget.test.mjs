/** Página /widget (19/12/2026): widget Android por APK
 * direto do site (canal oficial, sem loja por enquanto — decisão de
 * 19/12/2026), mockups com valores de exemplo declarados. O APK servido tem
 * que ser byte a byte o anunciado (versão, tamanho, SHA-256). */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ler = (rel) => readFileSync(join(raiz, rel), 'utf8');
const app = ler('src/App.jsx');
const pagina = ler('src/components/pages/WidgetPage.jsx');
const guia = ler('src/components/pages/PortalEditorialPage.jsx');
const script = ler('scripts/gerar-icones.mjs');
const index = ler('index.html');
let passou = 0, falhou = 0;
const ok = (n, c) => { c ? passou++ : falhou++; console.log(`${c ? 'ok' : 'FALHOU'} - ${n}`); };

// Rota /widget ligada sem poluir a tela principal (mapa)
ok('App importa WidgetPage', app.includes('import WidgetPage from "./components/pages/WidgetPage"'));
ok('URL /widget abre a página', app.includes('if (path.includes("widget")) return "widget"'));
ok('navegação interna registra /widget', app.includes('widget: "/widget"'));
ok('render da página widget existe', app.includes('if (paginaAtiva === "widget")'));
ok('botão/card claro no Guia (sem link de rodapé)', guia.includes('Conhecer o widget') && guia.includes('onClick={onAbrirWidget}'));
ok('App passa onAbrirWidget ao Guia', app.includes('onAbrirWidget={() => irParaPagina("widget")}'));
ok('noscript do index linka /widget', index.includes('href="/widget"'));

// Marca oficial exata, sem redesenho
ok('logo oficial via LogoNaCota (arte guardada)', pagina.includes('LogoNaCota'));
ok('frase da marca presente', pagina.includes('sempre de olho na cota'));

// Conteúdo: o que o widget v5 mostra
for (const trecho of [
  'Nível do rio e velocidade',
  'Clima de hoje em Lajeado',
  'Chuva em Lajeado: hoje e 7 dias',
  'Chuva nas cabeceiras: hoje e 7 dias',
  '15 m Atenção',
  '17 m Alerta',
  '19 m Inundação',
  'ANA/SGB',
  'Porto de Estrela',
  'Sem leitura',
]) ok(`página diz: ${trecho}`, pagina.includes(trecho));
for (const tamanho of ['4 × 1 · faixa', '2 × 2 · compacto', '4 × 2 · principal', 'Expandido']) {
  ok(`tamanho declarado: ${tamanho}`, pagina.includes(tamanho));
}

// Mockups reusados, valores de exemplo declarados
const imagens = [
  'tela-inicial-clara.png',
  'tela-inicial-escura.png',
  'tamanhos.png',
  'estados-4x2.png',
  'compacto-faixa-estados.png',
];
for (const img of imagens) {
  ok(`página referencia /widget/${img}`, pagina.includes(`/widget/${img}`));
  const caminho = join(raiz, 'assets-src/widget', `${img}.b64`);
  ok(`assets-src/widget/${img}.b64 existe`, existsSync(caminho));
  if (existsSync(caminho)) {
    const dados = Buffer.from(readFileSync(caminho, 'utf8').replace(/\s/g, ''), 'base64');
    const png = dados.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    ok(`${img} decodifica como PNG (${dados.length} bytes)`, png && dados.length > 10000);
  }
}
ok('valores de exemplo declarados', (pagina.match(/valores de exemplo/gi) || []).length >= 4);

// Instalação honesta, sem linguagem de teste/protótipo
for (const trecho of [
  'Baixar o widget',
  'Instalar o widget',
  'canal oficial do widget',
  'caminho',
  'Permitir desta fonte',
  'Instalar mesmo assim',
  'Widgets',
  'Baixa só daqui',
]) ok(`instalação declara: ${trecho}`, pagina.includes(trecho));

// Sem loja por enquanto: nenhuma promessa de Google Play na página
ok('página não menciona Google Play', !pagina.includes('Google Play'));
ok('página não promete loja em preparação', !pagina.includes('em preparação'));
ok('sem link para a Play Store', !/play\.google\.com/.test(pagina));
ok('sem selo/badge da loja', !/google-play-badge|badge.*play|play.*badge/i.test(pagina));
ok('download direto declarado caminho oficial', pagina.includes('caminho') && pagina.includes('oficial de instalação'));

// APK: anunciado na página == constante do build == arquivo versionado
const SHA = 'ba75cb990a34588e48c5c7b3de0b416322a6a56a8803fa75d189ce8a88398165';
ok('página anuncia SHA-256', pagina.includes(SHA));
ok('build guarda o mesmo SHA-256', script.includes(SHA));
ok('página anuncia versão 0.1.4 limpa', pagina.includes('versao: "0.1.4"'));
ok('página sem menção a protótipo/teste', !/prot[oó]tipo|de teste|versão de teste/i.test(pagina));
ok('página anuncia versionCode 5', /versionCode:\s*5/.test(pagina) && /versionCode:\s*5/.test(script));
ok('download aponta para o próprio site', pagina.includes('href: "/widget/nacota-widget.apk"'));
const apkB64 = join(raiz, 'assets-src/widget/nacota-widget.apk.b64');
ok('APK versionado em assets-src/widget', existsSync(apkB64));
if (existsSync(apkB64)) {
  const dados = Buffer.from(readFileSync(apkB64, 'utf8').replace(/\s/g, ''), 'base64');
  ok(`APK tem 1.078.801 bytes (real ${dados.length})`, dados.length === 1078801);
  ok('APK é ZIP (assinatura PK)', dados.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])));
  const sha = createHash('sha256').update(dados).digest('hex');
  ok('SHA-256 do APK confere com o anunciado', sha === SHA);
}
ok('build materializa assets-src/widget em dist/widget',
  script.includes("join(origem, 'widget')") && script.includes("join(destino, 'widget')"));
ok('build falha se o APK não conferir', script.includes('APK do widget não confere'));

// Nenhum asset estranho na pasta do widget
const naPasta = readdirSync(join(raiz, 'assets-src/widget')).sort();
const esperados = [...imagens, 'nacota-widget.apk'].map((n) => `${n}.b64`).sort();
ok('assets-src/widget só tem mockups + APK', JSON.stringify(naPasta) === JSON.stringify(esperados));

console.log(`\npagina-widget: ${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
