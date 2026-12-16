/** Avaliação pura da saúde (monitor externo aponta para /api/saude). */
export function avaliarSaude({ leitura, kvOk, agora = Date.now() } = {}) {
  const problemas = [];
  if (!kvOk) problemas.push('kv_indisponivel');
  let idadeMin = null;
  if (!leitura || !Number.isFinite(leitura.nivel)) problemas.push('sem_leitura');
  else {
    const epoch = Number(leitura._buscado_em) || Date.parse(String(leitura.data_leitura||'').replace(' ','T') + '-03:00');
    if (Number.isFinite(epoch)) idadeMin = Math.max(0, Math.round((agora - epoch) / 60000));
    if (idadeMin !== null && idadeMin > 120) problemas.push('leitura_velha');
  }
  return { ok: problemas.length === 0, problemas, idade_leitura_min: idadeMin, nivel: leitura?.nivel ?? null };
}
