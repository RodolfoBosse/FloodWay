/**
 * Testes da permissão de notificação (prompt leve do Chrome Android).
 * Rodar: node tests/notificacao-permissao.test.mjs
 */
const { mensagemPermissao, decidirAcaoPermissao, observarConcessaoNotificacao } =
  await import('../src/services/notificationService.js');

let passou = 0, falhou = 0;
const ok = (nome, cond) => { cond ? passou++ : falhou++; console.log(`${cond ? 'ok' : 'FALHOU'} - ${nome}`); };

ok('granted: sem mensagem de erro', mensagemPermissao('granted') === null);
ok('granted: ação registrar', decidirAcaoPermissao('granted') === 'registrar');
ok('default: ação observar-e-orientar', decidirAcaoPermissao('default') === 'observar-e-orientar');
ok('default: mensagem manda ao Inscreva-se dos controles do site',
  mensagemPermissao('default').includes('Inscreva-se') && mensagemPermissao('default').includes('Permissões'));
ok('default: mensagem promete conclusão automática',
  mensagemPermissao('default').includes('conclui a ativação sozinho'));
ok('denied: ação orientar-desbloqueio', decidirAcaoPermissao('denied') === 'orientar-desbloqueio');
ok('denied: mensagem de bloqueio', mensagemPermissao('denied').includes('bloqueadas'));
ok('unsupported: ação orientar-navegador', decidirAcaoPermissao('unsupported') === 'orientar-navegador');
ok('unsupported: mensagem de suporte', mensagemPermissao('unsupported').includes('não suporta'));

// Observador: concessão posterior via controles do site chama uma vez só.
function fakePermissions(estadoInicial) {
  const ouvintes = new Set();
  const status = {
    state: estadoInicial,
    addEventListener: (ev, fn) => { if (ev === 'change') ouvintes.add(fn); },
    removeEventListener: (ev, fn) => { ouvintes.delete(fn); },
    disparar: () => ouvintes.forEach((fn) => fn()),
  };
  return { status, api: { query: async () => status } };
}

{
  const { status, api } = fakePermissions('prompt');
  let chamadas = 0;
  const limpar = await observarConcessaoNotificacao(() => { chamadas++; }, api);
  status.disparar();
  ok('observador: prompt não chama', chamadas === 0);
  status.state = 'granted';
  status.disparar();
  ok('observador: granted chama', chamadas === 1);
  status.disparar();
  ok('observador: granted repetido não chama de novo', chamadas === 1);
  limpar();
}

{
  const { status, api } = fakePermissions('denied');
  let chamadas = 0;
  await observarConcessaoNotificacao(() => { chamadas++; }, api);
  status.disparar();
  ok('observador: denied não chama', chamadas === 0);
}

{
  let chamadas = 0;
  const limpar = await observarConcessaoNotificacao(() => { chamadas++; }, null);
  ok('observador: sem Permissions API não quebra', typeof limpar === 'function' && chamadas === 0);
  limpar();
}

{
  const apiQuebrada = { query: async () => { throw new Error('sem suporte'); } };
  const limpar = await observarConcessaoNotificacao(() => {}, apiQuebrada);
  ok('observador: query que rejeita não quebra', typeof limpar === 'function');
  limpar();
}

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
