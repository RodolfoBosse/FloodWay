import {
  buscarSerieTelemetrica,
  deltaChuvaAcumulada,
  hidroConfigurado,
  qualidadeOk,
  tendenciaCmH
} from './_ana-hidro.js';

/**
 * GET /api/montante — estações telemétricas ANA/SGB a montante de
 * Lajeado/Estrela (série detalhada, DIAS_2), para alerta antecipado:
 * subida/chuva nas cabeceiras antecede a cheia local em horas.
 *
 * nivel_m é na régua LOCAL de cada estação (não comparável entre
 * estações nem com Porto de Estrela). chuva_24h_mm é o delta do contador
 * Chuva_Acumulada (nunca o absoluto). Falha/sem dado de uma estação vira
 * erro:'sem_dado' só nela; sem credenciais ANA configuradas, 503
 * explícito — nenhum número inventado.
 *
 * Cache: memória 10 min + CDN s-maxage=600 com stale longo. Se TODAS as
 * estações falharem, responde 502 sem cachear (a CDN pode servir o stale).
 */

export const ESTACOES_MONTANTE = [
  { codigo: '86720000', nome: 'Encantado', rio: 'Taquari' },
  { codigo: '86510000', nome: 'Muçum', rio: 'Taquari' },
  { codigo: '86472600', nome: 'Santa Tereza', rio: 'Taquari' },
  { codigo: '86472000', nome: 'Linha José Júlio', rio: 'Antas' },
  { codigo: '86560000', nome: 'Linha Colombo', rio: 'Guaporé' },
  { codigo: '86780000', nome: 'Barra do Fão', rio: 'Forqueta' },
  { codigo: '86500000', nome: 'Passo Carreiro', rio: 'Carreiro' }
];

const FONTE = 'ANA/SGB — HidroWebService, estações telemétricas a montante';
const CACHE_TTL_MS = 10 * 60 * 1000;
const OFFLINE_APOS_MIN = 120;

let cache = null; // { payload, buscadoEm }
let buscaEmAndamento = null;

/** Monta a estação da resposta; sem leituras, tudo null + sem_dado. */
export function montarEstacaoMontante(meta, leituras, agora = Date.now()) {
  const base = { codigo: meta.codigo, nome: meta.nome, rio: meta.rio };
  if (!Array.isArray(leituras) || leituras.length === 0) {
    return {
      ...base,
      nivel_m: null,
      data_leitura: null,
      minutos_atras: null,
      chuva_24h_mm: null,
      vazao_m3s: null,
      tendencia_cm_h: null,
      qualidade_ok: null,
      erro: 'sem_dado'
    };
  }
  const atual = leituras[0];
  const minutosAtras = Math.max(0, Math.round((agora - atual.epoch) / 60000));
  return {
    ...base,
    nivel_m: Math.round((atual.nivelCm / 100) * 100) / 100,
    data_leitura: atual.dataHora,
    minutos_atras: minutosAtras,
    chuva_24h_mm: deltaChuvaAcumulada(leituras, 24),
    vazao_m3s: atual.vazao_m3s ?? null,
    // Leitura velha não afirma tendência atual.
    tendencia_cm_h: minutosAtras > OFFLINE_APOS_MIN ? null : tendenciaCmH(leituras),
    qualidade_ok: qualidadeOk(atual.cota_status ?? null, atual.chuva_status ?? null),
    erro: null
  };
}

async function buscarMontante() {
  const estacoes = await Promise.all(
    ESTACOES_MONTANTE.map(async (meta) => {
      try {
        const leituras = await buscarSerieTelemetrica(meta.codigo, {
          detalhada: true, intervalo: 'DIAS_2', timeoutMs: 6000
        });
        return montarEstacaoMontante(meta, leituras);
      } catch (err) {
        console.warn(`[montante] estação ${meta.codigo} sem dado: ${err.message}`);
        return montarEstacaoMontante(meta, []);
      }
    })
  );
  return { gerado_em: new Date().toISOString(), fonte: FONTE, estacoes };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (!hidroConfigurado()) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({
      erro: 'ana_hidro_nao_configurado',
      mensagem: 'Credenciais do HidroWebService da ANA não configuradas no servidor.',
      gerado_em: new Date().toISOString(),
      fonte: FONTE,
      estacoes: ESTACOES_MONTANTE.map((meta) => montarEstacaoMontante(meta, []))
    });
  }

  try {
    if (!cache || Date.now() - cache.buscadoEm >= CACHE_TTL_MS) {
      if (!buscaEmAndamento) {
        buscaEmAndamento = buscarMontante()
          .then((payload) => {
            // Todas sem dado = fonte fora: não cacheia o fracasso.
            if (payload.estacoes.some((e) => e.erro === null)) {
              cache = { payload, buscadoEm: Date.now() };
            }
            return payload;
          })
          .finally(() => { buscaEmAndamento = null; });
        buscaEmAndamento.catch(() => {});
      }
      const payload = await buscaEmAndamento;
      if (payload.estacoes.every((e) => e.erro !== null) && !cache) {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(502).json({ erro: 'fonte_oficial_indisponivel', ...payload });
      }
      // Todas sem dado mas há cache anterior: serve o stale (gerado_em
      // denuncia a idade), como o stale longo da CDN faria.
    }
    const cacheControl = 'public, s-maxage=600, stale-while-revalidate=86400, stale-if-error=86400';
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('Vercel-CDN-Cache-Control', cacheControl);
    return res.status(200).json(cache.payload);
  } catch (err) {
    console.warn('[montante] fonte oficial indisponível:', err.message);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({
      erro: 'fonte_oficial_indisponivel',
      mensagem: 'Não foi possível consultar as estações a montante agora.',
      gerado_em: new Date().toISOString(),
      fonte: FONTE,
      estacoes: ESTACOES_MONTANTE.map((meta) => montarEstacaoMontante(meta, []))
    });
  }
}
