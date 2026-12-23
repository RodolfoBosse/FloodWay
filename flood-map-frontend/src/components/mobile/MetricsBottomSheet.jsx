import React, { useState, useRef, useEffect, useCallback, useMemo, startTransition } from "react";
import { CloudRain, MoreHorizontal, Trash2, Bookmark, Star, Check, Navigation, X, Plus, Minus, Bell, BellRing, Play, Pause, RotateCcw, ChevronDown, ChevronUp, IconeTendencia, IconeOndas } from "../icons";
import BannerPatrocinador from "./BannerPatrocinador";
import GoogleAdBlock from "./GoogleAdBlock";
import { buscarDestinosCalibrados, estimarCotaTerreno } from "../../services/locaisLajeado";
import { API_BASE } from "../../services/config";
import { dispararAlertaLocal, solicitarPermissaoNotificacao, registrarWebPushServerSide, mensagemPermissao } from "../../services/notificationService";
import { motivoAuthAposFalhaPush } from "../../services/sessao";
import { LIMIARES_COTA, REGUA_NIVEL, pctReguaNivel, converterElevacaoDemParaRegua, resolverCotaSegmento, parseDataLeitura, statusCota, textoFaixaCota, textoFonteHorario } from "../../services/cotas";
import { rotuloRota } from "../../services/roteador";
import {
	nivelApresentacaoRota,
	rotuloApresentacaoRota,
	notasApresentacaoRota,
	navegacaoExterna,
	urlGoogleMaps,
} from "../rotaApresentacao";

/* ------------------------------------------------------------------ */
/* Área expandida do painel: dados da estação Porto de Estrela        */
/* (86879300) e resumo a montante, dos endpoints já existentes        */
/* (/api/cota via prop, /api/montante e /api/historico sob demanda).  */
/* Em Alerta/Inundação os dados secundários recuam: ficam só a        */
/* distância aos limiares e os trechos bloqueados.                    */
/* ------------------------------------------------------------------ */

const numeroOuNull = (valor) => {
	if (valor === null || valor === undefined || valor === "") return null;
	const n = Number(valor);
	return Number.isFinite(n) ? n : null;
};

/* Faixa recolhida da cota: leitura imediata em quatro linhas (rótulo +
   Detalhes; número + situação; movimento — tendência em cm/h e distância
   ao próximo limiar; fonte e horário). Em tela estreita (≤360px)
   movimento e fonte quebram em duas linhas, então a faixa cresce em
   vez de cortar texto. */
const alturaFaixaRecolhida = () =>
	typeof window !== "undefined" && window.innerWidth <= 360 ? 192 : 168;

const COR_SITUACAO_FAIXA = {
	normal: "#177245",
	atencao: "#a85b06",
	alerta: "#bc4309",
	inundacao: "#b42318",
	"sem-leitura": "#5d6b60",
};

/* Cor da tendência: subindo pede atenção (âmbar), descendo alivia
   (verde-rio), estável confirma (verde); sem tendência declarada fica
   no tom de espera, sem fingir movimento. */
const COR_TENDENCIA_FAIXA = {
	subindo: "#a85b06",
	descendo: "#0b7a6b",
	estavel: "#177245",
	aguardando: "#8a6414",
	velha: "#8a6414",
	simulacao: "#8a6414",
};

const fmtBR = (valor, casas = 1) => {
	const n = numeroOuNull(valor);
	return n === null
		? null
		: n.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
};

function SecaoDetalhe({ titulo, children }) {
	return (
		<section className="mt-4">
			<span className="block w-6 h-[3px] bg-[#b98a2f] rounded-full" aria-hidden="true" />
			<h3 className="text-[14px] font-extrabold text-[#04303f] mt-1.5">{titulo}</h3>
			<div>{children}</div>
		</section>
	);
}

function LinhaDado({ rotulo, detalhe, valor, destaque = false, alerta = false }) {
	return (
		<div className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 border-t border-[#ddd3ba]/70 py-2 first:border-t-0">
			<div className="min-w-0">
				<span className={`text-[13px] block ${destaque ? "font-extrabold text-[#04303f]" : "font-semibold text-[#17251f]"}`}>
					{destaque && <span className="inline-block w-2 h-2 rounded-full bg-[#d8f651] border border-[#04303f] mr-1.5" aria-hidden="true" />}
					{rotulo}
				</span>
				{detalhe && <span className="text-[11.5px] leading-snug text-[#5d6b60] font-medium block mt-0.5">{detalhe}</span>}
			</div>
			<span className={`text-[15px] font-extrabold tabular-nums whitespace-nowrap shrink-0 ${alerta ? "text-[#b42318]" : "text-[#04303f]"}`}>
				{valor}
			</span>
		</div>
	);
}

function DadosExpandidosEstrela({ cotaAtual, cotaReal, ruas, emergencia }) {
	const [montante, setMontante] = useState(null);
	const [historico, setHistorico] = useState(null);

	// Montante/histórico só quando a área expandida abre (e fora de
	// emergência): nenhuma chamada pesada nova à ANA, os endpoints já
	// têm cache próprio no servidor.
	useEffect(() => {
		if (emergencia) return;
		const controle = new AbortController();
		const buscar = (url, aplicar) =>
			fetch(url, { signal: controle.signal })
				.then((r) => (r.ok ? r.json() : null))
				.then((d) => { if (d) aplicar(d); })
				.catch(() => {});
		buscar("/api/montante", setMontante);
		buscar("/api/historico", setHistorico);
		return () => controle.abort();
	}, [emergencia]);

	// Trechos bloqueados no nível atual, mesma regra do mapa: cota do
	// segmento na régua (mancha oficial ou DEM) <= nível.
	const trechosBloqueados = useMemo(() => {
		const nivel = numeroOuNull(cotaReal);
		if (nivel === null || !Array.isArray(ruas) || ruas.length === 0) return null;
		let total = 0;
		for (const rua of ruas) {
			let raw = rua?.coordenadas_json;
			if (typeof raw === "string") {
				try { raw = JSON.parse(raw); } catch { continue; }
			}
			const cotas =
				Array.isArray(raw) && raw.length > 0 && typeof raw[0] === "object" && !Array.isArray(raw[0]) && raw[0]?.coords
					? raw.map((seg) => resolverCotaSegmento(seg, rua?.cidade || "lajeado").cota)
					: [converterElevacaoDemParaRegua(rua?.cota_bloqueio ?? null)];
			for (const naRegua of cotas) {
				if (naRegua !== null && naRegua <= nivel) total += 1;
			}
		}
		return total;
	}, [ruas, cotaReal]);

	const nivel = numeroOuNull(cotaReal);
	const chuva24h = fmtBR(cotaAtual?.chuva_24h_mm, 1);
	const chuva48h = fmtBR(cotaAtual?.chuva_48h_mm, 1);
	const chuvaIntervalo = fmtBR(cotaAtual?.chuva_intervalo_mm, 1);
	const vazaoEstimada = numeroOuNull(cotaAtual?.vazao_estimada_m3s);
	const qualidadeOk = cotaAtual?.qualidade_ok;
	const atrasoMin = numeroOuNull(cotaAtual?.atraso_telemetria_min);
	const bateria = fmtBR(cotaAtual?.bateria_v, 1);
	const tempAgua = fmtBR(cotaAtual?.temperatura_agua_c, 1);
	const dataAtualizacao = parseDataLeitura(cotaAtual?.data_atualizacao);
	const horaAtualizacao = dataAtualizacao
		? dataAtualizacao.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })
		: null;

	const limiares = [
		{ rotulo: "Atenção", valor: LIMIARES_COTA.atencao, cor: "text-[#a85b06]" },
		{ rotulo: "Alerta", valor: LIMIARES_COTA.alerta, cor: "text-[#bc4309]" },
		{ rotulo: "Inundação", valor: LIMIARES_COTA.inundacao, cor: "text-[#b42318]" },
	];

	const estacoesMontante = (Array.isArray(montante?.estacoes) ? montante.estacoes : [])
		.filter((e) => !e?.erro && numeroOuNull(e?.nivel_m) !== null);
	const maiorChuvaMontante = estacoesMontante
		.filter((e) => numeroOuNull(e.chuva_24h_mm) !== null)
		.sort((a, b) => b.chuva_24h_mm - a.chuva_24h_mm)[0];
	const maiorVazaoMontante = estacoesMontante
		.filter((e) => numeroOuNull(e.vazao_m3s) !== null)
		.sort((a, b) => b.vazao_m3s - a.vazao_m3s)[0];

	const referenciaMaio24 = numeroOuNull(historico?.referencia_maio24?.pico_m) ?? LIMIARES_COTA.maio24;
	const mesesHistorico = (Array.isArray(historico?.meses) ? historico.meses : [])
		.filter((m) => numeroOuNull(m?.maxima_m) !== null)
		.sort((a, b) => String(a.ano_mes).localeCompare(String(b.ano_mes)));
	const mesRecente = mesesHistorico[mesesHistorico.length - 1];

	const proximoLimiar = nivel === null ? null : limiares.find((l) => nivel < l.valor) || null;
	const tecnicos = [
		["Código da estação", "86879300"],
		chuva48h ? ["Chuva nas últimas 48h", `${chuva48h} mm`] : null,
		chuvaIntervalo ? ["Chuva no último intervalo medido", `${chuvaIntervalo} mm`] : null,
		vazaoEstimada !== null
			? ["Quanta água passa por segundo (estimativa)", `${fmtBR(vazaoEstimada, vazaoEstimada >= 100 ? 0 : 1)} m³/s`]
			: ["Quanta água passa por segundo", nivel !== null && nivel > 34 ? "sem estimativa acima de 34 m" : nivel !== null && nivel < 14 ? "sem estimativa abaixo de 14 m" : "sem estimativa agora"],
		maiorVazaoMontante ? ["Maior vazão rio acima", `${maiorVazaoMontante.nome} (${maiorVazaoMontante.rio}) — ${fmtBR(maiorVazaoMontante.vazao_m3s, 0)} m³/s`] : null,
		estacoesMontante.length > 0 ? ["Estações rio acima respondendo", `${estacoesMontante.length}`] : null,
		bateria ? ["Bateria da estação", `${bateria} V`] : null,
		tempAgua ? ["Temperatura da água", `${tempAgua} °C`] : null,
		atrasoMin !== null ? ["Demora da leitura pra chegar aqui", `${fmtBR(atrasoMin, 0)} min`] : null,
		mesRecente ? ["Maior nível do último mês fechado pela ANA", `${fmtBR(mesRecente.maxima_m, 2)} m`] : null,
	].filter(Boolean);

	return (
		<div className="flex flex-col pt-1 animate-in fade-in duration-300">
			{/* Decisão primeiro, contexto depois, bastidor recolhido:
			    dado ausente some em vez de virar cartão vazio. */}
			<p className="text-[13px] font-extrabold text-[#04303f]">
				Medido em Porto de Estrela{" "}
				<span className="font-semibold text-[#5d6b60]">· estação oficial da ANA</span>
			</p>
			{qualidadeOk === false && (
				<p className="mt-2 text-[12px] font-bold text-[#a85b06] bg-[#fff7e0] border-[1.5px] border-[#a85b06] rounded-md px-2.5 py-1.5">
					A ANA marcou essa leitura pra conferir — trata com cautela.
				</p>
			)}

			<SecaoDetalhe titulo={emergencia ? "Quanto falta pra próxima cota" : "Quanto falta pra piorar"}>
				{nivel === null ? (
					<p className="text-[13px] font-semibold text-[#5d6b60] py-2">
						Sem leitura agora pra calcular — nenhum número inventado.
					</p>
				) : proximoLimiar ? (
					<p className="text-[17px] font-extrabold text-[#04303f] leading-snug py-1.5">
						Faltam {fmtBR(proximoLimiar.valor - nivel, 2)} m para a cota de {proximoLimiar.rotulo} ({fmtBR(proximoLimiar.valor, 0)} m)
					</p>
				) : (
					<p className="text-[17px] font-extrabold text-[#b42318] leading-snug py-1.5">
						Já passou da cota de Inundação (19 m).
					</p>
				)}
				{limiares.map((l) => (
					<LinhaDado
						key={l.rotulo}
						rotulo={`${l.rotulo} (${fmtBR(l.valor, 0)} m)`}
						valor={
							nivel === null ? "—"
							: nivel >= l.valor ? "já passou"
							: `faltam ${fmtBR(l.valor - nivel, 2)} m`
						}
						destaque={proximoLimiar?.rotulo === l.rotulo}
					/>
				))}
				<LinhaDado
					rotulo="Trechos de rua já na água"
					detalhe="Estimativa pelo mapa de altura; cada trecho pode errar até 1 m pra mais ou pra menos. Isso não garante a tua rua — busca teu endereço no mapa."
					valor={
						trechosBloqueados === null ? "sem leitura"
						: trechosBloqueados === 0 ? "nenhum"
						: `${trechosBloqueados}`
					}
					alerta={trechosBloqueados > 0}
				/>
			</SecaoDetalhe>

			{!emergencia && (chuva24h || maiorChuvaMontante) && (
				<SecaoDetalhe titulo="Chuva">
					{chuva24h && (
						<LinhaDado
							rotulo="Em Estrela, nas últimas 24h"
							detalhe="Medida na estação, não na tua rua."
							valor={`${chuva24h} mm`}
						/>
					)}
					{maiorChuvaMontante && (
						<LinhaDado
							rotulo="Rio acima, nas últimas 24h"
							detalhe={`A maior foi em ${maiorChuvaMontante.nome}, no rio ${maiorChuvaMontante.rio}. É o que já choveu lá em cima, não é previsão de quanto vai subir aqui.`}
							valor={`${fmtBR(maiorChuvaMontante.chuva_24h_mm, 1)} mm`}
						/>
					)}
				</SecaoDetalhe>
			)}

			{!emergencia && (
				<SecaoDetalhe titulo="Pra comparar">
					<LinhaDado
						rotulo="Maio de 2024 chegou a"
						detalhe={nivel !== null ? `${fmtBR(referenciaMaio24 - nivel, 1)} m acima do nível de agora.` : "Pico histórico da régua."}
						valor={`${fmtBR(referenciaMaio24, 2)} m`}
					/>
				</SecaoDetalhe>
			)}

			<details className="mt-4 border-t-[1.5px] border-[#ddd3ba] pt-2.5">
				<summary className="text-[13px] font-bold text-[#04303f] cursor-pointer py-1">
					Detalhes técnicos da estação
				</summary>
				<div className="pb-1">
					{tecnicos.map(([rotulo, valor]) => (
						<LinhaDado key={rotulo} rotulo={rotulo} valor={valor} />
					))}
				</div>
			</details>
		</div>
	);
}


const MetricsBottomSheet = ({
	cotaReal = null,
	cotaInundacao = LIMIARES_COTA.inundacao,
	cotaAlerta = LIMIARES_COTA.alerta,
	suaCota = 26.0,
	dadosRota = null,
	temperatura = "13°",
	cotaAtual = null,
	velocidade_cm_h = null,
	velocidade_formatada = null,
	onAbrirRotas,
	onAbrirClima,
	onAbrirAuth,
	// Novas Props do App.jsx
	cotaSimulada,
	setCotaSimulada,
	simulacaoAtiva = false,
	setSimulacaoAtiva,
	onVoltarAoNivelReal,
	isSimulando,
	setIsSimulando,
	textoOrigem,
	setTextoOrigem,
	textoDestino,
	setTextoDestino,
	pontoOrigem,
	setPontoOrigem,
	pontoDestino,
	setPontoDestino,
	setDadosRota,
	calculandoRota,
	setCalculandoRota,
	erroRota = null,
	abaAtiva,
	onLimparRota,
	usuario = null,
	localizacaoGPS = null,
	onCapturarGPS = null,
	obtendoGPS = false,
	ruas = [],
	alturaTopo = 120,
}) => {
	// Nasce recolhido na faixa da cota (alturaFaixaRecolhida); mid/max
	// são proporcionais à tela, calculados em getMidHeight/getMaxHeight.
	const [currentHeight, setCurrentHeight] = useState(alturaFaixaRecolhida);
	const [isDragging, setIsDragging] = useState(false);
	const [sugestoesOrigem, setSugestoesOrigem] = useState([]);
	const [sugestoesDestino, setSugestoesDestino] = useState([]);
	const [rotasSalvas, setRotasSalvas] = useState([]);
	const [salvandoRotaAtual, setSalvandoRotaAtual] = useState(false);
	const [rotaJaSalva, setRotaJaSalva] = useState(false);
	const [modalSalvarRotaAberto, setModalSalvarRotaAberto] = useState(false);
	const [nomeNovaRota, setNomeNovaRota] = useState("");
	const [rotaParaExcluir, setRotaParaExcluir] = useState(null);

	// Estado local do slider para resposta 60fps instantânea ao arrastar o dedo
	const [cotaLocalSlider, setCotaLocalSlider] = useState(cotaSimulada || 13.0);
	const [isTocandoAnimacao, setIsTocandoAnimacao] = useState(false);
	const debounceSimulacaoRef = useRef(null);
	const animacaoIntervalRef = useRef(null);
	const isDraggingSliderRef = useRef(false);

	const animacaoCotaRef = useRef(cotaSimulada || 13.0);

	// Sincroniza quando a cota externa muda por presets ou botões
	useEffect(() => {
		if (!isDraggingSliderRef.current) {
			setCotaLocalSlider(cotaSimulada);
			animacaoCotaRef.current = cotaSimulada;
		}
	}, [cotaSimulada]);

	// Atualiza imediatamente o display visual a 60 FPS e propaga ao mapa em baixa prioridade (startTransition)
	const handleSliderChange = useCallback((novoValor, imediato = false) => {
		const valNum = Math.min(40.0, Math.max(13.0, parseFloat(novoValor)));
		setCotaLocalSlider(valNum);
		animacaoCotaRef.current = valNum;

		if (debounceSimulacaoRef.current) {
			clearTimeout(debounceSimulacaoRef.current);
		}

		if (imediato) {
			startTransition(() => {
				setCotaSimulada(valNum);
			});
		} else {
			debounceSimulacaoRef.current = setTimeout(() => {
				startTransition(() => {
					setCotaSimulada(valNum);
				});
			}, 120);
		}
	}, [setCotaSimulada]);

	// Ao soltar o slider, força a atualização imediata no mapa
	const handleSliderRelease = useCallback(() => {
		isDraggingSliderRef.current = false;
		if (debounceSimulacaoRef.current) {
			clearTimeout(debounceSimulacaoRef.current);
		}
		startTransition(() => {
			setCotaSimulada(animacaoCotaRef.current);
		});
	}, [setCotaSimulada]);

	// Controle de reprodução contínua (Play / Pause automático) sem setState aninhado
	useEffect(() => {
		if (isTocandoAnimacao) {
			animacaoIntervalRef.current = setInterval(() => {
				const atual = animacaoCotaRef.current || 13.0;
				// A simulação sobe até o pico da pior enchente (maio/2024, 33,67 m)
				if (atual >= LIMIARES_COTA.maio24) {
					animacaoCotaRef.current = LIMIARES_COTA.maio24;
					setIsTocandoAnimacao(false);
					setCotaLocalSlider(LIMIARES_COTA.maio24);
					startTransition(() => setCotaSimulada(LIMIARES_COTA.maio24));
					return;
				}
				const proximo = Math.min(LIMIARES_COTA.maio24, Math.round((atual + 0.2) * 10) / 10);
				animacaoCotaRef.current = proximo;
				setCotaLocalSlider(proximo);
				startTransition(() => setCotaSimulada(proximo));
			}, 300);
		} else if (animacaoIntervalRef.current) {
			clearInterval(animacaoIntervalRef.current);
		}
		return () => {
			if (animacaoIntervalRef.current) clearInterval(animacaoIntervalRef.current);
		};
	}, [isTocandoAnimacao, setCotaSimulada]);

	// Pré-calcula as cotas dos locais monitorados uma única vez quando usuário/ruas mudarem
	const locaisMonitorados = useMemo(() => {
		const lista = [];
		if (usuario?.residencia) {
			lista.push({
				id: 'residencia-principal',
				tipo: 'residencia',
				nome: 'Residência Principal',
				nomeNotificacao: 'Sua Residência',
				endereco: usuario.residencia.endereco || 'Minha Casa',
				cota: Number(usuario.residencia.cota || 24.0),
			});
		}
		if (Array.isArray(usuario?.pontosInteresse)) {
			usuario.pontosInteresse.forEach((pt) => {
				let cotaRealista = Number(pt.cota);
				if (pt.coords && Array.isArray(pt.coords)) {
					const cotaGPS = estimarCotaTerreno(pt.coords[0], pt.coords[1], pt.endereco || pt.nome, ruas);
					if (cotaGPS && (isNaN(cotaRealista) || cotaRealista === 29.2 || cotaRealista === 24.0)) {
						cotaRealista = cotaGPS;
					}
				}
				lista.push({
					id: `pt-${pt.id}`,
					tipo: 'ponto',
					nome: pt.nome,
					nomeNotificacao: pt.nome,
					endereco: pt.endereco,
					cota: cotaRealista || 19.5,
				});
			});
		}
		return lista;
	}, [usuario, ruas]);

	// Haptic feedback leve em dispositivos móveis compatíveis
	const triggerHaptic = () => {
		try {
			if (typeof window !== "undefined" && "vibrate" in navigator) {
				navigator.vibrate(12);
			}
		} catch (_) {}
	};

	const startYRef = useRef(0);
	const startHeightRef = useRef(295);

	// Rastreamento para disparo de notificação push no celular:
	// memoriza quais patamares de cada local já foram alertados nesta sessão
	// para JAMAIS disparar notificações repetidas sobre o mesmo evento de inundação
	const patamaresAlertadosRef = useRef(new Set());

	useEffect(() => {
		if (!simulacaoAtiva || !cotaSimulada || locaisMonitorados.length === 0) return;

		// Encontra o local mais crítico atingido ou em alerta nos 4 patamares:
		// 1) ATINGIU: margem <= 0
		// 2) 0,5m: 0 < margem <= 0.5m
		// 3) 1,0m: 0.5 < margem <= 1.0m
		// 4) 2,0m: 1.0 < margem <= 2.0m
		for (const loc of locaisMonitorados) {
			const margem = Number((loc.cota - cotaSimulada).toFixed(1));

			let patamar = null;
			let titulo = '';
			let corpo = '';

			const nomeLocal = loc.nomeNotificacao || loc.nome;
			if (margem <= 0) {
				patamar = 'atingiu';
				titulo = `Simulação: ${nomeLocal} seria atingido`;
				corpo = `Isto é um teste do simulador a ${cotaSimulada.toFixed(1).replace(".", ",")} m. O nível real agora é ${cotaReal != null ? Number(cotaReal).toFixed(1).replace(".", ",") + " m" : "sem leitura"}.`;
			} else if (margem <= 0.5) {
				patamar = '0.5m';
				titulo = `Simulação: rio perto de ${nomeLocal}`;
				corpo = `Simulação: faltam cerca de ${margem.toFixed(1).replace(".", ",")} m para a cota estimada de ${nomeLocal}. Prepare-se para sair e acompanhe no mapa.`;
			} else if (margem <= 1.0) {
				patamar = '1.0m';
				titulo = `Simulação: rio subindo perto de ${nomeLocal}`;
				corpo = `Simulação: o rio estaria em ${cotaSimulada.toFixed(1).replace(".", ",")} m, a cerca de 1 m da cota estimada de ${nomeLocal}. Deixe uma rota de saída pronta.`;
			} else if (margem <= 2.0) {
				patamar = '2.0m';
				titulo = `Simulação: atenção em ${nomeLocal}`;
				corpo = `Simulação: o rio estaria em ${cotaSimulada.toFixed(1).replace(".", ",")} m, a cerca de 2 m da cota estimada de ${nomeLocal}. Acompanhe no mapa.`;
			}

			if (patamar) {
				const chave = `${loc.id}-${patamar}`;

				// Dispara a notificação APENAS UMA VEZ por patamar atingido para este local
				// Evita spam contínuo toda vez que a cota simulada varia 0.2m enquanto o local já está inundado
				if (!patamaresAlertadosRef.current.has(chave)) {
					patamaresAlertadosRef.current.add(chave);
					dispararAlertaLocal(titulo, corpo, `simulacao-${patamar}`);
				}
				break;
			}
		}
	}, [cotaSimulada, simulacaoAtiva, locaisMonitorados]);

	// Carrega rotas salvas do LocalStorage e Backend
	useEffect(() => {
		if (usuario?.email) {
			try {
				const salvasLocal = localStorage.getItem(`rotas_${usuario.email}`);
				if (salvasLocal) setRotasSalvas(JSON.parse(salvasLocal));
			} catch (_) {}

			fetch(`${API_BASE}/api/v1/rotas/listar/`, { headers: { Authorization: `Token ${localStorage.getItem("sentinela_token") || ""}` } })
				.then((r) => (r.ok ? r.json() : null))
				.then((d) => {
					if (d?.rotas && Array.isArray(d.rotas)) {
						setRotasSalvas(d.rotas);
						localStorage.setItem(`rotas_${usuario.email}`, JSON.stringify(d.rotas));
					}
				})
				.catch(() => {});
		}
	}, [usuario]);

	// Verifica se a rota atual em exibição já está nos favoritos
	useEffect(() => {
		if (!dadosRota || !textoOrigem || !textoDestino) {
			setRotaJaSalva(false);
			return;
		}
		const existe = rotasSalvas.some(
			(r) =>
				(r.origem_nome === textoOrigem && r.destino_nome === textoDestino) ||
				(r.origem_nome === textoDestino && r.destino_nome === textoOrigem)
		);
		setRotaJaSalva(existe);
	}, [dadosRota, textoOrigem, textoDestino, rotasSalvas]);

	const handleSalvarRotaFavorita = () => {
		if (!usuario) {
			// Rota é livre; conta serve para salvar e receber alertas push
			if (onAbrirAuth) onAbrirAuth();
			return;
		}
		if (!pontoOrigem || !pontoDestino || !dadosRota) return;
		const nomeSugerido = `${textoOrigem.split(',')[0].trim()} → ${textoDestino.split(',')[0].trim()}`;
		setNomeNovaRota(nomeSugerido);
		setModalSalvarRotaAberto(true);
	};

	const handleConfirmarSalvarRota = async (e) => {
		if (e) e.preventDefault();
		const apelido = (nomeNovaRota || "").trim();
		if (!apelido) return;

		setSalvandoRotaAtual(true);
		const novaRotaObj = {
			id: Date.now(),
			email: usuario.email,
			nome: apelido,
			origem_nome: textoOrigem,
			origem_coords: pontoOrigem,
			destino_nome: textoDestino,
			destino_coords: pontoDestino,
			distancia: dadosRota.distancia || "0",
			tempo: dadosRota.tempo ?? 0,
		};

		const atualizadas = [novaRotaObj, ...rotasSalvas.filter((r) => r.id !== novaRotaObj.id)];
		setRotasSalvas(atualizadas);
		localStorage.setItem(`rotas_${usuario.email}`, JSON.stringify(atualizadas));
		setRotaJaSalva(true);
		setModalSalvarRotaAberto(false);

		try {
			await fetch(`${API_BASE}/api/v1/rotas/salvar/`, {
				method: "POST",
				headers: { "Content-Type": "application/json", Authorization: `Token ${localStorage.getItem("sentinela_token") || ""}` },
				body: JSON.stringify(novaRotaObj),
			});
		} catch (_) {}
		setSalvandoRotaAtual(false);
	};

	const handleCarregarRotaSalva = (r) => {
		setTextoOrigem(r.origem_nome);
		setPontoOrigem(r.origem_coords);
		setTextoDestino(r.destino_nome);
		setPontoDestino(r.destino_coords);
		setSugestoesOrigem([]);
		setSugestoesDestino([]);
		// Dispara o cálculo automático da rota
		setTimeout(() => {
			window.dispatchEvent(new CustomEvent("trigger-gerar-rota"));
		}, 100);
	};

	const handleConfirmarExcluirRota = async () => {
		if (!rotaParaExcluir) return;
		const filtradas = rotasSalvas.filter((r) => r.id !== rotaParaExcluir.id);
		setRotasSalvas(filtradas);
		if (usuario?.email) {
			localStorage.setItem(`rotas_${usuario.email}`, JSON.stringify(filtradas));
		}
		try {
			await fetch(`${API_BASE}/api/v1/rotas/excluir/`, {
				method: "POST",
				headers: { "Content-Type": "application/json", Authorization: `Token ${localStorage.getItem("sentinela_token") || ""}` },
				body: JSON.stringify({ id: rotaParaExcluir.id, email: usuario.email }),
			});
		} catch (_) {}
		setRotaParaExcluir(null);
	};

	const handleBuscar = async (termo, setter) => {
		if (!termo || termo.trim().length < 2) {
			setter([]);
			return;
		}
		const res = await buscarDestinosCalibrados(termo);
		setter(res || []);
	};

	const nivelBanner = simulacaoAtiva && cotaSimulada !== null && cotaSimulada !== undefined
		? Number(cotaSimulada)
		: cotaReal;
	const isInundacao = nivelBanner !== null && nivelBanner !== undefined && nivelBanner >= cotaInundacao;
	// Contagem real de trechos bloqueados na malha calibrada neste
	// nível — nenhum número inventado quando não há dado.
	const qtdBloqueios = useMemo(() => {
		if (nivelBanner === null || nivelBanner === undefined || !Number.isFinite(Number(nivelBanner))) return 0;
		let total = 0;
		for (const rua of ruas || []) {
			let raw = rua.coordenadas_json;
			if (typeof raw === "string") {
				try { raw = JSON.parse(raw); } catch (e) { continue; }
			}
			if (!Array.isArray(raw)) continue;
			for (const seg of raw) {
				const cota = resolverCotaSegmento(seg, rua?.cidade || "lajeado").cota;
				if (cota !== null && cota - Number(nivelBanner) <= 0) total++;
			}
		}
		return total;
	}, [ruas, nivelBanner]);
	const temBloqueios = isInundacao && qtdBloqueios > 0;

	// Alturas proporcionais à tela (dvh via innerHeight), nunca fixas em px:
	// em celular baixo o painel encolhe e rola por dentro, sem cortar
	// conteúdo atrás da navegação. Reserva o topo empilhado (busca+selo,
	// ~150px) e a navegação inferior (--nc-nav-h, 64px).
	// Arquitetura mapa-protagonista (Vitrino + Letreiro): na aba Mapa o
	// painel nasce recolhido numa faixa única com a cota — o mapa fica
	// com a tela. Detalhe (régua, tendência, fonte, clima) só sob toque
	// ou arrasto. Rotas e Simular são gavetas de tarefa: abrem o
	// suficiente para a tarefa e devolvem o mapa ao fechar.
	const getMinHeight = alturaFaixaRecolhida;
	const tetoPainel = () => Math.max(getMinHeight(), window.innerHeight - alturaTopo - 84 - (temBloqueios ? 46 : 0));
	const getMaxHeight = () => {
		const vh = window.innerHeight;
		if (abaAtiva === "mapa") return Math.min(tetoPainel(), Math.round(vh * 0.66));
		return Math.max(getMidHeight(), tetoPainel());
	};
	const getMidHeight = () => {
		const vh = window.innerHeight;
		const teto = tetoPainel();
		if (abaAtiva === "rotas") return Math.min(teto, Math.max(340, Math.round(vh * (dadosRota ? 0.62 : 0.5))));
		if (abaAtiva === "simular") return Math.min(teto, Math.max(330, Math.round(vh * 0.54)));
		return getMinHeight();
	};

	// Ajusta a altura da barra suavemente ao trocar entre as abas ou gerar rota
	useEffect(() => {
		setCurrentHeight(getMidHeight());
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [abaAtiva, !!dadosRota]);

	useEffect(() => {
		setCurrentHeight((h) => Math.min(h, getMaxHeight()));
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [alturaTopo, temBloqueios]);

	const abrirGoogleMaps = () => {
		if (!pontoOrigem || !pontoDestino) return;
		if (!navegacaoExterna(dadosRota).permitida) return;
		// Navegação externa nunca mira ponto bloqueado: destino ilhado
		// vai até a parada seca; origem ilhada parte da âncora seca.
		// Até 8 waypoints da rota própria prendem o recálculo do Google
		// ao caminho desenhado (ele ainda pode desviar: o botão avisa).
		const origemFinal = dadosRota?.pontoInicioRota || pontoOrigem;
		const destinoFinal = dadosRota?.pontoParada || pontoDestino;
		const url = urlGoogleMaps(origemFinal, destinoFinal, dadosRota?.coordsCarro);
		if (url) window.open(url, "_blank");
	};

	// Início do arrasto com o dedo ou mouse
	const handleTouchStart = (e) => {
		const clientY = e.touches ? e.touches[0].clientY : e.clientY;
		startYRef.current = clientY;
		startHeightRef.current = currentHeight;
		setIsDragging(true);
	};

	// Movimento de arrasto em tempo real (acompanha o dedo)
	const handleTouchMove = (e) => {
		if (!isDragging) return;
		const clientY = e.touches ? e.touches[0].clientY : e.clientY;
		const deltaY = startYRef.current - clientY; // Arrastar para cima = delta positivo
		const newHeight = Math.min(
			Math.max(startHeightRef.current + deltaY, getMinHeight()),
			getMaxHeight(),
		);
		setCurrentHeight(newHeight);
	};

	// Fim do arrasto (Snap automático para o estado mais próximo)
	const handleTouchEnd = () => {
		if (!isDragging) return;
		setIsDragging(false);

		const minH = getMinHeight();
		const midH = getMidHeight();
		const maxH = getMaxHeight();

		// Calcula qual estado está mais próximo
		const distMin = Math.abs(currentHeight - minH);
		const distMid = Math.abs(currentHeight - midH);
		const distMax = Math.abs(currentHeight - maxH);

		if (distMax <= distMid && distMax <= distMin) {
			setCurrentHeight(maxH);
		} else if (distMin <= distMid) {
			setCurrentHeight(minH);
		} else {
			setCurrentHeight(midH);
		}
	};

	// Alterna com clique caso o usuário dê apenas um toque
	const toggleSnap = () => {
		const midH = getMidHeight();
		const maxH = getMaxHeight();
		const minH = getMinHeight();
		if (abaAtiva === "mapa") {
			setCurrentHeight(currentHeight > minH + 20 ? minH : maxH);
			return;
		}
		if (currentHeight >= maxH - 20) {
			setCurrentHeight(midH);
		} else if (currentHeight >= midH - 20) {
			setCurrentHeight(maxH);
		} else {
			setCurrentHeight(midH);
		}
	};

	// Desktop (>=1024px): painel vira coluna lateral fixa, sempre
	// expandida — sem faixa recolhida nem arrasto. Mobile intocado.
	const [ehDesktop, setEhDesktop] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches);
	useEffect(() => {
		const mq = window.matchMedia("(min-width: 1024px)");
		const aoMudar = (e) => setEhDesktop(e.matches);
		mq.addEventListener("change", aoMudar);
		return () => mq.removeEventListener("change", aoMudar);
	}, []);
	const isExpanded = ehDesktop ? true : abaAtiva === "mapa" ? currentHeight > getMinHeight() + 20 : currentHeight > getMidHeight() + 40;
	const isMinimized = ehDesktop ? false : currentHeight <= getMinHeight() + 20;

	return (
		<div className="pointer-events-none">
			{/* BANNER VERMELHO DE BLOQUEIOS (SE HOUVER) */}
			{temBloqueios && !isMinimized && (
				<div
					style={{
						zIndex: 1150,
						bottom: `calc(${currentHeight}px + var(--nc-nav-total))`,
						transition: isDragging
							? "none"
							: "bottom 0.25s cubic-bezier(0.16, 1, 0.3, 1)",
					}}
					onClick={onAbrirRotas}
					className="nc-banner-bloqueios fixed left-0 right-0 max-w-2xl mx-auto pointer-events-auto bg-[#b42318] text-white px-5 py-3 rounded-t-2xl border-t-[3px] border-[#b98a2f] flex items-center justify-between text-[13px] font-bold cursor-pointer">
					<span className="font-medium text-white tracking-wide">
						Trechos bloqueados neste nível
					</span>
					<span className="min-w-5 h-5 px-1.5 shrink-0 rounded-full bg-white text-[#b42318] flex items-center justify-center text-[11px] font-bold tabular-nums shadow-sm">
						{Number(qtdBloqueios).toLocaleString("pt-BR")}
					</span>
				</div>
			)}

			{/* GAVETA INFERIOR (BOTTOM SHEET COM DRAG CONTÍNUO) */}
			<div
				style={{
					zIndex: 1140,
					bottom: "var(--nc-nav-total)",
					height: `${currentHeight}px`,
					transition: isDragging
						? "none"
						: "height 0.3s cubic-bezier(0.2, 0.8, 0.2, 1)",
				}}
				className="nc-painel fixed left-0 right-0 px-5 pt-1 pb-3 pointer-events-auto select-none overflow-hidden flex flex-col max-w-2xl mx-auto">
				{/* ÁREA DE ARRASTO (HANDLE) */}
				<div
					onTouchStart={handleTouchStart}
					onTouchMove={handleTouchMove}
					onTouchEnd={handleTouchEnd}
					onMouseDown={handleTouchStart}
					onMouseMove={handleTouchMove}
					onMouseUp={handleTouchEnd}
					onClick={toggleSnap}
					role="button"
					aria-label={isExpanded ? "Recolher painel" : "Expandir painel"}
					className={`nc-painel-alca relative w-full flex items-center justify-center cursor-grab active:cursor-grabbing touch-none shrink-0 ${isMinimized ? "min-h-[14px] py-1" : "min-h-[38px] py-2"}`}>
					<div
						className={`w-12 h-1.5 rounded-full transition-all duration-300 ${isDragging ? "bg-[#0b7a6b] w-16" : "bg-[#ddd3ba] hover:bg-[#b98a2f]"}`}
					/>
					{isExpanded && (
						<span className="absolute right-0 flex items-center gap-1 text-xs font-bold text-[#04303f] bg-[#f6f1e3] border-[1.5px] border-[#04303f] rounded-lg pl-2.5 pr-2 py-1.5">
							Recolher <ChevronDown size={16} />
						</span>
					)}
				</div>

				{/* FAIXA DA COTA — única exibição do nível na tela do mapa.
				    Recolhida, leitura imediata: rótulo do número + Detalhes;
				    número + situação (o agora); linha de movimento com a
				    tendência em cm/h e a distância ao próximo limiar (para
				    onde vai); fonte e horário/idade (a confiança). Texto
				    puro de textoFaixaCota (services/cotas.js), testado por
				    estado. Toque/arrasto abre o detalhe. Clima é secundário. */}
				{isMinimized && (() => {
					const faixa = textoFaixaCota({ cotaReal, cotaAtual, simulacaoAtiva, cotaSimulada });
					const corSituacao = COR_SITUACAO_FAIXA[faixa.situacaoChave];
					const corTendencia = COR_TENDENCIA_FAIXA[faixa.tendenciaChave] || "#5d6b60";
					return (
						<button
							type="button"
							onClick={toggleSnap}
							aria-label={faixa.ariaLabel}
							className="w-full text-left flex-1 min-h-0 flex flex-col justify-between"
						>
							<span className="flex items-center justify-between gap-3">
								<span className={`text-[11.5px] font-bold leading-tight ${faixa.estado === "simulacao" ? "text-[#8a6414] border-b-2 border-[#b98a2f] pb-0.5" : "text-[#5d6b60]"}`}>
									{faixa.rotulo}
								</span>
								<span className="flex items-center gap-0.5 shrink-0 text-xs font-bold leading-none text-[#04303f] bg-[#f6f1e3] border-[1.5px] border-[#04303f] rounded-lg pl-2.5 pr-1.5 py-[3px]">
									Detalhes <ChevronUp size={15} />
								</span>
							</span>
							<span className="flex items-center gap-3 mt-1">
								<span className="text-[28px] font-extrabold text-[#04303f] leading-none tracking-[-0.03em] tabular-nums shrink-0 min-w-[72px]">
									{faixa.numero}
									{faixa.unidade && <span className="text-[15px] font-bold text-[#0b7a6b] ml-0.5">{faixa.unidade}</span>}
								</span>
								<span className="flex items-center gap-1.5 text-[13.5px] font-extrabold leading-tight" style={{ color: corSituacao }}>
									<span className="w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ background: corSituacao }} />
									{faixa.situacao}
									{faixa.velha && faixa.estado !== "simulacao" && (
										<span className="text-xs font-bold text-[#8a6414]">na última leitura</span>
									)}
								</span>
							</span>
							{faixa.tendencia ? (
								<span className="flex items-start gap-1.5 text-xs leading-snug tabular-nums mt-1 mb-1.5">
									<span className="shrink-0 mt-[1px]" style={{ color: corTendencia }} aria-hidden="true">
										{faixa.tendenciaChave !== "subindo" && faixa.tendenciaChave !== "descendo" ? (
											<IconeOndas size={15} />
										) : (
											<span className="block" style={faixa.tendenciaChave === "descendo" ? { transform: "scaleY(-1)" } : undefined}>
												<IconeTendencia size={15} />
											</span>
										)}
									</span>
									<span>
										<span className="font-extrabold" style={{ color: corTendencia }}>{faixa.tendencia}</span>
										<span className="font-semibold text-[#04303f]"> · {faixa.distancia}</span>
									</span>
								</span>
							) : (
								<span className="block text-xs font-semibold text-[#04303f] leading-snug mt-1 mb-1.5">
									{faixa.distancia}
								</span>
							)}
							<span className={`block pt-[5px] border-t border-[#ddd3ba] text-[10.5px] leading-snug tabular-nums ${faixa.velha ? "font-extrabold text-[#8a6414]" : "font-semibold text-[#5d6b60]"}`}>
								{faixa.fonte}
							</span>
						</button>
					);
				})()}

				{/* MÉTRICAS PRINCIPAIS (ESTILO NOVO LAYOUT) */}
				{!isMinimized && (
					<div className="flex-1 min-h-0 w-full min-w-0 max-w-full pr-1 pb-8 flex flex-col gap-y-2.5 pt-0.5 overflow-y-auto overflow-x-hidden overscroll-contain">
						{/* VISTA 1: MÉTRICAS (Aba Mapa) */}
						{abaAtiva === "mapa" && (
							<div className="flex flex-col gap-y-2 animate-in fade-in duration-300">
								<div className="flex items-center justify-between">
									<span className="text-xs font-bold text-[#0b7a6b]">sempre de olho na cota · Lajeado/Estrela</span>
									<button type="button" onClick={() => onAbrirClima && onAbrirClima()} className="flex items-center gap-1.5 text-[#04303f] font-extrabold bg-[#d8f651] border-[1.5px] border-[#04303f] px-2.5 py-1.5 rounded-[10px] text-sm tabular-nums" aria-label="Ver previsão do tempo">
										<CloudRain size={15} /> {temperatura}
									</button>
								</div>
								<div className="flex justify-between items-baseline">
									<div>
										<span className="text-[12px] font-bold text-[#5d6b60] block mb-0.5">Nível do Rio Taquari agora</span>
										<p className="text-[44px] min-[360px]:text-[56px] font-extrabold text-[#04303f] leading-[0.95] tracking-[-0.03em] tabular-nums whitespace-nowrap">
											{cotaReal !== null && cotaReal !== undefined ? Number(cotaReal).toFixed(2).replace(".", ",") : "—"} <span className="text-2xl font-bold text-[#0b7a6b]">m</span>
										</p>
									</div>
									<div
										className={`nc-situacao ${cotaReal === null || cotaReal === undefined ? "sem-leitura" : cotaReal >= LIMIARES_COTA.inundacao ? "inundacao" : cotaReal >= LIMIARES_COTA.alerta ? "alerta" : cotaReal >= LIMIARES_COTA.atencao ? "atencao" : "normal"}`}
									>
										{cotaReal === null || cotaReal === undefined ? "Sem leitura" : statusCota(cotaReal) === "Normal" ? "Nível Normal" : `Cota de ${statusCota(cotaReal)}`}
									</div>
								</div>

								{/* RÉGUA COLORIDA DO NÍVEL DO RIO ATÉ 40M COM PONTOS DE INTERESSE */}
								{(() => {
									const getPct = pctReguaNivel; // régua única 10–40 m (cotas.js)

									// Coleta a casa e todos os pontos de interesse monitorados pelo usuário
									const pontosMarcadores = [];
									if (usuario?.residencia?.cota) {
										pontosMarcadores.push({
											id: 'casa',
											nome: 'Minha Casa',
											icone: 'Casa',
											cota: Number(usuario.residencia.cota),
											cor: 'text-[#a85b06]',
											bg: 'bg-[#a85b06]',
										});
									}
									if (Array.isArray(usuario?.pontosInteresse)) {
										usuario.pontosInteresse.forEach((p) => {
											let cotaM = Number(p.cota);
											if (p.coords && Array.isArray(p.coords)) {
												const cotaGPS = estimarCotaTerreno(p.coords[0], p.coords[1], p.endereco || p.nome, ruas);
												if (cotaGPS && (isNaN(cotaM) || cotaM === 29.2 || cotaM === 24.0)) {
													cotaM = cotaGPS;
												}
											}
											if (cotaM) {
												pontosMarcadores.push({
													id: `pt-${p.id}`,
													nome: p.nome,
													icone: 'Ponto',
													cota: cotaM,
													cor: 'text-[#0b7a6b]',
													bg: 'bg-[#0b7a6b]',
												});
											}
										});
									}

									// Marcadores próximos (ex.: Ponto 33m e Casa 61m presa na
									// ponta) empilham em fileiras, nunca um sobre o outro.
									const fileiras = [];
									const marcadoresComFileira = [...pontosMarcadores]
										.sort((a, b) => getPct(a.cota) - getPct(b.cota))
										.map((m) => {
											const pct = getPct(m.cota);
											let fileira = fileiras.findIndex((ultimo) => pct - ultimo >= 32);
											if (fileira === -1) { fileiras.push(pct); fileira = fileiras.length - 1; }
											else fileiras[fileira] = pct;
											return { ...m, pct, fileira };
										});
									return (
										<div className={`relative w-full pb-1 ${pontosMarcadores.length ? (fileiras.length > 1 ? "pt-11" : "pt-5") : "pt-1"}`}>
											{/* PONTOS DE INTERESSE / CASA EM CIMA DA RÉGUA */}
											{marcadoresComFileira.map((m) => {
												const pct = m.pct;
												return (
													<div
														key={m.id}
														className="absolute -translate-x-1/2 flex flex-col items-center pointer-events-auto z-10 transition-all duration-300 group cursor-pointer"
														style={{ left: `clamp(42px, ${pct}%, calc(100% - 42px))`, top: `${m.fileira * 24}px` }}
														title={`${m.nome} (${m.cota.toFixed(1)}m)`}
													>
														<div className="flex items-center gap-0.5 bg-[#fffdf4] px-1.5 py-0.5 rounded-md border-[1.5px] border-[#04303f] text-[10px] font-bold text-[#04303f] whitespace-nowrap scale-90 sm:scale-100 mb-0.5">
															<span>{m.icone}</span>
															<span className="hidden sm:inline truncate max-w-[65px]">{m.nome}</span>
															<span className="text-[9px] text-[#5d6b60]">({m.cota.toFixed(0)}m)</span>
														</div>
														{/* Tracinho vertical conectando à barra */}
														<div className={`w-0.5 h-1.5 ${m.bg} opacity-70`}></div>
													</div>
												);
											})}

											{/* BARRA COLORIDA (10 m até 40 m, escala linear) */}
											<div className="nc-regua relative overflow-visible"><span className="seg-normal" /><span className="seg-atencao" /><span className="seg-alerta" /><span className="seg-inundacao" />
												{/* MARCA DE MAIO/2024 (33,67 m) na escala */}
												<div className="absolute top-0 bottom-0 w-[2.5px] bg-[#f6f1e3] z-10" style={{ left: `${getPct(LIMIARES_COTA.maio24)}%` }} title="Pico de maio/2024: 33,67 m" />
												{/* PIN DA COTA: só com leitura real, nunca inventado */}
											{cotaReal !== null && cotaReal !== undefined && (
												<div
													className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-5 h-5 bg-[#d8f651] border-[2.5px] border-[#04303f] rounded-full transition-all duration-500 z-20"
													style={{ left: `clamp(10px, ${getPct(cotaReal)}%, calc(100% - 10px))` }}
													title={`Nível do rio: ${Number(cotaReal).toFixed(2).replace(".", ",")} m`}
												/>
											)}
											</div>

											{/* MARCAS DE REFERÊNCIA INFERIORES */}
											<div className="relative w-full h-5 text-[11px] font-bold text-[#5d6b60] mt-1.5">
												<span className="absolute left-0">{REGUA_NIVEL.min} m</span>
												<span className="absolute -translate-x-1/2 text-[#a85b06]" style={{ left: `${getPct(LIMIARES_COTA.atencao)}%` }}>{LIMIARES_COTA.atencao}</span>
												<span className="absolute -translate-x-1/2 text-[#bc4309]" style={{ left: `${getPct(LIMIARES_COTA.alerta)}%` }}>{LIMIARES_COTA.alerta}</span>
												<span className="absolute -translate-x-1/2 text-[#b42318]" style={{ left: `${getPct(LIMIARES_COTA.inundacao)}%` }}>{LIMIARES_COTA.inundacao}</span>
												<span className="absolute -translate-x-1/2 text-[#b42318] whitespace-nowrap" style={{ left: `${getPct(LIMIARES_COTA.maio24)}%` }}>33,67</span>
												<span className="absolute right-0">{REGUA_NIVEL.max} m</span>
											</div>
											<p className="text-[11px] font-bold mt-0.5"><span className="text-[#a85b06]">15 Atenção</span><span className="text-[#5d6b60]"> · </span><span className="text-[#bc4309]">17 Alerta</span><span className="text-[#5d6b60]"> · </span><span className="text-[#b42318]">19 Inundação</span><span className="text-[#5d6b60] font-semibold"> · referência histórica maio/2024: 33,67 m</span></p>
										</div>
									);
								})()}

								{(() => {
									// Detecta explicitamente se a estação está offline ou se os dados estão defasados
									const isOffline = cotaAtual?.estacao_offline || 
										(cotaAtual?.minutos_atras && cotaAtual.minutos_atras > 120) ||
										(cotaAtual?.velocidade_formatada && /sem leitura/i.test(cotaAtual.velocidade_formatada)) ||
										(cotaAtual?.fonte && cotaAtual.fonte.includes("contingencia"));

									const velNum = velocidade_cm_h !== null && velocidade_cm_h !== undefined
										? Number(velocidade_cm_h)
										: (cotaAtual?.velocidade_cm_h !== undefined ? Number(cotaAtual.velocidade_cm_h) : 0);
									
									// Proteção de sanidade física: no Rio Taquari em Lajeado fora de pico de enchente (nível < 18m),
									// taxas acima de 25 cm/h são anomalias de telemetria/divisor temporal incorreto.
									const isVelocidadeAnomala = Math.abs(velNum) > 25.0 && cotaReal < 18.0;

									let velTxt = "";
									let badgeColor = "";

									if (isOffline || isVelocidadeAnomala) {
										const horasAtras = cotaAtual?.minutos_atras ? Math.round(cotaAtual.minutos_atras / 60) : null;
										velTxt = cotaAtual?.nivel
											? (horasAtras && horasAtras > 1
												? `Última leitura há ${horasAtras}h`
												: "Última leitura (desatualizada)")
											: "Sinal da estação instável";
										badgeColor = "bg-[#fff7e0] text-[#a85b06] border-[#a85b06]";
									} else {
										velTxt = velocidade_formatada || cotaAtual?.velocidade_formatada || (
											velNum > 0
												? `Subindo a ${velNum.toFixed(1).replace('.', ',')} cm/h`
												: velNum < 0
													? `Descendo a ${Math.abs(velNum).toFixed(1).replace('.', ',')} cm/h`
													: "Estável"
										);
										const isSubindo = velNum > 0;
										const isDescendo = velNum < 0;
										badgeColor = isSubindo
											? "bg-[#fff7e0] text-[#a85b06] border-[#a85b06]"
											: isDescendo
												? "bg-[#f6f1e3] text-[#0b7a6b] border border-[#0b7a6b]"
												: "bg-[#e6f4ea] text-[#177245] border-[#177245]";
									}

									return (
										<div className="flex flex-col gap-1.5 pt-0.5">
											<div className="grid grid-cols-2 gap-4 items-center">
												<div className="flex items-center gap-1.5 flex-wrap">
													<span className="text-xs text-[#5d6b60] font-medium">
														Tendência:
													</span>
													<span className={`px-2.5 py-1 text-[11px] font-extrabold rounded-md border-[1.5px] transition-colors ${badgeColor}`}>
														{velTxt}
													</span>
												</div>
												<div className="flex items-center justify-end gap-2">
													<span className="text-sm text-[#5d6b60] font-medium">
														Ruas bloqueadas
													</span>
													<span
														className={`text-lg font-bold ${dadosRota?.bloqueada ? "text-[#b42318]" : "text-[#04303f]"}`}>
														{dadosRota?.pontosBloqueio?.length || 0}
													</span>
												</div>
											</div>
											<p className="text-[10px] text-[#5d6b60] font-medium">
												{textoFonteHorario(cotaAtual)}
											</p>
											{(isOffline || isVelocidadeAnomala) && (
												<div className="text-[11px] font-semibold text-[#a85b06] bg-[#fff7e0] rounded-md px-2 py-1 border-[1.5px] border-[#a85b06] flex items-center gap-1">
													
													<span>Aguardando próxima transmissão da estação oficial de Estrela/Lajeado.</span>
												</div>
											)}
										</div>
									);
								})()}

								{/* ÁREA EXPANDIDA: DADOS DA ESTAÇÃO DE ESTRELA */}
								{isExpanded && (
									<DadosExpandidosEstrela
										cotaAtual={cotaAtual}
										cotaReal={cotaReal}
										ruas={ruas}
										emergencia={cotaReal !== null && cotaReal !== undefined && cotaReal >= LIMIARES_COTA.alerta}
									/>
								)}
							</div>
						)}

						{/* VISTA 2: SIMULAÇÃO (Aba Simular) */}
						{abaAtiva === "simular" && (
							<div className="flex flex-col gap-y-3.5 animate-in fade-in duration-300">
								{/* CARD DO NÍVEL COM STATUS DINÂMICO E BOTÃO PLAY/PAUSE */}
								<div className="flex justify-between items-center bg-[#fffdf4] border border-[#ddd3ba]/90 p-3 rounded-2xl shadow-xs">
									<div className="flex items-center gap-2.5">
										<button
											type="button"
											onClick={() => {
												triggerHaptic();
												setIsTocandoAnimacao(!isTocandoAnimacao);
											}}
											className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold transition shadow-xs active:scale-90 ${
												isTocandoAnimacao
													? "bg-[#a85b06] text-white animate-pulse"
													: "bg-[#0b7a6b] hover:bg-[#04303f] text-white"
											}`}
											title={isTocandoAnimacao ? "Pausar simulação" : "Reproduzir simulação contínua do rio"}
										>
											{isTocandoAnimacao ? <Pause size={16} fill="white" /> : <Play size={16} fill="white" className="ml-0.5" />}
										</button>
										<div>
											<div className="flex items-center gap-1.5">
												<span className="text-[10px] font-bold tracking-wider uppercase text-[#5d6b60]">
													Simulação de Nível
												</span>
												{isTocandoAnimacao && (
													<span className="inline-flex items-center px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-[#f6f1e3] text-[#a85b06] animate-pulse">
														● Auto
													</span>
												)}
											</div>
											<p className="text-[11px] text-[#5d6b60] font-medium">
												{cotaLocalSlider >= LIMIARES_COTA.maio24
													? "Pico de maio/2024 ou acima"
													: cotaLocalSlider >= 24.0
													? "Cheia severa, bairros atingidos"
													: cotaLocalSlider >= LIMIARES_COTA.inundacao
													? "Cota de inundação, ruas alagando"
													: cotaLocalSlider >= LIMIARES_COTA.alerta
													? "Cota de Alerta"
													: cotaLocalSlider >= LIMIARES_COTA.atencao
													? "Cota de Atenção"
													: "Nível normal, dentro da calha"}
											</p>
										</div>
									</div>

									<div className="text-right shrink-0">
										<span className={`text-base min-[360px]:text-lg font-black px-2.5 min-[360px]:px-3 py-1 rounded-xl border shadow-xs tabular-nums whitespace-nowrap transition-colors ${
											cotaLocalSlider >= LIMIARES_COTA.maio24
												? "bg-[#f3e8e4] text-[#7c2d12] border-[#7c2d12]"
												: cotaLocalSlider >= 24.0
												? "bg-[#f6f1e3] text-[#b42318] border-[#ddd3ba]"
												: cotaLocalSlider >= LIMIARES_COTA.atencao
												? "bg-[#f6f1e3] text-[#a85b06] border-[#ddd3ba]"
												: "bg-white text-[#04303f] border-[#ddd3ba]"
										}`}>
											{Number(cotaLocalSlider !== undefined ? cotaLocalSlider : cotaSimulada).toFixed(2).replace(".", ",")} m
										</span>
									</div>
								</div>

								{/* BARRA DE SIMULAÇÃO ERGONÔMICA COM ÁREA DE TOQUE 48PX E GRADIENTE DE RISCO */}
								<div 
									className="flex flex-col gap-1.5 px-0.5"
									onTouchStart={(e) => e.stopPropagation()}
									onTouchMove={(e) => e.stopPropagation()}
									onMouseDown={(e) => e.stopPropagation()}
								>
									{/* Trilho Interativo com Pontos Marcadores (Casa e Cheia Histórica) */}
									<div className="relative w-full py-2">
										{/* Marcadores sobre a barra */}
										{(() => {
											const minRange = 13.0;
											const maxRange = 40.0;
											const calcPct = (c) => Math.min(Math.max(((c - minRange) / (maxRange - minRange)) * 100, 0), 100);

											const casaCota = usuario?.residencia?.cota ? Number(usuario.residencia.cota) : null;
											const pctCasa = casaCota ? calcPct(casaCota) : null;
											const pctInundacao = calcPct(LIMIARES_COTA.inundacao);
											const pctHistorico = calcPct(LIMIARES_COTA.maio24);

											return (
												<>
													{/* Pin da Cota de Inundação 19m (SGB) */}
													<div 
														className="absolute -top-3.5 -translate-x-1/2 flex flex-col items-center pointer-events-none z-10"
														style={{ left: `clamp(18px, ${pctInundacao}%, calc(100% - 18px))` }}
													>
														<span className="text-[9px] font-black text-[#a85b06] bg-[#f6f1e3] px-1 py-0.2 rounded border border-[#ddd3ba] shadow-xs">
															19m
														</span>
														<div className="w-0.5 h-2 bg-[#a85b06]" />
													</div>

													{/* Pin de Maio/24 33,67m */}
													<div 
														className="absolute -top-3.5 -translate-x-1/2 flex flex-col items-center pointer-events-none z-10"
														style={{ left: `clamp(26px, ${pctHistorico}%, calc(100% - 26px))` }}
													>
														<span className="text-[9px] font-black text-[#b42318] bg-[#f6f1e3] px-1 py-0.2 rounded border border-[#ddd3ba] shadow-xs">
															33,67m
														</span>
														<div className="w-0.5 h-2 bg-[#b42318]" />
													</div>

													{/* Pin da Casa do Usuário (se cadastrada) */}
													{pctCasa !== null && (
														<div 
															className="absolute -top-4 -translate-x-1/2 flex flex-col items-center pointer-events-none z-20"
															style={{ left: `clamp(24px, ${pctCasa}%, calc(100% - 24px))` }}
															title={`Sua Casa: ${casaCota.toFixed(1)}m`}
														>
															<span className="text-xs filter drop-shadow-sm animate-bounce">
														Casa
															</span>
															<div className="w-0.5 h-1.5 bg-[#0b7a6b]" />
														</div>
													)}
												</>
											);
										})()}

										{/* Controles de Toque e Input Range com Altura Ampliada */}
										<div className="relative flex items-center h-10">
											<input
												type="range"
												min="13.0"
												max="40.0"
												step="0.2"
												value={cotaLocalSlider !== undefined ? cotaLocalSlider : cotaSimulada}
												onPointerDown={() => {
													isDraggingSliderRef.current = true;
													if (isTocandoAnimacao) setIsTocandoAnimacao(false);
												}}
												onPointerUp={handleSliderRelease}
												onTouchStart={(e) => {
													e.stopPropagation();
													isDraggingSliderRef.current = true;
													if (isTocandoAnimacao) setIsTocandoAnimacao(false);
												}}
												onTouchEnd={(e) => {
													e.stopPropagation();
													handleSliderRelease();
												}}
												onTouchCancel={handleSliderRelease}
												onInput={(e) => {
													handleSliderChange(e.target.value, false);
												}}
												onChange={(e) => {
													handleSliderChange(e.target.value, false);
												}}
												style={{
													background: `linear-gradient(to right, #177245 0%, #177245 7.4%, #a85b06 7.5%, #a85b06 14.8%, #bc4309 14.9%, #bc4309 22.2%, #7c2d12 22.3%, #7c2d12 100%)`
												}}
												className="w-full h-3 rounded-full appearance-none cursor-pointer accent-[#04303f] shadow-inner touch-pan-x"
											/>
										</div>
									</div>

									{/* Botões de Precisão +/- 0.2m e Presets Rápidos */}
									<div className="grid grid-cols-3 gap-1.5 pt-0.5">
										<button
											type="button"
											onClick={() => {
												triggerHaptic();
												if (isTocandoAnimacao) setIsTocandoAnimacao(false);
												const novo = Math.max(13.0, Math.round(((cotaLocalSlider !== undefined ? cotaLocalSlider : cotaSimulada) - 0.2) * 10) / 10);
												handleSliderChange(novo, true);
											}}
											className="order-1 min-h-[44px] px-2 rounded-xl bg-[#f6f1e3] hover:bg-[#ddd3ba] active:scale-95 text-[#17251f] font-bold flex items-center justify-center gap-1 border border-[#ddd3ba] transition shadow-xs text-xs"
											title="Diminuir 0,2 metros"
										>
											<Minus size={14} strokeWidth={2.5} />
											<span className="text-[11px] font-semibold">0,2 m</span>
										</button>

										<div className="contents">
											<button
												onClick={() => {
													triggerHaptic();
													patamaresAlertadosRef.current.clear();
													if (isTocandoAnimacao) setIsTocandoAnimacao(false);
													if (debounceSimulacaoRef.current) clearTimeout(debounceSimulacaoRef.current);
													setCotaLocalSlider(cotaReal);
													animacaoCotaRef.current = cotaReal;
													if (onVoltarAoNivelReal) onVoltarAoNivelReal();
												}}
												className={`order-2 px-1 py-1.5 min-h-[44px] rounded-lg text-[11px] font-bold border transition active:scale-95 flex flex-col items-center justify-center leading-tight text-center ${
													Math.abs((cotaLocalSlider || cotaSimulada) - cotaReal) < 0.2
														? "bg-[#04303f] text-white border-[#04303f] shadow-xs"
														: "bg-white text-[#17251f] border-[#ddd3ba] hover:bg-[#fffdf4]"
												}`}>
												<span>Nível real</span><span>{cotaReal !== null && cotaReal !== undefined ? `${Number(cotaReal).toFixed(1).replace(".", ",")} m` : "—"}</span>
											</button>
											<button
												onClick={() => {
													triggerHaptic();
													if (isTocandoAnimacao) setIsTocandoAnimacao(false);
													handleSliderChange(LIMIARES_COTA.atencao, true);
												}}
												className={`order-4 px-1 py-1.5 min-h-[44px] rounded-lg text-[11px] font-bold border transition active:scale-95 flex flex-col items-center justify-center leading-tight text-center ${
													Math.abs((cotaLocalSlider || cotaSimulada) - LIMIARES_COTA.atencao) < 0.2
														? "bg-[#a85b06] text-white border-[#a85b06] shadow-xs"
														: "bg-white text-[#a85b06] border-[#ddd3ba] hover:bg-[#f6f1e3]"
												}`}>
												<span>Atenção</span><span>15 m</span>
											</button>
											<button
												onClick={() => {
													triggerHaptic();
													if (isTocandoAnimacao) setIsTocandoAnimacao(false);
													handleSliderChange(LIMIARES_COTA.alerta, true);
												}}
												className={`order-5 px-1 py-1.5 min-h-[44px] rounded-lg text-[11px] font-bold border transition active:scale-95 flex flex-col items-center justify-center leading-tight text-center ${
													Math.abs((cotaLocalSlider || cotaSimulada) - LIMIARES_COTA.alerta) < 0.2
														? "bg-[#a85b06] text-white border-[#a85b06] shadow-xs"
														: "bg-white text-[#a85b06] border-[#ddd3ba] hover:bg-[#f6f1e3]"
												}`}>
												<span>Alerta</span><span>17 m</span>
											</button>
											<button
												onClick={() => {
													triggerHaptic();
													if (isTocandoAnimacao) setIsTocandoAnimacao(false);
													handleSliderChange(LIMIARES_COTA.maio24, true);
												}}
												className={`order-6 px-1 py-1.5 min-h-[44px] rounded-lg text-[11px] font-bold border transition active:scale-95 flex flex-col items-center justify-center leading-tight text-center ${
													Math.abs((cotaLocalSlider || cotaSimulada) - LIMIARES_COTA.maio24) < 0.2
														? "bg-[#b42318] text-white border-[#b42318] shadow-xs"
														: "bg-white text-[#b42318] border-[#ddd3ba] hover:bg-[#f6f1e3]"
												}`}>
												<span>Mai/24</span><span>33,67 m</span>
											</button>
										</div>

										<button
											type="button"
											onClick={() => {
												triggerHaptic();
												if (isTocandoAnimacao) setIsTocandoAnimacao(false);
												const novo = Math.min(40.0, Math.round(((cotaLocalSlider !== undefined ? cotaLocalSlider : cotaSimulada) + 0.2) * 10) / 10);
												handleSliderChange(novo, true);
											}}
											className="order-3 min-h-[44px] px-2 rounded-xl bg-[#f6f1e3] hover:bg-[#ddd3ba] active:scale-95 text-[#17251f] font-bold flex items-center justify-center gap-1 border border-[#ddd3ba] transition shadow-xs text-xs"
											title="Aumentar 0,2 metros"
										>
											<Plus size={14} strokeWidth={2.5} />
											<span className="text-[11px] font-semibold">0,2 m</span>
										</button>
									</div>
								</div>

								{/* MONITORAMENTO DE IMPACTO EM TEMPO REAL NOS LOCAIS DO USUÁRIO */}
								{(() => {
									if (locaisMonitorados.length === 0) {
										return (
											<div className="p-3 bg-[#fffdf4] border border-[#ddd3ba] rounded-2xl text-xs text-[#5d6b60] text-center space-y-2">
												<p>Cadastre sua casa ou pontos de interesse para acompanhar o nível simulado. Com conta e notificações permitidas, o alerta avisa quando o rio mudar de situação.</p>
												{!usuario && onAbrirAuth && (
													<button
														type="button"
														onClick={onAbrirAuth}
														className="bg-[#04303f] hover:bg-[#17251f] text-white font-semibold py-1.5 px-3 rounded-lg text-[11px] transition active:scale-95"
													>
														Criar conta
													</button>
												)}
											</div>
										);
									}

									const cotaDisplay = cotaLocalSlider !== undefined ? cotaLocalSlider : cotaSimulada;

									return (
										<div className="space-y-2">
											<div className="flex items-center justify-between">
												<span className="text-[10px] font-semibold uppercase tracking-wider text-[#5d6b60]">
													Seus lugares neste nível ({locaisMonitorados.length})
												</span>
											</div>
											<div className="space-y-1.5 max-h-40 overflow-y-auto overflow-x-hidden pr-1">
												{locaisMonitorados.map((loc) => {
													const margem = Number((loc.cota - cotaDisplay).toFixed(1));
													const isInundado = margem <= 0;
													const isAlerta = margem > 0 && margem <= 1.5;

													return (
														<div
															key={loc.id}
															className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 transition ${
																isInundado
																	? "bg-[#f6f1e3] border-[#ddd3ba] text-[#b42318]"
																	: isAlerta
																	? "bg-[#f6f1e3] border-[#ddd3ba] text-[#a85b06]"
																	: "bg-[#f6f1e3]/70 border-[#ddd3ba]/80 text-[#177245]"
															}`}
														>
															<div className="min-w-0 flex-1">
																<div className="flex items-center gap-1.5 font-semibold text-xs">
																	<span className="font-extrabold text-[#0b7a6b]">{loc.tipo === 'residencia' ? 'Casa' : 'Ponto'}</span>
																	<span className="truncate">{loc.nome}</span>
																	<span className="text-[10px] text-[#5d6b60] font-normal">
																		({loc.cota.toFixed(1)}m)
																	</span>
																</div>
																<p className="text-[10px] text-[#5d6b60] truncate mt-0.5">
																	{loc.endereco}
																</p>
															</div>

															<div className="text-right shrink-0">
																<span
																	className={`inline-block px-2 py-0.5 rounded-md font-bold text-[10px] ${
																		isInundado
																			? "bg-[#b42318] text-white"
																			: isAlerta
																			? "bg-[#a85b06] text-white"
																			: "bg-[#177245] text-white"
																	}`}
																>
																	{isInundado
																		? `Submerso por ${Math.abs(margem)}m`
																		: isAlerta
																		? `Atenção: +${margem}m`
																		: `Folga estimada de +${margem} m`}
																</span>
															</div>
														</div>
													);
												})}
											</div>
										</div>
									);
								})()}

								{/* Disparador de Alerta Push e Ativação de Notificações */}
								<div className="pt-1 border-t border-[#f6f1e3] flex items-center gap-2">
									<button
										type="button"
										onClick={async () => {
											if (!usuario) {
												// Alerta push é o benefício do cadastro
												if (onAbrirAuth) onAbrirAuth();
												return;
											}
											const perm = await solicitarPermissaoNotificacao();
											if (perm === "granted") {
												// Registra a assinatura no servidor para o celular receber alertas com app fechado
												const registro = await registrarWebPushServerSide(usuario);
										if (!registro.ok) {
												const motivo = motivoAuthAposFalhaPush(registro);
												if (motivo && onAbrirAuth) { onAbrirAuth(motivo); return; }
												alert(registro.mensagem);
												return;
											}

												const primeiroLocal = usuario?.residencia?.endereco
													? `sua casa (${usuario.residencia.endereco})`
													: "seus locais cadastrados";

												await dispararAlertaLocal(
													`Teste de notificação do Na Cota — não é alerta do rio`,
													true
														? `Notificação de teste enviada para este aparelho. Os alertas automáticos estão ativos aqui.`
														: `Alertas ativos no navegador para ${primeiroLocal}.`,
													"teste-usuario"
												);
											} else {
												alert(mensagemPermissao(perm));
											}
										}}
										className="w-full py-2.5 px-3 bg-[#04303f] hover:bg-[#17251f] text-white rounded-xl text-xs font-semibold transition flex items-center justify-center gap-2 active:scale-98 shadow-sm"
									>
										<BellRing size={14} className="text-[#a85b06] animate-pulse" />
										<span>Ativar alertas no celular</span>
									</button>
								</div>
							</div>
						)}

						{/* VISTA 3: ROTAS (Aba Rotas) */}
						{abaAtiva === "rotas" && (
							<div className="flex flex-col gap-y-3 animate-in fade-in duration-300 pb-16">
								<div className="flex items-center justify-between">
									<h3 className="font-semibold text-[#04303f] text-sm">
										Rota pelo mapa de cotas
									</h3>
									<span className="text-[11px] text-[#8a958c]">desvia de trecho bloqueado</span>
								</div>

								{simulacaoAtiva && cotaSimulada !== null && cotaSimulada !== undefined && (
									<div className="w-full bg-[#f6f1e3] border border-[#ddd3ba] text-[#a85b06] rounded-xl px-3 py-2 text-[11px] font-medium flex items-center justify-between gap-2">
										<span>
											<strong>Simulação ativa:</strong> a rota será calculada com o nível simulado de{" "}
											<strong>{Number(cotaSimulada).toFixed(2).replace(".", ",")} m</strong>
											{cotaReal !== null && cotaReal !== undefined
												? ` (nível real: ${Number(cotaReal).toFixed(2).replace(".", ",")} m)`
												: ""}
											.
										</span>
										<button
											type="button"
											onClick={onVoltarAoNivelReal}
											className="shrink-0 bg-white border border-[#ddd3ba] text-[#a85b06] font-semibold px-2 py-1 rounded-lg active:scale-95 transition"
										>
											Voltar ao nível real
										</button>
									</div>
								)}

								{!usuario && (
									<button
										type="button"
										onClick={onAbrirAuth}
										className="w-full text-left bg-[#f6f1e3] hover:bg-[#f6f1e3] border border-[#ddd3ba] text-[#a85b06] rounded-xl px-3 py-2 text-[11px] font-medium transition active:scale-[0.99]"
									>
										Consulta e rota são livres, sem cadastro. Conta serve para salvar endereços e ativar alertas no celular.
									</button>
								)}

								{/* ATALHOS RÁPIDOS: MINHA CASA */}
								{usuario?.residencia && (
									<div className="flex gap-2">
										<button
											type="button"
											onClick={() => {
												const c = usuario.residencia.coords || (usuario.residencia.lat && usuario.residencia.lon ? [usuario.residencia.lat, usuario.residencia.lon] : null);
												if (c) setPontoOrigem(c);
												setTextoOrigem(`Minha Casa (${usuario.residencia.endereco || ''})`);
												setSugestoesOrigem([]);
											}}
											className="flex-1 bg-[#fffdf4] hover:bg-[#f6f1e3] border border-[#ddd3ba] text-[#17251f] text-xs font-medium py-1.5 px-2 rounded-xl flex items-center justify-center gap-1.5 transition active:scale-95">
											<span>Partir de Casa</span>
										</button>
										<button
											type="button"
											onClick={() => {
												const c = usuario.residencia.coords || (usuario.residencia.lat && usuario.residencia.lon ? [usuario.residencia.lat, usuario.residencia.lon] : null);
												if (c) setPontoDestino(c);
												setTextoDestino(`Minha Casa (${usuario.residencia.endereco || ''})`);
												setSugestoesDestino([]);
											}}
											className="flex-1 bg-[#fffdf4] hover:bg-[#f6f1e3] border border-[#ddd3ba] text-[#17251f] text-xs font-medium py-1.5 px-2 rounded-xl flex items-center justify-center gap-1.5 transition active:scale-95">
											<span>Ir para Casa</span>
										</button>
									</div>
								)}

								{/* ROTAS FREQUENTES SALVAS */}
								{rotasSalvas?.length > 0 && (
									<div className="space-y-1">
										<div className="flex items-center justify-between">
											<span className="text-[10px] text-[#8a958c] font-semibold uppercase tracking-wider flex items-center gap-1">
												<Star size={11} className="text-[#b98a2f] fill-[#a85b06]" />
												Rotas Frequentes
											</span>
										</div>
										<div className="flex items-center gap-1.5 w-full min-w-0 max-w-full overflow-x-auto overflow-y-hidden pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
											{rotasSalvas.map((r) => (
												<div
													key={r.id}
													className="flex items-center bg-[#fffdf4] border border-[#ddd3ba] text-[#17251f] rounded-xl px-2.5 py-1 text-xs whitespace-nowrap hover:bg-[#f6f1e3] transition shrink-0 gap-1.5"
												>
													<button
														type="button"
														onClick={() => handleCarregarRotaSalva(r)}
														className="flex items-center gap-1 font-medium text-left"
														title={`${r.origem_nome} → ${r.destino_nome}`}
													>
														<span>{r.nome}</span>
													</button>
													<button
														type="button"
														onClick={(e) => {
															e.stopPropagation();
															setRotaParaExcluir(r);
														}}
														className="text-[#8a958c] hover:text-[#b42318] p-0.5 rounded transition"
														title="Remover dos favoritos"
													>
														<Trash2 size={11} />
													</button>
												</div>
											))}
										</div>
									</div>
								)}

								{/* ATALHOS DE PONTOS DE INTERESSE SALVOS */}
								{usuario?.pontosInteresse?.length > 0 && (
									<div className="flex items-center gap-1.5 w-full min-w-0 max-w-full overflow-x-auto overflow-y-hidden pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
										<span className="text-[10px] text-[#8a958c] font-semibold whitespace-nowrap">Meus Pontos:</span>
										{usuario.pontosInteresse.map((pt) => (
											<button
												key={pt.id}
												type="button"
												onClick={() => {
													if (!pontoOrigem) {
														setTextoOrigem(pt.nome);
														if (pt.coords) setPontoOrigem(pt.coords);
														setSugestoesOrigem([]);
													} else {
														setTextoDestino(pt.nome);
														if (pt.coords) setPontoDestino(pt.coords);
														setSugestoesDestino([]);
													}
												}}
												className="bg-[#fffdf4] border border-[#ddd3ba] text-[#17251f] text-[11px] font-medium px-2.5 py-0.5 rounded-full whitespace-nowrap hover:bg-[#f6f1e3] transition active:scale-95">
												{pt.nome}
											</button>
										))}
									</div>
								)}

								<div className="space-y-2.5">
									{/* PARTIDA (A) */}
									<div className="relative">
										<div className="flex items-center justify-between mb-1">
											<label className="text-[10px] font-semibold text-[#5d6b60] uppercase tracking-wider flex items-center gap-1.5">
												<span className="w-2 h-2 rounded-full bg-[#177245] inline-block"></span> Partida
											</label>
											<div className="flex items-center gap-1.5">
												<button
													type="button"
													onClick={() => {
														if (onCapturarGPS) {
															onCapturarGPS((coords) => {
																setPontoOrigem(coords);
																setTextoOrigem("Minha Localização Atual (GPS)");
																setSugestoesOrigem([]);
															});
														}
													}}
													disabled={obtendoGPS}
													className="text-[11px] text-[#5d6b60] hover:text-[#04303f] bg-[#f6f1e3] hover:bg-[#ddd3ba] font-medium px-2 py-0.5 rounded-lg transition active:scale-95 flex items-center gap-1"
												>
													<span>Usar GPS</span>
												</button>
												{pontoOrigem && (
													<Check size={13} className="text-[#177245] shrink-0" />
												)}
											</div>
										</div>
										<input
											type="text"
											value={textoOrigem}
											onChange={(e) => {
												setTextoOrigem(e.target.value);
												setPontoOrigem(null);
												handleBuscar(e.target.value, setSugestoesOrigem);
											}}
											onKeyDown={(e) => {
												if (e.key === "Enter" && sugestoesOrigem.length > 0) {
													e.preventDefault();
													setPontoOrigem(sugestoesOrigem[0].coords);
													setTextoOrigem(sugestoesOrigem[0].nome);
													setSugestoesOrigem([]);
												}
											}}
											placeholder="De onde você sai?"
											className="w-full text-xs p-2.5 bg-[#fffdf4] border border-[#ddd3ba] rounded-xl focus:bg-white focus:border-[#04303f] outline-none transition"
										/>

										{/* AUTOCOMPLETE PARTIDA */}
										{sugestoesOrigem.length > 0 && (
											<div className="absolute left-0 right-0 top-full mt-1 bg-[#fffdf4] border-[1.5px] border-[#04303f] rounded-xl shadow-[4px_4px_0_rgba(4,48,63,.45)] z-50 divide-y divide-[#f6f1e3] max-h-40 overflow-y-auto">
												{sugestoesOrigem.map((s, idx) => (
													<div
														key={idx}
														onClick={() => {
															setPontoOrigem(s.coords);
															setTextoOrigem(s.nome);
															setSugestoesOrigem([]);
														}}
														className="text-xs p-2.5 hover:bg-[#fffdf4] cursor-pointer flex items-center gap-2">
														<div className="min-w-0 flex-1">
															<p className="font-semibold text-[#04303f] truncate">{s.nome}</p>
															<p className="text-[10px] text-[#5d6b60] truncate">{s.detalhe}</p>
														</div>
													</div>
												))}
											</div>
										)}
									</div>

									{/* DESTINO (B) */}
									<div className="relative">
										<div className="flex items-center justify-between mb-1">
											<label className="text-[10px] font-semibold text-[#5d6b60] uppercase tracking-wider flex items-center gap-1.5">
												<span className="w-2 h-2 rounded-full bg-[#04303f] inline-block"></span> Destino
											</label>
											<div className="flex items-center gap-1.5">
												<button
													type="button"
													onClick={() => {
														if (onCapturarGPS) {
															onCapturarGPS((coords) => {
																setPontoDestino(coords);
																setTextoDestino("Minha Localização Atual (GPS)");
																setSugestoesDestino([]);
															});
														}
													}}
													disabled={obtendoGPS}
													className="text-[11px] text-[#5d6b60] hover:text-[#04303f] bg-[#f6f1e3] hover:bg-[#ddd3ba] font-medium px-2 py-0.5 rounded-lg transition active:scale-95 flex items-center gap-1"
												>
													<span>Usar GPS</span>
												</button>
												{pontoDestino && (
													<Check size={13} className="text-[#177245] shrink-0" />
												)}
											</div>
										</div>
										<input
											type="text"
											value={textoDestino}
											onChange={(e) => {
												setTextoDestino(e.target.value);
												setPontoDestino(null);
												handleBuscar(e.target.value, setSugestoesDestino);
											}}
											onKeyDown={(e) => {
												if (e.key === "Enter" && sugestoesDestino.length > 0) {
													e.preventDefault();
													setPontoDestino(sugestoesDestino[0].coords);
													setTextoDestino(sugestoesDestino[0].nome);
													setSugestoesDestino([]);
												}
											}}
											placeholder="Para onde você vai?"
											className="w-full text-xs p-2.5 bg-[#fffdf4] border border-[#ddd3ba] rounded-xl focus:bg-white focus:border-[#04303f] outline-none transition"
										/>

										{/* AUTOCOMPLETE DESTINO */}
										{sugestoesDestino.length > 0 && (
											<div className="absolute left-0 right-0 bottom-full mb-1 bg-[#fffdf4] border-[1.5px] border-[#04303f] rounded-xl shadow-[4px_4px_0_rgba(4,48,63,.45)] z-50 divide-y divide-[#f6f1e3] max-h-40 overflow-y-auto">
												{sugestoesDestino.map((s, idx) => (
													<div
														key={idx}
														onClick={() => {
															setPontoDestino(s.coords);
															setTextoDestino(s.nome);
															setSugestoesDestino([]);
														}}
														className="text-xs p-2.5 hover:bg-[#fffdf4] cursor-pointer flex items-center gap-2">
														<div className="min-w-0 flex-1">
															<p className="font-semibold text-[#04303f] truncate">{s.nome}</p>
															<p className="text-[10px] text-[#5d6b60] truncate">{s.detalhe}</p>
														</div>
													</div>
												))}
											</div>
										)}
									</div>

									<button
										disabled={calculandoRota || !pontoOrigem || !pontoDestino}
										className={`w-full py-2.5 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 transition ${
											calculandoRota || !pontoOrigem || !pontoDestino
												? "bg-[#f6f1e3] text-[#8a958c] cursor-not-allowed"
												: "bg-[#04303f] hover:bg-[#17251f] text-white active:scale-98 shadow-sm"
										}`}
										onClick={() => {
											window.dispatchEvent(new CustomEvent("trigger-gerar-rota"));
										}}>
										{calculandoRota
											? "Calculando rota..."
											: "Calcular rota"}
									</button>
									{!calculandoRota && (!pontoOrigem || !pontoDestino) && (
										<p className="text-[11px] text-[#5d6b60] text-center">
											Selecione a origem e o destino nas sugestões da busca para habilitar o cálculo.
										</p>
									)}
									{erroRota && (
										<p className="text-[11px] font-medium text-[#b42318] bg-[#f6f1e3] border border-[#ddd3ba] rounded-xl px-3 py-2 text-center">
											{erroRota}
										</p>
									)}
								</div>

								{dadosRota && (
									<div className="p-3.5 bg-[#fffdf4] rounded-2xl border border-[#ddd3ba] text-xs space-y-2.5 mt-2">
										<div className="flex justify-between items-start">
											<div className="space-y-0.5">
												{dadosRota.nivelUsado !== null && dadosRota.nivelUsado !== undefined && (
													<p className="text-[#5d6b60] font-medium">
														{dadosRota.simulacao ? "Nível simulado" : "Nível do rio"}:{" "}
														<span className="font-bold text-[#04303f]">
															{Number(dadosRota.nivelUsado).toFixed(2).replace(".", ",")} m
														</span>
													</p>
												)}
												<p className="text-[#5d6b60] font-medium">
													Distância: <span className="font-bold text-[#04303f]">{dadosRota.distancia} km</span>
												</p>
												<p className="text-[#5d6b60] font-medium">
													Tempo estimado: <span className="font-bold text-[#04303f]">{dadosRota.tempo} min</span>
												</p>
											</div>
											<button
												type="button"
												onClick={() => {
													if (onLimparRota) onLimparRota();
												}}
												className="flex items-center gap-1 text-[11px] text-[#5d6b60] hover:text-[#b42318] px-2 py-1 rounded-lg transition"
												title="Apagar rota do mapa"
											>
												<Trash2 size={12} />
												<span>Limpar</span>
											</button>
										</div>
										<div
											className={`p-2.5 rounded-xl text-center text-xs border bg-[#f6f1e3] border-[#ddd3ba] ${
												// Verde só rota segura verificada na malha, sem acesso
												// fora de cobertura nem trecho classe C (itens 2 e 6).
												nivelApresentacaoRota(dadosRota) === "segura"
													? "text-[#177245]"
													: nivelApresentacaoRota(dadosRota) === "bloqueio"
														? "text-[#b42318]"
														: "text-[#a85b06]"
											}`}>
										<div className="space-y-1">
											<div className="font-bold flex items-center justify-center gap-1">
												
												<span>{rotuloApresentacaoRota(dadosRota, rotuloRota(dadosRota))}</span>
											</div>
											{dadosRota.pontoAncoraSegura && dadosRota.distanciaRestanteMetros > 0 && (
												<p className="text-[11px] leading-tight">
													Ponto seco{dadosRota.pontoAncoraSegura.nomeRua ? <> em <strong>{dadosRota.pontoAncoraSegura.nomeRua}</strong></> : ""}
													{dadosRota.pontoAncoraSegura.cota !== null && dadosRota.pontoAncoraSegura.cota !== undefined ? <> (cota estimada {String(dadosRota.pontoAncoraSegura.cota).replace(".", ",")} m)</> : ""}
													{" "}— restam <strong>{dadosRota.distanciaRestanteMetros} m em linha reta</strong> até o destino, trecho não transitável com segurança neste nível.
												</p>
											)}
											{(dadosRota.avisos || []).map((aviso, idx) => (
												<p key={idx} className="text-[11px] leading-tight">{aviso}</p>
											))}
											{notasApresentacaoRota(dadosRota).map((nota, idx) => (
												<p key={`nota-${idx}`} className="text-[11px] leading-tight">{nota}</p>
											))}
										</div>
									</div>

										{/* NAVEGAÇÃO EXTERNA: o Google sempre recalcula; botão
										    avisa sempre e some quando a rota cruza bloqueio. */}
										{navegacaoExterna(dadosRota).permitida ? (
											<div className="flex gap-2 pt-1">
												<button
													type="button"
													onClick={abrirGoogleMaps}
													className="w-full bg-white hover:bg-[#f6f1e3] border border-[#ddd3ba] text-[#17251f] font-semibold py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition">
													<Navigation size={13} className="text-[#5d6b60]" />
													<span>{navegacaoExterna(dadosRota).rotulo}</span>
												</button>
											</div>
										) : navegacaoExterna(dadosRota).motivo ? (
											<p className="text-[11px] leading-tight text-[#a85b06] text-center pt-1">
												{navegacaoExterna(dadosRota).motivo}
											</p>
										) : null}

										{/* BOTÃO SALVAR ROTA FREQUENTE */}
										<button
											type="button"
											onClick={handleSalvarRotaFavorita}
											disabled={salvandoRotaAtual || rotaJaSalva}
											className={`w-full py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition active:scale-95 border ${
												rotaJaSalva
													? "bg-[#f6f1e3] text-[#17251f] border-[#ddd3ba]"
													: "bg-white hover:bg-[#fffdf4] text-[#17251f] border-[#ddd3ba] shadow-sm"
											}`}
										>
											{rotaJaSalva ? (
												<>
													<Check size={14} className="text-[#177245] stroke-[2.5]" />
													<span>Salva nas Rotas Frequentes</span>
												</>
											) : (
												<>
													<Star size={14} className="text-[#b98a2f] fill-[#a85b06]" />
													<span>{usuario ? "Salvar como rota frequente" : "Criar conta para salvar a rota"}</span>
												</>
											)}
										</button>
									</div>
								)}
							</div>
						)}
					</div>
				)}

				{/* ESPAÇOS DE MONETIZAÇÃO QUANDO A GAVETA FOR EXPANDIDA (DESATIVADO TEMPORARIAMENTE) */}
				{/*
				{isExpanded && (
					<div className="mt-4 pt-3 border-t border-[#f6f1e3] overflow-y-auto overflow-x-hidden space-y-3 pb-6">
						<BannerPatrocinador
							titulo="Apoiador Oficial da Prevenção"
							nome="Sicredi Integração RS/MG"
							descricao="Apoiando iniciativas de prevenção, reconstrução e monitoramento no Vale do Taquari."
							link="https://www.sicredi.com.br"
							iniciais="SI"
							corLogo="bg-[#177245]"
						/>

						<GoogleAdBlock
							client="ca-pub-XXXXXXXXXXXXXXXX"
							slot="1234567890"
							format="auto"
						/>
					</div>
				)}
				*/}
			</div>

			{/* MODAL PERSONALIZADO (SEM CARA DE IA / BROWSER PROMPT) PARA SALVAR ROTA FREQUENTE */}
			{modalSalvarRotaAberto && (
				<div
					style={{ zIndex: 4000 }}
					className="fixed inset-0 bg-[#04303f]/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200 pointer-events-auto"
				>
					<div className="bg-white w-full max-w-sm rounded-2xl p-5 shadow-2xl border border-[#f6f1e3] animate-in zoom-in-95 duration-150">
						<div className="flex items-center justify-between pb-3 border-b border-[#f6f1e3] mb-3">
							<div className="flex items-center gap-2 text-[#04303f] font-semibold text-sm">
								<Star size={16} className="text-[#b98a2f] fill-[#a85b06]" />
								<span>Salvar Rota Frequente</span>
							</div>
							<button
								type="button"
								onClick={() => setModalSalvarRotaAberto(false)}
								className="text-[#8a958c] hover:text-[#5d6b60] p-1 rounded-lg hover:bg-[#f6f1e3] transition"
							>
								<X size={16} />
							</button>
						</div>

						<form onSubmit={handleConfirmarSalvarRota} className="space-y-3">
							<div>
								<label className="text-[11px] font-medium text-[#5d6b60] block mb-1">
									Nome ou identificador da rota
								</label>
								<input
									type="text"
									autoFocus
									value={nomeNovaRota}
									onChange={(e) => setNomeNovaRota(e.target.value)}
									placeholder="Ex: Minha Casa → Trabalho"
									className="w-full bg-[#fffdf4] border border-[#ddd3ba] rounded-xl px-3 py-2 text-xs font-medium text-[#04303f] outline-none focus:border-[#8a958c] focus:bg-white transition"
								/>
							</div>

							<div className="p-2.5 bg-[#fffdf4] rounded-xl border border-[#f6f1e3] text-[11px] text-[#5d6b60] space-y-1">
								<p className="truncate"><span className="font-semibold text-[#17251f]">Partida:</span> {textoOrigem}</p>
								<p className="truncate"><span className="font-semibold text-[#17251f]">Destino:</span> {textoDestino}</p>
							</div>

							<div className="flex gap-2 pt-1">
								<button
									type="button"
									onClick={() => setModalSalvarRotaAberto(false)}
									className="flex-1 bg-white hover:bg-[#f6f1e3] border border-[#ddd3ba] text-[#17251f] font-medium py-2 rounded-xl text-xs transition"
								>
									Cancelar
								</button>
								<button
									type="submit"
									disabled={salvandoRotaAtual || !nomeNovaRota.trim()}
									className="flex-1 bg-[#04303f] hover:bg-[#17251f] disabled:bg-[#ddd3ba] disabled:text-[#8a958c] text-white font-semibold py-2 rounded-xl text-xs active:scale-95 transition shadow-sm"
								>
									{salvandoRotaAtual ? "Salvando..." : "Salvar Rota"}
								</button>
							</div>
						</form>
					</div>
				</div>
			)}

			{/* MODAL DE CONFIRMAÇÃO DE EXCLUSÃO DE ROTA SALVA */}
			{rotaParaExcluir && (
				<div
					style={{ zIndex: 4000 }}
					className="fixed inset-0 bg-[#04303f]/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200 pointer-events-auto"
				>
					<div className="bg-white w-full max-w-sm rounded-2xl p-5 shadow-2xl border border-[#f6f1e3] text-center space-y-3">
						<div className="w-10 h-10 rounded-full bg-[#f6f1e3] text-[#b42318] flex items-center justify-center mx-auto">
							<Trash2 size={18} />
						</div>
						<div>
							<h4 className="font-semibold text-[#04303f] text-sm">Remover Rota Frequente?</h4>
							<p className="text-xs text-[#5d6b60] mt-1">
								Deseja remover <strong>"{rotaParaExcluir.nome}"</strong> da sua lista de favoritos?
							</p>
						</div>
						<div className="flex gap-2 pt-1">
							<button
								type="button"
								onClick={() => setRotaParaExcluir(null)}
								className="flex-1 bg-white hover:bg-[#f6f1e3] border border-[#ddd3ba] text-[#17251f] font-medium py-2 rounded-xl text-xs transition"
							>
								Cancelar
							</button>
							<button
								type="button"
								onClick={handleConfirmarExcluirRota}
								className="flex-1 bg-[#b42318] hover:bg-[#b42318] text-white font-semibold py-2 rounded-xl text-xs active:scale-95 transition shadow-sm"
							>
								Remover
							</button>
						</div>
					</div>
				</div>
			)}
		</div>
	);
};

export default MetricsBottomSheet;
