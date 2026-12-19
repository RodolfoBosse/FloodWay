/** Aviso de entrada do widget + botão no Guia (19/12/2026):
 * aparece uma vez, X dispensa para sempre (chave versionada), some só
 * em Atenção/Alerta/Inundação e sem nenhuma leitura, espera o
 * consentimento de cookies, e a página /widget não acende o Guia.
 * Leitura desatualizada em Normal MOSTRA: a fonte publica de hora em
 * hora e suprimir por idade escondia o aviso quase sempre (teste
 * real de 19/12, leitura das 10:45 às 11:38). */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AVISO_WIDGET_KEY,
  AVISO_WIDGET_VERSAO,
  PACOTE_APP_WIDGET,
  detectarAppWidgetInstalado,
  deveMostrarAvisoWidget,
  lerDispensaAvisoWidget,
  salvarDispensaAvisoWidget,
} from '../src/services/avisoWidget.js';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ler = (rel) => readFileSync(join(raiz, rel), 'utf8');
const app = ler('src/App.jsx');
const guia = ler('src/components/pages/PortalEditorialPage.jsx');
const aviso = ler('src/components/common/AvisoWidget.jsx');
let passou = 0, falhou = 0;
const ok = (n, c) => { c ? passou++ : falhou++; console.log(`${c ? 'ok' : 'FALHOU'} - ${n}`); };

const base = { dispensado: false, consentimentoDecidido: true, nivel: 13.1 };
ok('normal com leitura fresca e consentimento: mostra', deveMostrarAvisoWidget(base) === true);
ok('dispensado: não volta', deveMostrarAvisoWidget({ ...base, dispensado: true }) === false);
ok('consentimento pendente: espera (um de cada vez)', deveMostrarAvisoWidget({ ...base, consentimentoDecidido: false }) === false);
ok('Atenção (15,00): suprime', deveMostrarAvisoWidget({ ...base, nivel: 15 }) === false);
ok('logo abaixo da Atenção (14,99): mostra', deveMostrarAvisoWidget({ ...base, nivel: 14.99 }) === true);
ok('Alerta (17,50): suprime', deveMostrarAvisoWidget({ ...base, nivel: 17.5 }) === false);
ok('Inundação (20,00): suprime', deveMostrarAvisoWidget({ ...base, nivel: 20 }) === false);
ok('leitura desatualizada em Normal: mostra (fonte é horária)', deveMostrarAvisoWidget({ ...base, leituraDesatualizada: true }) === true);
ok('estação offline com última leitura Normal: mostra', deveMostrarAvisoWidget({ ...base, estacaoOffline: true }) === true);
ok('Atenção fresca continua suprimindo', deveMostrarAvisoWidget({ ...base, nivel: 15.4, leituraDesatualizada: false }) === false);
ok('Atenção desatualizada também suprime', deveMostrarAvisoWidget({ ...base, nivel: 15.4, leituraDesatualizada: true }) === false);
ok('sem nenhuma leitura: suprime', deveMostrarAvisoWidget({ ...base, nivel: null }) === false);
ok('sem leitura e desatualizada: suprime', deveMostrarAvisoWidget({ ...base, nivel: null, leituraDesatualizada: true }) === false);
ok('nível inválido: suprime', deveMostrarAvisoWidget({ ...base, nivel: 'abc' }) === false);

// Trava de sessão (19/12): aviso visível -> chega outro popup /
// estado transitório -> continua, sem recarregar; só fecha no X,
// abrindo a página, em emergência conhecida ou se o app já existe.
ok('já exibido + consentimento relido pendente: continua', deveMostrarAvisoWidget({ ...base, jaExibido: true, consentimentoDecidido: false }) === true);
ok('já exibido + leitura transitória sem número (retomada): continua', deveMostrarAvisoWidget({ ...base, jaExibido: true, nivel: null }) === true);
ok('já exibido + outro popup na pilha (estado inalterado): continua', deveMostrarAvisoWidget({ ...base, jaExibido: true }) === true);
ok('já exibido mas Atenção conhecida: suprime (emergência vence)', deveMostrarAvisoWidget({ ...base, jaExibido: true, nivel: 15.2 }) === false);
ok('já exibido mas dispensado no X: não volta', deveMostrarAvisoWidget({ ...base, jaExibido: true, dispensado: true }) === false);
ok('app do widget já instalado: não divulga', deveMostrarAvisoWidget({ ...base, appInstalado: true }) === false);
ok('app instalado detectado depois de exibido: some', deveMostrarAvisoWidget({ ...base, jaExibido: true, appInstalado: true }) === false);

// Detecção de app instalado (getInstalledRelatedApps)
ok('pacote do app do widget', PACOTE_APP_WIDGET === 'br.com.nacota.app');
ok('detectado: true', await detectarAppWidgetInstalado({ getInstalledRelatedApps: async () => [{ platform: 'play', id: 'br.com.nacota.app' }] }) === true);
ok('outro app instalado: false', await detectarAppWidgetInstalado({ getInstalledRelatedApps: async () => [{ platform: 'play', id: 'com.outro.app' }] }) === false);
ok('nenhum app: false', await detectarAppWidgetInstalado({ getInstalledRelatedApps: async () => [] }) === false);
ok('sem API: false, sem quebrar', await detectarAppWidgetInstalado({}) === false);
ok('sem navigator: false, sem quebrar', await detectarAppWidgetInstalado(null) === false);
ok('API rejeitando: false, sem quebrar', await detectarAppWidgetInstalado({ getInstalledRelatedApps: async () => { throw new Error('negado'); } }) === false);

// Manifest + assetlinks declaram o app para a detecção funcionar
const manifest = JSON.parse(ler('public/manifest.json'));
ok('manifest declara related_applications do widget',
  manifest.related_applications?.some((a) => a.platform === 'play' && a.id === 'br.com.nacota.app'));
ok('manifest não prefere o app nativo (PWA segue instalável)', manifest.prefer_related_applications === false);
const assetlinks = JSON.parse(ler('public/.well-known/assetlinks.json'));
ok('assetlinks declara pacote e fingerprint do APK atual',
  assetlinks[0]?.target?.package_name === 'br.com.nacota.app' &&
  assetlinks[0]?.target?.sha256_cert_fingerprints?.[0] === '7A:F7:8A:A0:87:5B:42:DD:BC:76:E8:87:2A:BD:52:1F:16:56:EC:00:80:BF:A5:BA:56:46:32:5B:80:48:8F:51');

// Dispensa persiste no aparelho, em chave versionada
const memoria = new Map();
const storage = {
  getItem: (k) => (memoria.has(k) ? memoria.get(k) : null),
  setItem: (k, v) => memoria.set(k, String(v)),
};
ok('chave versionada v2 (reapresenta após v1 enterrada)', AVISO_WIDGET_KEY === 'nacota_aviso_widget_v2' && AVISO_WIDGET_VERSAO === 2);
ok('sem registro: não dispensado', lerDispensaAvisoWidget(storage) === false);
salvarDispensaAvisoWidget(storage, new Date('2026-12-19T13:00:00Z'));
ok('fechou: dispensa lida de volta', lerDispensaAvisoWidget(storage) === true);
ok('registro guarda versão e data', JSON.parse(memoria.get(AVISO_WIDGET_KEY)).versao === 2);
memoria.set(AVISO_WIDGET_KEY, JSON.stringify({ versao: 1, dispensado: true }));
ok('versão antiga não dispensa a nova', lerDispensaAvisoWidget(storage) === false);
memoria.set(AVISO_WIDGET_KEY, 'lixo');
ok('registro corrompido não quebra', lerDispensaAvisoWidget(storage) === false);
ok('sem storage não quebra', lerDispensaAvisoWidget(null) === false);

// Componente: X, botão para /widget, consentimento primeiro
ok('aviso tem X com aria-label', aviso.includes('aria-label="Fechar aviso do widget"'));
ok('aviso diz O rio na tela inicial', aviso.includes('O rio na tela inicial'));
ok('botão Ver o widget', aviso.includes('Ver o widget'));
ok('abrir a página também dispensa (não insiste)', /const abrir = \(\) => \{\s*\/\/[^\n]*\n\s*dispensar\(\);/.test(aviso));
ok('botão Já tenho o widget presente', aviso.includes('Já tenho o widget'));
ok('Já tenho o widget dispensa pelo mesmo caminho do X (persiste, não volta)',
  /onClick=\{dispensar\}[\s\S]{0,300}Já tenho o widget/.test(aviso) &&
  aviso.includes('salvarDispensaAvisoWidget(localStorage)'));
ok('Já tenho o widget é discreto (texto sublinhado, sem botão primário)',
  /text-\[11px\][^"]*underline[^"]*"[^>]*>\s*Já tenho o widget/.test(aviso));
ok('espera cookie_consent_changed', aviso.includes('cookie_consent_changed'));
ok('idade recalculada antes de decidir', aviso.includes('comIdadeRecalculada'));
ok('trava de sessão no componente (jaExibido)', aviso.includes('jaExibido') && aviso.includes('setJaExibido(true)'));
ok('aviso fixo no topo da pilha rolável (sticky)', aviso.includes('sticky top-0'));
ok('componente detecta app instalado', aviso.includes('detectarAppWidgetInstalado(navigator)'));
ok('pilha de banners tem teto e rola por dentro', app.includes('max-h-[calc(100dvh-190px)] overflow-y-auto'));
ok('Guia some com o card se widget instalado', guia.includes('!widgetInstalado') && guia.includes('detectarAppWidgetInstalado(navigator)'));

// App: aviso no slot de banners, fora de simulação; nav sem destaque
ok('App importa AvisoWidget', app.includes('import AvisoWidget from "./components/common/AvisoWidget"'));
ok('aviso renderizado com cota e navegação', app.includes('<AvisoWidget cotaAtual={cotaAtual} onAbrirWidget={() => irParaPagina("widget")} />'));
ok('aviso é o primeiro da pilha de banners (não nasce enterrado)',
  app.indexOf('<AvisoWidget') < app.indexOf('<AutoUpdateNotifier') &&
  app.indexOf('<AvisoWidget') < app.indexOf('<CookieConsentBanner emFluxo') &&
  app.indexOf('<AvisoWidget') < app.indexOf('<InstallPWABanner'));
ok('aviso fora de simulação', app.includes('{!simulacaoAtiva && (\n\t\t\t\t\t\t\t<AvisoWidget'));
const trechoWidget = app.slice(app.indexOf('if (paginaAtiva === "widget")'), app.indexOf('if (paginaAtiva === "analytics")'));
ok('/widget não acende o Guia na barra', trechoWidget.includes('abaAtiva="widget"') && !trechoWidget.includes('abaAtiva="info"'));

// Guia: botão/card claro, sem link discreto de rodapé, some em emergência
ok('Guia tem card do widget', guia.includes('aria-label="Widget Android do Na Cota"'));
ok('Guia tem botão Conhecer o widget', guia.includes('Conhecer o widget') && guia.includes('onClick={onAbrirWidget}'));
ok('sem link discreto Widget Android no rodapé', !guia.includes('Widget Android\n                </button>'));
const trechoCard = guia.slice(guia.indexOf('WIDGET ANDROID'), guia.indexOf('ESTAÇÕES A MONTANTE'));
ok('card dentro do conteúdo que some em emergência', guia.indexOf('{!emergencia && (') < guia.indexOf('WIDGET ANDROID') && trechoCard.length > 0);

console.log(`\naviso-widget: ${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
