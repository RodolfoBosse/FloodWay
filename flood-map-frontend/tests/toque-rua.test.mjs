// Toque fácil na rua: alvo generoso sem inventar rua longe do dedo.
import assert from "node:assert/strict";
import {
  segmentoMaisProximoDoToque,
  construirIndiceEspacial,
  distanciaPontoSegmentoPx,
  TOLERANCIA_TOQUE_RUA_PX,
} from "../src/services/toqueRua.js";

let passaram = 0;
const teste = (nome, fn) => {
  fn();
  passaram++;
  console.log(`ok - ${nome}`);
};

// Projeção falsa: 1 grau = 100000 px, origem em (0,0)
const projetar = ([lat, lng]) => ({ x: lng * 100000, y: -lat * 100000 });

const ruaA = { id: "a", nome: "Rua A", cota: 20, coords: [[0, 0], [0, 0.001]] }; // horizontal, y=0, x 0..100
const ruaB = { id: "b", nome: "Rua B", cota: 18, coords: [[0.0005, 0], [0.0005, 0.001]] }; // y=-50

teste("toque a 20px da linha acerta a rua (alvo de dedo, não de fio)", () => {
  const achado = segmentoMaisProximoDoToque([ruaA, ruaB], { x: 50, y: 20 }, projetar);
  assert.equal(achado.seg.id, "a");
  assert.equal(Math.round(achado.distanciaPx), 20);
  assert.deepEqual(achado.pontoPx, { x: 50, y: 0 });
});

teste("entre duas ruas, vence a mais próxima do toque", () => {
  const achado = segmentoMaisProximoDoToque([ruaA, ruaB], { x: 50, y: -40 }, projetar);
  assert.equal(achado.seg.id, "b");
});

teste("toque longe de qualquer rua não abre nada", () => {
  const achado = segmentoMaisProximoDoToque(
    [ruaA, ruaB],
    { x: 50, y: TOLERANCIA_TOQUE_RUA_PX + 30 },
    projetar
  );
  assert.equal(achado, null);
});

teste("toque além da ponta usa a ponta do trecho, dentro da tolerância", () => {
  const achado = segmentoMaisProximoDoToque([ruaA], { x: 125, y: 0 }, projetar);
  assert.equal(achado.seg.id, "a");
  assert.deepEqual(achado.pontoPx, { x: 100, y: 0 });
});

teste("trecho com vários vértices: distância ao pedaço certo", () => {
  const ruaL = { id: "l", nome: "Rua L", cota: 22, coords: [[0, 0], [0, 0.001], [0.001, 0.001]] };
  const achado = segmentoMaisProximoDoToque([ruaL], { x: 115, y: -50 }, projetar);
  assert.equal(achado.seg.id, "l");
  assert.equal(Math.round(achado.distanciaPx), 15);
});

teste("entradas inválidas devolvem null, sem exceção", () => {
  assert.equal(segmentoMaisProximoDoToque(null, { x: 0, y: 0 }, projetar), null);
  assert.equal(segmentoMaisProximoDoToque([ruaA], null, projetar), null);
  assert.equal(segmentoMaisProximoDoToque([{ coords: [[0, 0]] }], { x: 0, y: 0 }, projetar), null);
  assert.equal(distanciaPontoSegmentoPx({ x: 3, y: 4 }, { x: 0, y: 0 }, { x: 0, y: 0 }), 5);
});

teste("índice espacial devolve só o entorno, sem duplicar", () => {
  const longe = { id: "longe", nome: "Longe", cota: 30, coords: [[-29.40, -51.90], [-29.40, -51.899]] };
  const perto = { id: "perto", nome: "Perto", cota: 21, coords: [[-29.4669, -51.9611], [-29.4669, -51.9601]] };
  const indice = construirIndiceEspacial([longe, perto]);
  const candidatos = indice.candidatos(-29.4669, -51.9611, 0.001, 0.001);
  assert.deepEqual(candidatos.map((c) => c.id), ["perto"]);
});

console.log(`\n${passaram} testes de toque na rua passando`);
