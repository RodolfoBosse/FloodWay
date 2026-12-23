/**
 * Testes do roteador próprio (node tests/roteador.test.mjs).
 * Casos sintéticos determinísticos + malha real montada como o app
 * (resolverCotaSegmento: mancha oficial onde cobre, DEM rotulado fora
 * dela) nos níveis normal, 15, 17, 19, 21, 25, 29 e 33,67 m, sem
 * leitura e ilhados. Inclui as regressões da batelada de 23/12/2026:
 * segura com acesso fora da malha, sem-rota virando rota externa em
 * cheia, âncora exibindo rua bloqueada, classe C sem declaração,
 * encaixe grudando em ponte e varredura linear de arestas.
 */
import { readFileSync } from "node:fs";
import assert from "node:assert";
import {
	construirGrafo,
	calcularRota,
	avaliarRotaExterna,
	estadoAresta,
	encaixarNaMalha,
	fatorCusto,
	nomeRuaDoNo,
	rotuloRota,
} from "../src/services/roteador.js";
import { resolverCotaSegmento } from "../src/services/cotas.js";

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

teste("acesso fora da malha (>75 m): status ok, mas nunca segura", () => {
	const g = gradeSintetica();
	// Origem 150 m ao sul da rua horizontal de baixo: acesso em linha
	// reta não verificado, malha seca.
	const origem = [LAT - 150 / 110850, LON + 0.9 * dLon];
	const r = calcularRota(g, origem, pt(0, 2), 12.9);
	assert.equal(r.status, "ok");
	assert.equal(r.foraCobertura, true);
	assert.equal(r.segura, false);
	assert.ok(r.acessoOrigemM > 75, `acesso ${r.acessoOrigemM}`);
	assert.match(rotuloRota(r), /acesso fora da área verificada/);
	assert.notEqual(rotuloRota(r), "Sem bloqueio conhecido neste nível");
});

teste("destino seco desconectado longe (>3 km): destino-ilhado, não sem-rota", () => {
	// Duas ruas secas sem ligação na malha, 4 km uma da outra: antes o
	// teto de 3 km da âncora caía em sem-rota-malha e a interface
	// buscava rota externa atravessando a área alagada.
	const g = construirGrafo([
		{ nome: "Rua Origem", cota: 30, ponte: false, coords: [pt(0, 0), pt(0, 2)] },
		{ nome: "Rua Destino", cota: 30, ponte: false, coords: [pt(20, 0), pt(20, 2)] },
	]);
	const r = calcularRota(g, pt(0, 1), pt(20, 1), 19);
	assert.equal(r.status, "destino-ilhado");
	assert.equal(r.segura, false);
	assert.ok(r.distanciaRestanteMetros > 3000, `restante ${r.distanciaRestanteMetros}`);
	assert.equal(r.destinoDesconectadoMalha, true);
	assert.equal(r.motivoIlhado, "malha-desconectada");
	assert.ok(r.avisos.some((a) => /desconectado na malha/.test(a)));
	assert.ok(r.pontoAncoraSegura.cota > 19);
	assert.match(rotuloRota(r), /sem caminho na malha/);
});

teste("destino seco desconectado perto (<60 m): destino-ilhado, não sem-rota", () => {
	// Ruas paralelas a 40 m, sem ligação: a regra antiga dos 60 m
	// também caía em sem-rota-malha.
	const g = construirGrafo([
		{ nome: "Rua Origem", cota: 30, ponte: false, coords: [pt(0, 0), pt(0, 2)] },
		{
			nome: "Rua Destino",
			cota: 30,
			ponte: false,
			coords: [
				[LAT + 40 / 110850, LON],
				[LAT + 40 / 110850, LON + 2 * dLon],
			],
		},
	]);
	const r = calcularRota(g, pt(0, 0), [LAT + 40 / 110850, LON + 2 * dLon], 19);
	assert.equal(r.status, "destino-ilhado");
	assert.ok(r.distanciaRestanteMetros <= 60, `restante ${r.distanciaRestanteMetros}`);
	assert.equal(r.destinoDesconectadoMalha, true);
});

teste("sem-rota-malha só quando realmente não há âncora seca", () => {
	// Origem em trecho sem cota, desconectado do destino: nenhum nó
	// alcançável tem margem positiva, logo não há âncora para exibir.
	const g = construirGrafo([
		{ nome: "Rua Sem Cota", cota: null, ponte: false, coords: [pt(0, 0), pt(0, 2)] },
		{ nome: "Rua Destino", cota: 30, ponte: false, coords: [pt(20, 0), pt(20, 2)] },
	]);
	const r = calcularRota(g, pt(0, 1), pt(20, 1), 19);
	assert.equal(r.status, "sem-rota-malha");
	assert.equal(r.motivoSemRota, "sem-ancora-seca");
});

teste("âncora exibe a aresta seca que justifica, nunca a bloqueada", () => {
	const g = construirGrafo([
		{ nome: "Rua Bloqueada", cota: 18, ponte: false, coords: [pt(1, 0), pt(1, 2)] },
		{ nome: "Rua Seca", cota: 25, ponte: false, coords: [pt(0, 1), pt(2, 1)] },
	]);
	// Nó do cruzamento (meio da grade).
	let noMeio = 0;
	let menor = Infinity;
	g.nos.forEach((no, i) => {
		const d = Math.hypot((no.lat - pt(1, 1)[0]) * 110850, (no.lon - pt(1, 1)[1]) * 96700);
		if (d < menor) {
			menor = d;
			noMeio = i;
		}
	});
	const exibida = nomeRuaDoNo(g, noMeio, 19);
	assert.equal(exibida.nomeRua, "Rua Seca");
	assert.equal(exibida.cota, 25);
	assert.ok(exibida.cota > 19);
});

teste("classe C sem auditoria: penalidade prefere desvio auditado comparável", () => {
	assert.equal(
		fatorCusto({ cota: 30, classe: "C", fonte: "dem-sem-auditoria" }, 19),
		1.15,
	);
	// Acima de 36 m não é risco de cheia: sem penalidade.
	assert.equal(fatorCusto({ cota: 40, classe: "C", fonte: "dem-sem-auditoria" }, 19), 1);
	// Classe C da mancha declara, mas não paga a penalidade do DEM.
	assert.equal(fatorCusto({ cota: 30, classe: "C", fonte: "mancha-oficial" }, 19), 1);

	const aud = { classe: "B", fonte: "dem-fora-da-mancha", incerteza: 1 };
	const norte = 20 / 110850;
	const g = construirGrafo([
		// Direta classe C sem auditoria, 400 m.
		{
			nome: "Direta C",
			cota: 30,
			classe: "C",
			fonte: "dem-sem-auditoria",
			incerteza: 1,
			ponte: false,
			coords: [pt(0, 0), pt(0, 2)],
		},
		// Desvio auditado 440 m (10% mais longo): vence com a penalidade.
		{ nome: "Sobe", cota: 30, ...aud, ponte: false, coords: [pt(0, 0), [LAT + norte, LON]] },
		{
			nome: "Paralela auditada",
			cota: 30,
			...aud,
			ponte: false,
			coords: [
				[LAT + norte, LON],
				[LAT + norte, LON + 2 * dLon],
			],
		},
		{
			nome: "Desce",
			cota: 30,
			...aud,
			ponte: false,
			coords: [[LAT + norte, LON + 2 * dLon], pt(0, 2)],
		},
	]);
	const r = calcularRota(g, pt(0, 0), pt(0, 2), 19);
	assert.equal(r.status, "ok");
	assert.equal(r.dependeClasseC, false);
	assert.equal(r.trechoSemAuditoria, false);
	assert.ok(r.coordsCarro.some(([lat]) => lat > LAT + norte / 2), "não usou o desvio auditado");
});

teste("classe C sem auditoria sem alternativa: usa e declara", () => {
	const g = construirGrafo([
		{
			nome: "Direta C",
			cota: 30,
			classe: "C",
			fonte: "dem-sem-auditoria",
			incerteza: 1,
			ponte: false,
			coords: [pt(0, 0), pt(0, 2)],
		},
	]);
	const r = calcularRota(g, pt(0, 0), pt(0, 2), 19);
	assert.equal(r.status, "ok");
	assert.equal(r.dependeClasseC, true);
	assert.equal(r.trechoSemAuditoria, true);
	assert.ok(r.metrosSemAuditoria > 300, `metros ${r.metrosSemAuditoria}`);
	assert.ok(r.avisos.some((a) => /sem auditoria/.test(a)));
	assert.match(rotuloRota(r), /trecho sem auditoria \(classe C\)/);
	// Classe C acima de 36 m não polui o rótulo.
	const gAlto = construirGrafo([
		{
			nome: "Direta C alta",
			cota: 40,
			classe: "C",
			fonte: "dem-sem-auditoria",
			incerteza: 1,
			ponte: false,
			coords: [pt(0, 0), pt(0, 2)],
		},
	]);
	const rAlto = calcularRota(gAlto, pt(0, 0), pt(0, 2), 19);
	assert.equal(rAlto.dependeClasseC, false);
	assert.equal(rotuloRota(rAlto), "Sem bloqueio conhecido neste nível");
});

teste("encaixe prefere rua a ponte, sem impedir encaixe em ponte de verdade", () => {
	const g = construirGrafo([
		{ nome: "Ponte", cota: 30, ponte: true, coords: [pt(0, 0), pt(0, 2)] },
		{ nome: "Rua de baixo", cota: 30, ponte: false, coords: [pt(-1, 1), pt(1, 1)] },
	]);
	// Ponto sob o tabuleiro, 2 m da linha da ponte e 8 m da rua:
	// gruda na rua de baixo.
	const sobPonte = [LAT + 2 / 110850, LON + dLon + 8 / 96700];
	const encaixeRua = encaixarNaMalha(g, sobPonte);
	assert.equal(g.arestas[encaixeRua.aresta].nome, "Rua de baixo");
	assert.equal(encaixeRua.ponte, false);
	// Ponto sobre a via da ponte, longe de qualquer rua: fica na ponte.
	const sobrePonte = encaixarNaMalha(g, pt(0, 0.2));
	assert.equal(g.arestas[sobrePonte.aresta].nome, "Ponte");
	assert.equal(sobrePonte.ponte, true);
});

teste("ponte com cota <19 m: classe D ±3 m marcada, dependência declarada", () => {
	// Segmento de ponte sem classe/fonte/incerteza (como as pontes
	// pequenas da base): o grafo marca D/ponte-tabuleiro ±3 m sem
	// inventar nem corrigir a cota.
	const g = construirGrafo([
		{ nome: "Ponte do Arroio", cota: 17.6, ponte: true, coords: [pt(0, 0), pt(0, 2)] },
	]);
	const aresta = g.arestas.find((e) => e.ponte);
	assert.equal(aresta.classe, "D");
	assert.equal(aresta.fonte, "ponte-tabuleiro");
	assert.equal(aresta.incerteza, 3);
	assert.equal(aresta.cota, 17.6);
	assert.equal(estadoAresta(aresta, 15), "incerta");
	const r = calcularRota(g, pt(0, 0), pt(0, 2), 12.9);
	assert.equal(r.status, "ok");
	assert.equal(r.dependePonteCotaBaixa, true);
	assert.ok(r.avisos.some((a) => /ponte com cota estimada abaixo de 19 m/.test(a)));
	// resolverCotaSegmento também não herda precisão de mancha em ponte.
	const resolvida = resolverCotaSegmento(
		{ ponte: true, cota: 17, cota_bloqueio_regua: 17.6, incerteza_cota_m: 0.5 },
		"lajeado",
	);
	assert.equal(resolvida.classe, "D");
	assert.equal(resolvida.incerteza, 3);
	assert.equal(resolvida.cota, 17.6);
});

/* ---------------- Malha real calibrada ---------------- */
const lerJson = (nome) =>
	JSON.parse(readFileSync(new URL(`../public/${nome}`, import.meta.url), "utf8"));
const ruas = lerJson("ruas_calibradas.json").concat(
	...lerJson("ruas_malha_indice.json").map(lerJson),
);
// Montagem idêntica à do app (MapaInterativo.jsx, segmentosBase):
// resolverCotaSegmento decide cota na régua, incerteza, classe e fonte
// — mancha oficial onde cobre, DEM rotulado fora dela. A conversão
// antiga seg.cota + 0,541 testava a cota errada e ignorava a mancha.
const segmentosBase = [];
for (const rua of ruas) {
	let raw = rua.coordenadas_json;
	if (typeof raw === "string") raw = JSON.parse(raw);
	if (!Array.isArray(raw)) continue;
	for (const seg of raw) {
		if (!seg.coords || seg.coords.length < 2) continue;
		const resolvida = resolverCotaSegmento(seg, rua.cidade || "lajeado");
		segmentosBase.push({
			nome: rua.nome,
			cota: resolvida.cota,
			incerteza: resolvida.incerteza,
			classe: resolvida.classe,
			fonte: resolvida.fonte,
			ponte: Boolean(seg.ponte),
			coords: seg.coords,
		});
	}
}
teste("malha real montada via resolverCotaSegmento (mancha, não DEM cru)", () => {
	const porFonte = {};
	for (const seg of segmentosBase) porFonte[seg.fonte] = (porFonte[seg.fonte] || 0) + 1;
	assert.ok(porFonte["mancha-oficial"] > 1000, JSON.stringify(porFonte));
	assert.ok(porFonte["dem-sem-auditoria"] > 4000, JSON.stringify(porFonte));
	assert.ok(segmentosBase.some((s) => s.classe === "C" && s.fonte === "dem-sem-auditoria"));
	assert.ok(segmentosBase.filter((s) => s.ponte).every((s) => s.classe === "D" && s.incerteza >= 3));
});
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
const NORTE_ALTO = [-29.44, -51.962];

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
	if (r.pontoAncoraSegura) assert.ok(r.pontoAncoraSegura.cota > 33.67);
	// Sem assert de avaliarRotaExterna aqui: ela é proximidade (≤12 m)
	// e acusa a rua bloqueada que sai do cruzamento da âncora, mesmo
	// sem a rota atravessá-la. O invariante é do Dijkstra (aresta
	// bloqueada fora da busca) + âncora seca acima.
	assert.equal(r.segura, false);
	console.log(`  33,67 m: ${r.status}`);
});

for (const nivel of [21, 25, 29]) {
	teste(`malha real nível ${nivel} m: rota seca existe e ilhado não atravessa água`, () => {
		// Par seco nos três níveis (Americano → norte alto).
		const seca = calcularRota(grafoReal, AMERICANO, NORTE_ALTO, nivel);
		assert.ok(["ok", "incerta"].includes(seca.status), `status ${seca.status}`);
		assert.equal(avaliarRotaExterna(grafoReal, seca.coordsCarro, nivel).cruzaBloqueio, false);
		if (seca.segura) {
			assert.equal(seca.foraCobertura, false);
			assert.equal(seca.trechoIncerto, false);
		}
		// Par ilhado: Americano → Centro não chega seco nesses níveis;
		// para na âncora, cuja rua/cota exibidas são secas no nível
		// (regressão: âncora a 25 m exibia cota 24 m, a 29 m cota 29 m).
		const ilhada = calcularRota(grafoReal, AMERICANO, CENTRO, nivel);
		assert.equal(ilhada.status, "destino-ilhado", `status ${ilhada.status}`);
		assert.equal(ilhada.segura, false);
		assert.ok(ilhada.pontoAncoraSegura, "âncora presente");
		assert.ok(
			ilhada.pontoAncoraSegura.cota > nivel,
			`âncora cota ${ilhada.pontoAncoraSegura.cota} <= nível ${nivel}`,
		);
		assert.equal(avaliarRotaExterna(grafoReal, ilhada.coordsCarro, nivel).cruzaBloqueio, false);
		console.log(
			`  nível ${nivel}: seca ${seca.status} ${seca.distanciaM} m; ` +
				`ilhada restante ${ilhada.distanciaRestanteMetros} m, âncora ${ilhada.pontoAncoraSegura.nomeRua} cota ${ilhada.pontoAncoraSegura.cota}`,
		);
	});
}

teste("malha real 21 m: Centro→Estrela é destino-ilhado, não sem-rota/OSRM", () => {
	// Regressão da batelada: âncora a >3 km do destino caía em
	// sem-rota-malha e a interface buscava rota externa em cheia.
	const r = calcularRota(grafoReal, CENTRO, ESTRELA, 21);
	assert.equal(r.status, "destino-ilhado");
	assert.ok(r.distanciaRestanteMetros > 3000, `restante ${r.distanciaRestanteMetros}`);
	assert.equal(r.destinoDesconectadoMalha, false);
	assert.equal(r.motivoIlhado, "barreira-bloqueada");
	assert.ok(r.pontoAncoraSegura.cota > 21);
	// Rota até a âncora é só o trecho seco alcançável; avaliar por
	// proximidade acusaria a rua bloqueada do cruzamento da âncora.
	assert.ok(r.distanciaM < 500, `distancia até âncora ${r.distanciaM}`);
});

teste("malha real 25/29 m: Centro→Americano é origem-ilhada com âncora seca", () => {
	for (const nivel of [25, 29]) {
		const r = calcularRota(grafoReal, CENTRO, AMERICANO, nivel);
		assert.equal(r.status, "origem-ilhada", `nível ${nivel}: ${r.status}`);
		assert.ok(r.pontoAncoraSegura.cota > nivel, `âncora cota ${r.pontoAncoraSegura.cota}`);
		// Idem 33,67 m: proximidade da âncora com rua bloqueada do
		// cruzamento não é travessia; não usar avaliarRotaExterna aqui.
	}
});

teste("malha real: índice espacial presente e encaixe/avaliação rápidos", () => {
	assert.ok(grafoReal.indiceEspacial.grade.size > 1000);
	let t = Date.now();
	for (let i = 0; i < 20; i++) encaixarNaMalha(grafoReal, CENTRO);
	const msEncaixe = Date.now() - t;
	assert.ok(msEncaixe < 500, `20 encaixes em ${msEncaixe} ms (varredura linear?)`);
	const rota = calcularRota(grafoReal, CENTRO, ESTRELA, 19);
	t = Date.now();
	const avaliacao = avaliarRotaExterna(grafoReal, rota.coordsCarro, 19);
	const msAvaliacao = Date.now() - t;
	assert.equal(avaliacao.cruzaBloqueio, false);
	assert.ok(msAvaliacao < 1000, `avaliação externa em ${msAvaliacao} ms`);
	console.log(`  índice: 20 encaixes ${msEncaixe} ms, avaliação externa ${msAvaliacao} ms`);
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
