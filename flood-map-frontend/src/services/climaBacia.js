/**
 * Clima da bacia do Taquari-Antas — pontos de previsão de chuva (Open-Meteo)
 * do modal "Clima e cabeceiras".
 *
 * Duas seções, alinhadas às estações rio acima do Guia (/api/montante):
 * - "nasce": onde a chuva nasce — uma cidade por sub-bacia que alimenta o
 *   Taquari (Antas, Carreiro, Guaporé e Forqueta);
 * - "descendo": o que vem descendo pelo Taquari, de montante para
 *   jusante — Muçum, Encantado, Roca Sales, Arroio do Meio e Lajeado
 *   (local). Ordem do rio conferida em Moraes et al. (UFRGS, 2025):
 *   "de montante para jusante, Muçum, Encantado, Roca Sales, Colinas,
 *   Arroio do Meio, Lajeado" (Colinas fora da lista por ora).
 *
 * Coordenadas: centro de cada município no OpenStreetMap (Nominatim,
 * consultado em 18/12/2026; relation indicada em cada ponto). O nome na
 * tela é a cidade do ponto consultado — nunca outra. A sub-bacia é o rio
 * que drena a região da cidade (FEPAM/Univates: Carreiro, Guaporé e
 * Forqueta são afluentes da margem direita do Taquari-Antas; Guaporé é
 * delimitada pelo rio Carreiro a leste e pelo rio Guaporé a oeste;
 * Arvorezinha fica na bacia do Forqueta; Serafina Corrêa, no alto Guaporé).
 *
 * Honestidade de dado: é previsão de CHUVA, não de nível do rio. Ponto sem
 * dado retorna null e a tela mostra "sem dado" — nunca 0 mm fingido.
 */

export const PONTOS_CLIMA = [
	// Onde a chuva nasce (sub-bacias)
	{ id: "santa-tereza", secao: "nasce", nome: "Santa Tereza", rio: "Rio das Antas", lat: -29.1698, lon: -51.7363, fonteCoord: "OSM relation 242406" },
	{ id: "guapore", secao: "nasce", nome: "Guaporé", rio: "Rio Carreiro", lat: -28.8472, lon: -51.8908, fonteCoord: "OSM relation 242386" },
	{ id: "serafina-correa", secao: "nasce", nome: "Serafina Corrêa", rio: "Rio Guaporé", lat: -28.712, lon: -51.9343, fonteCoord: "OSM relation 242562" },
	{ id: "arvorezinha", secao: "nasce", nome: "Arvorezinha", rio: "Rio Forqueta", lat: -28.8731, lon: -52.1758, fonteCoord: "OSM relation 242618" },
	// O que vem descendo (Taquari, de montante para jusante)
	{ id: "mucum", secao: "descendo", nome: "Muçum", rio: "Rio Taquari", lat: -29.1673, lon: -51.8745, fonteCoord: "OSM relation 242316" },
	{ id: "encantado", secao: "descendo", nome: "Encantado", rio: "Rio Taquari", lat: -29.2393, lon: -51.8745, fonteCoord: "OSM relation 242356" },
	{ id: "roca-sales", secao: "descendo", nome: "Roca Sales", rio: "Rio Taquari", lat: -29.2873, lon: -51.8724, fonteCoord: "OSM relation 242518" },
	{ id: "arroio-do-meio", secao: "descendo", nome: "Arroio do Meio", rio: "Rio Taquari", lat: -29.402, lon: -51.9445, fonteCoord: "OSM relation 242537" },
	{ id: "lajeado", secao: "descendo", nome: "Lajeado", rio: "Baixo Taquari (local)", lat: -29.4672, lon: -51.9624, fonteCoord: "OSM relation 242487" },
];

export const SECOES_CLIMA = [
	{
		id: "nasce",
		titulo: "Onde a chuva nasce",
		descricao: "Sub-bacias que alimentam o Taquari. Chuva aqui leva de 12 a 24 horas para chegar a Lajeado/Estrela.",
	},
	{
		id: "descendo",
		titulo: "O que vem descendo",
		descricao: "Cidades rio acima no Taquari, até Lajeado. Chuva local afeta principalmente a drenagem urbana.",
	},
];

/** URL da Open-Meteo em lote: um ponto por coordenada, na ordem de PONTOS_CLIMA. */
export function urlClimaBacia(pontos = PONTOS_CLIMA) {
	const lat = pontos.map((p) => p.lat).join(",");
	const lon = pontos.map((p) => p.lon).join(",");
	return (
		`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
		"&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,is_day,wind_speed_10m,wind_gusts_10m,wind_direction_10m" +
		"&hourly=temperature_2m,precipitation,precipitation_probability,weather_code,is_day" +
		"&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max" +
		"&timezone=America%2FSao_Paulo"
	);
}

/**
 * Interpreta a resposta em lote da Open-Meteo (array na ordem dos pontos;
 * objeto único quando só há um ponto). Retorna mapa id -> dados brutos do
 * ponto, ou null para ponto ausente/inválido (falha parcial não derruba os
 * demais e não vira número inventado).
 */
export function interpretarRespostaClima(json, pontos = PONTOS_CLIMA) {
	const lista = Array.isArray(json) ? json : json && typeof json === "object" ? [json] : [];
	const mapa = {};
	pontos.forEach((ponto, i) => {
		const entrada = lista[i];
		mapa[ponto.id] =
			entrada && typeof entrada === "object" && entrada.daily && Array.isArray(entrada.daily.precipitation_sum)
				? entrada
				: null;
	});
	return mapa;
}

const numero = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const arredonda1 = (v) => (v === null ? null : Number(v.toFixed(1)));

/**
 * Resumo de chuva de um ponto. Sem dado (ou sem hoje/amanhã) retorna
 * campos null — a tela declara "sem dado", nunca 0 mm.
 */
export function resumoPonto(dados) {
	const soma = dados?.daily?.precipitation_sum;
	if (!Array.isArray(soma)) return { hoje: null, prox48h: null, total7d: null };
	const hoje = numero(soma[0]);
	const amanha = numero(soma[1]);
	const validos = soma.map(numero).filter((v) => v !== null);
	return {
		hoje: arredonda1(hoje),
		prox48h: hoje === null || amanha === null ? null : arredonda1(hoje + amanha),
		total7d: validos.length ? arredonda1(validos.reduce((acc, v) => acc + v, 0)) : null,
	};
}

/** Mediana (robusta a chuva localizada num ponto só). null se vazio. */
export function mediana(valores) {
	const ordenados = valores.filter((v) => typeof v === "number" && Number.isFinite(v)).sort((a, b) => a - b);
	if (!ordenados.length) return null;
	const meio = Math.floor(ordenados.length / 2);
	return ordenados.length % 2 ? ordenados[meio] : (ordenados[meio - 1] + ordenados[meio]) / 2;
}

/**
 * Selo de resumo da chuva rio acima (hoje + amanhã).
 *
 * Regra: mediana do "hoje + amanhã" dos pontos da seção "nasce" que têm
 * dado — não o máximo isolado, para uma chuva localizada numa sub-bacia
 * não exagerar o aviso. Limiares sobre a mediana: >= 35 mm chuva
 * prevista, >= 65 mm chuva forte, >= 100 mm muita chuva. Com menos de 2
 * pontos com dado, o selo declara dado insuficiente em vez de chutar.
 * O maior ponto é citado nominalmente na descrição (fato, não selo).
 * Nunca é previsão de nível do rio.
 */
export function seloChuvaRioAcima(pontosResumo) {
	const comDado = pontosResumo.filter((p) => p.prox48h !== null && p.prox48h !== undefined);
	const maior = comDado.length
		? comDado.reduce((a, b) => (b.prox48h > a.prox48h ? b : a))
		: null;
	const fmt = (v) => v.toFixed(1).replace(".", ",");
	if (comDado.length < 2) {
		return {
			chave: "sem-dado",
			label: "Sem dado suficiente",
			mediana48h: null,
			maior,
			desc: "A previsão de chuva rio acima não respondeu agora. Acompanhe a leitura do rio no mapa.",
		};
	}
	const med = mediana(comDado.map((p) => p.prox48h));
	const base = `Mediana de ${fmt(med)} mm hoje + amanhã nas sub-bacias (maior: ${fmt(maior.prox48h)} mm em ${maior.nome}). Previsão de chuva (Open-Meteo), não de nível do rio — acompanhe a leitura no mapa.`;
	if (med >= 100) return { chave: "muita", label: "Muita chuva prevista", mediana48h: med, maior, desc: base };
	if (med >= 65) return { chave: "forte", label: "Chuva forte prevista", mediana48h: med, maior, desc: base };
	if (med >= 35) return { chave: "prevista", label: "Chuva prevista", mediana48h: med, maior, desc: base };
	return { chave: "pouca", label: "Pouca chuva prevista", mediana48h: med, maior, desc: base };
}

/**
 * Análise completa para o modal: seções com pontos resumidos + selo.
 * `dadosPorId` é o mapa de interpretarRespostaClima (pode ser null).
 */
export function analisarClimaBacia(dadosPorId) {
	const secoes = SECOES_CLIMA.map((secao) => ({
		...secao,
		pontos: PONTOS_CLIMA.filter((p) => p.secao === secao.id).map((p) => ({
			...p,
			...resumoPonto(dadosPorId?.[p.id] ?? null),
		})),
	}));
	const nasce = secoes.find((s) => s.id === "nasce")?.pontos ?? [];
	return { secoes, selo: seloChuvaRioAcima(nasce) };
}

/**
 * Horário real do dado da bacia (current.time de um ponto com resposta),
 * para o carimbo "atualizado às HH:MM" da aba Cabeceiras — o mesmo
 * horário da chamada em lote. Sem nenhum ponto válido, null (a tela não
 * inventa carimbo).
 */
export function horarioDadoBacia(dadosPorId) {
	if (!dadosPorId || typeof dadosPorId !== "object") return null;
	for (const ponto of PONTOS_CLIMA) {
		const tempo = dadosPorId[ponto.id]?.current?.time;
		if (typeof tempo === "string" && /T\d{2}:\d{2}/.test(tempo)) return tempo;
	}
	return null;
}
