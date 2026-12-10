import React, { useState, useRef, useEffect, useCallback, useMemo, startTransition } from "react";
import { CloudRain, MoreHorizontal, Trash2, Bookmark, Star, Check, Navigation, X, Plus, Minus, Bell, BellRing, Play, Pause, RotateCcw, ChevronDown } from "lucide-react";
import BannerPatrocinador from "./BannerPatrocinador";
import GoogleAdBlock from "./GoogleAdBlock";
import { buscarDestinosCalibrados, estimarCotaTerreno } from "../../services/locaisLajeado";
import { API_BASE } from "../../services/config";
import { dispararAlertaLocal, solicitarPermissaoNotificacao, registrarWebPushServerSide, mensagemPermissao } from "../../services/notificationService";
import { LIMIARES_COTA, converterElevacaoDemParaRegua, parseDataLeitura, statusCota, textoFonteHorario } from "../../services/cotas";
import { rotuloRota } from "../../services/roteador";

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

const fmtBR = (valor, casas = 1) => {
	const n = numeroOuNull(valor);
	return n === null
		? null
		: n.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
};

function CartaoDado({ titulo, valor, detalhe }) {
	return (
		<div className="bg-slate-50 border border-slate-200/80 rounded-2xl px-3 py-2.5">
			<span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">{titulo}</span>
			<span className="text-base font-extrabold text-slate-900 block leading-tight mt-0.5">{valor}</span>
			{detalhe && <span className="text-[11px] text-slate-500 font-medium block mt-0.5">{detalhe}</span>}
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
	// segmento convertida para a régua <= nível. Estimativa ±1,0 m (DEM).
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
					? raw.map((seg) => seg?.cota ?? null)
					: [rua?.cota_bloqueio ?? null];
			for (const cota of cotas) {
				const naRegua = converterElevacaoDemParaRegua(cota);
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
		{ rotulo: "Atenção", valor: LIMIARES_COTA.atencao, cor: "text-yellow-700" },
		{ rotulo: "Alerta", valor: LIMIARES_COTA.alerta, cor: "text-orange-700" },
		{ rotulo: "Inundação", valor: LIMIARES_COTA.inundacao, cor: "text-red-700" },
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

	return (
		<div className="flex flex-col gap-y-3 pt-1 animate-in fade-in duration-300">
			<span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
				Estação Porto de Estrela (86879300)
			</span>

			{/* DISTÂNCIA AOS LIMIARES + TRECHOS BLOQUEADOS (FICAM NA EMERGÊNCIA) */}
			<div className="grid grid-cols-2 gap-2.5">
				<div className="bg-slate-50 border border-slate-200/80 rounded-2xl px-3 py-2.5">
					<span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
						Distância aos limiares
					</span>
					<ul className="mt-1 space-y-0.5">
						{limiares.map((l) => (
							<li key={l.rotulo} className="text-[12px] font-semibold text-slate-700 flex justify-between gap-2">
								<span className={l.cor}>{fmtBR(l.valor, 0)} m {l.rotulo}</span>
								<span className="tabular-nums">
									{nivel === null
										? "—"
										: nivel >= l.valor
											? "atingido"
											: `faltam ${fmtBR(l.valor - nivel, 2)} m`}
								</span>
							</li>
						))}
					</ul>
				</div>
				<CartaoDado
					titulo="Trechos bloqueados"
					valor={trechosBloqueados === null ? "sem dado" : `${trechosBloqueados}`}
					detalhe="no nível atual, estimativa ±1,0 m por trecho"
				/>
			</div>

			{!emergencia && (
				<>
					{/* CHUVA E VAZÃO NA ESTAÇÃO */}
					<div className="grid grid-cols-2 gap-2.5">
						<CartaoDado
							titulo="Chuva 24h na estação"
							valor={chuva24h ? `${chuva24h} mm` : "sem dado"}
							detalhe={[
								chuva48h ? `48h: ${chuva48h} mm` : null,
								chuvaIntervalo ? `último intervalo: ${chuvaIntervalo} mm` : null,
							].filter(Boolean).join(" • ") || null}
						/>
						{vazaoEstimada !== null ? (
							<CartaoDado
								titulo="Vazão estimada"
								valor={`${fmtBR(vazaoEstimada, vazaoEstimada >= 100 ? 0 : 1)} m³/s`}
								detalhe="estimativa pela curva de descarga da estação"
							/>
						) : (
							<CartaoDado
								titulo="Vazão estimada"
								valor="—"
								detalhe={
									nivel !== null && nivel > 34
										? "fora da faixa da curva de descarga (14–34 m); sem extrapolar"
										: "disponível a partir de 14 m pela curva de descarga"
								}
							/>
						)}
					</div>

					{/* QUALIDADE, ATUALIZAÇÃO E SAÚDE DA ESTAÇÃO */}
					<div className="grid grid-cols-2 gap-2.5">
						<CartaoDado
							titulo="Qualidade da leitura"
							valor={
								qualidadeOk === true ? "OK"
								: qualidadeOk === false ? "Sinalizada pela ANA"
								: "sem dado"
							}
							detalhe={[
								horaAtualizacao ? `atualizado às ${horaAtualizacao}` : null,
								atrasoMin !== null ? `atraso da telemetria: ${fmtBR(atrasoMin, 0)} min` : null,
							].filter(Boolean).join(" • ") || null}
						/>
						<CartaoDado
							titulo="Saúde da estação"
							valor={bateria ? `Bateria ${bateria} V` : "sem dado"}
							detalhe={tempAgua ? `temperatura da água: ${tempAgua} °C` : null}
						/>
					</div>

					{/* RESUMO A MONTANTE */}
					{estacoesMontante.length > 0 && (
						<div className="bg-blue-50/60 border border-blue-100 rounded-2xl px-3 py-2.5">
							<span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 block">
								O que vem descendo
							</span>
							<ul className="mt-1 space-y-0.5 text-[12px] font-semibold text-slate-700">
								{maiorChuvaMontante && (
									<li>
										Maior chuva 24h: {maiorChuvaMontante.nome} ({maiorChuvaMontante.rio}) — {fmtBR(maiorChuvaMontante.chuva_24h_mm, 1)} mm
									</li>
								)}
								{maiorVazaoMontante && (
									<li>
										Maior vazão: {maiorVazaoMontante.nome} ({maiorVazaoMontante.rio}) — {fmtBR(maiorVazaoMontante.vazao_m3s, 0)} m³/s
									</li>
								)}
								<li className="text-slate-500 font-medium">
									{estacoesMontante.length} estações a montante respondendo; painel completo na página inicial. Não é previsão.
								</li>
							</ul>
						</div>
					)}

					{/* REFERÊNCIA HISTÓRICA */}
					<div className="grid grid-cols-2 gap-2.5">
						<CartaoDado
							titulo="Referência maio/2024"
							valor={`${fmtBR(referenciaMaio24, 2)} m`}
							detalhe={
								nivel !== null
									? `${fmtBR(referenciaMaio24 - nivel, 2)} m acima do nível atual`
									: "pico histórico da régua"
							}
						/>
						{mesRecente && (
							<CartaoDado
								titulo="Máxima do mês consolidado"
								valor={`${fmtBR(mesRecente.maxima_m, 2)} m`}
								detalhe={`${mesRecente.ano_mes} (histórico fecha com atraso)`}
							/>
						)}
					</div>
				</>
			)}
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
}) => {
	// Alturas em pixels: min = 60px, mid = 295px (exibe cota, barra e tendência com folga), max = 85vh (calculado dinamicamente)
	const [currentHeight, setCurrentHeight] = useState(295);
	const [isDragging, setIsDragging] = useState(false);
	const [sugestoesOrigem, setSugestoesOrigem] = useState([]);
	const [sugestoesDestino, setSugestoesDestino] = useState([]);
	const [rotasSalvas, setRotasSalvas] = useState([]);
	const [salvandoRotaAtual, setSalvandoRotaAtual] = useState(false);
	const [rotaJaSalva, setRotaJaSalva] = useState(false);
	const [modalSalvarRotaAberto, setModalSalvarRotaAberto] = useState(false);
	const [nomeNovaRota, setNomeNovaRota] = useState("");
	const [rotaParaExcluir, setRotaParaExcluir] = useState(null);
	const [feedbackAlertas, setFeedbackAlertas] = useState(null); // { tipo: "ok"|"erro", texto }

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
		const valNum = Math.min(36.0, Math.max(13.0, parseFloat(novoValor)));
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
				if (atual >= 32.0) {
					animacaoCotaRef.current = 32.0;
					setIsTocandoAnimacao(false);
					setCotaLocalSlider(32.0);
					startTransition(() => setCotaSimulada(32.0));
					return;
				}
				const proximo = Math.round((atual + 0.2) * 10) / 10;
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
				titulo = `🚨 ALERTA MÁXIMO: ${nomeLocal} Atingido!`;
				corpo = `A cota do Rio Taquari (${cotaSimulada.toFixed(1)}m) superou a altitude do local (${loc.cota.toFixed(1)}m). Início de inundação!`;
			} else if (margem <= 0.5) {
				patamar = '0.5m';
				titulo = `🚨 PERIGO IMINENTE: Rio a apenas ${margem}m de ${nomeLocal}!`;
				corpo = `Faltam apenas ${margem}m (50cm) para atingir a cota (${loc.cota.toFixed(1)}m). Prepare desocupação preventiva.`;
			} else if (margem <= 1.0) {
				patamar = '1.0m';
				titulo = `⚠️ ALERTA GRAVE: Rio a ${margem}m de ${nomeLocal}!`;
				corpo = `Nível do rio em ${cotaSimulada.toFixed(1)}m está a 1 metro da cota (${loc.cota.toFixed(1)}m). Mantenha rotas de fuga preparadas.`;
			} else if (margem <= 2.0) {
				patamar = '2.0m';
				titulo = `⚠️ AVISO DE ATENÇÃO: Rio a ${margem}m de ${nomeLocal}`;
				corpo = `O Rio Taquari atingiu ${cotaSimulada.toFixed(1)}m e está a cerca de 2 metros da altitude do local (${loc.cota.toFixed(1)}m).`;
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
		const nomeSugerido = `${textoOrigem.split(',')[0].trim()} ➔ ${textoDestino.split(',')[0].trim()}`;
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
				const cota = converterElevacaoDemParaRegua(seg?.cota ?? null);
				if (cota !== null && cota - Number(nivelBanner) <= 0) total++;
			}
		}
		return total;
	}, [ruas, nivelBanner]);
	const temBloqueios = isInundacao && qtdBloqueios > 0;

	// Expandido nunca sobe para baixo da barra de busca (top-3 + ~52px):
	// reserva busca + respiro no topo e a navegação inferior (bottom-14).
	const getMaxHeight = () =>
		Math.max(getMidHeight(), Math.min(Math.round(window.innerHeight * 0.82), window.innerHeight - 140));
	const getMidHeight = () => {
		if (abaAtiva === "rotas") return dadosRota ? 620 : 460;
		if (abaAtiva === "simular") return 320;
		// Recolhido precisa caber nível + régua + tendência + fonte sem rolagem
		return Math.min(352, Math.max(312, Math.round(window.innerHeight * 0.48)));
	};
	const getMinHeight = () => 60;

	// Ajusta a altura da barra suavemente ao trocar entre as abas ou gerar rota
	useEffect(() => {
		if (abaAtiva === "rotas") {
			setCurrentHeight(dadosRota ? 620 : 460);
		} else if (abaAtiva === "simular") {
			setCurrentHeight(320);
		} else {
			setCurrentHeight(Math.min(352, Math.max(312, Math.round(window.innerHeight * 0.48))));
		}
	}, [abaAtiva, !!dadosRota]);

	const abrirGoogleMaps = () => {
		if (!pontoOrigem || !pontoDestino) return;
		const origemFinal = dadosRota?.pontoInicioRota || pontoOrigem;
		const oLat = origemFinal[0].toFixed(5);
		const oLon = origemFinal[1].toFixed(5);

		// SE O DESTINO ESTIVER ILHADO:
		// Navega até o Ponto Seguro de Parada / Desembarque para não levar o carro para a água!
		let destinoFinal = pontoDestino;
		if (dadosRota?.pontoParada) {
			destinoFinal = dadosRota.pontoParada;
		}

		const dLat = destinoFinal[0].toFixed(5);
		const dLon = destinoFinal[1].toFixed(5);

		let paradas = [];
		if (dadosRota?.coordsCarro?.length >= 6) {
			const total = dadosRota.coordsCarro.length;
			const p1 = dadosRota.coordsCarro[Math.floor(total * 0.35)];
			const p2 = dadosRota.coordsCarro[Math.floor(total * 0.70)];
			paradas = [
				`${p1[0].toFixed(5)},${p1[1].toFixed(5)}`,
				`${p2[0].toFixed(5)},${p2[1].toFixed(5)}`,
			];
		}

		let pathGoogle = `${oLat},${oLon}/`;
		for (const p of paradas) {
			pathGoogle += `${p}/`;
		}
		pathGoogle += `${dLat},${dLon}`;

		const url = `https://www.google.com/maps/dir/${pathGoogle}/@${oLat},${oLon},14z/data=!4m2!4m1!3e0`;
		window.open(url, "_blank");
	};

	const abrirWaze = () => {
		if (!pontoDestino) return;
		const alvo = dadosRota?.pontoParada || pontoDestino;
		const url = `https://waze.com/ul?ll=${alvo[0]},${alvo[1]}&navigate=yes`;
		window.open(url, "_blank");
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

		if (currentHeight >= maxH - 20) {
			setCurrentHeight(midH);
		} else if (currentHeight >= midH - 20) {
			setCurrentHeight(maxH);
		} else {
			setCurrentHeight(midH);
		}
	};

	const isExpanded = currentHeight > getMidHeight() + 40;
	const isMinimized = currentHeight < 100;

	return (
		<div className="pointer-events-none">
			{/* BANNER VERMELHO DE BLOQUEIOS (SE HOUVER) */}
			{temBloqueios && !isMinimized && (
				<div
					style={{
						zIndex: 1150,
						bottom: `${currentHeight + 46}px`,
						transition: isDragging
							? "none"
							: "bottom 0.25s cubic-bezier(0.16, 1, 0.3, 1)",
					}}
					onClick={onAbrirRotas}
					className="fixed left-0 right-0 pointer-events-auto bg-red-600 text-white px-5 py-2.5 rounded-t-3xl flex items-center justify-between text-xs font-semibold shadow-lg cursor-pointer">
					<span className="font-medium text-white tracking-wide">
						Trechos bloqueados neste nível
					</span>
					<span className="min-w-5 h-5 px-1.5 shrink-0 rounded-full bg-white text-red-600 flex items-center justify-center text-[11px] font-bold tabular-nums shadow-sm">
						{Number(qtdBloqueios).toLocaleString("pt-BR")}
					</span>
				</div>
			)}

			{/* GAVETA INFERIOR (BOTTOM SHEET COM DRAG CONTÍNUO) */}
			<div
				style={{
					zIndex: 1140,
					height: `${currentHeight}px`,
					transition: isDragging
						? "none"
						: "height 0.3s cubic-bezier(0.2, 0.8, 0.2, 1)",
				}}
				className="fixed bottom-14 left-0 right-0 bg-white/90 backdrop-blur-xl rounded-t-[32px] shadow-[0_-12px_40px_rgba(0,0,0,0.1)] border-t border-white/20 px-5 pt-1 pb-3 pointer-events-auto select-none overflow-hidden flex flex-col">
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
					className="relative w-full min-h-[38px] py-2 flex items-center justify-center cursor-grab active:cursor-grabbing touch-none shrink-0">
					<div
						className={`w-12 h-1.5 rounded-full transition-all duration-300 ${isDragging ? "bg-blue-500 w-16" : "bg-gray-300 hover:bg-gray-400"}`}
					/>
					{isExpanded && (
						<span className="absolute right-0 flex items-center gap-1 text-xs font-bold text-slate-600 bg-slate-100 border border-slate-200 rounded-full pl-2.5 pr-2 py-1.5">
							Recolher <ChevronDown size={16} />
						</span>
					)}
				</div>

				{/* CABEÇALHO (Lajeado RS + Clima) */}
				<div
					onClick={toggleSnap}
					className="w-full flex items-center justify-between cursor-pointer mb-2 shrink-0 transition-opacity duration-300"
					style={{ opacity: isMinimized ? 0.5 : 1 }}>
					<div className="flex items-center gap-2">
						<img src="/logo-pin.svg" alt="" className="w-8 h-8 shrink-0" />
						<div>
							<h2 className="text-[20px] font-black text-[#06406e] tracking-tight leading-none">Na Cota</h2>
							<span className="text-xs font-bold text-[#0f766e]">olha na cota • Lajeado/Estrela</span>
						</div>
					</div>
					<div className="flex items-center gap-3">
						<button
							type="button"
							onClick={(e) => {
								e.stopPropagation();
								if (onAbrirClima) onAbrirClima();
							}}
							className="flex items-center gap-1.5 text-xs text-gray-700 font-medium bg-blue-50/80 hover:bg-blue-100/90 active:scale-95 border border-blue-200/80 px-3 py-1.5 rounded-full shadow-sm transition-all"
							title="Ver Previsão do Tempo Completa"
						>
							<CloudRain size={16} className="text-blue-600 animate-pulse" />
							<span className="text-sm font-bold text-blue-900">{temperatura}</span>
						</button>
						<button
							className="text-gray-400 hover:text-gray-600 p-1 bg-gray-100/50 rounded-full transition-colors"
							onClick={(e) => {
								e.stopPropagation();
								toggleSnap();
							}}>
							<MoreHorizontal size={18} />
						</button>
					</div>
				</div>

				{/* MÉTRICAS PRINCIPAIS (ESTILO NOVO LAYOUT) */}
				{!isMinimized && (
					<div className={`flex-1 pr-1 flex flex-col gap-y-2.5 pt-0.5 ${abaAtiva === "mapa" && !isExpanded ? "overflow-hidden" : "overflow-y-auto"}`}>
						{/* VISTA 1: MÉTRICAS (Aba Mapa) */}
						{abaAtiva === "mapa" && (
							<div className="flex flex-col gap-y-2 animate-in fade-in duration-300">
								<div className="flex justify-between items-baseline">
									<div>
										<span className="text-[11px] font-semibold tracking-wider uppercase text-slate-500 block mb-0.5">
											Nível do Rio Taquari
										</span>
										<p className="text-[42px] font-black text-slate-900 leading-none tracking-tight tabular-nums">
											{cotaReal !== null && cotaReal !== undefined ? Number(cotaReal).toFixed(2) : "—"} <span className="text-xl font-bold text-slate-500">m</span>
										</p>
									</div>
									<div
										className={`px-3 py-1 rounded-xl text-xs font-semibold border ${
											cotaReal >= LIMIARES_COTA.inundacao
												? "bg-rose-50 border-rose-200 text-rose-700"
												: cotaReal >= LIMIARES_COTA.alerta
												? "bg-orange-50 border-orange-200 text-orange-700"
												: cotaReal >= LIMIARES_COTA.atencao
												? "bg-amber-50 border-amber-200 text-amber-700"
												: "bg-emerald-50 border-emerald-200 text-emerald-700"
										}`}
									>
										{cotaReal === null || cotaReal === undefined ? "Carregando" : statusCota(cotaReal) === "Normal" ? "Nível Normal" : `Cota de ${statusCota(cotaReal)}`}
									</div>
								</div>

								{/* RÉGUA COLORIDA DO NÍVEL DO RIO ATÉ 40M COM PONTOS DE INTERESSE */}
								{(() => {
									const minRuler = 10;
									const maxRuler = 20;
									const range = maxRuler - minRuler;
									const getPct = (cota) => Math.min(Math.max(((Number(cota) - minRuler) / range) * 100, 0), 100);

									// Coleta a casa e todos os pontos de interesse monitorados pelo usuário
									const pontosMarcadores = [];
									if (usuario?.residencia?.cota) {
										pontosMarcadores.push({
											id: 'casa',
											nome: 'Minha Casa',
											icone: '🏠',
											cota: Number(usuario.residencia.cota),
											cor: 'text-amber-600',
											bg: 'bg-amber-500',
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
													icone: '📍',
													cota: cotaM,
													cor: 'text-blue-600',
													bg: 'bg-blue-600',
												});
											}
										});
									}

									return (
										<div className={`relative w-full pb-1 ${pontosMarcadores.length ? "pt-5" : "pt-1"}`}>
											{/* PONTOS DE INTERESSE / CASA EM CIMA DA RÉGUA */}
											{pontosMarcadores.map((m) => {
												const pct = getPct(m.cota);
												return (
													<div
														key={m.id}
														className="absolute top-0 -translate-x-1/2 flex flex-col items-center pointer-events-auto z-10 transition-all duration-300 group cursor-pointer"
														style={{ left: `${pct}%` }}
														title={`${m.nome} (${m.cota.toFixed(1)}m)`}
													>
														<div className="flex items-center gap-0.5 bg-white/95 px-1.5 py-0.5 rounded-full shadow-sm border border-gray-200 text-[10px] font-bold text-gray-700 whitespace-nowrap scale-90 sm:scale-100 mb-0.5">
															<span>{m.icone}</span>
															<span className="hidden sm:inline truncate max-w-[65px]">{m.nome}</span>
															<span className="text-[9px] text-gray-500">({m.cota.toFixed(0)}m)</span>
														</div>
														{/* Tracinho vertical conectando à barra */}
														<div className={`w-0.5 h-1.5 ${m.bg} opacity-70`}></div>
													</div>
												);
											})}

											{/* BARRA COLORIDA (10m até 20m) */}
											<div className="relative w-full h-3 rounded-full overflow-visible shadow-inner" style={{ background: "linear-gradient(to right,#15803d 0 50%,#d97706 50% 70%,#ea580c 70% 90%,#b91c1c 90% 100%)" }}>
												{/* PIN DA COTA ATUAL DO RIO */}
												<div
													className="absolute top-1/2 -translate-y-1/2 w-4 h-4 bg-white border-2 border-gray-900 rounded-full shadow-lg transition-all duration-500 z-20"
													style={{
														left: `${getPct(cotaReal || 13)}%`,
														marginLeft: "-8px",
													}}
													title={`Nível do Rio: ${Number(cotaReal).toFixed(2)}m`}
												/>
											</div>

											{/* MARCAS DE REFERÊNCIA INFERIORES */}
											<div className="relative w-full text-xs font-bold text-slate-600 mt-1 flex justify-between">
												<span>10m</span>
												<span className="text-amber-800">{LIMIARES_COTA.atencao} Atenção</span>
												<span className="text-orange-800">{LIMIARES_COTA.alerta} Alerta</span>
												<span className="text-red-800">{LIMIARES_COTA.inundacao} Inund.</span>
												<span>20m</span>
											</div>
											<p className="text-[11px] text-slate-600 font-semibold mt-0.5">Referência histórica: maio/2024, 33,67 m.</p>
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
												? `⚠️ Última leitura há ${horasAtras}h`
												: "⚠️ Última leitura (desatualizada)")
											: "⚠️ Sinal da estação instável";
										badgeColor = "bg-amber-50 text-amber-800 border border-amber-300";
									} else {
										velTxt = velocidade_formatada || cotaAtual?.velocidade_formatada || (
											velNum > 0
												? `▲ Subindo a ${velNum.toFixed(1).replace('.', ',')} cm/h`
												: velNum < 0
													? `▼ Descendo a ${Math.abs(velNum).toFixed(1).replace('.', ',')} cm/h`
													: "⏸ Estável"
										);
										const isSubindo = velNum > 0;
										const isDescendo = velNum < 0;
										badgeColor = isSubindo
											? "bg-amber-100 text-amber-800 border border-amber-200"
											: isDescendo
												? "bg-blue-100 text-blue-800 border border-blue-200"
												: "bg-emerald-100 text-emerald-700 border border-emerald-200";
									}

									return (
										<div className="flex flex-col gap-1.5 pt-0.5">
											<div className="grid grid-cols-2 gap-4 items-center">
												<div className="flex items-center gap-1.5 flex-wrap">
													<span className="text-xs text-gray-500 font-medium">
														Tendência:
													</span>
													<span className={`px-2.5 py-1 text-[11px] font-bold rounded-full shadow-sm transition-colors ${badgeColor}`}>
														{velTxt}
													</span>
												</div>
												<div className="flex items-center justify-end gap-2">
													<span className="text-sm text-gray-500 font-medium">
														Ruas bloqueadas
													</span>
													<span
														className={`text-lg font-bold ${dadosRota?.bloqueada ? "text-red-600" : "text-gray-900"}`}>
														{dadosRota?.pontosBloqueio?.length || 0}
													</span>
												</div>
											</div>
											<p className="text-[10px] text-gray-500 font-medium">
												{textoFonteHorario(cotaAtual)}
											</p>
											{(isOffline || isVelocidadeAnomala) && (
												<div className="text-[10px] text-amber-700 bg-amber-50/80 rounded-md px-2 py-0.5 border border-amber-200/60 flex items-center gap-1">
													<span>ℹ️</span>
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
								<div className="flex justify-between items-center bg-slate-50 border border-slate-200/90 p-3 rounded-2xl shadow-xs">
									<div className="flex items-center gap-2.5">
										<button
											type="button"
											onClick={() => {
												triggerHaptic();
												setIsTocandoAnimacao(!isTocandoAnimacao);
											}}
											className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold transition shadow-xs active:scale-90 ${
												isTocandoAnimacao
													? "bg-amber-500 text-white animate-pulse"
													: "bg-blue-600 hover:bg-blue-700 text-white"
											}`}
											title={isTocandoAnimacao ? "Pausar simulação" : "Reproduzir simulação contínua do rio"}
										>
											{isTocandoAnimacao ? <Pause size={16} fill="white" /> : <Play size={16} fill="white" className="ml-0.5" />}
										</button>
										<div>
											<div className="flex items-center gap-1.5">
												<span className="text-[10px] font-bold tracking-wider uppercase text-slate-500">
													Simulação de Nível
												</span>
												{isTocandoAnimacao && (
													<span className="inline-flex items-center px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800 animate-pulse">
														● Auto
													</span>
												)}
											</div>
											<p className="text-[11px] text-slate-500 font-medium">
												{cotaLocalSlider >= LIMIARES_COTA.maio24
													? "🌊 Calamidade (Acima de Mai/24)"
													: cotaLocalSlider >= 24.0
													? "🚨 Cheia Severa (Bairros Atingidos)"
													: cotaLocalSlider >= LIMIARES_COTA.inundacao
													? "🌊 Cota de Inundação (ruas alagando)"
													: cotaLocalSlider >= LIMIARES_COTA.alerta
													? "⚠️ Cota de Alerta"
													: cotaLocalSlider >= LIMIARES_COTA.atencao
													? "⚠️ Cota de Atenção"
													: "✅ Nível de Calha / Normal"}
											</p>
										</div>
									</div>

									<div className="text-right">
										<span className={`text-lg font-black px-3 py-1 rounded-xl border shadow-xs tabular-nums transition-colors ${
											cotaLocalSlider >= LIMIARES_COTA.maio24
												? "bg-purple-50 text-purple-900 border-purple-200"
												: cotaLocalSlider >= 24.0
												? "bg-rose-50 text-rose-900 border-rose-200"
												: cotaLocalSlider >= LIMIARES_COTA.atencao
												? "bg-amber-50 text-amber-900 border-amber-200"
												: "bg-white text-slate-900 border-slate-200"
										}`}>
											{Number(cotaLocalSlider !== undefined ? cotaLocalSlider : cotaSimulada).toFixed(2)} m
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
											const maxRange = 36.0;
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
														style={{ left: `${pctInundacao}%` }}
													>
														<span className="text-[9px] font-black text-amber-600 bg-amber-50 px-1 py-0.2 rounded border border-amber-200 shadow-xs">
															19m
														</span>
														<div className="w-0.5 h-2 bg-amber-400" />
													</div>

													{/* Pin de Maio/24 33,67m */}
													<div 
														className="absolute -top-3.5 -translate-x-1/2 flex flex-col items-center pointer-events-none z-10"
														style={{ left: `${pctHistorico}%` }}
													>
														<span className="text-[9px] font-black text-rose-700 bg-rose-50 px-1 py-0.2 rounded border border-rose-200 shadow-xs">
															33,67m
														</span>
														<div className="w-0.5 h-2 bg-rose-500" />
													</div>

													{/* Pin da Casa do Usuário (se cadastrada) */}
													{pctCasa !== null && (
														<div 
															className="absolute -top-4 -translate-x-1/2 flex flex-col items-center pointer-events-none z-20"
															style={{ left: `${pctCasa}%` }}
															title={`Sua Casa: ${casaCota.toFixed(1)}m`}
														>
															<span className="text-xs filter drop-shadow-sm animate-bounce">
																🏠
															</span>
															<div className="w-0.5 h-1.5 bg-blue-600" />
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
												max="36.0"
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
													background: `linear-gradient(to right, #10b981 0%, #10b981 26%, #f59e0b 26.1%, #f59e0b 48%, #ef4444 48.1%, #ef4444 73%, #7c3aed 73.1%, #7c3aed 100%)`
												}}
												className="w-full h-3 rounded-full appearance-none cursor-pointer accent-slate-900 shadow-inner touch-pan-x"
											/>
										</div>
									</div>

									{/* Botões de Precisão +/- 0.2m e Presets Rápidos */}
									<div className="flex items-center justify-between gap-1.5 pt-0.5">
										<button
											type="button"
											onClick={() => {
												triggerHaptic();
												if (isTocandoAnimacao) setIsTocandoAnimacao(false);
												const novo = Math.max(13.0, Math.round(((cotaLocalSlider !== undefined ? cotaLocalSlider : cotaSimulada) - 0.2) * 10) / 10);
												handleSliderChange(novo, true);
											}}
											className="h-8 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-800 font-bold flex items-center gap-1 border border-slate-200 transition shrink-0 shadow-xs text-xs"
											title="Diminuir 0,2 metros"
										>
											<Minus size={14} strokeWidth={2.5} />
											<span className="text-[11px] font-semibold">0.2m</span>
										</button>

										<div className="flex items-center gap-1">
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
												className={`px-2 py-1.5 rounded-lg text-[11px] font-bold border transition active:scale-95 ${
													Math.abs((cotaLocalSlider || cotaSimulada) - cotaReal) < 0.2
														? "bg-slate-900 text-white border-slate-900 shadow-xs"
														: "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
												}`}>
												Ao Vivo ({cotaReal !== null && cotaReal !== undefined ? `${Number(cotaReal).toFixed(1)}m` : "—"})
											</button>
											<button
												onClick={() => {
													triggerHaptic();
													if (isTocandoAnimacao) setIsTocandoAnimacao(false);
													handleSliderChange(LIMIARES_COTA.atencao, true);
												}}
												className={`px-2 py-1.5 rounded-lg text-[11px] font-bold border transition active:scale-95 ${
													Math.abs((cotaLocalSlider || cotaSimulada) - LIMIARES_COTA.atencao) < 0.2
														? "bg-yellow-500 text-white border-yellow-600 shadow-xs"
														: "bg-white text-yellow-700 border-yellow-200 hover:bg-yellow-50"
												}`}>
												Atenção (15m)
											</button>
											<button
												onClick={() => {
													triggerHaptic();
													if (isTocandoAnimacao) setIsTocandoAnimacao(false);
													handleSliderChange(LIMIARES_COTA.alerta, true);
												}}
												className={`px-2 py-1.5 rounded-lg text-[11px] font-bold border transition active:scale-95 ${
													Math.abs((cotaLocalSlider || cotaSimulada) - LIMIARES_COTA.alerta) < 0.2
														? "bg-amber-500 text-white border-amber-600 shadow-xs"
														: "bg-white text-amber-700 border-amber-200 hover:bg-amber-50"
												}`}>
												Alerta (17m)
											</button>
											<button
												onClick={() => {
													triggerHaptic();
													if (isTocandoAnimacao) setIsTocandoAnimacao(false);
													handleSliderChange(LIMIARES_COTA.maio24, true);
												}}
												className={`px-2 py-1.5 rounded-lg text-[11px] font-bold border transition active:scale-95 ${
													Math.abs((cotaLocalSlider || cotaSimulada) - LIMIARES_COTA.maio24) < 0.2
														? "bg-rose-600 text-white border-rose-700 shadow-xs"
														: "bg-white text-rose-700 border-rose-200 hover:bg-rose-50"
												}`}>
												Mai/24 (33,67m)
											</button>
										</div>

										<button
											type="button"
											onClick={() => {
												triggerHaptic();
												if (isTocandoAnimacao) setIsTocandoAnimacao(false);
												const novo = Math.min(36.0, Math.round(((cotaLocalSlider !== undefined ? cotaLocalSlider : cotaSimulada) + 0.2) * 10) / 10);
												handleSliderChange(novo, true);
											}}
											className="h-8 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-800 font-bold flex items-center gap-1 border border-slate-200 transition shrink-0 shadow-xs text-xs"
											title="Aumentar 0,2 metros"
										>
											<Plus size={14} strokeWidth={2.5} />
											<span className="text-[11px] font-semibold">0.2m</span>
										</button>
									</div>
								</div>

								{/* MONITORAMENTO DE IMPACTO EM TEMPO REAL NOS LOCAIS DO USUÁRIO */}
								{(() => {
									if (locaisMonitorados.length === 0) {
										return (
											<div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs text-slate-500 text-center space-y-2">
												<p>Cadastre sua casa ou pontos de interesse para monitorar alertas de cheia ao vivo no slider.</p>
												{!usuario && onAbrirAuth && (
													<button
														type="button"
														onClick={onAbrirAuth}
														className="bg-slate-900 hover:bg-slate-800 text-white font-semibold py-1.5 px-3 rounded-lg text-[11px] transition active:scale-95"
													>
														Criar conta para salvar endereços
													</button>
												)}
											</div>
										);
									}

									const cotaDisplay = cotaLocalSlider !== undefined ? cotaLocalSlider : cotaSimulada;

									return (
										<div className="space-y-2">
											<div className="flex items-center justify-between">
												<span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
													Impacto nos Meus Locais ({locaisMonitorados.length})
												</span>
											</div>
											<div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
												{locaisMonitorados.map((loc) => {
													const margem = Number((loc.cota - cotaDisplay).toFixed(1));
													const isInundado = margem <= 0;
													const isAlerta = margem > 0 && margem <= 1.5;

													return (
														<div
															key={loc.id}
															className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 transition ${
																isInundado
																	? "bg-rose-50 border-rose-200 text-rose-900"
																	: isAlerta
																	? "bg-amber-50 border-amber-200 text-amber-900"
																	: "bg-emerald-50/70 border-emerald-200/80 text-emerald-900"
															}`}
														>
															<div className="min-w-0 flex-1">
																<div className="flex items-center gap-1.5 font-semibold text-xs">
																	<span>{loc.tipo === 'residencia' ? '🏠' : '📍'}</span>
																	<span className="truncate">{loc.nome}</span>
																	<span className="text-[10px] text-slate-500 font-normal">
																		({loc.cota.toFixed(1)}m)
																	</span>
																</div>
																<p className="text-[10px] text-slate-500 truncate mt-0.5">
																	{loc.endereco}
																</p>
															</div>

															<div className="text-right shrink-0">
																<span
																	className={`inline-block px-2 py-0.5 rounded-md font-bold text-[10px] ${
																		isInundado
																			? "bg-rose-600 text-white"
																			: isAlerta
																			? "bg-amber-500 text-white"
																			: "bg-emerald-600 text-white"
																	}`}
																>
																	{isInundado
																		? `Submerso por ${Math.abs(margem)}m`
																		: isAlerta
																		? `Atenção: +${margem}m`
																		: `Seguro (+${margem}m)`}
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
								<div className="pt-1 border-t border-slate-100 flex items-center gap-2">
									<button
										type="button"
										onClick={async () => {
											if (!usuario) {
												// Alerta push é o benefício do cadastro
												if (onAbrirAuth) onAbrirAuth();
												else setFeedbackAlertas({ tipo: "erro", texto: "Entre na sua conta para ativar os alertas neste aparelho." });
												return;
											}
											setFeedbackAlertas(null);
											const perm = await solicitarPermissaoNotificacao();
											if (perm !== "granted") {
												setFeedbackAlertas({ tipo: "erro", texto: mensagemPermissao(perm) });
												return;
											}
											// Permissão concedida: registra a assinatura no servidor
											const registro = await registrarWebPushServerSide(usuario);
											if (!registro.ok) {
												setFeedbackAlertas({ tipo: "erro", texto: registro.mensagem });
												return;
											}
											const primeiroLocal = usuario?.residencia?.endereco
												? `sua casa (${usuario.residencia.endereco})`
												: "seus locais cadastrados";
											setFeedbackAlertas({ tipo: "ok", texto: `Permissão e aparelho registrados para ${primeiroLocal}. Alertas automáticos ainda em preparação.` });
											await dispararAlertaLocal(
												`Teste de notificação: Rio Taquari em ${Number(cotaSimulada).toFixed(1)}m`,
												`Permissão registrada para ${primeiroLocal}. Alertas automáticos ainda em preparação.`,
												"teste-usuario"
											);
										}}
										className="w-full py-2.5 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold transition flex items-center justify-center gap-2 active:scale-98 shadow-sm"
									>
										<BellRing size={14} className="text-amber-400 animate-pulse" />
										<span>Alertas no celular em preparação</span>
									</button>
								</div>
								{feedbackAlertas && (
									<p className={`text-[11px] leading-relaxed rounded-xl px-3 py-2 border ${feedbackAlertas.tipo === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-amber-50 border-amber-200 text-amber-800"}`}>
										{feedbackAlertas.texto}
									</p>
								)}
							</div>
						)}

						{/* VISTA 3: ROTAS (Aba Rotas) */}
						{abaAtiva === "rotas" && (
							<div className="flex flex-col gap-y-3 animate-in fade-in duration-300 pb-16">
								<div className="flex items-center justify-between">
									<h3 className="font-semibold text-slate-900 text-sm">
										Planejamento de Rota Segura
									</h3>
									<span className="text-[11px] text-slate-400">Desvios automáticos</span>
								</div>

								{simulacaoAtiva && cotaSimulada !== null && cotaSimulada !== undefined && (
									<div className="w-full bg-amber-50 border border-amber-300 text-amber-900 rounded-xl px-3 py-2 text-[11px] font-medium flex items-center justify-between gap-2">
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
											className="shrink-0 bg-white border border-amber-300 text-amber-900 font-semibold px-2 py-1 rounded-lg active:scale-95 transition"
										>
											Voltar ao nível real
										</button>
									</div>
								)}

								{!usuario && (
									<button
										type="button"
										onClick={onAbrirAuth}
										className="w-full text-left bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 rounded-xl px-3 py-2 text-[11px] font-medium transition active:scale-[0.99]"
									>
										Consulta e rota são livres. Crie uma conta para salvar endereços. Alertas no celular estão em preparação.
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
											className="flex-1 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-medium py-1.5 px-2 rounded-xl flex items-center justify-center gap-1.5 transition active:scale-95">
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
											className="flex-1 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-medium py-1.5 px-2 rounded-xl flex items-center justify-center gap-1.5 transition active:scale-95">
											<span>Ir para Casa</span>
										</button>
									</div>
								)}

								{/* ROTAS FREQUENTES SALVAS */}
								{rotasSalvas?.length > 0 && (
									<div className="space-y-1">
										<div className="flex items-center justify-between">
											<span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider flex items-center gap-1">
												<Star size={11} className="text-amber-500 fill-amber-500" />
												Rotas Frequentes
											</span>
										</div>
										<div className="flex items-center gap-1.5 overflow-x-auto pb-1">
											{rotasSalvas.map((r) => (
												<div
													key={r.id}
													className="flex items-center bg-slate-50 border border-slate-200 text-slate-800 rounded-xl px-2.5 py-1 text-xs whitespace-nowrap hover:bg-slate-100 transition shrink-0 gap-1.5"
												>
													<button
														type="button"
														onClick={() => handleCarregarRotaSalva(r)}
														className="flex items-center gap-1 font-medium text-left"
														title={`${r.origem_nome} ➔ ${r.destino_nome}`}
													>
														<span>{r.nome}</span>
													</button>
													<button
														type="button"
														onClick={(e) => {
															e.stopPropagation();
															setRotaParaExcluir(r);
														}}
														className="text-slate-400 hover:text-rose-600 p-0.5 rounded transition"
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
									<div className="flex items-center gap-1.5 overflow-x-auto pb-1">
										<span className="text-[10px] text-slate-400 font-semibold whitespace-nowrap">Meus Pontos:</span>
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
												className="bg-slate-50 border border-slate-200 text-slate-700 text-[11px] font-medium px-2.5 py-0.5 rounded-full whitespace-nowrap hover:bg-slate-100 transition active:scale-95">
												{pt.nome}
											</button>
										))}
									</div>
								)}

								<div className="space-y-2.5">
									{/* PARTIDA (A) */}
									<div className="relative">
										<div className="flex items-center justify-between mb-1">
											<label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
												<span className="w-2 h-2 rounded-full bg-emerald-500 inline-block"></span> Partida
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
													className="text-[11px] text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 font-medium px-2 py-0.5 rounded-lg transition active:scale-95 flex items-center gap-1"
												>
													<span>Usar GPS</span>
												</button>
												{pontoOrigem && (
													<span className="text-[11px] text-emerald-600 font-semibold">✓</span>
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
											placeholder="Ponto de partida ou sua localização..."
											className="w-full text-xs p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none transition"
										/>

										{/* AUTOCOMPLETE PARTIDA */}
										{sugestoesOrigem.length > 0 && (
											<div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-xl z-50 divide-y divide-slate-100 max-h-52 overflow-y-auto">
												{sugestoesOrigem.map((s, idx) => (
													<div
														key={idx}
														onClick={() => {
															setPontoOrigem(s.coords);
															setTextoOrigem(s.nome);
															setSugestoesOrigem([]);
														}}
														className="text-xs p-2.5 hover:bg-slate-50 cursor-pointer flex items-center gap-2">
														<div className="min-w-0 flex-1">
															<p className="font-semibold text-slate-900 truncate">{s.nome}</p>
															<p className="text-[10px] text-slate-500 truncate">{s.detalhe}</p>
														</div>
													</div>
												))}
											</div>
										)}
									</div>

									{/* DESTINO (B) */}
									<div className="relative">
										<div className="flex items-center justify-between mb-1">
											<label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
												<span className="w-2 h-2 rounded-full bg-slate-900 inline-block"></span> Destino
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
													className="text-[11px] text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 font-medium px-2 py-0.5 rounded-lg transition active:scale-95 flex items-center gap-1"
												>
													<span>Usar GPS</span>
												</button>
												{pontoDestino && (
													<span className="text-[11px] text-emerald-600 font-semibold">✓</span>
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
											placeholder="Para onde você quer ir?"
											className="w-full text-xs p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none transition"
										/>

										{/* AUTOCOMPLETE DESTINO */}
										{sugestoesDestino.length > 0 && (
											<div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-xl z-50 divide-y divide-slate-100 max-h-52 overflow-y-auto">
												{sugestoesDestino.map((s, idx) => (
													<div
														key={idx}
														onClick={() => {
															setPontoDestino(s.coords);
															setTextoDestino(s.nome);
															setSugestoesDestino([]);
														}}
														className="text-xs p-2.5 hover:bg-slate-50 cursor-pointer flex items-center gap-2">
														<div className="min-w-0 flex-1">
															<p className="font-semibold text-slate-900 truncate">{s.nome}</p>
															<p className="text-[10px] text-slate-500 truncate">{s.detalhe}</p>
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
												? "bg-slate-100 text-slate-400 cursor-not-allowed"
												: "bg-slate-900 hover:bg-slate-800 text-white active:scale-98 shadow-sm"
										}`}
										onClick={() => {
											window.dispatchEvent(new CustomEvent("trigger-gerar-rota"));
										}}>
										{calculandoRota
											? "Calculando rota..."
											: "Calcular Rota com Desvios"}
									</button>
									{!calculandoRota && (!pontoOrigem || !pontoDestino) && (
										<p className="text-[11px] text-slate-500 text-center">
											Selecione a origem e o destino nas sugestões da busca para habilitar o cálculo.
										</p>
									)}
									{erroRota && (
										<p className="text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2 text-center">
											{erroRota}
										</p>
									)}
								</div>

								{dadosRota && (
									<div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 text-xs space-y-2.5 mt-2">
										<div className="flex justify-between items-start">
											<div className="space-y-0.5">
												{dadosRota.nivelUsado !== null && dadosRota.nivelUsado !== undefined && (
													<p className="text-slate-600 font-medium">
														{dadosRota.simulacao ? "Nível simulado" : "Nível do rio"}:{" "}
														<span className="font-bold text-slate-900">
															{Number(dadosRota.nivelUsado).toFixed(2).replace(".", ",")} m
														</span>
													</p>
												)}
												<p className="text-slate-600 font-medium">
													Distância: <span className="font-bold text-slate-900">{dadosRota.distancia} km</span>
												</p>
												<p className="text-slate-600 font-medium">
													Tempo estimado: <span className="font-bold text-slate-900">{dadosRota.tempo} min</span>
												</p>
											</div>
											<button
												type="button"
												onClick={() => {
													if (onLimparRota) onLimparRota();
												}}
												className="flex items-center gap-1 text-[11px] text-slate-500 hover:text-rose-600 px-2 py-1 rounded-lg transition"
												title="Apagar rota do mapa"
											>
												<Trash2 size={12} />
												<span>Limpar</span>
											</button>
										</div>
										<div
											className={`p-2.5 rounded-xl text-center text-xs border ${
												dadosRota.segura 
													? "bg-emerald-50 border-emerald-200 text-emerald-800" 
													: "bg-amber-50 border-amber-200 text-amber-900"
											}`}>
										<div className="space-y-1">
											<div className="font-bold flex items-center justify-center gap-1">
												<span>{dadosRota.segura ? "🛡️" : "⚠️"}</span>
												<span>{rotuloRota(dadosRota)}</span>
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
										</div>
									</div>

										{/* BOTÕES NAVEGAÇÃO EXTERNA (GOOGLE MAPS) & SALVAR FAVORITA */}
										<div className="flex gap-2 pt-1">
											<button
												type="button"
												onClick={abrirGoogleMaps}
												className="w-full bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 font-semibold py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition">
												<Navigation size={13} className="text-slate-600" />
												<span>
													{dadosRota.segura 
														? "Navegar no Google Maps" 
														: "Navegar até Ponto Seguro no Maps"}
												</span>
											</button>
										</div>

										{/* BOTÃO SALVAR ROTA FREQUENTE */}
										<button
											type="button"
											onClick={handleSalvarRotaFavorita}
											disabled={salvandoRotaAtual || rotaJaSalva}
											className={`w-full py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition active:scale-95 border ${
												rotaJaSalva
													? "bg-slate-100 text-slate-700 border-slate-200"
													: "bg-white hover:bg-slate-50 text-slate-800 border-slate-200 shadow-sm"
											}`}
										>
											{rotaJaSalva ? (
												<>
													<Check size={14} className="text-emerald-600 stroke-[2.5]" />
													<span>Salva nas Rotas Frequentes</span>
												</>
											) : (
												<>
													<Star size={14} className="text-amber-500 fill-amber-500" />
													<span>{usuario ? "Salvar como Rota Frequente" : "Criar conta para salvar"}</span>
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
					<div className="mt-4 pt-3 border-t border-gray-100 overflow-y-auto space-y-3 pb-6">
						<BannerPatrocinador
							titulo="Apoiador Oficial da Prevenção"
							nome="Sicredi Integração RS/MG"
							descricao="Apoiando iniciativas de prevenção, reconstrução e monitoramento no Vale do Taquari."
							link="https://www.sicredi.com.br"
							iniciais="SI"
							corLogo="bg-emerald-600"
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
					className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200 pointer-events-auto"
				>
					<div className="bg-white w-full max-w-sm rounded-2xl p-5 shadow-2xl border border-slate-100 animate-in zoom-in-95 duration-150">
						<div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
							<div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
								<Star size={16} className="text-amber-500 fill-amber-500" />
								<span>Salvar Rota Frequente</span>
							</div>
							<button
								type="button"
								onClick={() => setModalSalvarRotaAberto(false)}
								className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition"
							>
								<X size={16} />
							</button>
						</div>

						<form onSubmit={handleConfirmarSalvarRota} className="space-y-3">
							<div>
								<label className="text-[11px] font-medium text-slate-600 block mb-1">
									Nome ou identificador da rota
								</label>
								<input
									type="text"
									autoFocus
									value={nomeNovaRota}
									onChange={(e) => setNomeNovaRota(e.target.value)}
									placeholder="Ex: Minha Casa ➔ Trabalho"
									className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-slate-400 focus:bg-white transition"
								/>
							</div>

							<div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100 text-[11px] text-slate-500 space-y-1">
								<p className="truncate"><span className="font-semibold text-slate-700">Partida:</span> {textoOrigem}</p>
								<p className="truncate"><span className="font-semibold text-slate-700">Destino:</span> {textoDestino}</p>
							</div>

							<div className="flex gap-2 pt-1">
								<button
									type="button"
									onClick={() => setModalSalvarRotaAberto(false)}
									className="flex-1 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-medium py-2 rounded-xl text-xs transition"
								>
									Cancelar
								</button>
								<button
									type="submit"
									disabled={salvandoRotaAtual || !nomeNovaRota.trim()}
									className="flex-1 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold py-2 rounded-xl text-xs active:scale-95 transition shadow-sm"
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
					className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200 pointer-events-auto"
				>
					<div className="bg-white w-full max-w-sm rounded-2xl p-5 shadow-2xl border border-slate-100 text-center space-y-3">
						<div className="w-10 h-10 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
							<Trash2 size={18} />
						</div>
						<div>
							<h4 className="font-semibold text-slate-900 text-sm">Remover Rota Frequente?</h4>
							<p className="text-xs text-slate-500 mt-1">
								Deseja remover <strong>"{rotaParaExcluir.nome}"</strong> da sua lista de favoritos?
							</p>
						</div>
						<div className="flex gap-2 pt-1">
							<button
								type="button"
								onClick={() => setRotaParaExcluir(null)}
								className="flex-1 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-medium py-2 rounded-xl text-xs transition"
							>
								Cancelar
							</button>
							<button
								type="button"
								onClick={handleConfirmarExcluirRota}
								className="flex-1 bg-rose-600 hover:bg-rose-700 text-white font-semibold py-2 rounded-xl text-xs active:scale-95 transition shadow-sm"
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
