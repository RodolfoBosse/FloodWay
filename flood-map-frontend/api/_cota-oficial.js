/**
 * Fonte oficial única da leitura do nível do Rio Taquari.
 *
 * Estação fluviométrica Porto de Estrela (código ANA 86879300), telemetria
 * ANA/SGB (CPRM). Duas vias oficiais da própria ANA, nesta ordem:
 *   1. HidroWebService (novo, autenticado) — primária quando as variáveis
 *      ANA_HIDRO_IDENTIFICADOR e ANA_HIDRO_SENHA estão configuradas:
 *        GET https://www.ana.gov.br/hidrowebservice/EstacoesTelemetricas/OAUth/v1
 *            (headers Identificador/Senha -> items.tokenautenticacao)
 *        GET .../EstacoesTelemetricas/HidroinfoanaSerieTelemetricaAdotada/v1
 *            (Authorization: Bearer <token>; Cota_Adotada em cm)
 *   2. ServiceANA legado (público, sem credencial) — fallback enquanto a
 *      ANA o mantiver (prorrogado até 30/06/2026 segundo aviso oficial):
 *        https://telemetriaws1.ana.gov.br/ServiceANA.asmx/DadosHidrometeorologicos
 *
 * A credencial NUNCA fica no código: só nas variáveis de ambiente da
 * Vercel. Se as duas vias oficiais falharem, quem chama deve expor a
 * indisponibilidade de forma explícita — nunca inventar um nível nem
 * recorrer a agregadores de terceiros. A origem de cada leitura vai no
 * campo `origem_leitura` e no log do servidor (sem credencial), para
 * avaliar o comportamento da nova API durante a transição.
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
// Última leitura adquirida continua exibível por até 7 dias (marcada
// desatualizada/offline e sem tendência quando velha): mostrar o último
// dado oficial conhecido, com horário e idade, é melhor que "— m".
export const CACHE_COTA_MAX_IDADE_MS = 7 * 24 * 60 * 60 * 1000;
const OFFLINE_APOS_MIN = 120;

const URL_ANA = 'https://telemetriaws1.ana.gov.br/ServiceANA.asmx/DadosHidrometeorologicos';
const URL_HIDRO_BASE = 'https://www.ana.gov.br/hidrowebservice/EstacoesTelemetricas';

async function fetchWithTimeout(url, timeoutMs = 6000, opcoes = {}) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...opcoes,
      headers: {
        'User-Agent': 'FloodWay/1.0 (+https://flood-way.vercel.app)',
        Accept: 'text/xml, application/xml, */*',
        ...(opcoes.headers || {})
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

/** Data (AAAA-MM-DD) de hoje no fuso de Lajeado, para o HidroWebService. */
function dataISO() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

/**
 * Extrai as leituras do JSON do HidroWebService (série telemétrica
 * adotada): items[] com Data_Hora_Medicao e Cota_Adotada (cm). Aceita
 * variações de caixa nos nomes dos campos, como a API já variou.
 */
export function parseLeiturasHidroWebService(payload) {
  const itens = Array.isArray(payload?.items) ? payload.items : [];
  const leituras = [];
  for (const item of itens) {
    if (!item || typeof item !== 'object') continue;
    const campo = (nome) => {
      const chave = Object.keys(item).find(
        (k) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === nome
      );
      return chave ? item[chave] : undefined;
    };
    const nivelCm = parseFloat(String(campo('cotaadotada') ?? '').replace(',', '.'));
    const dataHora = String(campo('datahoramedicao') ?? '').trim();
    const epoch = parseDataHoraAna(dataHora);
    if (Number.isFinite(nivelCm) && nivelCm > 0 && epoch !== null) {
      leituras.push({ nivelCm, dataHora, epoch });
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
 * Via legada (ServiceANA público). O serviço antigo é lento e às vezes
 * aceita a conexão sem responder (visto em 2026-12-08). Retentativas com
 * backoff e janela crescente. Lança erro se não houver leituras.
 */
async function buscarLeiturasLegado(tentativas) {
  let ultimoErro = null;
  for (const { janelaDias, timeoutMs, esperaAntesMs } of tentativas) {
    if (esperaAntesMs > 0) await new Promise((r) => setTimeout(r, esperaAntesMs));
    const url = `${URL_ANA}?codEstacao=${CODIGO_ESTACAO}&dataInicio=${dataSP(-janelaDias)}&dataFim=${dataSP(0)}`;
    try {
      const resp = await fetchWithTimeout(url, timeoutMs);
      if (!resp.ok) throw new Error(`ANA (legado) respondeu HTTP ${resp.status}`);
      const leituras = parseLeiturasAna(await resp.text());
      if (leituras.length > 0) return leituras;
      ultimoErro = new Error('ANA (legado) não retornou leituras para a estação 86879300');
    } catch (err) {
      ultimoErro = err;
    }
  }
  throw ultimoErro || new Error('ANA (legado) não retornou leituras para a estação 86879300');
}

/**
 * Via nova (HidroWebService autenticado). Credenciais somente das
 * variáveis de ambiente ANA_HIDRO_IDENTIFICADOR / ANA_HIDRO_SENHA.
 * Token em memória da instância, renovado em 401. Retorna null quando
 * não configurado (transição: legado continua primário até configurar).
 */
let tokenHidro = null; // { token, obtidoEm }
const TOKEN_HIDRO_TTL_MS = 50 * 60 * 1000;

async function autenticarHidro(identificador, senha) {
  const resp = await fetchWithTimeout(`${URL_HIDRO_BASE}/OAUth/v1`, 4000, {
    headers: { Identificador: identificador, Senha: senha, Accept: 'application/json' }
  });
  if (!resp.ok) throw new Error(`HidroWebService autenticação HTTP ${resp.status}`);
  const payload = await resp.json().catch(() => null);
  const itens = payload?.items;
  const token = Array.isArray(itens) ? itens[0]?.tokenautenticacao : itens?.tokenautenticacao;
  if (!token) throw new Error('HidroWebService autenticação sem token na resposta');
  tokenHidro = { token, obtidoEm: Date.now() };
  return token;
}

async function buscarLeiturasHidroWebService() {
  const identificador = process.env.ANA_HIDRO_IDENTIFICADOR;
  const senha = process.env.ANA_HIDRO_SENHA;
  if (!identificador || !senha) return null;

  const consultar = async (token, intervalo, timeoutMs) => {
    const params = new URLSearchParams({
      'Código da Estação': CODIGO_ESTACAO,
      'Tipo Filtro Data': 'DATA_LEITURA',
      'Data de Busca (yyyy-MM-dd)': dataISO(),
      'Range Intervalo de busca': intervalo
    });
    return fetchWithTimeout(
      `${URL_HIDRO_BASE}/HidroinfoanaSerieTelemetricaAdotada/v1?${params}`,
      timeoutMs,
      { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
    );
  };

  let token = tokenHidro && Date.now() - tokenHidro.obtidoEm < TOKEN_HIDRO_TTL_MS
    ? tokenHidro.token
    : await autenticarHidro(identificador, senha);

  // DIAS_2 cobre a leitura recente e a tendência; se vier vazio (estação
  // dias sem transmitir), DIAS_7 garante a última leitura disponível.
  for (const { intervalo, timeoutMs } of [
    { intervalo: 'DIAS_2', timeoutMs: 5000 },
    { intervalo: 'DIAS_7', timeoutMs: 5000 }
  ]) {
    let resp = await consultar(token, intervalo, timeoutMs);
    if (resp.status === 401) {
      tokenHidro = null;
      token = await autenticarHidro(identificador, senha);
      resp = await consultar(token, intervalo, timeoutMs);
    }
    if (!resp.ok) throw new Error(`HidroWebService respondeu HTTP ${resp.status}`);
    const payload = await resp.json().catch(() => null);
    if (!payload || !Array.isArray(payload.items)) {
      throw new Error('HidroWebService retornou formato inesperado');
    }
    const leituras = parseLeiturasHidroWebService(payload);
    if (leituras.length > 0) return leituras;
  }
  throw new Error('HidroWebService não retornou leituras para a estação 86879300');
}

/** Monta a cota (nível, tendência, idade) a partir das leituras oficiais. */
function montarCota(leituras, origemLeitura) {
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

  // Log de avaliação da transição: origem e leitura, nunca credencial.
  console.info(`[cota] origem=${origemLeitura} nivel=${nivel} data_leitura=${atual.dataHora} minutos_atras=${minutosAtras}`);
  return {
    nivel,
    tendencia,
    velocidade_cm_h: velocidadeCmH,
    velocidade_formatada: velocidadeFormatada,
    data_leitura: atual.dataHora,
    minutos_atras: minutosAtras,
    estacao_offline: estacaoOffline,
    fonte: FONTE_OFICIAL_LABEL,
    origem_leitura: origemLeitura
  };
}

/**
 * Busca a leitura oficial mais recente. Com credenciais configuradas, o
 * HidroWebService é primário e o legado é fallback (orçamento total
 * dentro do maxDuration de 30s); sem credenciais, só o legado, como
 * hoje. Se tudo falhar, lança erro — nenhum número inventado.
 */
export async function buscarCotaOficial() {
  let erroHidro = null;
  try {
    const leituras = await buscarLeiturasHidroWebService();
    if (leituras) return montarCota(leituras, 'hidrowebservice');
  } catch (err) {
    erroHidro = err;
    console.warn(`[cota] hidrowebservice falhou, tentando legado: ${err.message}`);
  }
  const tentativas = erroHidro
    ? [
        { janelaDias: 2, timeoutMs: 5000, esperaAntesMs: 0 },
        { janelaDias: 7, timeoutMs: 7000, esperaAntesMs: 800 }
      ]
    : [
        { janelaDias: 2, timeoutMs: 5000, esperaAntesMs: 0 },
        { janelaDias: 2, timeoutMs: 5000, esperaAntesMs: 800 },
        { janelaDias: 7, timeoutMs: 7000, esperaAntesMs: 1600 }
      ];
  try {
    const leituras = await buscarLeiturasLegado(tentativas);
    return montarCota(leituras, 'serviceana_legado');
  } catch (errLegado) {
    if (erroHidro) {
      throw new Error(`Fontes oficiais indisponíveis (HidroWebService: ${erroHidro.message}; legado: ${errLegado.message})`);
    }
    throw errLegado;
  }
}

let cacheCota = null; // { cota, buscadoEm }
let revalidacaoEmAndamento = null;

/**
 * Persistência opcional da última leitura (sobrevive a instância fria).
 * O projeto não tem banco/KV configurado; se um dia forem definidas as
 * variáveis KV_REST_API_URL/KV_REST_API_TOKEN (Vercel KV) ou
 * UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN, a última leitura
 * bem-sucedida passa a ser gravada/lida via REST, sem dependência nova.
 * Sem essas variáveis, a persistência fica por conta do cache CDN de
 * /api/cota (stale longo) e da última leitura guardada no aparelho.
 */
const CHAVE_PERSISTENTE = `floodway:ultima-leitura:${CODIGO_ESTACAO}`;

function configPersistencia() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

async function lerUltimaLeituraPersistente() {
  const cfg = configPersistencia();
  if (!cfg) return null;
  try {
    const resposta = await fetch(`${cfg.url}/get/${encodeURIComponent(CHAVE_PERSISTENTE)}`, {
      headers: { Authorization: `Bearer ${cfg.token}` },
      signal: AbortSignal.timeout(2000)
    });
    if (!resposta.ok) return null;
    const { result } = await resposta.json();
    if (!result) return null;
    const cota = typeof result === 'string' ? JSON.parse(result) : result;
    if (!cota || !Number.isFinite(cota.nivel) || !cota.data_leitura) return null;
    return cota;
  } catch {
    return null;
  }
}

function salvarUltimaLeituraPersistente(cota) {
  const cfg = configPersistencia();
  if (!cfg) return;
  // Fire-and-forget: persistir nunca pode atrasar nem derrubar a resposta.
  fetch(`${cfg.url}/set/${encodeURIComponent(CHAVE_PERSISTENTE)}?EX=${30 * 24 * 60 * 60}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cota),
    signal: AbortSignal.timeout(2000)
  }).catch(() => {});
}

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
    leitura_desatualizada: estacaoOffline,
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
        salvarUltimaLeituraPersistente(cota);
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
  // Instância fria: se houver última leitura persistida (KV, quando
  // configurado), serve ela na hora — com horário/idade originais — e
  // revalida em segundo plano, em vez de esperar a ANA ou dar 502.
  const persistida = await lerUltimaLeituraPersistente();
  if (persistida) {
    const epoch = parseDataHoraAna(persistida.data_leitura);
    if (epoch !== null && Date.now() - epoch < CACHE_COTA_MAX_IDADE_MS) {
      cacheCota = { cota: persistida, buscadoEm: epoch };
      revalidarCache();
      return comIdadeRecalculada(persistida, 'persistente_revalidando');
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
