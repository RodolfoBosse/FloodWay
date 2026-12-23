// Mancha oficial de inundação no mapa (desenho aprovado em 23/12/2026).
//
// Fonte: manchas HEC-RAS 2D do IPH/UFRGS (Parma, 2025), publicadas pelo
// SGB, em degraus de 1 m na régua de Porto de Estrela, de 19 a 36 m.
// Abaixo de 19 m não existe mancha: a camada fica dormente (em Atenção,
// só o contorno tracejado da primeira mancha, como referência).
//
// Entre degraus é interpolação VISUAL: o degrau fechado entra cheio e o
// próximo com opacidade igual à fração do metro já subida (25,40 m =
// mancha de 26 a 40%). A borda de verdade continua sendo a do degrau
// oficial — a legenda declara isso. Estrela não tem mancha oficial:
// nada de azul lá, e a legenda avisa.

export const MANCHA_MIN_M = 19;
export const MANCHA_MAX_M = 36;
export const LIMIAR_ATENCAO_M = 15;

// Opacidade do degrau fechado. O próximo entra proporcional à fração.
export const OPACIDADE_MANCHA_FECHADA = 0.55;
export const COR_MANCHA = "#0277bd";
export const COR_MANCHA_BORDA = "#014a78";

// Estado da camada para um nível (leitura real ou simulado — quem chama
// decide; a simulação acompanha o controle porque passa o nível simulado).
// Retorna:
//   { modo: "sem-leitura" }                          nível ausente
//   { modo: "dormente" }                             abaixo da Atenção
//   { modo: "atencao", contorno: 19 }                Atenção/Alerta < 19
//   { modo: "ativa", fechada, entrando, fracao,
//     opacidadeFechada, opacidadeEntrando }          19..36+
// Acima de 36 m a mancha de 36 fica fechada e nada entra: não existe
// degrau seguinte publicado, e inventar um seria promessa sem fonte.
export function estadoMancha(nivel) {
	if (nivel === null || nivel === undefined || !Number.isFinite(Number(nivel))) {
		return { modo: "sem-leitura" };
	}
	const nv = Number(nivel);
	if (nv < LIMIAR_ATENCAO_M) return { modo: "dormente" };
	if (nv < MANCHA_MIN_M) return { modo: "atencao", contorno: MANCHA_MIN_M };
	if (nv >= MANCHA_MAX_M) {
		return {
			modo: "ativa",
			fechada: MANCHA_MAX_M,
			entrando: null,
			fracao: 0,
			opacidadeFechada: OPACIDADE_MANCHA_FECHADA,
			opacidadeEntrando: 0,
		};
	}
	const fechada = Math.floor(nv);
	const fracao = nv - fechada;
	return {
		modo: "ativa",
		fechada,
		entrando: fechada + 1,
		fracao,
		opacidadeFechada: OPACIDADE_MANCHA_FECHADA,
		// Linear pura, sem piso: a 25,05 m a próxima mancha mal aparece,
		// que é a verdade do degrau. Piso mínimo foi proposto e não aprovado.
		opacidadeEntrando: OPACIDADE_MANCHA_FECHADA * fracao,
	};
}

// Degraus que precisam estar carregados para desenhar este estado:
// só o atual + o próximo (ou o contorno, em Atenção).
export function degrausNecessarios(estado) {
	if (!estado) return [];
	if (estado.modo === "atencao") return [estado.contorno];
	if (estado.modo === "ativa") {
		return estado.entrando ? [estado.fechada, estado.entrando] : [estado.fechada];
	}
	return [];
}

const fmt = (v) => Number(v).toFixed(2).replace(".", ",");

// Linhas da legenda honesta. Sempre declara fonte, degrau e que entre
// degraus é interpolação visual; Estrela sem mancha entra em toda legenda
// ativa para ninguém ler ausência de azul como segurança lá.
export function linhasLegendaMancha(estado, nivel) {
	if (!estado || estado.modo === "sem-leitura") {
		return ["Sem leitura do rio: a mancha oficial não é desenhada."];
	}
	if (estado.modo === "dormente") {
		return [
			`Mancha oficial a partir de ${MANCHA_MIN_M} m (inundação). Abaixo disso ela não existe.`,
			"Estrela não tem mancha oficial.",
		];
	}
	if (estado.modo === "atencao") {
		return [
			`Tracejado: primeira mancha oficial, a ${MANCHA_MIN_M} m — referência, ainda não é a área alagada.`,
			"Mancha oficial IPH/UFRGS · SGB, em degraus de 1 m. Estrela não tem mancha oficial.",
		];
	}
	const linhas = [`Mancha de ${estado.fechada} m — fechada`];
	if (estado.entrando && estado.fracao > 0) {
		linhas.push(
			`Mancha de ${estado.entrando} m — entrando (${Math.round(estado.fracao * 100)}%)`
		);
	}
	if (estado.fechada >= MANCHA_MAX_M && Number(nivel) > MANCHA_MAX_M) {
		linhas.push(`Acima de ${MANCHA_MAX_M} m não há mancha publicada: a de ${MANCHA_MAX_M} m é a última.`);
	}
	linhas.push(
		"Mancha oficial IPH/UFRGS · SGB, em degraus de 1 m. Entre degraus é interpolação visual: a borda de verdade é a do degrau oficial. Estrela não tem mancha oficial."
	);
	return linhas;
}

// Linha curta sobre o mapa: uma linha só, largura do conteúdo, para o
// azul nunca ficar sem explicação sem cobrir a tela no celular
// (devolução do Rodolfo em 23/12/2026: a caixa de 3 linhas tomava o
// mapa). Fonte, interpolação e Estrela ficam na legenda completa.
export function linhaCurtaLegendaMancha(estado, nivel) {
	if (!estado) return null;
	if (estado.modo === "atencao") {
		return `Tracejado: mancha de ${estado.contorno} m (referência)`;
	}
	if (estado.modo !== "ativa") return null;
	if (estado.entrando && estado.fracao > 0) {
		return `Mancha ${estado.fechada} m · ${estado.entrando} m entrando (${Math.round(estado.fracao * 100)}%)`;
	}
	if (estado.fechada >= MANCHA_MAX_M && Number(nivel) > MANCHA_MAX_M) {
		return `Mancha de ${MANCHA_MAX_M} m (última publicada)`;
	}
	return `Mancha de ${estado.fechada} m`;
}

export { fmt as formatarNivelMancha };
