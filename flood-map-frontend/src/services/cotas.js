/**
 * Limiares oficiais únicos das cotas do Rio Taquari em Lajeado.
 * Toda a interface (home, mapa, simulador e alertas) deve usar estes valores
 * para nunca exibir rótulos contraditórios na mesma tela.
 */
export const LIMIARES_COTA = {
	atencao: 17.0, // Cota de Atenção: equipes monitoram as cabeceiras
	alerta: 19.0, // Cota de Alerta: moradores ribeirinhos iniciam preparativos
	inundacao: 19.8, // Início do alagamento de ruas (Décio Martins Costa)
	maio24: 29.8, // Pico histórico de maio/2024
};

/** Status textual do nível segundo os limiares oficiais. */
export function statusCota(nivel) {
	const n = Number(nivel);
	if (!Number.isFinite(n)) return "Normal";
	if (n >= LIMIARES_COTA.inundacao) return "Inundação";
	if (n >= LIMIARES_COTA.alerta) return "Alerta";
	if (n >= LIMIARES_COTA.atencao) return "Atenção";
	return "Normal";
}

/** Nome legível da fonte da medição retornada pela API /api/cota. */
export function descricaoFonte(cotaAtual) {
	const fonte = String(cotaAtual?.fonte || "");
	if (!fonte) return "medição oficial";
	if (fonte.includes("contingencia")) return "fonte indisponível (contingência)";
	if (fonte.includes("ana.gov.br")) return "ANA telemetria (estação 86879300)";
	return fonte;
}

function parseDataLeitura(valor) {
	if (!valor) return null;
	// Formatos aceitos: ISO ("2026-12-06T13:42:00-03:00") e "YYYY-MM-DD HH:mm"
	const texto = String(valor).trim();
	const iso = texto.includes("T") ? texto : texto.replace(" ", "T") + ":00-03:00";
	const data = new Date(iso);
	return Number.isNaN(data.getTime()) ? null : data;
}

/**
 * Linha de confiança exibida junto ao nível: fonte + horário da leitura.
 * Ex.: "Fonte: nivelguaiba.com.br/lajeado • leitura às 13:42"
 */
export function textoFonteHorario(cotaAtual) {
	if (!cotaAtual) return "Fonte: medição oficial • aguardando leitura";
	const fonte = descricaoFonte(cotaAtual);
	const data = parseDataLeitura(cotaAtual.data_leitura);
	if (data) {
		const hora = data.toLocaleTimeString("pt-BR", {
			hour: "2-digit",
			minute: "2-digit",
			timeZone: "America/Sao_Paulo",
		});
		return `Fonte: ${fonte} • leitura às ${hora}`;
	}
	const minutos = Number(cotaAtual.minutos_atras);
	if (Number.isFinite(minutos) && cotaAtual.minutos_atras !== null) {
		return `Fonte: ${fonte} • leitura há ${Math.round(minutos)} min`;
	}
	return `Fonte: ${fonte} • horário da leitura indisponível`;
}

function formatarVelocidade(velCmH) {
	if (velCmH > 0.5) return `▲ Subindo a ${velCmH.toFixed(1).replace(".", ",")} cm/hora`;
	if (velCmH < -0.5) return `▼ Descendo a ${Math.abs(velCmH).toFixed(1).replace(".", ",")} cm/hora`;
	return "⏸ Estável";
}

/**
 * Garante coerência entre o nível exibido e a tendência.
 *
 * A API alterna entre fontes (scraping, ANA, JSON histórico) e cada uma pode
 * reportar nível/tendência de janelas diferentes; sem esta guarda, o nível
 * pode cair entre duas leituras enquanto o selo diz "subindo".
 *
 * Regras:
 * - Se o texto formatado contradiz o sinal da velocidade numérica, o texto é
 *   regenerado a partir do número.
 * - Se a fonte mudou desde a leitura anterior e a variação do nível
 *   contradiz a velocidade reportada, a tendência é suspensa até a próxima
 *   leitura da mesma fonte.
 * - Na mesma fonte, se a variação observada contradiz a velocidade, a
 *   velocidade é recalculada a partir da variação observada.
 */
export function normalizarTendencia(dados, leituraAnterior) {
	if (!dados || !Number.isFinite(Number(dados.nivel))) return dados;
	const resultado = { ...dados };
	let vel = Number(resultado.velocidade_cm_h);
	if (!Number.isFinite(vel)) vel = 0;

	const anterior = leituraAnterior;
	if (anterior && Number.isFinite(Number(anterior.nivel))) {
		const deltaCm = (Number(resultado.nivel) - Number(anterior.nivel)) * 100;
		const contradiz = (deltaCm >= 2 && vel < -0.5) || (deltaCm <= -2 && vel > 0.5);
		if (contradiz) {
			const mesmaFonte = String(resultado.fonte || "") === String(anterior.fonte || "");
			const tAtual = parseDataLeitura(resultado.data_leitura)?.getTime() || resultado._recebidoEm || Date.now();
			const tAnterior = parseDataLeitura(anterior.data_leitura)?.getTime() || anterior._recebidoEm;
			const diffHoras = tAnterior ? (tAtual - tAnterior) / (1000 * 60 * 60) : 0;

			if (mesmaFonte && diffHoras > 0.02 && diffHoras <= 3) {
				vel = Math.round((deltaCm / diffHoras) * 10) / 10;
			} else {
				// Troca de fonte ou janela inválida: não afirmar tendência.
				resultado.velocidade_cm_h = 0;
				resultado.velocidade_formatada = "⏸ Tendência aguardando próxima leitura";
				resultado.tendencia = "Estável";
				return resultado;
			}
		}
	}

	resultado.velocidade_cm_h = vel;
	const formatada = String(resultado.velocidade_formatada || "");
	const textoContradiz =
		(/subindo/i.test(formatada) && vel <= 0.5) ||
		(/descendo/i.test(formatada) && vel >= -0.5) ||
		(!formatada && vel !== 0);
	if (textoContradiz && !/sem leitura/i.test(formatada)) {
		resultado.velocidade_formatada = formatarVelocidade(vel);
		resultado.tendencia = vel > 0.5 ? "Subindo" : vel < -0.5 ? "Descendo" : "Estável";
	}
	return resultado;
}
