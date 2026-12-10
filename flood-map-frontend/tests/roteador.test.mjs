/**
 * Testes do roteador próprio (node tests/roteador.test.mjs).
 * Casos sintéticos determinísticos + malha real calibrada nos níveis
 * normal, 15, 17, 19 e 33,67 m, sem leitura e ilhados.
 */
import { readFileSync } from "node:fs";
import assert from "node:assert";
import {
	construirGrafo,
	calcularRota,
	avaliarRotaExterna,
	estadoAresta,
} from "../src/services/roteador.js";

let passaram = 0;
const teste = (nome, fn) => {
	fn();
	passaram++;
	console.log(`ok - ${nome}`);
};

// Grade sintética 3x3 em torno de Lajeado: ruas horizontais/verticais
// a cada ~200 m. Cota parametrizável por rua.
const LAT = -29.47;
const LON = -51.95;
const dLat = 200 / 110850;
const dLon = 200 / 96700;
const pt = (i, j) => [LAT + i * dLat, LON + j * dLon]; // i=norte, j=leste
function gradeSintetica(cotas = {}) {
	const segs = [];
	for (let i = 0; i < 3; i++) {
		segs.push({
			nome: `Horizontal ${i}`,
			cota: cotas[`h${i}`] ?? 30,
			ponte: false,
			coords: [pt(i, 0), pt(i, 1), pt(i, 2)],
		});
	}
	for (let j = 0; j < 3; j++) {
		segs.push({
			nome: `Vertical ${j}`,
			cota: cotas[`v${j}`] ?? 30,
			ponte: false,
			coords: [pt(0, j), pt(1, j), pt(2, j)],
		});
	}
	return construirGrafo(segs);
}

teste("sem leitura: nenhuma rota rotulada segura", () => {
	const g = gradeSintetica();
	for (const nivel of [null, undefined, NaN]) {
		const r = calcularRota(g, pt(0, 0), pt(2, 2), nivel);
		assert.equal(r.status, "sem-leitura");
		assert.ok(r.erro);
	}
});

teste("origem = destino tratado", () => {
	const g = gradeSintetica();
	const r = calcularRota(g, pt(1, 1), pt(1, 1), 15);
	assert.equal(r.status, "mesmo-ponto");
	assert.equal(r.distanciaM < 25, true);
});

teste("sem enchente: rota direta mais curta, sem desvio", () => {
	const g = gradeSintetica();
	const r = calcularRota(g, pt(0, 0), pt(0, 2), 12.9);
	assert.equal(r.status, "ok");
	assert.equal(r.segura, true);
	assert.ok(Math.abs(r.distanciaM - 400) < 30, `distancia ${r.distanciaM}`);
});

teste("bloqueio parcial: desvia pela rua seca", () => {
	// Horizontal do meio e vertical do meio alagadas no nível 19:
	// sobra o contorno.
	const g = gradeSintetica({ h1: 18, v1: 18 });
	const r = calcularRota(g, pt(0, 0), pt(2, 2), 19);
	assert.equal(r.status, "ok");
	// Nenhum ponto da rota sobre as ruas bloqueadas (meio da grade),
	// exceto cruzamentos nas bordas.
	for (const [lat, lon] of r.coordsCarro) {
		const i = (lat - LAT) / dLat;
		const j = (lon - LON) / dLon;
		const noMeio = Math.abs(i - 1) < 0.1 && j > 0.1 && j < 1.9;
		const noMeioV = Math.abs(j - 1) < 0.1 && i > 0.1 && i < 1.9;
		assert.ok(!noMeio && !noMeioV, `rota cruzou bloqueio em ${i},${j}`);
	}
});

teste("trecho incerto: rotulado, nunca 'segura'", () => {
	// Só caminho é pela horizontal do meio com margem +0,5 m.
	const g = gradeSintetica({ h0: 10, h2: 10, v0: 10, v2: 10, h1: 19.5, v1: 30 });
	const r = calcularRota(g, pt(1, 0), pt(1, 2), 19);
	assert.equal(r.status, "incerta");
	assert.equal(r.segura, false);
	assert.equal(r.trechoIncerto, true);
	assert.ok(r.avisos.some((a) => /incerto/i.test(a)));
});

teste("penalidade de incerteza prefere desvio seco", () => {
	// Direta incerta (margem +0,1) vs contorno seco 2x mais longo:
	// penalidade até 4x deve escolher o contorno.
	const g = gradeSintetica({ h1: 19.1 });
	const r = calcularRota(g, pt(0.5, 0), pt(0.5, 2), 19);
	assert.equal(r.status, "ok");
	assert.equal(r.trechoIncerto, false);
});

teste("destino ilhado: para no ponto seco, sem atravessar água", () => {
	// Destino no canto cercado por ruas alagadas.
	const g = gradeSintetica({ h2: 18, v2: 18 });
	const r = calcularRota(g, pt(0, 0), pt(2, 2), 19);
	assert.equal(r.status, "destino-ilhado");
	assert.equal(r.segura, false);
	assert.ok(r.pontoParada, "ponto de parada seco");
	assert.ok(r.distanciaRestanteMetros > 0);
	// Ponto de parada não está no destino bloqueado.
	const [lat, lon] = r.pontoParada;
	assert.ok(Math.abs(lat - pt(2, 2)[0]) > 1e-6 || Math.abs(lon - pt(2, 2)[1]) > 1e-6);
});

teste("origem ilhada: diagnóstico próprio + rota de fuga", () => {
	const g = gradeSintetica({ h0: 18, v0: 18 });
	const r = calcularRota(g, pt(0, 0), pt(2, 2), 19);
	assert.equal(r.status, "origem-ilhada");
	assert.ok(r.pontoInicioRota, "âncora seca de fuga");
	assert.ok(r.avisos.some((a) => /origem/i.test(a)));
});

teste("ambos ilhados: sem rota inventada", () => {
	const g = gradeSintetica({ h0: 18, v0: 18, h2: 18, v2: 18 });
	const r = calcularRota(g, pt(0, 0), pt(2, 2), 19);
	assert.equal(r.status, "ambos-ilhados");
	assert.equal(r.coordsCarro, undefined);
});

teste("fora da malha: declarado, sem rota do grafo", () => {
	const g = gradeSintetica();
	const r = calcularRota(g, pt(0, 0), [LAT + 0.05, LON + 0.05], 15);
	assert.equal(r.status, "fora-da-malha");
	assert.equal(r.foraCobertura, true);
});

teste("ponte: incerteza de 3 m entra no estado", () => {
	assert.equal(estadoAresta({ cota: 21, ponte: true }, 19), "incerta");
	assert.equal(estadoAresta({ cota: 21, ponte: false }, 19), "livre");
	assert.equal(estadoAresta({ cota: 19, ponte: true }, 19), "bloqueada");
	assert.equal(estadoAresta({ cota: null, ponte: false }, 19), "sem-cota");
});

/* ---------------- Malha real calibrada ---------------- */
const lerJson = (nome) =>
	JSON.parse(readFileSync(new URL(`../public/${nome}`, import.meta.url), "utf8"));
const ruas = lerJson("ruas_calibradas.json").concat(
	...lerJson("ruas_malha_indice.json").map(lerJson),
);
const segmentosBase = [];
for (const rua of ruas) {
	let raw = rua.coordenadas_json;
	if (typeof raw === "string") raw = JSON.parse(raw);
	if (!Array.isArray(raw)) continue;
	for (const seg of raw) {
		if (!seg.coords || seg.coords.length < 2) continue;
		segmentosBase.push({
			nome: rua.nome,
			// Mesma conversão do app: DEM + 0,541 (zero da régua -0,541).
			cota: seg.cota === null || seg.cota === undefined ? null : seg.cota + 0.541,
			ponte: Boolean(seg.ponte),
			coords: seg.coords,
		});
	}
}
const t0 = Date.now();
const grafoReal = construirGrafo(segmentosBase);
const tempoBuild = Date.now() - t0;
console.log(
	`malha real: ${segmentosBase.length} segmentos, ${grafoReal.nos.length} nós, ` +
		`${grafoReal.arestas.length} arestas, build ${tempoBuild} ms`,
);
assert.ok(tempoBuild < 5000, "build do grafo lento demais para celular");

const CENTRO = [-29.467, -51.961];
const AMERICANO = [-29.453, -51.962];
const ESTRELA = [-29.501, -51.967];

for (const nivel of [12.9, 15, 17, 19]) {
	teste(`malha real nível ${nivel} m: rota centro→Americano sem cruzar bloqueio`, () => {
		const t = Date.now();
		const r = calcularRota(grafoReal, CENTRO, AMERICANO, nivel);
		const ms = Date.now() - t;
		assert.ok(["ok", "incerta"].includes(r.status), `status ${r.status}`);
		assert.ok(r.distanciaM > 1000 && r.distanciaM < 8000, `distancia ${r.distanciaM}`);
		const avaliacao = avaliarRotaExterna(grafoReal, r.coordsCarro, nivel);
		assert.equal(avaliacao.cruzaBloqueio, false);
		assert.ok(ms < 2000, `busca lenta: ${ms} ms`);
		console.log(`  nível ${nivel}: ${r.status}, ${r.distanciaM} m, ${ms} ms`);
	});
}

teste("malha real: Lajeado→Estrela em nível normal", () => {
	const r = calcularRota(grafoReal, CENTRO, ESTRELA, 12.9);
	assert.ok(["ok", "incerta"].includes(r.status), `status ${r.status}`);
	assert.ok(r.distanciaM > 4000 && r.distanciaM < 16000, `distancia ${r.distanciaM}`);
	console.log(`  Lajeado→Estrela: ${r.status}, ${r.distanciaM} m`);
});

teste("malha real 33,67 m (maio/24): nunca rota 'segura' atravessando água", () => {
	const r = calcularRota(grafoReal, CENTRO, AMERICANO, 33.67);
	assert.notEqual(r.status, "ok");
	if (r.coordsCarro) {
		const avaliacao = avaliarRotaExterna(grafoReal, r.coordsCarro, 33.67);
		assert.equal(avaliacao.cruzaBloqueio, false, "rota cruza bloqueio a 33,67 m");
	}
	console.log(`  33,67 m: ${r.status}`);
});

teste("malha real sem leitura", () => {
	const r = calcularRota(grafoReal, CENTRO, AMERICANO, null);
	assert.equal(r.status, "sem-leitura");
});

teste("avaliarRotaExterna detecta cruzamento de bloqueio", () => {
	// Linha reta centro→Americano a 33,67 m certamente cruza ruas
	// bloqueadas da baixada; a avaliação tem de enxergar.
	const reta = [CENTRO, AMERICANO];
	const a = avaliarRotaExterna(grafoReal, reta, 33.67);
	assert.equal(a.cruzaBloqueio, true);
	assert.ok(a.coberturaFracao >= 0 && a.coberturaFracao <= 1);
});

console.log(`\n${passaram} testes passaram.`);
