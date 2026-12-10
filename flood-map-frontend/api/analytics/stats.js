/**
 * Endpoint Serverless na Vercel: /api/analytics/stats
 * Fornece métricas consolidadas com autenticação Bearer Token e CORS restrito
 */
import { setSecureCorsHeaders, segredoConfere } from '../_security.js';
import { getAnalyticsStore } from './_store.js';


export default async function handler(req, res) {
  setSecureCorsHeaders(req, res, 'GET,OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Método não permitido' });
  }

  // Verificação de Cybersegurança e Autenticação
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();

  // Sem ANALYTICS_ADMIN_KEY no ambiente, dashboard desligado (falha fechado).
  if (!process.env.ANALYTICS_ADMIN_KEY) {
    return res.status(503).json({ error: 'Serviço indisponível.' });
  }
  if (!segredoConfere(token, process.env.ANALYTICS_ADMIN_KEY)) {
    return res.status(401).json({ error: 'Não autorizado.' });
  }

  const store = getAnalyticsStore();

  const totalGeral = store.totalEvents;
  const pageViews = store.pageViews;
  const devices = store.devices;
  const pwaCount = store.pwaCount;
  const webCount = store.webCount;

  // Agrupamento real de cotas simuladas pelos usuários
  const cotasRaw = store.simulacoes || [];
  const faixasCotas = [
    { faixa: '13m - 15m (Normal)', acessos: cotasRaw.filter(s => s.cota >= 13 && s.cota < 15).length },
    { faixa: '15m - 17m (Atenção SGB)', acessos: cotasRaw.filter(s => s.cota >= 15 && s.cota < 17).length },
    { faixa: '17m - 19m (Alerta SGB)', acessos: cotasRaw.filter(s => s.cota >= 17 && s.cota < 19).length },
    { faixa: '19m - 23m (Inundação SGB)', acessos: cotasRaw.filter(s => s.cota >= 19 && s.cota < 24).length },
    { faixa: '24m - 28m (Inundação Centro/Ponte)', acessos: cotasRaw.filter(s => s.cota >= 24 && s.cota < 29).length },
    { faixa: '29m - 36m (Nível Crítico/Maio-24)', acessos: cotasRaw.filter(s => s.cota >= 29).length }
  ];

  // Cálculo de usuários únicos estimados via client_ids distintos nos eventos recentes
  const uniqueClients = new Set();
  (store.recentEvents || []).forEach(e => {
    if (e.client_id) uniqueClients.add(e.client_id);
  });
  const usuariosEstimados = uniqueClients.size > 0 ? uniqueClients.size : (totalGeral > 0 ? 1 : 0);

  return res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    resumo: {
      totalEventos: totalGeral,
      usuariosEstimados: usuariosEstimados,
      pwaInstalados: pwaCount,
      navegadoresWeb: webCount,
      taxaPWA: (pwaCount + webCount > 0) ? Math.round((pwaCount / (pwaCount + webCount)) * 100) + '%' : '0%'
    },
    paginas: Object.entries(pageViews).map(([nome, views]) => ({ nome, views })),
    dispositivos: Object.entries(devices).map(([nome, valor]) => ({ nome, valor })),
    cidades: Object.entries(store.cidades).map(([cidade, total]) => ({ cidade, total })),
    demografia: store.demografia || {
      faixas: { '18-24': 0, '25-34': 0, '35-49': 0, '50-64': 0, '65+': 0 },
      genero: { 'Feminino': 0, 'Masculino': 0, 'Outro': 0 }
    },
    cotasSimuladas: faixasCotas,
    ultimosEventos: (store.recentEvents || []).slice(0, 30)
  });
}
