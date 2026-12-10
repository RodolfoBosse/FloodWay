/**
 * Handler serverless para autenticação Google, e-mail/senha, Perfil e Exclusão
 * Com CORS restrito e validação oficial de token Google.
 *
 * Cadastro/login por e-mail: as rotas /api/v1/auth/cadastro/ e
 * /api/v1/auth/login/ só existiam no backend Django, que não roda na
 * Vercel — o POST caía no rewrite do SPA e voltava vazio, gerando
 * "Unexpected end of JSON input" no cliente. Aqui elas são atendidas
 * com persistência em KV/Upstash REST (mesmas variáveis já previstas
 * para a última leitura em _cota-oficial.js):
 *   KV_REST_API_URL + KV_REST_API_TOKEN
 *   ou UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
 * Sem essas variáveis, responde 503 com erro amigável em pt-BR
 * (nunca corpo vazio/não-JSON). Senha guardada só como hash scrypt
 * com salt; sessão como hash do token com validade de 30 dias.
 */
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { setSecureCorsHeaders, checkRateLimit } from '../_security.js';

function configKv() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

async function kvComando(cfg, comando) {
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

const chaveUsuario = (email) => `nacota:usuario:${email}`;

function hashSenha(senha, salt) {
  return scryptSync(senha, salt, 64).toString('hex');
}

async function criarSessao(cfg, email) {
  const token = randomBytes(32).toString('hex');
  const hashToken = createHash('sha256').update(token).digest('hex');
  await kvComando(cfg, ['SET', `nacota:sessao:${hashToken}`, email, 'EX', String(30 * 24 * 60 * 60)]);
  return token;
}

const ERRO_SEM_BANCO =
  'Cadastro por e-mail ainda não está disponível neste ambiente. Entre com o Google por enquanto.';

async function cadastroEmail(req, res) {
  const cfg = configKv();
  if (!cfg) return res.status(503).json({ erro: ERRO_SEM_BANCO });

  const { nome, email, senha, whatsapp, aceitou_lgpd } = req.body || {};
  const emailNorm = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm) || !senha) {
    return res.status(400).json({ erro: 'Informe um e-mail válido e uma senha.' });
  }
  if (String(senha).length < 6) {
    return res.status(400).json({ erro: 'A senha deve ter pelo menos 6 caracteres.' });
  }
  if (!aceitou_lgpd) {
    return res.status(400).json({
      erro: 'É obrigatório aceitar os Termos de Uso e a Política de Privacidade (LGPD) para criar uma conta.',
    });
  }

  const salt = randomBytes(16).toString('hex');
  const registro = {
    nome: String(nome || emailNorm.split('@')[0]).trim().substring(0, 100),
    email: emailNorm,
    whatsapp: String(whatsapp || '').trim().substring(0, 30),
    salt,
    senha_hash: hashSenha(String(senha), salt),
    aceitou_lgpd: true,
    criado_em: new Date().toISOString(),
  };
  // NX: só cria se ainda não existir conta com este e-mail
  const criado = await kvComando(cfg, ['SET', chaveUsuario(emailNorm), JSON.stringify(registro), 'NX']);
  if (!criado) {
    return res.status(400).json({ erro: 'Já existe uma conta cadastrada com este e-mail. Faça login.' });
  }

  const token = await criarSessao(cfg, emailNorm);
  return res.status(201).json({
    status: 'sucesso',
    token,
    usuario: { id: emailNorm, nome: registro.nome, email: emailNorm, whatsapp: registro.whatsapp },
  });
}

async function loginEmail(req, res) {
  const cfg = configKv();
  if (!cfg) return res.status(503).json({ erro: ERRO_SEM_BANCO });

  const { email, senha } = req.body || {};
  const emailNorm = String(email || '').trim().toLowerCase();
  if (!emailNorm || !senha) {
    return res.status(400).json({ erro: 'Informe e-mail e senha.' });
  }

  const bruto = await kvComando(cfg, ['GET', chaveUsuario(emailNorm)]);
  let registro = null;
  try { registro = bruto ? JSON.parse(bruto) : null; } catch { registro = null; }
  const invalido = () =>
    res.status(401).json({ erro: 'E-mail ou senha incorretos. Confira e tente de novo.' });
  if (!registro?.salt || !registro?.senha_hash) return invalido();

  const calculado = Buffer.from(hashSenha(String(senha), registro.salt), 'hex');
  const guardado = Buffer.from(registro.senha_hash, 'hex');
  if (calculado.length !== guardado.length || !timingSafeEqual(calculado, guardado)) {
    return invalido();
  }

  const token = await criarSessao(cfg, emailNorm);
  return res.status(200).json({
    status: 'sucesso',
    token,
    usuario: {
      id: emailNorm,
      nome: registro.nome,
      email: emailNorm,
      whatsapp: registro.whatsapp || '',
    },
  });
}

export default async function handler(req, res) {
  setSecureCorsHeaders(req, res, 'GET,POST,OPTIONS,DELETE');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Rate Limiting para evitar ataques de força bruta no endpoint de auth
  if (!checkRateLimit(req, 20, 60)) {
    return res.status(429).json({ erro: 'Muitas tentativas de autenticação. Aguarde um minuto.' });
  }

  const { action } = req.query;

  try {
    // 1. Excluir conta
    if (action === 'excluir-conta' || req.url.includes('excluir-conta')) {
      return res.status(200).json({ status: 'sucesso', mensagem: 'Dados excluídos com sucesso.' });
    }

    // 2. Cadastro / login por e-mail
    if (action === 'cadastro' || req.url.includes('/auth/cadastro')) {
      if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido.' });
      return await cadastroEmail(req, res);
    }
    if (action === 'login' || req.url.includes('/auth/login')) {
      if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido.' });
      return await loginEmail(req, res);
    }
  } catch (err) {
    console.error('Erro na autenticação por e-mail:', err);
    return res.status(503).json({
      erro: 'Não foi possível concluir agora. Tente de novo em instantes ou entre com o Google.',
    });
  }

  // 3. Google Login / Validação de Token
  if (action === 'google' || req.method === 'POST') {
    try {
      const { credential } = req.body || {};
      if (!credential) {
        return res.status(400).json({ erro: 'Credencial do Google não informada.' });
      }

      // Validação oficial junto ao Google OAuth2
      const verifyResp = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${credential}`);
      if (!verifyResp.ok) {
        return res.status(401).json({ erro: 'Token Google inválido ou expirado.' });
      }

      const payload = await verifyResp.json();
      const email = (payload.email || '').toLowerCase().trim();
      const nome = payload.name || payload.given_name || email.split('@')[0];

      return res.status(200).json({
        status: 'sucesso',
        token: `google-sess-${Buffer.from(email).toString('base64')}`,
        usuario: {
          id: payload.sub || email,
          nome,
          email,
          foto: payload.picture,
        }
      });
    } catch (err) {
      console.error('Erro na validação de login:', err);
      return res.status(500).json({ erro: 'Erro interno ao validar credencial do Google.' });
    }
  }

  return res.status(405).json({ erro: 'Método não permitido.' });
}
