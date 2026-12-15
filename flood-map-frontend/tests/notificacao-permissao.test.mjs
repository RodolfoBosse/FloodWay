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

// Redação definitiva pós-24h: nenhum texto pode voltar a dizer que o
// alerta está "em preparação" (push provado em produção em 15/12/2026).
{
  const { readFileSync } = await import('node:fs');
  const arquivos = [
    '../src/App.jsx',
    '../src/components/MapaInterativo.jsx',
    '../src/components/mobile/AuthLGPDModal.jsx',
    '../src/components/mobile/PerfilLGPDModal.jsx',
    '../src/components/mobile/MetricsBottomSheet.jsx',
    '../src/components/pages/PortalEditorialPage.jsx',
  ];
  const textos = arquivos.map((a) => readFileSync(new URL(a, import.meta.url), 'utf8'));
  ok('redação: nenhum "em preparação" nos textos de alerta',
    textos.every((t) => !t.includes('em preparação') && !t.includes('ainda não avisa')));
  ok('redação: ativação declara troca de situação e saída das cotas',
    textos[0].includes('Atenção (15 m), Alerta (17 m), Inundação (19 m) e ao sair dessas cotas'));
  ok('redação: privacidade declara dependência da leitura oficial e da permissão',
    textos[2].includes('depende da leitura oficial da ANA/SGB e da permissão de notificações'));
}

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
