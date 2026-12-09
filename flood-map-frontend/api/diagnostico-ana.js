/**
 * ENDPOINT TEMPORÁRIO DE DIAGNÓSTICO — branch feat/ana-dump, NÃO mergear.
 *
 * Dump do que a API HidroWebService da ANA entrega com a credencial do
 * FloodWay (env vars ANA_HIDRO_IDENTIFICADOR / ANA_HIDRO_SENHA), para
 * avaliar relevância (chuva, vazão, estações a montante, histórico).
 * Protegido pela autenticação de preview da Vercel. A resposta NUNCA
 * contém credencial nem token: autentica, consulta e devolve só dados,
 * com sanitização recursiva de qualquer chave sensível.
 *
 * Uso: /api/diagnostico-ana?parte=telemetria|inventario|referencias|series|especializados|montante&codigos=1,2,3
 */
const BASE = 'https://www.ana.gov.br/hidrowebservice/EstacoesTelemetricas';
const ESTACAO = '86879300';

function sanitizar(valor) {
  if (Array.isArray(valor)) return valor.map(sanitizar);
  if (valor && typeof valor === 'object') {
    const saida = {};
    for (const [k, v] of Object.entries(valor)) {
      if (/token|senha|identificador|password|secret/i.test(k)) continue;
      saida[k] = sanitizar(v);
    }
    return saida;
  }
  return valor;
}

async function fetchTimeout(url, opcoes = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...opcoes, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

let tokenCache = null;
async function autenticar() {
  if (tokenCache) return tokenCache;
  const identificador = process.env.ANA_HIDRO_IDENTIFICADOR;
  const senha = process.env.ANA_HIDRO_SENHA;
  if (!identificador || !senha) throw new Error('env vars ANA_HIDRO_* ausentes neste ambiente');
  const resp = await fetchTimeout(`${BASE}/OAUth/v1`, {
    headers: { Identificador: identificador, Senha: senha, Accept: 'application/json' }
  }, 45000);
  if (!resp.ok) throw new Error(`autenticação HTTP ${resp.status}`);
  const payload = await resp.json().catch(() => null);
  const itens = payload?.items;
  const token = Array.isArray(itens) ? itens[0]?.tokenautenticacao : itens?.tokenautenticacao;
  if (!token) throw new Error('autenticação sem token');
  tokenCache = token;
  return token;
}

async function consultar(caminho, params = {}) {
  const token = await autenticar();
  const qs = new URLSearchParams(params).toString();
  const inicio = Date.now();
  try {
    const resp = await fetchTimeout(`${BASE}/${caminho}${qs ? `?${qs}` : ''}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }
    });
    const texto = await resp.text();
    let payload = null;
    try { payload = JSON.parse(texto); } catch { /* corpo não-JSON */ }
    return {
      caminho,
      params,
      http: resp.status,
      ms: Date.now() - inicio,
      bytes: texto.length,
      payload: payload ? sanitizar(payload) : undefined,
      corpo_nao_json_inicio: payload ? undefined : texto.slice(0, 500)
    };
  } catch (err) {
    return { caminho, params, erro: err.name === 'AbortError' ? 'timeout' : err.message, ms: Date.now() - inicio };
  }
}

function itensDe(resultado) {
  const items = resultado?.payload?.items;
  return Array.isArray(items) ? items : [];
}

/** Resumo de uma lista: contagem, campos, preenchimento e amostras. */
function resumir(resultado, { amostras = 3, filtro = null, maxFiltro = 200 } = {}) {
  const { payload, ...meta } = resultado;
  const itens = itensDe(resultado);
  const campos = {};
  for (const item of itens) {
    if (!item || typeof item !== 'object') continue;
    for (const [k, v] of Object.entries(item)) {
      campos[k] = campos[k] || { preenchidos: 0, exemplo: null };
      if (v !== null && v !== undefined && v !== '') {
        campos[k].preenchidos += 1;
        if (campos[k].exemplo === null) campos[k].exemplo = v;
        const num = Number(String(v).replace(',', '.'));
        if (Number.isFinite(num)) {
          campos[k].min = campos[k].min === undefined ? num : Math.min(campos[k].min, num);
          campos[k].max = campos[k].max === undefined ? num : Math.max(campos[k].max, num);
        }
      }
    }
  }
  const saida = {
    ...meta,
    payload_pequeno: itens.length === 0 && payload ? payload : undefined,
    total_itens: itens.length,
    chaves_payload: payload && typeof payload === 'object' ? Object.keys(payload) : null,
    campos,
    primeiros: itens.slice(0, amostras),
    ultimos: amostras ? itens.slice(-amostras) : []
  };
  if (filtro) {
    const filtrados = itens.filter(filtro);
    saida.filtrados_total = filtrados.length;
    saida.filtrados = filtrados.slice(0, maxFiltro);
  }
  return saida;
}

function dataISO(deslocamentoDias = 0) {
  const base = new Date(Date.now() + deslocamentoDias * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(base);
}

const contemTaquari = (item) =>
  item && typeof item === 'object' &&
  Object.values(item).some((v) => typeof v === 'string' && /taquari/i.test(v));

async function parteTelemetria() {
  const params = {
    'Código da Estação': ESTACAO,
    'Tipo Filtro Data': 'DATA_LEITURA',
    'Data de Busca (yyyy-MM-dd)': dataISO(),
    'Range Intervalo de busca': 'DIAS_2'
  };
  const [adotada, detalhada, adotadaV2] = await Promise.all([
    consultar('HidroinfoanaSerieTelemetricaAdotada/v1', params),
    consultar('HidroinfoanaSerieTelemetricaDetalhada/v1', params),
    consultar('HidroinfoanaSerieTelemetricaAdotada/v2', params)
  ]);
  return {
    adotada_v1: resumir(adotada),
    detalhada_v1: resumir(detalhada),
    adotada_v2_tentativa: resumir(adotadaV2)
  };
}

async function parteInventario() {
  const [estacao, rs] = await Promise.all([
    consultar('HidroInventarioEstacoes/v1', { 'Código da Estação': ESTACAO }),
    consultar('HidroInventarioEstacoes/v1', { 'Unidade Federativa': 'RS' })
  ]);
  const itensRS = itensDe(rs);
  const telemetricas86 = itensRS
    .filter((i) => String(i.Sub_Bacia_Codigo) === '86' && String(i.Tipo_Estacao_Telemetrica) === '1' && String(i.Operando) === '1')
    .map((i) => ({
      codigo: i.codigoestacao, nome: i.Estacao_Nome, municipio: i.Municipio_Nome,
      rio: i.Rio_Nome, tipo: i.Tipo_Estacao, lat: i.Latitude, lon: i.Longitude,
      altitude: i.Altitude, area_drenagem: i.Area_Drenagem, operadora: i.Operadora_Sigla,
      telemetrica_desde: i.Data_Periodo_Telemetrica_Inicio
    }));
  return {
    estacao_86879300: resumir(estacao, { amostras: 5 }),
    inventario_rs_resumo: resumir(rs, { amostras: 0 }),
    subbacia_86_telemetricas_operando_total: telemetricas86.length,
    subbacia_86_telemetricas_operando_maiores_areas: telemetricas86
      .sort((a, b) => (Number(b.area_drenagem) || 0) - (Number(a.area_drenagem) || 0))
      .slice(0, 60)
  };
}

async function parteReferencias() {
  const rotas = ['HidroUF/v1', 'HidroBacia/v1', 'HidroSubBacia/v1', 'HidroRio/v1', 'HidroMunicipio/v1', 'HidroEntidade/v1'];
  const resultados = await Promise.all(rotas.map((r) => consultar(r)));
  const saida = {};
  rotas.forEach((rota, i) => {
    saida[rota] = resumir(resultados[i], {
      amostras: 2,
      filtro: (item) =>
        contemTaquari(item) ||
        (item && Object.values(item).some((v) => typeof v === 'string' && /lajeado|estrela/i.test(v))),
      maxFiltro: 100
    });
  });
  return saida;
}

async function parteSeries(inicio = null, fim = null) {
  const params = {
    'Código da Estação': ESTACAO,
    'Tipo Filtro Data': 'DATA_LEITURA',
    'Data Inicial (yyyy-MM-dd)': inicio || `${dataISO().slice(0, 8)}01`,
    'Data Final (yyyy-MM-dd)': fim || dataISO()
  };
  const rotas = ['HidroSerieCotas/v1', 'HidroSerieChuva/v1', 'HidroSerieVazao/v1'];
  const resultados = await Promise.all(rotas.map((r) => consultar(r, params)));
  const saida = {};
  rotas.forEach((rota, i) => { saida[rota] = resumir(resultados[i], { amostras: 2 }); });
  return saida;
}

async function parteEspecializados() {
  const base = {
    'Código da Estação': ESTACAO,
    'Data Inicial (yyyy-MM-dd)': '2024-01-01',
    'Data Final (yyyy-MM-dd)': '2024-12-31'
  };
  const rotas = ['HidroSerieResumoDescarga/v1', 'HidroSerieCurvaDescarga/v1', 'HidroSeriePerfilTransversal/v1', 'HidroSerieQA/v1', 'HidroSerieSedimentos/v1', 'HidroSerieGranulometria/v1'];
  const resultados = await Promise.all(rotas.map((r) =>
    consultar(r, r.includes('CurvaDescarga') ? base : { ...base, 'Tipo Filtro Data': 'DATA_LEITURA' })));
  const saida = {};
  rotas.forEach((rota, i) => { saida[rota] = resumir(resultados[i], { amostras: 2 }); });
  return saida;
}

async function parteMontante(codigos) {
  const lista = codigos.split(',').map((c) => c.trim()).filter(Boolean).slice(0, 12);
  const saida = {};
  for (const codigo of lista) {
    const params = {
      'Código da Estação': codigo,
      'Tipo Filtro Data': 'DATA_LEITURA',
      'Data de Busca (yyyy-MM-dd)': dataISO(),
      'Range Intervalo de busca': 'DIAS_2'
    };
    const [adotada, detalhada] = await Promise.all([
      consultar('HidroinfoanaSerieTelemetricaAdotada/v1', params),
      consultar('HidroinfoanaSerieTelemetricaDetalhada/v1', params)
    ]);
    saida[codigo] = { adotada: resumir(adotada, { amostras: 1 }), detalhada: resumir(detalhada, { amostras: 1 }) };
  }
  return saida;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const parte = String(req.query?.parte || 'telemetria');
  try {
    let dados;
    if (parte === 'telemetria') dados = await parteTelemetria();
    else if (parte === 'inventario') dados = await parteInventario();
    else if (parte === 'referencias') dados = await parteReferencias();
    else if (parte === 'series') dados = await parteSeries();
    else if (parte === 'series2024') dados = await parteSeries('2024-05-01', '2024-05-31');
    else if (parte === 'especializados') dados = await parteEspecializados();
    else if (parte === 'montante') dados = await parteMontante(String(req.query?.codigos || ''));
    else return res.status(400).json({ erro: 'parte desconhecida', parte });
    return res.status(200).json({ gerado_em: new Date().toISOString(), parte, dados });
  } catch (err) {
    return res.status(502).json({ erro: err.message, parte });
  }
}
