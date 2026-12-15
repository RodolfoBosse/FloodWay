import assert from 'node:assert';
import { avaliarAlertaLimiar, limiarAtingido, textoAlertaLimiar } from '../api/_alerta-limiar.js';

let n = 0; const t = (nome, fn) => { fn(); n++; console.log('ok', nome); };

t('abaixo de 15 nao alerta e reseta', () => {
  assert.equal(limiarAtingido(14.99), null);
  assert.deepEqual(avaliarAlertaLimiar(14.99, 'atencao-15'), { disparar: false, novoEstado: null, limiar: null });
});
t('caso 15/12: 15.01 sem alerta previo dispara Atencao', () => {
  const a = avaliarAlertaLimiar(15.01, null);
  assert.equal(a.disparar, true); assert.equal(a.novoEstado, 'atencao-15');
});
t('dedup: mesmo limiar nao repete', () => {
  assert.equal(avaliarAlertaLimiar(15.40, 'atencao-15').disparar, false);
});
t('subida 15->17 dispara de novo', () => {
  const a = avaliarAlertaLimiar(17.02, 'atencao-15');
  assert.equal(a.disparar, true); assert.equal(a.novoEstado, 'alerta-17');
});
t('descida 17->15 nao re-alerta', () => {
  assert.equal(avaliarAlertaLimiar(15.50, 'alerta-17').disparar, false);
});
t('19 dispara Inundacao mesmo vindo de 15', () => {
  assert.equal(avaliarAlertaLimiar(19.10, 'atencao-15').novoEstado, 'inundacao-19');
});
t('texto declara nivel e distancia ao proximo', () => {
  const { titulo, corpo } = textoAlertaLimiar(15.01, limiarAtingido(15.01));
  assert.match(titulo, /Atenção \(15 m\)/); assert.match(corpo, /15\.01 m/); assert.match(corpo, /1\.99 m para Alerta/);
});
t('nivel invalido nao alerta', () => {
  assert.equal(avaliarAlertaLimiar(NaN, null).disparar, false);
});
console.log(`${n} testes de alerta de limiar passando`);
