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
ok('espera cookie_consent_changed', aviso.includes('cookie_consent_changed'));
ok('idade recalculada antes de decidir', aviso.includes('comIdadeRecalculada'));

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
