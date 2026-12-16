import { barrarSeAbuso } from './_abuso.js';
import { anaHidroGet, campoAna, dataISOAna, hidroConfigurado, numeroAna } from './_ana-hidro.js';

/**
 * GET /api/historico — série diária consolidada de cotas de Porto de
 * Estrela (86879300), HidroSerieCotas/v1: últimos 24 meses + mês corrente
 * (a consolidação diária da ANA atrasa meses; janela larga garante
 * encontrar o mês consolidado mais recente), com maio/2024 como referência fixa do pico oficial.
 *
 * A ANA entrega formato mensal largo (Cota_01..31 em cm) e pode repetir o
 * mês (medições em horários distintos / média diária): prefere-se
 * Mediadaria=1; sem ela, o registro de consistência/alteração mais
 * recente. Mês sem registro consolidado (o corrente, em geral) vai em
 * sem_dado_consolidado — não é erro e nenhum dia é inventado.
 *
 * Cache CDN longo (dado consolidado muda devagar). Sem credenciais ANA
 * configuradas, 503 explícito.
 */

const CODIGO_ESTACAO = '86879300';
const FONTE = 'ANA/SGB — estação Porto de Estrela (86879300), série histórica diária de cotas';
const REFERENCIA_MAIO24 = { pico_m: 33.67, data: '2024-05-02' };

/** Meses esperados (AAAA-MM), do mais antigo ao corrente, fuso de Lajeado. */
export function mesesEsperados(agora = new Date()) {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit'
  }).formatToParts(agora);
  const ano = Number(partes.find((p) => p.type === 'year').value);
  const mes = Number(partes.find((p) => p.type === 'month').value);
  const meses = [];
  for (let i = 24; i >= 0; i--) {
    const d = new Date(Date.UTC(ano, mes - 1 - i, 1));
    meses.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return meses;
}

function diasNoMes(anoMes) {
  const [ano, mes] = anoMes.split('-').map(Number);
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

/**
 * Parse do formato mensal largo. Retorna { meses, sem_dado_consolidado }
 * restrito aos meses esperados, em ordem cronológica. maxima_m/dia_maxima
 * são calculados dos dias exibidos (o campo Maxima da ANA pode ser a
 * leitura bruta, não a média diária).
 */
export function parseHistoricoCotas(payload, esperados) {
  const itens = Array.isArray(payload?.items) ? payload.items : [];
  const escolhidoPorMes = new Map();

  for (const item of itens) {
    const dataDado = String(campoAna(item, 'datahoradado') ?? '').trim();
    const anoMes = dataDado.slice(0, 7);
    if (!esperados.includes(anoMes)) continue;
    const mediaDiaria =
      numeroAna(campoAna(item, 'mediadiaria')) ?? numeroAna(campoAna(item, 'mediadaria'));
    const candidato = {
      item,
      mediaDiaria: mediaDiaria === 1 ? 1 : 0,
      consistencia: numeroAna(campoAna(item, 'nivelconsistencia')) ?? 0,
      alteracao: String(campoAna(item, 'dataultimaalteracao') ?? '')
    };
    const atual = escolhidoPorMes.get(anoMes);
    const melhor =
      !atual ||
      candidato.mediaDiaria > atual.mediaDiaria ||
      (candidato.mediaDiaria === atual.mediaDiaria &&
        (candidato.consistencia > atual.consistencia ||
          (candidato.consistencia === atual.consistencia &&
            candidato.alteracao > atual.alteracao)));
    if (melhor) escolhidoPorMes.set(anoMes, candidato);
  }

  const meses = [];
  const semDado = [];
  for (const anoMes of esperados) {
    const escolhido = escolhidoPorMes.get(anoMes);
    const dias = [];
    if (escolhido) {
      const limite = diasNoMes(anoMes);
      for (let dia = 1; dia <= 31 && dia <= limite; dia++) {
        const cotaCm = numeroAna(
          campoAna(escolhido.item, `cota${String(dia).padStart(2, '0')}`)
        );
        if (cotaCm !== null && cotaCm > 0) {
          dias.push({ dia, nivel_m: Math.round(cotaCm) / 100 });
        }
      }
    }
    if (dias.length === 0) {
      semDado.push(anoMes);
      continue;
    }
    const maxima = dias.reduce((m, d) => (d.nivel_m > m.nivel_m ? d : m), dias[0]);
    meses.push({ ano_mes: anoMes, dias, maxima_m: maxima.nivel_m, dia_maxima: maxima.dia });
  }
  return { meses, sem_dado_consolidado: semDado };
}

export default async function handler(req, res) {
  if (await barrarSeAbuso(req, res, 'historico', { limiteIp: 30, janelaSeg: 60, limiteGlobalDia: 10000 })) return;
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  const esperados = mesesEsperados();

  if (!hidroConfigurado()) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({
      erro: 'ana_hidro_nao_configurado',
      mensagem: 'Credenciais do HidroWebService da ANA não configuradas no servidor.',
      fonte: FONTE,
      referencia_maio24: REFERENCIA_MAIO24,
      meses: [],
      sem_dado_consolidado: esperados
    });
  }

  try {
    // A ANA recusa janela longa (HTTP 406 acima de ~6 meses) e a auth
    // às vezes pendura: consulta os últimos 4 semestres em paralelo,
    // dentro do maxDuration de 30s da função.
    const hoje = dataISOAna();
    const semestres = [];
    {
      const [ano, mes] = hoje.split('-').map(Number);
      let a = ano;
      let semestre = mes > 6 ? 2 : 1;
      for (let i = 0; i < 4; i++) {
        semestres.push({
          inicio: `${a}-${semestre === 2 ? '07' : '01'}-01`,
          fim: i === 0 ? hoje : `${a}-${semestre === 2 ? '12-31' : '06-30'}`
        });
        semestre -= 1;
        if (semestre === 0) { semestre = 2; a -= 1; }
      }
    }
    const resultados = await Promise.allSettled(semestres.map(({ inicio, fim }) =>
      anaHidroGet(
        'HidroSerieCotas/v1',
        {
          'Código da Estação': CODIGO_ESTACAO,
          'Tipo Filtro Data': 'DATA_LEITURA',
          'Data Inicial (yyyy-MM-dd)': inicio,
          'Data Final (yyyy-MM-dd)': fim
        },
        12000
      )
    ));
    let itens = [];
    let ultimoErro = null;
    for (const r of resultados) {
      if (r.status === 'fulfilled') {
        itens = itens.concat(Array.isArray(r.value?.items) ? r.value.items : []);
      } else {
        ultimoErro = r.reason;
      }
    }
    if (itens.length === 0 && ultimoErro && resultados.every((r) => r.status === 'rejected')) {
      throw ultimoErro;
    }
    const payload = { items: itens };
    const { meses, sem_dado_consolidado: semDadoTodos } = parseHistoricoCotas(payload, esperados);
    // Só os meses após o último consolidado interessam à UI (o atraso da
    // consolidação); meses antigos vazios na janela larga são ruído.
    const ultimoComDado = meses.length ? meses[meses.length - 1].ano_mes : null;
    const sem_dado_consolidado = ultimoComDado
      ? semDadoTodos.filter((m) => m > ultimoComDado)
      : semDadoTodos.slice(-7);
    const cacheControl = 'public, s-maxage=86400, stale-while-revalidate=604800, stale-if-error=604800';
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('Vercel-CDN-Cache-Control', cacheControl);
    return res.status(200).json({
      fonte: FONTE,
      referencia_maio24: REFERENCIA_MAIO24,
      meses,
      sem_dado_consolidado
    });
  } catch (err) {
    console.warn('[historico] fonte oficial indisponível:', err.message);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({
      erro: 'fonte_oficial_indisponivel',
      mensagem: 'Não foi possível consultar o histórico oficial de cotas agora.',
      fonte: FONTE,
      referencia_maio24: REFERENCIA_MAIO24,
      meses: [],
      sem_dado_consolidado: esperados
    });
  }
}
