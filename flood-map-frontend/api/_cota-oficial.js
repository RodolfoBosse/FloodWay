/**
 * Fonte oficial única da leitura do nível do Rio Taquari.
 *
 * Estação fluviométrica Porto de Estrela (código ANA 86879300), telemetria
 * ANA/SGB (CPRM), via webservice público da ANA:
 *   https://telemetriaws1.ana.gov.br/ServiceANA.asmx/DadosHidrometeorologicos
 *     ?codEstacao=86879300&dataInicio=DD/MM/AAAA&dataFim=DD/MM/AAAA
 *
 * Retorna a série de leituras (Nível em cm, a cada 15 min). Sem credencial.
 * Não há fonte alternativa: se o serviço oficial falhar, quem chama deve
 * expor a indisponibilidade de forma explícita — nunca inventar um nível
 * nem recorrer a agregadores de terceiros.
 */

export const CODIGO_ESTACAO = '86879300';
export const FONTE_OFICIAL_LABEL = 'ANA/SGB — estação Porto de Estrela (86879300)';

/**
 * Cache da última leitura bem-sucedida (só para /api/cota; o cron de
 * alertas usa buscarCotaOficial direto, sempre leitura fresca).
 *
 * A estação transmite a cada 15 min e o frontend consulta a cada 3 min,
 * mas o webservice da ANA é lento: sem cache, cada abertura do app espera
 * a fonte. Dentro do TTL fresco a leitura em memória é servida na hora;
 * vencido o TTL, a leitura em cache é servida imediatamente e a
 * revalidação roda em segundo plano (stale-while-revalidate), reforçada
 * pelo cache HTTP/CDN configurado em api/cota.js. Se a fonte falhar, a
 * última leitura válida continua sendo servida — com o horário original
 * e, se velha, marcada estação offline e sem tendência — até o limite
 * máximo de idade; além dele (ou sem cache), o erro é explícito.
 */
export const CACHE_COTA_TTL_MS = 3 * 60 * 1000;
export const CACHE_COTA_MAX_IDADE_MS = 6 * 60 * 60 * 1000;
const OFFLINE_APOS_MIN = 120;

const URL_ANA = 'https://telemetriaws1.ana.gov.br/ServiceANA.asmx/DadosHidrometeorologicos';

async function fetchWithTimeout(url, timeoutMs = 6000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      headers: {
        'User-Agent': 'FloodWay/1.0 (+https://flood-way.vercel.app)',
        Accept: 'text/xml, application/xml, */*'
      },
      signal: controller.signal
    });
  } finally {
    clearTimeout(id);
  }
}

/** Data (DD/MM/AAAA) no fuso de Lajeado, deslocada em dias a partir de hoje. */
function dataSP(deslocamentoDias = 0) {
  const base = new Date(Date.now() + deslocamentoDias * 24 * 60 * 60 * 1000);
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(base);
  const get = (tipo) => partes.find((p) => p.type === tipo)?.value;
  return `${get('day')}/${get('month')}/${get('year')}`;
}

/** "2026-12-06 13:45:00" (horário local da estação, UTC-3) -> epoch ms. */
function parseDataHoraAna(texto) {
  const m = String(texto).trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::\d{2})?/);
  if (!m) return null;
  const t = new Date(`${m[1]}T${m[2]}:00-03:00`).getTime();
  return Number.isNaN(t) ? null : t;
}

/**
 * Extrai as leituras do XML da ANA pareando DataHora/Nivel na ordem do
 * documento e ordenando da mais recente para a mais antiga.
 */
export function parseLeiturasAna(xml) {
  const horas = [...String(xml).matchAll(/<DataHora>([^<]+)<\/DataHora>/g)].map((m) => m[1]);
  const niveis = [...String(xml).matchAll(/<Nivel>([^<]+)<\/Nivel>/g)].map((m) => m[1]);
  const total = Math.min(horas.length, niveis.length);
  const leituras = [];
  for (let i = 0; i < total; i++) {
    const nivelCm = parseFloat(String(niveis[i]).replace(',', '.'));
    const epoch = parseDataHoraAna(horas[i]);
    if (Number.isFinite(nivelCm) && nivelCm > 0 && epoch !== null) {
      leituras.push({ nivelCm, dataHora: String(horas[i]).trim(), epoch });
    }
  }
  leituras.sort((a, b) => b.epoch - a.epoch);
  return leituras;
}

function formatarTendencia(velCmH) {
  if (velCmH > 0.5) {
    return { tendencia: 'Subindo', velocidade_formatada: `▲ Subindo a ${velCmH.toFixed(1).replace('.', ',')} cm/hora` };
  }
  if (velCmH < -0.5) {
    return { tendencia: 'Descendo', velocidade_formatada: `▼ Descendo a ${Math.abs(velCmH).toFixed(1).replace('.', ',')} cm/hora` };
  }
  return { tendencia: 'Estável', velocidade_formatada: '⏸ Estável' };
}

/**
 * Busca a leitura oficial mais recente e calcula a tendência a partir das
 * leituras oficiais da última hora (janela ~60 min, menos ruidosa que o
 * delta de 15 min). Lança erro se a fonte oficial estiver indisponível ou
 * não retornar leituras — o chamador decide como expor a falha.
 */
export async function buscarCotaOficial() {
  // Janela de 3 dias: garante leitura recente + base de tendência mesmo
  // após virada de dia ou atraso de transmissão da estação.
  const url = `${URL_ANA}?codEstacao=${CODIGO_ESTACAO}&dataInicio=${dataSP(-2)}&dataFim=${dataSP(0)}`;
  // Serviço antigo da ANA é lento/intermitente: uma retentativa antes de
  // declarar indisponibilidade (sem recorrer a nenhuma outra fonte).
  let leituras = [];
  let ultimoErro = null;
  for (let tentativa = 0; tentativa < 2 && leituras.length === 0; tentativa++) {
    try {
      const resp = await fetchWithTimeout(url, 8000);
      if (!resp.ok) throw new Error(`ANA respondeu HTTP ${resp.status}`);
      leituras = parseLeiturasAna(await resp.text());
      if (leituras.length === 0) ultimoErro = new Error('ANA não retornou leituras para a estação 86879300');
    } catch (err) {
      ultimoErro = err;
    }
  }
  if (leituras.length === 0 && ultimoErro) {
    // mantém a mensagem de ausência de leituras abaixo quando aplicável
    if (!/não retornou leituras/.test(ultimoErro.message)) throw ultimoErro;
  }
  if (leituras.length === 0) {
    throw new Error('ANA não retornou leituras para a estação 86879300');
  }

  const atual = leituras[0];
  const nivel = Math.round((atual.nivelCm / 100) * 100) / 100;
  const minutosAtras = Math.max(0, Math.round((Date.now() - atual.epoch) / 60000));
  const estacaoOffline = minutosAtras > OFFLINE_APOS_MIN;

  // Tendência: leitura mais próxima de 60 min antes da atual (aceita
  // 30–180 min); fora disso, não afirma velocidade.
  let velocidadeCmH = 0;
  let tendencia = 'Estável';
  let velocidadeFormatada = estacaoOffline ? '⏸ Sem leitura recente' : '⏸ Estável';
  const alvo = atual.epoch - 60 * 60 * 1000;
  let referencia = null;
  for (const leitura of leituras.slice(1)) {
    const diffMin = (atual.epoch - leitura.epoch) / 60000;
    if (diffMin < 30) continue;
    if (diffMin > 180) break;
    if (!referencia || Math.abs(leitura.epoch - alvo) < Math.abs(referencia.epoch - alvo)) {
      referencia = leitura;
    }
  }
  if (referencia && !estacaoOffline) {
    const diffHoras = (atual.epoch - referencia.epoch) / (1000 * 60 * 60);
    velocidadeCmH = Math.round(((atual.nivelCm - referencia.nivelCm) / diffHoras) * 10) / 10;
    ({ tendencia, velocidade_formatada: velocidadeFormatada } = formatarTendencia(velocidadeCmH));
  }

  return {
    nivel,
    tendencia,
    velocidade_cm_h: velocidadeCmH,
    velocidade_formatada: velocidadeFormatada,
    data_leitura: atual.dataHora,
    minutos_atras: minutosAtras,
    estacao_offline: estacaoOffline,
    fonte: FONTE_OFICIAL_LABEL
  };
}

let cacheCota = null; // { cota, buscadoEm }
let revalidacaoEmAndamento = null;

/**
 * Recalcula idade/offline no momento de servir: uma leitura guardada em
 * cache não pode continuar se apresentando como recente, nem manter
 * tendência quando já está velha. O horário original é preservado.
 */
function comIdadeRecalculada(cota, origemCache) {
  const epoch = parseDataHoraAna(cota.data_leitura);
  const minutosAtras = epoch === null
    ? cota.minutos_atras
    : Math.max(0, Math.round((Date.now() - epoch) / 60000));
  const estacaoOffline = minutosAtras !== null && minutosAtras > OFFLINE_APOS_MIN;
  return {
    ...cota,
    minutos_atras: minutosAtras,
    estacao_offline: estacaoOffline,
    ...(estacaoOffline
      ? { tendencia: 'Estável', velocidade_cm_h: 0, velocidade_formatada: '⏸ Sem leitura recente' }
      : {}),
    cache: {
      origem: origemCache,
      idade_segundos: cacheCota ? Math.max(0, Math.round((Date.now() - cacheCota.buscadoEm) / 1000)) : 0
    }
  };
}

function revalidarCache() {
  if (!revalidacaoEmAndamento) {
    revalidacaoEmAndamento = buscarCotaOficial()
      .then((cota) => {
        cacheCota = { cota, buscadoEm: Date.now() };
        return cota;
      })
      .finally(() => {
        revalidacaoEmAndamento = null;
      });
    // A revalidação em segundo plano não pode derrubar o processo com
    // rejeição não tratada; quem aguarda a promessa ainda vê o erro.
    revalidacaoEmAndamento.catch(() => {});
  }
  return revalidacaoEmAndamento;
}

/**
 * Leitura oficial com cache stale-while-revalidate para /api/cota.
 * - Cache fresco (< TTL): serve na hora, sem tocar a ANA.
 * - Cache vencido: serve na hora e revalida em segundo plano.
 * - Sem cache utilizável: aguarda a fonte (requisições simultâneas
 *   compartilham a mesma busca); se ela falhar, lança o erro para o
 *   chamador responder a indisponibilidade explicitamente.
 */
export async function buscarCotaOficialComCache() {
  if (cacheCota) {
    const idade = Date.now() - cacheCota.buscadoEm;
    if (idade < CACHE_COTA_TTL_MS) {
      return comIdadeRecalculada(cacheCota.cota, 'memoria');
    }
    if (idade < CACHE_COTA_MAX_IDADE_MS) {
      revalidarCache();
      return comIdadeRecalculada(cacheCota.cota, 'memoria_revalidando');
    }
  }
  try {
    const cota = await revalidarCache();
    return comIdadeRecalculada(cota, 'fonte');
  } catch (err) {
    if (cacheCota && Date.now() - cacheCota.buscadoEm < CACHE_COTA_MAX_IDADE_MS) {
      return comIdadeRecalculada(cacheCota.cota, 'memoria_fonte_indisponivel');
    }
    throw err;
  }
}
