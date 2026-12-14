/**
 * Aquecedor programado (decisão 4A, 2026-12-14): chamado por agendador
 * externo a cada ~10 min, força a revalidação da leitura oficial e
 * persiste no KV, para o primeiro visitante não pagar a espera nem
 * receber leitura velha. Fail-closed: sem CRON_SECRET configurado,
 * não roda (não virar martelo público contra a ANA).
 */
import { aquecerCacheCota } from '../_cota-oficial.js';

export default async function handler(req, res) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo) {
    return res.status(503).json({ status: 'erro', erro: 'aquecedor_nao_configurado' });
  }
  if (req.headers?.authorization !== `Bearer ${segredo}`) {
    return res.status(401).json({ status: 'erro', erro: 'nao_autorizado' });
  }
  try {
    const cota = await aquecerCacheCota();
    return res.status(200).json({
      status: 'sucesso',
      nivel: cota.nivel,
      data_leitura: cota.data_leitura,
      minutos_atras: cota.minutos_atras,
      origem_leitura: cota.origem_leitura || null,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    return res.status(502).json({ status: 'erro', erro: 'fonte_oficial_indisponivel' });
  }
}
