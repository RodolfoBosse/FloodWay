import { converterElevacaoDemParaRegua } from "./cotas";
/**
 * MOTOR DE BUSCA GEOGRÁFICA INTELIGENTE DE LAJEADO E VALE DO TAQUARI
 * Modelo híbrido estilo Google Maps:
 * 1. Base Calibrada Local (Pontos e apelidos mais comuns como CEAT, Univates, HBB, Dick, etc.)
 * 2. Base Oficial de Ruas de Lajeado (com cálculo e interpolação por número predial)
 * 3. Photon Geocoding Engine (Busca fonética e livre em toda a base mundial do OpenStreetMap,
 *    com viés restrito em Lajeado e região do Vale do Taquari)
 * 4. Nominatim OpenStreetMap (Fallback complementar com bounding-box estrita)
 */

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
		coords: [-29.4477, -51.9639],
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
		coords: [-29.45878, -51.9701],
		aliases: ["sao joao batista", "colegio sao joao batista", "joao batista de mello", "cnec lajeado"],
		cota: 46.5,
	},
	{
		nome: "EEEF Manuel Bandeira",
		tipo: "escola",
		detalhe: "Rua Dona Theresa Christina, 598 - Florestal",
		coords: [-29.4580, -51.9695],
		aliases: ["manuel bandeira", "escola manuel bandeira", "eeef manuel bandeira"],
		cota: 45.0,
	},
	{
		nome: "SENAI Lajeado",
		tipo: "escola",
		detalhe: "Av. Senador Alberto Pasqualini, 1874 - São Cristóvão",
		coords: [-29.4455, -51.9542],
		aliases: ["senai", "senai lajeado", "escola senai"],
		cota: 56.0,
	},
	{
		nome: "SENAC Lajeado",
		tipo: "escola",
		detalhe: "Av. Senador Alberto Pasqualini, 421 - Americano",
		coords: [-29.4585, -51.9658],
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
		coords: [-29.4476, -51.9640],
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
		coords: [-29.4539, -51.9825],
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
		coords: [-29.4650, -51.9665],
		aliases: ["policia civil", "delegacia", "dppa", "delegacia de lajeado"],
		cota: 34.0,
	},
	{
		nome: "Fórum da Comarca de Lajeado (TJRS)",
		tipo: "estabelecimento",
		detalhe: "Rua Paulo Frederico Schumacher, 77 - Moinhos",
		coords: [-29.4591, -51.9644],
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
		detalhe: "Rua Santos Filho - Centro",
		coords: [-29.4644, -51.9646],
		aliases: ["parque do dick", "dick", "parque dick", "parque theobaldo dick", "lago do dick"],
		cota: 26.5,
	},
	{
		nome: "Parque Histórico de Lajeado",
		tipo: "estabelecimento",
		detalhe: "Av. Lourenço Mayer da Silva - Alto do Parque",
		coords: [-29.4562, -51.9534],
		aliases: ["parque historico", "parque alemao", "deutscher kolonie park"],
		cota: 47.0,
	},
	{
		nome: "Jardim Botânico de Lajeado",
		tipo: "estabelecimento",
		detalhe: "Rua Carlos Spohr Filho - Moinhos d'Água",
		coords: [-29.4553, -51.9964],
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
		detalhe: "Rua Silva Jardim, 135 - Centro",
		coords: [-29.4678, -51.9620],
		aliases: ["sesc", "sesc lajeado", "academia sesc"],
		cota: 32.0,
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
		coords: [-29.4655, -51.9630],
		aliases: ["imec centro", "supermercado imec centro", "imec julio de castilhos"],
		cota: 32.5,
	},
	{
		nome: "Supermercado Imec (São Cristóvão)",
		tipo: "estabelecimento",
		detalhe: "Av. Senador Alberto Pasqualini, 1760 - São Cristóvão",
		coords: [-29.4480, -51.9520],
		aliases: ["imec sao cristovao", "imec pasqualini", "supermercado imec sao cristovao"],
		cota: 57.0,
	},
	{
		nome: "Supermercado Imec (Florestal)",
		tipo: "estabelecimento",
		detalhe: "Av. Benjamin Constant, 1758 - Florestal",
		coords: [-29.4633, -51.9616],
		aliases: ["imec florestal", "supermercado imec florestal"],
		cota: 36.0,
	},
	{
		nome: "Desco Atacado Lajeado (Americano)",
		tipo: "estabelecimento",
		detalhe: "Av. Senador Alberto Pasqualini, 659 - Americano",
		coords: [-29.4560, -51.9635],
		aliases: ["desco", "desco atacado", "desco lajeado", "atacado desco"],
		cota: 44.0,
	},
	{
		nome: "Atacadão Lajeado (Antigo Maxxi)",
		tipo: "estabelecimento",
		detalhe: "Av. Senador Alberto Pasqualini, 1476 - São Cristóvão",
		coords: [-29.4490, -51.9540],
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

/**
 * Calcula a cota precisa (altitude do solo/enchente) com base na malha oficial calibrada de ruas
 * @param {number} lat - Latitude do ponto
 * @param {number} lon - Longitude do ponto
 * @param {string} [nomeRua] - Nome da rua ou endereço digitado
 * @param {Array} [listaRuas] - Lista completa de ruas calibradas
 * @returns {number} Cota estimada em metros
 */
export function estimarCotaTerreno(lat, lon, nomeRua = "", listaRuas = []) {
	if (!lat || !lon) return null; // sem dado: não inventar cota

	// Se não recebeu lista de ruas explicitamente, utiliza o cache em memória das 784 vias
	const ruasEfetivas = Array.isArray(listaRuas) && listaRuas.length > 0 
		? listaRuas 
		: (_cacheRuasCalibradas || []);

	const termoNorm = normalizarTexto(nomeRua);

	// 1. Se informou nome da rua/local, tenta encontrar primeiro os segmentos exatos dessa rua
	if (termoNorm && ruasEfetivas.length > 0) {
		let melhorDistRua = Infinity;
		let melhorCotaRua = null;

		for (const rua of ruasEfetivas) {
			const rNorm = normalizarTexto(rua.nome || "");
			if (rNorm && (termoNorm.includes(rNorm) || rNorm.includes(termoNorm))) {
				try {
					const cj = typeof rua.coordenadas_json === "string" ? JSON.parse(rua.coordenadas_json) : rua.coordenadas_json;
					if (Array.isArray(cj)) {
						for (const seg of cj) {
							const cota = seg.cota || rua.cota_bloqueio || rua.altitude_min;
							if (Array.isArray(seg.coords)) {
								for (const p of seg.coords) {
									const d = calcularDistanciaMetros(lat, lon, p[0], p[1]);
									if (d < melhorDistRua && cota) {
										melhorDistRua = d;
										melhorCotaRua = cota;
									}
								}
							}
						}
					}
				} catch (_) {}

				if (!melhorCotaRua && (rua.cota_bloqueio || rua.altitude_min)) {
					melhorCotaRua = rua.cota_bloqueio || rua.altitude_min;
				}
			}
		}

		if (melhorCotaRua !== null && melhorDistRua < 300) {
			return converterElevacaoDemParaRegua(melhorCotaRua);
		}
	}

	// 2. Se não encontrou pelo nome da rua, busca o segmento de rua mais próximo por proximidade geográfica pura (GPS)
	if (ruasEfetivas.length > 0) {
		let melhorDist = Infinity;
		let melhorCota = null;

		for (const rua of ruasEfetivas) {
			try {
				const cj = typeof rua.coordenadas_json === "string" ? JSON.parse(rua.coordenadas_json) : rua.coordenadas_json;
				if (Array.isArray(cj)) {
					for (const seg of cj) {
						const cota = seg.cota || rua.cota_bloqueio || rua.altitude_min;
						if (Array.isArray(seg.coords)) {
							for (const p of seg.coords) {
								const d = calcularDistanciaMetros(lat, lon, p[0], p[1]);
								if (d < melhorDist && cota) {
									melhorDist = d;
									melhorCota = cota;
								}
							}
						}
					}
				}
			} catch (_) {}
		}

		if (melhorCota !== null && melhorDist < 300) {
			return converterElevacaoDemParaRegua(melhorCota);
		}
	}

	// 3. Fallback inteligente baseado em locais oficiais conhecidos mais próximos
	let melhorDistOficial = Infinity;
	let cotaOficial = null;
	for (const loc of LOCAIS_OFICIAIS_LAJEADO) {
		if (loc.coords && loc.cota) {
			const d = calcularDistanciaMetros(lat, lon, loc.coords[0], loc.coords[1]);
			if (d < melhorDistOficial) {
				melhorDistOficial = d;
				cotaOficial = loc.cota;
			}
		}
	}
	if (cotaOficial !== null && melhorDistOficial < 500) {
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
async function buscarPhoton(termo, { cidadeDetectada = null, numPredial = null, tokens = [] } = {}) {
	try {
		const cidadeConsulta = cidadeDetectada || "Lajeado";
		const consulta = normalizarTexto(termo).includes(normalizarTexto(cidadeConsulta))
			? termo
			: `${termo}, ${cidadeConsulta}, RS`;
		// bbox do Vale do Taquari (Lajeado/Estrela e entorno): minLon,minLat,maxLon,maxLat
		const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(
			consulta
		)}&bbox=-52.05,-29.55,-51.85,-29.38&lat=-29.4669&lon=-51.9611&limit=10`;
		const resp = await fetch(url);
		if (!resp.ok) return [];

		const json = await resp.json();
		const features = json.features || [];
		const cidadesAceitas = ["lajeado", "estrela", "arroio do meio", "cruzeiro do sul", "bom retiro do sul", "colinas", "imigrante", "venancio aires"];
		const tokensRelevantes = tokens.filter(
			(t) => !["rua", "avenida", "av", "travessa", "alameda", "estrada", "lajeado", "estrela", "rs", "de", "da", "do", "das", "dos"].includes(t)
		);

		return features
			.filter((f) => {
				const lat = f.geometry?.coordinates?.[1];
				const lon = f.geometry?.coordinates?.[0];
				if (!lat || !lon) return false;
				const props = f.properties || {};
				if (props.countrycode && props.countrycode !== "BR") return false;
				const cidade = normalizarTexto(props.city || "");
				// Cidade explícita na busca manda: endereço de Estrela não casa com Lajeado e vice-versa.
				if (cidadeDetectada && cidade !== normalizarTexto(cidadeDetectada)) return false;
				if (!cidadeDetectada && cidade && !cidadesAceitas.includes(cidade)) return false;
				// Relevância textual: a maioria dos termos precisa estar no resultado.
				if (tokensRelevantes.length > 0) {
					const textoResultado = normalizarTexto(
						[props.name, props.street, props.district, props.city].filter(Boolean).join(" ")
					);
					const presentes = tokensRelevantes.filter((t) => textoResultado.includes(t)).length;
					if (presentes < Math.ceil(tokensRelevantes.length / 2)) return false;
					// "7 de Setembro" não pode casar com "20 de Setembro".
					const tokensNumericos = tokensRelevantes.filter((t) => /^\d+$/.test(t));
					if (!tokensNumericos.every((t) => new RegExp(`\\b${t}\\b`).test(textoResultado))) return false;
				}
				return true;
			})
			.map((f) => {
				const props = f.properties || {};
				const nome = props.name ||
					(props.street ? `${props.street}${props.housenumber ? `, ${props.housenumber}` : numPredial ? `, ${numPredial}` : ""}` : "Ponto de Interesse");
				const detalhePartes = [
					props.street && props.name ? `${props.street}${props.housenumber ? `, ${props.housenumber}` : ""}` : "",
					props.district || "",
					props.city ? `${props.city} - RS` : "Lajeado - RS",
				].filter(Boolean);
				const numeroConfere = numPredial && String(props.housenumber || "") === String(numPredial);

				return {
					nome,
					tipo: props.osm_value === "school" || props.osm_value === "university"
						? "escola"
						: props.osm_value === "hospital" || props.osm_value === "pharmacy"
							? "hospital"
							: props.type === "street" ? "rua" : "estabelecimento",
					detalhe: detalhePartes.join(" - "),
					coords: [f.geometry.coordinates[1], f.geometry.coordinates[0]],
					cota: null, // preenchida pela base local de cotas em buscarDestinosCalibrados
					prioridade: numeroConfere ? 0.4 : props.type === "street" || (numPredial && props.housenumber) ? 1.05 : 0.6,
					fonte: "photon-osm",
				};
			});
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
			_cacheRuasCalibradas = Array.isArray(dados) ? dados : [];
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
				coordsComCota.push({ coord: pt, cota: seg.cota });
			});
		}
	});

	if (coordsComCota.length === 0) {
		const pt = [rua.latitude_inicio, rua.longitude_inicio].filter(Boolean);
		return {
			coords: pt.length === 2 ? pt : [-29.4668, -51.9614],
			cota: converterElevacaoDemParaRegua(rua.cota_bloqueio || rua.altitude_min),
		};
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

	// Se a busca na rua não encontrou ou a rua não tem número informado:
	// Para pontos de interesse ou residências, a cota mais segura e realista
	// contra inundações é a menor cota (cota_bloqueio / altitude_min) do logradouro.
	if (!numero || pontosUnicos.length === 1) {
		const cotaMaisCritica = rua.cota_bloqueio || rua.altitude_min || pontosUnicos[0].cota || null;
		return {
			coords: pontosUnicos[0].coord,
			cota: converterElevacaoDemParaRegua(cotaMaisCritica),
		};
	}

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
	// Trecho contínuo mais longo é a melhor aposta local; o geocodificador
	// externo é a fonte primária quando há número predial (ver busca).
	const pontosTrecho = trechos.reduce((a, b) =>
		comprimentoTrecho(b) > comprimentoTrecho(a) ? b : a
	);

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

	// No Brasil (padrão métrico urbano ABNT), a numeração predial é a distância em metros
	// a partir do início oficial do logradouro.
	// Se o número estiver dentro do comprimento ou até 15% acima, usa a distância direta.
	// Caso a via seja menor que o número, normaliza proporcionalmente limitando a 95% da extensão.
	let targetDist = numero;
	if (comprimentoTotalMetros > 10) {
		if (targetDist > comprimentoTotalMetros) {
			targetDist = comprimentoTotalMetros * 0.92;
		} else {
			targetDist = Math.max(targetDist, comprimentoTotalMetros * 0.05);
		}
	} else {
		targetDist = 5;
	}

	// Interpola a coordenada exata ao longo da polilinha
	let acc = 0;
	let resCoord = pontosTrecho[pontosTrecho.length - 1].coord;
	let resCota = pontosTrecho[pontosTrecho.length - 1].cota || rua.cota_bloqueio || null;

	for (let i = 0; i < segDists.length; i++) {
		const d = segDists[i];
		if (acc + d >= targetDist) {
			const frac = d > 0 ? (targetDist - acc) / d : 0;
			const p1 = pontosTrecho[i].coord;
			const p2 = pontosTrecho[i + 1].coord;
			const c1 = pontosTrecho[i].cota || rua.cota_bloqueio || null;
			const c2 = pontosTrecho[i + 1].cota || c1;
			resCoord = [
				p1[0] + (p2[0] - p1[0]) * frac,
				p1[1] + (p2[1] - p1[1]) * frac,
			];
			resCota = c1 !== null && c2 ? c1 + (c2 - c1) * frac : c1;
			break;
		}
		acc += d;
	}

	return {
		coords: resCoord,
		cota: converterElevacaoDemParaRegua(resCota),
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
	// Preserva números do nome da rua ("7 de Setembro"); remove só o predial.
	const tSemNumero = normalizarTexto(removerNumeroPredial(termo, numPredial)).replace(/\b(lajeado|estrela|rs)\b/g, "").replace(/\s+/g, " ").trim();
	const cidadeDetectada = /\bEstrela\b/i.test(termo)
		? "Estrela"
		: /\bLajeado\b/i.test(termo)
			? "Lajeado"
			: null;
	const tokens = tSemNumero
		.split(" ")
		.filter((t) => (t.length >= 2 || /^\d+$/.test(t)) && !["lajeado", "estrela", "rs"].includes(t));
	const resultados = [];
	const idsVistos = new Set();

	// Inicia carregamento dos estabelecimentos se ainda não feito
	const promessaEstabelecimentos = carregarEstabelecimentosLajeado();

	// 1. Busca prioritária nos Marcos e Locais Oficiais de Lajeado (Univates, CEAT, HBB, etc.)
	for (const loc of LOCAIS_OFICIAIS_LAJEADO) {
		const nNorm = normalizarTexto(loc.nome);
		const dNorm = normalizarTexto(loc.detalhe);
		const aliasesNorm = (loc.aliases || []).map(normalizarTexto);

		const matchAlias = aliasesNorm.some(
			(a) => a === tNorm || new RegExp(`\\b${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(tNorm)
		);
		const matchNome = nNorm.includes(tNorm) || tNorm.includes(nNorm);
		const matchDetalhe = dNorm.includes(tNorm);
		const matchTokens =
			tokens.length > 0 &&
			tokens.every(
				(tok) =>
					nNorm.includes(tok) ||
					dNorm.includes(tok) ||
					aliasesNorm.some((a) => a.includes(tok))
			);

		if (matchAlias || matchNome || matchDetalhe || matchTokens) {
			const idKey = `${loc.coords[0].toFixed(4)},${loc.coords[1].toFixed(4)}`;
			if (!idsVistos.has(idKey)) {
				idsVistos.add(idKey);
				resultados.push({
					nome: loc.nome,
					tipo: loc.tipo || "local",
					detalhe: loc.detalhe,
					coords: loc.coords,
					cota: converterElevacaoDemParaRegua(loc.cota),
					prioridade: matchAlias ? 1 : 2,
				});
			}
		}
	}

	// 2. Busca na base de todos os Estabelecimentos de Lajeado (Mercados, Farmácias, Lojas, Clínicas, etc.)
	try {
		const listaEstab = await promessaEstabelecimentos;
		for (const est of listaEstab) {
			const eNomeNorm = normalizarTexto(est.nome || "");
			const eDetNorm = normalizarTexto(est.detalhe || "");
			const eCatNorm = normalizarTexto(est.categoria || "");

			const matchDireto = eNomeNorm.includes(tNorm) || tNorm.includes(eNomeNorm);
			const matchTokens =
				tokens.length > 0 &&
				tokens.every(
					(tok) => eNomeNorm.includes(tok) || eDetNorm.includes(tok) || eCatNorm.includes(tok)
				);

			if (matchDireto || matchTokens) {
				const idKey = `${est.coords[0].toFixed(4)},${est.coords[1].toFixed(4)}`;
				if (!idsVistos.has(idKey)) {
					idsVistos.add(idKey);
					resultados.push({
						nome: est.nome,
						tipo: est.tipo || "comercio",
						detalhe: `${est.detalhe} • ${est.categoria || "Lajeado"}`,
						coords: est.coords,
						cota: converterElevacaoDemParaRegua(est.cota),
						prioridade: eNomeNorm.startsWith(tNorm) ? 2 : 3,
					});
				}
			}
			if (resultados.length >= 10) break;
		}
	} catch (e) {
		console.warn("Erro ao filtrar estabelecimentos:", e);
	}

	// 3. Busca na base de Ruas de Lajeado (com suporte a número predial e cota de precisão)
	// Se listaRuas estiver vazia, tenta usar as ruas calibradas carregadas do JSON
	let ruasParaBuscar = Array.isArray(listaRuas) && listaRuas.length > 0 ? listaRuas : null;
	if (!ruasParaBuscar) {
		try {
			ruasParaBuscar = await carregarRuasCalibradasLajeado();
		} catch (_) {
			ruasParaBuscar = [];
		}
	}

	// Inicia busca na base de Ruas de Lajeado (com suporte a número predial e cota de precisão)
	for (const rua of ruasParaBuscar) {
		const rNorm = normalizarTexto(rua.nome || "");
		const bNorm = normalizarTexto(rua.bairro || "");

		const matchExato = rNorm === tSemNumero;
		const matchDireto = rNorm.length >= 4 && (tNorm.includes(rNorm) || rNorm.includes(tSemNumero));
		const matchTokens =
			tokens.length > 0 &&
			rNorm.length >= 3 &&
			tokens.every((tok) => rNorm.includes(tok));

		if (matchExato || matchDireto || matchTokens) {
			const { coords, cota } = estimarCoordenadaECotaPorNumero(rua, numPredial);

			if (coords) {
				const idKey = `${coords[0].toFixed(4)},${coords[1].toFixed(4)}`;
				if (!idsVistos.has(idKey)) {
					idsVistos.add(idKey);
					resultados.push({
						nome: numPredial ? `${rua.nome}, ${numPredial}` : rua.nome,
						tipo: "rua",
						detalhe: [rua.bairro ? `Bairro ${rua.bairro}` : null, `${rua.cidade === "estrela" ? "Estrela" : "Lajeado"} - RS`].filter(Boolean).join(" - "),
						coords: coords,
						cota: cota ?? converterElevacaoDemParaRegua(rua.cota_bloqueio || rua.altitude_min),
						prioridade: matchExato ? 0.8 : matchDireto ? 1.2 : 4,
					});
				}
			}
		}
	}

	// 4. Geocodificador externo (Photon/OSM): fonte PRIMÁRIA de coordenada
	// quando há número predial, cidade explícita (ex.: Estrela, fora da base
	// local) ou local conhecido; a base local complementa com a cota.
	// Sem número nem local conhecido, só complementa se a base local falhar.
	const temLocalConhecido = resultados.some((r) => (r.prioridade || 99) <= 1);
	const usarPhotonPrimario = Boolean(numPredial || cidadeDetectada || temLocalConhecido);
	if (usarPhotonPrimario || resultados.length < 3) {
		try {
			const photonPromise = buscarPhoton(termo, { cidadeDetectada, numPredial, tokens });
			const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve([]), 2500));
			const photonResultados = await Promise.race([photonPromise, timeoutPromise]);
			for (const p of photonResultados) {
				// Dedupe por proximidade: mesmo lugar do resultado local não duplica.
				const duplicado = resultados.some(
					(r) => calcularDistanciaMetros(r.coords[0], r.coords[1], p.coords[0], p.coords[1]) < 80
				);
				if (!duplicado) {
					p.cota = cidadeDetectada === "Estrela"
						? null
						: estimarCotaTerreno(p.coords[0], p.coords[1], p.nome, ruasParaBuscar);
					resultados.push(p);
				}
			}
		} catch (_) {}
	}

	// Rua local interpolada longe de todo resultado externo da mesma busca é
	// trecho desconectado/homônimo errado da base fundida: descartar.
	const externos = resultados.filter((r) => r.fonte === "photon-osm");
	const filtrados = externos.length === 0
		? resultados
		: resultados.filter(
				(r) =>
					r.tipo !== "rua" ||
					r.fonte === "photon-osm" ||
					externos.some(
						(e) => calcularDistanciaMetros(r.coords[0], r.coords[1], e.coords[0], e.coords[1]) < 600
					)
			);

	// Ordena por prioridade
	filtrados.sort((a, b) => (a.prioridade || 99) - (b.prioridade || 99));

	return filtrados.slice(0, 8);
}
