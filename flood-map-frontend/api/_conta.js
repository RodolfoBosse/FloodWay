/**
 * Conta, sessão e persistência no KV/Upstash (Fatias 2 e 3).
 * Variáveis: KV_REST_API_URL + KV_REST_API_TOKEN
 *         ou UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
 * Sem KV, quem chama responde 503 amigável — nunca sucesso fingido.
 * Sessão: token aleatório no cliente, só o hash SHA-256 no KV,
 * validade de 30 dias, revogável. Identidade vem sempre da sessão,
 * nunca de e-mail enviado pelo cliente.
 */
import { randomBytes, createHash } from 'node:crypto';

export const SESSAO_TTL_SEG = 30 * 24 * 60 * 60;

export function configKv() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

export async function kv(cfg, comando) {
  const resp = await fetch(cfg.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(comando),
    signal: AbortSignal.timeout(5000),
  });
  if (!resp.ok) throw new Error(`KV respondeu ${resp.status}`);
  const dados = await resp.json();
  return dados?.result ?? null;
}

export const chaveUsuario = (email) => `nacota:usuario:${email}`;
export const chavePerfil = (email) => `nacota:perfil:${email}`;
export const chaveRotas = (email) => `nacota:rotas:${email}`;
const chaveSessoes = (email) => `nacota:sessoes:${email}`;
const chavePush = (hash) => `nacota:push:${hash}`;
const CHAVE_PUSH_INDEX = 'nacota:push:index';
const chavePushUsuario = (email) => `nacota:push:usuario:${email}`;

export const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex');
export const hashEndpoint = (endpoint) => createHash('sha256').update(String(endpoint)).digest('hex');

export function tokenDaRequisicao(req) {
  const auth = req.headers['authorization'] || '';
  const m = auth.match(/^(?:Bearer|Token)\s+(.+)$/i);
  return m ? m[1].trim() : '';
}

export async function criarSessao(cfg, email) {
  const token = randomBytes(32).toString('hex');
  const hash = hashToken(token);
  await kv(cfg, ['SET', `nacota:sessao:${hash}`, email, 'EX', String(SESSAO_TTL_SEG)]);
  await kv(cfg, ['SADD', chaveSessoes(email), hash]);
  await kv(cfg, ['EXPIRE', chaveSessoes(email), String(SESSAO_TTL_SEG)]);
  return token;
}

/** Retorna o e-mail dono da sessão, ou null. Nunca confia no cliente. */
export async function validarSessao(cfg, req) {
  const token = tokenDaRequisicao(req);
  if (!token || token.length < 32) return null;
  const email = await kv(cfg, ['GET', `nacota:sessao:${hashToken(token)}`]);
  return email ? String(email) : null;
}

export async function revogarSessao(cfg, req) {
  const token = tokenDaRequisicao(req);
  if (!token) return;
  const hash = hashToken(token);
  const email = await kv(cfg, ['GET', `nacota:sessao:${hash}`]);
  await kv(cfg, ['DEL', `nacota:sessao:${hash}`]);
  if (email) await kv(cfg, ['SREM', chaveSessoes(String(email)), hash]);
}

/** Rate limit persistente no KV (janela fixa). true = permitido. */
export async function rateLimitKv(cfg, chave, limite, janelaSeg) {
  const bucket = Math.floor(Date.now() / (janelaSeg * 1000));
  const chaveJanela = `nacota:rl:${chave}:${bucket}`;
  const contagem = await kv(cfg, ['INCR', chaveJanela]);
  if (Number(contagem) === 1) await kv(cfg, ['EXPIRE', chaveJanela, String(janelaSeg)]);
  return Number(contagem) <= limite;
}

export function ipDaRequisicao(req) {
  return (
    req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
    req.headers['x-real-ip'] ||
    'desconhecido'
  );
}

export async function lerJson(cfg, chave) {
  const bruto = await kv(cfg, ['GET', chave]);
  if (!bruto) return null;
  try { return JSON.parse(bruto); } catch { return null; }
}

// ---------- Push (Fatia 3) ----------

export async function salvarAssinaturaPush(cfg, { subscription, email, locais }) {
  const hash = hashEndpoint(subscription.endpoint);
  const existente = await lerJson(cfg, chavePush(hash));
  const registro = {
    endpoint: subscription.endpoint,
    subscription,
    email,
    locais: Array.isArray(locais) ? locais : [],
    ultimoAlertaEnviado: existente?.ultimoAlertaEnviado ?? null,
    ultimoAlertaLimiar: existente?.ultimoAlertaLimiar ?? null,
    criadoEm: existente?.criadoEm || new Date().toISOString(),
    atualizadoEm: new Date().toISOString(),
  };
  await kv(cfg, ['SET', chavePush(hash), JSON.stringify(registro)]);
  await kv(cfg, ['SADD', CHAVE_PUSH_INDEX, hash]);
  if (email) await kv(cfg, ['SADD', chavePushUsuario(email), hash]);
  if (existente?.email && existente.email !== email) {
    await kv(cfg, ['SREM', chavePushUsuario(existente.email), hash]);
  }
  return registro;
}

export async function listarAssinaturasPush(cfg) {
  const hashes = (await kv(cfg, ['SMEMBERS', CHAVE_PUSH_INDEX])) || [];
  const registros = [];
  for (const hash of hashes) {
    const r = await lerJson(cfg, chavePush(hash));
    if (r?.subscription?.endpoint) registros.push(r);
    else await kv(cfg, ['SREM', CHAVE_PUSH_INDEX, hash]); // índice órfão
  }
  return registros;
}

export async function atualizarEstadoAlerta(cfg, endpoint, chaveAlerta) {
  const hash = hashEndpoint(endpoint);
  const r = await lerJson(cfg, chavePush(hash));
  if (!r) return;
  r.ultimoAlertaEnviado = chaveAlerta;
  await kv(cfg, ['SET', chavePush(hash), JSON.stringify(r)]);
}

export async function atualizarEstadoAlertaLimiar(cfg, endpoint, chaveLimiar) {
  const hash = hashEndpoint(endpoint);
  const r = await lerJson(cfg, chavePush(hash));
  if (!r) return;
  r.ultimoAlertaLimiar = chaveLimiar;
  await kv(cfg, ['SET', chavePush(hash), JSON.stringify(r)]);
}

export async function removerAssinaturaPush(cfg, endpoint, email = null) {
  const hash = hashEndpoint(endpoint);
  const r = email ? null : await lerJson(cfg, chavePush(hash));
  await kv(cfg, ['DEL', chavePush(hash)]);
  await kv(cfg, ['SREM', CHAVE_PUSH_INDEX, hash]);
  const dono = email || r?.email;
  if (dono) await kv(cfg, ['SREM', chavePushUsuario(dono), hash]);
}

// ---------- Exclusão real de conta (LGPD) ----------

export async function apagarConta(cfg, email) {
  const hashesSessao = (await kv(cfg, ['SMEMBERS', chaveSessoes(email)])) || [];
  for (const h of hashesSessao) await kv(cfg, ['DEL', `nacota:sessao:${h}`]);
  await kv(cfg, ['DEL', chaveSessoes(email)]);

  const hashesPush = (await kv(cfg, ['SMEMBERS', chavePushUsuario(email)])) || [];
  for (const h of hashesPush) {
    await kv(cfg, ['DEL', chavePush(h)]);
    await kv(cfg, ['SREM', CHAVE_PUSH_INDEX, h]);
  }
  await kv(cfg, ['DEL', chavePushUsuario(email)]);

  await kv(cfg, ['DEL', chaveRotas(email)]);
  await kv(cfg, ['DEL', chavePerfil(email)]);
  await kv(cfg, ['DEL', chaveUsuario(email)]);
}
