import { buscarCotaOficial, FONTE_OFICIAL_LABEL } from './_cota-oficial.js';

/**
 * GET /api/cota — nível atual do Rio Taquari direto da fonte oficial
 * (ANA/SGB, estação Porto de Estrela 86879300). Sem fonte alternativa:
 * se o serviço oficial falhar, responde 502 com nivel null e
 * estacao_offline true, para a interface mostrar a indisponibilidade
 * em vez de um número inventado ou de agregador de terceiros.
 */
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  try {
    const cota = await buscarCotaOficial();
    return res.status(200).json({
      cidade: 'lajeado',
      nivel: cota.nivel,
      cota_atual: cota.nivel,
      tendencia: cota.tendencia,
      velocidade_cm_h: cota.velocidade_cm_h,
      velocidade_formatada: cota.velocidade_formatada,
      timestamp: new Date().toISOString(),
      data_leitura: cota.data_leitura,
      minutos_atras: cota.minutos_atras,
      estacao_offline: cota.estacao_offline,
      fonte: cota.fonte
    });
  } catch (err) {
    console.warn('Fonte oficial ANA/SGB indisponível:', err.message);
    return res.status(502).json({
      erro: 'fonte_oficial_indisponivel',
      mensagem: 'Não foi possível obter a leitura oficial da estação Porto de Estrela (86879300) agora.',
      cidade: 'lajeado',
      nivel: null,
      cota_atual: null,
      tendencia: 'Estável',
      velocidade_cm_h: 0,
      velocidade_formatada: '⏸ Sem leitura recente',
      timestamp: new Date().toISOString(),
      data_leitura: null,
      minutos_atras: null,
      estacao_offline: true,
      fonte: FONTE_OFICIAL_LABEL
    });
  }
}
