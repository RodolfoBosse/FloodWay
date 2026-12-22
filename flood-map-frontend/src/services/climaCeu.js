/**
 * Céu de instrumento — lógica pura do modal "Clima e cabeceiras".
 *
 * Regras de honestidade (aprovadas por Rodolfo em 22/12/2026):
 * - is_day vem da Open-Meteo na mesma chamada: céu limpo à noite é lua,
 *   nunca sol. Sem is_day conhecido, o ícone é neutro (não chuta dia).
 * - Código WMO desconhecido/ausente cai em fallback NEUTRO — nunca
 *   "Chuvoso" e nunca ícone de chuva. Nevoeiro (45/48) é nevoeiro.
 * - Sem dado é estado explícito ("sem dado"), sem número inventado.
 * - Chuva só anima com precipitação real > 0 mm, nunca por
 *   probabilidade. Em Atenção/Alerta/Inundação (nível >= 15 m) ou com
 *   aviso INMET ativo, a cena congela e volta ao tom sóbrio.
 * - O veredito liga chuva local x cabeceiras à cota sem prometer além
 *   do dado: nunca "sem risco", nunca horário de chegada da água.
 */

const numero = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** is_day da Open-Meteo: 1 = dia, 0 = noite. Qualquer outra coisa = desconhecido. */
export function ehDia(isDay) {
	if (isDay === 1 || isDay === true) return true;
	if (isDay === 0 || isDay === false) return false;
	return null;
}

const NEUTRO = { chave: "neutro", rotulo: "Condição sem dado", icone: "neutro", precipitante: false };

/**
 * Descreve um código WMO da Open-Meteo.
 * `isDay` pode ser 1/0 (current/hourly) ou "dia" explícito para o resumo
 * diário (daily não tem is_day; o ícone do dia é diurno por definição).
 */
export function descreverCodigoClima(codigo, isDay) {
	const code = numero(codigo);
	if (code === null) return { ...NEUTRO };
	const dia = isDay === "dia" ? true : ehDia(isDay);
	const iconeCeu = (sol, lua) => (dia === true ? sol : dia === false ? lua : "neutro");

	if (code === 0) return { chave: "limpo", rotulo: dia === false ? "Céu limpo à noite" : "Céu limpo", icone: iconeCeu("sol", "lua"), precipitante: false };
	if (code === 1) return { chave: "quase-limpo", rotulo: "Quase limpo", icone: iconeCeu("sol", "lua"), precipitante: false };
	if (code === 2) return { chave: "parcial", rotulo: "Parcialmente nublado", icone: iconeCeu("nuvem-sol", "nuvem-lua"), precipitante: false };
	if (code === 3) return { chave: "nublado", rotulo: "Nublado", icone: "nuvem", precipitante: false };
	if (code === 45 || code === 48) return { chave: "nevoeiro", rotulo: "Nevoeiro", icone: "nevoeiro", precipitante: false };
	if ([51, 53, 55].includes(code)) return { chave: "garoa", rotulo: "Garoa", icone: "garoa", precipitante: true };
	if ([56, 57].includes(code)) return { chave: "garoa-gelada", rotulo: "Garoa gelada", icone: "garoa", precipitante: true };
	if ([61, 63].includes(code)) return { chave: "chuva", rotulo: "Chuva", icone: "chuva", precipitante: true };
	if (code === 65) return { chave: "chuva-forte", rotulo: "Chuva forte", icone: "chuva", precipitante: true };
	if ([66, 67].includes(code)) return { chave: "chuva-gelada", rotulo: "Chuva gelada", icone: "chuva", precipitante: true };
	if ([71, 73, 75, 77].includes(code)) return { chave: "neve", rotulo: "Neve", icone: "neve", precipitante: true };
	if ([80, 81].includes(code)) return { chave: "pancadas", rotulo: "Pancadas de chuva", icone: "chuva", precipitante: true };
	if (code === 82) return { chave: "pancadas-fortes", rotulo: "Pancadas fortes de chuva", icone: "chuva", precipitante: true };
	if ([85, 86].includes(code)) return { chave: "pancadas-neve", rotulo: "Pancadas de neve", icone: "neve", precipitante: true };
	if (code === 95) return { chave: "tempestade", rotulo: "Tempestade com trovoadas", icone: "tempestade", precipitante: true };
	if ([96, 99].includes(code)) return { chave: "tempestade-granizo", rotulo: "Tempestade com granizo", icone: "tempestade", precipitante: true };
	// Código fora da tabela WMO conhecida: neutro, nunca "Chuvoso".
	return { chave: "desconhecido", rotulo: "Condição não identificada", icone: "neutro", precipitante: false };
}

/**
 * Carimbo com o horário REAL do dado (current.time da Open-Meteo,
 * "2026-12-22T09:15" no fuso America/Sao_Paulo pedido na chamada).
 * Sem horário válido, retorna null — não inventa "agora".
 */
export function carimboAtualizado(tempoIso) {
	if (typeof tempoIso !== "string") return null;
	const m = tempoIso.match(/T(\d{2}):(\d{2})/);
	if (!m) return null;
	const hh = Number(m[1]);
	const mm = Number(m[2]);
	if (hh > 23 || mm > 59) return null;
	return `atualizado às ${m[1]}:${m[2]}`;
}

const fmtMm = (v) => `${v.toFixed(1).replace(".", ",")} mm`;

/** Limiar (mm hoje+amanhã) para falar em "chuva prevista" no veredito. */
export const LIMIAR_CHUVA_VEREDITO_MM = 10;

/**
 * Frase de veredito ligada à cota, derivada dos dados reais:
 * chuva prevista hoje+amanhã em Lajeado x mediana das cabeceiras.
 * Nunca "sem risco", nunca horário de chegada, nunca promessa.
 */
export function vereditoClima({ chuvaLocalMm, chuvaCabeceirasMm } = {}) {
	const local = numero(chuvaLocalMm);
	const cab = numero(chuvaCabeceirasMm);
	if (local === null || cab === null) {
		return {
			chave: "sem-dado",
			texto: "Sem dado suficiente de chuva agora para comparar Lajeado e as cabeceiras. Quem diz a cota é a leitura oficial do rio no mapa.",
		};
	}
	const numeros = `Hoje + amanhã: ${fmtMm(local)} previstos em Lajeado e mediana de ${fmtMm(cab)} nas cabeceiras.`;
	const localChove = local >= LIMIAR_CHUVA_VEREDITO_MM;
	const cabChove = cab >= LIMIAR_CHUVA_VEREDITO_MM;
	if (!localChove && cabChove) {
		return {
			chave: "seco-aqui-chuva-cabeceiras",
			texto: `Pouca chuva prevista por aqui, mas há chuva prevista nas cabeceiras. É essa chuva que pode virar rio aqui. ${numeros} Acompanhe a leitura oficial da cota.`,
		};
	}
	if (localChove && !cabChove) {
		return {
			chave: "chuva-aqui",
			texto: `Chuva prevista por aqui, com pouca chuva nas cabeceiras. Chuva local mexe mais com a drenagem da cidade do que com a cota. ${numeros} Quem diz a cota é a leitura oficial do rio.`,
		};
	}
	if (localChove && cabChove) {
		return {
			chave: "chuva-nos-dois",
			texto: `Chuva prevista por aqui e nas cabeceiras. É a chuva das cabeceiras que pode virar rio aqui. ${numeros} Acompanhe a leitura oficial da cota.`,
		};
	}
	return {
		chave: "seco-seco",
		texto: `Pouca chuva prevista por aqui e nas cabeceiras. Isso não muda a leitura do rio: quem diz a cota é o nível oficial no mapa. ${numeros}`,
	};
}

/** Nível (m) a partir do qual a cena congela: cota de Atenção SGB. */
export const NIVEL_CONGELA_CENA_M = 15;
/** Vento (km/h) a partir do qual as linhas de fluxo aparecem. */
export const VENTO_FLUXO_KMH = 25;

/**
 * Cena do hero "Céu de instrumento" (só o card principal muda).
 * Retorna tema + UMA animação (máximo permitido: 2 simultâneas) ou null.
 * Chuva anima só com precipitação real > 0; probabilidade não entra aqui.
 * Atenção+ ou INMET ativo: tema sóbrio, sem animação (congelada).
 */
export function cenaCeu({ codigo, isDay, precipitacaoMm, ventoKmh, nivelRioM, alertaInmetAtivo } = {}) {
	const nivel = numero(nivelRioM);
	if ((nivel !== null && nivel >= NIVEL_CONGELA_CENA_M) || alertaInmetAtivo === true) {
		return { tema: "sobrio", animacao: null, intensidadeChuva: 0, congelada: true };
	}
	const desc = descreverCodigoClima(codigo, isDay);
	const precip = numero(precipitacaoMm);
	const vento = numero(ventoKmh);
	const dia = ehDia(isDay);
	// Intensidade proporcional aos mm reais da última hora (teto visual em 5 mm).
	const intensidadeChuva = precip !== null && precip > 0 ? Math.min(1, precip / 5) : 0;

	if (desc.chave === "neutro" || desc.chave === "desconhecido") {
		return { tema: "sem-dado", animacao: null, intensidadeChuva: 0, congelada: false };
	}
	if (desc.precipitante) {
		return {
			tema: desc.chave.startsWith("tempestade") ? "tempestade" : "chuva",
			// Sem precipitação real medida, as linhas não animam (e nem aparecem).
			animacao: intensidadeChuva > 0 ? "chuva" : null,
			intensidadeChuva,
			congelada: false,
		};
	}
	if (vento !== null && vento >= VENTO_FLUXO_KMH) {
		return { tema: "vento", animacao: "fluxo", intensidadeChuva: 0, congelada: false };
	}
	if (dia === false) {
		return { tema: "noite", animacao: desc.chave === "nublado" || desc.chave === "nevoeiro" ? "nuvens" : null, intensidadeChuva: 0, congelada: false };
	}
	if (desc.chave === "nevoeiro") return { tema: "nevoeiro", animacao: "nuvens", intensidadeChuva: 0, congelada: false };
	if (desc.chave === "nublado" || desc.chave === "parcial") {
		return { tema: "nublado", animacao: "nuvens", intensidadeChuva: 0, congelada: false };
	}
	return { tema: "limpo-dia", animacao: null, intensidadeChuva: 0, congelada: false };
}

/** Quantidade de linhas de chuva do hero, proporcional aos mm reais. */
export function linhasDeChuva(intensidade) {
	const i = numero(intensidade);
	if (i === null || i <= 0) return 0;
	return Math.max(6, Math.round(6 + Math.min(1, i) * 22));
}

/**
 * Largura (%) da barra de mm dos 7 dias, proporcional ao maior dia.
 * Sem dado -> null (sem barra inventada); 0 mm -> 0.
 */
export function larguraBarraMm(mm, maiorMm) {
	const v = numero(mm);
	const maior = numero(maiorMm);
	if (v === null || maior === null || maior <= 0) return v === 0 ? 0 : null;
	if (v <= 0) return 0;
	return Math.max(4, Math.min(100, (v / maior) * 100));
}

/**
 * Rótulos de chuva do card: precipitação do MOMENTO (current.precipitation)
 * e total PREVISTO do dia (daily.precipitation_sum[0]) são medidas
 * diferentes — o card nomeia as duas para não parecer contradição com a
 * lista de 7 dias (pedido de Rodolfo em 22/12/2026: 0 mm agora x 11,8 mm
 * no dia). Sem dado vira "sem dado", nunca zero fingido.
 */
export function rotulosChuvaCard({ chuvaAgoraMm, chuvaHojeMm } = {}) {
	const fmt = (v) => {
		const n = numero(v);
		return n === null ? "sem dado" : `${n.toFixed(1).replace(".", ",")} mm`;
	};
	return {
		rotuloAgora: "Chuva agora",
		valorAgora: fmt(chuvaAgoraMm),
		rotuloHoje: "Chuva hoje",
		valorHoje: numero(chuvaHojeMm) === null ? "sem dado" : `${fmt(chuvaHojeMm)} previstos`,
	};
}

/**
 * Direção do vento: wind_direction_10m é DE ONDE o vento vem (graus).
 * A agulha aponta para essa origem e o rótulo diz "de NE" — sem inverter.
 */
export function direcaoVento(graus) {
	const g = numero(graus);
	if (g === null) return null;
	const normalizado = ((g % 360) + 360) % 360;
	const dirs = ["N", "NE", "L", "SE", "S", "SO", "O", "NO"];
	return { rotulo: dirs[Math.round(normalizado / 45) % 8], grausAgulha: normalizado };
}

/**
 * Legenda de uma linha por camada do satélite GOES-19: o que olhar e o
 * que significa para o Vale do Taquari. Sem promessa além da imagem.
 */
export function legendaSatelite(camada) {
	if (camada === "GEOCOLOR") {
		return "Nuvens como o olho veria do espaço: branco denso sobre o Vale do Taquari indica nuvem alta de tempestade.";
	}
	return "Pontos coloridos são raios detectados pelo satélite: concentração sobre o Vale do Taquari indica tempestade ativa.";
}

/**
 * Texto honesto de atualização da imagem do satélite: a NOAA serve
 * "latest.jpg" sem expor o horário da captura nesta URL, então a tela
 * declara a cadência da fonte e a hora em que ESTE aparelho carregou —
 * nunca finge que a imagem é "de agora".
 */
export function textoAtualizacaoSatelite(carregadaEm) {
	const base = "Imagem mais recente da NOAA, atualizada a cada ~10 min";
	const d = carregadaEm instanceof Date ? carregadaEm : null;
	if (!d || Number.isNaN(d.getTime())) return `${base}.`;
	const hh = String(d.getHours()).padStart(2, "0");
	const mm = String(d.getMinutes()).padStart(2, "0");
	return `${base} · carregada neste aparelho às ${hh}:${mm}.`;
}
