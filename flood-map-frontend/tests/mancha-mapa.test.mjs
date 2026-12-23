// Mancha oficial progressiva no mapa (23/12/2026, desenho aprovado):
// degrau fechado cheio, próximo com opacidade da fração do metro,
// dormente abaixo de 19 m, Atenção só com contorno tracejado da primeira
// mancha, legenda honesta e polígonos por degrau carregando sob demanda.
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import {
	estadoMancha,
	degrausNecessarios,
	linhasLegendaMancha,
	linhaCurtaLegendaMancha,
	OPACIDADE_MANCHA_FECHADA,
} from "../src/services/manchaOficial.js";

let passaram = 0;
const teste = (nome, fn) => { fn(); passaram++; console.log(`ok - ${nome}`); };
const testeAsync = async (nome, fn) => { await fn(); passaram++; console.log(`ok - ${nome}`); };

teste("sem leitura não desenha mancha", () => {
	assert.equal(estadoMancha(null).modo, "sem-leitura");
	assert.equal(estadoMancha(undefined).modo, "sem-leitura");
	assert.deepEqual(degrausNecessarios(estadoMancha(null)), []);
});

teste("abaixo da Atenção a camada fica dormente", () => {
	assert.equal(estadoMancha(13.04).modo, "dormente");
	assert.equal(estadoMancha(14.99).modo, "dormente");
	assert.deepEqual(degrausNecessarios(estadoMancha(13)), []);
});

teste("Atenção/Alerta abaixo de 19 m: só contorno da primeira mancha", () => {
	const e = estadoMancha(17.2);
	assert.equal(e.modo, "atencao");
	assert.equal(e.contorno, 19);
	assert.deepEqual(degrausNecessarios(e), [19]);
	assert.match(linhasLegendaMancha(e, 17.2)[0], /ainda não é a área alagada/);
});

teste("25,40 m: mancha de 25 fechada e a de 26 entrando a 40%", () => {
	const e = estadoMancha(25.4);
	assert.equal(e.modo, "ativa");
	assert.equal(e.fechada, 25);
	assert.equal(e.entrando, 26);
	assert.ok(Math.abs(e.fracao - 0.4) < 1e-9);
	assert.equal(e.opacidadeFechada, OPACIDADE_MANCHA_FECHADA);
	assert.ok(Math.abs(e.opacidadeEntrando - OPACIDADE_MANCHA_FECHADA * 0.4) < 1e-9);
	assert.deepEqual(degrausNecessarios(e), [25, 26]);
	const legenda = linhasLegendaMancha(e, 25.4).join(" ");
	assert.match(legenda, /Mancha de 25 m — fechada/);
	assert.match(legenda, /Mancha de 26 m — entrando \(40%\)/);
	assert.match(legenda, /interpolação visual/);
	assert.match(legenda, /Estrela não tem mancha oficial/);
});

teste("degrau exato não mostra próxima entrando", () => {
	const e = estadoMancha(25);
	assert.equal(e.fracao, 0);
	assert.equal(e.opacidadeEntrando, 0);
	assert.ok(!linhasLegendaMancha(e, 25).join(" ").includes("entrando"));
});

teste("simulação de maio/2024: 33,67 m, mancha de 34 a 67%", () => {
	const e = estadoMancha(33.67);
	assert.equal(e.fechada, 33);
	assert.equal(e.entrando, 34);
	assert.match(linhasLegendaMancha(e, 33.67).join(" "), /entrando \(67%\)/);
});

teste("acima de 36 m não inventa degrau: a de 36 é a última", () => {
	const e = estadoMancha(37.5);
	assert.equal(e.fechada, 36);
	assert.equal(e.entrando, null);
	assert.deepEqual(degrausNecessarios(e), [36]);
	assert.match(linhasLegendaMancha(e, 37.5).join(" "), /não há mancha publicada/);
});

teste("opacidade cresce com a fração e recua na descida, sem salto no metro", () => {
	const ops = [25.0, 25.25, 25.5, 25.8, 25.99].map((n) => estadoMancha(n).opacidadeEntrando);
	for (let i = 1; i < ops.length; i++) assert.ok(ops[i] > ops[i - 1]);
	// Ao cruzar o metro, a que entrava vira fechada cheia: continuidade.
	assert.ok(Math.abs(estadoMancha(25.999).opacidadeEntrando - OPACIDADE_MANCHA_FECHADA) < 0.01);
	assert.equal(estadoMancha(26).opacidadeFechada, OPACIDADE_MANCHA_FECHADA);
});

await testeAsync("polígonos por degrau existem, leves e na área de Lajeado", async () => {
	for (let cota = 19; cota <= 36; cota++) {
		const caminho = new URL(`../public/mancha/mancha-${cota}.json`, import.meta.url);
		const { size } = await stat(caminho);
		assert.ok(size > 1000 && size < 200_000, `mancha-${cota}.json: ${size} bytes`);
		const d = JSON.parse(await readFile(caminho, "utf8"));
		assert.equal(d.properties.cota_m, cota);
		assert.equal(d.geometry.type, "MultiPolygon");
		assert.ok(d.geometry.coordinates.length >= 1);
		const [lon, lat] = d.geometry.coordinates[0][0][0];
		assert.ok(lon > -52.2 && lon < -51.8 && lat > -29.6 && lat < -29.3,
			`mancha-${cota} fora da área: ${lon},${lat}`);
	}
});

await testeAsync("botão liga/desliga e camada estão ligados no app", async () => {
	const app = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
	assert.match(app, /Mancha oficial/);
	assert.match(app, /aria-pressed=\{manchaLigada\}/);
	assert.match(app, /manchaLigada=\{manchaLigada\}/);
	const mapa = await readFile(new URL("../src/components/MapaInterativo.jsx", import.meta.url), "utf8");
	assert.match(mapa, /CamadaManchaOficial/);
	assert.match(mapa, /interactive: false/);
});

teste("legenda curta é uma linha compacta, sem caixa cobrindo o mapa", () => {
	assert.equal(linhaCurtaLegendaMancha(estadoMancha(32.2), 32.2), "Mancha 32 m · 33 m entrando (20%)");
	assert.equal(linhaCurtaLegendaMancha(estadoMancha(25), 25), "Mancha de 25 m");
	assert.equal(linhaCurtaLegendaMancha(estadoMancha(17.2), 17.2), "Tracejado: mancha de 19 m (referência)");
	assert.equal(linhaCurtaLegendaMancha(estadoMancha(37.5), 37.5), "Mancha de 36 m (última publicada)");
	assert.equal(linhaCurtaLegendaMancha(estadoMancha(13), 13), null);
	assert.equal(linhaCurtaLegendaMancha(estadoMancha(null), null), null);
	for (const n of [15, 19, 25.4, 32.2, 33.67, 36, 37.5]) {
		const curta = linhaCurtaLegendaMancha(estadoMancha(n), n);
		assert.ok(curta.length <= 42 && !curta.includes("\n"), curta);
	}
});

console.log(`\n${passaram} testes passaram`);
