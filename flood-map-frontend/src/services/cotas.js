/**
 * Limiares oficiais únicos da régua — SGB, estação 86879300 (Porto de
 * Estrela), boletim SACE da bacia do Taquari: 15 m Atenção, 17 m Alerta,
 * 19 m Inundação. Toda a interface (home, mapa, simulador e alertas) deve
 * usar estes valores para nunca exibir rótulos contraditórios na mesma tela
 * nem divergir do boletim oficial.
 * A simulação de ruas é camada separada: em Lajeado, cota de bloqueio
 * derivada da mancha oficial HEC-RAS 19–36 m onde ela cobre o trecho
 * (±0,5 m, degraus de 1 m), DEM como preenchimento fora dela e em
 * Estrela (auditoria de 23/12/2026: viés mediano de +3,02 m do modelo
 * DEM/plano horizontal contra a mancha). Classe de confiança por
 * segmento: A auditado consistente, B divergente moderado/fora da
 * mancha e alto, C divergente grave/sem mancha baixa/sem auditoria,
 * D ponte. O nível de
 * 19,8 m em que a Av. Décio Martins Costa começa a alagar é observação de
 * rua/ponto de controle da calibração — não é limiar oficial da régua.
 */
export const LIMIARES_COTA = {
	atencao: 15.0, // Cota de Atenção (SGB 86879300)
	alerta: 17.0, // Cota de Alerta (SGB 86879300)
	inundacao: 19.0, // Cota de Inundação (SGB 86879300)
	maio24: 33.67, // Pico histórico de maio/2024 (registro oficial SGB/ANA, estação 86879300)
};

/**
 * Escala única das réguas de nível (painel de detalhes e Guia): 10–40 m,
 * linear, para cobrir toda a faixa de maio/2024 (33,67 m) e um pouco mais.
 * Com teto de 20 m o pin saturava no fim da barra em qualquer cheia acima
 * disso. Limiares 15/17/19 ficam em 16,7%/23,3%/30% da barra; maio/2024
 * em 78,9%. Rótulos dos limiares vão em legenda, não espremidos na barra.
 */
export const REGUA_NIVEL = { min: 10, max: 40 };

/** Posição percentual de um nível na régua 10–40 m (clamp nas pontas). */
export function pctReguaNivel(nivel) {
	const n = Number(nivel);
	if (!Number.isFinite(n)) return 0;
	const pct = ((n - REGUA_NIVEL.min) / (REGUA_NIVEL.max - REGUA_NIVEL.min)) * 100;
	return Math.min(Math.max(pct, 0), 100);
}

/**
 * Datum vertical — conversão DEM → régua.
 *
 * As cotas das ruas na base (ruas_calibradas.json) são elevação absoluta de
 * DEM, NÃO cota da régua. Fonte atual: ANADEM v1 (IPH/UFRGS + ANA, MDT
 * 30 m derivado do Copernicus GLO-30 com remoção do viés de vegetação,
 * CC BY 4.0), mediana das amostras do segmento — ver
 * flood-map-backend/recalibrar_anadem.py. Validação 06/12/2026: segmento
 * mais baixo da Av. Décio Martins Costa convertido = 20,51 m vs limiar
 * conhecido de alagamento 19,8 m (resíduo +0,71 m, dentro da faixa de
 * incerteza); sem correção empírica adicional aplicada.
 * A altitude (normal) do zero da régua da estação Estrela/Porto de Estrela
 * (86879300) é -0,541 m, segundo Marcuzzo & Silva (SGB, 2026), "Nota
 * Técnica: Altitude Ortométrica dos Zeros das Réguas das Estações
 * Fluviométricas Operadas pelo SGB em RS e SC", 3ª versão (mar/2026),
 * Tabela 2 (linha 43) e nota 1 — levantamento estático de 12/05/2025,
 * modelo hgeoHNOR_IMBITUBA (altura normal, não ortométrica MAPGEO2015).
 * Fonte: https://rigeo.sgb.gov.br/items/3d48c003-e253-4a6f-9349-b026e9477d10
 *
 * Portanto: cota_equivalente_na_regua = elevacao_DEM - ZERO_REGUA
 *                                     = elevacao_DEM + 0,541
 * e a altitude da água = ZERO_REGUA + leitura_da_regua.
 * Atenção: a correção é pequena (+0,54 m) e NÃO explica sozinha a
 * subestimação da mancha; o erro dominante é o DEM (~90 m, superfície).
 */
export const ZERO_REGUA_86879300_M = -0.541;

/** Incerteza adotada para cota derivada de DEM (m). Faixa, não décimo exato. */
export const INCERTEZA_COTA_DEM_M = 1.0;
/** Mancha oficial em degraus de 1 m: resolução embutida de ±0,5 m. */
export const INCERTEZA_COTA_MANCHA_M = 0.5;

export const ROTULO_FONTE_COTA = {
	"mancha-oficial": "mancha oficial de inundação (HEC-RAS IPH/UFRGS)",
	"mancha-oficial-revisao": "mancha oficial, trecho em revisão manual",
	"dem-fora-da-mancha": "modelo de terreno (fora da mancha até 36 m)",
	"dem-sem-mancha": "modelo de terreno (sem mancha oficial neste trecho)",
	"dem-estrela": "modelo de terreno (Estrela, sem mancha oficial)",
	"dem-sem-auditoria": "modelo de terreno (trecho não auditado)",
	"ponte-tabuleiro": "estimativa do tabuleiro pelas cabeceiras",
};

/**
 * Resolve a cota de bloqueio de um segmento da malha, já na régua ANA.
 * Segmento novo carrega cota_bloqueio_regua/fonte_cota/incerteza_cota_m/
 * classe_confianca (scripts/aplicar_cotas_mancha.py). Segmento antigo
 * (malha complementar, fixtures) cai no DEM convertido, rotulado classe
 * C — nunca herda confiança da mancha sem auditoria.
 */
export function resolverCotaSegmento(seg, cidade = null) {
	if (!seg || typeof seg !== "object") return { cota: null, fonte: null, incerteza: null, classe: null };
	const direta = seg.cota_bloqueio_regua;
	if (direta !== null && direta !== undefined && Number.isFinite(Number(direta))) {
		// Ponte é estimativa de tabuleiro: classe D e incerteza de pelo
		// menos ±3 m mesmo com cota direta, nunca a precisão da mancha.
		// A cota em si é mantida como está (ponte com cota < 19 m sobre
		// arroio pode não fechar na régua do Taquari; corrigir isso é
		// revisão de dado, não número inventado aqui).
		const incertezaBase = Number.isFinite(Number(seg.incerteza_cota_m))
			? Number(seg.incerteza_cota_m)
			: INCERTEZA_COTA_MANCHA_M;
		return {
			cota: Number(direta),
			fonte: seg.fonte_cota || (seg.ponte ? "ponte-tabuleiro" : "mancha-oficial"),
			incerteza: seg.ponte ? Math.max(3.0, incertezaBase) : incertezaBase,
			classe: seg.classe_confianca || (seg.ponte ? "D" : null),
			revisaoManual: Boolean(seg.revisao_manual),
		};
	}
	const cota = converterElevacaoDemParaRegua(seg.cota ?? null);
	// Ponte sem cota continua sem cota (nada inventado), mas marcada
	// classe D ±3 m para a interface não exibir confiança que não há.
	if (seg.ponte) return { cota, fonte: "ponte-tabuleiro", incerteza: 3.0, classe: "D" };
	if (cota === null) return { cota: null, fonte: null, incerteza: null, classe: null };
	return {
		cota,
		fonte: cidade === "estrela" ? "dem-estrela" : "dem-sem-auditoria",
		incerteza: INCERTEZA_COTA_DEM_M,
		classe: "C",
	};
}

/**
 * Converte elevação absoluta de DEM para cota equivalente na régua ANA.
 * Sem cota (null/undefined/"") → null: segmento sem dado não ganha número
 * inventado (Number(null) === 0 viraria 0,54 m na régua). Ponte carrega
 * cota estimada do tabuleiro pelas cabeceiras, incerteza de ±3 m
 * (flood-map-backend/gerar_rodovias_tabuleiros.py).
 */
export function converterElevacaoDemParaRegua(elevacaoDem) {
	if (elevacaoDem === null || elevacaoDem === undefined || elevacaoDem === "") return null;
	const e = Number(elevacaoDem);
	if (!Number.isFinite(e)) return null;
	return e - ZERO_REGUA_86879300_M;
}

/**
 * Margem (cota convertida - nível) com faixa de incerteza do DEM.
 * Retorna null quando não há cota — sem dado, sem número inventado.
 */
export function margemComIncerteza(cotaRegua, nivel, incerteza = INCERTEZA_COTA_DEM_M) {
	if (cotaRegua === null || cotaRegua === undefined || cotaRegua === "") return null;
	if (nivel === null || nivel === undefined || nivel === "") return null;
	const c = Number(cotaRegua);
	const n = Number(nivel);
	if (!Number.isFinite(c) || !Number.isFinite(n)) return null;
	const margem = c - n;
	const inc = Number.isFinite(Number(incerteza)) ? Number(incerteza) : INCERTEZA_COTA_DEM_M;
	return { margem, min: margem - inc, max: margem + inc };
}

function fmtM(v) {
	return `${v >= 0 ? "+" : ""}${v.toFixed(1).replace(".", ",")}`;
}

/** Texto de margem como faixa estimada, ex.: "+1,0 a +3,0 m (estimativa)". */
export function formatarMargemFaixa(cotaRegua, nivel, incerteza = INCERTEZA_COTA_DEM_M) {
	const m = margemComIncerteza(cotaRegua, nivel, incerteza);
	if (!m) return "sem dado de cota";
	return `${fmtM(m.min)} a ${fmtM(m.max)} m (estimativa)`;
}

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
	if (fonte.includes("86879300") || fonte.includes("ana.gov.br")) {
		return "ANA/SGB — estação Porto de Estrela (86879300)";
	}
	return fonte;
}

export function parseDataLeitura(valor) {
	if (!valor) return null;
	const texto = String(valor).trim();
	// Formato da API/ANA: "YYYY-MM-DD HH:mm:ss" (horário local da estação, UTC-3).
	// Também aceita "YYYY-MM-DD HH:mm" e ISO completo com fuso.
	const m = texto.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::\d{2})?$/);
	const iso = m ? `${m[1]}T${m[2]}:00-03:00` : texto;
	const data = new Date(iso);
	return Number.isNaN(data.getTime()) ? null : data;
}

/** A partir daqui (duas transmissões de 15 min perdidas) a leitura não
 * é mais "atual": marcada desatualizada e sem tendência, mesmo vindo de
 * qualquer cache. Estação offline continua sendo > 2h. */
export const DESATUALIZADA_APOS_MIN = 45;
export const TENDENCIA_ATE_MIN = 120;
export const INCERTEZA_AVISO_CM = 15;

/** Erro esperado (cm) = velocidade x idade; aviso se subindo > ~15 cm. */
export function avisoIncerteza(velocidadeCmH, minutosAtras) {
	const vel = Number(velocidadeCmH);
	const min = Number(minutosAtras);
	if (!Number.isFinite(vel) || !Number.isFinite(min) || !(vel > 0)) return null;
	return vel * (min / 60) > INCERTEZA_AVISO_CM ? "pode já estar mais alto" : null;
}

/**
 * Recalcula a idade da leitura no momento de exibir. A resposta pode vir
 * de cache (CDN, memória do servidor ou última leitura guardada no
 * aparelho): minutos_atras/estacao_offline do corpo envelhecem junto, mas
 * data_leitura é o horário original e manda. Leitura com >= 30 min é
 * desatualizada e não afirma tendência; com mais de 2h, estação offline.
 * (Antes o corte era 2h e leitura de 78 min saía como atual, com
 * tendência — caso real 2026-12-14 09:03, leitura das 07:45.)
 */
export function comIdadeRecalculada(dados, agora = Date.now()) {
	if (!dados) return dados;
	const data = parseDataLeitura(dados.data_leitura);
	if (!data) return dados;
	const minutosAtras = Math.max(0, Math.round((agora - data.getTime()) / 60000));
	const estacaoOffline = minutosAtras > 120;
	const leituraDesatualizada = minutosAtras >= DESATUALIZADA_APOS_MIN;
	const semTendencia = minutosAtras > TENDENCIA_ATE_MIN;
	return {
		...dados,
		minutos_atras: minutosAtras,
		estacao_offline: estacaoOffline,
		leitura_desatualizada: leituraDesatualizada,
		aviso_incerteza: semTendencia ? null : avisoIncerteza(dados.velocidade_cm_h, minutosAtras),
		...(semTendencia
			? { tendencia: null, velocidade_cm_h: null, velocidade_formatada: "Sem leitura recente" }
			: {}),
	};
}

/**
 * Retomada do app instalado (caso real 2026-12-15 10:34): Rodolfo
 * "entrou no app" e viu 14,89 m das 09:00 (há 1h34), embora produção
 * já servisse 14,99–15,01 m e o bundle novo já estivesse no ar. O PWA
 * não tinha sido fechado: o Android congela timers em segundo plano,
 * o intervalo de 3 min não roda, e nada recarregava ao voltar
 * (sem visibilitychange/pageshow/focus/online) — a página retomada
 * exibia o estado de quando foi congelada, sem "atualizando".
 *
 * Regra: ao retomar, recarrega na hora se não há leitura, se a
 * exibida tem >= 30 min (limiar de revalidação) ou se a última busca
 * foi há >= 60 s. Retomada rápida com leitura fresca não bate na API.
 */
export const RETOMADA_RECARREGAR_APOS_MS = 60 * 1000;
export function deveRecarregarAoRetomar({ idadeLeituraMin = null, msDesdeUltimaBusca = null } = {}) {
	if (idadeLeituraMin === null || idadeLeituraMin === undefined) return true;
	if (idadeLeituraMin >= 30) return true;
	if (msDesdeUltimaBusca === null || msDesdeUltimaBusca === undefined) return true;
	return msDesdeUltimaBusca >= RETOMADA_RECARREGAR_APOS_MS;
}

/**
 * Nova tentativa após falha do fetch da cota. Antes, uma única falha
 * (rede móvel, API fria de ~11 s) promovia a guardada antiga a número
 * principal e a próxima tentativa só vinha no intervalo de 3 min.
 * Agora tenta de novo em 4 s, 10 s, 20 s e depois a cada 30 s,
 * enquanto não houver leitura fresca exibida — com "atualizando…"
 * declarado o tempo todo.
 */
export const ATRASOS_NOVA_TENTATIVA_COTA_MS = [4000, 10000, 20000, 30000];
export function atrasoNovaTentativaCotaMs(tentativa) {
	const i = Math.max(0, Math.floor(Number(tentativa) || 0));
	return ATRASOS_NOVA_TENTATIVA_COTA_MS[Math.min(i, ATRASOS_NOVA_TENTATIVA_COTA_MS.length - 1)];
}

/** Teto da espera pelo /api/cota no aparelho: a API fria leva ~11 s e
 * o orçamento dela é ~17–22 s; sem teto, um fetch pendurado na rede
 * móvel segurava a tela velha sem nunca falhar nem tentar de novo. */
export const FETCH_COTA_TIMEOUT_MS = 25000;

/**
 * Linha de confiança exibida junto ao nível: fonte + horário da leitura.
 * Ex.: "Fonte: ANA/SGB — estação Porto de Estrela (86879300) • leitura às 13:42"
 * Enquanto a leitura exibida é a última guardada e a atualização está a
 * caminho, acrescenta "• atualizando…" sem esconder o horário original.
 */
export function textoFonteHorario(cotaAtual) {
	if (!cotaAtual) return "Fonte: medição oficial • aguardando leitura";
	const fonte = descricaoFonte(cotaAtual);
	const sufixo = cotaAtual.atualizando ? " • atualizando…" : "";
	const data = parseDataLeitura(cotaAtual.data_leitura);
	if (data) {
		const hora = data.toLocaleTimeString("pt-BR", {
			hour: "2-digit",
			minute: "2-digit",
			timeZone: "America/Sao_Paulo",
		});
		const minutos = Math.max(0, Math.round((Date.now() - data.getTime()) / 60000));
		// Leitura velha é a última adquirida: diz isso, com a idade, em
		// vez de fingir atualidade ou esconder o nível.
		if (minutos >= DESATUALIZADA_APOS_MIN) {
			const idade = minutos >= 48 * 60
				? `há ${Math.round(minutos / (24 * 60))} dias`
				: `há ${Math.round(minutos / 60)}h`;
			const dia = data.toLocaleDateString("pt-BR", {
				day: "2-digit",
				month: "2-digit",
				timeZone: "America/Sao_Paulo",
			});
			const mesmoDia = dia === new Date().toLocaleDateString("pt-BR", {
				day: "2-digit",
				month: "2-digit",
				timeZone: "America/Sao_Paulo",
			});
			return `Fonte: ${fonte} • última leitura ${mesmoDia ? "" : `em ${dia} `}às ${hora} (${idade}, desatualizada)${sufixo}`;
		}
		if (minutos >= 20) {
			return `Fonte: ${fonte} • leitura às ${hora} (há ${minutos} min)${sufixo}`;
		}
		return `Fonte: ${fonte} • leitura às ${hora}${sufixo}`;
	}
	const minutos = Number(cotaAtual.minutos_atras);
	if (Number.isFinite(minutos) && cotaAtual.minutos_atras !== null) {
		return `Fonte: ${fonte} • leitura há ${Math.round(minutos)} min${sufixo}`;
	}
	return `Fonte: ${fonte} • horário da leitura indisponível${sufixo}`;
}

/* ------------------------------------------------------------------ */
/* Faixa recolhida da cota (mapa protagonista): texto puro e testável. */
/* Leitura imediata em três linhas — rótulo do número, situação por    */
/* extenso com distância ao próximo limiar, fonte e horário/idade.    */
/* Nenhum número inventado: sem leitura o número é "—"; leitura velha */
/* fala no passado ("faltavam"); simulação nunca parece oficial.     */
/* ------------------------------------------------------------------ */

const fmtNumeroFaixa = (v) => Number(v).toFixed(2).replace(".", ",");

function fmtDistanciaFaixa(diff) {
	if (diff > 0 && diff < 0.005) return "menos de 0,01";
	return fmtNumeroFaixa(diff);
}

/** Idade da leitura por extenso: "agora", "há 12 min", "há 5h20", "há 2 dias". */
export function textoIdadeLeitura(minutos) {
	const min = Math.max(0, Math.round(minutos));
	if (min === 0) return "agora";
	if (min < 60) return `há ${min} min`;
	if (min < 24 * 60) {
		const h = Math.floor(min / 60);
		const resto = min % 60;
		return resto === 0 ? `há ${h}h` : `há ${h}h${String(resto).padStart(2, "0")}`;
	}
	const dias = Math.round(min / (24 * 60));
	return dias === 1 ? "há 1 dia" : `há ${dias} dias`;
}

/**
 * Distância ao próximo limiar, por extenso. `passado` para leitura velha:
 * a distância valia na hora da medição, não é afirmação do presente.
 */
function textoDistanciaFaixa(nivel, passado = false) {
	const { atencao, alerta, inundacao } = LIMIARES_COTA;
	if (nivel >= inundacao) {
		const acima = nivel - inundacao;
		if (acima < 0.005) {
			return passado
				? `Na última leitura, na cota de inundação (${inundacao} m)`
				: `Na cota de inundação (${inundacao} m)`;
		}
		return passado
			? `Na última leitura, ${fmtDistanciaFaixa(acima)} m acima da cota de inundação (${inundacao} m)`
			: `${fmtDistanciaFaixa(acima)} m acima da cota de inundação (${inundacao} m)`;
	}
	const proximo = nivel >= alerta
		? { limiar: inundacao, nome: "Inundação" }
		: nivel >= atencao
			? { limiar: alerta, nome: "Alerta" }
			: { limiar: atencao, nome: "Atenção" };
	const faltam = proximo.limiar - nivel;
	return passado
		? `Na última leitura, faltavam ${fmtDistanciaFaixa(faltam)} m para ${proximo.nome} (${proximo.limiar} m)`
		: `Faltam ${fmtDistanciaFaixa(faltam)} m para ${proximo.nome} (${proximo.limiar} m)`;
}

/**
 * Linha de fonte da faixa: "ANA/SGB · Porto de Estrela · leitura às
 * 14:58 (há 12 min)". A idade é sempre exibida e recalculada de
 * data_leitura no momento de mostrar. Sem horário conhecido, declara
 * a indisponibilidade — nunca inventa. Leitura velha vira "última
 * leitura" com dia quando não é hoje.
 */
function textoFonteFaixa(cotaAtual, { velha, agora }) {
	const sufixo = cotaAtual?.atualizando ? " · atualizando…" : "";
	const data = parseDataLeitura(cotaAtual?.data_leitura);
	if (!data) {
		return velha
			? `Última leitura · ANA/SGB · Porto de Estrela · horário da leitura indisponível${sufixo}`
			: `ANA/SGB · Porto de Estrela · horário da leitura indisponível${sufixo}`;
	}
	const hora = data.toLocaleTimeString("pt-BR", {
		hour: "2-digit",
		minute: "2-digit",
		timeZone: "America/Sao_Paulo",
	});
	const minutos = Math.max(0, Math.round((agora - data.getTime()) / 60000));
	const idade = textoIdadeLeitura(minutos);
	if (velha) {
		const dia = data.toLocaleDateString("pt-BR", {
			day: "2-digit",
			month: "2-digit",
			timeZone: "America/Sao_Paulo",
		});
		const hoje = new Date(agora).toLocaleDateString("pt-BR", {
			day: "2-digit",
			month: "2-digit",
			timeZone: "America/Sao_Paulo",
		});
		return `Última leitura · ANA/SGB · Porto de Estrela · ${dia === hoje ? "" : `em ${dia} `}às ${hora} (${idade})${sufixo}`;
	}
	return `ANA/SGB · Porto de Estrela · leitura às ${hora} (${idade})${sufixo}`;
}

const CHAVE_SITUACAO = {
	Normal: "normal",
	"Atenção": "atencao",
	Alerta: "alerta",
	"Inundação": "inundacao",
};

/**
 * Tendência da faixa (copy do Letreiro): linha de movimento com o quanto
 * o rio está subindo/descendo, em cm/h, valor absoluto — o verbo diz a
 * direção. Uma casa abaixo de 10 cm/h, inteiro a partir de 10. Sem dado
 * suficiente, suspensa ou anômala: declara a espera, nunca inventa
 * "estável" nem expõe número suspeito. Leitura velha não afirma
 * tendência. Retorna { texto, chave } com chave subindo | descendo |
 * estavel | aguardando | velha.
 */
function textoTendenciaFaixa(cotaAtual, { velha, nivel, idadeMin = null }) {
	if (velha && (idadeMin === null || idadeMin > TENDENCIA_ATE_MIN)) {
		return { texto: "Sem tendência — leitura antiga", chave: "velha" };
	}
	const aguardando = { texto: "Tendência aguardando próxima leitura", chave: "aguardando" };
	const formatada = String(cotaAtual?.velocidade_formatada || "");
	if (/aguardando pr[óo]xima leitura|sem leitura/i.test(formatada)) return aguardando;
	const bruto = cotaAtual?.velocidade_cm_h;
	if (bruto === null || bruto === undefined || bruto === "") return aguardando;
	const vel = Number(bruto);
	if (!Number.isFinite(vel)) return aguardando;
	// Mesma guarda de sanidade do painel expandido: fora de pico
	// (nível < 18 m), taxa acima de 25 cm/h é anomalia de telemetria.
	if (Math.abs(vel) > 25 && nivel < 18) return aguardando;
	if (Math.abs(vel) <= 0.5) return { texto: "Nível estável", chave: "estavel" };
	const absoluto = Math.abs(vel);
	const valor = absoluto < 10
		? absoluto.toFixed(1).replace(".", ",")
		: String(Math.round(absoluto));
	const rotulo = velha ? " (na última leitura)" : "";
	const aviso = idadeMin !== null ? avisoIncerteza(vel, idadeMin) : cotaAtual?.aviso_incerteza;
	const sufixoAviso = aviso ? ` · ${aviso}` : "";
	return vel > 0
		? { texto: `Subindo ${valor} cm/h${rotulo}${sufixoAviso}`, chave: "subindo" }
		: { texto: `Descendo ${valor} cm/h${rotulo}`, chave: "descendo" };
}

/**
 * Texto completo da faixa recolhida.
 *
 * Entrada: { cotaReal, cotaAtual, simulacaoAtiva, cotaSimulada, agora }.
 * Saída: { estado, rotulo, numero, unidade, situacao, situacaoChave,
 * distancia, fonte, velha, ariaLabel } — a interface só desenha.
 * estado: normal | atencao | alerta | inundacao | simulacao |
 * sem-leitura | velha. Em "velha", situacaoChave guarda a situação da
 * última leitura (cor do ponto) e a distância fala no passado.
 */
export function textoFaixaCota({ cotaReal = null, cotaAtual = null, simulacaoAtiva = false, cotaSimulada = null, agora = Date.now() } = {}) {
	const real = cotaReal === null || cotaReal === undefined || cotaReal === "" ? null : Number(cotaReal);
	const realValido = real !== null && Number.isFinite(real) ? real : null;
	const dataLeitura = parseDataLeitura(cotaAtual?.data_leitura);
	const idadeMin = dataLeitura ? Math.max(0, Math.round((agora - dataLeitura.getTime()) / 60000)) : null;
	const velha = Boolean(
		realValido !== null &&
		(cotaAtual?.estacao_offline || cotaAtual?.leitura_desatualizada || (idadeMin !== null && idadeMin >= DESATUALIZADA_APOS_MIN)),
	);

	// Simulação ativa: número rotulado como simulação, situação e
	// distância do nível simulado, e o nível real (ou a falta dele)
	// sempre na linha de fonte — nunca parece leitura oficial.
	if (simulacaoAtiva && cotaSimulada !== null && cotaSimulada !== undefined && Number.isFinite(Number(cotaSimulada))) {
		const simulado = Number(cotaSimulada);
		const situacao = statusCota(simulado);
		const distancia = textoDistanciaFaixa(simulado);
		const fonteReal = realValido !== null
			? `Nível real agora: ${fmtNumeroFaixa(realValido)} m · ${textoFonteFaixa(cotaAtual, { velha, agora })}`
			: `Sem leitura real agora · ANA/SGB · Porto de Estrela · aguardando a medição${cotaAtual?.atualizando ? " · atualizando…" : ""}`;
		return {
			estado: "simulacao",
			rotulo: "Simulação de nível",
			numero: fmtNumeroFaixa(simulado),
			unidade: "m",
			situacao,
			situacaoChave: CHAVE_SITUACAO[situacao],
			distancia,
			// A tendência real nunca é lida como movimento do nível
			// simulado; o nível real segue declarado na linha de fonte.
			tendencia: "Sem tendência na simulação",
			tendenciaChave: "simulacao",
			fonte: fonteReal,
			velha,
			ariaLabel: `Ver detalhes do nível do rio. Simulação de nível: ${fmtNumeroFaixa(simulado)} metros, ${situacao}. Sem tendência na simulação. ${distancia}. ${fonteReal}.`,
		};
	}

	// Sem leitura: nenhum número, situação e espera declaradas.
	if (realValido === null) {
		const fonte = `ANA/SGB · Porto de Estrela · horário da leitura indisponível${cotaAtual?.atualizando ? " · atualizando…" : ""}`;
		return {
			estado: "sem-leitura",
			rotulo: "Nível do Rio Taquari",
			numero: "—",
			unidade: null,
			situacao: "Sem leitura oficial agora",
			situacaoChave: "sem-leitura",
			distancia: "Aguardando a medição da ANA/SGB",
			// Sem número não há movimento para afirmar: a linha de
			// movimento não é exibida neste estado.
			tendencia: null,
			tendenciaChave: null,
			fonte,
			velha: false,
			ariaLabel: `Ver detalhes do nível do rio. Sem leitura oficial agora. Aguardando a medição da ANA/SGB. ${fonte}.`,
		};
	}

	const situacao = statusCota(realValido);
	const distancia = textoDistanciaFaixa(realValido, velha);
	const tendencia = textoTendenciaFaixa(cotaAtual, { velha, nivel: realValido, idadeMin });
	const fonte = textoFonteFaixa(cotaAtual, { velha, agora });
	return {
		estado: velha ? "velha" : CHAVE_SITUACAO[situacao],
		rotulo: "Nível do Rio Taquari",
		numero: fmtNumeroFaixa(realValido),
		unidade: "m",
		situacao,
		situacaoChave: CHAVE_SITUACAO[situacao],
		distancia,
		tendencia: tendencia.texto,
		tendenciaChave: tendencia.chave,
		fonte,
		velha,
		ariaLabel: `Ver detalhes do nível do rio. Nível do Rio Taquari: ${fmtNumeroFaixa(realValido)} metros, ${situacao}${velha ? " na última leitura" : ""}. ${tendencia.texto}. ${distancia}. ${fonte}.`,
	};
}

function formatarVelocidade(velCmH) {
	if (velCmH > 0.5) return `Subindo a ${velCmH.toFixed(1).replace(".", ",")} cm/hora`;
	if (velCmH < -0.5) return `Descendo a ${Math.abs(velCmH).toFixed(1).replace(".", ",")} cm/hora`;
	return "Estável";
}

/**
 * Garante coerência entre o nível exibido e a tendência.
 *
 * Leituras consecutivas podem vir de janelas diferentes (ex.: atraso de
 * transmissão da estação); sem esta guarda, o nível pode cair entre duas
 * leituras enquanto o selo diz "subindo".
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
	// Sem velocidade calculada (leituras insuficientes na fonte), a
	// tendência fica aguardando — não vira 0/"estável" inventado.
	if (resultado.velocidade_cm_h === null || resultado.velocidade_cm_h === undefined || resultado.velocidade_cm_h === "") {
		resultado.velocidade_cm_h = null;
		if (!/sem leitura/i.test(String(resultado.velocidade_formatada || ""))) {
			resultado.velocidade_formatada = "Tendência aguardando próxima leitura";
			resultado.tendencia = null;
		}
		return resultado;
	}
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
				resultado.velocidade_formatada = "Tendência aguardando próxima leitura";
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
