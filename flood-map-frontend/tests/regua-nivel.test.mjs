/**
 * Testes da régua de nível 10–40 m (node tests/regua-nivel.test.mjs).
 * A régua precisa cobrir maio/2024 (33,67 m) e um pouco mais; limiares
 * 15/17/19 em posição linear correta e pin sem saturar em cheia.
 */
import assert from "node:assert";
import { LIMIARES_COTA, REGUA_NIVEL, pctReguaNivel } from "../src/services/cotas.js";

let passaram = 0;
const teste = (nome, fn) => { fn(); passaram++; console.log(`ok - ${nome}`); };
const perto = (a, b) => Math.abs(a - b) < 0.01;

teste("escala vai de 10 a 40 m", () => {
	assert.equal(REGUA_NIVEL.min, 10);
	assert.equal(REGUA_NIVEL.max, 40);
});
teste("limiares em posição linear", () => {
	assert.ok(perto(pctReguaNivel(LIMIARES_COTA.atencao), 16.667));
	assert.ok(perto(pctReguaNivel(LIMIARES_COTA.alerta), 23.333));
	assert.ok(perto(pctReguaNivel(LIMIARES_COTA.inundacao), 30));
});
teste("maio/2024 dentro da escala, sem saturar", () => {
	assert.ok(perto(pctReguaNivel(LIMIARES_COTA.maio24), 78.9));
	assert.ok(pctReguaNivel(33.67) < 100);
});
teste("nível típico e extremos", () => {
	assert.ok(perto(pctReguaNivel(13.27), 10.9));
	assert.equal(pctReguaNivel(10), 0);
	assert.equal(pctReguaNivel(40), 100);
	assert.equal(pctReguaNivel(45), 100); // clamp acima do teto
	assert.equal(pctReguaNivel(5), 0);
	assert.equal(pctReguaNivel(null), 0);
});
console.log(`\n${passaram} testes da régua passaram.`);
