/**
 * Teto de abuso persistente (auditoria P0): rate limit por IP com
 * hash (sem guardar IP) no KV, sobrevivendo a instância nova, +
 * teto global diário por rota cara. Sem KV ou com KV falhando,
 * degrada para o limite em memória — nunca derruba o display.
 */
import { createHash } from 'node:crypto';
import { configKv, rateLimitKv, ipDaRequisicao } from './_conta.js';
import { checkRateLimit } from './_security.js';

export const hashIp = (ip) => createHash('sha256').update(String(ip || 'desconhecido')).digest('hex').slice(0, 16);

export async function dentroDoTeto(req, rota, { limiteIp = 120, janelaSeg = 60, limiteGlobalDia = null } = {}) {
  if (!checkRateLimit(req, limiteIp, janelaSeg)) return false;
  const cfg = configKv();
  if (!cfg) return true;
  try {
    if (!(await rateLimitKv(cfg, `abuso:${rota}:${hashIp(ipDaRequisicao(req))}`, limiteIp, janelaSeg))) return false;
    if (limiteGlobalDia && !(await rateLimitKv(cfg, `abuso-global:${rota}`, limiteGlobalDia, 86400))) return false;
    return true;
  } catch { return true; }
}

export async function barrarSeAbuso(req, res, rota, opcoes) {
  if (await dentroDoTeto(req, rota, opcoes)) return false;
  res.setHeader('Retry-After', '60');
  res.status(429).json({ erro: 'muitas_requisicoes', mensagem: 'Limite de requisições atingido; tente de novo em instantes.' });
  return true;
}
