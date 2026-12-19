/**
 * Testes do clima da bacia (node tests/clima-bacia.test.mjs).
 * Agrupamento em duas seções, selo pela mediana (não pelo máximo isolado),
 * parsing da resposta em lote da Open-Meteo e falha parcial/sem dado sem
 * inventar número (nunca 0 mm fingido).
 */
import assert from "node:assert";
import {
	PONTOS_CLIMA,
	SECOES_CLIMA,
	urlClimaBacia,
	interpretarRespostaClima,
	resumoPonto,
	mediana,
	seloChuvaRioAcima,
	analisarClimaBacia,
} from "../src/services/climaBacia.js";

let passaram = 0;
const teste = (nome, fn) => {
	fn();
	passaram++;
	console.log(`ok - ${nome}`);
};

const entrada = (soma) => ({ daily: { precipitation_sum: soma } });
const ponto = (nome, prox48h) => ({ nome, prox48h });

teste("pontos: 4 sub-bacias onde nasce + 5 cidades descendo na ordem do rio", () => {
	assert.equal(PONTOS_CLIMA.length, 9);
	assert.deepEqual(
		PONTOS_CLIMA.filter((p) => p.secao === "nasce").map((p) => p.rio),
		["Rio das Antas", "Rio Carreiro", "Rio Guaporé", "Rio Forqueta"]
	);
	assert.deepEqual(
		PONTOS_CLIMA.filter((p) => p.secao === "descendo").map((p) => p.nome),
		["Muçum", "Encantado", "Roca Sales", "Arroio do Meio", "Lajeado"]
	);
	assert.deepEqual(SECOES_CLIMA.map((s) => s.titulo), ["Onde a chuva nasce", "O que vem descendo"]);
	// Toda coordenada tem fonte registrada e cai no RS (caixa grosseira).
	for (const p of PONTOS_CLIMA) {
		assert.match(p.fonteCoord, /OSM relation \d+/);
		assert.ok(p.lat < -28 && p.lat > -30 && p.lon < -51 && p.lon > -53, p.nome);
	}
});

teste("url em lote: coordenadas na ordem dos pontos, fuso de São Paulo", () => {
	const url = urlClimaBacia();
	assert.ok(url.startsWith("https://api.open-meteo.com/v1/forecast?latitude=-29.1698,-28.8472"));
	assert.ok(url.includes("&longitude=-51.7363,-51.8908"));
	assert.ok(url.includes("timezone=America%2FSao_Paulo"));
	assert.equal(url.split("latitude=")[1].split("&")[0].split(",").length, 9);
	assert.equal(url.split("longitude=")[1].split("&")[0].split(",").length, 9);
});

teste("parsing em lote: array mapeia por id na ordem", () => {
	const json = PONTOS_CLIMA.map((_, i) => entrada([i, i + 1]));
	const mapa = interpretarRespostaClima(json);
	assert.deepEqual(mapa["santa-tereza"].daily.precipitation_sum, [0, 1]);
	assert.deepEqual(mapa["roca-sales"].daily.precipitation_sum, [6, 7]);
	assert.deepEqual(mapa["arroio-do-meio"].daily.precipitation_sum, [7, 8]);
	assert.deepEqual(mapa.lajeado.daily.precipitation_sum, [8, 9]);
});

teste("parsing: falha parcial vira null só naquele ponto, sem derrubar os demais", () => {
	const json = PONTOS_CLIMA.map(() => entrada([1, 2]));
	json[2] = { erro: true };
	json[5] = null;
	json[7] = null;
	const mapa = interpretarRespostaClima(json);
	assert.equal(mapa["serafina-correa"], null);
	assert.equal(mapa.encantado, null);
	assert.equal(mapa["arroio-do-meio"], null);
	assert.ok(mapa.mucum);
	assert.ok(mapa.lajeado);
});

teste("parsing: resposta vazia/inválida não inventa ponto nenhum", () => {
	for (const json of [null, undefined, "x", 42, []]) {
		const mapa = interpretarRespostaClima(json);
		assert.ok(Object.values(mapa).every((v) => v === null));
	}
});

teste("resumo: hoje, hoje+amanhã e total de 7 dias", () => {
	assert.deepEqual(resumoPonto(entrada([0.3, 14.4, 10, 10, 10, 3.5, 3.3])), {
		hoje: 0.3,
		prox48h: 14.7,
		total7d: 51.5,
	});
});

teste("resumo sem dado: null em tudo, nunca 0 mm fingido", () => {
	for (const dados of [null, undefined, {}, { daily: {} }, entrada([]), entrada([null, null])]) {
		assert.deepEqual(resumoPonto(dados), { hoje: null, prox48h: null, total7d: null });
	}
});

teste("resumo parcial: sem amanhã não soma 48h, mas hoje e total valem", () => {
	const r = resumoPonto(entrada([5, null, 5]));
	assert.equal(r.hoje, 5);
	assert.equal(r.prox48h, null);
	assert.equal(r.total7d, 10);
});

teste("mediana: ímpar, par, vazia e com lixo", () => {
	assert.equal(mediana([10, 30, 20]), 20);
	assert.equal(mediana([10, 20, 30, 100]), 25);
	assert.equal(mediana([]), null);
	assert.equal(mediana([null, "x", 7]), 7);
});

teste("selo: chuva localizada num ponto só não exagera (mediana, não máximo)", () => {
	const selo = seloChuvaRioAcima([
		ponto("Santa Tereza", 120),
		ponto("Guaporé", 10),
		ponto("Serafina Corrêa", 12),
		ponto("Arvorezinha", 8),
	]);
	assert.equal(selo.chave, "pouca");
	assert.equal(selo.mediana48h, 11);
	assert.match(selo.desc, /maior: 120,0 mm em Santa Tereza/);
	assert.match(selo.desc, /não de nível do rio/);
});

teste("selo: limiares 35/65/100 sobre a mediana", () => {
	const comMediana = (v) => [ponto("A", v), ponto("B", v), ponto("C", v), ponto("D", v)];
	assert.equal(seloChuvaRioAcima(comMediana(34.9)).chave, "pouca");
	assert.equal(seloChuvaRioAcima(comMediana(35)).chave, "prevista");
	assert.equal(seloChuvaRioAcima(comMediana(65)).chave, "forte");
	assert.equal(seloChuvaRioAcima(comMediana(100)).chave, "muita");
	assert.equal(seloChuvaRioAcima(comMediana(100)).label, "Muita chuva prevista");
});

teste("selo: menos de 2 pontos com dado declara insuficiência, sem chutar", () => {
	for (const pontos of [[], [ponto("A", null)], [ponto("A", 80), ponto("B", null)]]) {
		const selo = seloChuvaRioAcima(pontos);
		assert.equal(selo.chave, "sem-dado");
		assert.equal(selo.mediana48h, null);
	}
});

teste("análise completa: seções agrupadas e selo só das sub-bacias", () => {
	const dados = {};
	for (const p of PONTOS_CLIMA) dados[p.id] = entrada([20, 20]); // 40 mm em todos
	dados.lajeado = entrada([90, 90]); // chuva local não entra no selo
	const analise = analisarClimaBacia(dados);
	assert.deepEqual(analise.secoes.map((s) => s.pontos.length), [4, 5]);
	assert.deepEqual(
		analise.secoes[1].pontos.map((p) => p.nome),
		["Muçum", "Encantado", "Roca Sales", "Arroio do Meio", "Lajeado"]
	);
	assert.equal(analise.selo.chave, "prevista");
	assert.equal(analise.selo.mediana48h, 40);
	const lajeado = analise.secoes[1].pontos.find((p) => p.id === "lajeado");
	assert.equal(lajeado.prox48h, 180);
});

teste("análise sem nenhum dado: tudo sem dado, selo insuficiente", () => {
	const analise = analisarClimaBacia(null);
	assert.equal(analise.selo.chave, "sem-dado");
	for (const secao of analise.secoes) {
		for (const p of secao.pontos) assert.equal(p.prox48h, null);
	}
});

console.log(`\n${passaram} testes de clima da bacia passaram.`);
