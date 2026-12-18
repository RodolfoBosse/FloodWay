/**
 * Fonte oficial única da leitura do nível do Rio Taquari.
 *
 * Estação fluviométrica Porto de Estrela (código ANA 86879300), telemetria
 * ANA/SGB (CPRM). Vias oficiais da própria ANA, nesta ordem:
 *   1. HidroWebService (autenticado, via _ana-hidro.js) — primária quando
 *      ANA_HIDRO_IDENTIFICADOR/ANA_HIDRO_SENHA estão configuradas: série
 *      DETALHADA v2 multi-estação (8 estações numa chamada) em intervalo
 *      curto HORA_3 para frescura; DIAS_2 só para chuva 24/48h, com cache
 *      próprio de 30 min; se a detalhada falhar, a ADOTADA v2.
 *   2. ServiceANA legado (público, sem credencial) — conferência e
 *      fallback por ERRO e por VELHICE: se a nova responder um ciclo
 *      atrás da legada, serve a leitura mais fresca e declara a origem
 *      (caso real 2026-12-14: nova 09:45, legada 10:00). Prorrogado até
 *      30/06/2026 segundo aviso oficial:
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
  buscarSeriesMultiEstacao,
  campoAna,
  dataISOAna,
  deltaChuvaAcumulada,
  ESTACOES_ANA,
  fetchComTimeout,
  hidroConfigurado,
  numeroAna,
  parseDataHoraAna,
  parseLeiturasTelemetria,
  qualidadeOk,
  registrarMetricaAna,
  tendenciaCmH
} from './_ana-hidro.js';

export const CODIGO_ESTACAO = '86879300';
export const FONTE_OFICIAL_LABEL = 'ANA/SGB — estação Porto de Estrela (86879300)';

/**
 * Motor de leitura no servidor + display instantâneo (arquitetura
 * definida por Rodolfo em 2026-12-15: "app é só display do backend,
 * backend com motor de leitura sempre rodando e atualizado, ao
 * entrar vê instantaneamente o que está lá").
 *
 * Quem mantém a leitura quente é o motor: aquecedor programado a
 * cada 15 min (api/cron/aquecer-cota) + verificador de alertas a
 * cada 30 min, persistindo a última leitura oficial no KV.
 * /api/cota NUNCA espera a ANA quando o servidor já tem uma leitura:
 * responde na hora com ela, horário e idade declarados, e dispara
 * revalidação em segundo plano se a última busca passou do TTL.
 * Só espera a fonte quando o servidor não tem leitura nenhuma
 * (primeira vez / além de 7 dias) — aí o erro é explícito, sem
 * número inventado.
 *
 * Trade-off assumido: a leitura exibida pode estar um ciclo da ANA
 * atrás (estação transmite a cada 15 min, publicação atrasa ~11 min)
 * em troca de abertura instantânea em qualquer aparelho/conta. A
 * idade vai sempre declarada; antiga (>= 45 min) sai marcada
 * desatualizada, tendência rotulada até 120 min e suspensa depois.
 * O frontend confere de novo em 60 s quando a idade é >= 30 min.
 */
export const CACHE_COTA_TTL_MS = 3 * 60 * 1000;
// Última leitura adquirida continua exibível por até 7 dias (marcada
// desatualizada/offline e sem tendência quando velha): mostrar o último
// dado oficial conhecido, com horário e idade, é melhor que "— m".
export const CACHE_COTA_MAX_IDADE_MS = 7 * 24 * 60 * 60 * 1000;
const OFFLINE_APOS_MIN = 120;
// A partir daqui a leitura não é mais "atual": sai marcada
// desatualizada. OFFLINE_APOS_MIN continua sendo a semântica de
// estação offline (> 2h sem transmitir).
export const DESATUALIZADA_APOS_MIN = 45;
// Limiares separados (decisão de Rodolfo, 2026-12-14, todas Opção A):
// fallback por velhice a partir de 30 min na busca da fonte;
// exibição "antiga" graduada 45 min (antiga) / 120 min (offline);
// tendência rotulada até 120 min; aviso de incerteza quando o erro
// esperado (velocidade x idade) passa de ~15 cm subindo.
export const REVALIDACAO_AGUARDADA_APOS_MIN = 30;
export const TENDENCIA_ATE_MIN = 120;
export const INCERTEZA_AVISO_CM = 15;

/** Erro esperado da leitura velha, em cm: velocidade x idade. */
export function erroEsperadoCm(velocidadeCmH, minutosAtras) {
  const vel = Number(velocidadeCmH);
  const min = Number(minutosAtras);
  if (!Number.isFinite(vel) || !Number.isFinite(min) || min < 0) return null;
  return Math.round(Math.abs(vel) * (min / 60) * 10) / 10;
}

/** Aviso de incerteza: subindo rápido e leitura velha o bastante. */
export function avisoIncerteza(velocidadeCmH, minutosAtras) {
  const vel = Number(velocidadeCmH);
  const erro = erroEsperadoCm(velocidadeCmH, minutosAtras);
  if (erro === null || !(vel > 0) || erro <= INCERTEZA_AVISO_CM) return null;
  return 'pode já estar mais alto';
}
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
      if (leituras.length > 0) {
        registrarMetricaAna({ fonte: 'serviceana_legado', etapa: 'serie', sucesso: true, idade_leitura_min: Math.max(0, Math.round((Date.now() - leituras[0].epoch) / 60000)) });
        return leituras;
      }
      ultimoErro = new Error('ANA (legado) não retornou leituras para a estação 86879300');
    } catch (err) {
      ultimoErro = err;
    }
  }
  throw ultimoErro || new Error('ANA (legado) não retornou leituras para a estação 86879300');
}

/**
 * Via HidroWebService: detalhada v2 multi-estação em HORA_3 (frescura +
 * tendência) e DIAS_2 com cache de 30 min só para chuva 24/48h. Se a
 * detalhada falhar, adotada v2 HORA_3. Vazio no curto (estação dias sem
 * transmitir) usa o DIAS_2/DIAS_7 para garantir a última leitura.
 * Retorna null sem credenciais (legado continua sendo a via).
 */
async function buscarLeiturasHidroWebService({ timeoutCurtaMs = 6000, timeoutLongaMs = 6000 } = {}) {
  if (!hidroConfigurado()) return null;
  const codigos = ESTACOES_ANA.map((e) => e.codigo);
  let erroDetalhada = null;
  try {
    const mapaCurto = await buscarSeriesMultiEstacao(codigos, {
      detalhada: true, intervalo: 'HORA_3', timeoutMs: timeoutCurtaMs, cacheTtlMs: 3 * 60 * 1000
    });
    const curtas = mapaCurto.get(CODIGO_ESTACAO) || [];
    // Chuva 24/48h: janela longa com cache próprio; falha aqui não
    // derruba a frescura — chuva vira null, nível segue.
    let longas = [];
    try {
      const mapaLongo = await buscarSeriesMultiEstacao(codigos, {
        detalhada: true, intervalo: 'DIAS_2', timeoutMs: timeoutLongaMs, cacheTtlMs: 30 * 60 * 1000
      });
      longas = mapaLongo.get(CODIGO_ESTACAO) || [];
    } catch (errLonga) {
      console.warn(`[cota] DIAS_2 (chuva) indisponível, seguindo com HORA_3: ${errLonga.message}`);
    }
    if (curtas.length > 0) return { leituras: curtas, leiturasChuva: longas, serie: 'detalhada_v2' };
    if (longas.length > 0) return { leituras: longas, leiturasChuva: longas, serie: 'detalhada_v2_dias2' };
    const mapa7 = await buscarSeriesMultiEstacao([CODIGO_ESTACAO], {
      detalhada: true, intervalo: 'DIAS_7', timeoutMs: timeoutLongaMs, cacheTtlMs: 30 * 60 * 1000
    });
    const semana = mapa7.get(CODIGO_ESTACAO) || [];
    if (semana.length > 0) return { leituras: semana, leiturasChuva: semana, serie: 'detalhada_v2_dias7' };
    throw new Error('HidroWebService (detalhada v2) não retornou leituras para a estação 86879300');
  } catch (err) {
    erroDetalhada = err;
    console.warn(`[cota] série detalhada v2 falhou, tentando adotada v2: ${err.message}`);
  }
  try {
    const mapa = await buscarSeriesMultiEstacao(codigos, {
      detalhada: false, intervalo: 'HORA_3', timeoutMs: Math.min(timeoutCurtaMs, 4000), cacheTtlMs: 3 * 60 * 1000
    });
    const leituras = mapa.get(CODIGO_ESTACAO) || [];
    if (leituras.length > 0) return { leituras, leiturasChuva: [], serie: 'adotada_v2' };
    throw new Error('HidroWebService (adotada v2) não retornou leituras para a estação 86879300');
  } catch (errAdotada) {
    throw new Error(`detalhada: ${erroDetalhada.message}; adotada: ${errAdotada.message}`);
  }
}

/**
 * Escolha entre fontes por frescura: vence a leitura de epoch maior;
 * empate (mesmo ciclo) prefere o HidroWebService, que traz chuva/QC/
 * saúde. Divergência fica registrada, nunca escondida.
 */
export function escolherFonteMaisFresca(hidro, legado) {
  const epochHidro = hidro?.leituras?.[0]?.epoch ?? null;
  const epochLegado = legado?.[0]?.epoch ?? null;
  if (epochHidro === null && epochLegado === null) return null;
  if (epochLegado !== null && (epochHidro === null || epochLegado > epochHidro)) {
    return { origem: 'serviceana_legado', divergencia_min: epochHidro === null ? null : Math.round((epochLegado - epochHidro) / 60000) };
  }
  return { origem: 'hidrowebservice', divergencia_min: epochLegado === null ? null : Math.round((epochHidro - epochLegado) / 60000) };
}

/** Orçamento de tempo: cada etapa recebe o menor entre seu teto e o resto do prazo menos a reserva do fallback. */
export function timeoutEtapaMs({ prazoRestanteMs, tetoMs, reservaMs = 0 }) {
  return Math.max(500, Math.min(tetoMs, prazoRestanteMs - reservaMs));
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

/**
 * Curvas oficiais vigentes da estação 86879300, conferidas na própria
 * HidroSerieCurvaDescarga/v1 em 2026-12-09 (dump ANA): dois segmentos
 * contínuos em 19 m, validade 2024-01-01 a 2026-12-31. Reserva para
 * quando a consulta da curva falha/demora (o endpoint levou ~7,9 s no
 * dump e o timeout antigo de 4 s fazia a vazão sumir sempre, visto em
 * 2026-12-15 a 15,01 m). A consulta à ANA continua sendo tentada e,
 * quando responde, substitui esta reserva; fora da validade/faixa,
 * estimarVazaoComCurvas devolve null — nada extrapolado.
 */
export const CURVAS_OFICIAIS_RESERVA = [
  { a: 149.465, h0: 8.29, n: 1.54, faixa_m: [14, 19], validade_inicio: parseDataHoraAna('2024-01-01 00:00:00'), validade_fim: parseDataHoraAna('2026-12-31 00:00:00') + 24 * 60 * 60 * 1000 - 1 },
  { a: 6.339, h0: 1.0, n: 2.357, faixa_m: [19, 34], validade_inicio: parseDataHoraAna('2024-01-01 00:00:00'), validade_fim: parseDataHoraAna('2026-12-31 00:00:00') + 24 * 60 * 60 * 1000 - 1 }
];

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
    return cacheCurvas?.curvas ?? CURVAS_OFICIAIS_RESERVA;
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
      // Endpoint lento (~7,9 s medidos no dump de 2026-12-09): teto
      // generoso, e a busca roda em paralelo à leitura do nível.
      12000
    )
      .then((payload) => {
        const curvas = parseCurvasDescarga(payload);
        if (curvas.length === 0) return cacheCurvas?.curvas ?? CURVAS_OFICIAIS_RESERVA;
        cacheCurvas = { curvas, buscadoEm: Date.now() };
        return curvas;
      })
      .catch((err) => {
        ultimaFalhaCurvaEm = Date.now();
        console.warn(`[cota] curva de descarga indisponível, usando reserva oficial: ${err.message}`);
        return cacheCurvas?.curvas ?? CURVAS_OFICIAIS_RESERVA;
      })
      .finally(() => { curvasEmAndamento = null; });
  }
  return curvasEmAndamento;
}

/** Monta a cota (nível, tendência, idade) a partir das leituras oficiais. */
function montarCota(leituras, origemLeitura, leiturasChuva = leituras) {
  const atual = leituras[0];
  const nivel = Math.round((atual.nivelCm / 100) * 100) / 100;
  const minutosAtras = Math.max(0, Math.round((Date.now() - atual.epoch) / 60000));
  const estacaoOffline = minutosAtras > OFFLINE_APOS_MIN;
  const leituraDesatualizada = minutosAtras >= DESATUALIZADA_APOS_MIN;

  // Sem leituras suficientes para calcular a tendência, ela fica
  // aguardando (null) — nunca "Estável" com 0 inventado.
  let velocidadeCmH = null;
  let tendencia = null;
  let velocidadeFormatada = minutosAtras > TENDENCIA_ATE_MIN
    ? 'Sem leitura recente'
    : 'Tendência aguardando próxima leitura';
  // Tendência rotulada até 120 min (decisão 1A): entre 45 e 120 ela é
  // exibida como movimento da última leitura, nunca extrapolada como
  // nível de agora. Acima de 120 (offline), suspensa.
  const velocidade = minutosAtras > TENDENCIA_ATE_MIN ? null : tendenciaCmH(leituras);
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
    erro_esperado_cm: erroEsperadoCm(velocidadeCmH, minutosAtras),
    aviso_incerteza: avisoIncerteza(velocidadeCmH, minutosAtras),
    fonte: FONTE_OFICIAL_LABEL,
    origem_leitura: origemLeitura,
    chuva_intervalo_mm: atual.chuva_intervalo_mm ?? null,
    chuva_24h_mm: deltaChuvaAcumulada(leiturasChuva, 24),
    chuva_48h_mm: deltaChuvaAcumulada(leiturasChuva, 48),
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
 * Busca a leitura oficial mais recente dentro de um orçamento total
 * (padrão 17s, cabendo no maxDuration de 30s e na espera de 20s da
 * revalidação, com o fallback legado RESERVADO no orçamento — antes a
 * soma das etapas podia passar do teto e a corrida abandonava antes de
 * a legada responder). Hidro primeiro; legada entra em erro OU velhice
 * (>= 30 min) e vence se estiver um ciclo à frente, com origem
 * declarada e métrica registrada. Chuva/QC da nova acompanham mesmo
 * quando o nível servido é o da legada mais fresca (chuva é janela de
 * 24/48h, não o ciclo atual); qualidade do ciclo servido só é afirmada
 * quando a leitura é da própria nova.
 */
export const ORCAMENTO_BUSCA_MS = 17 * 1000;
const RESERVA_LEGADO_MS = 5500;

export async function buscarCotaOficial({ orcamentoMs = ORCAMENTO_BUSCA_MS } = {}) {
  const inicio = Date.now();
  const restante = () => orcamentoMs - (Date.now() - inicio);
  // Curva de descarga em paralelo desde o início: ela é lenta e, buscada
  // só no fim com o resto do orçamento, nunca chegava (vazão null).
  const curvasPromise = buscarCurvasDescarga().catch(() => CURVAS_OFICIAIS_RESERVA);
  let hidro = null;
  let erroHidro = null;
  try {
    hidro = await buscarLeiturasHidroWebService({
      timeoutCurtaMs: timeoutEtapaMs({ prazoRestanteMs: restante(), tetoMs: 6000, reservaMs: RESERVA_LEGADO_MS }),
      timeoutLongaMs: timeoutEtapaMs({ prazoRestanteMs: restante(), tetoMs: 6000, reservaMs: RESERVA_LEGADO_MS })
    });
  } catch (err) {
    erroHidro = err;
    console.warn(`[cota] hidrowebservice falhou, tentando legado: ${err.message}`);
  }

  const idadeHidroMin = hidro?.leituras?.[0]
    ? Math.max(0, Math.round((Date.now() - hidro.leituras[0].epoch) / 60000))
    : null;
  const precisaLegado = !hidro || idadeHidroMin >= REVALIDACAO_AGUARDADA_APOS_MIN;

  let leiturasLegado = null;
  let erroLegado = null;
  if (precisaLegado && restante() > 1000) {
    const tentativas = [
      { janelaDias: 2, timeoutMs: timeoutEtapaMs({ prazoRestanteMs: restante(), tetoMs: 5000 }), esperaAntesMs: 0 }
    ];
    if (restante() > 9000) {
      tentativas.push({ janelaDias: 7, timeoutMs: timeoutEtapaMs({ prazoRestanteMs: restante(), tetoMs: 7000 }), esperaAntesMs: 600 });
    }
    try {
      leiturasLegado = await buscarLeiturasLegado(tentativas);
    } catch (err) {
      erroLegado = err;
    }
  }

  const escolha = escolherFonteMaisFresca(hidro, leiturasLegado);
  if (!escolha) {
    if (erroHidro && erroLegado) {
      throw new Error(`Fontes oficiais indisponíveis (HidroWebService: ${erroHidro.message}; legado: ${erroLegado.message})`);
    }
    throw erroLegado || erroHidro || new Error('Fontes oficiais indisponíveis');
  }

  let cota;
  if (escolha.origem === 'hidrowebservice') {
    cota = montarCota(hidro.leituras, 'hidrowebservice', hidro.leiturasChuva?.length ? hidro.leiturasChuva : hidro.leituras);
    console.info(`[cota] serie=${hidro.serie}`);
  } else {
    cota = montarCota(leiturasLegado, 'serviceana_legado', hidro?.leiturasChuva?.length ? hidro.leiturasChuva : []);
    if (hidro?.leituras?.[0]) {
      // Nível da legada (mais fresca); chuva da janela longa da nova.
      cota.chuva_intervalo_mm = hidro.leituras[0].chuva_intervalo_mm ?? null;
      cota.data_atualizacao = hidro.leituras[0].data_atualizacao ?? null;
      cota.atraso_telemetria_min = null; // atraso é da leitura da nova, não da servida
      cota.qualidade_ok = null;
      cota.cota_status = null;
    }
  }
  cota.consulta = {
    origem_servida: escolha.origem,
    divergencia_fontes_min: escolha.divergencia_min,
    idade_hidro_min: idadeHidroMin,
    idade_legado_min: leiturasLegado?.[0] ? Math.max(0, Math.round((Date.now() - leiturasLegado[0].epoch) / 60000)) : null,
    legado_consultado: precisaLegado,
    latencia_total_ms: Date.now() - inicio
  };
  registrarMetricaAna({ fonte: 'cota', etapa: 'escolha_fonte', sucesso: true, ...cota.consulta });

  // Vazão estimada nunca atrasa o nível: espera a curva só até o fim do
  // orçamento; se ela não chegou, estima com a reserva oficial vigente.
  const curvas = await Promise.race([
    curvasPromise,
    new Promise((resolve) => { const id = setTimeout(() => resolve(null), Math.max(0, restante())); id.unref?.(); })
  ]);
  Object.assign(cota, estimarVazaoComCurvas(curvas ?? CURVAS_OFICIAIS_RESERVA, cota.nivel, parseDataHoraAna(cota.data_leitura)));
  return cota;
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
export function ambienteCota(env = process.env) {
  return env.NACOTA_AMBIENTE || (env.VERCEL_ENV === 'production' ? 'prod' : env.VERCEL_ENV === 'preview' ? 'preview' : 'dev');
}
const chavePersistente = () => `nacota:${ambienteCota()}:ultima-leitura:${CODIGO_ESTACAO}`;

function configPersistencia() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

async function lerUltimaLeituraPersistente() {
  const cfg = configPersistencia();
  if (!cfg) return null;
  try {
    let resposta = await fetch(`${cfg.url}/get/${encodeURIComponent(chavePersistente())}`, {
      headers: { Authorization: `Bearer ${cfg.token}` },
      signal: AbortSignal.timeout(2000)
    });
    if (!resposta.ok) return null;
    let { result } = await resposta.json();
    if (!result && chavePersistente().includes(':prod:')) {
      // Migração: leitura persistida legada (sem ambiente), só produção.
      resposta = await fetch(`${cfg.url}/get/${encodeURIComponent(`floodway:ultima-leitura:${CODIGO_ESTACAO}`)}`, {
        headers: { Authorization: `Bearer ${cfg.token}` },
        signal: AbortSignal.timeout(2000)
      });
      if (resposta.ok) ({ result } = await resposta.json());
    }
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
  return fetch(`${cfg.url}/set/${encodeURIComponent(chavePersistente())}?EX=${30 * 24 * 60 * 60}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...cota, _buscado_em: Date.now() }),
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
  const semTendencia = minutosAtras !== null && minutosAtras > TENDENCIA_ATE_MIN;
  const { _buscado_em: buscadoEmInterno, ...cotaLimpa } = cota;
  // Leitura guardada sem vazão (gravada antes da correção ou com a curva
  // indisponível): o servidor completa na hora de servir, a partir do
  // nível guardado e da curva oficial — display instantâneo completo.
  const vazaoServida = Number.isFinite(cotaLimpa.vazao_estimada_m3s)
    ? { vazao_estimada_m3s: cotaLimpa.vazao_estimada_m3s, vazao_estimada_faixa_m: cotaLimpa.vazao_estimada_faixa_m ?? null }
    : estimarVazaoComCurvas(cacheCurvas?.curvas ?? CURVAS_OFICIAIS_RESERVA, cotaLimpa.nivel, epoch);
  return {
    ...cotaLimpa,
    ...vazaoServida,
    servidor_atualizado_em: buscadoEmInterno ? new Date(buscadoEmInterno).toISOString() : null,
    minutos_atras: minutosAtras,
    estacao_offline: estacaoOffline,
    leitura_desatualizada: leituraDesatualizada,
    erro_esperado_cm: semTendencia ? null : erroEsperadoCm(cota.velocidade_cm_h, minutosAtras),
    aviso_incerteza: semTendencia ? null : avisoIncerteza(cota.velocidade_cm_h, minutosAtras),
    // Tendência rotulada até 120 min; acima disso, sem tendência
    // inventada: null + "Sem leitura recente", nunca "Estável"/0.
    ...(semTendencia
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
  return epoch !== null && Date.now() - epoch >= REVALIDACAO_AGUARDADA_APOS_MIN * 60 * 1000;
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
 * Leitura do servidor para /api/cota — display instantâneo.
 * - Memória ou KV com leitura de até 7 dias: serve NA HORA, idade
 *   declarada, sem esperar a ANA; se a última busca passou do TTL,
 *   dispara revalidação em segundo plano para a próxima abertura
 *   (o motor programado é quem garante a atualização contínua).
 * - Sem leitura nenhuma no servidor: aí sim aguarda a fonte; se ela
 *   falhar, lança o erro para o chamador responder explicitamente.
 */
export async function buscarCotaOficialComCache(opcoes = {}) {
  const { buscarFonte } = opcoes;
  // Preview não tem motor programado: os schedules da Vercel
  // (aquecedor/verificador) só rodam em produção, e a leitura do
  // preview vive no prefixo nacota:preview: do KV. Servir a guardada
  // na hora e revalidar em segundo plano congela em serverless —
  // com visitas espaçadas, o preview mostrou leitura de 2 dias
  // (2026-12-18) enquanto produção estava fresca. No preview, leitura
  // velha (>= 30 min) aguarda a fonte antes de servir; produção segue
  // display instantâneo do motor. Fonte fora/lenta: guardada marcada.
  const previewSemMotor = (opcoes.ambiente || ambienteCota()) === 'preview';
  if (cacheCota) {
    const epoch = parseDataHoraAna(cacheCota.cota.data_leitura);
    if (epoch !== null && Date.now() - epoch < CACHE_COTA_MAX_IDADE_MS) {
      const idadeBusca = Date.now() - cacheCota.buscadoEm;
      if (idadeBusca >= CACHE_COTA_TTL_MS) {
        // TTL de memória vencido: relê o KV ANTES de servir. O motor
        // (aquecedor/verificador, outra instância) persiste a leitura
        // nova no KV; sem reler, a instância quente servia a memória
        // velha por quase uma hora e a revalidação solta congelava em
        // serverless (visto em 2026-12-15, recorrente desde 12/12).
        const persistida = await lerUltimaLeituraPersistente();
        const epochPersistida = persistida ? parseDataHoraAna(persistida.data_leitura) : null;
        if (persistida && epochPersistida !== null && epochPersistida > epoch
            && Date.now() - epochPersistida < CACHE_COTA_MAX_IDADE_MS) {
          const buscadoEm = Number(persistida._buscado_em) || epochPersistida;
          cacheCota = { cota: persistida, buscadoEm };
          if (Date.now() - buscadoEm >= CACHE_COTA_TTL_MS) {
            revalidarCache(buscarFonte);
            return comIdadeRecalculada(persistida, 'persistente_revalidando');
          }
          return comIdadeRecalculada(persistida, 'persistente');
        }
        if (previewSemMotor && leituraPrecisaRevalidacaoAguardada(cacheCota.cota)) {
          return aguardarRevalidacaoOuGuardada('memoria_revalidando', opcoes);
        }
        revalidarCache(buscarFonte);
        return comIdadeRecalculada(cacheCota.cota, 'memoria_revalidando');
      }
      return comIdadeRecalculada(cacheCota.cota, 'memoria');
    }
  }
  // Instância fria: última leitura do motor persistida no KV.
  const persistida = await lerUltimaLeituraPersistente();
  if (persistida) {
    const epoch = parseDataHoraAna(persistida.data_leitura);
    if (epoch !== null && Date.now() - epoch < CACHE_COTA_MAX_IDADE_MS) {
      const buscadoEm = Number(persistida._buscado_em) || epoch;
      cacheCota = { cota: persistida, buscadoEm };
      if (previewSemMotor && leituraPrecisaRevalidacaoAguardada(persistida)
          && Date.now() - buscadoEm >= CACHE_COTA_TTL_MS) {
        return aguardarRevalidacaoOuGuardada('persistente_revalidando', opcoes);
      }
      if (Date.now() - buscadoEm >= CACHE_COTA_TTL_MS) {
        revalidarCache(buscarFonte);
        return comIdadeRecalculada(persistida, 'persistente_revalidando');
      }
      return comIdadeRecalculada(persistida, 'persistente');
    }
  }
  return aguardarRevalidacaoOuGuardada('memoria_fonte_indisponivel', opcoes);
}

/** Aquecedor programado (decisão 4A): força revalidação e persiste. */
/**
 * Registra no motor uma leitura já buscada por outro caminho do
 * servidor (verificador de alertas): memória + KV, para o display
 * instantâneo servir a mais recente que o servidor conhece.
 */
export async function registrarLeituraMotor(cota) {
  if (!cota || !Number.isFinite(cota.nivel)) return;
  cacheCota = { cota, buscadoEm: Date.now() };
  await salvarUltimaLeituraPersistente(cota);
}

export async function aquecerCacheCota(opcoes = {}) {
  const cota = await revalidarCache(opcoes.buscarFonte);
  return comIdadeRecalculada(cota, 'aquecedor');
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
