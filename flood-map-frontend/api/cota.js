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
 * resposta de sucesso é cacheável na CDN da Vercel por 3 min, com
 * stale-while-revalidate CURTO (60s): passado esse minuto, a CDN
 * revalida de forma síncrona antes de servir — é o que impede o
 * primeiro visitante após horas sem acesso de receber leitura de
 * 30-120 min como atual (com SWR de 7 dias, ela servia a velha e
 * revalidava em segundo plano). stale-if-error continua 7 dias: se a
 * origem falhar, a CDN serve a última leitura adquirida, com horário
 * original, e o frontend recalcula a idade e marca desatualizada a
 * partir de 30 min. Leitura velha vai marcada, sem tendência. Erro
 * nunca é cacheado — mas só aparece se nunca houve leitura válida.
 */
export const CACHE_CONTROL_COTA = 'public, s-maxage=180, stale-while-revalidate=60, stale-if-error=604800';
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
    const cacheControl = CACHE_CONTROL_COTA;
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
      erro_esperado_cm: cota.erro_esperado_cm ?? null,
      aviso_incerteza: cota.aviso_incerteza ?? null,
      fonte: cota.fonte,
      origem_leitura: cota.origem_leitura || null,
      // Extras da série detalhada ANA (null quando a via usada não os traz
      // ou quando não há dado suficiente — nunca estimados por fora).
      chuva_intervalo_mm: cota.chuva_intervalo_mm ?? null,
      chuva_24h_mm: cota.chuva_24h_mm ?? null,
      chuva_48h_mm: cota.chuva_48h_mm ?? null,
      qualidade_ok: cota.qualidade_ok ?? null,
      cota_status: cota.cota_status ?? null,
      data_atualizacao: cota.data_atualizacao ?? null,
      atraso_telemetria_min: cota.atraso_telemetria_min ?? null,
      bateria_v: cota.bateria_v ?? null,
      temperatura_agua_c: cota.temperatura_agua_c ?? null,
      vazao_estimada_m3s: cota.vazao_estimada_m3s ?? null,
      vazao_estimada_faixa_m: cota.vazao_estimada_faixa_m ?? null,
      consulta: cota.consulta ?? null,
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
      velocidade_formatada: 'Sem leitura recente',
      timestamp: new Date().toISOString(),
      data_leitura: null,
      minutos_atras: null,
      estacao_offline: true,
      chuva_intervalo_mm: null,
      chuva_24h_mm: null,
      chuva_48h_mm: null,
      qualidade_ok: null,
      cota_status: null,
      data_atualizacao: null,
      atraso_telemetria_min: null,
      bateria_v: null,
      temperatura_agua_c: null,
      vazao_estimada_m3s: null,
      vazao_estimada_faixa_m: null,
      fonte: FONTE_OFICIAL_LABEL
    });
  }
}
