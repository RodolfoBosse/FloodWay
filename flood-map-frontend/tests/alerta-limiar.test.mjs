import assert from 'node:assert';
import { avaliarAlertaLimiar, limiarAtingido, textoAlertaLimiar, HISTERESE_M } from '../api/_alerta-limiar.js';

let n = 0; const t = (nome, fn) => { fn(); n++; console.log('ok', nome); };

t('abaixo de 15 sem estado anterior nao alerta', () => {
  assert.equal(limiarAtingido(14.99), null);
  const a = avaliarAlertaLimiar(14.99, null);
  assert.equal(a.disparar, false); assert.equal(a.novoEstado, null);
});
t('caso 15/12: 15.01 sem alerta previo dispara Atencao (subida)', () => {
  const a = avaliarAlertaLimiar(15.01, null);
  assert.equal(a.disparar, true); assert.equal(a.novoEstado, 'atencao-15'); assert.equal(a.direcao, 'subida');
});
t('dedup: mesmo estado nao repete', () => {
  assert.equal(avaliarAlertaLimiar(15.40, 'atencao-15').disparar, false);
  assert.equal(avaliarAlertaLimiar(16.99, 'atencao-15').disparar, false);
});
t('subida 15->17 dispara de novo', () => {
  const a = avaliarAlertaLimiar(17.02, 'atencao-15');
  assert.equal(a.disparar, true); assert.equal(a.novoEstado, 'alerta-17'); assert.equal(a.direcao, 'subida');
});
t('descida 17->15 notifica saida de Alerta', () => {
  const a = avaliarAlertaLimiar(15.50, 'alerta-17');
  assert.equal(a.disparar, true); assert.equal(a.novoEstado, 'atencao-15'); assert.equal(a.direcao, 'descida');
});
t('descida 15->Normal notifica saida de Atencao', () => {
  const a = avaliarAlertaLimiar(14.80, 'atencao-15');
  assert.equal(a.disparar, true); assert.equal(a.novoEstado, null); assert.equal(a.direcao, 'descida');
});
t('descida 19->17 notifica saida de Inundacao', () => {
  const a = avaliarAlertaLimiar(18.50, 'inundacao-19');
  assert.equal(a.disparar, true); assert.equal(a.novoEstado, 'alerta-17'); assert.equal(a.direcao, 'descida');
});
t('queda direta 19->Normal notifica uma vez', () => {
  const a = avaliarAlertaLimiar(14.50, 'inundacao-19');
  assert.equal(a.disparar, true); assert.equal(a.novoEstado, null);
});
t('histerese: 14.95 vindo de Atencao nao sai nem notifica', () => {
  assert.equal(HISTERESE_M, 0.10);
  const a = avaliarAlertaLimiar(14.95, 'atencao-15');
  assert.equal(a.disparar, false); assert.equal(a.novoEstado, 'atencao-15');
  assert.equal(avaliarAlertaLimiar(14.90, 'atencao-15').disparar, false);
  assert.equal(avaliarAlertaLimiar(14.89, 'atencao-15').disparar, true);
});
t('histerese nao oscila na borda 15', () => {
  let estado = null; let pushes = 0;
  for (const nivel of [14.98, 15.02, 14.97, 15.03, 14.99, 15.01, 14.96]) {
    const a = avaliarAlertaLimiar(nivel, estado);
    if (a.disparar) pushes++;
    estado = a.novoEstado;
  }
  assert.equal(pushes, 1);
});
t('histerese nas bordas 17 e 19', () => {
  assert.equal(avaliarAlertaLimiar(16.95, 'alerta-17').disparar, false);
  assert.equal(avaliarAlertaLimiar(16.89, 'alerta-17').disparar, true);
  assert.equal(avaliarAlertaLimiar(18.95, 'inundacao-19').disparar, false);
  assert.equal(avaliarAlertaLimiar(18.89, 'inundacao-19').disparar, true);
});
t('reentrada apos sair notifica de novo', () => {
  let a = avaliarAlertaLimiar(14.80, 'atencao-15');
  assert.equal(a.disparar, true);
  a = avaliarAlertaLimiar(15.05, a.novoEstado);
  assert.equal(a.disparar, true); assert.equal(a.direcao, 'subida');
});
t('19 dispara Inundacao mesmo vindo de 15', () => {
  assert.equal(avaliarAlertaLimiar(19.10, 'atencao-15').novoEstado, 'inundacao-19');
});
t('texto subida declara nivel e distancia ao proximo', () => {
  const a = avaliarAlertaLimiar(15.01, null);
  const { titulo, corpo } = textoAlertaLimiar(15.01, a);
  assert.match(titulo, /Atenção \(15 m\)/); assert.match(corpo, /15\.01 m/); assert.match(corpo, /1\.99 m para Alerta/);
});
t('texto descida declara saida e estado atual', () => {
  const a = avaliarAlertaLimiar(15.50, 'alerta-17');
  const { titulo, corpo } = textoAlertaLimiar(15.50, a);
  assert.match(titulo, /saiu de Alerta \(17 m\)/); assert.match(corpo, /15\.50 m/); assert.match(corpo, /Atenção \(15 m\)/);
  const b = avaliarAlertaLimiar(14.80, 'atencao-15');
  const txt = textoAlertaLimiar(14.80, b);
  assert.match(txt.titulo, /saiu de Atenção \(15 m\)/); assert.match(txt.corpo, /Situação normal/);
});
t('nivel invalido nao alerta nem perde estado', () => {
  const a = avaliarAlertaLimiar(NaN, 'alerta-17');
  assert.equal(a.disparar, false); assert.equal(a.novoEstado, 'alerta-17');
});
console.log(`${n} testes de alerta de limiar passando`);
