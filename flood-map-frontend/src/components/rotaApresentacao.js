/**
 * Apresentação honesta do resultado da rota (batelada de rotas 23/12/2026,
 * itens 2, 3, 6, 8). Funções puras, sem React: a interface usa isto para
 * decidir cor/rótulo/botão; o motor (services/roteador.js) não muda aqui.
 *
 * Regra central: verde de "segura" só quando a rota é segura E verificada
 * na malha E não depende de trecho sem auditoria. Acesso fora da malha
 * (foraCobertura) ou dependência de trecho classe C (DEM sem auditoria,
 * incerteza ±1 m) rebaixam a apresentação para atenção, mesmo que o motor
 * devolva segura=true.
 */

/**
 * O motor pode passar a expor a dependência de trecho classe C / sem
 * auditoria em campos diferentes; tratar defensivamente, sem quebrar se
 * ausente (campo ausente = sem declaração, não inventa dependência).
 */
export function dependeSemAuditoria(dadosRota) {
	if (!dadosRota) return false;
	if (
		dadosRota.dependeClasseC ||
		dadosRota.trechoSemAuditoria ||
		dadosRota.dependeTrechoSemAuditoria ||
		dadosRota.usaClasseC ||
		dadosRota.dependeSemAuditoria
	) {
		return true;
	}
	const classePior =
		dadosRota.classePior ?? dadosRota.piorClasse ?? dadosRota.classeMinima ?? null;
	if (typeof classePior === "string" && classePior.trim().toUpperCase() === "C") {
		return true;
	}
	if (Array.isArray(dadosRota.classesTrechos)) {
		return dadosRota.classesTrechos.some(
			(c) => typeof c === "string" && c.trim().toUpperCase() === "C",
		);
	}
	return false;
}

/**
 * Nível de apresentação da rota:
 * - "segura": verde, só rota ok verificada na malha, sem classe C;
 * - "bloqueio": cruza bloqueio conhecido (externa avaliada) — vermelho;
 * - "atencao": todo o resto (incerta, ilhada, externa, fora de cobertura,
 *   classe C, desatualizada) — âmbar, nunca verde.
 */
export function nivelApresentacaoRota(dadosRota) {
	if (!dadosRota) return "atencao";
	if (dadosRota.cruzaBloqueio) return "bloqueio";
	if (
		dadosRota.segura &&
		dadosRota.status === "ok" &&
		!dadosRota.foraCobertura &&
		!dadosRota.desatualizada &&
		!dependeSemAuditoria(dadosRota)
	) {
		return "segura";
	}
	return "atencao";
}

/**
 * Rótulo exibido: parte do rótulo do motor, mas rota "ok" com acesso fora
 * da malha não pode soar verificada de ponta a ponta.
 */
export function rotuloApresentacaoRota(dadosRota, rotuloMotor) {
	if (!dadosRota) return rotuloMotor || "";
	if (dadosRota.desatualizada) return rotuloMotor || "";
	if (dadosRota.status === "ok" && dadosRota.foraCobertura) {
		return "Sem bloqueio conhecido na malha — acesso fora da área verificada";
	}
	return rotuloMotor || "";
}

/** Notas curtas de limitação/dependência exibidas junto do rótulo. */
export function notasApresentacaoRota(dadosRota) {
	if (!dadosRota || dadosRota.desatualizada) return [];
	const notas = [];
	if (dependeSemAuditoria(dadosRota)) {
		notas.push(
			"Depende de trecho estimado sem auditoria (modelo de terreno, incerteza de ±1 m): trate a margem com cautela.",
		);
	}
	// Item 8: o grafo da malha é não-dirigido e usa conectores artificiais
	// entre pontas de rua próximas. Rota externa (OSRM driving) já respeita
	// mão única, então a declaração vale só para rota da malha.
	if (dadosRota.status !== "externa" && dadosRota.status !== "mesmo-ponto") {
		notas.push(
			"Limitação: não considera mão única nem conversões proibidas, e ligações curtas entre ruas podem não ser transitáveis de carro. Confira a sinalização.",
		);
	}
	return notas;
}

/**
 * Navegação externa (Google Maps): o Google sempre recalcula o caminho,
 * então o botão nunca é oferecido como se seguisse a rota desenhada.
 * - externa que cruza bloqueio conhecido: não oferecer (mandaria navegar
 *   por rota que sabemos cruzar trecho bloqueado, com recálculo livre);
 * - mesmo-ponto: nada a navegar;
 * - desatualizada: rota velha sendo recalculada, não navegar por ela;
 * - ilhada: oferecer até o ponto seco (âncora), nunca até o ponto
 *   bloqueado — quem monta a URL usa pontoParada/pontoInicioRota.
 */
export function navegacaoExterna(dadosRota) {
	if (!dadosRota) return { permitida: false, rotulo: null, motivo: null };
	if (dadosRota.status === "mesmo-ponto") {
		return { permitida: false, rotulo: null, motivo: null };
	}
	if (dadosRota.desatualizada) {
		return {
			permitida: false,
			rotulo: "Recalculando a rota…",
			motivo: "Aguarde o recálculo para abrir a navegação com o nível atual.",
		};
	}
	if (dadosRota.status === "externa" && dadosRota.cruzaBloqueio) {
		return {
			permitida: false,
			rotulo: null,
			motivo:
				"Sem navegação externa: esta rota cruza trecho estimado como bloqueado neste nível, e o Google Maps recalcula o caminho por conta própria.",
		};
	}
	const ilhada =
		dadosRota.status === "destino-ilhado" || dadosRota.status === "origem-ilhada";
	return {
		permitida: true,
		rotulo: ilhada
			? "Abrir no Google Maps até o ponto seco (ele recalcula o caminho)"
			: "Abrir no Google Maps (ele recalcula o caminho)",
		motivo: null,
	};
}

const distanciaM = (a, b) => {
	// Aproximação local suficiente para distribuir waypoints.
	const dLat = (b[0] - a[0]) * 111320;
	const dLon = (b[1] - a[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180);
	return Math.hypot(dLat, dLon);
};

/**
 * Waypoints intermediários da rota própria para a URL do Google Maps:
 * até 8 pontos distribuídos por distância ao longo das coords (antes eram
 * só 2, a 35%/70% dos vértices, o que deixava o Google livre para desviar
 * por trecho bloqueado). 8 waypoints + origem + destino = 10 pontos,
 * dentro do limite prático da URL /maps/dir/ e com URL curta (~250
 * caracteres). Rota curta ganha menos pontos (1 a cada ~250 m), para não
 * empilhar parada em cima de parada.
 */
export function waypointsGoogle(coords, maximo = 8) {
	if (!Array.isArray(coords) || coords.length < 3) return [];
	const validas = coords.filter(
		(c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]),
	);
	if (validas.length < 3) return [];

	const acumulada = [0];
	for (let i = 1; i < validas.length; i++) {
		acumulada.push(acumulada[i - 1] + distanciaM(validas[i - 1], validas[i]));
	}
	const total = acumulada[acumulada.length - 1];
	if (!(total > 0)) return [];

	const quantos = Math.max(0, Math.min(maximo, Math.floor(total / 250)));
	if (quantos === 0) return [];

	const pontos = [];
	for (let k = 1; k <= quantos; k++) {
		const alvo = (total * k) / (quantos + 1);
		let i = 1;
		while (i < acumulada.length - 1 && acumulada[i] < alvo) i++;
		const trecho = acumulada[i] - acumulada[i - 1];
		const t = trecho > 0 ? (alvo - acumulada[i - 1]) / trecho : 0;
		const lat = validas[i - 1][0] + (validas[i][0] - validas[i - 1][0]) * t;
		const lon = validas[i - 1][1] + (validas[i][1] - validas[i - 1][1]) * t;
		const ponto = [lat, lon];
		// Não empilha waypoint colado no anterior nem nas pontas.
		const anterior = pontos.length ? pontos[pontos.length - 1] : validas[0];
		if (distanciaM(anterior, ponto) < 40) continue;
		if (distanciaM(ponto, validas[validas.length - 1]) < 40) continue;
		pontos.push(ponto);
	}
	return pontos;
}

const fmtCoord = (c) => `${c[0].toFixed(5)},${c[1].toFixed(5)}`;

/** URL de direções do Google Maps com os waypoints da rota própria. */
export function urlGoogleMaps(origem, destino, coordsRota) {
	if (!origem || !destino) return null;
	const paradas = waypointsGoogle(coordsRota).map(fmtCoord);
	const path = [fmtCoord(origem), ...paradas, fmtCoord(destino)].join("/");
	return `https://www.google.com/maps/dir/${path}/@${fmtCoord(origem)},14z/data=!4m2!4m1!3e0`;
}
