// Selecionar lugar salvo tocando no mapa: endereço pela rua mais
// próxima sem número inventado, cota estimada ou sem dado declarado.
import assert from "node:assert/strict";
import {
  ruaMaisProximaDoPonto,
  montarLugarDoMapa,
  DISTANCIA_MAX_RUA_M,
} from "../src/services/selecaoMapa.js";

let passaram = 0;
const teste = (nome, fn) => {
  fn();
  passaram++;
  console.log(`ok - ${nome}`);
};

// Rua horizontal em lat -29.4669; 0,0001 grau de lat ≈ 11 m.
const ruas = [
  {
    nome: "Rua Bento Gonçalves",
    cidade: "lajeado",
    coordenadas_json: JSON.stringify([
      { coords: [[-29.4669, -51.9700], [-29.4669, -51.9600]], cota: 30 },
    ]),
  },
  {
    nome: "Rua Longe",
    cidade: "estrela",
    coordenadas_json: JSON.stringify([
      { coords: [[-29.4400, -51.9700], [-29.4400, -51.9600]], cota: 40 },
    ]),
  },
];

teste("toque sobre a rua identifica a rua mais próxima", () => {
  const rua = ruaMaisProximaDoPonto(-29.4669, -51.9650, ruas);
  assert.equal(rua.nome, "Rua Bento Gonçalves");
  assert.equal(rua.cidade, "lajeado");
  assert.ok(rua.distanciaM < 2);
});

teste("toque a ~55 m da rua ainda identifica, com distância declarada", () => {
  const lugar = montarLugarDoMapa(-29.4664, -51.9650, ruas, () => 31.2);
  assert.equal(lugar.rua, "Rua Bento Gonçalves");
  assert.ok(lugar.distanciaRuaM >= 50 && lugar.distanciaRuaM <= 60);
});

teste("endereço preenche rua e cidade, sem número predial inventado", () => {
  const lugar = montarLugarDoMapa(-29.4669, -51.9650, ruas, () => 31.2);
  assert.equal(lugar.endereco, "Rua Bento Gonçalves — Lajeado");
  assert.ok(!/\d/.test(lugar.endereco.replace("Lajeado", "")) || !/,\s*\d/.test(lugar.endereco));
  assert.equal(lugar.nomeSugerido, "Rua Bento Gonçalves");
});

teste("coordenada salva é a exata do toque, não a da rua", () => {
  const lugar = montarLugarDoMapa(-29.4664, -51.9650, ruas, () => 31.2);
  assert.deepEqual(lugar.coords, [-29.4664, -51.9650]);
});

teste("cota estimada da malha preenche o formulário", () => {
  const lugar = montarLugarDoMapa(-29.4669, -51.9650, ruas, () => 31.24);
  assert.equal(lugar.cota, 31.24);
  assert.equal(lugar.semDadoCota, false);
});

teste("sem cota na malha vira sem dado, nunca número inventado", () => {
  const lugar = montarLugarDoMapa(-29.4669, -51.9650, ruas, () => null);
  assert.equal(lugar.cota, null);
  assert.equal(lugar.semDadoCota, true);
});

teste("longe de qualquer rua, endereço declara ponto no mapa com coordenadas", () => {
  const lugar = montarLugarDoMapa(-29.4000, -51.9000, ruas, () => null);
  assert.equal(lugar.rua, null);
  assert.match(lugar.endereco, /^Ponto marcado no mapa \(-29,40000, -51,90000\)$/);
  assert.equal(lugar.nomeSugerido, "Ponto no mapa");
});

teste(`rua além de ${DISTANCIA_MAX_RUA_M} m não empresta endereço`, () => {
  // ~200 m ao norte da Rua Bento Gonçalves
  assert.equal(ruaMaisProximaDoPonto(-29.4651, -51.9650, ruas), null);
});

teste("estimativa recebe nome e cidade da rua para não herdar homônima", () => {
  let recebido = null;
  montarLugarDoMapa(-29.4669, -51.9650, ruas, (lat, lng, nome, lista, cidade) => {
    recebido = { nome, cidade, total: lista.length };
    return 30;
  });
  assert.deepEqual(recebido, { nome: "Rua Bento Gonçalves", cidade: "lajeado", total: 2 });
});

teste("coordenada inválida não monta lugar", () => {
  assert.equal(montarLugarDoMapa("x", -51.9650, ruas), null);
  assert.equal(ruaMaisProximaDoPonto(NaN, NaN, ruas), null);
});

teste("base vazia não quebra e declara ponto no mapa", () => {
  const lugar = montarLugarDoMapa(-29.4669, -51.9650, [], () => null);
  assert.equal(lugar.rua, null);
  assert.equal(lugar.cota, null);
});

console.log(`\n${passaram} testes de seleção no mapa passando`);
