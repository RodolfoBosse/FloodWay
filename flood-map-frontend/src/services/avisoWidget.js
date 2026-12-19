/**
 * Aviso de entrada do widget Android (pedido de 19/12/2026).
 *
 * Aparece uma vez ao entrar, com X para fechar: fechou (ou abriu a
 * página do widget), não volta. A dispensa fica no aparelho numa chave
 * versionada — se um dia houver widget novo para reapresentar, sobe a
 * versão da chave e o aviso volta uma vez, por decisão expressa.
 *
 * O aviso nunca compete com o rio nem com o consentimento:
 * - situação Atenção/Alerta/Inundação ou nenhuma leitura suprime o
 *   aviso (nessas horas a tela é do rio);
 * - leitura desatualizada em situação Normal NÃO suprime: a ANA/SGB
 *   publica de hora em hora, então a leitura passa boa parte do
 *   tempo "velha" e o aviso quase nunca apareceria (foi o que
 *   aconteceu no teste real de 19/12). O aviso é divulgação, não
 *   informação de segurança; quem declara a idade da leitura é a
 *   faixa da cota;
 * - sem decisão de cookies, o consentimento vem primeiro e o aviso
 *   espera a decisão (um de cada vez).
 */
import { LIMIARES_COTA } from "./cotas.js";

// v2 (19/12): a v1 nasceu enterrada sob os outros banners e não foi
// vista no teste real; a chave nova reapresenta o aviso uma vez, já
// no topo da pilha e compacto.
export const AVISO_WIDGET_KEY = "nacota_aviso_widget_v2";
export const AVISO_WIDGET_VERSAO = 2;

export function lerDispensaAvisoWidget(storage) {
  if (!storage) return false;
  try {
    const raw = storage.getItem(AVISO_WIDGET_KEY);
    if (!raw) return false;
    const registro = JSON.parse(raw);
    return registro?.versao === AVISO_WIDGET_VERSAO && registro?.dispensado === true;
  } catch {
    return false;
  }
}

export function salvarDispensaAvisoWidget(storage, agora = new Date()) {
  if (!storage) return;
  try {
    storage.setItem(
      AVISO_WIDGET_KEY,
      JSON.stringify({
        versao: AVISO_WIDGET_VERSAO,
        dispensado: true,
        em: agora.toISOString(),
      })
    );
  } catch {
    // Sem armazenamento (modo privado cheio etc.) o aviso só some
    // nesta sessão; nunca quebra a entrada por causa dele.
  }
}

export function deveMostrarAvisoWidget({
  dispensado = false,
  consentimentoDecidido = false,
  nivel = null,
} = {}) {
  if (dispensado) return false;
  if (!consentimentoDecidido) return false;
  const n = nivel === null || nivel === undefined || nivel === "" ? NaN : Number(nivel);
  // Sem nenhuma leitura não dá para afirmar que é hora de divulgar.
  // Leitura conhecida em Normal mostra mesmo desatualizada/offline.
  if (!Number.isFinite(n)) return false;
  if (n >= LIMIARES_COTA.atencao) return false;
  return true;
}
