/**
 * Conta, sessão e persistência no KV/Upstash.
 * Identidade: cada login tem ID único imutável (usr_...). E-mail e
 * google_sub são atributos/índices que apontam para o ID — nunca a
 * chave do usuário. Perfil, rotas, sessões e push penduram no ID.
 * Ambiente: toda chave leva prefixo do ambiente (prod/preview/dev),
 * então preview NUNCA lê nem grava dado de produção no mesmo KV.
 * Legado (chaves sem prefixo, por e-mail): só produção lê, migrando
 * para o ID na primeira vez; preview ignora o legado por completo.
 * Sessão: token aleatório, só hash no KV, 30 dias, revogável.
 */
import { randomBytes, createHash } from 'node:crypto';

export const SESSAO_TTL_SEG = 30 * 24 * 60 * 60;

export function ambienteKv(env = process.env) {
  const explicito = String(env.NACOTA_AMBIENTE || '').toLowerCase();
  if (['prod', 'preview', 'dev'].includes(explicito)) return explicito;
  const vercel = String(env.VERCEL_ENV || '').toLowerCase();
  if (vercel === 'production') return 'prod';
  if (vercel === 'preview') return 'preview';
  return 'dev';
}
export const prefixoAmbiente = (env) => `nacota:${ambienteKv(env)}:`;
const ehProd = () => ambienteKv() === 'prod';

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

// Chaves novas: por ID, com ambiente.
export const chaveUsuario = (id) => `${prefixoAmbiente()}usuario:${id}`;
export const chavePerfil = (id) => `${prefixoAmbiente()}perfil:${id}`;
export const chaveRotas = (id) => `${prefixoAmbiente()}rotas:${id}`;
export const chaveIndiceEmail = (email) => `${prefixoAmbiente()}indice:email:${email}`;
export const chaveIndiceGoogle = (sub) => `${prefixoAmbiente()}indice:google:${sub}`;
const chaveSessoes = (id) => `${prefixoAmbiente()}sessoes:${id}`;
const chaveSessao = (hash) => `${prefixoAmbiente()}sessao:${hash}`;
const chavePush = (hash) => `${prefixoAmbiente()}push:${hash}`;
const chavePushIndex = () => `${prefixoAmbiente()}push:index`;
const chavePushUsuario = (id) => `${prefixoAmbiente()}push:usuario:${id}`;

// Legado pré-ID/pré-ambiente (só produção migra; preview não toca).
const legado = {
  usuario: (email) => `nacota:usuario:${email}`,
  perfil: (email) => `nacota:perfil:${email}`,
  rotas: (email) => `nacota:rotas:${email}`,
  sessoes: (email) => `nacota:sessoes:${email}`,
  sessao: (hash) => `nacota:sessao:${hash}`,
  push: (hash) => `nacota:push:${hash}`,
  pushIndex: 'nacota:push:index',
  pushUsuario: (email) => `nacota:push:usuario:${email}`,
};

export const novoIdUsuario = () => `usr_${randomBytes(16).toString('hex')}`;
export const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex');
export const hashEndpoint = (endpoint) => createHash('sha256').update(String(endpoint)).digest('hex');

export function tokenDaRequisicao(req) {
  const auth = req.headers['authorization'] || '';
  const m = auth.match(/^(?:Bearer|Token)\s+(.+)$/i);
  return m ? m[1].trim() : '';
}

export async function lerJson(cfg, chave) {
  const bruto = await kv(cfg, ['GET', chave]);
  if (!bruto) return null;
  try { return JSON.parse(bruto); } catch { return null; }
}

export async function gravarUsuario(cfg, registro) {
  await kv(cfg, ['SET', chaveUsuario(registro.id), JSON.stringify(registro)]);
  if (registro.email) await kv(cfg, ['SET', chaveIndiceEmail(registro.email), registro.id]);
  if (registro.google_sub) await kv(cfg, ['SET', chaveIndiceGoogle(registro.google_sub), registro.id]);
}

export async function usuarioPorId(cfg, id) {
  if (!id || !String(id).startsWith('usr_')) return null;
  return lerJson(cfg, chaveUsuario(id));
}

/** Migra registro legado (por e-mail) para ID, copiando perfil/rotas. Só prod. */
async function migrarLegado(cfg, email) {
  if (!ehProd() || !email) return null;
  const antigo = await lerJson(cfg, legado.usuario(email));
  if (!antigo) return null;
  const registro = { ...antigo, id: antigo.id?.startsWith('usr_') ? antigo.id : novoIdUsuario(), email };
  await gravarUsuario(cfg, registro);
  for (const [origem, destino] of [
    [legado.perfil(email), chavePerfil(registro.id)],
    [legado.rotas(email), chaveRotas(registro.id)],
  ]) {
    const valor = await kv(cfg, ['GET', origem]);
    if (valor && !(await kv(cfg, ['GET', destino]))) await kv(cfg, ['SET', destino, valor]);
    if (valor) await kv(cfg, ['DEL', origem]);
  }
  await kv(cfg, ['DEL', legado.usuario(email)]);
  return registro;
}

export async function usuarioPorEmail(cfg, email) {
  const id = await kv(cfg, ['GET', chaveIndiceEmail(email)]);
  if (id) { const r = await usuarioPorId(cfg, String(id)); if (r) return r; }
  return migrarLegado(cfg, email);
}

export async function usuarioPorGoogleSub(cfg, sub) {
  if (!sub) return null;
  const id = await kv(cfg, ['GET', chaveIndiceGoogle(sub)]);
  return id ? usuarioPorId(cfg, String(id)) : null;
}

export async function criarSessao(cfg, usuarioId) {
  const token = randomBytes(32).toString('hex');
  const hash = hashToken(token);
  await kv(cfg, ['SET', chaveSessao(hash), usuarioId, 'EX', String(SESSAO_TTL_SEG)]);
  await kv(cfg, ['SADD', chaveSessoes(usuarioId), hash]);
  await kv(cfg, ['EXPIRE', chaveSessoes(usuarioId), String(SESSAO_TTL_SEG)]);
  return token;
}

/** Retorna o ID do usuário dono da sessão, ou null. */
export async function validarSessao(cfg, req) {
  const token = tokenDaRequisicao(req);
  if (!token || token.length < 32) return null;
  const hash = hashToken(token);
  const dono = await kv(cfg, ['GET', chaveSessao(hash)]);
  if (dono && String(dono).startsWith('usr_')) return String(dono);
  if (!ehProd()) return null;
  // Sessão legada guardava o e-mail: migra a conta e reemite no formato novo.
  const emailLegado = dono || (await kv(cfg, ['GET', legado.sessao(hash)]));
  if (!emailLegado) return null;
  const registro = await usuarioPorEmail(cfg, String(emailLegado));
  if (!registro) return null;
  await kv(cfg, ['SET', chaveSessao(hash), registro.id, 'EX', String(SESSAO_TTL_SEG)]);
  await kv(cfg, ['SADD', chaveSessoes(registro.id), hash]);
  await kv(cfg, ['DEL', legado.sessao(hash)]);
  return registro.id;
}

export async function revogarSessao(cfg, req) {
  const token = tokenDaRequisicao(req);
  if (!token) return;
  const hash = hashToken(token);
  const dono = await kv(cfg, ['GET', chaveSessao(hash)]);
  await kv(cfg, ['DEL', chaveSessao(hash)]);
  if (dono) await kv(cfg, ['SREM', chaveSessoes(String(dono)), hash]);
  if (ehProd()) {
    const email = await kv(cfg, ['GET', legado.sessao(hash)]);
    await kv(cfg, ['DEL', legado.sessao(hash)]);
    if (email) await kv(cfg, ['SREM', legado.sessoes(String(email)), hash]);
  }
}

export async function rateLimitKv(cfg, chave, limite, janelaSeg) {
  const bucket = Math.floor(Date.now() / (janelaSeg * 1000));
  const chaveJanela = `${prefixoAmbiente()}rl:${chave}:${bucket}`;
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

// ---------- Push ----------
export async function salvarAssinaturaPush(cfg, { subscription, usuarioId, email, locais }) {
  const hash = hashEndpoint(subscription.endpoint);
  const existente = await lerJson(cfg, chavePush(hash));
  const registro = {
    endpoint: subscription.endpoint,
    subscription,
    usuarioId: usuarioId || existente?.usuarioId || null,
    email: email || existente?.email || null,
    locais: Array.isArray(locais) ? locais : [],
    ultimoAlertaEnviado: existente?.ultimoAlertaEnviado ?? null,
    ultimoAlertaLimiar: existente?.ultimoAlertaLimiar ?? null,
    criadoEm: existente?.criadoEm || new Date().toISOString(),
    atualizadoEm: new Date().toISOString(),
  };
  await kv(cfg, ['SET', chavePush(hash), JSON.stringify(registro)]);
  await kv(cfg, ['SADD', chavePushIndex(), hash]);
  if (registro.usuarioId) await kv(cfg, ['SADD', chavePushUsuario(registro.usuarioId), hash]);
  if (existente?.usuarioId && existente.usuarioId !== registro.usuarioId) {
    await kv(cfg, ['SREM', chavePushUsuario(existente.usuarioId), hash]);
  }
  return registro;
}

/** Produção: migra assinaturas legadas p/ não perder a janela de alerta. */
async function migrarPushLegado(cfg) {
  if (!ehProd()) return;
  const hashes = (await kv(cfg, ['SMEMBERS', legado.pushIndex])) || [];
  for (const hash of hashes) {
    const r = await lerJson(cfg, legado.push(hash));
    if (!r?.subscription?.endpoint) { await kv(cfg, ['SREM', legado.pushIndex, hash]); continue; }
    const hashReal = hashEndpoint(r.subscription.endpoint);
    if (!(await kv(cfg, ['GET', chavePush(hashReal)]))) {
      const dono = r.email ? await usuarioPorEmail(cfg, r.email) : null;
      await salvarAssinaturaPush(cfg, {
        subscription: r.subscription, usuarioId: dono?.id || null,
        email: r.email || null, locais: r.locais || [],
      });
      const migrado = await lerJson(cfg, chavePush(hashReal));
      if (migrado) {
        migrado.ultimoAlertaEnviado = r.ultimoAlertaEnviado ?? null;
        migrado.ultimoAlertaLimiar = r.ultimoAlertaLimiar ?? null;
        await kv(cfg, ['SET', chavePush(hashReal), JSON.stringify(migrado)]);
      }
    }
    await kv(cfg, ['DEL', legado.push(hash)]);
    await kv(cfg, ['SREM', legado.pushIndex, hash]);
    if (r.email) await kv(cfg, ['SREM', legado.pushUsuario(r.email), hash]);
  }
}

export async function listarAssinaturasPush(cfg) {
  await migrarPushLegado(cfg);
  const hashes = (await kv(cfg, ['SMEMBERS', chavePushIndex()])) || [];
  const registros = [];
  for (const hash of hashes) {
    const r = await lerJson(cfg, chavePush(hash));
    if (r?.subscription?.endpoint) registros.push(r);
    else await kv(cfg, ['SREM', chavePushIndex(), hash]);
  }
  return registros;
}

async function atualizarPush(cfg, endpoint, campo, valor) {
  const hash = hashEndpoint(endpoint);
  const r = await lerJson(cfg, chavePush(hash));
  if (!r) return;
  r[campo] = valor;
  await kv(cfg, ['SET', chavePush(hash), JSON.stringify(r)]);
}
export const atualizarEstadoAlerta = (cfg, endpoint, v) => atualizarPush(cfg, endpoint, 'ultimoAlertaEnviado', v);
export const atualizarEstadoAlertaLimiar = (cfg, endpoint, v) => atualizarPush(cfg, endpoint, 'ultimoAlertaLimiar', v);

export async function removerAssinaturaPush(cfg, endpoint, usuarioId = null) {
  const hash = hashEndpoint(endpoint);
  const r = usuarioId ? null : await lerJson(cfg, chavePush(hash));
  await kv(cfg, ['DEL', chavePush(hash)]);
  await kv(cfg, ['SREM', chavePushIndex(), hash]);
  const dono = usuarioId || r?.usuarioId;
  if (dono) await kv(cfg, ['SREM', chavePushUsuario(dono), hash]);
}

// ---------- Exclusão real (LGPD), por ID ----------
export async function apagarConta(cfg, usuarioId) {
  const registro = await usuarioPorId(cfg, usuarioId);
  const hashesSessao = (await kv(cfg, ['SMEMBERS', chaveSessoes(usuarioId)])) || [];
  for (const h of hashesSessao) await kv(cfg, ['DEL', chaveSessao(h)]);
  await kv(cfg, ['DEL', chaveSessoes(usuarioId)]);
  const hashesPush = (await kv(cfg, ['SMEMBERS', chavePushUsuario(usuarioId)])) || [];
  for (const h of hashesPush) {
    await kv(cfg, ['DEL', chavePush(h)]);
    await kv(cfg, ['SREM', chavePushIndex(), h]);
  }
  await kv(cfg, ['DEL', chavePushUsuario(usuarioId)]);
  await kv(cfg, ['DEL', chaveRotas(usuarioId)]);
  await kv(cfg, ['DEL', chavePerfil(usuarioId)]);
  if (registro?.email) {
    await kv(cfg, ['DEL', chaveIndiceEmail(registro.email)]);
    if (ehProd()) {
      await kv(cfg, ['DEL', legado.usuario(registro.email)]);
      await kv(cfg, ['DEL', legado.perfil(registro.email)]);
      await kv(cfg, ['DEL', legado.rotas(registro.email)]);
    }
  }
  if (registro?.google_sub) await kv(cfg, ['DEL', chaveIndiceGoogle(registro.google_sub)]);
  await kv(cfg, ['DEL', chaveUsuario(usuarioId)]);
}
