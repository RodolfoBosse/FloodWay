/**
 * Alerta de limiar do rio (SGB): Atenção 15m, Alerta 17m,
 * Inundação 19m. Vale para TODO assinante push, independente de
 * local salvo — antes o verificador só alertava local cadastrado
 * a <=2m da cota, então cruzar 15m não avisava quem não tinha
 * local nessa faixa (causa de 15/12/2026).
 */
export const LIMIARES_ALERTA = [
  { chave: 'inundacao-19', nivel: 19, nome: 'Inundação' },
  { chave: 'alerta-17', nivel: 17, nome: 'Alerta' },
  { chave: 'atencao-15', nivel: 15, nome: 'Atenção' },
];

/** Maior limiar atingido pelo nível, ou null abaixo de 15m. */
export function limiarAtingido(nivel) {
  const n = Number(nivel);
  if (!Number.isFinite(n)) return null;
  return LIMIARES_ALERTA.find((l) => n >= l.nivel) || null;
}

/**
 * Decide o disparo: só quando o limiar atual é maior que o último
 * alertado (subida). Abaixo de 15m, reseta para alertar de novo
 * na próxima subida. Descida de 17 para 15 não re-alerta.
 */
export function avaliarAlertaLimiar(nivel, ultimoAlertado) {
  const atual = limiarAtingido(nivel);
  if (!atual) return { disparar: false, novoEstado: null, limiar: null };
  const ultimo = LIMIARES_ALERTA.find((l) => l.chave === ultimoAlertado);
  const disparar = !ultimo || atual.nivel > ultimo.nivel;
  return { disparar, novoEstado: atual.chave, limiar: atual };
}

export function textoAlertaLimiar(nivel, limiar) {
  const proximo = LIMIARES_ALERTA.filter((l) => l.nivel > limiar.nivel).at(-1);
  const titulo = `Rio Taquari em ${limiar.nome} (${limiar.nivel} m)`;
  const corpo = proximo
    ? `Nível em ${Number(nivel).toFixed(2)} m em Porto de Estrela. Faltam ${(proximo.nivel - nivel).toFixed(2)} m para ${proximo.nome} (${proximo.nivel} m). Acompanhe no Na Cota.`
    : `Nível em ${Number(nivel).toFixed(2)} m em Porto de Estrela, acima da cota de Inundação (19 m). Não atravesse área alagada.`;
  return { titulo, corpo };
}
