/**
 * Alerta de estado do rio (SGB): Normal <15m, Atenção 15m,
 * Alerta 17m, Inundação 19m. Vale para TODO assinante push,
 * independente de local salvo.
 *
 * Decisão de Rodolfo (15/12/2026): notificar em TODA troca de
 * estado, subida e descida — atingiu o limiar avisa, saiu do
 * limiar avisa de novo.
 *
 * Histerese de 10 cm na descida: entra em Atenção a >=15,00m,
 * mas só sai abaixo de 14,90m (idem 17->16,90 e 19->18,90).
 * Sem isso, nível oscilando na borda (14,98 / 15,02 / 14,99...)
 * geraria push a cada ciclo do verificador.
 */
export const LIMIARES_ALERTA = [
  { chave: 'inundacao-19', nivel: 19, nome: 'Inundação' },
  { chave: 'alerta-17', nivel: 17, nome: 'Alerta' },
  { chave: 'atencao-15', nivel: 15, nome: 'Atenção' },
];

export const HISTERESE_M = 0.10;

const NORMAL = { chave: null, nivel: 0, nome: 'Normal' };

function estadoPorChave(chave) {
  return LIMIARES_ALERTA.find((l) => l.chave === chave) || NORMAL;
}

/** Maior limiar atingido pelo nível, ou null abaixo de 15m. */
export function limiarAtingido(nivel) {
  const n = Number(nivel);
  if (!Number.isFinite(n)) return null;
  return LIMIARES_ALERTA.find((l) => n >= l.nivel) || null;
}

/**
 * Estado atual considerando histerese a partir do estado anterior:
 * na subida vale o limiar cheio; na descida, o estado anterior só
 * é abandonado quando o nível cai HISTERESE_M abaixo do limiar dele.
 */
export function estadoComHisterese(nivel, estadoAnteriorChave) {
  const n = Number(nivel);
  if (!Number.isFinite(n)) return null;
  const anterior = estadoPorChave(estadoAnteriorChave);
  const bruto = limiarAtingido(n) || NORMAL;
  if (bruto.nivel >= anterior.nivel) return bruto;
  // Descida: segura o estado anterior dentro da faixa de histerese.
  if (n >= anterior.nivel - HISTERESE_M) return anterior;
  return bruto;
}

/**
 * Decide o disparo: qualquer troca de estado (subida ou descida)
 * notifica uma vez. Mesmo estado não repete. Estado anterior
 * desconhecido (null) é tratado como Normal: assinante novo com
 * rio já em Atenção+ recebe o aviso de entrada; em Normal, nada.
 */
export function avaliarAlertaLimiar(nivel, ultimoAlertado) {
  const n = Number(nivel);
  if (!Number.isFinite(n)) {
    return { disparar: false, novoEstado: ultimoAlertado ?? null, limiar: null, estadoAnterior: null, direcao: null };
  }
  const anterior = estadoPorChave(ultimoAlertado);
  const atual = estadoComHisterese(n, ultimoAlertado);
  const trocou = atual.chave !== anterior.chave;
  return {
    disparar: trocou,
    novoEstado: atual.chave,
    limiar: atual.chave ? atual : null,
    estadoAnterior: anterior.chave ? anterior : null,
    estadoAtual: atual,
    direcao: !trocou ? null : (atual.nivel > anterior.nivel ? 'subida' : 'descida'),
  };
}

export function textoAlertaLimiar(nivel, avaliacao) {
  const n = Number(nivel);
  const nivelTxt = n.toFixed(2);
  // Compatível com chamada antiga textoAlertaLimiar(nivel, limiar).
  const atual = avaliacao?.estadoAtual || avaliacao || NORMAL;
  const anterior = avaliacao?.estadoAnterior || null;
  const direcao = avaliacao?.direcao || 'subida';

  if (direcao === 'descida') {
    const titulo = anterior
      ? `Rio Taquari saiu de ${anterior.nome} (${anterior.nivel} m)`
      : 'Rio Taquari baixou de estado';
    const corpo = atual.chave
      ? `Nível em ${nivelTxt} m em Porto de Estrela. Agora está em ${atual.nome} (${atual.nivel} m). Acompanhe no Na Cota.`
      : `Nível em ${nivelTxt} m em Porto de Estrela, abaixo da cota de Atenção (15 m). Situação normal. Acompanhe no Na Cota.`;
    return { titulo, corpo };
  }

  const proximo = LIMIARES_ALERTA.filter((l) => l.nivel > atual.nivel).at(-1);
  const titulo = `Rio Taquari em ${atual.nome} (${atual.nivel} m)`;
  const corpo = proximo
    ? `Nível em ${nivelTxt} m em Porto de Estrela. Faltam ${(proximo.nivel - n).toFixed(2)} m para ${proximo.nome} (${proximo.nivel} m). Acompanhe no Na Cota.`
    : `Nível em ${nivelTxt} m em Porto de Estrela, acima da cota de Inundação (19 m). Não atravesse área alagada.`;
  return { titulo, corpo };
}
