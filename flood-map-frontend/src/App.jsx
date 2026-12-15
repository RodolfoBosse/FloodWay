import React, { useState, useEffect, useRef } from "react";
import MapaInterativo from "./components/MapaInterativo";
import { API_BASE } from "./services/config";
import TopSearchBar from "./components/mobile/TopSearchBar";
import MetricsBottomSheet from "./components/mobile/MetricsBottomSheet";
import BottomNavigation from "./components/mobile/BottomNavigation";
import AuthLGPDModal from "./components/mobile/AuthLGPDModal";
import PerfilLGPDModal from "./components/mobile/PerfilLGPDModal";
import PrevisaoClimaModal from "./components/mobile/PrevisaoClimaModal";
import InstallPWABanner from "./components/mobile/InstallPWABanner";
import AutoUpdateNotifier from "./components/common/AutoUpdateNotifier";
import CookieConsentBanner from "./components/common/CookieConsentBanner";
import AlertaSimulacaoAtiva from "./components/common/AlertaSimulacaoAtiva";
import AnalyticsDashboard from "./components/admin/AnalyticsDashboard";
import PoliticaPrivacidadePage from "./components/pages/PoliticaPrivacidadePage";
import SobrePage from "./components/pages/SobrePage";
import TermosUsoPage from "./components/pages/TermosUsoPage";
import PortalEditorialPage from "./components/pages/PortalEditorialPage";
import { estimarCotaTerreno, carregarRuasCalibradasLajeado } from "./services/locaisLajeado";
import { trackPageView, trackSimulacao } from "./services/telemetryTracker";
import { IconeGPS, IconeLegenda } from './components/icons';
import { normalizarTendencia, comIdadeRecalculada, decidirLeituraGuardada, LIMIARES_COTA, statusCota, formatarMargemFaixa } from "./services/cotas";
import { registrarWebPushServerSide, observarConcessaoNotificacao, dispararAlertaLocal } from "./services/notificationService";

function App() {
	const [cotaAtual, setCotaAtual] = useState(null);
	const [ruas, setRuas] = useState([]);
	const [isSimulando, setIsSimulando] = useState(false);
	const [painelRotaAberto, setPainelRotaAberto] = useState(false);
	const [paginaAtiva, setPaginaAtiva] = useState(() => {
		// Mapa com a cota é a tela principal: "/" abre direto no mapa.
		// O guia editorial continua acessível em /portal (e pela navegação).
		if (typeof window !== "undefined") {
			const path = window.location.pathname.toLowerCase();
			if (path.includes("politica") || path.includes("privacidade")) return "politica";
			if (path.includes("termos")) return "termos";
			if (path.includes("sobre")) return "sobre";
			if (path.includes("analytics") || path.includes("admin")) return "analytics";
			if (path.includes("teste") || path.includes("sandbox") || path.includes("simulador")) {
				// Ativação via URL /teste
				return "mapa";
			}
			if (path.includes("portal") || path.includes("guia")) return "portal";
			if (path === "/mapa" || path === "/") return null;
		}
		return null;
	});

	// Autenticação Real com LGPD
	const [usuario, setUsuario] = useState(() => {
		try {
			const salvo = localStorage.getItem("usuario_sentinela");
			return salvo ? JSON.parse(salvo) : null;
		} catch (e) {
			return null;
		}
	});
	// Push: se a permissão for concedida fora do prompt (controles do site
	// do Chrome, "Inscreva-se") ou já estiver concedida ao abrir logado,
	// conclui a inscrição sozinho — o prompt leve do Chrome expira sem
	// decisão e devolve "default", então o clique no botão nem sempre basta.
	const pushConcluidoParaRef = useRef(null);
	useEffect(() => {
		if (!usuario || typeof window === "undefined" || !("Notification" in window)) return;
		if (!localStorage.getItem("sentinela_token")) return;
		const chave = usuario.email || usuario.id || "logado";
		const concluir = async (avisar = false) => {
			if (pushConcluidoParaRef.current === chave) return;
			pushConcluidoParaRef.current = chave;
			const registro = await registrarWebPushServerSide(usuario);
			if (registro.ok && avisar) {
				dispararAlertaLocal(
					"Alertas ativados neste aparelho",
					"Você permitiu as notificações e o Na Cota concluiu a ativação. O alerta automático ainda está em preparação.",
					"push-ativado"
				);
			} else {
				pushConcluidoParaRef.current = null;
			}
		};
		if (Notification.permission === "granted") concluir(false);
		let limpar = () => {};
		observarConcessaoNotificacao(() => concluir(true)).then((fn) => { limpar = fn; });
		return () => limpar();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [usuario?.email, usuario?.id]);
	const [modalAuthAberto, setModalAuthAberto] = useState(false);
	const [motivoAuth, setMotivoAuth] = useState(null); // "alertas" quando o cadastro é ofertado pelo alerta push
	const [modalPerfilAberto, setModalPerfilAberto] = useState(false);
	const [modalCasaAberto, setModalCasaAberto] = useState(false);
	const [modalClimaAberto, setModalClimaAberto] = useState(false);
	const [dadosClima, setDadosClima] = useState(null);
	const [dadosClimaBacia, setDadosClimaBacia] = useState(null);

	// Estados de Simulação
	const [cotaReal, setCotaReal] = useState(null);
	const [cotaSimulada, setCotaSimulada] = useState(null);
	// Simulação ativa é estado próprio, separado da aba/painel aberto:
	// trocar para Rotas/Mapa NÃO desliga a simulação (só "Ao Vivo" desliga).
	const [simulacaoAtiva, setSimulacaoAtiva] = useState(false);
	const simulacaoAtivaRef = useRef(false);
	const atualizarSimulacaoAtiva = (ativa) => {
		simulacaoAtivaRef.current = ativa;
		setSimulacaoAtiva(ativa);
	};
	// Toda alteração manual do nível simulado (slider, presets, play,
	// modo teste) ativa a simulação; a leitura oficial nunca passa por aqui.
	const atualizarCotaSimulada = (valor) => {
		atualizarSimulacaoAtiva(true);
		setCotaSimulada(valor);
	};
	const voltarAoNivelReal = () => {
		atualizarSimulacaoAtiva(false);
		setCotaSimulada(cotaReal);
		setIsSimulando(false);
	};
	const [modoTesteAtivo, setModoTesteAtivo] = useState(() => {
		if (typeof window !== "undefined") {
			const path = window.location.pathname.toLowerCase();
			return path.includes("teste") || path.includes("sandbox") || path.includes("simulador");
		}
		return false;
	});

	// Estados de Rotas
	const [textoOrigem, setTextoOrigem] = useState("");
	const [textoDestino, setTextoDestino] = useState("");
	const [pontoOrigem, setPontoOrigem] = useState(null);
	const [pontoDestino, setPontoDestino] = useState(null);
	const [dadosRota, setDadosRota] = useState(null);
	const [calculandoRota, setCalculandoRota] = useState(false);
	const [erroRota, setErroRota] = useState(null);
	const [localizacaoGPS, setLocalizacaoGPS] = useState(null);
	const [obtendoGPS, setObtendoGPS] = useState(false);
	// Contador: cada toque na mira pede ao mapa para centralizar no GPS.
	const [centralizarGPS, setCentralizarGPS] = useState(0);
	// Endereço buscado no topo: pin + cota dele no mapa (não é rota).
	const [pontoBusca, setPontoBusca] = useState(null);
	const [buscaAberta, setBuscaAberta] = useState(false);
	const [legendaAberta, setLegendaAberta] = useState(false);
	const [camadaBase, setCamadaBase] = useState("ruas");
	// Altura real da zona do topo (busca + banners + legenda): o painel
	// inferior usa para nunca crescer por cima dela.
	const topoRef = useRef(null);
	const [alturaTopo, setAlturaTopo] = useState(120);
	useEffect(() => {
		const el = topoRef.current;
		if (!el || typeof ResizeObserver === "undefined") return;
		const obs = new ResizeObserver(() => setAlturaTopo(el.offsetHeight + 12));
		obs.observe(el);
		return () => obs.disconnect();
	});

	const nivelAtivoBusca = simulacaoAtiva && cotaSimulada !== null && cotaSimulada !== undefined
		? Number(cotaSimulada)
		: (cotaAtual?.nivel ?? null);

	const selecionarEnderecoBusca = (resultado) => {
		if (!resultado?.coords) return;
		const cotaBruta = resultado.cota;
		const cotaResultado = cotaBruta === null || cotaBruta === undefined || cotaBruta === ""
			? NaN
			: Number(cotaBruta);
		// Cota plausível na régua ANA em Lajeado/Estrela; fora disso é
		// dado quebrado e cai para a estimativa da malha (ou sem dado).
		const cota = Number.isFinite(cotaResultado) && cotaResultado >= 5 && cotaResultado <= 140
			? cotaResultado
			: estimarCotaTerreno(resultado.coords[0], resultado.coords[1], resultado.nome || "", ruas, resultado.cidade || null);
		setPontoBusca({
			nome: resultado.nome,
			detalhe: resultado.detalhe || "",
			coords: resultado.coords,
			cota: cota ?? null,
		});
		setPainelRotaAberto(false);
		setIsSimulando(false);
	};

	const limparRota = () => {
		setDadosRota(null);
		setErroRota(null);
		setPontoOrigem(null);
		setPontoDestino(null);
		setTextoOrigem("");
		setTextoDestino("");
	};

	const carregarClima = async () => {
		try {
			// Consulta em lote na Open-Meteo: Lajeado (Baixo Taquari), Santa Tereza (Rio das Antas) e Guaporé (Cabeceira Norte)
			const resp = await fetch(
				"https://api.open-meteo.com/v1/forecast?latitude=-29.4669,-29.1700,-28.8400&longitude=-51.9611,-51.7300,-51.8900&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m&hourly=temperature_2m,precipitation,precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max&timezone=America%2FSao_Paulo"
			);
			if (resp.ok) {
				const json = await resp.json();
				if (Array.isArray(json) && json.length >= 3) {
					setDadosClima(json[0]); // Lajeado mantém compatibilidade com o restante do app
					setDadosClimaBacia({
						lajeado: json[0],
						santaTereza: json[1],
						guapore: json[2],
					});
				} else {
					setDadosClima(json);
				}
			}
		} catch (e) {
			console.warn("Erro ao buscar dados de previsão meteorológica:", e);
		}
	};

	// Última leitura aceita, para a guarda de coerência nível x tendência
	const ultimaLeituraRef = useRef(null);

	// Última leitura oficial guardada no aparelho. Recente (<= 45 min),
	// é exibida na abertura, sem travar em "Carregando" enquanto a fonte
	// lenta responde. Com mais de 45 min ela NÃO vira o número principal
	// (caso 2026-12-15: abriu com 14,74 m das 07:00, há 2h23, enquanto
	// produção já servia 14,89 m das 09:00): a tela fica sem número,
	// "atualizando…", e a guardada só aparece rotulada antiga se o fetch
	// falhar. Acima de 7 dias, descarta. Ver decidirLeituraGuardada.
	const CHAVE_ULTIMA_LEITURA = "floodway_ultima_leitura_oficial";
	// Guardada antiga aguardando o fetch: fallback se a fonte falhar.
	const leituraGuardadaAntigaRef = useRef(null);

	const aplicarCota = (data, { doCacheLocal = false, atualizando = doCacheLocal } = {}) => {
		if (!data || !data.nivel) return false;
		const normalizada = normalizarTendencia(
			comIdadeRecalculada({ ...data, _recebidoEm: Date.now(), atualizando }),
			ultimaLeituraRef.current
		);
		ultimaLeituraRef.current = normalizada;
		setCotaAtual(normalizada);
		setCotaReal(normalizada.nivel);
		// Leitura oficial (inicial, cache ou sincronização de 3 min) nunca
		// sobrescreve um nível simulado pelo usuário.
		if (!simulacaoAtivaRef.current) {
			setCotaSimulada(normalizada.nivel);
		}
		if (!doCacheLocal) {
			try {
				localStorage.setItem(CHAVE_ULTIMA_LEITURA, JSON.stringify({
					nivel: normalizada.nivel,
					tendencia: normalizada.tendencia,
					velocidade_cm_h: normalizada.velocidade_cm_h,
					velocidade_formatada: normalizada.velocidade_formatada,
					data_leitura: normalizada.data_leitura,
					fonte: normalizada.fonte,
				}));
			} catch (e) { /* armazenamento indisponível: segue sem cache local */ }
		}
		return true;
	};

	const exibirUltimaLeituraGuardada = () => {
		try {
			const guardada = JSON.parse(localStorage.getItem(CHAVE_ULTIMA_LEITURA) || "null");
			const decisao = decidirLeituraGuardada(guardada);
			if (decisao.acao === "descartar") {
				localStorage.removeItem(CHAVE_ULTIMA_LEITURA);
				return;
			}
			if (decisao.acao === "exibir") {
				aplicarCota(guardada, { doCacheLocal: true });
				return;
			}
			if (decisao.acao === "aguardar") {
				// Antiga demais para protagonizar: sem número principal,
				// só o estado honesto de atualização, até a fonte responder.
				// Se o fetch falhar, carregarCota exibe esta guardada
				// rotulada antiga — melhor que "— m" sem explicação.
				leituraGuardadaAntigaRef.current = guardada;
				setCotaAtual({ atualizando: true });
			}
		} catch (e) { /* sem leitura guardada: aguarda a fonte como antes */ }
	};

	// Fetch falhou e nada está exibido: aí sim a guardada antiga aparece,
	// rotulada com horário e idade (comIdadeRecalculada marca
	// desatualizada e corta a tendência acima de 120 min), já sem o
	// "atualizando…" porque a tentativa terminou.
	const exibirGuardadaAntigaAposFalha = () => {
		const guardada = leituraGuardadaAntigaRef.current;
		if (!guardada || ultimaLeituraRef.current) return false;
		leituraGuardadaAntigaRef.current = null;
		return aplicarCota(guardada, { doCacheLocal: true, atualizando: false });
	};

	const carregarCota = async () => {
		// Fonte única: /api/cota lê direto da telemetria oficial ANA/SGB
		// (estação Porto de Estrela 86879300). Sem fallback para agregadores:
		// se a fonte oficial falhar, mantém a última leitura aceita e a
		// interface mostra a indisponibilidade.
		try {
			const resp = await fetch('/api/cota');
			const data = await resp.json().catch(() => null);
			if (resp.ok && aplicarCota(data)) {
				leituraGuardadaAntigaRef.current = null;
				return;
			}
			console.warn("Leitura oficial indisponível no momento:", data?.mensagem || resp.status);
			if (exibirGuardadaAntigaAposFalha()) {
				return;
			}
			if (data && !ultimaLeituraRef.current) {
				setCotaAtual(data);
			} else if (ultimaLeituraRef.current) {
				// Mantém a última leitura aceita, sem o "atualizando…".
				const mantida = comIdadeRecalculada({ ...ultimaLeituraRef.current, atualizando: false });
				ultimaLeituraRef.current = mantida;
				setCotaAtual(mantida);
			}
		} catch (e) {
			console.warn("Erro ao sincronizar cota via /api/cota:", e);
			if (exibirGuardadaAntigaAposFalha()) {
				return;
			}
			if (ultimaLeituraRef.current?.atualizando) {
				const mantida = comIdadeRecalculada({ ...ultimaLeituraRef.current, atualizando: false });
				ultimaLeituraRef.current = mantida;
				setCotaAtual(mantida);
			}
		}
	};

	const carregarRuas = async () => {
		// 1. Carrega imediatamente o JSON local estático (/ruas_calibradas.json) que é servido pela CDN da Vercel em milissegundos
		try {
			const localData = await carregarRuasCalibradasLajeado();
			if (localData) {
				if (Array.isArray(localData) && localData.length > 0) {
					setRuas(localData);

					// Auto-correção e recalibração precisa de residência e pontos monitorados no LocalStorage
					setUsuario((prevUser) => {
						if (!prevUser) return prevUser;
						let houveMudanca = false;
						let userCorrigido = { ...prevUser };

						// 1. Corrige cota da residência se for fallback ou diferente da malha real calibrada
						if (userCorrigido.residencia) {
							const res = userCorrigido.residencia;
							const coords = res.coords || (res.lat && res.lon ? [res.lat, res.lon] : null);
							if (coords) {
								if (!res.cota || res.cota === 20.0 || res.cota === 22.0 || res.cota === 24.0 || res.cota === 29.2) {
									const cotaRealCalculada = estimarCotaTerreno(coords[0], coords[1], res.endereco || "", localData);
									if (cotaRealCalculada && cotaRealCalculada !== res.cota) {
										userCorrigido.residencia = {
											...res,
											cota: cotaRealCalculada,
										};
										houveMudanca = true;
									}
								}
							}
						}

						// 2. Corrige e recalibra pontos de interesse monitorados pelo usuário
						if (Array.isArray(userCorrigido.pontosInteresse)) {
							const pontosAtualizados = userCorrigido.pontosInteresse.map((pt) => {
								if (pt.coords && Array.isArray(pt.coords)) {
									const cotaAtual = Number(pt.cota);
									if (!cotaAtual || cotaAtual === 20.0 || cotaAtual === 24.0 || cotaAtual === 29.2) {
										const cotaCalculada = estimarCotaTerreno(pt.coords[0], pt.coords[1], pt.endereco || pt.nome, localData);
										if (cotaCalculada && cotaCalculada !== cotaAtual) {
											houveMudanca = true;
											return {
												...pt,
												cota: cotaCalculada,
											};
										}
									}
								}
								return pt;
							});
							if (houveMudanca) {
								userCorrigido.pontosInteresse = pontosAtualizados;
							}
						}

						if (houveMudanca) {
							localStorage.setItem("usuario_sentinela", JSON.stringify(userCorrigido));
							if (prevUser.email) {
								localStorage.setItem(`dados_perfil_${prevUser.email}`, JSON.stringify(userCorrigido));
							}
							return userCorrigido;
						}
						return prevUser;
					});

					return;
				}
			}
		} catch (err) {
			console.warn("Base local /ruas_calibradas.json falhou, tentando API:", err);
		}

		// 2. Fallback caso a CDN local não responda
		try {
			const resp = await fetch(`${API_BASE}/api/v1/ruas/`);
			if (resp.ok) {
				const data = await resp.json();
				const lista =
					data.ruas && Array.isArray(data.ruas)
						? data.ruas
						: Array.isArray(data)
							? data
							: [];
				if (lista.length > 0) {
					setRuas(lista);
				}
			}
		} catch (e) {
			console.error("Falha ao obter ruas da API remota:", e);
		}
	};

	useEffect(() => {
		// Carga inicial: leitura guardada recente aparece na hora; antiga
		// (> 45 min) não vira número principal — aguarda a fonte oficial
		// e só aparece rotulada antiga se o fetch falhar.
		exibirUltimaLeituraGuardada();
		carregarCota();
		carregarRuas();
		carregarClima();

		// Sincroniza dados da conta se houver token ativo
		const token = localStorage.getItem("sentinela_token");
		if (token) {
			fetch(`${API_BASE}/api/v1/auth/me/`, {
				headers: { Authorization: `Token ${token}` },
			})
				.then((r) => (r.ok ? r.json() : null))
				.then((d) => {
					if (d && d.usuario) {
						setUsuario(d.usuario);
						localStorage.setItem("usuario_sentinela", JSON.stringify(d.usuario));
					}
				})
				.catch(() => {});
		}

		// Robô do Frontend: Sincroniza a cota automaticamente a cada 3 minutos
		const intervalo = setInterval(() => {
			carregarCota();
			carregarClima();
		}, 180000);

		return () => clearInterval(intervalo);
	}, []);

	const irParaPagina = (pag) => {
		setPaginaAtiva(pag);
		trackPageView(pag || 'mapa');
		if (typeof window !== "undefined") {
			const rotas = {
				portal: "/portal",
				sobre: "/sobre",
				politica: "/politica-de-privacidade",
				termos: "/termos-de-uso",
				analytics: "/analytics",
				mapa: "/mapa",
			};
			if (pag && rotas[pag]) {
				window.history.pushState(null, "", rotas[pag]);
			} else if (pag === null) {
				window.history.pushState(null, "", "/");
			} else {
				window.history.pushState(null, "", "/");
			}
		}
	};

	const voltarAoMapa = () => {
		irParaPagina(null);
	};

	if (paginaAtiva === "portal") {
		return (
			<>
				{/* Respiro no fim da página para a barra inferior não cobrir conteúdo */}
				<div style={{ paddingBottom: "calc(var(--nc-nav-total, 64px) + 16px)" }}>
					<PortalEditorialPage
						cotaAtual={cotaAtual}
						onIniciarNavegacao={() => irParaPagina(null)}
						onAbrirPolitica={() => irParaPagina("politica")}
						onAbrirTermos={() => irParaPagina("termos")}
						onAbrirAnalytics={() => irParaPagina("analytics")}
						onAbrirAlertas={() => {
							setMotivoAuth("alertas");
							setModalAuthAberto(true);
						}}
					/>
				</div>
				<CookieConsentBanner onAbrirPolitica={() => irParaPagina("politica")} />
				{/* A barra inferior continua no Guia, igual às demais telas */}
				<BottomNavigation
					abaAtiva="info"
					usuario={usuario}
					isSimulando={isSimulando}
					painelRotaAberto={false}
					onMapaClick={() => {
						setPainelRotaAberto(false);
						setIsSimulando(false);
						irParaPagina(null);
					}}
					onRotasClick={() => {
						irParaPagina(null);
						setPainelRotaAberto(true);
						setIsSimulando(false);
					}}
					onSimularClick={() => {
						irParaPagina(null);
						setPainelRotaAberto(false);
						setIsSimulando(true);
					}}
					onInfoClick={() => {}}
					onContaClick={() => {
						if (usuario) setModalPerfilAberto(true);
						else setModalAuthAberto(true);
					}}
					onGraficosClick={() => {}}
				/>
				<AuthLGPDModal
					isOpen={modalAuthAberto}
					motivo={motivoAuth}
					onClose={() => setModalAuthAberto(false)}
					onLoginSucesso={(novoUser) => {
						setUsuario(novoUser);
						if (!novoUser?.residencia) setModalCasaAberto(true);
					}}
				/>
				<PerfilLGPDModal
					isOpen={modalPerfilAberto}
					onClose={() => setModalPerfilAberto(false)}
					usuario={usuario}
					onLogout={() => setUsuario(null)}
					onUsuarioAtualizado={(atualizado) => setUsuario(atualizado)}
					onAbrirConfigCasa={() => {
						irParaPagina(null);
						setModalCasaAberto(true);
					}}
					cotaAtual={cotaAtual?.nivel ?? cotaReal ?? null}
					onAbrirPolitica={() => irParaPagina("politica")}
					onAbrirSobre={() => irParaPagina("sobre")}
					onAbrirTermos={() => irParaPagina("termos")}
					onAbrirAnalytics={() => irParaPagina("analytics")}
					onAtivarModoTeste={() => atualizarCotaSimulada(24.5)}
				/>
			</>
		);
	}

	if (paginaAtiva === "analytics") {
		return <AnalyticsDashboard onVoltar={voltarAoMapa} />;
	}

	if (paginaAtiva === "politica") {
		return <PoliticaPrivacidadePage onVoltar={voltarAoMapa} />;
	}

	if (paginaAtiva === "sobre") {
		return <SobrePage onVoltar={voltarAoMapa} />;
	}

	if (paginaAtiva === "termos") {
		return <TermosUsoPage onVoltar={voltarAoMapa} />;
	}

	return (
		<div className="relative w-full overflow-hidden bg-[#04303f] select-none" style={{ height: "100dvh" }}>
			<MapaInterativo
				cotaAtual={cotaAtual}
				cotaSimulada={cotaSimulada}
				setCotaSimulada={atualizarCotaSimulada}
				simulacaoAtiva={simulacaoAtiva}
				ruas={ruas}
				className="absolute inset-0 z-0"
				isSimulando={isSimulando}
				setIsSimulando={setIsSimulando}
				painelRotaAberto={painelRotaAberto}
				setPainelRotaAberto={setPainelRotaAberto}
				pontoOrigem={pontoOrigem}
				pontoDestino={pontoDestino}
				dadosRota={dadosRota}
				setDadosRota={setDadosRota}
				calculandoRota={calculandoRota}
				setCalculandoRota={setCalculandoRota}
				setErroRota={setErroRota}
				usuario={usuario}
				setUsuario={setUsuario}
				modalCasaAberto={modalCasaAberto}
				setModalCasaAberto={setModalCasaAberto}
				onGpsCapturado={(coords) => setLocalizacaoGPS(coords)}
				onGpsLoadingChange={(loading) => setObtendoGPS(loading)}
				camadaBase={camadaBase}
				alturaTopo={alturaTopo}
				pontoBusca={pontoBusca}
				localizacaoGPSProp={localizacaoGPS}
				centralizarGPS={centralizarGPS}
			/>

			{/* ZONA DO TOPO — regra anti-sobreposição: tudo que flutua sobre
			    o mapa vive nesta pilha, em fluxo. Busca, banners e legenda
			    empilham; nada nasce com top fixo por cima de outra peça.
			    A cota vive uma única vez, na faixa inferior do painel. */}
			<div ref={topoRef} className="fixed left-3 right-3 z-[1200] max-w-md mx-auto flex flex-col gap-2 pointer-events-none" style={{ top: "calc(12px + env(safe-area-inset-top))" }}>
				<TopSearchBar
					temRotaAtiva={!!dadosRota || !!pontoOrigem || !!pontoDestino}
					onLimparRota={limparRota}
					onSelecionarEndereco={selecionarEnderecoBusca}
					resultadoNome={pontoBusca?.nome || ""}
					onLimparResultado={() => setPontoBusca(null)}
					onAbertaChange={setBuscaAberta}
				/>
				{pontoBusca && (
					<div className="nc-legenda pointer-events-auto" aria-label="Cota do endereço buscado">
						{pontoBusca.cota !== null ? (
							<p className="text-[13px] text-[#17251f] leading-snug">
								Cota estimada aqui:{" "}
								<strong className="text-[#0b7a6b] text-[16px]">
									{pontoBusca.cota.toFixed(1).replace(".", ",")} m (±1,0 m)
								</strong>
								{nivelAtivoBusca !== null && (
									<span className="font-semibold text-[#5d6b60]">
										{" "}· folga estimada de {formatarMargemFaixa(pontoBusca.cota, nivelAtivoBusca)} neste nível
										{simulacaoAtiva ? " (simulação)" : ""}
									</span>
								)}
							</p>
						) : (
							<p className="text-[13px] font-semibold text-[#5d6b60] leading-snug">
								Sem dado de cota neste endereço — trate como incerto.
							</p>
						)}
						<button
							type="button"
							onClick={() => {
								setPontoDestino(pontoBusca.coords);
								setTextoDestino(pontoBusca.nome);
								setPainelRotaAberto(true);
								setIsSimulando(false);
							}}
							className="mt-2 bg-[#04303f] text-white font-extrabold text-[12.5px] px-3.5 py-2 rounded-xl active:scale-[0.99] transition"
						>
							Traçar rota até aqui
						</button>
					</div>
				)}
				{!buscaAberta && (
				<div className="flex items-start gap-2">
					{/* Slot de banners: empilham em fluxo, nunca sobrepostos.
					    Prioridade: simulação > atualização > cookies > instalação.
					    Instalação some durante simulação e emergência. */}
					<div className="flex-1 min-w-0 flex flex-col gap-2">
						{simulacaoAtiva && cotaReal !== null && cotaSimulada !== null && Math.abs(cotaSimulada - cotaReal) > 0.05 && (
							<AlertaSimulacaoAtiva
								cotaSimulada={cotaSimulada}
								cotaReal={cotaReal}
								usuario={usuario}
								ruas={ruas}
								onResetarCota={voltarAoNivelReal}
								onAbrirRotas={() => {
									setPainelRotaAberto(true);
									setIsSimulando(false);
								}}
							/>
						)}
						<AutoUpdateNotifier />
						<CookieConsentBanner emFluxo onAbrirPolitica={() => irParaPagina("politica")} />
						{!simulacaoAtiva && <InstallPWABanner />}
					</div>
					{/* Trilho de ações do mapa: GPS e legenda, quadrados de 48px */}
					<div className="flex flex-col gap-2 shrink-0">
						<button
							type="button"
							disabled={obtendoGPS}
							onClick={() => {
								if (!("geolocation" in navigator)) {
									alert("Geolocalização não é suportada pelo seu dispositivo.");
									return;
								}
								setObtendoGPS(true);
								navigator.geolocation.getCurrentPosition(
									(pos) => {
										const coords = [pos.coords.latitude, pos.coords.longitude];
										setLocalizacaoGPS(coords);
										setObtendoGPS(false);
										// A mira centraliza o mapa onde a pessoa está.
										// Não abre rotas nem redefine a origem sozinha.
										setCentralizarGPS((c) => c + 1);
									},
									() => {
										setObtendoGPS(false);
										alert("Por favor, autorize o acesso à localização nas configurações do seu navegador para ver sua posição no mapa.");
									},
									{ enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
								);
							}}
							className={`nc-topo-btn pointer-events-auto ${obtendoGPS ? "ativo" : ""}`}
							title="Minha localização"
							aria-label="Minha localização"
						>
							<IconeGPS size={22} className={obtendoGPS ? "animate-pulse" : ""} />
						</button>
						<button
							type="button"
							onClick={() => setLegendaAberta((v) => !v)}
							className={`nc-topo-btn pointer-events-auto ${legendaAberta ? "ativo" : ""}`}
							title="Legenda das ruas"
							aria-label="Legenda das ruas"
							aria-expanded={legendaAberta}
						>
							<IconeLegenda size={22} />
						</button>
					</div>
				</div>
				)}
				{legendaAberta && !buscaAberta && (
					<div className="nc-legenda pointer-events-auto" aria-label="Legenda das ruas no mapa">
						<div className="linha"><span className="traco" style={{ background: "#177245" }} /> sem bloqueio conhecido</div>
						<div className="linha"><span className="traco" style={{ background: "#a85b06" }} /> trecho incerto (±1,0 m)</div>
						<div className="linha"><span className="traco tracejado" /> bloqueado neste nível</div>
						<div className="linha"><span className="traco" style={{ background: "#8a958c" }} /> sem dado de cota</div>
						<div className="mt-2 pt-2 border-t border-[#ddd3ba] flex items-center gap-2">
							<span className="text-[11px] font-bold text-[#5d6b60]">Mapa:</span>
							<button type="button" onClick={() => setCamadaBase("ruas")} aria-pressed={camadaBase === "ruas"} className={`text-[11px] font-extrabold px-2.5 py-1.5 rounded-lg border-[1.5px] ${camadaBase === "ruas" ? "bg-[#04303f] text-white border-[#04303f]" : "bg-white text-[#04303f] border-[#ddd3ba]"}`}>Ruas</button>
							<button type="button" onClick={() => setCamadaBase("topografia")} aria-pressed={camadaBase === "topografia"} className={`text-[11px] font-extrabold px-2.5 py-1.5 rounded-lg border-[1.5px] ${camadaBase === "topografia" ? "bg-[#04303f] text-white border-[#04303f]" : "bg-white text-[#04303f] border-[#ddd3ba]"}`}>Topografia</button>
						</div>
					</div>
				)}
			</div>

			{/* Painel Inferior Deslizante */}
			<MetricsBottomSheet
				cotaReal={cotaAtual?.nivel ?? null}
				cotaAtual={cotaAtual}
				velocidade_cm_h={cotaAtual?.velocidade_cm_h}
				velocidade_formatada={cotaAtual?.velocidade_formatada}
				cotaSimulada={cotaSimulada}
				setCotaSimulada={atualizarCotaSimulada}
				simulacaoAtiva={simulacaoAtiva}
				setSimulacaoAtiva={atualizarSimulacaoAtiva}
				onVoltarAoNivelReal={voltarAoNivelReal}
				isSimulando={isSimulando}
				setIsSimulando={setIsSimulando}
				temperatura={dadosClima?.current?.temperature_2m !== undefined ? `${Math.round(dadosClima.current.temperature_2m)}°` : "—°"}
				onAbrirClima={() => setModalClimaAberto(true)}
				onAbrirAuth={() => { setMotivoAuth("alertas"); setModalAuthAberto(true); }}
				usuario={usuario}
				// Props de Rotas
				textoOrigem={textoOrigem}
				setTextoOrigem={setTextoOrigem}
				textoDestino={textoDestino}
				setTextoDestino={setTextoDestino}
				pontoOrigem={pontoOrigem}
				setPontoOrigem={setPontoOrigem}
				pontoDestino={pontoDestino}
				setPontoDestino={setPontoDestino}
				dadosRota={dadosRota}
				setDadosRota={setDadosRota}
				calculandoRota={calculandoRota}
				setCalculandoRota={setCalculandoRota}
				erroRota={erroRota}
				onLimparRota={limparRota}
				localizacaoGPS={localizacaoGPS}
				obtendoGPS={obtendoGPS}
				ruas={ruas}
				onCapturarGPS={(callback) => {
					if (!("geolocation" in navigator)) {
						alert("Geolocalização não suportada.");
						return;
					}
					setObtendoGPS(true);
					navigator.geolocation.getCurrentPosition(
						(pos) => {
							const coords = [pos.coords.latitude, pos.coords.longitude];
							setLocalizacaoGPS(coords);
							setObtendoGPS(false);
							if (callback) callback(coords);
						},
						(err) => {
							setObtendoGPS(false);
							alert("Não foi possível obter o sinal do GPS.");
						},
						{ enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
					);
				}}
				// Controle de Vista
				alturaTopo={alturaTopo}
				abaAtiva={isSimulando ? "simular" : painelRotaAberto ? "rotas" : "mapa"}
				className="absolute bottom-0 left-0 right-0 z-20"
			/>

			{/* Barra de Navegação Inferior */}
			<BottomNavigation
				className="absolute bottom-0 left-0 right-0 z-30"
				abaAtiva={paginaAtiva || (isSimulando ? "simular" : painelRotaAberto ? "rotas" : "mapa")}
				onMapaClick={() => {
					setPainelRotaAberto(false);
					setIsSimulando(false);
					setPaginaAtiva(null);
				}}
				onRotasClick={() => {
					// Rota segura é livre, sem cadastro; conta só para salvar/alertas
					// Não desliga a simulação se ela estiver ativa! A rota respeita a cota simulada
					setPaginaAtiva(null);
					setPainelRotaAberto(true);
					setIsSimulando(false);
				}}
				onInfoClick={() => irParaPagina("portal")}
				usuario={usuario}
				onContaClick={() => {
					if (usuario) {
						setModalPerfilAberto(true);
					} else {
						setModalAuthAberto(true);
					}
				}}
				onGraficosClick={() => {}}
				onSimularClick={() => {
					setPaginaAtiva(null);
					setPainelRotaAberto(false);
					setIsSimulando(!isSimulando);
				}}
				isSimulando={isSimulando}
				painelRotaAberto={painelRotaAberto}
			/>

			{/* Modais Globais de Autenticação e Perfil LGPD */}
			<AuthLGPDModal
				isOpen={modalAuthAberto}
				motivo={motivoAuth}
				onClose={() => setModalAuthAberto(false)}
				onLoginSucesso={(novoUser) => {
					setUsuario(novoUser);
					if (!novoUser?.residencia) {
						setModalCasaAberto(true);
					}
				}}
			/>

			<PerfilLGPDModal
				isOpen={modalPerfilAberto}
				onClose={() => setModalPerfilAberto(false)}
				usuario={usuario}
				onLogout={() => setUsuario(null)}
				onUsuarioAtualizado={(atualizado) => setUsuario(atualizado)}
				onAbrirConfigCasa={() => setModalCasaAberto(true)}
				cotaAtual={cotaAtual?.nivel ?? cotaReal ?? null}
				onAbrirPolitica={() => irParaPagina("politica")}
				onAbrirSobre={() => irParaPagina("sobre")}
				onAbrirTermos={() => irParaPagina("termos")}
				onAbrirAnalytics={() => irParaPagina("analytics")}
				onAtivarModoTeste={() => {
					atualizarCotaSimulada(24.5);
				}}
			/>

			<PrevisaoClimaModal
				isOpen={modalClimaAberto}
				onClose={() => setModalClimaAberto(false)}
				dadosClima={dadosClima}
				dadosClimaBacia={dadosClimaBacia}
			/>
		</div>
	);
}

export default App;
