/**
 * Roteador próprio do Na Cota sobre a malha calibrada de ruas.
 *
 * Substitui a heurística antiga (OSRM + teste de proximidade a vértices
 * bloqueados + corredores fixos), que não garantia rota seca nem
 * otimalidade e rotulava "100% segura" uma rota calculada sem leitura
 * do rio ou cruzando trecho dentro da incerteza da cota.
 *
 * Modelo:
 * - Grafo construído uma vez a partir dos segmentos calibrados
 *   (segmentosBase: { nome, cota na régua ANA ou null, ponte, coords }).
 *   Interseções entre segmentos viram nós; vértices a até 15 m de outro
 *   segmento (T sem nó na base) e extremidades a até 12 m ganham
 *   conector curto com a cota mais restritiva dos dois lados. Ponte não
 *   conecta por cima de rua: interseção envolvendo ponte é ignorada
 *   (tabuleiro sobre via alagada não é cruzamento).
 * - Dijkstra com custo = distância × fator de incerteza. Segmento
 *   bloqueado (margem = cota − nível ≤ 0) é excluído. Segmento incerto
 *   (0 < margem ≤ incerteza do trecho: ±0,5 m mancha, ±1–2 m DEM, ±3 m ponte)
 *   paga penalidade crescente até 4× o comprimento, então o roteador
 *   prefere desvio seco e só cruza incerto se não houver alternativa
 *   razoável — e aí a rota sai rotulada "com trecho incerto".
 *   Segmento sem cota é incerto (nunca presumido seco).
 * - Sem nível (sem leitura oficial e sem simulação) não há rota:
 *   status "sem-leitura", nenhum nível 0 silencioso.
 * - Destino ilhado: rota até o ponto seco alcançável mais próximo do
 *   destino, sem atravessar água; o restante é distância em linha reta
 *   declarada como tal. Origem ilhada: diagnóstico próprio e rota a
 *   partir do ponto seco mais próximo da origem (fuga), nunca
 *   diagnosticada como destino ilhado.
 * - Fora da malha (acesso > 300 m até a rua calibrada mais próxima) o
 *   roteador não inventa: devolve "fora-da-malha" e quem chama decide
 *   o fallback declarado (OSRM), avaliado por avaliarRotaExterna.
 */

// Incertezas adotadas (mesmas de cotas.js / popup de ponte).
export const INCERTEZA_RUA_M = 1.0;
export const INCERTEZA_PONTE_M = 3.0;

// Acesso máximo (linha reta) do ponto até a malha para ainda rotear
// pelo grafo; acima disso é fora da área monitorada.
const ACESSO_MAX_M = 300;
// Acima disso o acesso é avisado como trecho fora da malha calibrada.
const ACESSO_AVISO_M = 75;
// Velocidade média urbana assumida só para o tempo estimado exibido.
const VELOCIDADE_MEDIA_M_MIN = 500; // 30 km/h

const LAT0 = -29.47;
const LON0 = -51.95;
const M_POR_GRAU_LAT = 110850;
const M_POR_GRAU_LON = 96700;

const projetar = ([lat, lon]) => ({
	x: (lon - LON0) * M_POR_GRAU_LON,
	y: (lat - LAT0) * M_POR_GRAU_LAT,
});
const desprojetar = ({ x, y }) => [
	LAT0 + y / M_POR_GRAU_LAT,
	LON0 + x / M_POR_GRAU_LON,
];
const distM = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function incertezaDe(aresta) {
	if (Number.isFinite(Number(aresta.incerteza)) && aresta.incerteza !== null && aresta.incerteza !== undefined) {
		return Number(aresta.incerteza);
	}
	return aresta.ponte ? INCERTEZA_PONTE_M : INCERTEZA_RUA_M;
}

/** "bloqueada" | "incerta" | "livre" | "sem-cota" para um nível dado. */
export function estadoAresta(aresta, nivel) {
	if (aresta.cota === null || aresta.cota === undefined) return "sem-cota";
	const margem = aresta.cota - nivel;
	if (margem <= 0) return "bloqueada";
	if (margem <= incertezaDe(aresta)) return "incerta";
	return "livre";
}

/**
 * Fator de custo por metro: 1 em trecho livre, crescendo até 4× quando
 * a margem tende a 0 dentro da faixa de incerteza. Sem cota: 2×.
 * Bloqueada não entra no grafo de busca (Infinity).
 */
export function fatorCusto(aresta, nivel) {
	const estado = estadoAresta(aresta, nivel);
	if (estado === "bloqueada") return Infinity;
	if (estado === "livre") return 1;
	if (estado === "sem-cota") return 2;
	const margem = aresta.cota - nivel;
	const fracao = 1 - margem / incertezaDe(aresta); // 0 na borda, 1 junto à água
	return 1 + 3 * fracao * fracao;
}

/* ------------------------------------------------------------------ */
/* Construção do grafo                                                 */
/* ------------------------------------------------------------------ */

export function construirGrafo(segmentosBase) {
	// Arestas brutas: cada par de vértices consecutivos de um segmento.
	const brutas = [];
	for (const seg of segmentosBase || []) {
		if (!seg.coords || seg.coords.length < 2) continue;
		for (let i = 0; i + 1 < seg.coords.length; i++) {
			const a = projetar(seg.coords[i]);
			const b = projetar(seg.coords[i + 1]);
			if (distM(a, b) < 0.5) continue;
			brutas.push({
				a,
				b,
				cota: seg.cota ?? null,
				incerteza: seg.incerteza ?? null,
				classe: seg.classe || null,
				fonte: seg.fonte || null,
				ponte: Boolean(seg.ponte),
				nome: seg.nome || null,
			});
		}
	}

	// Grade espacial para interseções e snaps sem custo quadrático.
	const CELULA = 60;
	const grade = new Map();
	const chaveCelula = (x, y) => `${Math.floor(x / CELULA)}:${Math.floor(y / CELULA)}`;
	brutas.forEach((e, i) => {
		const x0 = Math.floor(Math.min(e.a.x, e.b.x) / CELULA);
		const x1 = Math.floor(Math.max(e.a.x, e.b.x) / CELULA);
		const y0 = Math.floor(Math.min(e.a.y, e.b.y) / CELULA);
		const y1 = Math.floor(Math.max(e.a.y, e.b.y) / CELULA);
		for (let x = x0; x <= x1; x++) {
			for (let y = y0; y <= y1; y++) {
				const k = `${x}:${y}`;
				if (!grade.has(k)) grade.set(k, []);
				grade.get(k).push(i);
			}
		}
	});

	// Cortes (splits) por aresta bruta: pontos onde outra rua cruza ou
	// onde um vértice próximo encosta.
	const cortes = brutas.map(() => []);
	const intersecao = (p, p2, q, q2) => {
		const r = { x: p2.x - p.x, y: p2.y - p.y };
		const s = { x: q2.x - q.x, y: q2.y - q.y };
		const den = r.x * s.y - r.y * s.x;
		if (Math.abs(den) < 1e-9) return null;
		const qp = { x: q.x - p.x, y: q.y - p.y };
		const t = (qp.x * s.y - qp.y * s.x) / den;
		const u = (qp.x * r.y - qp.y * r.x) / den;
		return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
	};
	const paresVistos = new Set();
	for (const lista of grade.values()) {
		for (let ii = 0; ii < lista.length; ii++) {
			for (let jj = ii + 1; jj < lista.length; jj++) {
				const i = lista[ii];
				const j = lista[jj];
				const chavePar = i < j ? `${i}:${j}` : `${j}:${i}`;
				if (paresVistos.has(chavePar)) continue;
				paresVistos.add(chavePar);
				const e1 = brutas[i];
				const e2 = brutas[j];
				// Ponte/viaduto cruza por cima: não é cruzamento viário.
				if (e1.ponte || e2.ponte) continue;
				if (
					Math.max(e1.a.x, e1.b.x) < Math.min(e2.a.x, e2.b.x) ||
					Math.max(e2.a.x, e2.b.x) < Math.min(e1.a.x, e1.b.x) ||
					Math.max(e1.a.y, e1.b.y) < Math.min(e2.a.y, e2.b.y) ||
					Math.max(e2.a.y, e2.b.y) < Math.min(e1.a.y, e1.b.y)
				) continue;
				const hit = intersecao(e1.a, e1.b, e2.a, e2.b);
				if (!hit) continue;
				const pt = {
					x: e1.a.x + hit.t * (e1.b.x - e1.a.x),
					y: e1.a.y + hit.t * (e1.b.y - e1.a.y),
				};
				cortes[i].push({ t: hit.t, pt });
				cortes[j].push({ t: hit.u, pt });
			}
		}
	}

	const projetarNoSegmento = (p, a, b) => {
		const vx = b.x - a.x;
		const vy = b.y - a.y;
		const L2 = vx * vx + vy * vy;
		const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / L2));
		const q = { x: a.x + t * vx, y: a.y + t * vy };
		return { t, q, dist: distM(p, q) };
	};

	// Vértices únicos e suas arestas, para conectores de T e de ponta.
	const vertices = new Map(); // chave -> { pt, arestas:Set }
	const chavePt = (p) => `${Math.round(p.x * 2) / 2}:${Math.round(p.y * 2) / 2}`;
	brutas.forEach((e, i) => {
		for (const p of [e.a, e.b]) {
			const k = chavePt(p);
			if (!vertices.has(k)) vertices.set(k, { pt: p, arestas: new Set() });
			vertices.get(k).arestas.add(i);
		}
	});
	const incertezaMaisRestritiva = (indices, extra) => {
		const vals = [...indices].map((i) => incertezaDe(brutas[i]))
			.concat(extra === undefined ? [] : [incertezaDe(extra)]);
		return vals.length ? Math.max(...vals) : null;
	};
	const cotaMaisRestritiva = (indices, extra) => {
		const cotas = [...indices]
			.map((i) => brutas[i].cota)
			.concat(extra === undefined ? [] : [extra])
			.filter((c) => c !== null && c !== undefined);
		return cotas.length ? Math.min(...cotas) : null;
	};

	const conectores = [];
	// Vértice a até 15 m do interior de outro segmento: T sem nó.
	for (const { pt, arestas } of vertices.values()) {
		let melhor = null;
		for (const i of grade.get(chaveCelula(pt.x, pt.y)) || []) {
			const e = brutas[i];
			if (e.ponte) continue;
			if (chavePt(e.a) === chavePt(pt) || chavePt(e.b) === chavePt(pt)) continue;
			const proj = projetarNoSegmento(pt, e.a, e.b);
			if (proj.dist <= 15 && proj.t > 0.01 && proj.t < 0.99) {
				if (!melhor || proj.dist < melhor.dist) melhor = { ...proj, i };
			}
		}
		if (melhor) {
			cortes[melhor.i].push({ t: melhor.t, pt: melhor.q });
			conectores.push({
				a: pt,
				b: melhor.q,
				cota: cotaMaisRestritiva(arestas, brutas[melhor.i].cota),
				incerteza: incertezaMaisRestritiva(arestas, brutas[melhor.i]),
				ponte: false,
				nome: null,
				conector: true,
			});
		}
	}
	// Extremidades a até 12 m uma da outra: vão curto entre trechos.
	const gradeVert = new Map();
	for (const v of vertices.values()) {
		const k = `${Math.floor(v.pt.x / 20)}:${Math.floor(v.pt.y / 20)}`;
		if (!gradeVert.has(k)) gradeVert.set(k, []);
		gradeVert.get(k).push(v);
	}
	for (const v of vertices.values()) {
		const ci = Math.floor(v.pt.x / 20);
		const cj = Math.floor(v.pt.y / 20);
		for (let di = -1; di <= 1; di++) {
			for (let dj = -1; dj <= 1; dj++) {
				for (const outro of gradeVert.get(`${ci + di}:${cj + dj}`) || []) {
					if (chavePt(outro.pt) <= chavePt(v.pt)) continue;
					const d = distM(v.pt, outro.pt);
					if (d > 0 && d <= 12) {
						conectores.push({
							a: v.pt,
							b: outro.pt,
							cota: cotaMaisRestritiva(new Set([...v.arestas, ...outro.arestas])),
							incerteza: incertezaMaisRestritiva(new Set([...v.arestas, ...outro.arestas])),
							ponte: false,
							nome: null,
							conector: true,
						});
					}
				}
			}
		}
	}

	// Nós e adjacência finais.
	const nos = []; // { x, y, lat, lon }
	const idNo = new Map();
	const obterNo = (p) => {
		const k = chavePt(p);
		if (!idNo.has(k)) {
			const [lat, lon] = desprojetar(p);
			idNo.set(k, nos.length);
			nos.push({ x: p.x, y: p.y, lat, lon });
		}
		return idNo.get(k);
	};
	const adj = [];
	const arestas = []; // { de, para, comprimento, cota, ponte, nome, conector }
	const adicionarAresta = (p, q, meta) => {
		const de = obterNo(p);
		const para = obterNo(q);
		if (de === para) return;
		const comprimento = distM(nos[de], nos[para]);
		if (comprimento < 0.5) return;
		const aresta = { de, para, comprimento, ...meta };
		const idx = arestas.length;
		arestas.push(aresta);
		if (!adj[de]) adj[de] = [];
		if (!adj[para]) adj[para] = [];
		adj[de].push({ para, aresta: idx });
		adj[para].push({ para: de, aresta: idx });
	};
	brutas.forEach((e, i) => {
		const pontos = [{ t: 0, pt: e.a }, ...cortes[i].sort((a, b) => a.t - b.t), { t: 1, pt: e.b }];
		const dedup = [];
		for (const p of pontos) {
			if (dedup.length && Math.abs(p.t - dedup[dedup.length - 1].t) < 1e-6) continue;
			dedup.push(p);
		}
		for (let k = 0; k + 1 < dedup.length; k++) {
			adicionarAresta(dedup[k].pt, dedup[k + 1].pt, {
				cota: e.cota,
				incerteza: e.incerteza ?? null,
				classe: e.classe || null,
				fonte: e.fonte || null,
				ponte: e.ponte,
				nome: e.nome,
				conector: false,
			});
		}
	});
	for (const c of conectores) {
		adicionarAresta(c.a, c.b, { cota: c.cota, incerteza: c.incerteza ?? null, ponte: false, nome: null, conector: true });
	}
	for (let i = 0; i < nos.length; i++) if (!adj[i]) adj[i] = [];

	return { nos, adj, arestas };
}

/* ------------------------------------------------------------------ */
/* Busca                                                               */
/* ------------------------------------------------------------------ */

function dijkstra(grafo, fontes, nivel) {
	const n = grafo.nos.length;
	const custo = new Array(n).fill(Infinity);
	const distancia = new Array(n).fill(Infinity); // metros reais no grafo
	const anterior = new Array(n).fill(null); // { de, aresta }
	const incerto = new Array(n).fill(false);
	// Heap binário simples por custo.
	const heapCusto = [];
	const heapNo = [];
	const empurrar = (c, no) => {
		heapCusto.push(c);
		heapNo.push(no);
		let i = heapCusto.length - 1;
		while (i > 0) {
			const pai = (i - 1) >> 1;
			if (heapCusto[pai] <= heapCusto[i]) break;
			[heapCusto[pai], heapCusto[i]] = [heapCusto[i], heapCusto[pai]];
			[heapNo[pai], heapNo[i]] = [heapNo[i], heapNo[pai]];
			i = pai;
		}
	};
	const retirar = () => {
		const topoC = heapCusto[0];
		const topoN = heapNo[0];
		const ultC = heapCusto.pop();
		const ultN = heapNo.pop();
		if (heapCusto.length) {
			heapCusto[0] = ultC;
			heapNo[0] = ultN;
			let i = 0;
			for (;;) {
				const e = 2 * i + 1;
				const d = e + 1;
				let menor = i;
				if (e < heapCusto.length && heapCusto[e] < heapCusto[menor]) menor = e;
				if (d < heapCusto.length && heapCusto[d] < heapCusto[menor]) menor = d;
				if (menor === i) break;
				[heapCusto[menor], heapCusto[i]] = [heapCusto[i], heapCusto[menor]];
				[heapNo[menor], heapNo[i]] = [heapNo[i], heapNo[menor]];
				i = menor;
			}
		}
		return [topoC, topoN];
	};

	for (const f of fontes) {
		if (f.custo < custo[f.no]) {
			custo[f.no] = f.custo;
			distancia[f.no] = f.distancia;
			incerto[f.no] = Boolean(f.incerto);
			anterior[f.no] = f.anterior || null;
			empurrar(f.custo, f.no);
		}
	}
	while (heapCusto.length) {
		const [c, u] = retirar();
		if (c > custo[u]) continue;
		for (const { para, aresta: idx } of grafo.adj[u]) {
			const aresta = grafo.arestas[idx];
			const fator = fatorCusto(aresta, nivel);
			if (!Number.isFinite(fator)) continue; // bloqueada: fora da busca
			const novoCusto = c + aresta.comprimento * fator;
			if (novoCusto < custo[para]) {
				custo[para] = novoCusto;
				distancia[para] = distancia[u] + aresta.comprimento;
				incerto[para] = incerto[u] || estadoAresta(aresta, nivel) !== "livre";
				anterior[para] = { de: u, aresta: idx };
				empurrar(novoCusto, para);
			}
		}
	}
	return { custo, distancia, anterior, incerto };
}

function reconstruirNos(anterior, alvo) {
	const nos = [];
	let atual = alvo;
	while (atual !== null && atual !== undefined) {
		nos.push(atual);
		atual = anterior[atual]?.de;
		if (atual !== undefined && nos.length > 100000) break;
	}
	return nos.reverse();
}

/** Aresta do grafo mais próxima do ponto, com projeção e acesso. */
export function encaixarNaMalha(grafo, ponto) {
	const p = projetar(ponto);
	let melhor = null;
	for (let i = 0; i < grafo.arestas.length; i++) {
		const e = grafo.arestas[i];
		const a = grafo.nos[e.de];
		const b = grafo.nos[e.para];
		const vx = b.x - a.x;
		const vy = b.y - a.y;
		const L2 = vx * vx + vy * vy;
		const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / L2));
		const q = { x: a.x + t * vx, y: a.y + t * vy };
		const d = distM(p, q);
		if (!melhor || d < melhor.distanciaAcesso) {
			melhor = { aresta: i, t, projecao: q, distanciaAcesso: d };
		}
	}
	if (!melhor) return null;
	melhor.coordProjecao = desprojetar(melhor.projecao);
	return melhor;
}

const fontesDoEncaixe = (grafo, encaixe, nivel) => {
	const e = grafo.arestas[encaixe.aresta];
	if (estadoAresta(e, nivel) === "bloqueada") return [];
	const fator = fatorCusto(e, nivel);
	const incerto = estadoAresta(e, nivel) !== "livre";
	return [
		{
			no: e.de,
			custo: encaixe.t * e.comprimento * fator,
			distancia: encaixe.t * e.comprimento,
			incerto,
		},
		{
			no: e.para,
			custo: (1 - encaixe.t) * e.comprimento * fator,
			distancia: (1 - encaixe.t) * e.comprimento,
			incerto,
		},
	];
};

const noSeco = (grafo, no, nivel, margemMinimaExtra) =>
	grafo.adj[no].some(({ aresta }) => {
		const e = grafo.arestas[aresta];
		return e.cota !== null && e.cota - nivel > incertezaDe(e) + margemMinimaExtra;
	});

const nomeRuaDoNo = (grafo, no) => {
	for (const { aresta } of grafo.adj[no]) {
		const e = grafo.arestas[aresta];
		if (e.nome) return { nomeRua: e.nome, cota: e.cota };
	}
	return { nomeRua: null, cota: null };
};

function montarResultado(base, coordsCarro, distanciaMTotal, extras = {}) {
	const coords = [];
	for (const c of coordsCarro) {
		const ult = coords[coords.length - 1];
		if (!ult || Math.hypot((c[0] - ult[0]) * M_POR_GRAU_LAT, (c[1] - ult[1]) * M_POR_GRAU_LON) > 1) {
			coords.push(c);
		}
	}
	return {
		...base,
		coords,
		coordsCarro: coords,
		distanciaM: Math.round(distanciaMTotal),
		distancia: (distanciaMTotal / 1000).toFixed(1),
		tempo: distanciaMTotal > 0 ? Math.max(1, Math.round(distanciaMTotal / VELOCIDADE_MEDIA_M_MIN)) : 0,
		...extras,
	};
}

/**
 * Calcula a rota pelo grafo. origem/destino: [lat, lon].
 * Retorna sempre um objeto com status; nunca afirma segurança sem dado.
 */
export function calcularRota(grafo, origem, destino, nivel) {
	if (nivel === null || nivel === undefined || !Number.isFinite(Number(nivel))) {
		return {
			status: "sem-leitura",
			erro: "Sem leitura do rio agora: não dá para afirmar uma rota segura. Aguarde a leitura oficial ou use o simulador.",
		};
	}
	const nivelNum = Number(nivel);
	const pOrigem = projetar(origem);
	const pDestino = projetar(destino);
	if (distM(pOrigem, pDestino) < 25) {
		return montarResultado(
			{
				status: "mesmo-ponto",
				segura: false,
				trechoIncerto: false,
				foraCobertura: false,
				avisos: ["Origem e destino estão praticamente no mesmo lugar."],
				pontoParada: null,
				pontoAncoraSegura: null,
				distanciaRestanteMetros: 0,
			},
			[origem, destino],
			distM(pOrigem, pDestino),
		);
	}

	const encaixeO = encaixarNaMalha(grafo, origem);
	const encaixeD = encaixarNaMalha(grafo, destino);
	if (!encaixeO || !encaixeD || encaixeO.distanciaAcesso > ACESSO_MAX_M || encaixeD.distanciaAcesso > ACESSO_MAX_M) {
		return {
			status: "fora-da-malha",
			segura: false,
			trechoIncerto: false,
			foraCobertura: true,
			avisos: ["Origem ou destino fora da área monitorada (malha calibrada de Lajeado/Estrela)."],
			acessoOrigemM: encaixeO ? Math.round(encaixeO.distanciaAcesso) : null,
			acessoDestinoM: encaixeD ? Math.round(encaixeD.distanciaAcesso) : null,
		};
	}

	const avisos = [];
	const foraCobertura =
		encaixeO.distanciaAcesso > ACESSO_AVISO_M || encaixeD.distanciaAcesso > ACESSO_AVISO_M;
	if (foraCobertura) {
		avisos.push("Trecho inicial/final fora da malha calibrada: essa parte não foi verificada contra enchente.");
	}
	const arestaO = grafo.arestas[encaixeO.aresta];
	const arestaD = grafo.arestas[encaixeD.aresta];
	const origemBloqueada = estadoAresta(arestaO, nivelNum) === "bloqueada";
	const destinoBloqueado = estadoAresta(arestaD, nivelNum) === "bloqueada";

	// Caso direto na mesma aresta seca.
	if (encaixeO.aresta === encaixeD.aresta && !origemBloqueada) {
		const trecho = Math.abs(encaixeD.t - encaixeO.t) * arestaO.comprimento;
		const incerto = estadoAresta(arestaO, nivelNum) !== "livre";
		return montarResultado(
			{
				status: incerto ? "incerta" : "ok",
				segura: !incerto,
				trechoIncerto: incerto,
				foraCobertura,
				avisos: incerto
					? [...avisos, "Rota com trecho incerto: margem dentro da incerteza da cota estimada."]
					: avisos,
				pontoParada: null,
				pontoAncoraSegura: null,
				distanciaRestanteMetros: 0,
			},
			[origem, encaixeO.coordProjecao, encaixeD.coordProjecao, destino],
			encaixeO.distanciaAcesso + trecho + encaixeD.distanciaAcesso,
		);
	}

	const buscaO = dijkstra(grafo, fontesDoEncaixe(grafo, encaixeO, nivelNum), nivelNum);

	// Chegada normal ao destino.
	if (!destinoBloqueado) {
		const fatorD = fatorCusto(arestaD, nivelNum);
		const candidatos = [
			{ no: arestaD.de, resto: encaixeD.t * arestaD.comprimento },
			{ no: arestaD.para, resto: (1 - encaixeD.t) * arestaD.comprimento },
		]
			.filter((c) => Number.isFinite(buscaO.custo[c.no]))
			.map((c) => ({ ...c, total: buscaO.custo[c.no] + c.resto * fatorD }))
			.sort((a, b) => a.total - b.total);
		if (candidatos.length) {
			const alvo = candidatos[0];
			const nosRota = reconstruirNos(buscaO.anterior, alvo.no);
			const incerto =
				buscaO.incerto[alvo.no] || estadoAresta(arestaD, nivelNum) !== "livre";
			return montarResultado(
				{
					status: incerto ? "incerta" : "ok",
					segura: !incerto,
					trechoIncerto: incerto,
					foraCobertura,
					avisos: incerto
						? [...avisos, "Rota com trecho incerto: margem dentro da incerteza da cota do trecho (mancha oficial ±0,5 m; modelo de terreno ±1 m ou mais; ponte ±3 m)."]
						: avisos,
					pontoParada: null,
					pontoAncoraSegura: null,
					distanciaRestanteMetros: 0,
				},
				[
					origem,
					encaixeO.coordProjecao,
					...nosRota.map((no) => [grafo.nos[no].lat, grafo.nos[no].lon]),
					encaixeD.coordProjecao,
					destino,
				],
				encaixeO.distanciaAcesso +
					buscaO.distancia[alvo.no] +
					alvo.resto +
					encaixeD.distanciaAcesso,
			);
		}
	}

	// Sem chegada normal: diagnóstico por lado.
	if (!origemBloqueada && (destinoBloqueado || true)) {
		// Destino ilhado (ou inalcançável a partir da origem): ponto seco
		// alcançável mais próximo do destino, sem atravessar água.
		let melhorAncora = null;
		for (let no = 0; no < grafo.nos.length; no++) {
			if (!Number.isFinite(buscaO.custo[no])) continue;
			const dDestino = distM(grafo.nos[no], pDestino);
			if (dDestino > 3000) continue;
			const seco = noSeco(grafo, no, nivelNum, 0);
			const margemPositiva = grafo.adj[no].some(({ aresta }) => {
				const e = grafo.arestas[aresta];
				return e.cota !== null && e.cota - nivelNum > 0;
			});
			if (!margemPositiva) continue;
			const score = dDestino + 0.25 * buscaO.distancia[no] + (seco ? 0 : 500);
			if (!melhorAncora || score < melhorAncora.score) {
				melhorAncora = { no, score, dDestino, seco };
			}
		}
		if (melhorAncora && (destinoBloqueado || melhorAncora.dDestino > 60)) {
			const nosRota = reconstruirNos(buscaO.anterior, melhorAncora.no);
			const ancoraCoord = [grafo.nos[melhorAncora.no].lat, grafo.nos[melhorAncora.no].lon];
			const { nomeRua, cota } = nomeRuaDoNo(grafo, melhorAncora.no);
			return montarResultado(
				{
					status: "destino-ilhado",
					segura: false,
					trechoIncerto: buscaO.incerto[melhorAncora.no] || !melhorAncora.seco,
					foraCobertura,
					avisos: [
						...avisos,
						"Destino sem acesso seco neste nível. Rota até o ponto seco alcançável mais próximo; o restante não é transitável com segurança.",
					],
					pontoParada: ancoraCoord,
					pontoAncoraSegura: {
						coord: ancoraCoord,
						nomeRua,
						cota: cota === null ? null : Math.round(cota * 10) / 10,
					},
					distanciaRestanteMetros: Math.round(melhorAncora.dDestino),
				},
				[
					origem,
					encaixeO.coordProjecao,
					...nosRota.map((no) => [grafo.nos[no].lat, grafo.nos[no].lon]),
				],
				encaixeO.distanciaAcesso + buscaO.distancia[melhorAncora.no],
				{ coordsBloqueado: [ancoraCoord, destino] },
			);
		}
	}

	if (origemBloqueada && !destinoBloqueado) {
		// Origem ilhada: rota de fuga a partir do ponto seco mais próximo
		// da origem que alcança o destino (busca a partir do destino,
		// grafo não dirigido).
		const buscaD = dijkstra(grafo, fontesDoEncaixe(grafo, encaixeD, nivelNum), nivelNum);
		let melhorAncora = null;
		for (let no = 0; no < grafo.nos.length; no++) {
			if (!Number.isFinite(buscaD.custo[no])) continue;
			const dOrigem = distM(grafo.nos[no], pOrigem);
			if (dOrigem > 3000) continue;
			if (!noSeco(grafo, no, nivelNum, 0)) continue;
			const score = dOrigem + 0.25 * buscaD.distancia[no];
			if (!melhorAncora || score < melhorAncora.score) {
				melhorAncora = { no, score, dOrigem };
			}
		}
		if (melhorAncora) {
			const nosRota = reconstruirNos(buscaD.anterior, melhorAncora.no).reverse();
			const ancoraCoord = [grafo.nos[melhorAncora.no].lat, grafo.nos[melhorAncora.no].lon];
			const { nomeRua, cota } = nomeRuaDoNo(grafo, melhorAncora.no);
			return montarResultado(
				{
					status: "origem-ilhada",
					segura: false,
					trechoIncerto: buscaD.incerto[melhorAncora.no],
					foraCobertura,
					avisos: [
						...avisos,
						"Origem em trecho bloqueado neste nível. Rota a partir do ponto seco mais próximo da origem; não atravesse o trecho alagado de carro.",
					],
					pontoParada: null,
					pontoInicioRota: ancoraCoord,
					pontoAncoraSegura: {
						coord: ancoraCoord,
						nomeRua,
						cota: cota === null ? null : Math.round(cota * 10) / 10,
					},
					distanciaRestanteMetros: Math.round(melhorAncora.dOrigem),
				},
				[
					ancoraCoord,
					...nosRota.map((no) => [grafo.nos[no].lat, grafo.nos[no].lon]),
					encaixeD.coordProjecao,
					destino,
				],
				buscaD.distancia[melhorAncora.no] + encaixeD.distanciaAcesso,
				{ coordsBloqueado: [origem, ancoraCoord] },
			);
		}
	}

	if (origemBloqueada && destinoBloqueado) {
		return {
			status: "ambos-ilhados",
			segura: false,
			trechoIncerto: false,
			foraCobertura,
			avisos: [
				...avisos,
				"Origem e destino em trechos bloqueados neste nível. Sem rota de carro sem atravessar água.",
			],
			pontoParada: null,
			pontoAncoraSegura: null,
			distanciaRestanteMetros: Math.round(distM(pOrigem, pDestino)),
		};
	}

	return {
		status: "sem-rota-malha",
		origemBloqueada,
		destinoBloqueado,
		segura: false,
		trechoIncerto: false,
		foraCobertura: true,
		avisos: [
			...avisos,
			"Sem caminho pela malha calibrada entre esses pontos neste nível.",
		],
		pontoParada: null,
		pontoAncoraSegura: null,
		distanciaRestanteMetros: Math.round(distM(pOrigem, pDestino)),
	};
}

/**
 * Avalia uma rota externa (OSRM, fallback declarado fora da malha):
 * cruza bloqueio conhecido? passa por trecho incerto? que fração está
 * dentro da malha calibrada? Amostragem a cada ~20 m contra as arestas
 * do grafo (distância ponto-segmento, não só vértices).
 */
export function avaliarRotaExterna(grafo, coordsLatLon, nivel) {
	if (!coordsLatLon || coordsLatLon.length < 2 || !Number.isFinite(Number(nivel))) {
		return { cruzaBloqueio: false, trechoIncerto: false, coberturaFracao: 0 };
	}
	const nivelNum = Number(nivel);
	const amostras = [];
	for (let i = 0; i + 1 < coordsLatLon.length; i++) {
		const a = projetar(coordsLatLon[i]);
		const b = projetar(coordsLatLon[i + 1]);
		const L = distM(a, b);
		const passos = Math.max(1, Math.ceil(L / 20));
		for (let k = 0; k < passos; k++) {
			amostras.push({
				x: a.x + ((b.x - a.x) * k) / passos,
				y: a.y + ((b.y - a.y) * k) / passos,
				peso: L / passos,
			});
		}
	}
	let cruzaBloqueio = false;
	let trechoIncerto = false;
	let pesoTotal = 0;
	let pesoCoberto = 0;
	for (const amostra of amostras) {
		pesoTotal += amostra.peso;
		let menorDist = Infinity;
		let estadoPerto = null;
		for (const e of grafo.arestas) {
			const a = grafo.nos[e.de];
			const b = grafo.nos[e.para];
			if (
				amostra.x < Math.min(a.x, b.x) - 45 ||
				amostra.x > Math.max(a.x, b.x) + 45 ||
				amostra.y < Math.min(a.y, b.y) - 45 ||
				amostra.y > Math.max(a.y, b.y) + 45
			) continue;
			const vx = b.x - a.x;
			const vy = b.y - a.y;
			const L2 = vx * vx + vy * vy;
			const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((amostra.x - a.x) * vx + (amostra.y - a.y) * vy) / L2));
			const d = Math.hypot(amostra.x - (a.x + t * vx), amostra.y - (a.y + t * vy));
			if (d < menorDist) {
				menorDist = d;
				estadoPerto = estadoAresta(e, nivelNum);
			}
			if (d <= 12 && estadoAresta(e, nivelNum) === "bloqueada") cruzaBloqueio = true;
			if (d <= 12 && estadoAresta(e, nivelNum) !== "livre" && estadoAresta(e, nivelNum) !== "bloqueada") {
				trechoIncerto = true;
			}
		}
		if (menorDist <= 40) pesoCoberto += amostra.peso;
	}
	return {
		cruzaBloqueio,
		trechoIncerto,
		coberturaFracao: pesoTotal > 0 ? pesoCoberto / pesoTotal : 0,
	};
}

/** Rótulo honesto do resultado para a interface (nunca "100% segura"). */
export function rotuloRota(resultado) {
	if (!resultado) return "";
	if (resultado.desatualizada) return "Nível mudou — recalculando a rota…";
	switch (resultado.status) {
		case "ok":
			return "Sem bloqueio conhecido neste nível";
		case "incerta":
			return "Rota com trecho incerto";
		case "destino-ilhado":
			return "Destino ilhado: rota até o ponto seco mais próximo";
		case "origem-ilhada":
			return "Origem ilhada: rota a partir do ponto seco mais próximo";
		case "ambos-ilhados":
			return "Origem e destino ilhados neste nível";
		case "externa":
			return resultado.cruzaBloqueio
				? "Fora da área monitorada — cruza bloqueio conhecido"
				: "Fora da área monitorada — sem verificação completa";
		case "mesmo-ponto":
			return "Origem e destino no mesmo lugar";
		default:
			return "Rota calculada";
	}
}
