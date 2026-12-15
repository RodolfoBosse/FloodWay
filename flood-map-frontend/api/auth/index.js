/**
 * Autenticação Na Cota (Fatia 2): Google com aud/email_verified,
 * e-mail/senha (mínimo 8, hash scrypt), sessão aleatória no KV
 * (hash, 30 dias, revogável), rate limit persistente no KV e
 * exclusão real de conta (usuário, sessões, rotas, perfil, push).
 * Sem KV: 503 amigável, nunca sucesso fingido nem corpo vazio.
 */
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { setSecureCorsHeaders } from '../_security.js';
import {
  configKv, kv, chavePerfil, criarSessao, validarSessao, revogarSessao,
  rateLimitKv, ipDaRequisicao, lerJson, apagarConta, novoIdUsuario,
  gravarUsuario, usuarioPorId, usuarioPorEmail, usuarioPorGoogleSub,
  chaveIndiceEmail, recuperarPerfilCompleto,
} from '../_conta.js';

// Client ID público do Na Cota (o mesmo do cliente). aud precisa bater.
const GOOGLE_CLIENT_ID =
  process.env.GOOGLE_CLIENT_ID ||
  '805141222292-s107aoun4h2d5vgrl2381t1iseivj28v.apps.googleusercontent.com';

const ERRO_SEM_BANCO =
  'Conta ainda não está disponível neste ambiente. A consulta do nível e das rotas segue livre, sem cadastro.';

const emailValido = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const hashSenha = (senha, salt) => scryptSync(senha, salt, 64).toString('hex');

function usuarioPublico(registro, perfil) {
  const base = {
    id: registro.id,
    nome: registro.nome,
    email: registro.email,
    whatsapp: registro.whatsapp || '',
    foto: registro.foto || undefined,
  };
  if (perfil && typeof perfil === 'object') {
    for (const campo of ['residencia', 'pontosInteresse', 'faixaEtaria', 'genero', 'endereco', 'bairro', 'cota_terreno']) {
      if (perfil[campo] !== undefined) base[campo] = perfil[campo];
    }
  }
  return base;
}

async function responderComSessao(cfg, res, status, registro) {
  const token = await criarSessao(cfg, registro.id);
  const perfil = await recuperarPerfilCompleto(cfg, registro);
  return res.status(status).json({ status: 'sucesso', token, usuario: usuarioPublico(registro, perfil) });
}

async function cadastroEmail(cfg, req, res) {
  const ip = ipDaRequisicao(req);
  if (!(await rateLimitKv(cfg, `cadastro:${ip}`, 10, 3600))) {
    return res.status(429).json({ erro: 'Muitas tentativas de cadastro. Aguarde um pouco e tente de novo.' });
  }
  const { nome, email, senha, whatsapp, aceitou_lgpd } = req.body || {};
  const emailNorm = String(email || '').trim().toLowerCase();
  if (!emailValido(emailNorm) || !senha) {
    return res.status(400).json({ erro: 'Informe um e-mail válido e uma senha.' });
  }
  if (String(senha).length < 8) {
    return res.status(400).json({ erro: 'A senha deve ter pelo menos 8 caracteres.' });
  }
  if (!aceitou_lgpd) {
    return res.status(400).json({
      erro: 'É obrigatório aceitar os Termos de Uso e a Política de Privacidade (LGPD) para criar uma conta.',
    });
  }
  if (await usuarioPorEmail(cfg, emailNorm)) {
    return res.status(400).json({ erro: 'Já existe uma conta cadastrada com este e-mail. Faça login.' });
  }
  const salt = randomBytes(16).toString('hex');
  const registro = {
    id: novoIdUsuario(),
    nome: String(nome || emailNorm.split('@')[0]).trim().substring(0, 100),
    email: emailNorm,
    whatsapp: String(whatsapp || '').trim().substring(0, 30),
    provedor: 'email',
    salt,
    senha_hash: hashSenha(String(senha), salt),
    aceitou_lgpd: true,
    criado_em: new Date().toISOString(),
  };
  const reservado = await kv(cfg, ['SET', chaveIndiceEmail(emailNorm), registro.id, 'NX']);
  if (!reservado) {
    return res.status(400).json({ erro: 'Já existe uma conta cadastrada com este e-mail. Faça login.' });
  }
  await gravarUsuario(cfg, registro);
  return responderComSessao(cfg, res, 201, registro);
}

async function loginEmail(cfg, req, res) {
  const { email, senha } = req.body || {};
  const emailNorm = String(email || '').trim().toLowerCase();
  if (!emailNorm || !senha) return res.status(400).json({ erro: 'Informe e-mail e senha.' });

  const ip = ipDaRequisicao(req);
  if (!(await rateLimitKv(cfg, `login:${ip}:${emailNorm}`, 10, 900))) {
    return res.status(429).json({ erro: 'Muitas tentativas de login. Aguarde 15 minutos e tente de novo.' });
  }
  const registro = await usuarioPorEmail(cfg, emailNorm);
  const invalido = () =>
    res.status(401).json({ erro: 'E-mail ou senha incorretos. Confira e tente de novo.' });
  if (!registro?.salt || !registro?.senha_hash) return invalido();

  const calculado = Buffer.from(hashSenha(String(senha), registro.salt), 'hex');
  const guardado = Buffer.from(registro.senha_hash, 'hex');
  if (calculado.length !== guardado.length || !timingSafeEqual(calculado, guardado)) {
    return invalido();
  }
  return responderComSessao(cfg, res, 200, registro);
}

async function loginGoogle(cfg, req, res) {
  const ip = ipDaRequisicao(req);
  if (!(await rateLimitKv(cfg, `google:${ip}`, 30, 900))) {
    return res.status(429).json({ erro: 'Muitas tentativas de login. Aguarde um pouco e tente de novo.' });
  }
  const { credential } = req.body || {};
  if (!credential) return res.status(400).json({ erro: 'Credencial do Google não informada.' });

  const verifyResp = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
    { signal: AbortSignal.timeout(8000) },
  );
  if (!verifyResp.ok) return res.status(401).json({ erro: 'Token Google inválido ou expirado.' });
  const payload = await verifyResp.json();

  // aud: token precisa ter sido emitido PARA o Na Cota, não outro app.
  // email_verified: só e-mail confirmado pelo Google vira conta.
  const emailVerificado = payload.email_verified === true || payload.email_verified === 'true';
  const emissorOk = ['accounts.google.com', 'https://accounts.google.com'].includes(payload.iss);
  const naoExpirou = Number(payload.exp) * 1000 > Date.now();
  const email = String(payload.email || '').toLowerCase().trim();
  if (payload.aud !== GOOGLE_CLIENT_ID || !emailVerificado || !emissorOk || !naoExpirou || !emailValido(email)) {
    return res.status(401).json({ erro: 'Token Google inválido para este aplicativo.' });
  }

  // Identidade pelo sub do Google; e-mail é atributo. Nome/foto
  // sincronizam do Google a cada login (servidor manda).
  let registro = (await usuarioPorGoogleSub(cfg, payload.sub)) || (await usuarioPorEmail(cfg, email));
  if (!registro) {
    registro = {
      id: novoIdUsuario(),
      nome: String(payload.name || payload.given_name || email.split('@')[0]).substring(0, 100),
      email,
      whatsapp: '',
      foto: payload.picture || '',
      provedor: 'google',
      google_sub: payload.sub || '',
      aceitou_lgpd: true,
      criado_em: new Date().toISOString(),
    };
  } else {
    if (payload.name) registro.nome = String(payload.name).substring(0, 100);
    if (payload.picture) registro.foto = payload.picture;
    registro.email = email;
    if (payload.sub) registro.google_sub = payload.sub;
  }
  await gravarUsuario(cfg, registro);
  return responderComSessao(cfg, res, 200, registro);
}

export default async function handler(req, res) {
  setSecureCorsHeaders(req, res, 'GET,POST,OPTIONS,DELETE');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const cfg = configKv();
  if (!cfg) return res.status(503).json({ erro: ERRO_SEM_BANCO });

  const { action } = req.query;
  try {
    if (action === 'cadastro' || req.url.includes('/auth/cadastro')) {
      if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido.' });
      return await cadastroEmail(cfg, req, res);
    }
    if (action === 'login' || req.url.includes('/auth/login')) {
      if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido.' });
      return await loginEmail(cfg, req, res);
    }
    if (action === 'google' || req.url.includes('/auth/google')) {
      if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido.' });
      return await loginGoogle(cfg, req, res);
    }
    if (action === 'me' || req.url.includes('/auth/me')) {
      const usuarioId = await validarSessao(cfg, req);
      if (!usuarioId) return res.status(401).json({ erro: 'Sessão inválida ou expirada. Entre de novo.' });
      const registro = await usuarioPorId(cfg, usuarioId);
      if (!registro) return res.status(401).json({ erro: 'Sessão inválida ou expirada. Entre de novo.' });
      const perfil = await recuperarPerfilCompleto(cfg, registro);
      return res.status(200).json({ status: 'sucesso', usuario: usuarioPublico(registro, perfil) });
    }
    if (action === 'logout' || req.url.includes('/auth/logout')) {
      await revogarSessao(cfg, req);
      return res.status(200).json({ status: 'sucesso', mensagem: 'Sessão encerrada.' });
    }
    if (action === 'excluir-conta' || req.url.includes('excluir-conta')) {
      const usuarioId = await validarSessao(cfg, req);
      if (!usuarioId) return res.status(401).json({ erro: 'Entre na sua conta para excluir os dados.' });
      await apagarConta(cfg, usuarioId);
      return res.status(200).json({
        status: 'sucesso',
        mensagem: 'Conta e dados associados excluídos definitivamente.',
      });
    }
  } catch (err) {
    console.error('Erro na autenticação:', err?.message);
    return res.status(503).json({ erro: 'Não foi possível concluir agora. Tente de novo em instantes.' });
  }
  return res.status(405).json({ erro: 'Método não permitido.' });
}
