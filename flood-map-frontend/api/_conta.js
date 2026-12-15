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


const chaveLocal = (l) => `${String(l?.nome||'').trim().toLowerCase()}|${String(l?.endereco||'').trim().toLowerCase()}`;
/** União de pontos por nome+endereço (nunca descarta lugar salvo). */
export function unirPontos(a=[], b=[]) {
  const vistos=new Set(); const saida=[];
  for (const l of [...(Array.isArray(a)?a:[]), ...(Array.isArray(b)?b:[])]) {
    if (!l || typeof l!=='object' || !(l.nome||l.endereco)) continue;
    const k=chaveLocal(l); if (vistos.has(k)) continue; vistos.add(k); saida.push(l);
  }
  return saida.slice(0,20);
}
/** Mescla perfil legado/recuperado no atual sem apagar o que já existe. */
export function mesclarPerfil(atual={}, extra={}) {
  if (!extra || typeof extra!=='object') return atual||{};
  const base={...(extra||{}), ...(atual||{})};
  if (!base.residencia && extra.residencia) base.residencia=extra.residencia;
  base.pontosInteresse=unirPontos(atual?.pontosInteresse, extra.pontosInteresse);
  if (!base.pontosInteresse.length) delete base.pontosInteresse;
  return base;
}

/** Migra registro legado (por e-mail) para ID, copiando perfil/rotas. Só prod. */
async function migrarLegado(cfg, email) {
  if (!ehProd() || !email) return null;
  const antigo = await lerJson(cfg, legado.usuario(email));
  if (!antigo) return null;
  const registro = { ...antigo, id: antigo.id?.startsWith('usr_') ? antigo.id : novoIdUsuario(), email };
  await gravarUsuario(cfg, registro);
  await recuperarLegadoPerfilRotas(cfg, registro.id, email);
  await kv(cfg, ['DEL', legado.usuario(email)]);
  return registro;
}


/** Legado perfil/rotas ainda presente (migração interrompida ou índice
 * criado antes): mescla no ID e só então apaga o legado. Só prod. */
export async function recuperarLegadoPerfilRotas(cfg, id, email) {
  if (!ehProd() || !id || !email) return null;
  let perfil = await lerJson(cfg, chavePerfil(id));
  const perfilLegado = await lerJson(cfg, legado.perfil(email));
  if (perfilLegado) {
    perfil = mesclarPerfil(perfil || {}, perfilLegado);
    await kv(cfg, ['SET', chavePerfil(id), JSON.stringify(perfil)]);
    await kv(cfg, ['DEL', legado.perfil(email)]);
  }
  const rotasLegado = await lerJson(cfg, legado.rotas(email));
  if (Array.isArray(rotasLegado) && rotasLegado.length) {
    const atuais = (await lerJson(cfg, chaveRotas(id))) || [];
    const ids = new Set(atuais.map((r)=>String(r.id)));
    const unidas = [...atuais, ...rotasLegado.filter((r)=>!ids.has(String(r.id)))].slice(0,100);
    await kv(cfg, ['SET', chaveRotas(id), JSON.stringify(unidas)]);
    await kv(cfg, ['DEL', legado.rotas(email)]);
  }
  return perfil;
}

/** Recupera lugares salvos de onde eles realmente estavam:
 * 1) perfil legado por e-mail; 2) locais gravados na assinatura push
 * (ativar alertas enviava residência+pontos com nome/endereço/cota).
 * Pontos de interesse nunca foram salvos no servidor pelo app antigo
 * (só localStorage) — o push é a cópia server-side que restou.
 * Persiste o recuperado no perfil do ID. Sem inventar: coords null. */
export async function recuperarPerfilCompleto(cfg, registro) {
  if (!registro?.id) return null;
  let perfil = await recuperarLegadoPerfilRotas(cfg, registro.id, registro.email);
  if (!perfil) perfil = await lerJson(cfg, chavePerfil(registro.id));
  perfil = perfil || {};
  // Sem retorno cedo: push pode ter ponto que o perfil não tem.
  await migrarPushLegado(cfg);
  const hashes = new Set((await kv(cfg, ['SMEMBERS', chavePushUsuario(registro.id)])) || []);
  if (!hashes.size) {
    for (const h of (await kv(cfg, ['SMEMBERS', chavePushIndex()])) || []) hashes.add(h);
  }
  const locais=[];
  for (const h of hashes) {
    const r = await lerJson(cfg, chavePush(h));
    if (!r) continue;
    if (r.usuarioId && r.usuarioId !== registro.id) continue;
    if (!r.usuarioId && r.email && registro.email && r.email !== registro.email) continue;
    if (Array.isArray(r.locais)) locais.push(...r.locais);
  }
  if (!locais.length) return perfil;
  const dePush = {
    residencia: locais.filter((l)=>l.tipo==='residencia').map((l)=>({nome:l.nome||'Residência Principal',endereco:l.endereco||'',cota:l.cota??null,coords:null,recuperado_de:'alerta-push'}))[0],
    pontosInteresse: locais.filter((l)=>l.tipo!=='residencia').map((l)=>({nome:l.nome||'',endereco:l.endereco||'',cota:l.cota??null,coords:null,recuperado_de:'alerta-push'})),
  };
  const mesclado = mesclarPerfil(perfil, dePush);
  if (JSON.stringify(mesclado) !== JSON.stringify(perfil)) {
    await kv(cfg, ['SET', chavePerfil(registro.id), JSON.stringify(mesclado)]);
  }
  return mesclado;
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
