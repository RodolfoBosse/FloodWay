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
import AvisoWidget from "./components/common/AvisoWidget";
import AlertaSimulacaoAtiva from "./components/common/AlertaSimulacaoAtiva";
import AnalyticsDashboard from "./components/admin/AnalyticsDashboard";
import PoliticaPrivacidadePage from "./components/pages/PoliticaPrivacidadePage";
import SobrePage from "./components/pages/SobrePage";
import TermosUsoPage from "./components/pages/TermosUsoPage";
import PortalEditorialPage from "./components/pages/PortalEditorialPage";
import WidgetPage from "./components/pages/WidgetPage";
import { estimarCotaTerreno, carregarRuasCalibradasLajeado } from "./services/locaisLajeado";
import { montarLugarDoMapa } from "./services/selecaoMapa";
import { trackPageView, trackSimulacao } from "./services/telemetryTracker";
import { IconeGPS, IconeLegenda, IconeMancha } from './components/icons';
import { estadoMancha, linhasLegendaMancha, linhaCurtaLegendaMancha } from "./services/manchaOficial";
import { normalizarTendencia, comIdadeRecalculada, deveRecarregarAoRetomar, atrasoNovaTentativaCotaMs, FETCH_COTA_TIMEOUT_MS, parseDataLeitura, LIMIARES_COTA, statusCota, formatarMargemFaixa } from "./services/cotas";
import { registrarWebPushServerSide, observarConcessaoNotificacao, dispararAlertaLocal } from "./services/notificationService";
import { decidirSincronizacaoSessao, usuarioCacheValido, limparSessaoLocal } from "./services/sessao";
import { urlClimaBacia, interpretarRespostaClima } from "./services/climaBacia";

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
			if (path.includes("widget")) return "widget";
			if (path.includes("portal") || path.includes("guia")) return "portal";
			if (path === "/mapa" || path === "/") return null;
		}
		return null;
	});

	// Autenticação Real com LGPD
	const [usuario, setUsuario] = useState(() => {
		try {
			// Cache sem token não é login (caso 2026-12-15): não exibir
			// conta que o servidor não reconhece.
			const salvo = localStorage.getItem("usuario_sentinela");
			const parsed = salvo ? JSON.parse(salvo) : null;
			return usuarioCacheValido(parsed, localStorage.getItem("sentinela_token")) ? parsed : null;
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
			if (!registro.ok && registro.motivo === "sem-sessao") {
				// Sessão morta no servidor: a tela deixa de fingir login.
				setUsuario(null);
			}
			if (registro.ok && avisar) {
				dispararAlertaLocal(
					"Alertas ativados neste aparelho",
					"Você permitiu as notificações e o Na Cota concluiu a ativação. Este aparelho será avisado quando o rio mudar de situação: Atenção (15 m), Alerta (17 m), Inundação (19 m) e ao sair dessas cotas.",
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
	// Selecionar lugar salvo tocando no mapa: a conta fecha, o mapa
	// captura o toque e a conta reabre com o formulário preenchido.
	const [selecaoLugarAtiva, setSelecaoLugarAtiva] = useState(false);
	const [pontoLugarMapa, setPontoLugarMapa] = useState(null);
	const [legendaAberta, setLegendaAberta] = useState(false);
	const [camadaBase, setCamadaBase] = useState("ruas");
	// Mancha oficial progressiva: nasce ligada (desenho aprovado), a
	// preferência da pessoa fica guardada neste aparelho.
	const [manchaLigada, setManchaLigada] = useState(() => {
		try { return localStorage.getItem("nc-mancha-oficial") !== "desligada"; }
		catch { return true; }
	});
	const alternarMancha = () => {
		setManchaLigada((v) => {
			try { localStorage.setItem("nc-mancha-oficial", v ? "desligada" : "ligada"); } catch { /* sem storage, vale na sessão */ }
			return !v;
		});
	};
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
			// Consulta em lote na Open-Meteo (9 pontos): sub-bacias (Antas,
			// Carreiro, Guaporé, Forqueta) + Muçum, Encantado, Roca Sales,
			// Arroio do Meio e Lajeado — pontos e coordenadas em
			// services/climaBacia.js.
			const resp = await fetch(urlClimaBacia());
			if (resp.ok) {
				const json = await resp.json();
				const porId = interpretarRespostaClima(json);
				setDadosClima(porId.lajeado); // Lajeado mantém compatibilidade com o restante do app
				setDadosClimaBacia(porId);
			}
		} catch (e) {
			console.warn("Erro ao buscar dados de previsão meteorológica:", e);
		}
	};

	// Última leitura aceita, para a guarda de coerência nível x tendência
	const ultimaLeituraRef = useRef(null);

	// Arquitetura (decisão de Rodolfo, 2026-12-15): o app é só o
	// display do backend. O motor de leitura roda no servidor
	// (aquecedor programado + KV) e /api/cota responde na hora com a
	// última leitura do servidor, idade declarada. O aparelho NÃO
	// guarda número para protagonizar a abertura — a leitura guardada
	// no localStorage era a causa de abrir com número de horas atrás
	// (09:23 e 10:34 de 2026-12-15), independente de conta ou celular.
	// Sem resposta do servidor: sem número, "atualizando…", e nova
	// tentativa com espera crescente — nunca um número do aparelho.
	const CHAVE_LEITURA_ANTIGA_APARELHO = "floodway_ultima_leitura_oficial";
	// Busca da cota: uma por vez, com registro da última tentativa e
	// nova tentativa agendada após falha (ver atrasoNovaTentativaCotaMs).
	const buscaCotaEmAndamentoRef = useRef(false);
	const ultimaBuscaCotaRef = useRef(null);
	const tentativasFalhaCotaRef = useRef(0);
	const timerNovaTentativaCotaRef = useRef(null);
	// Espelho do que está exibido, para decidir sem depender de render.
	const cotaExibidaRef = useRef(null);
	// Relógio de 1 min: idade da leitura na faixa não congela com a tela.
	const [, setTickRelogio] = useState(0);

	const idadeLeituraExibidaMin = () => {
		const data = parseDataLeitura(cotaExibidaRef.current?.data_leitura);
		return data ? Math.max(0, Math.round((Date.now() - data.getTime()) / 60000)) : null;
	};

	const aplicarCota = (data, { atualizando = false } = {}) => {
		if (!data || !data.nivel) return false;
		const normalizada = normalizarTendencia(
			comIdadeRecalculada({ ...data, _recebidoEm: Date.now(), atualizando }),
			ultimaLeituraRef.current
		);
		ultimaLeituraRef.current = normalizada;
		cotaExibidaRef.current = normalizada;
		setCotaAtual(normalizada);
		setCotaReal(normalizada.nivel);
		// Leitura oficial nunca sobrescreve um nível simulado pelo usuário.
		if (!simulacaoAtivaRef.current) {
			setCotaSimulada(normalizada.nivel);
		}
		return true;
	};

	// Falha ao falar com o servidor: mantém o que o servidor já tinha
	// mostrado nesta sessão (com idade e "atualizando…") ou fica sem
	// número; agenda nova tentativa enquanto não houver leitura
	// recente exibida. Em segundo plano não agenda: a retomada busca.
	const aposFalhaCota = () => {
		const exibida = cotaExibidaRef.current;
		if (exibida?.nivel) {
			const mantida = comIdadeRecalculada({ ...exibida, atualizando: true });
			cotaExibidaRef.current = mantida;
			setCotaAtual(mantida);
		} else {
			setCotaAtual({ atualizando: true });
		}
		const idade = idadeLeituraExibidaMin();
		if (idade !== null && idade < 30) return; // recente: intervalo de 3 min basta
		if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
		clearTimeout(timerNovaTentativaCotaRef.current);
		const atraso = atrasoNovaTentativaCotaMs(tentativasFalhaCotaRef.current);
		tentativasFalhaCotaRef.current += 1;
		timerNovaTentativaCotaRef.current = setTimeout(() => carregarCota("nova-tentativa"), atraso);
	};

	const carregarCota = async (motivo = "intervalo") => {
		if (buscaCotaEmAndamentoRef.current) return;
		buscaCotaEmAndamentoRef.current = true;
		ultimaBuscaCotaRef.current = Date.now();
		// Ao entrar/retomar com leitura exibida antiga (> 45 min, página
		// congelada em segundo plano), o número velho sai de cena até o
		// servidor responder — display do backend, não do aparelho.
		const idadeAntes = idadeLeituraExibidaMin();
		if ((motivo === "retomada" || motivo === "abertura") && idadeAntes !== null && idadeAntes > 45) {
			cotaExibidaRef.current = null;
			setCotaReal(null);
			setCotaAtual({ atualizando: true });
		} else if (!cotaExibidaRef.current?.nivel) {
			setCotaAtual({ atualizando: true });
		}
		try {
			const resp = await fetch('/api/cota', { signal: AbortSignal.timeout(FETCH_COTA_TIMEOUT_MS) });
			const data = await resp.json().catch(() => null);
			if (resp.ok && aplicarCota(data)) {
				tentativasFalhaCotaRef.current = 0;
				// Leitura do servidor já com >= 30 min (ritmo de publicação
				// da ANA / aquecedor): confere de novo em 60 s para pegar o
				// próximo ciclo do motor sem esperar o intervalo de 3 min.
				const idade = idadeLeituraExibidaMin();
				if (idade !== null && idade >= 30 && document.visibilityState === "visible") {
					clearTimeout(timerNovaTentativaCotaRef.current);
					timerNovaTentativaCotaRef.current = setTimeout(() => carregarCota("conferir-motor"), 60000);
				}
				return;
			}
			console.warn("Leitura do servidor indisponível no momento:", data?.mensagem || resp.status);
			aposFalhaCota();
		} catch (e) {
			console.warn("Erro ao sincronizar cota via /api/cota:", e);
			aposFalhaCota();
		} finally {
			buscaCotaEmAndamentoRef.current = false;
		}
	};

	const carregarRuas = async () => {
		// JSON local estático (/ruas_calibradas.json) servido pela CDN da Vercel em milissegundos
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
							// Recalibração é só exibição: o cache usuario_sentinela
							// continua espelho do servidor, sem escrita local.
							return userCorrigido;
						}
						return prevUser;
					});

					return;
				}
			}
		} catch (err) {
			// Sem fallback para o Django aposentado: a malha é o JSON
			// local calibrado; se ele falhar, ruas fica vazia (sem dado),
			// nunca uma lista de outro backend.
			console.warn("Base local /ruas_calibradas.json falhou:", err);
		}
	};

	useEffect(() => {
		// Abertura: display do backend. Apaga a leitura que versões
		// antigas guardavam no aparelho e busca a do servidor, que
		// responde na hora com idade declarada.
		try { localStorage.removeItem(CHAVE_LEITURA_ANTIGA_APARELHO); } catch (e) { /* sem armazenamento */ }
		carregarCota("abertura");
		carregarRuas();
		carregarClima();

		// Sincroniza dados da conta se houver token ativo
		const token = localStorage.getItem("sentinela_token");
		if (token) {
			fetch(`${API_BASE}/api/v1/auth/me/`, {
				headers: { Authorization: `Token ${token}` },
			})
				.then(async (r) => {
					const decisao = decidirSincronizacaoSessao(r.status);
					if (decisao === "expirada") {
						// Token que o servidor não reconhece (antigo/
						// revogado): limpa e a conta sai da tela, em
						// vez de "logado" que falha ao ativar alerta.
						limparSessaoLocal();
						setUsuario(null);
						return;
					}
					if (decisao !== "valida") return; // rede/5xx: mantém cache
					const d = await r.json().catch(() => null);
					if (d && d.usuario) {
						setUsuario(d.usuario);
						localStorage.setItem("usuario_sentinela", JSON.stringify(d.usuario));
					}
				})
				.catch(() => {});
		}

		// Display vivo: sincroniza com o servidor a cada 3 minutos.
		const intervalo = setInterval(() => {
			carregarCota();
			carregarClima();
		}, 180000);

		// Relógio de 1 min: a idade exibida acompanha o tempo real e,
		// se o timer de 3 min foi congelado em segundo plano, a leitura
		// antiga dispara busca nova ao descongelar.
		const relogio = setInterval(() => {
			setTickRelogio((t) => t + 1);
			const idade = idadeLeituraExibidaMin();
			const desdeBusca = ultimaBuscaCotaRef.current ? Date.now() - ultimaBuscaCotaRef.current : null;
			if (document.visibilityState === "visible" && (idade === null || idade >= 45) && (desdeBusca === null || desdeBusca >= 60000)) {
				carregarCota("relogio");
			}
		}, 60000);

		// Retomada do app instalado: Android congela timers em segundo
		// plano; ao voltar, busca o servidor na hora (caso 2026-12-15
		// 10:34: página retomada exibia leitura das 09:00).
		const aoRetomar = () => {
			const desdeBusca = ultimaBuscaCotaRef.current ? Date.now() - ultimaBuscaCotaRef.current : null;
			if (deveRecarregarAoRetomar({ idadeLeituraMin: idadeLeituraExibidaMin(), msDesdeUltimaBusca: desdeBusca })) {
				carregarCota("retomada");
			}
		};
		const aoMudarVisibilidade = () => {
			if (document.visibilityState === "visible") aoRetomar();
		};
		document.addEventListener("visibilitychange", aoMudarVisibilidade);
		window.addEventListener("pageshow", aoRetomar);
		window.addEventListener("focus", aoRetomar);
		window.addEventListener("online", aoRetomar);

		return () => {
			clearInterval(intervalo);
			clearInterval(relogio);
			clearTimeout(timerNovaTentativaCotaRef.current);
			document.removeEventListener("visibilitychange", aoMudarVisibilidade);
			window.removeEventListener("pageshow", aoRetomar);
			window.removeEventListener("focus", aoRetomar);
			window.removeEventListener("online", aoRetomar);
		};
	}, []);

	const irParaPagina = (pag) => {
		setPaginaAtiva(pag);
		trackPageView(pag || 'mapa');
		if (typeof window !== "undefined") {
			const rotas = {
				portal: "/portal",
				widget: "/widget",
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

	const iniciarSelecaoLugarNoMapa = () => {
		setModalPerfilAberto(false);
		setPainelRotaAberto(false);
		setIsSimulando(false);
		irParaPagina(null);
		setSelecaoLugarAtiva(true);
	};

	const lugarSelecionadoNoMapa = (coords) => {
		setSelecaoLugarAtiva(false);
		const lugar = montarLugarDoMapa(coords[0], coords[1], ruas, estimarCotaTerreno);
		if (lugar) setPontoLugarMapa(lugar);
		setModalPerfilAberto(true);
	};

	const cancelarSelecaoLugarNoMapa = () => {
		setSelecaoLugarAtiva(false);
		setModalPerfilAberto(true);
	};

	if (paginaAtiva === "portal") {
		return (
			<>
				{/* Respiro no fim da página para a barra inferior não cobrir conteúdo */}
				<div className="nc-portal-moldura" style={{ paddingBottom: "calc(var(--nc-nav-total, 64px) + 16px)" }}>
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
						onAbrirWidget={() => irParaPagina("widget")}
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
				onSelecionarNoMapa={iniciarSelecaoLugarNoMapa}
				pontoSelecionadoMapa={pontoLugarMapa}
				onConsumirPontoMapa={() => setPontoLugarMapa(null)}
					onAbrirPolitica={() => irParaPagina("politica")}
					onAbrirSobre={() => irParaPagina("sobre")}
					onAbrirTermos={() => irParaPagina("termos")}
					onAbrirAnalytics={() => irParaPagina("analytics")}
					onAtivarModoTeste={() => atualizarCotaSimulada(24.5)}
				/>
			</>
		);
	}

	if (paginaAtiva === "widget") {
		return (
			<>
				{/* Respiro no fim da página para a barra inferior não cobrir conteúdo */}
				<div className="nc-portal-moldura" style={{ paddingBottom: "calc(var(--nc-nav-total, 64px) + 16px)" }}>
					<WidgetPage
						onIniciarNavegacao={() => irParaPagina(null)}
						onAbrirGuia={() => irParaPagina("portal")}
						onAbrirPolitica={() => irParaPagina("politica")}
						onAbrirTermos={() => irParaPagina("termos")}
					/>
				</div>
				<CookieConsentBanner onAbrirPolitica={() => irParaPagina("politica")} />
				{/* Página própria: a barra continua, mas nenhum item acende
				    (o widget não é parte do Guia — decisão de 19/12/2026) */}
				<BottomNavigation
					abaAtiva="widget"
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
					onInfoClick={() => irParaPagina("portal")}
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
					onSelecionarNoMapa={iniciarSelecaoLugarNoMapa}
					pontoSelecionadoMapa={pontoLugarMapa}
					onConsumirPontoMapa={() => setPontoLugarMapa(null)}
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
				onAbrirAuth={(motivo) => { setMotivoAuth(motivo || "alertas"); setModalAuthAberto(true); }}
				modalCasaAberto={modalCasaAberto}
				setModalCasaAberto={setModalCasaAberto}
				onGpsCapturado={(coords) => setLocalizacaoGPS(coords)}
				onGpsLoadingChange={(loading) => setObtendoGPS(loading)}
				camadaBase={camadaBase}
				manchaLigada={manchaLigada}
				alturaTopo={alturaTopo}
				pontoBusca={pontoBusca}
				localizacaoGPSProp={localizacaoGPS}
				centralizarGPS={centralizarGPS}
				selecaoLugarAtiva={selecaoLugarAtiva}
				onLugarSelecionado={lugarSelecionadoNoMapa}
				onCancelarSelecaoLugar={cancelarSelecaoLugarNoMapa}
			/>

			{/* ZONA DO TOPO — regra anti-sobreposição: tudo que flutua sobre
			    o mapa vive nesta pilha, em fluxo. Busca, banners e legenda
			    empilham; nada nasce com top fixo por cima de outra peça.
			    A cota vive uma única vez, na faixa inferior do painel. */}
			<div ref={topoRef} className="nc-zona-topo fixed left-3 right-3 z-[1200] max-w-md mx-auto flex flex-col gap-2 pointer-events-none" style={{ top: "calc(12px + env(safe-area-inset-top))" }}>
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
					    O aviso do widget vem PRIMEIRO, logo abaixo da busca:
					    na v1 ele nasceu atrás de atualização/cookies/instalação
					    e do painel inferior (66% da tela) e não foi visto no
					    teste real. Ele espera o consentimento para nascer e
					    some em simulação e Atenção+; uma vez exibido, fica
					    até fechar/abrir a página (trava de sessão no
					    componente). A pilha tem teto e rola por dentro, com
					    o aviso fixo no topo dela: banner novo entra embaixo
					    e rola, nunca empurra o aviso para fora da tela nem
					    o desmonta (teste real de 19/12). */}
					<div className="flex-1 min-w-0 flex flex-col gap-2 max-h-[calc(100dvh-190px)] overflow-y-auto overscroll-contain pointer-events-auto pr-0.5 pb-0.5">
						{!simulacaoAtiva && (
							<AvisoWidget cotaAtual={cotaAtual} onAbrirWidget={() => irParaPagina("widget")} />
						)}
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
						<button
							type="button"
							onClick={alternarMancha}
							className={`nc-topo-btn pointer-events-auto ${manchaLigada ? "ativo" : ""}`}
							title={manchaLigada ? "Mancha oficial ligada — tocar para desligar" : "Mancha oficial desligada — tocar para ligar"}
							aria-label="Mancha oficial de inundação"
							aria-pressed={manchaLigada}
						>
							<IconeMancha size={22} />
						</button>
					</div>
				</div>
				)}
				{legendaAberta && !buscaAberta && (
					<div className="nc-legenda pointer-events-auto" aria-label="Legenda das ruas no mapa">
						<div className="linha"><span className="traco" style={{ background: "#177245" }} /> sem bloqueio conhecido</div>
						<div className="linha"><span className="traco" style={{ background: "#a85b06" }} /> trecho incerto (dentro da margem do trecho)</div>
						<div className="linha"><span className="traco tracejado" /> bloqueado neste nível</div>
						<div className="linha"><span className="traco" style={{ background: "#8a958c" }} /> sem dado de cota</div>
						<div className="mt-2 pt-2 border-t border-[#ddd3ba]">
							<div className="flex items-center justify-between gap-2">
								<span className="text-[12px] font-extrabold text-[#17251f]">Mancha oficial</span>
								<button
									type="button"
									onClick={alternarMancha}
									aria-pressed={manchaLigada}
									className={`text-[11px] font-extrabold px-2.5 py-1.5 rounded-lg border-[1.5px] ${manchaLigada ? "bg-[#0277bd] text-white border-[#0277bd]" : "bg-white text-[#04303f] border-[#ddd3ba]"}`}
								>
									{manchaLigada ? "Ligada" : "Desligada"}
								</button>
							</div>
							{manchaLigada && linhasLegendaMancha(estadoMancha(nivelAtivoBusca), nivelAtivoBusca).map((linha) => (
								<p key={linha} className="text-[11px] leading-snug text-[#5d6b60] mt-1">{linha}</p>
							))}
							{!manchaLigada && (
								<p className="text-[11px] leading-snug text-[#5d6b60] mt-1">Área alagada oficial (IPH/UFRGS · SGB) oculta. As ruas bloqueadas continuam valendo.</p>
							)}
						</div>
						<div className="mt-2 pt-2 border-t border-[#ddd3ba] flex items-center gap-2">
							<span className="text-[11px] font-bold text-[#5d6b60]">Mapa:</span>
							<button type="button" onClick={() => setCamadaBase("ruas")} aria-pressed={camadaBase === "ruas"} className={`text-[11px] font-extrabold px-2.5 py-1.5 rounded-lg border-[1.5px] ${camadaBase === "ruas" ? "bg-[#04303f] text-white border-[#04303f]" : "bg-white text-[#04303f] border-[#ddd3ba]"}`}>Ruas</button>
							<button type="button" onClick={() => setCamadaBase("topografia")} aria-pressed={camadaBase === "topografia"} className={`text-[11px] font-extrabold px-2.5 py-1.5 rounded-lg border-[1.5px] ${camadaBase === "topografia" ? "bg-[#04303f] text-white border-[#04303f]" : "bg-white text-[#04303f] border-[#ddd3ba]"}`}>Topografia</button>
						</div>
					</div>
				)}
				{/* Legenda curta da mancha: uma linha, largura do conteúdo,
				    para o azul nunca ficar sem explicação sem cobrir o mapa
				    no celular. Fonte e detalhes ficam na legenda completa. */}
				{manchaLigada && !legendaAberta && !buscaAberta && linhaCurtaLegendaMancha(estadoMancha(nivelAtivoBusca), nivelAtivoBusca) && (
					<div
						className="nc-legenda nc-mancha-curta pointer-events-auto"
						aria-label={`Legenda da mancha oficial: ${linhasLegendaMancha(estadoMancha(nivelAtivoBusca), nivelAtivoBusca).join(" ")}`}
					>
						<span className="nc-mancha-ponto" aria-hidden="true" />
						<span className="truncate">{linhaCurtaLegendaMancha(estadoMancha(nivelAtivoBusca), nivelAtivoBusca)}</span>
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
				onAbrirAuth={(motivo) => { setMotivoAuth(motivo || "alertas"); setModalAuthAberto(true); }}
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
				className="nc-nav-mapa absolute bottom-0 left-0 right-0 z-30"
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
				onSelecionarNoMapa={iniciarSelecaoLugarNoMapa}
				pontoSelecionadoMapa={pontoLugarMapa}
				onConsumirPontoMapa={() => setPontoLugarMapa(null)}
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
