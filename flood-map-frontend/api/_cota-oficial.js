/**
 * Fonte oficial única da leitura do nível do Rio Taquari.
 *
 * Estação fluviométrica Porto de Estrela (código ANA 86879300), telemetria
 * ANA/SGB (CPRM). Vias oficiais da própria ANA, nesta ordem:
 *   1. HidroWebService (autenticado, via _ana-hidro.js) — primária quando
 *      ANA_HIDRO_IDENTIFICADOR/ANA_HIDRO_SENHA estão configuradas: série
 *      telemétrica DETALHADA (cota + chuva acumulada + status + saúde da
 *      estação) e, se ela falhar, a série ADOTADA.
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

import {
  anaHidroGet,
  buscarSerieTelemetrica,
  campoAna,
  dataISOAna,
  deltaChuvaAcumulada,
  fetchComTimeout,
  hidroConfigurado,
  numeroAna,
  parseDataHoraAna,
  parseLeiturasTelemetria,
  qualidadeOk,
  tendenciaCmH
} from './_ana-hidro.js';

export const CODIGO_ESTACAO = '86879300';
export const FONTE_OFICIAL_LABEL = 'ANA/SGB — estação Porto de Estrela (86879300)';

/**
 * Cache da última leitura bem-sucedida (só para /api/cota; o cron de
 * alertas usa buscarCotaOficial direto, sempre leitura fresca).
 *
 * A estação transmite a cada 15 min e o frontend consulta a cada 3 min,
 * mas o webservice da ANA é lento: sem cache, cada abertura do app espera
 * a fonte. Dentro do TTL fresco a leitura em memória é servida na hora;
 * vencido o TTL com leitura ainda recente (< 30 min), ela é servida
 * imediatamente e a revalidação roda em segundo plano. A partir de
 * 30 min de idade da LEITURA (duas transmissões perdidas), a requisição
 * AGUARDA a fonte antes de responder: revalidar "em segundo plano" após
 * responder não anda em serverless (a instância congela), e era assim
 * que o primeiro visitante após horas sem acesso recebia leitura de
 * 30-120 min como se fosse atual (caso real 2026-12-14 09:03, leitura
 * das 07:45). Se a fonte falhar ou estourar o timeout de espera, a
 * última leitura válida continua sendo servida — com horário original,
 * marcada desatualizada e sem tendência — até o limite máximo de
 * idade; além dele (ou sem cache), o erro é explícito.
 */
export const CACHE_COTA_TTL_MS = 3 * 60 * 1000;
// Última leitura adquirida continua exibível por até 7 dias (marcada
// desatualizada/offline e sem tendência quando velha): mostrar o último
// dado oficial conhecido, com horário e idade, é melhor que "— m".
export const CACHE_COTA_MAX_IDADE_MS = 7 * 24 * 60 * 60 * 1000;
const OFFLINE_APOS_MIN = 120;
// A partir daqui a leitura não é mais "atual": exige revalidação
// aguardada e, se não atualizar, sai marcada desatualizada e sem
// tendência. OFFLINE_APOS_MIN continua sendo a semântica de estação
// offline (> 2h sem transmitir).
export const DESATUALIZADA_APOS_MIN = 30;
// Teto da espera pela fonte quando a leitura guardada já está
// desatualizada: cabe no maxDuration de 30s de /api/cota com folga
// para responder o fallback marcado. A busca continua em segundo
// plano e atualiza o cache para a próxima requisição.
export const REVALIDACAO_AGUARDADA_TIMEOUT_MS = 20 * 1000;

const URL_ANA = 'https://telemetriaws1.ana.gov.br/ServiceANA.asmx/DadosHidrometeorologicos';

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

/** Compatibilidade: leituras do HidroWebService (ver _ana-hidro.js). */
export function parseLeiturasHidroWebService(payload) {
  return parseLeiturasTelemetria(payload);
}

function formatarTendencia(velCmH) {
  if (velCmH > 0.5) {
    return { tendencia: 'Subindo', velocidade_formatada: `Subindo a ${velCmH.toFixed(1).replace('.', ',')} cm/hora` };
  }
  if (velCmH < -0.5) {
    return { tendencia: 'Descendo', velocidade_formatada: `Descendo a ${Math.abs(velCmH).toFixed(1).replace('.', ',')} cm/hora` };
  }
  return { tendencia: 'Estável', velocidade_formatada: 'Estável' };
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
      const resp = await fetchComTimeout(url, timeoutMs, { headers: { Accept: 'text/xml, application/xml, */*' } });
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
 * Via HidroWebService (autenticado, _ana-hidro.js): série DETALHADA
 * primária; se ela falhar, série ADOTADA; o legado é o fallback seguinte
 * (em buscarCotaOficial). Retorna null quando não configurado (legado
 * continua sendo a via). DIAS_2 cobre leitura recente, tendência e chuva
 * 24/48h; vazio (estação dias sem transmitir) tenta DIAS_7 para garantir
 * a última leitura disponível, como antes.
 */
async function buscarLeiturasHidroWebService() {
  if (!hidroConfigurado()) return null;
  let erroDetalhada = null;
  try {
    for (const intervalo of ['DIAS_2', 'DIAS_7']) {
      const leituras = await buscarSerieTelemetrica(CODIGO_ESTACAO, {
        detalhada: true, intervalo, timeoutMs: 5000
      });
      if (leituras.length > 0) return { leituras, serie: 'detalhada' };
    }
    throw new Error('HidroWebService (detalhada) não retornou leituras para a estação 86879300');
  } catch (err) {
    erroDetalhada = err;
    console.warn(`[cota] série detalhada falhou, tentando adotada: ${err.message}`);
  }
  try {
    const leituras = await buscarSerieTelemetrica(CODIGO_ESTACAO, {
      detalhada: false, intervalo: 'DIAS_2', timeoutMs: 4000
    });
    if (leituras.length > 0) return { leituras, serie: 'adotada' };
    throw new Error('HidroWebService (adotada) não retornou leituras para a estação 86879300');
  } catch (errAdotada) {
    throw new Error(`detalhada: ${erroDetalhada.message}; adotada: ${errAdotada.message}`);
  }
}

/**
 * Curva de descarga (HidroSerieCurvaDescarga/v1) para estimar a vazão em
 * Porto de Estrela, onde a telemetria não traz Vazao_Adotada. Cache longo
 * em memória (~24h; curva muda raramente) e falha nunca derruba a leitura
 * do nível: sem curva utilizável, a vazão estimada é null.
 */
const CURVA_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CURVA_FALHA_RETRY_MS = 10 * 60 * 1000;
let cacheCurvas = null; // { curvas, buscadoEm }
let curvasEmAndamento = null;
let ultimaFalhaCurvaEm = 0;

export function parseCurvasDescarga(payload) {
  const itens = Array.isArray(payload?.items) ? payload.items : [];
  const curvas = [];
  for (const item of itens) {
    const a = numeroAna(campoAna(item, 'coefa'));
    const h0 = numeroAna(campoAna(item, 'coefh0'));
    const n = numeroAna(campoAna(item, 'coefn'));
    const cotaMinCm = numeroAna(campoAna(item, 'cotaminima'));
    const cotaMaxCm = numeroAna(campoAna(item, 'cotamaxima'));
    const validadeInicio = parseDataHoraAna(campoAna(item, 'periodovalidadeinicio'));
    const validadeFimBruta = parseDataHoraAna(campoAna(item, 'periodovalidadefim'));
    if (a === null || h0 === null || n === null || cotaMinCm === null || cotaMaxCm === null) continue;
    curvas.push({
      a, h0, n,
      faixa_m: [Math.round(cotaMinCm) / 100, Math.round(cotaMaxCm) / 100],
      validade_inicio: validadeInicio,
      // Fim de validade é uma data: vale o dia inteiro.
      validade_fim: validadeFimBruta === null ? null : validadeFimBruta + 24 * 60 * 60 * 1000 - 1
    });
  }
  return curvas;
}

/**
 * Q = a * (h - h0)^n (h em m), só dentro da faixa de cotas da curva e do
 * período de validade na data da leitura — extrapolar em cheia seria
 * chute. Sem curva aplicável: { vazao_estimada_m3s: null, faixa: null }.
 */
export function estimarVazaoComCurvas(curvas, nivelM, epochLeitura) {
  const vazio = { vazao_estimada_m3s: null, vazao_estimada_faixa_m: null };
  if (!Array.isArray(curvas) || !Number.isFinite(nivelM)) return vazio;
  const aplicaveis = curvas.filter((c) =>
    c.a > 0 && c.n > 0 && nivelM > c.h0 &&
    nivelM >= c.faixa_m[0] && nivelM <= c.faixa_m[1] &&
    (c.validade_inicio === null || epochLeitura >= c.validade_inicio) &&
    (c.validade_fim === null || epochLeitura <= c.validade_fim)
  );
  if (aplicaveis.length === 0) return vazio;
  // Havendo mais de uma, a de validade mais recente manda.
  aplicaveis.sort((x, y) => (y.validade_inicio ?? 0) - (x.validade_inicio ?? 0));
  const curva = aplicaveis[0];
  const q = curva.a * Math.pow(nivelM - curva.h0, curva.n);
  if (!Number.isFinite(q) || q < 0) return vazio;
  return {
    vazao_estimada_m3s: Math.round(q * 10) / 10,
    vazao_estimada_faixa_m: curva.faixa_m
  };
}

async function buscarCurvasDescarga() {
  if (cacheCurvas && Date.now() - cacheCurvas.buscadoEm < CURVA_CACHE_TTL_MS) {
    return cacheCurvas.curvas;
  }
  if (Date.now() - ultimaFalhaCurvaEm < CURVA_FALHA_RETRY_MS) {
    return cacheCurvas?.curvas ?? null;
  }
  if (!curvasEmAndamento) {
    curvasEmAndamento = anaHidroGet(
      'HidroSerieCurvaDescarga/v1',
      {
        'Código da Estação': CODIGO_ESTACAO,
        // Janela larga: traz todas as curvas da estação (são poucas) e a
        // escolha é pela validade/faixa, não pelo filtro da API.
        'Data Inicial (yyyy-MM-dd)': '2018-01-01',
        'Data Final (yyyy-MM-dd)': dataISOAna()
      },
      4000
    )
      .then((payload) => {
        const curvas = parseCurvasDescarga(payload);
        cacheCurvas = { curvas, buscadoEm: Date.now() };
        return curvas;
      })
      .catch((err) => {
        ultimaFalhaCurvaEm = Date.now();
        console.warn(`[cota] curva de descarga indisponível (vazão estimada null): ${err.message}`);
        return cacheCurvas?.curvas ?? null; // curva velha em cache ainda serve
      })
      .finally(() => { curvasEmAndamento = null; });
  }
  return curvasEmAndamento;
}

/** Monta a cota (nível, tendência, idade) a partir das leituras oficiais. */
function montarCota(leituras, origemLeitura) {
  const atual = leituras[0];
  const nivel = Math.round((atual.nivelCm / 100) * 100) / 100;
  const minutosAtras = Math.max(0, Math.round((Date.now() - atual.epoch) / 60000));
  const estacaoOffline = minutosAtras > OFFLINE_APOS_MIN;
  const leituraDesatualizada = minutosAtras >= DESATUALIZADA_APOS_MIN;

  // Sem leituras suficientes para calcular a tendência, ela fica
  // aguardando (null) — nunca "Estável" com 0 inventado.
  let velocidadeCmH = null;
  let tendencia = null;
  let velocidadeFormatada = leituraDesatualizada
    ? 'Sem leitura recente'
    : 'Tendência aguardando próxima leitura';
  // Tendência calculada sobre série que terminou há >= 30 min não é
  // movimento de agora: suspensa, nunca extrapolada.
  const velocidade = leituraDesatualizada ? null : tendenciaCmH(leituras);
  if (velocidade !== null) {
    velocidadeCmH = velocidade;
    ({ tendencia, velocidade_formatada: velocidadeFormatada } = formatarTendencia(velocidadeCmH));
  }

  // Campos extras da série detalhada (null na adotada/legado, que não os
  // trazem): chuva pelo delta do contador acumulado, qualidade pelos
  // status oficiais, atraso real da telemetria e saúde da estação.
  const atrasoMin = atual.epoch_atualizacao != null
    ? Math.round((atual.epoch_atualizacao - atual.epoch) / 60000)
    : null;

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
    leitura_desatualizada: leituraDesatualizada,
    fonte: FONTE_OFICIAL_LABEL,
    origem_leitura: origemLeitura,
    chuva_intervalo_mm: atual.chuva_intervalo_mm ?? null,
    chuva_24h_mm: deltaChuvaAcumulada(leituras, 24),
    chuva_48h_mm: deltaChuvaAcumulada(leituras, 48),
    qualidade_ok: qualidadeOk(atual.cota_status ?? null, atual.chuva_status ?? null),
    cota_status: atual.cota_status ?? null,
    data_atualizacao: atual.data_atualizacao ?? null,
    atraso_telemetria_min: atrasoMin !== null && atrasoMin >= 0 ? atrasoMin : null,
    bateria_v: atual.bateria_v ?? null,
    temperatura_agua_c: atual.temperatura_agua_c ?? null,
    // Preenchidos em buscarCotaOficial via curva de descarga (só na via
    // HidroWebService); null fora da faixa/validade ou sem curva.
    vazao_estimada_m3s: null,
    vazao_estimada_faixa_m: null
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
    const resultado = await buscarLeiturasHidroWebService();
    if (resultado) {
      const cota = montarCota(resultado.leituras, 'hidrowebservice');
      console.info(`[cota] serie=${resultado.serie}`);
      // Vazão estimada é contexto: falha/fora da faixa vira null e nunca
      // derruba nem atrasa além do timeout curto a leitura do nível.
      const curvas = await buscarCurvasDescarga().catch(() => null);
      if (curvas) {
        Object.assign(cota, estimarVazaoComCurvas(curvas, cota.nivel, resultado.leituras[0].epoch));
      }
      return cota;
    }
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
  if (!cfg) return Promise.resolve();
  // Quem revalida aguarda esta gravação (timeout curto, erro ignorado):
  // em serverless, promessa solta após a resposta pode ser congelada e a
  // última leitura persistida nunca atualizaria.
  return fetch(`${cfg.url}/set/${encodeURIComponent(CHAVE_PERSISTENTE)}?EX=${30 * 24 * 60 * 60}`, {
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
  const leituraDesatualizada = minutosAtras !== null && minutosAtras >= DESATUALIZADA_APOS_MIN;
  return {
    ...cota,
    minutos_atras: minutosAtras,
    estacao_offline: estacaoOffline,
    leitura_desatualizada: leituraDesatualizada,
    // Sem tendência inventada: null + "Sem leitura recente", nunca
    // "Estável"/0 para leitura que não é de agora.
    ...(leituraDesatualizada
      ? { tendencia: null, velocidade_cm_h: null, velocidade_formatada: 'Sem leitura recente' }
      : {}),
    cache: {
      origem: origemCache,
      idade_segundos: cacheCota ? Math.max(0, Math.round((Date.now() - cacheCota.buscadoEm) / 1000)) : 0
    }
  };
}

function revalidarCache(buscarFonte = buscarCotaOficial) {
  if (!revalidacaoEmAndamento) {
    revalidacaoEmAndamento = buscarFonte()
      .then(async (cota) => {
        cacheCota = { cota, buscadoEm: Date.now() };
        await salvarUltimaLeituraPersistente(cota);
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

function leituraOffline(cota) {
  const epoch = parseDataHoraAna(cota?.data_leitura);
  return epoch !== null && Date.now() - epoch > OFFLINE_APOS_MIN * 60 * 1000;
}

/** Leitura guardada velha demais para servir como atual sem aguardar a fonte. */
function leituraPrecisaRevalidacaoAguardada(cota) {
  const epoch = parseDataHoraAna(cota?.data_leitura);
  return epoch !== null && Date.now() - epoch >= DESATUALIZADA_APOS_MIN * 60 * 1000;
}

/**
 * Aguarda a revalidação e, se a fonte falhar, serve a leitura guardada
 * (com horário/idade originais). Usado quando a leitura guardada tem >= 30 min:
 * revalidar "em segundo plano" após responder não funciona em serverless
 * — a instância congela ao fim da requisição e a promessa só anda quando
 * outra requisição a descongela, então o cache nunca atualizava mesmo
 * com a estação transmitindo e o fallback legado respondendo (visto em
 * 2026-12-12: leitura travada por ~22h). Aguardar cabe no maxDuration
 * de 30s de /api/cota (orçamento das tentativas ~22s no pior caso).
 */
async function aguardarRevalidacaoOuGuardada(origemGuardada, { buscarFonte, timeoutMs = REVALIDACAO_AGUARDADA_TIMEOUT_MS } = {}) {
  try {
    const cota = await Promise.race([
      revalidarCache(buscarFonte),
      new Promise((_, reject) => {
        const id = setTimeout(
          () => reject(new Error(`fonte não respondeu em ${Math.round(timeoutMs / 1000)}s aguardando revalidação`)),
          timeoutMs
        );
        id.unref?.(); // não segura o processo se a fonte responder antes
      })
    ]);
    return comIdadeRecalculada(cota, 'fonte');
  } catch (err) {
    const epochGuardada = cacheCota ? parseDataHoraAna(cacheCota.cota.data_leitura) : null;
    if (cacheCota && epochGuardada !== null && Date.now() - epochGuardada < CACHE_COTA_MAX_IDADE_MS) {
      console.warn(`[cota] revalidação aguardada falhou, servindo guardada: ${err.message}`);
      return comIdadeRecalculada(cacheCota.cota, origemGuardada);
    }
    throw err;
  }
}

/**
 * Leitura oficial com cache stale-while-revalidate para /api/cota.
 * - Cache fresco (< TTL): serve na hora, sem tocar a ANA.
 * - Cache vencido mas leitura recente (< 30 min): serve na hora e
 *   revalida em segundo plano.
 * - Leitura guardada com >= 30 min: AGUARDA a revalidação (ver
 *   aguardarRevalidacaoOuGuardada); se a fonte falhar/estourar o
 *   timeout, serve a guardada marcada desatualizada e sem tendência.
 * - Sem cache utilizável: aguarda a fonte (requisições simultâneas
 *   compartilham a mesma busca); se ela falhar, lança o erro para o
 *   chamador responder a indisponibilidade explicitamente.
 */
export async function buscarCotaOficialComCache(opcoes = {}) {
  const { buscarFonte } = opcoes;
  if (cacheCota) {
    const idade = Date.now() - cacheCota.buscadoEm;
    if (idade < CACHE_COTA_TTL_MS) {
      return comIdadeRecalculada(cacheCota.cota, 'memoria');
    }
    if (idade < CACHE_COTA_MAX_IDADE_MS) {
      if (leituraPrecisaRevalidacaoAguardada(cacheCota.cota)) {
        return aguardarRevalidacaoOuGuardada('memoria_fonte_indisponivel', opcoes);
      }
      revalidarCache(buscarFonte);
      return comIdadeRecalculada(cacheCota.cota, 'memoria_revalidando');
    }
  }
  // Instância fria: última leitura persistida (KV) recente é servida na
  // hora com revalidação em segundo plano; se já estiver offline, a
  // revalidação é aguardada pelo mesmo motivo acima.
  const persistida = await lerUltimaLeituraPersistente();
  if (persistida) {
    const epoch = parseDataHoraAna(persistida.data_leitura);
    if (epoch !== null && Date.now() - epoch < CACHE_COTA_MAX_IDADE_MS) {
      cacheCota = { cota: persistida, buscadoEm: epoch };
      if (leituraPrecisaRevalidacaoAguardada(persistida)) {
        return aguardarRevalidacaoOuGuardada('persistente_fonte_indisponivel', opcoes);
      }
      revalidarCache(buscarFonte);
      return comIdadeRecalculada(persistida, 'persistente_revalidando');
    }
  }
  return aguardarRevalidacaoOuGuardada('memoria_fonte_indisponivel', opcoes);
}

// Ganchos só para os testes automatizados (tests/frescura-cota.test.mjs):
// semear/limpar o cache em memória e inspecionar as regras puras.
export const __internosParaTeste = {
  definirCache(cota, buscadoEm) { cacheCota = cota ? { cota, buscadoEm } : null; },
  limpar() { cacheCota = null; revalidacaoEmAndamento = null; },
  comIdadeRecalculada,
  leituraPrecisaRevalidacaoAguardada,
  leituraOffline
};
