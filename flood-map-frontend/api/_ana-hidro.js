/**
 * Cliente reutilizável do HidroWebService da ANA (autenticado).
 *
 * Credenciais somente das variáveis de ambiente ANA_HIDRO_IDENTIFICADOR /
 * ANA_HIDRO_SENHA — nunca no código, nunca em log. Token em memória da
 * instância com TTL de 50 min, renovado uma vez em caso de 401. Autenticações
 * simultâneas compartilham a mesma promessa (o painel a montante consulta
 * várias estações em paralelo e não deve disparar vários logins).
 *
 * Também concentra os parsers puros da telemetria (série detalhada/adotada),
 * para _cota-oficial.js, montante.js e historico.js compartilharem a mesma
 * leitura dos campos da ANA (valores vêm como string; status 0 = ok).
 */

const URL_HIDRO_BASE = 'https://www.ana.gov.br/hidrowebservice/EstacoesTelemetricas';
const TOKEN_TTL_MS = 50 * 60 * 1000;

let tokenCache = null; // { token, obtidoEm }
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

async function autenticar() {
  const identificador = process.env.ANA_HIDRO_IDENTIFICADOR;
  const senha = process.env.ANA_HIDRO_SENHA;
  const resp = await fetchComTimeout(`${URL_HIDRO_BASE}/OAUth/v1`, 4000, {
    headers: { Identificador: identificador, Senha: senha }
  });
  if (!resp.ok) throw new Error(`HidroWebService autenticação HTTP ${resp.status}`);
  const payload = await resp.json().catch(() => null);
  const itens = payload?.items;
  const token = Array.isArray(itens) ? itens[0]?.tokenautenticacao : itens?.tokenautenticacao;
  if (!token) throw new Error('HidroWebService autenticação sem token na resposta');
  tokenCache = { token, obtidoEm: Date.now() };
  return token;
}

async function obterToken() {
  if (tokenCache && Date.now() - tokenCache.obtidoEm < TOKEN_TTL_MS) {
    return tokenCache.token;
  }
  if (!autenticacaoEmAndamento) {
    autenticacaoEmAndamento = autenticar().finally(() => {
      autenticacaoEmAndamento = null;
    });
    autenticacaoEmAndamento.catch(() => {});
  }
  return autenticacaoEmAndamento;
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
    tokenCache = null;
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
