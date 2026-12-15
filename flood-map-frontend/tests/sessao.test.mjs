/**
 * Testes da sessão local honesta (caso 2026-12-15: tela logada pelo
 * cache, servidor 401 ao ativar alertas).
 * Rodar: node tests/sessao.test.mjs
 */
const { decidirSincronizacaoSessao, usuarioCacheValido, limparSessaoLocal, motivoAuthAposFalhaPush, mesclarResiduoLocal } =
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
  // Logout/401 NÃO apaga resíduo: pontos antigos só existiam ali
  // (perda real 2026-12-15). Resgate acontece no relogin da conta.
  const dados = new Map([
    ['sentinela_token', 'token-velho'],
    ['usuario_sentinela', '{"email":"a@b.c"}'],
    ['dados_perfil_a@b.c', '{"residencia":{}}'],
    ['dados_perfil_outra@b.c', '{"residencia":{}}'],
    ['rotas_a@b.c', '[]'],
    ['cookie_consent', 'aceito'],
  ]);
  const storage = {
    removeItem: (k) => dados.delete(k),
    key: (i) => [...dados.keys()][i] ?? null,
    get length() { return dados.size; },
  };
  limparSessaoLocal(storage);
  ok('limpeza remove token velho', !dados.has('sentinela_token'));
  ok('limpeza remove cache de usuário', !dados.has('usuario_sentinela'));
  ok('logout preserva resíduo dados_perfil_* p/ resgate',
    dados.has('dados_perfil_a@b.c') && dados.has('dados_perfil_outra@b.c'));
  ok('logout preserva resíduo rotas_*', dados.has('rotas_a@b.c'));
  limparSessaoLocal(storage, { apagarResiduo: true });
  ok('exclusão de conta apaga resíduo', !dados.has('dados_perfil_a@b.c') && !dados.has('rotas_a@b.c'));
  ok('limpeza preserva chave que não é da sessão', dados.has('cookie_consent'));
}

{
  // Storage sem enumeração (key/length): token/cache ainda saem, sem quebrar.
  const dados = new Map([
    ['sentinela_token', 'token-velho'],
    ['usuario_sentinela', '{"email":"a@b.c"}'],
  ]);
  limparSessaoLocal({ removeItem: (k) => dados.delete(k) });
  ok('sem enumeração: remove token e cache sem quebrar', dados.size === 0);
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
// Django aposentado: nem localhost desvia para outro backend.
ok('localhost ignora VITE_API_URL: mesma origem também em dev',
  resolverApiBase('http://localhost:8000/', 'localhost') === '');
ok('localhost sem env: mesma origem (sem Django na 8000)',
  resolverApiBase(undefined, 'localhost') === '');
ok('127.0.0.1: mesma origem',
  resolverApiBase('https://floodway.onrender.com', '127.0.0.1') === '');
ok('sem hostname: mesma origem',
  resolverApiBase('https://floodway.onrender.com', undefined) === '');

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);

// Resgate: união servidor+aparelho, sem duplicar, sinaliza salvar
{
  const servidor = { email:'a@b.c', residencia:{endereco:'Casa'}, pontosInteresse:[{nome:'Escola',endereco:'Rua 1'}] };
  const local = { residencia:{endereco:'Outra'}, pontosInteresse:[{nome:'Escola',endereco:'Rua 1'},{nome:'Trabalho',endereco:'Rua 2'}] };
  const r = mesclarResiduoLocal(servidor, local);
  ok('resgate une pontos sem duplicar', r.usuario.pontosInteresse.length===2);
  ok('resgate: residência do servidor vence', r.usuario.residencia.endereco==='Casa');
  ok('resgate sinaliza precisaSalvar', r.precisaSalvar===true);
  const r2 = mesclarResiduoLocal({email:'a@b.c',pontosInteresse:[]},{residencia:{endereco:'Casa'},pontosInteresse:[]});
  ok('resgate traz residência só do aparelho', r2.usuario.residencia.endereco==='Casa' && r2.precisaSalvar);
  ok('sem resíduo não quebra', mesclarResiduoLocal(servidor,null).precisaSalvar===false);
}
