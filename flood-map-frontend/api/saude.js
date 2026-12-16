/**
 * GET /api/saude — alvo do monitor externo (UptimeRobot etc.).
 * 200 = KV responde e há leitura de até 120 min; 503 caso contrário,
 * para o monitor avisar o Rodolfo (quebra às 3h sem ninguém saber).
 * Cache CDN 60s: monitor não vira custo. Sem dado pessoal.
 */
import { configKv, kv, prefixoAmbiente } from './_conta.js';
import { avaliarSaude } from './_saude.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=30');
  const cfg = configKv();
  let kvOk = false; let leitura = null;
  if (cfg) {
    try {
      const bruto = await kv(cfg, ['GET', `${prefixoAmbiente()}ultima-leitura:86879300`]);
      kvOk = true;
      if (bruto) { try { leitura = JSON.parse(bruto); } catch { leitura = null; } }
    } catch { kvOk = false; }
  }
  const s = avaliarSaude({ leitura, kvOk });
  return res.status(s.ok ? 200 : 503).json({ status: s.ok ? 'ok' : 'degradado', ...s, timestamp: new Date().toISOString() });
}
