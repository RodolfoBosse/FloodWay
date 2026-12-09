import { buscarCotaOficialComCache, FONTE_OFICIAL_LABEL } from './_cota-oficial.js';

/**
 * GET /api/cota — nível atual do Rio Taquari direto da fonte oficial
 * (ANA/SGB, estação Porto de Estrela 86879300). Sem fonte alternativa:
 * se o serviço oficial falhar e não houver leitura válida em cache,
 * responde 502 com nivel null e estacao_offline true, para a interface
 * mostrar a indisponibilidade em vez de um número inventado ou de
 * agregador de terceiros.
 *
 * Cache: a fonte é lenta e a estação transmite a cada 15 min, então a
 * resposta de sucesso é cacheável na CDN da Vercel por 3 min com
 * stale-while-revalidate/stale-if-error de 7 dias: a CDN continua
 * servindo a última leitura adquirida (com horário original) mesmo se
 * a ANA cair ou a instância esfriar, revalidando em segundo plano.
 * Somado ao cache em memória/persistente de _cota-oficial.js. Leitura
 * velha vai marcada desatualizada/offline, sem tendência. Erro nunca é
 * cacheado — mas só aparece se nunca houve leitura válida.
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
    const cota = await buscarCotaOficialComCache();
    const cacheControl = 'public, s-maxage=180, stale-while-revalidate=604800, stale-if-error=604800';
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('Vercel-CDN-Cache-Control', cacheControl);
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
      leitura_desatualizada: Boolean(cota.leitura_desatualizada),
      fonte: cota.fonte,
      origem_leitura: cota.origem_leitura || null,
      cache: cota.cache
    });
  } catch (err) {
    console.warn('Fonte oficial ANA/SGB indisponível:', err.message);
    res.setHeader('Cache-Control', 'no-store');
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
