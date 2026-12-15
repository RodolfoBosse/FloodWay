/**
 * Testes da sessão local honesta (caso 2026-12-15: tela logada pelo
 * cache, servidor 401 ao ativar alertas).
 * Rodar: node tests/sessao.test.mjs
 */
const { decidirSincronizacaoSessao, usuarioCacheValido, limparSessaoLocal, motivoAuthAposFalhaPush } =
  await import('../src/services/sessao.js');

let passou = 0, falhou = 0;
const ok = (nome, cond) => { cond ? passou++ : falhou++; console.log(`${cond ? 'ok' : 'FALHOU'} - ${nome}`); };

ok('/me 200: sessão válida', decidirSincronizacaoSessao(200) === 'valida');
ok('/me 401: sessão expirada (limpa e reloga)', decidirSincronizacaoSessao(401) === 'expirada');
ok('/me 403: sessão expirada', decidirSincronizacaoSessao(403) === 'expirada');
ok('/me 503: indisponível, não desloga', decidirSincronizacaoSessao(503) === 'indisponivel');
ok('sem resposta (rede): indisponível, não desloga', decidirSincronizacaoSessao(null) === 'indisponivel');
ok('status 0 (offline): indisponível', decidirSincronizacaoSessao(0) === 'indisponivel');

ok('cache com token: válido para exibir', usuarioCacheValido({ email: 'a@b.c' }, 'tok') === true);
ok('cache sem token: não é login', usuarioCacheValido({ email: 'a@b.c' }, null) === false);
ok('token sem cache: não exibe usuário', usuarioCacheValido(null, 'tok') === false);
ok('nada: não exibe usuário', usuarioCacheValido(null, '') === false);

{
  const dados = new Map([
    ['sentinela_token', 'token-velho'],
    ['usuario_sentinela', '{"email":"a@b.c"}'],
    ['dados_perfil_a@b.c', '{"residencia":{}}'],
  ]);
  const storage = { removeItem: (k) => dados.delete(k) };
  limparSessaoLocal(storage);
  ok('limpeza remove token velho', !dados.has('sentinela_token'));
  ok('limpeza remove cache de usuário', !dados.has('usuario_sentinela'));
  ok('limpeza preserva casa/pontos para o relogin', dados.has('dados_perfil_a@b.c'));
}

ok('push sem-sessao: reabre login como sessão expirada',
  motivoAuthAposFalhaPush({ ok: false, motivo: 'sem-sessao' }) === 'sessao-expirada');
ok('push ok: não reabre login', motivoAuthAposFalhaPush({ ok: true, motivo: 'registrado' }) === null);
ok('push outro erro: não reabre login',
  motivoAuthAposFalhaPush({ ok: false, motivo: 'servidor-erro' }) === null);
ok('registro nulo: não quebra', motivoAuthAposFalhaPush(null) === null);

// Caso 2026-12-15 (segunda parte): VITE_API_URL apontava o login para o
// Django antigo (floodway.onrender.com); o token de lá não existe no KV
// que valida o push, então ativar alertas era 401 eterno, relogin ou não.
const { resolverApiBase } = await import('../src/services/config.js');
ok('produção ignora VITE_API_URL externa: API é a mesma origem',
  resolverApiBase('https://floodway.onrender.com', 'flood-way.vercel.app') === '');
ok('preview ignora VITE_API_URL externa',
  resolverApiBase('https://floodway.onrender.com', 'flood-way-git-develop-rodolfobosses-projects.vercel.app') === '');
ok('produção sem env: mesma origem',
  resolverApiBase(undefined, 'flood-way.vercel.app') === '');
ok('localhost respeita VITE_API_URL (dev contra Django local)',
  resolverApiBase('http://localhost:8000/', 'localhost') === 'http://localhost:8000');
ok('localhost sem env: Django local padrão',
  resolverApiBase(undefined, 'localhost') === 'http://localhost:8000');
ok('127.0.0.1 é local',
  resolverApiBase(undefined, '127.0.0.1') === 'http://localhost:8000');

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
