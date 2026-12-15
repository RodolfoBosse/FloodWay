/**
 * Cliente reutilizável do HidroWebService da ANA (autenticado).
 *
 * Credenciais somente das variáveis de ambiente ANA_HIDRO_IDENTIFICADOR /
 * ANA_HIDRO_SENHA — nunca no código, nunca em log. O manual oficial
 * (20/02/2026) diz que o token vale 60 min e que autenticação em alta
 * frequência pode bloquear o IP: por isso o token é COMPARTILHADO entre
 * instâncias via KV (quando KV_REST_API_URL/TOKEN ou UPSTASH_* existem),
 * com validade lida da resposta e margem de renovação de 10 min, além do
 * cache em memória e de autenticação única simultânea (single-flight).
 * Sem KV, resta o cache em memória da instância. 401 limpa os dois caches
 * e renova uma única vez.
 *
 * Também concentra os parsers puros da telemetria (série detalhada/adotada),
 * para _cota-oficial.js, montante.js e historico.js compartilharem a mesma
 * leitura dos campos da ANA (valores vêm como string; status 0 = ok).
 */

const URL_HIDRO_BASE = 'https://www.ana.gov.br/hidrowebservice/EstacoesTelemetricas';
const TOKEN_TTL_MS = 50 * 60 * 1000; // validade manual 60 min, margem 10
const TOKEN_MARGEM_RENOVACAO_MS = 10 * 60 * 1000;
const chaveTokenKv = () => `nacota:${process.env.NACOTA_AMBIENTE || (process.env.VERCEL_ENV === 'production' ? 'prod' : process.env.VERCEL_ENV === 'preview' ? 'preview' : 'dev')}:ana-hidro-token`;

/** As 8 estações do app: Porto de Estrela + 7 a montante (v2 aceita até 10). */
export const ESTACOES_ANA = [
  { codigo: '86879300', nome: 'Porto de Estrela', rio: 'Taquari' },
  { codigo: '86720000', nome: 'Encantado', rio: 'Taquari' },
  { codigo: '86510000', nome: 'Muçum', rio: 'Taquari' },
  { codigo: '86472600', nome: 'Santa Tereza', rio: 'Taquari' },
  { codigo: '86472000', nome: 'Linha José Júlio', rio: 'Antas' },
  { codigo: '86560000', nome: 'Linha Colombo', rio: 'Guaporé' },
  { codigo: '86780000', nome: 'Barra do Fão', rio: 'Forqueta' },
  { codigo: '86500000', nome: 'Passo Carreiro', rio: 'Carreiro' }
];

/**
 * Instrumentação do consumo ANA (origem/latência/atraso/sucesso por fonte):
 * uma linha JSON por consulta no log do servidor, pesquisável na Vercel
 * por "[ana-metrica]". Nunca inclui credencial nem token. É a base para
 * medir 2 semanas antes de cravar limiar de frescura.
 */
export function registrarMetricaAna(evento) {
  try {
    console.info(`[ana-metrica] ${JSON.stringify({ em: new Date().toISOString(), ...evento })}`);
  } catch { /* métrica nunca derruba a leitura */ }
}

function configKv() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

/**
 * Validade do token a partir do campo `validade` da resposta de auth:
 * número pequeno = minutos; data/hora = instante de expiração. Sem campo
 * utilizável, usa o TTL conservador. Teto de 55 min (manual: 60).
 */
export function interpretarValidadeTokenMs(validade, agora = Date.now()) {
  const teto = 55 * 60 * 1000;
  const n = typeof validade === 'number' ? validade : parseFloat(String(validade ?? '').replace(',', '.'));
  if (Number.isFinite(n) && n > 0 && n <= 180) return Math.min(n * 60 * 1000, teto);
  const texto = String(validade ?? '');
  const epoch = /T|Z|[+-]\d{2}:?\d{2}$/.test(texto) && Number.isFinite(Date.parse(texto)) ? Date.parse(texto) : parseDataHoraAna(texto);
  if (epoch !== null && epoch > agora) return Math.min(epoch - agora, teto);
  return TOKEN_TTL_MS;
}

let tokenCache = null; // { token, expiraEm }
let autenticacaoEmAndamento = null;

export function hidroConfigurado() {
  return Boolean(process.env.ANA_HIDRO_IDENTIFICADOR && process.env.ANA_HIDRO_SENHA);
}

export async function fetchComTimeout(url, timeoutMs = 6000, opcoes = {}) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...opcoes,
      headers: {
        'User-Agent': 'FloodWay/1.0 (+https://flood-way.vercel.app)',
        Accept: 'application/json',
        ...(opcoes.headers || {})
      },
      signal: controller.signal
    });
  } finally {
    clearTimeout(id);
  }
}

async function lerTokenKv() {
  const cfg = configKv();
  if (!cfg) return null;
  try {
    const resp = await fetch(`${cfg.url}/get/${encodeURIComponent(chaveTokenKv())}`, {
      headers: { Authorization: `Bearer ${cfg.token}` },
      signal: AbortSignal.timeout(1500)
    });
    if (!resp.ok) return null;
    const { result } = await resp.json();
    const dados = typeof result === 'string' ? JSON.parse(result) : result;
    if (dados?.token && Number.isFinite(dados.expiraEm) && dados.expiraEm - Date.now() > TOKEN_MARGEM_RENOVACAO_MS) {
      return dados;
    }
  } catch { /* KV fora: autentica direto, sem tempestade */ }
  return null;
}

function salvarTokenKv(dados) {
  const cfg = configKv();
  if (!cfg) return Promise.resolve();
  const exSeg = Math.max(60, Math.floor((dados.expiraEm - Date.now()) / 1000));
  return fetch(`${cfg.url}/set/${encodeURIComponent(chaveTokenKv())}?EX=${exSeg}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(dados),
    signal: AbortSignal.timeout(1500)
  }).catch(() => {});
}

async function autenticar() {
  const identificador = process.env.ANA_HIDRO_IDENTIFICADOR;
  const senha = process.env.ANA_HIDRO_SENHA;
  const inicio = Date.now();
  try {
    const resp = await fetchComTimeout(`${URL_HIDRO_BASE}/OAUth/v1`, 4000, {
      headers: { Identificador: identificador, Senha: senha }
    });
    if (!resp.ok) throw new Error(`HidroWebService autenticação HTTP ${resp.status}`);
    const payload = await resp.json().catch(() => null);
    const itens = payload?.items;
    const item = Array.isArray(itens) ? itens[0] : itens;
    const token = item?.tokenautenticacao;
    if (!token) throw new Error('HidroWebService autenticação sem token na resposta');
    const validadeMs = interpretarValidadeTokenMs(item?.validade);
    tokenCache = { token, expiraEm: Date.now() + validadeMs };
    await salvarTokenKv(tokenCache);
    registrarMetricaAna({ fonte: 'hidrowebservice', etapa: 'autenticacao', sucesso: true, latencia_ms: Date.now() - inicio, validade_token_min: Math.round(validadeMs / 60000) });
    return token;
  } catch (err) {
    registrarMetricaAna({ fonte: 'hidrowebservice', etapa: 'autenticacao', sucesso: false, latencia_ms: Date.now() - inicio, erro: err.message });
    throw err;
  }
}

async function obterToken() {
  if (tokenCache && tokenCache.expiraEm - Date.now() > TOKEN_MARGEM_RENOVACAO_MS) {
    return tokenCache.token;
  }
  if (!autenticacaoEmAndamento) {
    autenticacaoEmAndamento = (async () => {
      const compartilhado = await lerTokenKv();
      if (compartilhado) {
        tokenCache = compartilhado;
        registrarMetricaAna({ fonte: 'hidrowebservice', etapa: 'token_compartilhado_kv', sucesso: true });
        return compartilhado.token;
      }
      return autenticar();
    })().finally(() => { autenticacaoEmAndamento = null; });
    autenticacaoEmAndamento.catch(() => {});
  }
  return autenticacaoEmAndamento;
}

async function invalidarToken() {
  tokenCache = null;
  const cfg = configKv();
  if (!cfg) return;
  await fetch(`${cfg.url}/del/${encodeURIComponent(chaveTokenKv())}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}` },
    signal: AbortSignal.timeout(1500)
  }).catch(() => {});
}

/**
 * GET autenticado no HidroWebService. `caminho` é a rota após
 * EstacoesTelemetricas/ (ex.: 'HidroinfoanaSerieTelemetricaDetalhada/v1').
 * Lança erro com code 'ana_hidro_nao_configurado' sem credenciais, erro
 * HTTP/formato nas demais falhas — nunca inventa dado.
 */
export async function anaHidroGet(caminho, params = {}, timeoutMs = 6000) {
  if (!hidroConfigurado()) {
    const erro = new Error('HidroWebService não configurado (ANA_HIDRO_IDENTIFICADOR/ANA_HIDRO_SENHA ausentes)');
    erro.code = 'ana_hidro_nao_configurado';
    throw erro;
  }
  const url = `${URL_HIDRO_BASE}/${caminho}?${new URLSearchParams(params)}`;
  const consultar = (token) =>
    fetchComTimeout(url, timeoutMs, { headers: { Authorization: `Bearer ${token}` } });

  let resp = await consultar(await obterToken());
  if (resp.status === 401) {
    await invalidarToken();
    resp = await consultar(await obterToken());
  }
  if (!resp.ok) throw new Error(`HidroWebService ${caminho} respondeu HTTP ${resp.status}`);
  const payload = await resp.json().catch(() => null);
  if (!payload || !Array.isArray(payload.items)) {
    throw new Error(`HidroWebService ${caminho} retornou formato inesperado`);
  }
  return payload;
}

/** Data (AAAA-MM-DD) de hoje no fuso de Lajeado, deslocada em dias. */
export function dataISOAna(deslocamentoDias = 0) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(Date.now() + deslocamentoDias * 24 * 60 * 60 * 1000));
}

/** "2026-12-09 16:25:04.14" (horário local da estação, UTC-3) -> epoch ms. */
export function parseDataHoraAna(texto) {
  const m = String(texto ?? '').trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?/);
  if (!m) return null;
  const t = new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4] || '00'}-03:00`).getTime();
  return Number.isNaN(t) ? null : t;
}

/**
 * Campo de um item da ANA por nome normalizado (sem caixa/underscore),
 * aceitando variações como a API já apresentou. `nome` já normalizado.
 */
export function campoAna(item, nome) {
  if (!item || typeof item !== 'object') return undefined;
  const chave = Object.keys(item).find(
    (k) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === nome
  );
  return chave ? item[chave] : undefined;
}

/** Número da ANA (string com ponto ou vírgula) ou null quando ausente. */
export function numeroAna(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  const n = parseFloat(String(valor).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function statusAna(item, nome) {
  return numeroAna(campoAna(item, nome));
}

/**
 * Qualidade a partir dos status oficiais: true só quando cota E chuva têm
 * status presente e igual a 0; false se algum status != 0; null quando
 * algum status está ausente (não afirmar ok sem a flag da ANA).
 */
export function qualidadeOk(cotaStatus, chuvaStatus) {
  if ((cotaStatus !== null && cotaStatus !== 0) || (chuvaStatus !== null && chuvaStatus !== 0)) {
    return false;
  }
  if (cotaStatus === 0 && chuvaStatus === 0) return true;
  return null;
}

/**
 * Leituras da série telemétrica (detalhada ou adotada), da mais recente
 * para a mais antiga. Campos que a série adotada não traz (chuva acumulada,
 * bateria, temperatura) vêm null. Leitura sem cota válida é descartada.
 */
export function parseLeiturasTelemetria(payload) {
  const itens = Array.isArray(payload?.items) ? payload.items : [];
  const leituras = [];
  for (const item of itens) {
    const nivelCm = numeroAna(campoAna(item, 'cotaadotada'));
    const dataHora = String(campoAna(item, 'datahoramedicao') ?? '').trim();
    const epoch = parseDataHoraAna(dataHora);
    if (nivelCm === null || nivelCm <= 0 || epoch === null) continue;
    const dataAtualizacao = String(campoAna(item, 'dataatualizacao') ?? '').trim() || null;
    leituras.push({
      codigo_estacao: String(campoAna(item, 'codigoestacao') ?? '').trim() || null,
      nivelCm,
      dataHora,
      epoch,
      chuva_intervalo_mm: numeroAna(campoAna(item, 'chuvaadotada')),
      chuva_acumulada_mm: numeroAna(campoAna(item, 'chuvaacumulada')),
      cota_status: statusAna(item, 'cotaadotadastatus'),
      chuva_status:
        statusAna(item, 'chuvaadotadastatus') ?? statusAna(item, 'chuvaacumuladastatus'),
      data_atualizacao: dataAtualizacao,
      epoch_atualizacao: dataAtualizacao ? parseDataHoraAna(dataAtualizacao) : null,
      bateria_v: numeroAna(campoAna(item, 'bateria')),
      temperatura_agua_c: numeroAna(campoAna(item, 'temperaturaagua')),
      vazao_m3s: numeroAna(campoAna(item, 'vazaoadotada'))
    });
  }
  leituras.sort((a, b) => b.epoch - a.epoch);
  return leituras;
}

/** Busca a série telemétrica de uma estação (DIAS_2 por padrão). */
export async function buscarSerieTelemetrica(codigo, { detalhada = true, intervalo = 'DIAS_2', timeoutMs = 6000 } = {}) {
  const caminho = detalhada
    ? 'HidroinfoanaSerieTelemetricaDetalhada/v1'
    : 'HidroinfoanaSerieTelemetricaAdotada/v1';
  const payload = await anaHidroGet(
    caminho,
    {
      'Código da Estação': codigo,
      'Tipo Filtro Data': 'DATA_LEITURA',
      'Data de Busca (yyyy-MM-dd)': dataISOAna(),
      'Range Intervalo de busca': intervalo
    },
    timeoutMs
  );
  return parseLeiturasTelemetria(payload);
}

/**
 * Agrupa leituras da v2 por estação. Item sem código de estação só é
 * aceito quando a consulta foi de uma estação só (resposta v1 antiga);
 * em consulta multi, sem código não dá para atribuir sem chutar.
 */
export function agruparLeiturasPorEstacao(leituras, codigos) {
  const mapa = new Map(codigos.map((c) => [String(c), []]));
  for (const leitura of leituras || []) {
    const codigo = leitura.codigo_estacao ? String(leitura.codigo_estacao) : null;
    if (codigo && mapa.has(codigo)) mapa.get(codigo).push(leitura);
    else if (!codigo && codigos.length === 1) mapa.get(String(codigos[0])).push(leitura);
  }
  for (const lista of mapa.values()) lista.sort((a, b) => b.epoch - a.epoch);
  return mapa;
}

const cacheSeriesMulti = new Map(); // chave -> { mapa, buscadoEm }
const seriesMultiEmAndamento = new Map();

/**
 * Séries das estações numa chamada só (v2, Codigos_Estacoes, máx. 10).
 * Cache compartilhado em memória por intervalo: a consulta curta de
 * frescura (HORA_3, 3 min) e a janela de chuva (DIAS_2, 30 min) são
 * reusadas entre /api/cota e /api/montante na mesma instância.
 */
export async function buscarSeriesMultiEstacao(codigos, { detalhada = true, intervalo = 'HORA_3', timeoutMs = 6000, cacheTtlMs = 3 * 60 * 1000 } = {}) {
  const lista = codigos.map(String).slice(0, 10);
  const chave = `${detalhada ? 'det' : 'ado'}:${intervalo}:${lista.join(',')}`;
  const emCache = cacheSeriesMulti.get(chave);
  if (emCache && Date.now() - emCache.buscadoEm < cacheTtlMs) return emCache.mapa;
  if (!seriesMultiEmAndamento.has(chave)) {
    const caminho = detalhada
      ? 'HidroinfoanaSerieTelemetricaDetalhada/v2'
      : 'HidroinfoanaSerieTelemetricaAdotada/v2';
    const inicio = Date.now();
    const promessa = anaHidroGet(caminho, {
      Codigos_Estacoes: lista.join(','),
      'Tipo Filtro Data': 'DATA_LEITURA',
      'Data de Busca (yyyy-MM-dd)': dataISOAna(),
      'Range Intervalo de busca': intervalo
    }, timeoutMs)
      .then((payload) => {
        const mapa = agruparLeiturasPorEstacao(parseLeiturasTelemetria(payload), lista);
        cacheSeriesMulti.set(chave, { mapa, buscadoEm: Date.now() });
        const porto = mapa.get('86879300')?.[0];
        registrarMetricaAna({
          fonte: 'hidrowebservice', etapa: `serie_v2_${intervalo}`, sucesso: true,
          latencia_ms: Date.now() - inicio, estacoes: lista.length,
          idade_leitura_min: porto ? Math.max(0, Math.round((Date.now() - porto.epoch) / 60000)) : null,
          atraso_publicacao_min: porto?.epoch_atualizacao ? Math.round((porto.epoch_atualizacao - porto.epoch) / 60000) : null
        });
        return mapa;
      })
      .catch((err) => {
        registrarMetricaAna({ fonte: 'hidrowebservice', etapa: `serie_v2_${intervalo}`, sucesso: false, latencia_ms: Date.now() - inicio, erro: err.message });
        throw err;
      })
      .finally(() => seriesMultiEmAndamento.delete(chave));
    promessa.catch(() => {});
    seriesMultiEmAndamento.set(chave, promessa);
  }
  return seriesMultiEmAndamento.get(chave);
}

export const __internosHidroParaTeste = {
  limpar() { tokenCache = null; autenticacaoEmAndamento = null; cacheSeriesMulti.clear(); seriesMultiEmAndamento.clear(); }
};

/**
 * Chuva na janela (mm) pelo delta do contador Chuva_Acumulada, somando só
 * incrementos positivos entre leituras consecutivas — reset do contador
 * (valor cai) não gera chuva negativa nem apaga a chuva já contada.
 * `leituras` na ordem de parseLeiturasTelemetria (mais recente primeiro).
 * Retorna null sem dados suficientes: sem contador na leitura recente,
 * cobertura menor que a janela (tolerância de 1h) ou buraco > 3h entre
 * leituras consecutivas dentro da janela.
 */
export function deltaChuvaAcumulada(leituras, janelaHoras) {
  if (!Array.isArray(leituras) || leituras.length === 0) return null;
  const comContador = leituras.filter((l) => Number.isFinite(l.chuva_acumulada_mm));
  if (comContador.length < 2) return null;
  const ancora = comContador[0]; // mais recente com contador (lista desc)
  // Contador velho demais em relação à leitura atual não ancora a janela.
  if (leituras[0].epoch - ancora.epoch > 2 * 60 * 60 * 1000) return null;

  const inicioJanela = ancora.epoch - janelaHoras * 60 * 60 * 1000;
  const naJanela = comContador
    .filter((l) => l.epoch >= inicioJanela && l.epoch <= ancora.epoch)
    .sort((a, b) => a.epoch - b.epoch);
  if (naJanela.length < 2) return null;
  // Cobertura: a leitura mais antiga da janela precisa estar perto do
  // início dela (DIAS_2 entrega ~47,75h para a janela de 48h).
  if (naJanela[0].epoch > inicioJanela + 60 * 60 * 1000) return null;

  let total = 0;
  for (let i = 1; i < naJanela.length; i++) {
    if (naJanela[i].epoch - naJanela[i - 1].epoch > 3 * 60 * 60 * 1000) return null;
    const incremento = naJanela[i].chuva_acumulada_mm - naJanela[i - 1].chuva_acumulada_mm;
    if (incremento > 0) total += incremento;
  }
  return Math.round(total * 10) / 10;
}

/**
 * Tendência em cm/h: leitura mais próxima de 60 min antes da atual
 * (aceita referência de 30–180 min). Null sem referência utilizável.
 */
export function tendenciaCmH(leituras) {
  if (!Array.isArray(leituras) || leituras.length < 2) return null;
  const atual = leituras[0];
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
  if (!referencia) return null;
  const diffHoras = (atual.epoch - referencia.epoch) / (1000 * 60 * 60);
  return Math.round(((atual.nivelCm - referencia.nivelCm) / diffHoras) * 10) / 10;
}
