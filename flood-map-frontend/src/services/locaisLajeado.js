import { converterElevacaoDemParaRegua } from "./cotas.js";
/**
 * MOTOR DE BUSCA GEOGRÁFICA INTELIGENTE DE LAJEADO E VALE DO TAQUARI
 * Modelo híbrido estilo Google Maps:
 * 1. Base Calibrada Local (Pontos e apelidos mais comuns como CEAT, Univates, HBB, Dick, etc.)
 * 2. Base Oficial de Ruas de Lajeado (com cálculo e interpolação por número predial)
 * 3. Photon Geocoding Engine (Busca fonética e livre em toda a base mundial do OpenStreetMap,
 *    com viés restrito em Lajeado e região do Vale do Taquari)
 * 4. Nominatim OpenStreetMap (Fallback complementar com bounding-box estrita)
 */

/** Cidades com malha de cotas calibrada. Fora daqui: sem dado, nunca herdado. */
export const CIDADES_COBERTURA_COTA = ["lajeado", "estrela"];
/** Cidades vizinhas reconhecidas na busca para não casarem com rua homônima da cobertura. */
const CIDADES_VIZINHAS_SEM_COTA = ["Teutônia", "Colinas", "Imigrante", "Bom Retiro do Sul", "Venâncio Aires"];

export const LOCAIS_OFICIAIS_LAJEADO = [
	// --- EDUCAÇÃO (UNIVERSIDADES E ESCOLAS) ---
	{
		nome: "Universidade Univates (Campus Lajeado)",
		tipo: "faculdade",
		detalhe: "Av. Avelino Talini, 171 - Universitário",
		coords: [-29.4439944, -51.9554481], // OSM node 1561102682 (UNIVATES, Av. Avelino Talini)
		aliases: ["univates", "universidade univates", "campus univates", "universidade do vale do taquari", "faculdade univates", "centro cultural univates", "teatro univates", "estadio univates"],
		cota: 58.0,
	},
	{
		nome: "Colégio Evangélico Alberto Torres (CEAT)",
		tipo: "escola",
		detalhe: "Rua Alberto Torres, 219 / Rua Carlos von Koseritz - Centro",
		coords: [-29.46212, -51.96252],
		aliases: ["ceat", "colegio ceat", "escola ceat", "colegio evangelico alberto torres", "alberto torres ceat"],
		cota: 33.5,
	},
	{
		nome: "Colégio Madre Bárbara",
		tipo: "escola",
		detalhe: "Rua Cel. Júlio May, 340 - Centro",
		coords: [-29.467071, -51.964518], // Rede ICM (mantenedora), R. Júlio May, 340
		aliases: ["madre barbara", "colegio madre barbara", "escola madre barbara", "madre"],
		cota: 32.8,
	},
	{
		nome: "Colégio Sinodal Gustavo Adolfo",
		tipo: "escola",
		detalhe: "Rua Miguel Tostes, 425 - São Cristóvão",
		coords: [-29.449805, -51.960204], // OSM way 231879570 (escola; frente p/ R. Dr. Albert Schweitzer)
		aliases: ["gustavo adolfo", "colegio gustavo adolfo", "sinodal gustavo adolfo"],
		cota: 54.0,
	},
	{
		nome: "Colégio Estadual Presidente Castelo Branco (Castelinho)",
		tipo: "escola",
		detalhe: "Rua Bento Gonçalves, 291 - Centro",
		coords: [-29.46778, -51.96141],
		aliases: ["castelo branco", "castelinho", "colegio castelinho", "escola castelinho", "presidente castelo branco"],
		cota: 31.0,
	},
	{
		nome: "Colégio Cenecista João Batista de Mello (São João)",
		tipo: "escola",
		detalhe: "Rua Dr. Germano Berner, 272 - Florestal",
		coords: [-29.459895, -51.97122], // OSM way 231879573 (escola; frente p/ R. Adao Gomes Ramos)
		aliases: ["sao joao batista", "colegio sao joao batista", "joao batista de mello", "cnec lajeado"],
		cota: 46.5,
	},
	{
		nome: "EEEF Manuel Bandeira",
		tipo: "escola",
		detalhe: "Rua Dona Theresa Christina, 598 - Florestal",
		// Endereço confirmado pela SEDUC-RS (Dona Theresa Christina, 598,
		// Florestal); coordenada do local da escola (-29.452608,
		// -51.970432), sobre a rua declarada na malha. O ponto anterior
		// (-29.4580, -51.9695) caía ~606 m ao sul, fora do Florestal.
		coords: [-29.452608, -51.970432],
		aliases: ["manuel bandeira", "escola manuel bandeira", "eeef manuel bandeira"],
		cota: 55.57, // segmento da Dona Theresa Christina a 8 m na malha calibrada
	},
	{
		nome: "SENAI Lajeado",
		tipo: "escola",
		detalhe: "Av. Senador Alberto Pasqualini, 1874 - São Cristóvão",
		coords: [-29.445158, -51.962345], // endereco oficial SENAI-RS (Pasqualini, 1874); ponto sobre a via
		aliases: ["senai", "senai lajeado", "escola senai"],
		cota: 56.0,
	},
	{
		nome: "SENAC Lajeado",
		tipo: "escola",
		detalhe: "Av. Senador Alberto Pasqualini, 421 - Americano",
		coords: [-29.45699, -51.967142], // endereco oficial SENAC-RS (Pasqualini, 421); ponto sobre a via
		aliases: ["senac", "senac lajeado", "escola senac"],
		cota: 42.0,
	},

	// --- SAÚDE E HOSPITAIS ---
	{
		nome: "Hospital Bruno Born (HBB)",
		tipo: "hospital",
		detalhe: "Av. Benjamin Constant, 881 - Centro",
		coords: [-29.4629, -51.9663],
		aliases: ["hbb", "hospital bruno born", "bruno born", "pronto socorro hbb", "emergencia hbb", "hospital hbb"],
		cota: 35.2,
	},
	{
		nome: "Unimed VTRP (Sede / Atendimento)",
		tipo: "hospital",
		detalhe: "Av. Piraí, 155 - São Cristóvão",
		coords: [-29.446774, -51.965218], // OSM node 4346707522 (Unimed, Av. Pirai, 155)
		aliases: ["unimed", "unimed lajeado", "unimed vtrp", "pronto atendimento unimed"],
		cota: 53.0,
	},
	{
		nome: "Unidade Central de Saúde (Posto de Saúde Centro)",
		tipo: "hospital",
		detalhe: "Rua Cel. Júlio May, 383 - Centro",
		coords: [-29.4678, -51.9658],
		aliases: ["posto de saude centro", "posto central", "unidade central de saude", "posto julio may"],
		cota: 33.0,
	},
	{
		nome: "UPA 24h Lajeado (Jardim Botânico)",
		tipo: "hospital",
		detalhe: "Rua Carlos Spohr Filho, 3058 - Jardim Botânico",
		coords: [-29.4610, -51.9970],
		aliases: ["upa", "upa 24h", "upa lajeado", "pronto atendimento upa"],
		cota: 38.0,
	},

	// --- SEGURANÇA E DEFESA CIVIL ---
	{
		nome: "Prefeitura Municipal de Lajeado",
		tipo: "estabelecimento",
		detalhe: "Rua Cel. Júlio May, 242 - Centro",
		coords: [-29.46659, -51.96324],
		aliases: ["prefeitura", "prefeitura de lajeado", "prefeitura municipal de lajeado", "centro administrativo"],
		cota: 32.5,
	},
	{
		nome: "Corpo de Bombeiros Militar de Lajeado",
		tipo: "estabelecimento",
		detalhe: "Rua Nicolau Araújo Junges, 500 - Montanha",
		coords: [-29.448256, -51.981509], // OSM node 1854334221 (fire_station, R. Nicolau Araujo Junges, Montanha)
		aliases: ["bombeiros", "corpo de bombeiros", "bombeiros lajeado", "pelotao de bombeiros"],
		cota: 48.0,
	},
	{
		nome: "Brigada Militar (22º BPM Lajeado)",
		tipo: "estabelecimento",
		detalhe: "Rua Cel. Júlio May, 509 - Centro",
		coords: [-29.46658, -51.96457],
		aliases: ["brigada militar", "policia militar", "brigada lajeado", "22 bpm"],
		cota: 33.0,
	},
	{
		nome: "Delegacia de Polícia Civil de Lajeado (DPPA)",
		tipo: "estabelecimento",
		detalhe: "Rua Cel. João Batista de Mello, 509 - Centro",
		coords: [-29.465594, -51.966426], // OSM way 1119066458 (DPPA, R. Cel. Joao Batista de Mello, 509)
		aliases: ["policia civil", "delegacia", "dppa", "delegacia de lajeado"],
		cota: 34.0,
	},
	{
		nome: "Fórum da Comarca de Lajeado (TJRS)",
		tipo: "estabelecimento",
		detalhe: "Rua Paulo Frederico Schumacher, 77 - Moinhos",
		coords: [-29.456427, -51.979729], // OSM way 1124201040 (Forum de Lajeado, R. Paulo Frederico Schumacher, Moinhos)
		aliases: ["forum", "forum de lajeado", "tribunal de justica", "foro da comarca de lajeado"],
		cota: 39.0,
	},

	// --- LAZER, CULTURA E COMPRAS ---
	{
		nome: "Shopping Lajeado",
		tipo: "estabelecimento",
		detalhe: "Rodovia BR-386, Km 346 - São Cristóvão",
		coords: [-29.4493, -51.9689],
		aliases: ["shopping", "shopping lajeado", "passarela shopping"],
		cota: 52.0,
	},
	{
		nome: "Parque Professor Theobaldo Dick (Parque do Dick)",
		tipo: "estabelecimento",
		detalhe: "Rua Santos Filho - Centro/Moinhos",
		// Ponto dentro do parque: Quiosque dos Dick na base OSM local
		// (estabelecimentos_lajeado.json). O ponto anterior (-29.4644,
		// -51.9646) caía no Centro, ~580 m a leste do parque. Endereço
		// Rua Santos Filho confirmado pela Prefeitura de Lajeado.
		coords: [-29.46639, -51.97022],
		aliases: ["parque professor theobaldo dick", "parque dos dick", "parque do dick", "dick", "parque dick", "parque theobaldo dick", "lago do dick"],
		cota: null, // sem cota verificada do parque; não herdar número antigo
	},
	{
		nome: "Parque Histórico de Lajeado",
		tipo: "estabelecimento",
		detalhe: "Av. Lourenço Mayer da Silva - Alto do Parque",
		coords: [-29.45619, -51.95254], // OSM way 231741362 (Parque Historico Municipal)
		aliases: ["parque historico", "parque alemao", "deutscher kolonie park"],
		cota: 47.0,
	},
	{
		nome: "Jardim Botânico de Lajeado",
		tipo: "estabelecimento",
		detalhe: "Rua Carlos Spohr Filho - Moinhos d'Água",
		coords: [-29.454909, -51.995869], // OSM relation 15822773 (Jardim Botanico, centroide da area)
		aliases: ["jardim botanico", "botanico lajeado"],
		cota: 43.0,
	},
	{
		nome: "Estação Rodoviária de Lajeado",
		tipo: "estabelecimento",
		detalhe: "Av. Pres. Castelo Branco, 42 - Moinhos",
		coords: [-29.4526, -51.9785],
		aliases: ["rodoviaria", "rodoviaria de lajeado", "estacao rodoviaria"],
		cota: 46.0,
	},
	{
		nome: "SESC Lajeado",
		tipo: "estabelecimento",
		detalhe: "Av. Senador Alberto Pasqualini, 335 - Americano",
		// Endereço atual na página oficial do Sesc-RS (Av. Alberto
		// Pasqualini, 335, Americano); coordenada do local
		// (-29.457706, -51.96719), sobre a avenida na malha. O cadastro
		// anterior (Rua Silva Jardim, 135, Centro) era o endereço antigo
		// e o ponto caía ~144 m fora daquela rua, ~1,2 km da unidade atual.
		coords: [-29.457706, -51.96719],
		aliases: ["sesc", "sesc lajeado", "academia sesc"],
		cota: 55.93, // segmento da Av. Pasqualini a 8 m na malha calibrada
	},

	// --- SUPERMERCADOS E ATACAREJOS ---
	{
		nome: "Supermercado STR Lajeado (Matriz Centro)",
		tipo: "estabelecimento",
		detalhe: "Rua Bento Gonçalves, 639 - Centro",
		coords: [-29.4647, -51.9628],
		aliases: ["str", "supermercado str", "str lajeado", "str centro"],
		cota: 32.0,
	},
	{
		nome: "Supermercado Imec (Centro)",
		tipo: "estabelecimento",
		detalhe: "Rua Júlio de Castilhos, 1157 - Centro",
		coords: [-29.460562, -51.966375], // OSM way 231879577 (Imec, R. Julio de Castilhos)
		aliases: ["imec centro", "supermercado imec centro", "imec julio de castilhos"],
		cota: 32.5,
	},
	{
		nome: "Supermercado Imec (São Cristóvão)",
		tipo: "estabelecimento",
		detalhe: "Av. Senador Alberto Pasqualini, 1760 - São Cristóvão",
		coords: [-29.445587, -51.963092], // OSM way 231966898 (Imec, Av. Pasqualini, Sao Cristovao)
		aliases: ["imec sao cristovao", "imec pasqualini", "supermercado imec sao cristovao"],
		cota: 57.0,
	},
	{
		nome: "Supermercado Imec (Florestal)",
		tipo: "estabelecimento",
		detalhe: "Av. Benjamin Constant, 1758 - Florestal",
		coords: [-29.458163, -51.9726], // OSM way 476447847 (IMEC Florestal, Av. Benjamin Constant)
		aliases: ["imec florestal", "supermercado imec florestal"],
		cota: 36.0,
	},
	{
		nome: "Desco Atacado Lajeado (Americano)",
		tipo: "estabelecimento",
		detalhe: "Av. Senador Alberto Pasqualini, 659 - Americano",
		coords: [-29.454911, -51.966041], // OSM way 231451558 (Desco, Av. Pasqualini, Americano)
		aliases: ["desco", "desco atacado", "desco lajeado", "atacado desco"],
		cota: 44.0,
	},
	{
		nome: "Atacadão Lajeado (Antigo Maxxi)",
		tipo: "estabelecimento",
		detalhe: "Av. Senador Alberto Pasqualini, 1476 - São Cristóvão",
		coords: [-29.44801, -51.965192], // OSM way 231390702 (Atacadao, Av. Pasqualini, 1476)
		aliases: ["atacadao", "maxxi", "maxxi atacado", "atacadao lajeado"],
		cota: 56.0,
	},
	{
		nome: "Via Atacadista Lajeado (Passarela Florestal)",
		tipo: "estabelecimento",
		detalhe: "Rua General Flores da Cunha, 410 - Florestal",
		coords: [-29.4565, -51.9680],
		aliases: ["via atacadista", "passarela atacado", "alviazul atacado"],
		cota: 46.0,
	},
];

/**
 * Distância Haversine entre dois pontos geográficos em metros
 */
export function calcularDistanciaMetros(lat1, lon1, lat2, lon2) {
	const R = 6371000;
	const rad = Math.PI / 180;
	const dLat = (lat2 - lat1) * rad;
	const dLon = (lon2 - lon1) * rad;
	const a =
		Math.sin(dLat / 2) * Math.sin(dLat / 2) +
		Math.cos(lat1 * rad) * Math.cos(lat2 * rad) *
		Math.sin(dLon / 2) * Math.sin(dLon / 2);
	const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
	return R * c;
}

const ABREVIACOES_ENDERECO = {
	av: "avenida", cel: "coronel", pres: "presidente", dr: "doutor", dra: "doutora",
	prof: "professor", eng: "engenheiro", rod: "rodovia", trav: "travessa",
};
const TIPOS_VIA = new Set(["rua", "avenida", "travessa", "alameda", "estrada", "rodovia", "beco", "largo"]);
const STOPWORDS_ENDERECO = new Set(["de", "da", "do", "das", "dos", "e"]);

/** Tokens canônicos (sem acento, abreviatura expandida) para comparar endereços por palavra inteira. */
function tokensCanonicos(texto = "") {
	return normalizarTexto(texto)
		.split(" ")
		.filter(Boolean)
		.map((t) => ABREVIACOES_ENDERECO[t] || t);
}

/** Tokens que identificam a via/local: sem tipo de via nem stopwords. */
function tokensIdentidade(texto = "") {
	return tokensCanonicos(texto).filter((t) => !TIPOS_VIA.has(t) && !STOPWORDS_ENDERECO.has(t));
}

function mediana(valores) {
	if (!valores.length) return null;
	const ordenados = [...valores].sort((a, b) => a - b);
	const meio = Math.floor(ordenados.length / 2);
	return ordenados.length % 2 ? ordenados[meio] : (ordenados[meio - 1] + ordenados[meio]) / 2;
}

/** Distância ponto→segmento de reta (m), em projeção local equirretangular. */
function distanciaPontoSegmentoM(lat, lon, a, b) {
	const kx = 111320 * Math.cos((lat * Math.PI) / 180);
	const ky = 110540;
	const ax = (a[1] - lon) * kx, ay = (a[0] - lat) * ky;
	const bx = (b[1] - lon) * kx, by = (b[0] - lat) * ky;
	const dx = bx - ax, dy = by - ay;
	const denom = dx * dx + dy * dy;
	const t = denom === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / denom));
	return Math.hypot(ax + t * dx, ay + t * dy);
}

const _cacheSegmentosRua = new WeakMap();
function segmentosDaRua(rua) {
	if (_cacheSegmentosRua.has(rua)) return _cacheSegmentosRua.get(rua);
	let segmentos = [];
	try {
		const cj = typeof rua.coordenadas_json === "string" ? JSON.parse(rua.coordenadas_json) : rua.coordenadas_json;
		if (Array.isArray(cj)) {
			segmentos = cj
				// Sem dado (cota null) não empresta cota: Number(null)
				// é 0 e passaria no isFinite como cota de 0 m. Ponte entra
				// com a cota estimada do tabuleiro (+-3 m).
				.filter((seg) => Array.isArray(seg.coords) && seg.coords.length > 0 &&
					(seg.ponte || (seg.cota !== null && seg.cota !== undefined && Number.isFinite(Number(seg.cota)))))
				.map((seg) => ({ coords: seg.coords, cota: seg.cota === null || seg.cota === undefined ? null : Number(seg.cota), ponte: Boolean(seg.ponte) }));
		}
	} catch (_) {}
	_cacheSegmentosRua.set(rua, segmentos);
	return segmentos;
}

/**
 * Cota do terreno a partir da malha calibrada — conservadora por desenho:
 * só herda cota de segmento realmente próximo (distância à polilinha, não a
 * um vértice distante); posição incerta/centroide não deve chamar isto.
 * Sem segmento confiável → null ("sem dado"), nunca número inventado.
 */
export function estimarCotaTerreno(lat, lon, nomeRua = "", listaRuas = [], cidade = null) {
	if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon))) return null;

	const cidadeNorm = cidade ? normalizarTexto(cidade) : null;
	// Cidade declarada fora da malha calibrada (ex.: Teutônia): sem dado.
	// Coordenada errada/herdada não pode emprestar cota de Lajeado/Estrela.
	if (cidadeNorm && !CIDADES_COBERTURA_COTA.includes(cidadeNorm)) return null;
	const ruasEfetivas = (Array.isArray(listaRuas) && listaRuas.length > 0
		? listaRuas
		: (_cacheRuasCalibradas || []))
		// Homônima da outra cidade não empresta cota: filtra pela cidade do ponto.
		.filter((rua) => !cidadeNorm || normalizarTexto(rua.cidade || "lajeado") === cidadeNorm);
	const tokensNome = tokensIdentidade(nomeRua);

	const plausivelPonte = (cotaDem) => {
		const convertida = converterElevacaoDemParaRegua(cotaDem);
		return convertida !== null && cotaDem >= 10 && cotaDem <= 130 ? convertida : null;
	};
	const candidatos = [];
	for (const rua of ruasEfetivas) {
		const tokensRua = tokensIdentidade(rua.nome || "");
		const mesmaRua = tokensNome.length > 0 && tokensRua.length > 0 &&
			(tokensRua.every((t) => tokensNome.includes(t)) || tokensNome.every((t) => tokensRua.includes(t)));
		for (const seg of segmentosDaRua(rua)) {
			let d = Infinity;
			for (let i = 0; i < seg.coords.length; i++) {
				d = Math.min(d, calcularDistanciaMetros(lat, lon, seg.coords[i][0], seg.coords[i][1]));
				if (i > 0) d = Math.min(d, distanciaPontoSegmentoM(lat, lon, seg.coords[i - 1], seg.coords[i]));
			}
			// Ponto sobre o tabuleiro: cota estimada da ponte, sem
			// herdar a do terreno/cabeceira.
			if (seg.ponte && d <= 20 && seg.cota !== null) return plausivelPonte(seg.cota);
			if (!seg.ponte && d <= 250) candidatos.push({ d, cota: seg.cota, mesmaRua });
		}
	}

	const plausivel = (cotaDem) => {
		const convertida = converterElevacaoDemParaRegua(cotaDem);
		// Faixa da base ANADEM em Lajeado/Estrela (~14–123 m DEM); fora disso é dado quebrado.
		return convertida !== null && cotaDem >= 10 && cotaDem <= 130 ? convertida : null;
	};

	// 1. Rua nomeada: segmento da própria rua, próximo, e consistente com os
	// demais segmentos dela no entorno (senão é trecho/homônima errada).
	const daRua = candidatos.filter((c) => c.mesmaRua).sort((a, b) => a.d - b.d);
	if (daRua.length > 0 && daRua[0].d <= 150) {
		const referencia = mediana(daRua.map((c) => c.cota));
		if (daRua[0].d > 80 && referencia !== null && Math.abs(daRua[0].cota - referencia) > 10) return null;
		return plausivel(daRua[0].cota);
	}
	if (tokensNome.length > 0 && daRua.length > 0) return null; // rua existe, mas ponto longe dela

	// 2. Proximidade pura (GPS/ponto no mapa): só segmento a ≤60 m, com
	// mediana dos segmentos igualmente próximos para não herdar um outlier.
	const proximos = candidatos.filter((c) => c.d <= 60).sort((a, b) => a.d - b.d);
	if (proximos.length > 0) {
		const faixa = proximos.filter((c) => c.d <= Math.max(30, proximos[0].d + 15));
		return plausivel(mediana(faixa.map((c) => c.cota)));
	}

	// 3. Local oficial (base é de Lajeado) só quando o ponto está nele (≤120 m).
	let melhorDistOficial = Infinity;
	let cotaOficial = null;
	for (const loc of cidadeNorm === "estrela" ? [] : LOCAIS_OFICIAIS_LAJEADO) {
		if (loc.coords && loc.cota) {
			const d = calcularDistanciaMetros(lat, lon, loc.coords[0], loc.coords[1]);
			if (d < melhorDistOficial) {
				melhorDistOficial = d;
				cotaOficial = loc.cota;
			}
		}
	}
	if (cotaOficial !== null && melhorDistOficial <= 120) {
		return converterElevacaoDemParaRegua(cotaOficial);
	}

	return null; // sem dado de cota nesta posição
}

/**
 * Normaliza strings para busca sem acentos e sem pontuação
 */
export function normalizarTexto(txt = "") {
	return String(txt)
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[,\.\-\/#\(\)ºª]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

/**
 * Extrai número predial (se houver) no termo digitado
 */
export function extrairNumeroPredial(termo = "") {
	const t = String(termo).trim();
	// "Rua 7 de Setembro, 500" -> 500 (número após a vírgula, não o do nome da rua)
	const aposVirgula = t.match(/,\s*(\d{1,5})\b/);
	if (aposVirgula) return parseInt(aposVirgula[1], 10);
	// "Av. Pasqualini 1874 - São Cristóvão" / "Rua X 500" -> número no fim ou antes do bairro.
	// Não casa "Rua 7 de Setembro" (número seguido de "de ...") nem "Rua 20 de Setembro".
	const noFim = t.match(/\b(\d{1,5})\s*(?:[-–]\s*[^\d]+)?$/);
	if (noFim && !/^\s*de\s/i.test(t.slice(noFim.index + noFim[1].length))) {
		const antes = t.slice(0, noFim.index).trim();
		if (antes && !/(rua|avenida|av\.?|travessa|alameda|estrada)$/i.test(antes)) {
			return parseInt(noFim[1], 10);
		}
	}
	return null;
}

/** Remove só o número predial do termo, preservando números do nome da rua ("7 de Setembro"). */
function removerNumeroPredial(termo = "", numero = null) {
	if (!numero) return termo;
	return String(termo)
		.replace(new RegExp(`,\\s*${numero}\\b`), "")
		.replace(new RegExp(`\\b${numero}\\s*(?=[-–]|$)`), "")
		.trim();
}

/**
 * Busca online em tempo real no Photon Geocoder (Komoot / OpenStreetMap)
 * com restrição geográfica no Vale do Taquari (Lajeado, Estrela, Arroio do Meio)
 */
async function buscarPhoton(termo, { cidadeDetectada = null, numPredial = null, buscaEndereco = false, buscaBairro = false } = {}) {
	try {
		const cidadeConsulta = cidadeDetectada || "Lajeado";
		const consulta = normalizarTexto(termo).includes(normalizarTexto(cidadeConsulta))
			? termo
			: `${termo}, ${cidadeConsulta}, RS`;
		// bbox do Vale do Taquari (Lajeado/Estrela e entorno): minLon,minLat,maxLon,maxLat.
		// Cidade declarada fora da cobertura (ex.: Teutônia, a leste da bbox):
		// busca sem bbox/viés de Lajeado e só aceita resultado daquela cidade.
		const foraDaCobertura = cidadeDetectada &&
			!CIDADES_COBERTURA_COTA.includes(normalizarTexto(cidadeDetectada));
		const url = foraDaCobertura
			? `https://photon.komoot.io/api/?q=${encodeURIComponent(consulta)}&limit=10`
			: `https://photon.komoot.io/api/?q=${encodeURIComponent(
				consulta
			)}&bbox=-52.05,-29.55,-51.85,-29.38&lat=-29.4669&lon=-51.9611&limit=10`;
		const resp = await fetch(url);
		if (!resp.ok) return [];

		const json = await resp.json();
		const features = json.features || [];
		const cidadesAceitas = ["lajeado", "estrela", "arroio do meio", "cruzeiro do sul", "bom retiro do sul", "colinas", "imigrante", "venancio aires", "teutonia"];
		const tokensCidadeDetectada = cidadeDetectada ? tokensIdentidade(cidadeDetectada) : [];
		const tokensBusca = tokensIdentidade(removerNumeroPredial(termo, numPredial))
			.filter((t) => t !== "rs" && t !== "bairro" && !tokensCidadeDetectada.includes(t));

		const resultados = [];
		for (const f of features) {
			const lat = f.geometry?.coordinates?.[1];
			const lon = f.geometry?.coordinates?.[0];
			if (!lat || !lon) continue;
			const props = f.properties || {};
			if (props.countrycode && props.countrycode !== "BR") continue;
			const cidade = normalizarTexto(props.city || "");
			// Cidade explícita na busca manda: endereço de Estrela não casa com Lajeado e vice-versa.
			if (cidadeDetectada && cidade !== normalizarTexto(cidadeDetectada)) continue;
			if (!cidadeDetectada && cidade && !cidadesAceitas.includes(cidade)) continue;

			const tokensNome = tokensIdentidade(props.name || "");
			const tokensRua = tokensIdentidade(props.street || "");
			const ehRua = props.type === "street";
			const ehBairro = ["district", "locality", "city"].includes(props.type);
			// Endereço: a rua do resultado precisa ser a rua buscada, token a token
			// ("Rua Cel. Júlio May, 242" não casa com "Rua C, 242" nem com POI de outra rua).
			const ruaConfere = tokensBusca.length > 0 &&
				(tokensBusca.every((t) => tokensRua.includes(t)) ||
					(ehRua && tokensBusca.every((t) => tokensNome.includes(t))));
			// Local pelo nome: todos os termos precisam estar no nome
			// ("Universidade Univates" não casa com "Lago Univates").
			const nomeConfere = tokensBusca.length > 0 && tokensBusca.every((t) => tokensNome.includes(t));
			if (buscaBairro && !ehBairro) continue;
			if (buscaEndereco ? !ruaConfere : !(nomeConfere || (ehBairro && tokensNome.some((t) => tokensBusca.includes(t))))) continue;

			const tipoViaBusca = tokensCanonicos(termo)[0] || "";
			const tipoViaResultado = tokensCanonicos(props.street || props.name || "")[0] || "";
			const tipoViaDivergente = buscaEndereco && TIPOS_VIA.has(tipoViaBusca) &&
				TIPOS_VIA.has(tipoViaResultado) && tipoViaResultado !== tipoViaBusca;
			const numeroConfere = Boolean(numPredial && String(props.housenumber || "") === String(numPredial));
			const numeroDivergente = Boolean(numPredial && props.housenumber && !numeroConfere);
			let prioridade;
			let precisao;
			if (numeroConfere && ruaConfere) { prioridade = 0.3; precisao = "verificada"; }
			else if (ehRua) { prioridade = numPredial ? 2.2 : 1.0; precisao = "centroide"; }
			else if (ehBairro) { prioridade = buscaBairro ? 0.5 : 1.6; precisao = "centroide"; }
			else if (buscaEndereco) { prioridade = numeroDivergente ? 2.8 : 2.6; precisao = "aproximada"; }
			else {
				const tokensExtras = tokensNome.filter((t) => !tokensBusca.includes(t)).length;
				prioridade = tokensExtras === 0 ? 1.2 : 1.8;
				precisao = "verificada";
			}

			const nome = props.name || props.street || "Ponto de Interesse";
			const detalhePartes = [
				props.street && props.name ? `${props.street}${props.housenumber ? `, ${props.housenumber}` : ""}` : "",
				precisao === "centroide" && ehRua
					? (numPredial ? "centro aproximado da rua (número não localizado)" : "centro aproximado da rua")
					: "",
				props.district || "",
				props.city ? `${props.city} - RS` : "Lajeado - RS",
			].filter(Boolean);

			resultados.push({
				nome: numeroConfere && !props.name ? `${nome}, ${numPredial}` : nome,
				tipo: props.osm_value === "school" || props.osm_value === "university"
					? "escola"
					: props.osm_value === "hospital" || props.osm_value === "pharmacy"
						? "hospital"
						: ehRua ? "rua" : "estabelecimento",
				detalhe: detalhePartes.join(" - "),
				coords: [lat, lon],
				cidade: cidade || null,
				cota: null, // preenchida só p/ posição verificada, em buscarDestinosCalibrados
				prioridade: prioridade + (tipoViaDivergente ? 0.6 : 0),
				precisao,
				fonte: "photon-osm",
			});
		}
		return resultados;
	} catch (e) {
		console.warn("Photon search error:", e);
		return [];
	}
}

let _cacheEstabelecimentos = null;
let _carregandoEstabelecimentos = null;
let _cacheRuasCalibradas = null;
let _carregandoRuasCalibradas = null;

async function carregarEstabelecimentosLajeado() {
	if (_cacheEstabelecimentos) return _cacheEstabelecimentos;
	if (_carregandoEstabelecimentos) return _carregandoEstabelecimentos;

	_carregandoEstabelecimentos = (async () => {
		try {
			const res = await fetch("/estabelecimentos_lajeado.json");
			if (!res.ok) throw new Error("Falha ao buscar estabelecimentos");
			const dados = await res.json();
			_cacheEstabelecimentos = Array.isArray(dados) ? dados : [];
			return _cacheEstabelecimentos;
		} catch (e) {
			console.warn("Não foi possível carregar estabelecimentos_lajeado.json:", e);
			_cacheEstabelecimentos = [];
			return [];
		} finally {
			_carregandoEstabelecimentos = null;
		}
	})();

	return _carregandoEstabelecimentos;
}

export async function carregarRuasCalibradasLajeado() {
	if (_cacheRuasCalibradas) return _cacheRuasCalibradas;
	if (_carregandoRuasCalibradas) return _carregandoRuasCalibradas;

	_carregandoRuasCalibradas = (async () => {
		try {
			const res = await fetch("/ruas_calibradas.json");
			if (!res.ok) throw new Error("Falha ao buscar ruas calibradas");
			const dados = await res.json();
			let todas = Array.isArray(dados) ? dados : [];
			// Complementacao da malha urbana em partes (ver
			// flood-map-backend/completar_malha_urbana.py).
			try {
				const idx = await fetch("/ruas_malha_indice.json");
				if (idx.ok) {
					const partes = await idx.json();
					const listas = await Promise.all(
						(partes || []).map(async (nome) => {
							const r = await fetch(`/${nome}`);
							return r.ok ? r.json() : [];
						})
					);
					for (const lista of listas) {
						if (Array.isArray(lista)) todas = todas.concat(lista);
					}
				}
			} catch (e) {
				console.warn("Partes da malha nao carregadas:", e);
			}
			_cacheRuasCalibradas = todas;
			return _cacheRuasCalibradas;
		} catch (e) {
			console.warn("Não foi possível carregar ruas_calibradas.json:", e);
			_cacheRuasCalibradas = [];
			return [];
		} finally {
			_carregandoRuasCalibradas = null;
		}
	})();

	return _carregandoRuasCalibradas;
}

// Inicia pré-carregamento imediato das ruas em background para estar pronto no primeiro cálculo
if (typeof window !== "undefined") {
	setTimeout(() => {
		carregarRuasCalibradasLajeado();
	}, 100);
}

/**
 * Interpolação precisa de coordenadas e cota altimétrica com base no número predial na extensão métrica da via
 */
function estimarCoordenadaECotaPorNumero(rua, numero) {
	let segs = [];
	try {
		const j = JSON.parse(rua.coordenadas_json);
		if (Array.isArray(j)) segs = j;
	} catch (e) {}

	const coordsComCota = [];
	segs.forEach((seg) => {
		if (Array.isArray(seg.coords)) {
			seg.coords.forEach((pt) => {
				// Ponte conta no comprimento e entra com a cota
				// estimada do tabuleiro (+-3 m), não a do DEM sob ele.
				coordsComCota.push({ coord: pt, cota: seg.cota ?? null });
			});
		}
	});

	if (coordsComCota.length === 0) {
		// Sem geometria não há posição nem cota confiáveis: nada de centro da cidade inventado.
		return { coords: null, cota: null, precisao: "sem-dado" };
	}

	// Remove pontos adjacentes idênticos na junção dos trechos
	const pontosUnicos = [];
	coordsComCota.forEach((item) => {
		if (
			pontosUnicos.length === 0 ||
			pontosUnicos[pontosUnicos.length - 1].coord[0] !== item.coord[0] ||
			pontosUnicos[pontosUnicos.length - 1].coord[1] !== item.coord[1]
		) {
			pontosUnicos.push(item);
		}
	});

	// A base funde trechos desconectados da mesma rua pelo nome (saltos de
	// centenas de metros/km entre pontos consecutivos). Separar os trechos e
	// interpolar SOMENTE dentro de um trecho contínuo — nunca atravessar o salto.
	const SALTO_MAX_M = 150;
	const trechos = [[pontosUnicos[0]]];
	for (let i = 1; i < pontosUnicos.length; i++) {
		const anterior = pontosUnicos[i - 1].coord;
		const atual = pontosUnicos[i].coord;
		const salto = calcularDistanciaMetros(anterior[0], anterior[1], atual[0], atual[1]);
		if (salto > SALTO_MAX_M) trechos.push([]);
		trechos[trechos.length - 1].push(pontosUnicos[i]);
	}
	const comprimentoTrecho = (trecho) => {
		let total = 0;
		for (let i = 0; i < trecho.length - 1; i++) {
			total += calcularDistanciaMetros(
				trecho[i].coord[0], trecho[i].coord[1],
				trecho[i + 1].coord[0], trecho[i + 1].coord[1]
			);
		}
		return total;
	};
	// Com número: trecho contínuo cujo comprimento comporta o número com a
	// menor sobra (numeração métrica); sem número: trecho mais longo.
	const trechosComComprimento = trechos.map((trecho) => ({ trecho, comprimento: comprimentoTrecho(trecho) }));
	let escolhido;
	if (numero) {
		const comportam = trechosComComprimento
			.filter((t) => t.comprimento >= numero)
			.sort((a, b) => a.comprimento - b.comprimento);
		escolhido = comportam[0] ||
			trechosComComprimento.reduce((a, b) => (b.comprimento > a.comprimento ? b : a));
	} else {
		escolhido = trechosComComprimento.reduce((a, b) => (b.comprimento > a.comprimento ? b : a));
	}
	const pontosTrecho = escolhido.trecho;
	const comprimentoEscolhido = escolhido.comprimento;

	const segDists = [];
	let comprimentoTotalMetros = 0;
	for (let i = 0; i < pontosTrecho.length - 1; i++) {
		const distMeters = calcularDistanciaMetros(
			pontosTrecho[i].coord[0], pontosTrecho[i].coord[1],
			pontosTrecho[i + 1].coord[0], pontosTrecho[i + 1].coord[1]
		);
		segDists.push(distMeters);
		comprimentoTotalMetros += distMeters;
	}

	// Numeração predial métrica: número ≈ metros desde o início da via.
	// Sem número, o ponto é o meio do trecho contínuo mais longo (não o
	// primeiro ponto da rua fundida, que caía em outro bairro/cota).
	// Número muito além do comprimento do trecho = posição incerta:
	// mantém a estimativa visual, mas sem cota herdada.
	const numeroAlemDoTrecho = Boolean(numero && comprimentoTotalMetros > 10 && numero > comprimentoTotalMetros * 1.25);
	let targetDist;
	if (!numero || pontosTrecho.length === 1) {
		targetDist = comprimentoTotalMetros / 2;
	} else if (comprimentoTotalMetros > 10) {
		targetDist = Math.min(Math.max(numero, comprimentoTotalMetros * 0.05), comprimentoTotalMetros * 0.95);
	} else {
		targetDist = 5;
	}

	// Interpola a coordenada exata ao longo da polilinha
	let acc = 0;
	let resCoord = pontosTrecho[pontosTrecho.length - 1].coord;
	let resCota = pontosTrecho[pontosTrecho.length - 1].cota ?? null;

	for (let i = 0; i < segDists.length; i++) {
		const d = segDists[i];
		if (acc + d >= targetDist) {
			const frac = d > 0 ? (targetDist - acc) / d : 0;
			const p1 = pontosTrecho[i].coord;
			const p2 = pontosTrecho[i + 1].coord;
			const c1 = pontosTrecho[i].cota ?? null;
			const c2 = pontosTrecho[i + 1].cota ?? null;
			resCoord = [
				p1[0] + (p2[0] - p1[0]) * frac,
				p1[1] + (p2[1] - p1[1]) * frac,
			];
			// Só interpola cota entre dois pontos com cota; sem dado
			// o resultado é null, sem herdar da cabeceira.
			resCota = c1 !== null && c2 !== null ? c1 + (c2 - c1) * frac : null;
			break;
		}
		acc += d;
	}

	return {
		coords: resCoord,
		// Centroide (sem número) não carrega cota: o meio da rua não é o endereço.
		cota: numeroAlemDoTrecho || !numero ? null : converterElevacaoDemParaRegua(resCota),
		precisao: !numero ? "centroide" : numeroAlemDoTrecho ? "aproximada" : "estimada",
		trechos: trechos.length,
		comprimentoTrecho: comprimentoEscolhido,
	};
}

/**
 * Função de busca inteligente e calibrada de destinos em Lajeado
 * 1. Base Calibrada Local (Univates, CEAT, HBB, etc.)
 * 2. Base Completa de Estabelecimentos Comerciais e de Serviços de Lajeado (OSM)
 * 3. Ruas de Lajeado (com número predial interpolado)
 * 4. Photon Geocoder (Busca em tempo real)
 */
export async function buscarDestinosCalibrados(termo, listaRuas = []) {
	if (!termo || termo.trim().length < 2) {
		return [];
	}

	const tNorm = normalizarTexto(termo);
	const numPredial = extrairNumeroPredial(termo);
	// Base de estabelecimentos cobre tambem Arroio do Meio/Cruzeiro do Sul
	// (rotulo por malha IBGE; malha de cotas segue so Lajeado/Estrela).
	// Cidade vizinha declarada (ex.: Teutônia) também é detectada: sem isso,
	// "Rua X, 766, Teutônia" casava com a Rua Teutonia de Lajeado/Estrela.
	const cidadeVizinha = CIDADES_VIZINHAS_SEM_COTA.find((c) =>
		new RegExp(`\\b${normalizarTexto(c)}\\b`).test(tNorm));
	const cidadeDetectada = /\bArroio do Meio\b/i.test(termo)
		? "Arroio do Meio"
		: /\bCruzeiro do Sul\b/i.test(termo)
			? "Cruzeiro do Sul"
			: /\bEstrela\b/i.test(termo)
				? "Estrela"
				: /\bLajeado\b/i.test(termo)
					? "Lajeado"
					: cidadeVizinha || null;
	// Preserva números do nome da rua ("7 de Setembro"); remove só o predial
	// e a cidade detectada (última ocorrência: "Rua Teutonia, Estrela" mantém
	// o nome da rua; remover toda cidade conhecida apagava a busca).
	let tSemNumero = normalizarTexto(removerNumeroPredial(termo, numPredial))
		.replace(/\brs\b/g, "").replace(/\s+/g, " ").trim();
	if (cidadeDetectada) {
		const fraseCidade = normalizarTexto(cidadeDetectada);
		const idx = tSemNumero.lastIndexOf(fraseCidade);
		if (idx >= 0) {
			tSemNumero = `${tSemNumero.slice(0, idx)} ${tSemNumero.slice(idx + fraseCidade.length)}`
				.replace(/\s+/g, " ").trim();
		}
	}
	const tokensBusca = tokensIdentidade(tSemNumero).filter((t) => t !== "bairro");
	// Busca de endereço = começa com tipo de via ou traz número predial.
	// Nesse caso só vale quem confere rua (+número), nunca POI pelo nome.
	const primeiroToken = tokensCanonicos(tSemNumero)[0] || "";
	const buscaEndereco = TIPOS_VIA.has(primeiroToken) || Boolean(numPredial);
	// "Bairro X" / "Centro, Estrela": busca de localidade, não de POI pelo nome.
	const buscaBairro = /^bairro\b/.test(tNorm) ||
		(Boolean(cidadeDetectada) && !buscaEndereco && tokensBusca.length === 1 && tokensBusca[0] === "centro");
	const resultados = [];
	const idsVistos = new Map();
	const adicionar = (resultado) => {
		if (!resultado.coords) return;
		const idKey = `${resultado.coords[0].toFixed(4)},${resultado.coords[1].toFixed(4)}`;
		const existente = idsVistos.get(idKey);
		if (existente) {
			// Mesmo ponto: fica o resultado de melhor prioridade (ex.: centroide
			// da rua do Photon sobre trecho local incerto no mesmo lugar).
			if ((resultado.prioridade || 99) < (existente.prioridade || 99)) {
				resultados[resultados.indexOf(existente)] = resultado;
				idsVistos.set(idKey, resultado);
			}
			return;
		}
		idsVistos.set(idKey, resultado);
		resultados.push(resultado);
	};
	// Endereço (rua+número) declarado num detalhe tipo "Rua X, 340 - Centro".
	const enderecoDoDetalhe = (detalhe = "") => {
		const parte = String(detalhe).split(" - ")[0];
		return { tokens: tokensIdentidade(parte), numero: extrairNumeroPredial(parte) };
	};
	const ruaConfere = (tokensRua) =>
		tokensBusca.length > 0 && tokensRua.length > 0 &&
		tokensBusca.every((t) => tokensRua.includes(t));

	// Ranking (menor = melhor): endereço oficial conferido 0,05 · alias oficial
	// 0,1 · número conferido no OSM 0,3 · interpolação local 0,9 · centroide de
	// rua sem número 1,0 · POI vizinho/centroide com número ≥2,2. Centroide e
	// POI vizinho nunca vencem local oficial nem endereço conferido.

	// 1. Marcos e locais oficiais de Lajeado (Univates, CEAT, HBB, etc.)
	// Busca explícita em outra cidade não casa com local oficial de Lajeado.
	for (const loc of cidadeDetectada && cidadeDetectada !== "Lajeado" ? [] : LOCAIS_OFICIAIS_LAJEADO) {
		const nNorm = normalizarTexto(loc.nome);
		const aliasesNorm = (loc.aliases || []).map(normalizarTexto);
		const endereco = enderecoDoDetalhe(loc.detalhe);
		const enderecoConfere = Boolean(numPredial && endereco.numero === numPredial && ruaConfere(endereco.tokens));
		const ruaSemNumeroConfere = !numPredial && buscaEndereco && ruaConfere(endereco.tokens);
		const aliasExato = aliasesNorm.some((a) => a === tNorm);
		const aliasContido = aliasesNorm.some(
			(a) => new RegExp(`\\b${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(tNorm)
		);
		const nomeConfere = tokensBusca.length > 0 &&
			tokensBusca.every((t) => tokensIdentidade(loc.nome).includes(t) ||
				aliasesNorm.some((a) => tokensIdentidade(a).includes(t)));

		// Em busca de endereço, local só entra se o endereço dele confere:
		// "Av. Pres. Castelo Branco, 42" é a Rodoviária, não o Castelinho.
		if (buscaBairro && !aliasExato) continue;
		if (buscaEndereco && !enderecoConfere && !ruaSemNumeroConfere) continue;
		if (!buscaEndereco && !aliasExato && !aliasContido && !nomeConfere) continue;

		adicionar({
			nome: loc.nome,
			tipo: loc.tipo || "local",
			detalhe: loc.detalhe,
			coords: loc.coords,
			cidade: "lajeado",
			cota: converterElevacaoDemParaRegua(loc.cota),
			prioridade: enderecoConfere ? 0.05 : aliasExato ? 0.1 : aliasContido ? 0.2 : ruaSemNumeroConfere ? 1.7 : 0.7,
			precisao: "verificada",
			fonte: "local-oficial",
		});
	}

	// 2. Estabelecimentos (OSM), com cidade rotulada pela malha IBGE
	// (Lajeado/Estrela/Arroio do Meio/Cruzeiro do Sul): pelo nome, ou pelo
	// endereço declarado. Cidade explícita na busca filtra; nome-código
	// ES### (oculto_busca) fica na base, fora da busca.
	try {
		const listaEstab = await carregarEstabelecimentosLajeado();
		let adicionados = 0;
		for (const est of listaEstab) {
			if (adicionados >= 5) break;
			if (est.oculto_busca) continue;
			if (cidadeDetectada && normalizarTexto(est.cidade || "") !== normalizarTexto(cidadeDetectada)) continue;
			const endereco = enderecoDoDetalhe(est.detalhe || "");
			const enderecoConfere = Boolean(numPredial && endereco.numero === numPredial && ruaConfere(endereco.tokens));
			const tokensNome = tokensIdentidade(est.nome || "");
			// "Prefeitura Municipal de Arroio do Meio": cidade no nome não
			// quebra o nome exato (a busca já removeu a cidade do termo).
			const tokensCidade = tokensIdentidade(est.cidade || "");
			const tokensNomeSemCidade = tokensNome.filter((t) => !tokensCidade.includes(t));
			const nomeExato = tokensBusca.length > 0 && tokensBusca.length === tokensNomeSemCidade.length &&
				tokensBusca.every((t) => tokensNomeSemCidade.includes(t));
			const nomeConfere = tokensBusca.length > 0 && tokensBusca.every((t) => tokensNome.includes(t));
			if (buscaBairro) continue;
			if (buscaEndereco ? !enderecoConfere : !nomeConfere) continue;
			const antes = resultados.length;
			adicionar({
				nome: est.nome,
				tipo: est.tipo || "comercio",
				// Detalhe genérico já traz "(Categoria)"; não duplicar.
				detalhe: est.categoria && !(est.detalhe || "").includes(`(${est.categoria})`)
					? `${est.detalhe} • ${est.categoria}`
					: est.detalhe,
				coords: est.coords,
				cidade: est.cidade ? normalizarTexto(est.cidade) : null,
				cota: null, // base de estabelecimentos não tem cota; não herdar de segmento distante
				// Sem cidade na busca, Lajeado é o padrão (como nas ruas):
				// Estrela depois, fora da malha de cotas (Arroio/Cruzeiro)
				// por último; rota lá cai no aviso de cobertura.
				prioridade: (enderecoConfere ? 0.7 : nomeExato ? 1.4 : 2.8) +
					(!cidadeDetectada && normalizarTexto(est.cidade || "") === "estrela" ? 0.35
						: !cidadeDetectada && !["lajeado", "estrela"].includes(normalizarTexto(est.cidade || "")) ? 0.55 : 0),
				precisao: "verificada",
				fonte: "local-estabelecimento",
			});
			if (resultados.length > antes) adicionados++;
		}
	} catch (e) {
		console.warn("Erro ao filtrar estabelecimentos:", e);
	}

	// 3. Ruas da base local (interpolação por número dentro de trecho contínuo).
	// Match por token inteiro: "Rua C" não casa com "Rua Cel. Júlio May".
	let ruasParaBuscar = Array.isArray(listaRuas) && listaRuas.length > 0 ? listaRuas : null;
	if (!ruasParaBuscar) {
		try {
			ruasParaBuscar = await carregarRuasCalibradasLajeado();
		} catch (_) {
			ruasParaBuscar = [];
		}
	}
	for (const rua of ruasParaBuscar) {
		// Cidade declarada fora da cobertura: rua local (Lajeado/Estrela)
		// nunca é o endereço, mesmo homônima ou sem cidade rotulada.
		if (cidadeDetectada && !CIDADES_COBERTURA_COTA.includes(normalizarTexto(cidadeDetectada))) break;
		if (cidadeDetectada && rua.cidade && normalizarTexto(rua.cidade) !== normalizarTexto(cidadeDetectada)) continue;
		const tokensRua = tokensIdentidade(rua.nome || "");
		if (!tokensRua.length || !tokensBusca.length) continue;
		const matchExato = tokensRua.length === tokensBusca.length &&
			tokensBusca.every((t) => tokensRua.includes(t));
		const matchTokens = tokensBusca.every((t) => tokensRua.includes(t)) ||
			tokensRua.every((t) => tokensBusca.includes(t));
		if (!matchExato && !matchTokens) continue;
		// Rua de um token curto ("Rua C") só vale se a busca for exatamente ela.
		if (!matchExato && tokensRua.every((t) => t.length < 3)) continue;

		const tipoViaRua = tokensCanonicos(rua.nome || "")[0] || "";
		const tipoViaDivergente = buscaEndereco && TIPOS_VIA.has(primeiroToken) &&
			TIPOS_VIA.has(tipoViaRua) && tipoViaRua !== primeiroToken;
		const { coords, cota, precisao, comprimentoTrecho } = estimarCoordenadaECotaPorNumero(rua, numPredial);
		adicionar({
			nome: numPredial ? `${rua.nome}, ${numPredial}` : rua.nome,
			tipo: "rua",
			detalhe: [
				precisao === "centroide" ? "centro aproximado da rua" : precisao === "aproximada" ? "posição estimada (número além do trecho mapeado)" : "posição estimada pelo número",
				rua.bairro ? `Bairro ${rua.bairro}` : null,
				`${rua.cidade === "estrela" ? "Estrela" : "Lajeado"} - RS`,
			].filter(Boolean).join(" - "),
			coords,
			cidade: rua.cidade || "lajeado",
			cota: cota ?? null, // sem fallback para cota_bloqueio da rua inteira
			// Trecho que nao comporta o numero (posicao aproximada) perde p/ o que comporta.
			// Sem cidade na busca, Lajeado é o padrão: homônima de Estrela vem depois.
			prioridade: (matchExato ? (numPredial ? 0.9 : 1.15) : numPredial ? 1.8 : 2.4) +
				(precisao === "aproximada" ? 0.4 : 0) + (tipoViaDivergente ? 0.6 : 0) +
				(!cidadeDetectada && rua.cidade === "estrela" ? 0.35 : 0),
			comprimentoTrecho: comprimentoTrecho || 0,
			precisao,
			fonte: "local-rua",
		});
	}

	// 4. Geocodificador externo (Photon/OSM). Cota só para posição verificada
	// (número conferido ou POI pelo nome); centroide/POI vizinho = sem dado.
	const temLocalConhecido = resultados.some((r) => (r.prioridade || 99) <= 0.2);
	const usarPhoton = Boolean(buscaEndereco || cidadeDetectada || temLocalConhecido || resultados.length < 3);
	if (usarPhoton) {
		try {
			const photonPromise = buscarPhoton(termo, { cidadeDetectada, numPredial, buscaEndereco, buscaBairro });
			const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve([]), 2500));
			const photonResultados = await Promise.race([photonPromise, timeoutPromise]);
			for (const p of photonResultados) {
				const duplicado = resultados.some(
					(r) => (r.prioridade || 99) < p.prioridade &&
						calcularDistanciaMetros(r.coords[0], r.coords[1], p.coords[0], p.coords[1]) < 80
				);
				if (duplicado) continue;
				// Cota só onde a base cobre (Lajeado/Estrela) e na cidade do ponto.
				p.cota = p.precisao !== "verificada" || !["lajeado", "estrela"].includes(p.cidade || "")
					? null
					: estimarCotaTerreno(p.coords[0], p.coords[1], p.detalhe || p.nome, ruasParaBuscar, p.cidade);
				adicionar(p);
			}
		} catch (_) {}
	}

	// Trechos homônimos espalhados (>600 m entre candidatos da mesma rua):
	// a interpolação local não sabe qual trecho é o certo — rebaixa e tira a
	// cota, deixando o centroide da rua do Photon (trecho certo) vencer.
	const locaisPorRua = new Map();
	for (const r of resultados.filter((x) => x.fonte === "local-rua")) {
		// Homônima na outra cidade não é trecho desconectado: chave inclui a cidade.
		const chave = `${r.cidade || "lajeado"}:${normalizarTexto(r.nome.replace(/, \d+$/, ""))}`;
		if (!locaisPorRua.has(chave)) locaisPorRua.set(chave, []);
		locaisPorRua.get(chave).push(r);
	}
	for (const grupo of locaisPorRua.values()) {
		const espalhado = grupo.some((a) => grupo.some((b) =>
			calcularDistanciaMetros(a.coords[0], a.coords[1], b.coords[0], b.coords[1]) > 600));
		if (espalhado) {
			for (const r of grupo) {
				r.prioridade += 1.4;
				r.precisao = "aproximada";
				r.cota = null;
				r.detalhe = r.detalhe.replace("posição estimada pelo número", "trecho incerto (rua com trechos desconectados)")
					.replace("centro aproximado da rua", "trecho incerto (rua com trechos desconectados)");
			}
		}
	}

	// Rua local interpolada longe de todo resultado externo verificado da mesma
	// busca é trecho/homônima errada da base fundida: descartar.
	const externosVerificados = resultados.filter((r) => r.fonte === "photon-osm" && r.precisao === "verificada");
	const filtrados = externosVerificados.length === 0
		? resultados
		: resultados.filter(
				(r) =>
					r.fonte !== "local-rua" ||
					externosVerificados.some(
						(e) => calcularDistanciaMetros(r.coords[0], r.coords[1], e.coords[0], e.coords[1]) < 600
					)
			);

	filtrados.sort((a, b) =>
		((a.prioridade || 99) - (b.prioridade || 99)) ||
		((b.comprimentoTrecho || 0) - (a.comprimentoTrecho || 0)));
	return filtrados.slice(0, 8);
}
