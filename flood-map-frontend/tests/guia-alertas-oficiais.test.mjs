/** Guia: alertas oficiais da Defesa Civil como complemento
 * (sugestão 1 do radar do Projeto Iron Man, aprovada por Rodolfo em
 * 21/12/2026). Fatos conferidos nas páginas oficiais do gov.br:
 * Defesa Civil Alerta sem cadastro, severo/extremo, caminhos de
 * ativação Android/iPhone, SMS com CEP para 40199, 199/193.
 * O Na Cota não dispara nem substitui o alerta oficial e não promete
 * alerta por WhatsApp. */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const guia = readFileSync(join(raiz, 'src/components/pages/PortalEditorialPage.jsx'), 'utf8');
let passou = 0, falhou = 0;
const ok = (n, c) => { c ? passou++ : falhou++; console.log(`${c ? 'ok' : 'FALHOU'} - ${n}`); };

for (const trecho of [
  'Alertas oficiais que complementam o Na Cota',
  'O alerta oficial avisa o risco iminente na área',
  'mostra nível, rua, rota e tendência o tempo todo',
  'Um não',
  'substitui o outro — e o Na Cota não dispara o alerta',
  'Defesa Civil Alerta, direto no celular',
  'sem',
  'cadastro e sem custo',
  'No geral, aparelhos Android e',
  'iPhone lançados a partir de 2020 são compatíveis',
  'conectados à rede móvel 4G ou 5G',
  'só no',
  'Wi-Fi ou em modo avião, não recebe',
  'não soa no modo silencioso',
  'já',
  'vem ativado',
  'Para o severo chegar, confere se está ligado',
  'severo',
  'extremo',
  'mesmo no silencioso',
  'Configurações → Segurança e',
  'emergência → Alertas de emergência sem fio',
  'Ajustes → Notificações →',
  'Alertas de Governo',
  'SMS da Defesa Civil: 40199',
  'CEP da tua casa',
  'CONSULTAR',
  'href="sms:40199"',
  'href="tel:199"',
  'href="tel:193"',
  'https://www.gov.br/mdr/pt-br/assuntos/protecao-e-defesa-civil/defesa-civil-alerta/alertas-de-emergencia-sem-fio-2013-cellbroadcast',
  'https://www.gov.br/mdr/pt-br/assuntos/protecao-e-defesa-civil/alertas-de-desastres-1',
]) ok(`Guia diz: ${trecho}`, guia.includes(trecho));

// Sem promessa indevida: nada de WhatsApp nosso nem de substituir o oficial
const secao = guia.slice(guia.indexOf('ALERTAS OFICIAIS'), guia.indexOf('BOTÃO FINAL'));
ok('seção existe e está delimitada', secao.length > 500);
ok('seção não menciona WhatsApp', !/whatsapp/i.test(secao));
ok('seção não promete disparo pelo Na Cota', !/o Na Cota (dispara|envia|manda) o alerta/i.test(secao.replace('não dispara o alerta', '')));

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
