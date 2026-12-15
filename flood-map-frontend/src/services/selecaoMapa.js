// Seleção de lugar salvo tocando no mapa.
//
// O toque dá a coordenada exata; o endereço exibido é a rua calibrada
// mais próxima (sem número predial inventado — toque não sabe o número)
// e a cota é a estimativa da malha (±1,0 m) ou "sem dado", nunca um
// número chutado. Longe de qualquer rua, o endereço declara que é um
// ponto marcado no mapa, com as coordenadas.

// Sem import de locaisLajeado (que o Node puro dos testes não resolve):
// a estimativa de cota da malha entra injetada por quem chama.
function calcularDistanciaMetros(lat1, lon1, lat2, lon2) {
	const R = 6371000;
	const rad = Math.PI / 180;
	const dLat = (lat2 - lat1) * rad;
	const dLon = (lon2 - lon1) * rad;
	const a = Math.sin(dLat / 2) ** 2 +
		Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
	return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Acima disto a rua mais próxima já não identifica o ponto.
export const DISTANCIA_MAX_RUA_M = 120;

function segmentosDaRua(rua) {
	let bruto = rua?.coordenadas_json;
	if (typeof bruto === "string") {
		try { bruto = JSON.parse(bruto); } catch (_) { return []; }
	}
	if (!Array.isArray(bruto) || bruto.length === 0) return [];
	if (Array.isArray(bruto[0]?.coords)) return bruto.map((s) => s.coords);
	if (Array.isArray(bruto[0]) && Array.isArray(bruto[0][0])) return bruto;
	return [bruto];
}

/** Ponto mais próximo de (lat,lng) no segmento a-b, com distância em m. */
export function pontoMaisProximoSegmentoM(lat, lng, a, b) {
	const kx = 111320 * Math.cos((lat * Math.PI) / 180);
	const ky = 110540;
	const ax = (a[1] - lng) * kx, ay = (a[0] - lat) * ky;
	const bx = (b[1] - lng) * kx, by = (b[0] - lat) * ky;
	const dx = bx - ax, dy = by - ay;
	const denom = dx * dx + dy * dy;
	const t = denom === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / denom));
	const px = ax + t * dx, py = ay + t * dy;
	return {
		distanciaM: Math.hypot(px, py),
		coords: [lat + py / ky, lng + px / kx],
	};
}

/**
 * Rua calibrada mais próxima do ponto, ou null se nenhuma estiver a
 * até DISTANCIA_MAX_RUA_M. Não devolve número predial: a malha não
 * sabe em que número o dedo tocou.
 */
export function ruaMaisProximaDoPonto(lat, lng, listaRuas = []) {
	if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return null;
	let melhor = null;
	for (const rua of listaRuas || []) {
		if (!rua?.nome) continue;
		for (const coords of segmentosDaRua(rua)) {
			if (!Array.isArray(coords) || coords.length === 0) continue;
			for (let i = 0; i < coords.length; i++) {
				const candidatos = i === 0
					? [{ distanciaM: calcularDistanciaMetros(lat, lng, coords[0][0], coords[0][1]), coords: coords[0] }]
					: [pontoMaisProximoSegmentoM(lat, lng, coords[i - 1], coords[i])];
				for (const c of candidatos) {
					if (!melhor || c.distanciaM < melhor.distanciaM) {
						melhor = {
							nome: rua.nome,
							cidade: rua.cidade || null,
							distanciaM: c.distanciaM,
							coordsNaRua: c.coords,
						};
					}
				}
			}
		}
	}
	if (!melhor || melhor.distanciaM > DISTANCIA_MAX_RUA_M) return null;
	return melhor;
}

function formatarCoords(lat, lng) {
	return `${Number(lat).toFixed(5).replace(".", ",")}, ${Number(lng).toFixed(5).replace(".", ",")}`;
}

/**
 * Monta o rascunho do lugar a partir do toque: coordenada exata do
 * dedo, endereço pela rua mais próxima (ou ponto declarado), cota
 * estimada da malha ou null (sem dado).
 */
export function montarLugarDoMapa(lat, lng, listaRuas = [], estimarCota = () => null) {
	const latitude = Number(lat);
	const longitude = Number(lng);
	if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
	const rua = ruaMaisProximaDoPonto(latitude, longitude, listaRuas);
	const cotaBruta = estimarCota(latitude, longitude, rua?.nome || "", listaRuas, rua?.cidade || null);
	const cota = Number.isFinite(Number(cotaBruta)) && cotaBruta !== null ? Number(cotaBruta) : null;
	const cidadeExibicao = rua?.cidade
		? rua.cidade.charAt(0).toUpperCase() + rua.cidade.slice(1)
		: null;
	const endereco = rua
		? (cidadeExibicao ? `${rua.nome} — ${cidadeExibicao}` : rua.nome)
		: `Ponto marcado no mapa (${formatarCoords(latitude, longitude)})`;
	return {
		coords: [latitude, longitude],
		endereco,
		nomeSugerido: rua ? rua.nome : "Ponto no mapa",
		rua: rua?.nome || null,
		cidade: rua?.cidade || null,
		distanciaRuaM: rua ? Math.round(rua.distanciaM) : null,
		cota,
		semDadoCota: cota === null,
		origem: "mapa",
	};
}
