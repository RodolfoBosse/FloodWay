/**
 * Decisão 3A (2026-12-14): alertar com leitura de 35 min declarando o
 * horário, em vez de esperar a fresca. Bloqueio só perto do offline
 * (> 120 min): cruzamento conhecido não fica esperando publicação.
 */
export function avaliarLeituraParaAlerta(cota) {
  const idade = Number(cota?.minutos_atras);
  if (cota?.estacao_offline || (Number.isFinite(idade) && idade > 120)) {
    return { alertar: false, declararHorario: false };
  }
  return { alertar: true, declararHorario: Number.isFinite(idade) && idade >= 30 };
}

export function sufixoHorarioLeitura(cota) {
  const m = String(cota?.data_leitura || '').match(/(\d{2}:\d{2})/);
  return m ? ` Leitura das ${m[1]}.` : '';
}

