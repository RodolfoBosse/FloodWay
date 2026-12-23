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
 *   declarada como tal. Sem teto de distância para a âncora: destino
 *   inalcançável com origem seca é destino-ilhado mesmo a quilômetros
 *   ou a poucos metros (componente seco desconectado na malha é
 *   declarado como tal, não vira rota externa atravessando a cheia).
 *   Origem ilhada: diagnóstico próprio e rota a partir do ponto seco
 *   mais próximo da origem (fuga), nunca diagnosticada como destino
 *   ilhado. "sem-rota-malha" só quando não há âncora seca alcançável.
 * - Acesso fora da malha calibrada (> 75 m em linha reta até a rua)
 *   nunca sai "segura", mesmo com status "ok": o trecho de acesso não
 *   foi verificado contra enchente.
 * - Dependência de trecho classe C / dem-sem-auditoria com cota < 36 m
 *   é declarada no resultado (dependeClasseC/trechoSemAuditoria +
 *   aviso) e trecho dem-sem-auditoria abaixo de 36 m paga penalidade
 *   de custo, para o roteador preferir desvio auditado comparável.
 * - Encaixe prefere rua a ponte (penalidade de distância na aresta de
 *   ponte): ponto sob o tabuleiro gruda na rua de baixo; ponto sobre
 *   a via da ponte, longe de qualquer rua, continua encaixando nela.
 *   Ponte sem classe/fonte é marcada classe D / ponte-tabuleiro ±3 m;
 *   a cota em si nunca é inventada nem corrigida aqui — ponte com
 *   cota < 19 m (sobre arroio, onde a régua do Taquari pode não
 *   representar o fechamento) é declarada no resultado quando a rota
 *   depende dela, e a revisão dessas cotas é trabalho de dado.
 * - Fora da malha (acesso > 300 m até a rua calibrada mais próxima) o
 *   roteador não inventa: devolve "fora-da-malha" e quem chama decide
 *   o fallback declarado (OSRM), avaliado por avaliarRotaExterna.
 * - Encaixe e avaliação externa usam grade espacial sobre as arestas
 *   (construída com o grafo), não varredura linear das ~40 mil arestas.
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
// Classe C / sem auditoria só é relevante para enchente abaixo do teto
// da mancha oficial (36 m): trecho classe C a 80 m não é risco de cheia
// nem deve poluir o rótulo de toda rota de morro.
export const COTA_CLASSE_C_RELEVANTE_M = 36;
// Penalidade de custo do trecho dem-sem-auditoria com cota < 36 m:
// desvio auditado até ~15% mais longo vence; sem alternativa comparável
// a rota usa o trecho e declara a dependência. Não altera bloqueio nem
// estado (livre/incerta) — só a preferência entre caminhos secos.
export const PENALIDADE_CLASSE_C_SEM_AUDITORIA = 1.15;
// Penalidade (m) somada à distância de aresta de ponte no encaixe:
// rua até 20 m mais longe que o tabuleiro ainda vence o encaixe.
export const PENALIDADE_ENCAIXE_PONTE_M = 20;
// Célula da grade espacial de arestas (encaixe/avaliação externa).
const CELULA_INDICE_M = 100;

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

/** Trecho dem-sem-auditoria com cota na faixa de enchente (< 36 m). */
export function ehTrechoSemAuditoria(aresta) {
	return (
		aresta.fonte === "dem-sem-auditoria" &&
		aresta.cota !== null &&
		aresta.cota !== undefined &&
		aresta.cota < COTA_CLASSE_C_RELEVANTE_M
	);
}

/**
 * Trecho classe C com cota < 36 m. dem-sem-auditoria é classe C por
 * construção (resolverCotaSegmento), mesmo se o campo classe faltar
 * numa fixture; mancha classe C / dem-estrela / dem-sem-mancha também
 * contam para a declaração, mas não pagam a penalidade de custo.
 */
export function ehTrechoClasseC(aresta) {
	if (aresta.cota === null || aresta.cota === undefined) return false;
	if (!(aresta.cota < COTA_CLASSE_C_RELEVANTE_M)) return false;
	return aresta.classe === "C" || ehTrechoSemAuditoria(aresta);
}

/** Ponte com cota estimada abaixo da cota de inundação (19 m). */
export function ehPonteCotaBaixa(aresta) {
	return Boolean(aresta.ponte) && aresta.cota !== null && aresta.cota !== undefined && aresta.cota < 19;
}

/**
 * Fator de custo por metro: 1 em trecho livre, crescendo até 4× quando
 * a margem tende a 0 dentro da faixa de incerteza. Sem cota: 2×.
 * Trecho dem-sem-auditoria com cota < 36 m multiplica o fator por
 * PENALIDADE_CLASSE_C_SEM_AUDITORIA (preferência, não bloqueio).
 * Bloqueada não entra no grafo de busca (Infinity).
 */
export function fatorCusto(aresta, nivel) {
	const estado = estadoAresta(aresta, nivel);
	if (estado === "bloqueada") return Infinity;
	const penalidade = ehTrechoSemAuditoria(aresta) ? PENALIDADE_CLASSE_C_SEM_AUDITORIA : 1;
	if (estado === "livre") return penalidade;
	if (estado === "sem-cota") return 2 * penalidade;
	const margem = aresta.cota - nivel;
	const fracao = 1 - margem / incertezaDe(aresta); // 0 na borda, 1 junto à água
	return (1 + 3 * fracao * fracao) * penalidade;
}

/* ------------------------------------------------------------------ */
/* Índice espacial e componentes topológicos                           */
/* ------------------------------------------------------------------ */

/**
 * Grade espacial sobre as arestas finais: cada aresta entra em todas as
 * células que sua caixa envolvente cobre. Consulta por quadrado ao
 * redor do ponto devolve só candidatas; aresta fora do quadrado está
 * mais longe que o raio consultado, por construção.
 */
function construirIndiceEspacial(nos, arestas) {
	const grade = new Map();
	arestas.forEach((e, i) => {
		const a = nos[e.de];
		const b = nos[e.para];
		const x0 = Math.floor(Math.min(a.x, b.x) / CELULA_INDICE_M);
		const x1 = Math.floor(Math.max(a.x, b.x) / CELULA_INDICE_M);
		const y0 = Math.floor(Math.min(a.y, b.y) / CELULA_INDICE_M);
		const y1 = Math.floor(Math.max(a.y, b.y) / CELULA_INDICE_M);
		for (let x = x0; x <= x1; x++) {
			for (let y = y0; y <= y1; y++) {
				const k = `${x}:${y}`;
				if (!grade.has(k)) grade.set(k, []);
				grade.get(k).push(i);
			}
		}
	});
	return { celulaM: CELULA_INDICE_M, grade };
}

/** Índices de aresta candidatas no quadrado [x±raio] × [y±raio]. */
function candidatasNoQuadrado(indice, x, y, raio, vistos = new Set()) {
	const novas = [];
	const x0 = Math.floor((x - raio) / indice.celulaM);
	const x1 = Math.floor((x + raio) / indice.celulaM);
	const y0 = Math.floor((y - raio) / indice.celulaM);
	const y1 = Math.floor((y + raio) / indice.celulaM);
	for (let cx = x0; cx <= x1; cx++) {
		for (let cy = y0; cy <= y1; cy++) {
			for (const i of indice.grade.get(`${cx}:${cy}`) || []) {
				if (!vistos.has(i)) {
					vistos.add(i);
					novas.push(i);
				}
			}
		}
	}
	return novas;
}

/** Índice do grafo; constrói e guarda se o grafo veio de fora. */
function obterIndiceEspacial(grafo) {
	if (!grafo.indiceEspacial) {
		grafo.indiceEspacial = construirIndiceEspacial(grafo.nos, grafo.arestas);
	}
	return grafo.indiceEspacial;
}

/**
 * Componente topológico de cada nó, ignorando cota/bloqueio: separa
 * "destino seco desconectado na malha" (falha de cobertura da malha,
 * sem caminho nem em nível baixo) de "há caminho na malha, mas ele
 * cruza trecho bloqueado neste nível" (barreira de água).
 */
function construirComponentesTopologicos(nos, adj) {
	const componente = new Array(nos.length).fill(-1);
	let atual = 0;
	for (let inicio = 0; inicio < nos.length; inicio++) {
		if (componente[inicio] !== -1) continue;
		const pilha = [inicio];
		componente[inicio] = atual;
		while (pilha.length) {
			const u = pilha.pop();
			for (const { para } of adj[u] || []) {
				if (componente[para] === -1) {
					componente[para] = atual;
					pilha.push(para);
				}
			}
		}
		atual++;
	}
	return componente;
}

function obterComponentesTopologicos(grafo) {
	if (!grafo.componentesTopologicos) {
		grafo.componentesTopologicos = construirComponentesTopologicos(grafo.nos, grafo.adj);
	}
	return grafo.componentesTopologicos;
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
			const ponte = Boolean(seg.ponte);
			brutas.push({
				a,
				b,
				cota: seg.cota ?? null,
				// Ponte é sempre classe D ±3 m (tabuleiro estimado pelas
				// cabeceiras), mesmo se o segmento chegar sem classe/
				// fonte/incerteza. A cota em si não é corrigida aqui:
				// ponte com cota < 19 m sobre arroio pode bloquear cedo
				// demais na régua do Taquari — revisão é de dado, e a
				// dependência é declarada no resultado da rota.
				incerteza: ponte
					? Math.max(INCERTEZA_PONTE_M, Number(seg.incerteza) || 0)
					: seg.incerteza ?? null,
				classe: seg.classe || (ponte ? "D" : null),
				fonte: seg.fonte || (ponte ? "ponte-tabuleiro" : null),
				ponte,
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
	// Conector herda a pior confiança dos lados que o justificam, para a
	// declaração de classe C/sem auditoria não sumir no trecho artificial
	// (a cota dele já é a mais restritiva dos dois lados). Classe D/fonte
	// de ponte não propagam: conector não é tabuleiro.
	const metaConector = (indices, extra) => {
		const lados = [...indices].map((i) => brutas[i]).concat(extra === undefined ? [] : [extra]);
		const semAuditoria = lados.some((e) => e.fonte === "dem-sem-auditoria");
		const classeC = lados.some((e) => e.classe === "C");
		return {
			classe: classeC || semAuditoria ? "C" : null,
			fonte: semAuditoria ? "dem-sem-auditoria" : null,
		};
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
				...metaConector(arestas, brutas[melhor.i]),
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
							...metaConector(new Set([...v.arestas, ...outro.arestas])),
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
		adicionarAresta(c.a, c.b, {
			cota: c.cota,
			incerteza: c.incerteza ?? null,
			classe: c.classe || null,
			fonte: c.fonte || null,
			ponte: false,
			nome: null,
			conector: true,
		});
	}
	for (let i = 0; i < nos.length; i++) if (!adj[i]) adj[i] = [];

	return {
		nos,
		adj,
		arestas,
		indiceEspacial: construirIndiceEspacial(nos, arestas),
		componentesTopologicos: construirComponentesTopologicos(nos, adj),
	};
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

/**
 * Aresta do grafo para encaixar o ponto, com projeção e acesso.
 *
 * Busca pela grade espacial em quadrados crescentes (sem varrer as
 * ~40 mil arestas). Rua vence ponte quando está até
 * PENALIDADE_ENCAIXE_PONTE_M mais longe que o tabuleiro: ponto sob a
 * ponte (endereço na rua de baixo) não gruda no tabuleiro, e ponto
 * sobre a via da ponte — longe de qualquer rua — continua nela. A
 * preferência não empurra o ponto para fora da malha: se a ponte está
 * dentro do acesso máximo e a rua está fora, a ponte vence.
 * distanciaAcesso é sempre a distância geométrica real à aresta
 * escolhida (a penalidade só decide a escolha).
 */
export function encaixarNaMalha(grafo, ponto) {
	if (!grafo.arestas.length) return null;
	const p = projetar(ponto);
	const indice = obterIndiceEspacial(grafo);
	let melhorRua = null;
	let melhorPonte = null;
	const avaliar = (i) => {
		const e = grafo.arestas[i];
		const a = grafo.nos[e.de];
		const b = grafo.nos[e.para];
		const vx = b.x - a.x;
		const vy = b.y - a.y;
		const L2 = vx * vx + vy * vy;
		const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / L2));
		const q = { x: a.x + t * vx, y: a.y + t * vy };
		const d = distM(p, q);
		const candidato = { aresta: i, t, projecao: q, distanciaAcesso: d, ponte: Boolean(e.ponte) };
		// Empate geométrico (ponto no cruzamento): vence a aresta de cota
		// mais alta — encaixar na rua bloqueada do cruzamento quando a
		// outra rua está seca diagnosticaria origem ilhada à toa. A ordem
		// de varredura da grade não pode decidir isso.
		const ehMelhor = (cand, atual) => {
			if (!atual) return true;
			if (cand.distanciaAcesso < atual.distanciaAcesso - 0.05) return true;
			if (cand.distanciaAcesso > atual.distanciaAcesso + 0.05) return false;
			const cotaCand = grafo.arestas[cand.aresta].cota ?? -Infinity;
			const cotaAtual = grafo.arestas[atual.aresta].cota ?? -Infinity;
			if (cotaCand !== cotaAtual) return cotaCand > cotaAtual;
			const conectorCand = grafo.arestas[cand.aresta].conector ? 1 : 0;
			const conectorAtual = grafo.arestas[atual.aresta].conector ? 1 : 0;
			if (conectorCand !== conectorAtual) return conectorCand < conectorAtual;
			return cand.aresta < atual.aresta;
		};
		if (e.ponte) {
			if (ehMelhor(candidato, melhorPonte)) melhorPonte = candidato;
		} else if (ehMelhor(candidato, melhorRua)) {
			melhorRua = candidato;
		}
	};
	const ponteVence = () =>
		melhorPonte &&
		(!melhorRua ||
			melhorRua.distanciaAcesso > melhorPonte.distanciaAcesso + PENALIDADE_ENCAIXE_PONTE_M ||
			(melhorPonte.distanciaAcesso <= ACESSO_MAX_M && melhorRua.distanciaAcesso > ACESSO_MAX_M));
	// Quadrado buscado de lado 2·raio: aresta não vista está a ≥ raio do
	// ponto. Para quando nenhuma aresta não vista pode mudar a escolha
	// nem ser uma escolhida mais perto que a atual.
	const decidido = (raio) => {
		if (ponteVence()) {
			const limite = Math.max(
				melhorPonte.distanciaAcesso + PENALIDADE_ENCAIXE_PONTE_M,
				melhorPonte.distanciaAcesso <= ACESSO_MAX_M ? ACESSO_MAX_M : 0,
			);
			return raio > limite + 0.05;
		}
		if (melhorRua) return raio > melhorRua.distanciaAcesso + 0.05;
		return false;
	};
	const vistos = new Set();
	let raio = CELULA_INDICE_M;
	for (;;) {
		for (const i of candidatasNoQuadrado(indice, p.x, p.y, raio, vistos)) avaliar(i);
		if (decidido(raio)) break;
		if (raio >= 1600) {
			// Ponto longe de tudo (fora da área monitorada): fecha com
			// varredura do restante em vez de expandir a grade sem fim.
			for (let i = 0; i < grafo.arestas.length; i++) {
				if (!vistos.has(i)) avaliar(i);
			}
			break;
		}
		raio *= 2;
	}
	const melhor = ponteVence() ? melhorPonte : melhorRua || melhorPonte;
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

const noSeco = (grafo, no, nivel) =>
	grafo.adj[no].some(({ aresta }) => estadoAresta(grafo.arestas[aresta], nivel) === "livre");

const noComMargemPositiva = (grafo, no, nivel) =>
	grafo.adj[no].some(({ aresta }) => {
		const e = grafo.arestas[aresta];
		return e.cota !== null && e.cota !== undefined && e.cota - nivel > 0;
	});

/**
 * Rua/cota exibidas para um nó-âncora: a aresta seca que justifica o
 * ponto (cota > nível), nunca uma aresta bloqueada do mesmo nó — a
 * âncora a 25 m já exibiu "Rua Borges de Medeiros (cota 24 m)" como
 * ponto seco. Prefere aresta livre a incerta, nomeada a conector, e
 * entre as equivalentes a de menor cota (a rua seca mais restritiva
 * do nó, não a do morro ao lado).
 */
export function nomeRuaDoNo(grafo, no, nivel) {
	const candidatas = (grafo.adj[no] || [])
		.map(({ aresta }) => grafo.arestas[aresta])
		.filter((e) => e.cota !== null && e.cota !== undefined && e.cota > nivel);
	if (!candidatas.length) return { nomeRua: null, cota: null, fonte: null, classe: null };
	candidatas.sort((a, b) => {
		const livreA = estadoAresta(a, nivel) === "livre" ? 0 : 1;
		const livreB = estadoAresta(b, nivel) === "livre" ? 0 : 1;
		if (livreA !== livreB) return livreA - livreB;
		const nomeA = a.nome ? 0 : 1;
		const nomeB = b.nome ? 0 : 1;
		if (nomeA !== nomeB) return nomeA - nomeB;
		return a.cota - b.cota;
	});
	const e = candidatas[0];
	return { nomeRua: e.nome || null, cota: e.cota, fonte: e.fonte || null, classe: e.classe || null };
}

/**
 * Âncora seca alcançável mais próxima do ponto-alvo, sem teto de
 * distância: varredura dos nós alcançados pela busca — O(nós), sem
 * heap novo. "Mais próxima" pondera a linha reta até o alvo com a
 * rota até a âncora (dAlvo + 0,25·distância): âncora 100 m mais perto
 * do destino não vale quilômetros de desvio seco a mais em cheia.
 * Prefere nó seco de verdade (aresta livre no nível); só cai para
 * margem positiva dentro da incerteza se nenhum nó seco é alcançável,
 * e aí o resultado sai marcado trecho incerto.
 */
function escolherAncora(grafo, busca, pontoAlvo, nivel) {
	let melhorSeca = null;
	let melhorMargem = null;
	for (let no = 0; no < grafo.nos.length; no++) {
		if (!Number.isFinite(busca.custo[no])) continue;
		const seco = noSeco(grafo, no, nivel);
		if (!seco && !noComMargemPositiva(grafo, no, nivel)) continue;
		const dAlvo = distM(grafo.nos[no], pontoAlvo);
		const candidata = {
			no,
			dAlvo,
			seco,
			distancia: busca.distancia[no],
			score: dAlvo + 0.25 * busca.distancia[no],
		};
		const melhor = seco ? melhorSeca : melhorMargem;
		if (!melhor || candidata.score < melhor.score) {
			if (seco) melhorSeca = candidata;
			else melhorMargem = candidata;
		}
	}
	return melhorSeca || melhorMargem;
}

/** Campos de dependência sempre presentes no resultado (UI lê direto). */
const camposDependenciaPadrao = () => ({
	dependeClasseC: false,
	trechoSemAuditoria: false,
	metrosClasseC: 0,
	metrosSemAuditoria: 0,
	dependePonteCotaBaixa: false,
});

/**
 * Dependência dos trechos efetivamente percorridos (arestas da rota +
 * parciais de encaixe), não do caminho mais barato em abstrato.
 * trechos: [{ aresta: índice, metros }].
 */
function analisarTrechosUsados(grafo, trechos) {
	let metrosClasseC = 0;
	let metrosSemAuditoria = 0;
	let dependePonteCotaBaixa = false;
	for (const { aresta: idx, metros } of trechos) {
		if (!(metros > 0.5)) continue;
		const e = grafo.arestas[idx];
		if (ehTrechoClasseC(e)) metrosClasseC += metros;
		if (ehTrechoSemAuditoria(e)) metrosSemAuditoria += metros;
		if (ehPonteCotaBaixa(e)) dependePonteCotaBaixa = true;
	}
	return {
		dependeClasseC: metrosClasseC > 0.5,
		trechoSemAuditoria: metrosSemAuditoria > 0.5,
		metrosClasseC: Math.round(metrosClasseC),
		metrosSemAuditoria: Math.round(metrosSemAuditoria),
		dependePonteCotaBaixa,
	};
}

function avisosDependencia(analise) {
	const avisos = [];
	if (analise.trechoSemAuditoria) {
		avisos.push(
			"Rota depende de trecho sem auditoria (classe C, modelo de terreno com cota abaixo de 36 m): esse trecho não foi conferido contra a mancha oficial.",
		);
	} else if (analise.dependeClasseC) {
		avisos.push("Rota depende de trecho classe C (confiança baixa, cota abaixo de 36 m).");
	}
	if (analise.dependePonteCotaBaixa) {
		avisos.push(
			"Rota usa ponte com cota estimada abaixo de 19 m (classe D, ±3 m): a cota da régua do Taquari pode não representar o fechamento dessa ponte — confira no local.",
		);
	}
	return avisos;
}

/** Trechos internos da rota reconstruída (arestas do anterior). */
const trechosDaBusca = (grafo, busca, nosRota) =>
	nosRota.slice(1).map((no) => {
		const idx = busca.anterior[no].aresta;
		return { aresta: idx, metros: grafo.arestas[idx].comprimento };
	});

/** Parcial percorrida na aresta de encaixe até o nó da rota. */
const trechoEncaixe = (grafo, encaixe, noDaRota) => {
	const e = grafo.arestas[encaixe.aresta];
	return {
		aresta: encaixe.aresta,
		metros: (noDaRota === e.de ? encaixe.t : 1 - encaixe.t) * e.comprimento,
	};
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
			segura: false,
			trechoIncerto: false,
			foraCobertura: false,
			...camposDependenciaPadrao(),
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
				...camposDependenciaPadrao(),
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
			...camposDependenciaPadrao(),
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
	const acessos = {
		acessoOrigemM: Math.round(encaixeO.distanciaAcesso),
		acessoDestinoM: Math.round(encaixeD.distanciaAcesso),
	};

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
		// Mesma aresta: o trecho direto compete em custo com o desvio
		// pelo grafo (penalidade classe C/incerteza pode preferir o
		// desvio auditado/seco); sem desvio melhor, vale o direto com a
		// distância real do trecho, não a volta pelos extremos.
		if (encaixeO.aresta === encaixeD.aresta && !origemBloqueada) {
			const trecho = Math.abs(encaixeD.t - encaixeO.t) * arestaO.comprimento;
			const custoDireto = trecho * fatorCusto(arestaO, nivelNum);
			if (!candidatos.length || custoDireto <= candidatos[0].total) {
				const incerto = estadoAresta(arestaO, nivelNum) !== "livre";
				const analise = analisarTrechosUsados(grafo, [
					{ aresta: encaixeO.aresta, metros: trecho },
				]);
				return montarResultado(
					{
						status: incerto ? "incerta" : "ok",
						segura: !incerto && !foraCobertura,
						trechoIncerto: incerto,
						foraCobertura,
						...acessos,
						...analise,
						avisos: [
							...avisos,
							...(incerto
								? ["Rota com trecho incerto: margem dentro da incerteza da cota estimada."]
								: []),
							...avisosDependencia(analise),
						],
						pontoParada: null,
						pontoAncoraSegura: null,
						distanciaRestanteMetros: 0,
					},
					[origem, encaixeO.coordProjecao, encaixeD.coordProjecao, destino],
					encaixeO.distanciaAcesso + trecho + encaixeD.distanciaAcesso,
				);
			}
		}
		if (candidatos.length) {
			const alvo = candidatos[0];
			const nosRota = reconstruirNos(buscaO.anterior, alvo.no);
			const incerto =
				buscaO.incerto[alvo.no] || estadoAresta(arestaD, nivelNum) !== "livre";
			const analise = analisarTrechosUsados(grafo, [
				trechoEncaixe(grafo, encaixeO, nosRota[0]),
				...trechosDaBusca(grafo, buscaO, nosRota),
				{ aresta: encaixeD.aresta, metros: alvo.resto },
			]);
			return montarResultado(
				{
					status: incerto ? "incerta" : "ok",
					// Acesso fora da malha não foi verificado: nunca "segura",
					// mesmo mantendo status "ok" (a malha está seca).
					segura: !incerto && !foraCobertura,
					trechoIncerto: incerto,
					foraCobertura,
					...acessos,
					...analise,
					avisos: [
						...avisos,
						...(incerto
							? ["Rota com trecho incerto: margem dentro da incerteza da cota do trecho (mancha oficial ±0,5 m; modelo de terreno ±1 m ou mais; ponte ±3 m)."]
							: []),
						...avisosDependencia(analise),
					],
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
	if (!origemBloqueada) {
		// Destino inalcançável com origem seca é destino-ilhado, sem
		// teto de 3 km nem regra dos 60 m: âncora é o ponto seco
		// alcançável mais próximo do destino, a qualquer distância.
		// Antes, âncora longe/perto demais caía em "sem-rota-malha" e a
		// interface buscava rota externa desenhada atravessando a cheia.
		const ancora = escolherAncora(grafo, buscaO, pDestino, nivelNum);
		if (ancora) {
			const nosRota = reconstruirNos(buscaO.anterior, ancora.no);
			const ancoraCoord = [grafo.nos[ancora.no].lat, grafo.nos[ancora.no].lon];
			const { nomeRua, cota, fonte, classe } = nomeRuaDoNo(grafo, ancora.no, nivelNum);
			const componentes = obterComponentesTopologicos(grafo);
			const destinoDesconectadoMalha =
				componentes[arestaO.de] !== componentes[arestaD.de];
			const motivoIlhado = destinoBloqueado
				? "destino-bloqueado"
				: destinoDesconectadoMalha
					? "malha-desconectada"
					: "barreira-bloqueada";
			const avisoIlhado =
				motivoIlhado === "malha-desconectada"
					? "Destino sem caminho pela malha calibrada a partir da origem: o trecho do destino está desconectado na malha (pode ser falha de cobertura da malha, não necessariamente água). Rota até o ponto seco alcançável mais próximo do destino; o restante não foi verificado."
					: motivoIlhado === "barreira-bloqueada"
						? "Destino sem acesso seco neste nível a partir da origem: há caminho na malha, mas ele cruza trecho bloqueado. Rota até o ponto seco alcançável mais próximo; o restante não é transitável com segurança."
						: "Destino sem acesso seco neste nível. Rota até o ponto seco alcançável mais próximo; o restante não é transitável com segurança.";
			const analise = analisarTrechosUsados(grafo, [
				trechoEncaixe(grafo, encaixeO, nosRota[0]),
				...trechosDaBusca(grafo, buscaO, nosRota),
			]);
			return montarResultado(
				{
					status: "destino-ilhado",
					segura: false,
					trechoIncerto: buscaO.incerto[ancora.no] || !ancora.seco,
					foraCobertura,
					...acessos,
					...analise,
					origemBloqueada,
					destinoBloqueado,
					destinoDesconectadoMalha,
					motivoIlhado,
					avisos: [
					...avisos,
					avisoIlhado,
					...(ancora.seco
						? []
						: ["A âncora está em trecho incerto: margem dentro da incerteza da cota estimada."]),
					...avisosDependencia(analise),
				],
					pontoParada: ancoraCoord,
					pontoAncoraSegura: {
						coord: ancoraCoord,
						nomeRua,
						cota: cota === null ? null : Math.round(cota * 10) / 10,
						fonte,
						classe,
					},
					distanciaRestanteMetros: Math.round(ancora.dAlvo),
				},
				[
					origem,
					encaixeO.coordProjecao,
					...nosRota.map((no) => [grafo.nos[no].lat, grafo.nos[no].lon]),
				],
				encaixeO.distanciaAcesso + buscaO.distancia[ancora.no],
				{ coordsBloqueado: [ancoraCoord, destino] },
			);
		}
	}

	if (origemBloqueada && !destinoBloqueado) {
		// Origem ilhada: rota de fuga a partir do ponto seco mais próximo
		// da origem que alcança o destino (busca a partir do destino,
		// grafo não dirigido), também sem teto de distância da âncora.
		const buscaD = dijkstra(grafo, fontesDoEncaixe(grafo, encaixeD, nivelNum), nivelNum);
		const ancora = escolherAncora(grafo, buscaD, pOrigem, nivelNum);
		if (ancora) {
			const nosBuscaD = reconstruirNos(buscaD.anterior, ancora.no);
			const nosRota = [...nosBuscaD].reverse();
			const ancoraCoord = [grafo.nos[ancora.no].lat, grafo.nos[ancora.no].lon];
			const { nomeRua, cota, fonte, classe } = nomeRuaDoNo(grafo, ancora.no, nivelNum);
			const analise = analisarTrechosUsados(grafo, [
				...trechosDaBusca(grafo, buscaD, nosBuscaD),
				trechoEncaixe(grafo, encaixeD, nosBuscaD[0]),
			]);
			return montarResultado(
				{
					status: "origem-ilhada",
					segura: false,
					trechoIncerto: buscaD.incerto[ancora.no] || !ancora.seco,
					foraCobertura,
					...acessos,
					...analise,
					origemBloqueada,
					destinoBloqueado,
					avisos: [
						...avisos,
						"Origem em trecho bloqueado neste nível. Rota a partir do ponto seco mais próximo da origem; não atravesse o trecho alagado de carro.",
						...(ancora.seco
							? []
							: ["A âncora está em trecho incerto: margem dentro da incerteza da cota estimada."]),
						...avisosDependencia(analise),
					],
					pontoParada: null,
					pontoInicioRota: ancoraCoord,
					pontoAncoraSegura: {
						coord: ancoraCoord,
						nomeRua,
						cota: cota === null ? null : Math.round(cota * 10) / 10,
						fonte,
						classe,
					},
					distanciaRestanteMetros: Math.round(ancora.dAlvo),
				},
				[
					ancoraCoord,
					...nosRota.map((no) => [grafo.nos[no].lat, grafo.nos[no].lon]),
					encaixeD.coordProjecao,
					destino,
				],
				buscaD.distancia[ancora.no] + encaixeD.distanciaAcesso,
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
			...acessos,
			...camposDependenciaPadrao(),
			origemBloqueada,
			destinoBloqueado,
			avisos: [
				...avisos,
				"Origem e destino em trechos bloqueados neste nível. Sem rota de carro sem atravessar água.",
			],
			pontoParada: null,
			pontoAncoraSegura: null,
			distanciaRestanteMetros: Math.round(distM(pOrigem, pDestino)),
		};
	}

	// Só chega aqui quem realmente não tem âncora: origem seca sem
	// nenhum nó seco/margem positiva alcançável (ex.: componente só com
	// trecho sem cota) ou origem bloqueada sem âncora seca que alcance
	// o destino. Destino inalcançável com âncora é destino-ilhado.
	return {
		status: "sem-rota-malha",
		origemBloqueada,
		destinoBloqueado,
		segura: false,
		trechoIncerto: false,
		foraCobertura: true,
		...acessos,
		...camposDependenciaPadrao(),
		motivoSemRota: "sem-ancora-seca",
		avisos: [
			...avisos,
			"Sem caminho pela malha calibrada entre esses pontos neste nível e sem ponto seco alcançável para ancorar a rota.",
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
	// Grade espacial: só arestas a até 45 m da amostra podem afetar o
	// veredito (bloqueio/incerteza a ≤12 m, cobertura a ≤40 m), então a
	// consulta no quadrado de raio 45 m é equivalente à varredura total.
	const indice = obterIndiceEspacial(grafo);
	for (const amostra of amostras) {
		pesoTotal += amostra.peso;
		let menorDist = Infinity;
		for (const i of candidatasNoQuadrado(indice, amostra.x, amostra.y, 45)) {
			const e = grafo.arestas[i];
			const a = grafo.nos[e.de];
			const b = grafo.nos[e.para];
			const vx = b.x - a.x;
			const vy = b.y - a.y;
			const L2 = vx * vx + vy * vy;
			const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((amostra.x - a.x) * vx + (amostra.y - a.y) * vy) / L2));
			const d = Math.hypot(amostra.x - (a.x + t * vx), amostra.y - (a.y + t * vy));
			if (d < menorDist) menorDist = d;
			if (d <= 12) {
				const estado = estadoAresta(e, nivelNum);
				if (estado === "bloqueada") cruzaBloqueio = true;
				else if (estado !== "livre") trechoIncerto = true;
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
		case "ok": {
			// "Ok" na malha não é "segura" com acesso não verificado nem
			// dispensa declarar trecho classe C/sem auditoria.
			const sufixos = [];
			if (resultado.foraCobertura) sufixos.push("acesso fora da área verificada");
			if (resultado.trechoSemAuditoria) sufixos.push("trecho sem auditoria (classe C)");
			else if (resultado.dependeClasseC) sufixos.push("trecho classe C");
			if (!sufixos.length) return "Sem bloqueio conhecido neste nível";
			return `Sem bloqueio conhecido na malha — ${sufixos.join(" e ")}`;
		}
		case "incerta":
			return resultado.foraCobertura
				? "Rota com trecho incerto e acesso fora da área verificada"
				: "Rota com trecho incerto";
		case "destino-ilhado":
			return resultado.motivoIlhado === "malha-desconectada"
				? "Destino sem caminho na malha: rota até o ponto seco mais próximo"
				: "Destino ilhado: rota até o ponto seco mais próximo";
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
