/**
 * Testes Fatias 2 e 3 com KV fake local (sem rede, sem credenciais).
 * Rodar: node tests/conta-alertas.test.mjs
 */
process.env.KV_REST_API_URL = 'https://kv-fake.local';
process.env.NACOTA_AMBIENTE = 'prod';
process.env.KV_REST_API_TOKEN = 'fake';
process.env.CRON_SECRET = 'segredo-teste';
process.env.VAPID_PUBLIC_KEY = 'BPublicaFake';
process.env.VAPID_PRIVATE_KEY = 'privada-fake';

const store = new Map(); // chave -> valor | Set
let googlePayload = null;

global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith('https://oauth2.googleapis.com/tokeninfo')) {
    return { ok: !!googlePayload, status: googlePayload ? 200 : 400, json: async () => googlePayload };
  }
  if (u.startsWith('https://kv-fake.local')) {
    const [cmd, chave, ...args] = JSON.parse(opts.body);
    let result = null;
    if (cmd === 'GET') result = store.get(chave) ?? null;
    else if (cmd === 'SET') {
      if (args.includes('NX') && store.has(chave)) result = null;
      else { store.set(chave, args[0]); result = 'OK'; }
    } else if (cmd === 'DEL') result = store.delete(chave) ? 1 : 0;
    else if (cmd === 'SADD') {
      if (!store.has(chave)) store.set(chave, new Set());
      const antes = store.get(chave).size; store.get(chave).add(args[0]);
      result = store.get(chave).size - antes;
    } else if (cmd === 'SREM') result = store.get(chave)?.delete(args[0]) ? 1 : 0;
    else if (cmd === 'SMEMBERS') result = [...(store.get(chave) || [])];
    else if (cmd === 'INCR') { const v = Number(store.get(chave) || 0) + 1; store.set(chave, String(v)); result = v; }
    else if (cmd === 'EXPIRE') result = 1;
    return { ok: true, status: 200, json: async () => ({ result }) };
  }
  throw new Error('fetch inesperado: ' + u);
};

const auth = (await import('../api/auth/index.js')).default;
const rotas = (await import('../api/rotas.js')).default;
const perfil = (await import('../api/perfil.js')).default;
const inscrever = (await import('../api/notificacoes/inscrever.js')).default;

let passou = 0, falhou = 0;
const ok = (nome, cond) => { cond ? passou++ : falhou++; console.log(`${cond ? 'ok' : 'FALHOU'} - ${nome}`); };

function mockRes() {
  return {
    statusCode: 0, body: null, headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    end() { return this; },
  };
}
const req = (method, action, body = {}, token = '', query = {}) => ({
  method, body, query: { action, ...query }, url: `/api/${action}`,
  headers: { origin: 'https://flood-way.vercel.app', 'x-forwarded-for': '1.2.3.4', ...(token ? { authorization: `Token ${token}` } : {}) },
});

// Cadastro: senha curta recusada, válida cria sessão
let r = mockRes(); await auth(req('POST', 'cadastro', { nome: 'A', email: 'a@ex.com', senha: 'curta12', aceitou_lgpd: true }), r);
ok('senha < 8 recusada', r.statusCode === 400);
r = mockRes(); await auth(req('POST', 'cadastro', { nome: 'A', email: 'a@ex.com', senha: 'senha-longa-1', aceitou_lgpd: true }), r);
ok('cadastro A 201 com token', r.statusCode === 201 && !!r.body.token);
const tokenA = r.body.token;
r = mockRes(); await auth(req('POST', 'cadastro', { nome: 'B', email: 'b@ex.com', senha: 'senha-longa-2', aceitou_lgpd: true }), r);
const tokenB = r.body.token;
ok('cadastro B 201', r.statusCode === 201);

// Login errado / certo
r = mockRes(); await auth(req('POST', 'login', { email: 'a@ex.com', senha: 'errada-123' }), r);
ok('login senha errada 401', r.statusCode === 401);
r = mockRes(); await auth(req('POST', 'login', { email: 'a@ex.com', senha: 'senha-longa-1' }), r);
ok('login certo 200', r.statusCode === 200 && !!r.body.token);

// Google: aud errada e email não verificado recusados; correto aceito
const base = { iss: 'https://accounts.google.com', exp: Math.floor(Date.now() / 1000) + 3600, email: 'g@ex.com', name: 'G', sub: '123' };
googlePayload = { ...base, aud: 'outro-app', email_verified: 'true' };
r = mockRes(); await auth(req('POST', 'google', { credential: 'x' }), r);
ok('google aud de outro app recusado', r.statusCode === 401);
googlePayload = { ...base, aud: '805141222292-s107aoun4h2d5vgrl2381t1iseivj28v.apps.googleusercontent.com', email_verified: 'false' };
r = mockRes(); await auth(req('POST', 'google', { credential: 'x' }), r);
ok('google email não verificado recusado', r.statusCode === 401);
googlePayload = { ...base, aud: '805141222292-s107aoun4h2d5vgrl2381t1iseivj28v.apps.googleusercontent.com', email_verified: 'true' };
r = mockRes(); await auth(req('POST', 'google', { credential: 'x' }), r);
ok('google válido cria sessão KV', r.statusCode === 200 && !!r.body.token && r.body.usuario.email === 'g@ex.com');

// Rotas: sem token 401; A salva, B não vê nem exclui
r = mockRes(); await rotas(req('GET', 'listar'), r);
ok('rotas sem sessão 401', r.statusCode === 401);
r = mockRes(); await rotas(req('POST', 'salvar', { email: 'b@ex.com', nome: 'Casa', origem_nome: 'X', destino_nome: 'Y' }, tokenA), r);
ok('A salva rota (dono da sessão, ignora email do cliente)', r.statusCode === 201);
const rotaId = r.body.rota.id;
r = mockRes(); await rotas(req('GET', 'listar', {}, tokenB), r);
ok('B não lista rota de A', r.statusCode === 200 && r.body.rotas.length === 0);
r = mockRes(); await rotas(req('POST', 'excluir', { id: rotaId }, tokenB), r);
ok('B não exclui rota de A (404)', r.statusCode === 404);
r = mockRes(); await rotas(req('GET', 'listar', {}, tokenA), r);
ok('rota de A persiste', r.body.rotas.length === 1 && r.body.rotas[0].id === rotaId);

// Perfil: sem cota = null, persiste
r = mockRes(); await perfil(req('POST', '', { endereco_completo: 'Rua X, 1', bairro: 'Centro' }, tokenA), r);
ok('perfil sem cota retorna null', r.statusCode === 200 && r.body.perfil.cota_terreno === null);
r = mockRes(); await perfil(req('GET', '', {}, tokenA), r);
ok('perfil persiste no KV', r.body.perfil.endereco === 'Rua X, 1');

// Push: sem sessão 401; com sessão grava no KV; local sem cota descartado
const sub = { endpoint: 'https://push.ex.com/abc', keys: { p256dh: 'k', auth: 'a' } };
r = mockRes(); await inscrever(req('GET', ''), r);
ok('GET inscrição devolve chave VAPID configurada', r.statusCode === 200 && r.body.configurado === true && !!r.body.publicKey);
r = mockRes(); await inscrever(req('POST', '', { subscription: sub, locais: [{ nome: 'Casa', cota: 18 }] }), r);
ok('push sem sessão 401', r.statusCode === 401);
r = mockRes(); await inscrever(req('POST', '', { subscription: sub, locais: [{ nome: 'Casa', cota: 18 }, { nome: 'Sem cota', cota: null }] }, tokenA), r);
ok('push com sessão grava', r.statusCode === 200);
const { listarAssinaturasPush, configKv } = await import('../api/_conta.js');
const subs = await listarAssinaturasPush(configKv());
ok('assinatura no KV vinculada a A, só local com cota', subs.length === 1 && subs[0].usuarioId?.startsWith('usr_') && subs[0].locais.length === 1);

// Rate limit de login: 10 tentativas/15min por IP+e-mail
let bloqueou = false;
for (let i = 0; i < 12; i++) {
  r = mockRes(); await auth(req('POST', 'login', { email: 'a@ex.com', senha: 'errada-123' }), r);
  if (r.statusCode === 429) bloqueou = true;
}
ok('rate limit de login no KV bloqueia força bruta', bloqueou);

// Exclusão real: some usuário, sessão, rotas, perfil e push
r = mockRes(); await auth(req('POST', 'excluir-conta', {}, tokenA), r);
ok('exclusão de A 200', r.statusCode === 200);
ok('usuário A removido do KV', ![...store.keys()].some(k=>k.includes(':usuario:')&&JSON.parse(store.get(k)||'{}').email==='a@ex.com'));
ok('rotas/perfil de A removidos', ![...store.keys()].some(k=>k.includes(':rotas:usr_')||k.includes(':perfil:usr_')));
const subsDepois = await listarAssinaturasPush(configKv());
ok('push de A removido', subsDepois.length === 0);
r = mockRes(); await auth(req('GET', 'me', {}, tokenA), r);
ok('sessão de A revogada', r.statusCode === 401);
r = mockRes(); await auth(req('POST', 'login', { email: 'a@ex.com', senha: 'senha-longa-1' }), r);
ok('login de A após exclusão falha', r.statusCode === 401 || r.statusCode === 429);

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
