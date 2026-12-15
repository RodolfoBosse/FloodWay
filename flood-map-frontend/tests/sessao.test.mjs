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

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
