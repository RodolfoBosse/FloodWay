// Toque na rua: escolher o segmento da malha mais próximo do dedo.
//
// A linha desenhada tem ~3,5 px — alvo impossível no celular. Em vez de
// engrossar o desenho (ou duplicar milhares de polylines invisíveis), o
// toque é resolvido por proximidade: qualquer toque a até TOLERANCIA px
// de um trecho abre a cota daquele trecho, no ponto mais próximo dele.

export const TOLERANCIA_TOQUE_RUA_PX = 34;

/** Ponto mais próximo de `p` no segmento a-b (coordenadas em px). */
export function pontoMaisProximoNoSegmentoPx(p, a, b) {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const comprimento2 = dx * dx + dy * dy;
	if (comprimento2 === 0) return { x: a.x, y: a.y };
	const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / comprimento2));
	return { x: a.x + t * dx, y: a.y + t * dy };
}

export function distanciaPontoSegmentoPx(p, a, b) {
	const q = pontoMaisProximoNoSegmentoPx(p, a, b);
	return Math.hypot(p.x - q.x, p.y - q.y);
}

/**
 * Segmento mais próximo do toque, dentro da tolerância.
 * `projetar([lat, lng])` devolve {x, y} em px da tela (Leaflet).
 * Retorna { seg, distanciaPx, pontoPx } ou null se nada estiver perto —
 * tocar longe de qualquer rua não inventa uma rua.
 */
export function segmentoMaisProximoDoToque(segmentos, pontoPx, projetar, toleranciaPx = TOLERANCIA_TOQUE_RUA_PX) {
	if (!Array.isArray(segmentos) || !pontoPx || typeof projetar !== "function") return null;
	let melhor = null;
	for (const seg of segmentos) {
		const coords = seg?.coords;
		if (!Array.isArray(coords) || coords.length < 2) continue;
		let anterior = projetar(coords[0]);
		for (let i = 1; i < coords.length; i++) {
			const atual = projetar(coords[i]);
			const q = pontoMaisProximoNoSegmentoPx(pontoPx, anterior, atual);
			const d = Math.hypot(pontoPx.x - q.x, pontoPx.y - q.y);
			if (d <= toleranciaPx && (!melhor || d < melhor.distanciaPx)) {
				melhor = { seg, distanciaPx: d, pontoPx: q };
				if (d === 0) return melhor;
			}
			anterior = atual;
		}
	}
	return melhor;
}

/**
 * Índice espacial simples (grade em graus) para o toque só examinar os
 * trechos do entorno, mesmo com a malha inteira de Lajeado/Estrela.
 */
export function construirIndiceEspacial(segmentos, celulaGraus = 0.003) {
	const grade = new Map();
	const chave = (cx, cy) => `${cx}:${cy}`;
	for (const seg of segmentos || []) {
		const coords = seg?.coords;
		if (!Array.isArray(coords) || coords.length < 2) continue;
		let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
		for (const [lat, lng] of coords) {
			if (lat < minLat) minLat = lat;
			if (lat > maxLat) maxLat = lat;
			if (lng < minLng) minLng = lng;
			if (lng > maxLng) maxLng = lng;
		}
		const x0 = Math.floor(minLng / celulaGraus), x1 = Math.floor(maxLng / celulaGraus);
		const y0 = Math.floor(minLat / celulaGraus), y1 = Math.floor(maxLat / celulaGraus);
		// Trecho absurdamente longo não entra em milhares de células:
		// fica numa lista curta sempre examinada.
		if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400) {
			const lista = grade.get("__longos__") || [];
			lista.push(seg);
			grade.set("__longos__", lista);
			continue;
		}
		for (let x = x0; x <= x1; x++) {
			for (let y = y0; y <= y1; y++) {
				const k = chave(x, y);
				const lista = grade.get(k) || [];
				lista.push(seg);
				grade.set(k, lista);
			}
		}
	}
	return {
		candidatos(lat, lng, raioGrausLat, raioGrausLng) {
			const vistos = new Set();
			const resultado = [];
			const x0 = Math.floor((lng - raioGrausLng) / celulaGraus);
			const x1 = Math.floor((lng + raioGrausLng) / celulaGraus);
			const y0 = Math.floor((lat - raioGrausLat) / celulaGraus);
			const y1 = Math.floor((lat + raioGrausLat) / celulaGraus);
			for (let x = x0; x <= x1; x++) {
				for (let y = y0; y <= y1; y++) {
					for (const seg of grade.get(chave(x, y)) || []) {
						if (!vistos.has(seg)) {
							vistos.add(seg);
							resultado.push(seg);
						}
					}
				}
			}
			for (const seg of grade.get("__longos__") || []) {
				if (!vistos.has(seg)) resultado.push(seg);
			}
			return resultado;
		},
	};
}
