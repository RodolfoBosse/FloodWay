import React, { useState, useEffect, useRef } from "react";
import { API_BASE } from "../services/config";
import {
	MapContainer,
	TileLayer,
	Polyline,
	Marker,
	Popup,
	useMap,
	ZoomControl,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import AuthLGPDModal from "./mobile/AuthLGPDModal";
import { IconeCasa, IconeEstrela, IconeSino, IconeRotas, IconeFechar, IconeChevronDireita, IconeLixeira, IconePin } from "./icons";

import { buscarDestinosCalibrados, estimarCotaTerreno, LOCAIS_OFICIAIS_LAJEADO } from "../services/locaisLajeado";
import { LIMIARES_COTA, converterElevacaoDemParaRegua, formatarMargemFaixa, resolverCotaSegmento, ROTULO_FONTE_COTA } from "../services/cotas";
import { construirGrafo, calcularRota, avaliarRotaExterna } from "../services/roteador";
import { nivelApresentacaoRota } from "./rotaApresentacao";
import { registrarWebPushServerSide, mensagemPermissao } from "../services/notificationService";
import { motivoAuthAposFalhaPush, limparSessaoLocal } from "../services/sessao";
import { segmentoMaisProximoDoToque, construirIndiceEspacial, TOLERANCIA_TOQUE_RUA_PX } from "../services/toqueRua";
import { estadoMancha, degrausNecessarios, COR_MANCHA, COR_MANCHA_BORDA } from "../services/manchaOficial";

const ESTILOS_RUA = {
	alagada: { color: "#b42318", weight: 5.5, opacity: 1.0, dashArray: "8,4" },
	risco: { color: "#a85b06", weight: 5.0, opacity: 0.95, dashArray: null },
	livre: { color: "#177245", weight: 3.5, opacity: 0.8, dashArray: null },
	// Sem leitura do rio a rua não é "livre": cinza, sem afirmar segurança.
	semLeitura: { color: "#8a958c", weight: 3.5, opacity: 0.7, dashArray: null },
};

// Segmento sem cota (sem dado) nunca bloqueia por cota. Ponte tem cota
// estimada do tabuleiro (cabeceiras, +-3 m): bloqueia só em cheia extrema,
// como a BR-386 submersa em maio/2024.
const estadoSegmento = (cota, nivel, ponte = false, incertezaTrecho = null) => {
	if (nivel === null || nivel === undefined || !Number.isFinite(Number(nivel))) return "semLeitura";
	if (cota === null || cota === undefined || !Number.isFinite(Number(cota))) return "risco";
	const margem = Number(cota) - nivel;
	const incerteza = Number.isFinite(Number(incertezaTrecho)) && incertezaTrecho !== null
		? Number(incertezaTrecho) : ponte ? 3.0 : 1.0;
	return margem <= 0 ? "alagada" : margem <= incerteza ? "risco" : "livre";
};

const escaparHtml = (texto) => String(texto ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Popup da cota do trecho tocado — mesma peça para o clique exato na
// linha e para o toque perto dela (alvo generoso no celular).
const htmlPopupRua = (seg, nv) => {
	const semCota = seg.cota === null || seg.cota === undefined;
	const semLeitura = nv === null || nv === undefined || !Number.isFinite(Number(nv));
	const m = semCota || semLeitura ? Infinity : seg.cota - nv;
	const isBloqueado = m <= 0;
	const incertezaSeg = Number.isFinite(Number(seg.incerteza)) && seg.incerteza !== null ? Number(seg.incerteza) : seg.ponte ? 3.0 : 1.0;
	const isRisco = !isBloqueado && m <= incertezaSeg;
	const margemStr = semCota || semLeitura ? "" : formatarMargemFaixa(seg.cota, nv, incertezaSeg);
	const fmt = (v) => Number(v).toFixed(1).replace(".", ",");

	const statusHtml = semLeitura
		? `<div style="margin-top:8px;padding:7px;border-radius:6px;font-weight:700;text-align:center;background:#f6f1e3;color:#5d6b60;">Sem leitura do rio agora — não dá para dizer se este trecho está livre.</div>`
		: semCota
			? `<div style="margin-top:8px;padding:7px;border-radius:6px;font-weight:700;text-align:center;background:#f6f1e3;color:#5d6b60;">Sem dado de cota neste trecho — trate como incerto.</div>`
			: isBloqueado
				? `<div style="margin-top:8px;padding:7px;border-radius:6px;font-weight:700;text-align:center;background:#fee2e2;color:#991b1b;">Bloqueado neste nível (estimativa)</div>`
				: isRisco
					? `<div style="margin-top:8px;padding:7px;border-radius:6px;font-weight:700;text-align:center;background:#fff3d6;color:#8a6414;border:1px solid #a85b06;">Trecho incerto: folga estimada de ${margemStr}</div>`
					: `<div style="margin-top:8px;padding:7px;border-radius:6px;font-weight:700;text-align:center;background:#dcfce7;color:#166534;">Sem bloqueio conhecido neste nível</div>`;

	const cotaHtml = semCota
		? `<p style="color:#5d6b60;margin:2px 0;">Cota: <strong style="color:#0b7a6b;">sem dado</strong></p>`
		: seg.ponte
			? `<p style="color:#5d6b60;margin:2px 0;">Cota estimada da ponte (régua ANA): <strong style="color:#0b7a6b;">${fmt(seg.cota)} m (±3,0 m, estimativa pelas cabeceiras)</strong></p>`
			: `<p style="color:#5d6b60;margin:2px 0;">Cota de bloqueio estimada (régua ANA): <strong style="color:#0b7a6b;">${fmt(seg.cota)} m (±${fmt(incertezaSeg)} m)</strong></p>
			   <p style="color:#5d6b60;margin:2px 0;">Fonte: ${escaparHtml(ROTULO_FONTE_COTA[seg.fonte] || "modelo de terreno")}${seg.classe ? ` · confiança ${escaparHtml(seg.classe)}` : ""}</p>`;

	return `
		<div style="font-size:12.5px;padding:4px;font-family:'Plus Jakarta Sans',sans-serif;min-width:215px;">
			<h4 style="font-weight:800;color:#04303f;font-size:14.5px;margin:0 0 4px;">${escaparHtml(seg.nome || "Trecho sem nome")}</h4>
			${cotaHtml}
			${semLeitura ? "" : `<p style="color:#5d6b60;margin:2px 0;">Nível do rio: <strong>${fmt(nv)} m</strong></p>`}
			${semCota || semLeitura ? "" : `<p style="color:#5d6b60;margin:2px 0;">Folga estimada: <strong>${margemStr}</strong></p>`}
			${statusHtml}
		</div>
	`;
};

const CamadaRuasOtimizada = React.memo(({ segmentosBase, nivelAtivo, toqueAtivo = true, alturaTopo = 120 }) => {
	const map = useMap();
	const layerGroupRef = useRef(null);
	const polylinesRef = useRef(new Map());
	const nivelAtivoRef = useRef(nivelAtivo);
	nivelAtivoRef.current = nivelAtivo;
	const toqueAtivoRef = useRef(toqueAtivo);
	toqueAtivoRef.current = toqueAtivo;
	const alturaTopoRef = useRef(alturaTopo);
	alturaTopoRef.current = alturaTopo;
	const indiceRef = useRef(null);
	const destaqueRef = useRef(null);

	const abrirPopupRua = (seg, latlng) => {
		L.popup({
			autoPanPaddingTopLeft: [16, alturaTopoRef.current + 24],
			autoPanPaddingBottomRight: [16, 240],
		})
			.setLatLng(latlng)
			.setContent(htmlPopupRua(seg, nivelAtivoRef.current))
			.openOn(map);
		// Destaque breve do trecho tocado: a pessoa vê qual rua respondeu.
		if (destaqueRef.current) {
			destaqueRef.current.remove();
			destaqueRef.current = null;
		}
		const destaque = L.polyline(seg.coords, {
			color: "#d8f651",
			weight: 10,
			opacity: 0.85,
			interactive: false,
		}).addTo(map);
		destaqueRef.current = destaque;
		setTimeout(() => {
			destaque.remove();
			if (destaqueRef.current === destaque) destaqueRef.current = null;
		}, 2600);
	};

	// Toque fácil na rua: a linha tem ~3,5 px, alvo impossível no dedo.
	// Qualquer toque a até TOLERANCIA px de um trecho abre a cota dele,
	// no ponto mais próximo do trecho. Longe de qualquer rua, nada abre.
	useEffect(() => {
		if (!map) return undefined;
		indiceRef.current = construirIndiceEspacial(segmentosBase);
		const aoTocar = (e) => {
			if (!toqueAtivoRef.current) return;
			const { lat, lng } = e.latlng;
			// Tolerância em graus, a partir dos metros por pixel no zoom atual
			const centro = map.getCenter();
			const deslocado = map.containerPointToLatLng(
				map.latLngToContainerPoint(centro).add([100, 0])
			);
			const metrosPorPixel = Math.max(map.distance(centro, deslocado) / 100, 0.01);
			const raioMetros = TOLERANCIA_TOQUE_RUA_PX * metrosPorPixel;
			const raioLat = raioMetros / 111320;
			const raioLng = raioMetros / (111320 * Math.max(Math.cos((lat * Math.PI) / 180), 0.2));
			const candidatos = indiceRef.current
				? indiceRef.current.candidatos(lat, lng, raioLat, raioLng)
				: segmentosBase;
			const achado = segmentoMaisProximoDoToque(
				candidatos,
				e.containerPoint,
				(coord) => map.latLngToContainerPoint(coord)
			);
			if (!achado) return;
			abrirPopupRua(achado.seg, map.containerPointToLatLng(achado.pontoPx));
		};
		map.on("click", aoTocar);
		return () => map.off("click", aoTocar);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [map, segmentosBase]);

	// Cria as polylines uma única vez quando a malha de ruas carrega
	useEffect(() => {
		if (!map) return;
		if (!layerGroupRef.current) {
			layerGroupRef.current = L.layerGroup().addTo(map);
		}
		const group = layerGroupRef.current;
		group.clearLayers();
		polylinesRef.current.clear();

		const nivel = nivelAtivoRef.current;
		for (const seg of segmentosBase) {
			const estado = estadoSegmento(seg.cota, nivel, seg.ponte, seg.incerteza);
			const poly = L.polyline(seg.coords, { ...ESTILOS_RUA[estado], bubblingMouseEvents: false });

			poly.on("click", (e) => {
				abrirPopupRua(seg, e.latlng);
			});

			poly.addTo(group);
			polylinesRef.current.set(seg.id, { poly, estado, cota: seg.cota, ponte: seg.ponte, incerteza: seg.incerteza });
		}

		return () => {
			group.clearLayers();
			polylinesRef.current.clear();
		};
	}, [map, segmentosBase]);

	// Atualiza apenas o estilo dos trechos que mudaram de estado durante a simulação
	useEffect(() => {
		for (const item of polylinesRef.current.values()) {
			const novoEstado = estadoSegmento(item.cota, nivelAtivo, item.ponte, item.incerteza);
			if (novoEstado !== item.estado) {
				item.estado = novoEstado;
				item.poly.setStyle(ESTILOS_RUA[novoEstado]);
				if (novoEstado === "alagada" || novoEstado === "risco") {
					item.poly.bringToFront();
				}
			}
		}
	}, [nivelAtivo, segmentosBase]);

	return null;
});

// Mancha oficial progressiva (desenho aprovado em 23/12/2026): polígonos
// HEC-RAS IPH/UFRGS via SGB, degraus de 1 m de 19 a 36. Degrau fechado
// cheio, próximo com opacidade da fração do metro — o rio invadindo a
// cidade conforme a cota sobe, como no My Maps da Prefeitura. Só carrega
// o degrau atual + o próximo (~50 KB cada, cache na sessão). Fica num pane
// abaixo das ruas: a mancha explica, a rua bloqueada manda na rota.
// Não interativa: toque continua sendo da rua.
const cacheMancha = new Map();
const carregarDegrauMancha = (degrau) => {
	if (!cacheMancha.has(degrau)) {
		cacheMancha.set(
			degrau,
			fetch(`/mancha/mancha-${degrau}.json`)
				.then((r) => (r.ok ? r.json() : null))
				.catch(() => null)
		);
	}
	return cacheMancha.get(degrau);
};

const CamadaManchaOficial = React.memo(({ nivelAtivo, ligada = true }) => {
	const map = useMap();
	const grupoRef = useRef(null);
	const camadasRef = useRef(new Map()); // degrau -> L.GeoJSON
	const estado = ligada ? estadoMancha(nivelAtivo) : { modo: "desligada" };
	const degraus = degrausNecessarios(estado);
	const chaveDegraus = degraus.join(",");
	const nivelAtivoRefMancha = useRef(nivelAtivo);
	nivelAtivoRefMancha.current = nivelAtivo;
	const ligadaRefMancha = useRef(ligada);
	ligadaRefMancha.current = ligada;


	// Pane próprio abaixo do overlay das ruas (400) e acima dos tiles (200).
	useEffect(() => {
		if (!map.getPane("manchaOficial")) {
			const pane = map.createPane("manchaOficial");
			pane.style.zIndex = 350;
			pane.style.pointerEvents = "none";
		}
		if (!grupoRef.current) {
			grupoRef.current = L.layerGroup().addTo(map);
		}
		return () => {
			grupoRef.current?.remove();
			grupoRef.current = null;
			camadasRef.current.clear();
		};
	}, [map]);

	// Carrega só os degraus necessários; remove os que saíram de cena.
	useEffect(() => {
		let cancelado = false;
		const grupo = grupoRef.current;
		if (!grupo) return undefined;
		for (const [degrau, camada] of camadasRef.current) {
			if (!degraus.includes(degrau)) {
				camada.remove();
				camadasRef.current.delete(degrau);
			}
		}
		for (const degrau of degraus) {
			if (camadasRef.current.has(degrau)) continue;
			carregarDegrauMancha(degrau).then((geojson) => {
				if (cancelado || !geojson || !grupoRef.current) return;
				if (camadasRef.current.has(degrau)) return;
				const camada = L.geoJSON(geojson, {
					pane: "manchaOficial",
					interactive: false,
					style: { fillColor: COR_MANCHA, fillOpacity: 0, color: COR_MANCHA_BORDA, weight: 1.2, opacity: 0 },
				});
				camada.addTo(grupoRef.current);
				camadasRef.current.set(degrau, camada);
				// Aplica o estilo do estado vigente assim que chega.
				aplicarEstiloMancha(camada, degrau, estadoMancha(nivelAtivoRefMancha.current), ligadaRefMancha.current);
			});
		}
		return () => { cancelado = true; };
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [map, chaveDegraus]);

	// Opacidade acompanha a fração do metro (leitura ou simulação):
	// trocar opacidade é barato, nenhum polígono novo entra por centímetro.
	useEffect(() => {
		for (const [degrau, camada] of camadasRef.current) {
			aplicarEstiloMancha(camada, degrau, estado, ligada);
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [nivelAtivo, ligada]);

	return null;
});

function aplicarEstiloMancha(camada, degrau, estado, ligada) {
	if (!ligada || !estado || estado.modo === "desligada" || estado.modo === "dormente" || estado.modo === "sem-leitura") {
		camada.setStyle({ fillOpacity: 0, opacity: 0 });
		return;
	}
	if (estado.modo === "atencao") {
		// Contorno tracejado da primeira mancha: referência, sem preenchimento.
		camada.setStyle({
			fillOpacity: 0,
			color: COR_MANCHA_BORDA,
			weight: 1.6,
			opacity: degrau === estado.contorno ? 0.85 : 0,
			dashArray: "6,5",
		});
		return;
	}
	if (degrau === estado.fechada) {
		camada.setStyle({
			fillColor: COR_MANCHA,
			fillOpacity: estado.opacidadeFechada,
			color: COR_MANCHA_BORDA,
			weight: 1.2,
			opacity: 0.9,
			dashArray: null,
		});
	} else if (degrau === estado.entrando) {
		camada.setStyle({
			fillColor: COR_MANCHA,
			fillOpacity: estado.opacidadeEntrando,
			color: COR_MANCHA_BORDA,
			weight: 1.2,
			opacity: Math.min(0.9, estado.fracao + 0.15),
			dashArray: null,
		});
	} else {
		camada.setStyle({ fillOpacity: 0, opacity: 0 });
	}
}

// Ícones Customizados
const iconeCasa = new L.DivIcon({
	html: `
		<div style="position: relative; width: 36px; height: 46px; display: flex; flex-direction: column; align-items: center; cursor: grab; filter: drop-shadow(0 4px 8px rgba(0,0,0,0.4));">
			<div style="width: 36px; height: 36px; background: #b98a2f; border-radius: 50% 50% 50% 0; transform: rotate(-45deg); display: flex; align-items: center; justify-content: center; border: 2.5px solid white; box-shadow: inset 0 2px 4px rgba(255,255,255,0.4);">
				<svg style="transform: rotate(45deg)" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#fffdf4" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m4 11 8-6.5L20 11"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/></svg>
			</div>
			<div style="width: 8px; height: 8px; background: rgba(0,0,0,0.25); border-radius: 50%; margin-top: 1px; filter: blur(1px);"></div>
		</div>
	`,
	className: "custom-house-pin",
	iconSize: [36, 46],
	iconAnchor: [18, 44],
	popupAnchor: [0, -42],
});

const iconePontoInteresse = new L.DivIcon({
	html: `
		<div style="position: relative; width: 32px; height: 42px; display: flex; flex-direction: column; align-items: center; cursor: pointer; filter: drop-shadow(0 3px 6px rgba(0,0,0,0.35));">
			<div style="width: 32px; height: 32px; background: #04303f; border-radius: 50% 50% 50% 0; transform: rotate(-45deg); display: flex; align-items: center; justify-content: center; border: 2px solid white; box-shadow: inset 0 2px 4px rgba(255,255,255,0.4);">
				<svg style="transform: rotate(45deg)" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#d8f651" stroke-width="2.1" stroke-linecap="round"><path d="M6 8h7M6 12h10M6 16h7"/></svg>
			</div>
			<div style="width: 6px; height: 6px; background: rgba(0,0,0,0.2); border-radius: 50%; margin-top: 1px; filter: blur(1px);"></div>
		</div>
	`,
	className: "custom-interest-pin",
	iconSize: [32, 42],
	iconAnchor: [16, 40],
	popupAnchor: [0, -38],
});

const iconeOrigem = new L.DivIcon({
	html: '<div style="background-color: #177245; color: white; border-radius: 50%; width: 34px; height: 34px; display: flex; align-items: center; justify-content: center; font-size: 15px; font-weight: bold; border: 3px solid white; box-shadow: 0 4px 10px rgba(0,0,0,0.5);">A</div>',
	className: "custom-pin-a",
	iconSize: [34, 34],
	iconAnchor: [17, 34],
});

const iconeDestino = new L.DivIcon({
	html: '<div style="background-color: #b42318; color: white; border-radius: 50%; width: 34px; height: 34px; display: flex; align-items: center; justify-content: center; font-size: 15px; font-weight: bold; border: 3px solid white; box-shadow: 0 4px 10px rgba(0,0,0,0.5);">B</div>',
	className: "custom-pin-b",
	iconSize: [34, 34],
	iconAnchor: [17, 34],
});

const iconeBusca = new L.DivIcon({
	html: `
		<div style="position: relative; width: 38px; height: 48px; display: flex; flex-direction: column; align-items: center; filter: drop-shadow(0 4px 8px rgba(0,0,0,0.45));">
			<div style="width: 38px; height: 38px; background: #d8f651; border-radius: 50% 50% 50% 0; transform: rotate(-45deg); display: flex; align-items: center; justify-content: center; border: 2.5px solid #04303f;">
				<svg style="transform: rotate(45deg)" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#04303f" stroke-width="2.4" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 5 5"/></svg>
			</div>
			<div style="width: 8px; height: 8px; background: rgba(0,0,0,0.3); border-radius: 50%; margin-top: 1px; filter: blur(1px);"></div>
		</div>
	`,
	className: "custom-busca-pin",
	iconSize: [38, 48],
	iconAnchor: [19, 46],
	popupAnchor: [0, -44],
});

const iconeUsuarioGPS = new L.DivIcon({
	html: `
		<div style="position: relative; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center;">
			<div style="position: absolute; width: 32px; height: 32px; border-radius: 50%; background-color: rgba(11, 122, 107, 0.35); animation: ping 2s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>
			<div style="position: relative; width: 18px; height: 18px; background-color: #d8f651; border: 3px solid #04303f; border-radius: 50%; box-shadow: 0 2px 6px rgba(0,0,0,0.4); margin: auto;"></div>
		</div>
	`,
	className: "custom-user-gps-pulse",
	iconSize: [32, 32],
	iconAnchor: [16, 16],
});

// BASE OFICIAL VERIFICADA DE MARCOS E ESTABELECIMENTOS DE LAJEADO/RS

const CapturadorDeCliques = ({ modoSelecao, onPontoSelecionado }) => {
	const map = useMap();
	useEffect(() => {
		if (!map) return;
		const handleClick = (e) => {
			if (modoSelecao) {
				onPontoSelecionado([e.latlng.lat, e.latlng.lng]);
			}
		};
		map.on("click", handleClick);
		return () => map.off("click", handleClick);
	}, [map, modoSelecao, onPontoSelecionado]);
	return null;
};

const MapaInterativo = ({
	cotaAtual,
	cotaSimulada,
	setCotaSimulada,
	simulacaoAtiva = false,
	ruas,
	isSimulando,
	setIsSimulando,
	painelRotaAberto,
	setPainelRotaAberto,
	usuario: usuarioProp,
	setUsuario: setUsuarioProp,
	onAbrirAuth,
	modalCasaAberto: modalCasaAbertoProp,
	setModalCasaAberto: setModalCasaAbertoProp,
	pontoOrigem: pontoOrigemProp,
	setPontoOrigem: setPontoOrigemProp,
	pontoDestino: pontoDestinoProp,
	setPontoDestino: setPontoDestinoProp,
	dadosRota: dadosRotaProp,
	setDadosRota: setDadosRotaProp,
	calculandoRota: calculandoRotaProp,
	setCalculandoRota: setCalculandoRotaProp,
	setErroRota,
	onGpsCapturado,
	onGpsLoadingChange,
	camadaBase = "ruas",
	manchaLigada = true,
	alturaTopo = 120,
	pontoBusca = null,
	localizacaoGPSProp = null,
	centralizarGPS = 0,
	selecaoLugarAtiva = false,
	onLugarSelecionado,
	onCancelarSelecaoLugar,
}) => {
	const config = {
		centro: [-29.4669, -51.9611],
		zoom: 15,
		bounds: [
			[-29.495, -51.995],
			[-29.41, -51.87],
		],
	};

	const [usuarioLocal, setUsuarioLocal] = useState(() => {
		const salvo = localStorage.getItem("usuario_sentinela");
		return salvo ? JSON.parse(salvo) : null;
	});
	const usuario = usuarioProp !== undefined ? usuarioProp : usuarioLocal;
	const setUsuario = (u) => {
		setUsuarioLocal(u);
		if (setUsuarioProp) setUsuarioProp(u);
	};

	// Permissão de Notificação Web Push
	const [permissaoPush, setPermissaoPush] = useState(() => {
		return typeof window !== "undefined" && "Notification" in window
			? Notification.permission
			: "default";
	});

	const [modalAuthAberto, setModalAuthAberto] = useState(false);
	const [sheetMobileAberto, setSheetMobileAberto] = useState(true);
	const [modalGoogleChooserAberto, setModalGoogleChooserAberto] =
		useState(false);
	const [modalCasaAbertoLocal, setModalCasaAbertoLocal] = useState(false);
	const modalCasaAberto = modalCasaAbertoProp !== undefined ? modalCasaAbertoProp : modalCasaAbertoLocal;
	const setModalCasaAberto = (v) => {
		setModalCasaAbertoLocal(v);
		if (setModalCasaAbertoProp) setModalCasaAbertoProp(v);
	};
	const [modalPerfilAberto, setModalPerfilAberto] = useState(false);
	const [modalRotasSalvasAberto, setModalRotasSalvasAberto] = useState(false);
	const [abaAuth, setAbaAuth] = useState("entrar");
	const [minhasRotas, setMinhasRotas] = useState([]);

	const [emailInput, setEmailInput] = useState("");
	const [senhaInput, setSenhaInput] = useState("");
	const [nomeInput, setNomeInput] = useState("");

	const contasGoogleDisponiveis = [];

	const [casaEndereco, setCasaEndereco] = useState("");
	const [casaCep, setCasaCep] = useState("");
	const [buscandoCep, setBuscandoCep] = useState(false);
	const [casaNumero, setCasaNumero] = useState("");
	const [casaBairro, setCasaBairro] = useState("");
	const [casaWhatsapp, setCasaWhatsapp] = useState("");
	const [casaCoords, setCasaCoords] = useState(null);
	const [casaCidade, setCasaCidade] = useState("");
	const [salvandoCasa, setSalvandoCasa] = useState(false);

	// Estado do GPS / Localização Atual do Usuário
	const [localizacaoGPS, setLocalizacaoGPS] = useState(null);
	const [obtendoGPS, setObtendoGPS] = useState(false);
	const mapRef = useRef(null);

	const capturarLocalizacaoAtual = (comoOrigem = false) => {
		if (!("geolocation" in navigator)) {
			alert("Geolocalização não é suportada pelo seu dispositivo ou navegador.");
			return;
		}

		setObtendoGPS(true);
		if (onGpsLoadingChange) onGpsLoadingChange(true);

		navigator.geolocation.getCurrentPosition(
			(pos) => {
				const coords = [pos.coords.latitude, pos.coords.longitude];
				setLocalizacaoGPS(coords);
				setObtendoGPS(false);
				if (onGpsLoadingChange) onGpsLoadingChange(false);
				if (onGpsCapturado) onGpsCapturado(coords);

				if (comoOrigem) {
					setPontoOrigem(coords);
					setTextoOrigem("Minha Posição Atual (GPS)");
					setSugestoesOrigem([]);
				}

				if (mapRef.current) {
					mapRef.current.flyTo(coords, 16, { animate: true, duration: 1.2 });
				}
			},
			(err) => {
				setObtendoGPS(false);
				if (onGpsLoadingChange) onGpsLoadingChange(false);
				let msg = "Não foi possível obter a sua localização GPS.";
				if (err.code === 1) msg = "Permissão de GPS negada. Por favor, autorize a localização nas configurações do navegador.";
				else if (err.code === 2) msg = "Sinal de GPS indisponível no momento.";
				else if (err.code === 3) msg = "Tempo esgotado ao buscar sinal GPS.";
				alert(msg);
			},
			{ enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
		);
	};

	// Solicita automaticamente o GPS quando o mapa é aberto (para mostrar 'Você está aqui' de imediato)
	useEffect(() => {
		if ("geolocation" in navigator) {
			navigator.geolocation.getCurrentPosition(
				(pos) => {
					const coords = [pos.coords.latitude, pos.coords.longitude];
					setLocalizacaoGPS(coords);
					if (onGpsCapturado) onGpsCapturado(coords);
				},
				() => {
					// Usuário ainda não autorizou ou cancelou silenciosamente
				},
				{ enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
			);
		}
	}, []);

	// GPS capturado pelo botão do topo (App): mostra o ponto e
	// centraliza o mapa nele — é o que a mira promete.
	useEffect(() => {
		if (localizacaoGPSProp) setLocalizacaoGPS(localizacaoGPSProp);
	}, [localizacaoGPSProp]);

	// Centraliza na área visível: o centro geométrico fica atrás da
	// faixa da cota, então o ponto alvo sobe na tela.
	const voarPara = (coords, zoom, subirPx) => {
		const mapa = mapRef.current;
		if (!mapa || !coords) return;
		const alvo = mapa.unproject(mapa.project(coords, zoom).add([0, subirPx]), zoom);
		mapa.flyTo(alvo, zoom, { animate: true, duration: 1.1 });
	};

	useEffect(() => {
		if (!centralizarGPS || !localizacaoGPSProp || !mapRef.current) return;
		const zoomAtual = mapRef.current.getZoom() || 15;
		voarPara(localizacaoGPSProp, Math.max(zoomAtual, 16), 120);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [centralizarGPS, localizacaoGPSProp]);

	// Endereço buscado: voa até ele e deixa o pin no mapa.
	useEffect(() => {
		if (!pontoBusca?.coords || !mapRef.current) return;
		voarPara(pontoBusca.coords, 17, 70);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [pontoBusca]);

	// Registro do Service Worker para Push
	useEffect(() => {
		if ("serviceWorker" in navigator) {
			navigator.serviceWorker
				.register("/sw.js")
				.catch((err) => console.log("SW fail:", err));
		}
	}, []);

	const ativarNotificacoesPush = async () => {
		if (!("Notification" in window)) {
			alert(mensagemPermissao("unsupported"));
			return;
		}
		const perm = await Notification.requestPermission();
		setPermissaoPush(perm);
		if (perm !== "granted") {
			alert(mensagemPermissao(perm));
			return;
		}
		const registro = await registrarWebPushServerSide(usuario);
		if (!registro.ok) {
			const motivo = motivoAuthAposFalhaPush(registro);
			if (motivo && onAbrirAuth) { onAbrirAuth(motivo); return; }
			alert(registro.mensagem);
			return;
		}
		dispararNotificacaoLocal(
			"Permissão de notificação registrada",
			"Aparelho registrado. Você será avisado quando o rio mudar de situação: Atenção (15 m), Alerta (17 m), Inundação (19 m) e ao sair dessas cotas.",
		);
	};

	const dispararNotificacaoLocal = (titulo, mensagem) => {
		try {
			if (typeof window !== "undefined" && "Notification" in window) {
				if (Notification.permission === "granted") {
					if ("serviceWorker" in navigator) {
						navigator.serviceWorker.ready.then((reg) => {
							reg.showNotification(titulo, {
								body: mensagem,
								icon: "/icon-192.png",
								badge: "/icon-192.png",
								vibrate: [300, 100, 300, 100, 300],
								tag: "alerta-floodway",
							});
						}).catch(() => {
							new Notification(titulo, { body: mensagem, icon: "/icon-192.png" });
						});
					} else {
						new Notification(titulo, { body: mensagem, icon: "/icon-192.png" });
					}
				} else if (Notification.permission !== "denied") {
					Notification.requestPermission().then((perm) => {
						setPermissaoPush(perm);
						if (perm === "granted") {
							new Notification(titulo, { body: mensagem, icon: "/icon-192.png" });
						}
					});
				}
			}
		} catch (e) {
			console.warn("Falha ao disparar notificacao local:", e);
		}
	};

	const testarNotificacaoEmergencia = () => {
		const horasTexto =
			estimativaHorasCasa !== null
				? `Impacto estimado em ~${estimativaHorasCasa}h.`
				: "Rio em monitoramento ativo.";
		dispararNotificacaoLocal(
			`ALERTA: Rio Taquari em ${Number(nivelAtivo).toFixed(2).replace(".", ",")} m`,
			`Margem para sua casa (${usuario?.residencia?.endereco || "Residência"}): +${margemCasa}m livres. ${horasTexto}`,
		);
	};

	const cotaReal = cotaAtual?.nivel ?? null;
	const velocidadeCmH =
		cotaAtual?.velocidade_cm_h !== undefined
			? Number(cotaAtual.velocidade_cm_h)
			: 0;
	const velocidadeFormatada =
		cotaAtual?.velocidade_formatada || "aguardando leitura oficial";
	const isSubindo = velocidadeCmH > 0;

	// const [cotaSimulada, setCotaSimulada] = useState(cotaReal);

	const cotaRealCalculada = cotaAtual?.nivel ?? cotaReal ?? null;
	// Leitura oficial é a única fonte fora da simulação; sem leitura ainda,
	// nivelAtivo fica null (carregando) em vez de um número inventado.
	// A simulação ativa persiste ao trocar de aba (Rotas/Mapa): quem manda
	// é simulacaoAtiva, não o painel do simulador estar aberto. Regressão
	// corrigida: antes nivelAtivo dependia de isSimulando e a simulação
	// sumia ao abrir Rotas.
	const nivelAtivo = simulacaoAtiva && cotaSimulada !== null && cotaSimulada !== undefined
		? cotaSimulada
		: cotaRealCalculada;

	const limparRotaAtual = () => {
		setDadosRota(null);
		setPontoOrigem(null);
		setPontoDestino(null);
		setTextoOrigem("");
		setTextoDestino("");
	};
	const [textoOrigem, setTextoOrigem] = useState("");
	const [textoDestino, setTextoDestino] = useState("");
	const [pontoOrigemLocal, setPontoOrigemLocal] = useState(null);
	const pontoOrigem = pontoOrigemProp !== undefined ? pontoOrigemProp : pontoOrigemLocal;
	const setPontoOrigem = (p) => {
		setPontoOrigemLocal(p);
		if (setPontoOrigemProp) setPontoOrigemProp(p);
	};

	const [pontoDestinoLocal, setPontoDestinoLocal] = useState(null);
	const pontoDestino = pontoDestinoProp !== undefined ? pontoDestinoProp : pontoDestinoLocal;
	const setPontoDestino = (p) => {
		setPontoDestinoLocal(p);
		if (setPontoDestinoProp) setPontoDestinoProp(p);
	};

	const [dadosRotaLocal, setDadosRotaLocal] = useState(null);
	const dadosRota = dadosRotaProp !== undefined ? dadosRotaProp : dadosRotaLocal;
	const setDadosRota = (d) => {
		setDadosRotaLocal(d);
		if (setDadosRotaProp) setDadosRotaProp(d);
	};

	const [modoSelecao, setModoSelecao] = useState(null);
	const [sugestoesOrigem, setSugestoesOrigem] = useState([]);
	const [sugestoesDestino, setSugestoesDestino] = useState([]);
	const [sugestoesCasa, setSugestoesCasa] = useState([]);
	const [calculandoRotaLocal, setCalculandoRotaLocal] = useState(false);
	const calculandoRota = calculandoRotaProp !== undefined ? calculandoRotaProp : calculandoRotaLocal;
	const setCalculandoRota = (v) => {
		setCalculandoRotaLocal(v);
		if (setCalculandoRotaProp) setCalculandoRotaProp(v);
	};
	const calculandoRotaRef = useRef(false);

	const carregarRotasSalvas = async (email) => {
		if (!email) return;
		try {
			const resp = await fetch(
				`${API_BASE}/api/v1/rotas/listar/`, { headers: { Authorization: `Token ${localStorage.getItem("sentinela_token") || ""}` } },
			);
			if (resp.ok) {
				const data = await resp.json();
				setMinhasRotas(data.rotas || []);
			}
		} catch (e) {}
	};

	useEffect(() => {
		if (usuario?.email) carregarRotasSalvas(usuario.email);
	}, [usuario]);

	const listaRuas = Array.isArray(ruas) ? ruas : [];

	const buscarDestinos = async (termo, setSugestoes) => {
		if (!termo || termo.trim().length < 2) {
			setSugestoes([]);
			return;
		}
		try {
			const listaRuas = Array.isArray(ruas) ? ruas : [];
			const resultados = await buscarDestinosCalibrados(termo, listaRuas);
			setSugestoes(resultados);
		} catch (err) {
			console.warn("Erro ao buscar destinos calibrados:", err);
			setSugestoes([]);
		}
	};
	const selecionarContaGoogle = (conta) => {
		const user = {
			nome: conta.nome,
			email: conta.email,
			avatar: null,
			residencia: null,
		};
		setUsuario(user);
		localStorage.setItem("usuario_sentinela", JSON.stringify(user));
		setModalGoogleChooserAberto(false);
		setModalAuthAberto(false);
		if (!user.residencia) setModalCasaAberto(true);
	};

	const handleLoginEmail = (e) => {
		e.preventDefault();
		if (!emailInput) return;
		const user = {
			nome: nomeInput || emailInput.split("@")[0],
			email: emailInput.trim(),
			avatar: null,
			residencia: null,
		};
		setUsuario(user);
		localStorage.setItem("usuario_sentinela", JSON.stringify(user));
		setModalAuthAberto(false);
		if (!user.residencia) setModalCasaAberto(true);
	};

	const normalizarCidade = (txt) =>
		(txt || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

	const handleBuscarCep = async (cepDigitado) => {
		const cepLimpo = (cepDigitado || "").replace(/\D/g, "");
		setCasaCep(cepDigitado);
		// CEP novo invalida coordenada/cidade do anterior: nada de herdar
		// ponto de outro endereço ao salvar.
		setCasaCoords(null);
		setCasaCidade("");

		if (cepLimpo.length === 8) {
			setBuscandoCep(true);
			try {
				const resp = await fetch(`https://viacep.com.br/ws/${cepLimpo}/json/`);
				if (resp.ok) {
					const data = await resp.json();
					if (!data.erro) {
						if (data.logradouro) setCasaEndereco(data.logradouro);
						if (data.bairro) setCasaBairro(data.bairro);
						if (data.localidade) setCasaCidade(data.localidade);

						// CEP genérico (sem logradouro, ex.: 95890-000 Teutônia)
						// não vira busca pelo nome da cidade: "Teutônia" casava
						// com a Rua Teutonia de Estrela e a casa herdava a cota
						// dela. Sem logradouro, coordenada só do endereço digitado.
						if (data.logradouro) {
							const termoCep = [data.logradouro, data.bairro, data.localidade]
								.filter(Boolean)
								.join(", ");
							const resultadosCep = await buscarDestinosCalibrados(termoCep, listaRuas);
							const compativel = resultadosCep.find((r) => r.coords &&
								(!r.cidade || normalizarCidade(r.cidade) === normalizarCidade(data.localidade)));
							if (compativel) {
								setCasaCoords(compativel.coords);
							}
						}
					}
				}
			} catch (e) {
				console.warn("Erro ao buscar CEP:", e);
			} finally {
				setBuscandoCep(false);
			}
		}
	};

	const handleSalvarCasa = async (e) => {
		e.preventDefault();
		setSalvandoCasa(true);

		let coordsFinais = casaCoords;
		const enderecoCompleto = `${casaEndereco}${casaNumero ? ", " + casaNumero : ""}`;
		// Cidade do CEP entra na busca e filtra o resultado: endereço de
		// Teutônia não aceita coordenada de rua homônima de Lajeado/Estrela.
		const termoBuscaCasa = casaCidade && !normalizarCidade(enderecoCompleto).includes(normalizarCidade(casaCidade))
			? `${enderecoCompleto}, ${casaCidade}`
			: enderecoCompleto;
		const compativelComCidade = (r) => r?.coords &&
			(!casaCidade || !r.cidade || normalizarCidade(r.cidade) === normalizarCidade(casaCidade));

		// Se o usuário informou o número da casa (ex: 145), refinamos as coordenadas
		// ao longo da extensão métrica calibrada da rua
		if (casaEndereco && (casaNumero || !coordsFinais)) {
			try {
				const busca = await buscarDestinosCalibrados(termoBuscaCasa, listaRuas);
				const achado = (busca || []).find(compativelComCidade);
				if (achado) {
					coordsFinais = achado.coords;
				}
			} catch (_) {}
		}

		if (!coordsFinais && casaEndereco) {
			try {
				const busca = await buscarDestinosCalibrados(termoBuscaCasa, listaRuas);
				const achado = (busca || []).find(compativelComCidade);
				if (achado) {
					coordsFinais = achado.coords;
				}
			} catch (_) {}

			// Fallback local (locais/ruas de Lajeado) só sem cidade declarada
			// ou com cidade da cobertura: fora dela, homônima não empresta ponto.
			if (!coordsFinais && (!casaCidade || ["lajeado", "estrela"].includes(normalizarCidade(casaCidade)))) {
				const termoNorm = casaEndereco
					.toLowerCase()
					.normalize("NFD")
					.replace(/[\u0300-\u036f]/g, "")
					.trim();
				const matchLocal = LOCAIS_OFICIAIS_LAJEADO.find((l) =>
					(l.nome || "")
						.toLowerCase()
						.normalize("NFD")
						.replace(/[\u0300-\u036f]/g, "")
						.includes(termoNorm),
				);
				if (matchLocal) {
					coordsFinais = matchLocal.coords;
				} else {
					const matchRua = listaRuas.find((r) =>
						(r.nome || "")
							.toLowerCase()
							.normalize("NFD")
							.replace(/[\u0300-\u036f]/g, "")
							.includes(termoNorm),
					);
					if (matchRua) {
						coordsFinais =
							matchRua.latitude_inicio && matchRua.longitude_inicio
								? [matchRua.latitude_inicio, matchRua.longitude_inicio]
								: null;
					}
				}
			}
		}

		if (!coordsFinais) {
			const normalizar = (txt) =>
				(txt || "")
					.toLowerCase()
					.normalize("NFD")
					.replace(/[\u0300-\u036f]/g, "")
					.replace(/^(rua|avenida|av\.?|travessa|alameda)\s+/i, "")
					.trim();
			const endLimpo = normalizar(
				casaEndereco.replace(/,\s*\d+.*$/, "").replace(/\d+/g, ""),
			);

			const ruaEncontrada = casaCidade && !["lajeado", "estrela"].includes(normalizarCidade(casaCidade))
				? null
				: listaRuas.find((r) => {
					const n = normalizar(r.nome || r.name || (r.tags && r.tags.name) || "");
					return n.length > 2 && (n.includes(endLimpo) || endLimpo.includes(n));
				});

			if (ruaEncontrada) {
				if (ruaEncontrada.latitude_inicio && ruaEncontrada.longitude_inicio) {
					coordsFinais = [ruaEncontrada.latitude_inicio, ruaEncontrada.longitude_inicio];
				}
			}

			if (!coordsFinais) {
				// Sem coordenada confiável, não salvar a casa no centro da cidade
				// como se fosse o endereço: pedir conferência ao usuário.
				alert("Não foi possível localizar esse endereço com precisão. Confira rua, número e cidade e tente de novo.");
				setSalvandoCasa(false);
				return;
			}
		}

		// Calcula a cota precisa imediata baseada na malha viária oficial calibrada
		const cotaEstimadaOficial = estimarCotaTerreno(
			coordsFinais[0],
			coordsFinais[1],
			enderecoCompleto,
			listaRuas,
			casaCidade || null
		);

		try {
			const resp = await fetch(`${API_BASE}/api/v1/perfil/salvar/`, {
				method: "POST",
				headers: { "Content-Type": "application/json", Authorization: `Token ${localStorage.getItem("sentinela_token") || ""}` },
				body: JSON.stringify({
					email: usuario.email,
					nome: usuario.nome,
					whatsapp: casaWhatsapp,
					endereco_completo: enderecoCompleto,
					bairro: casaBairro,
					latitude: coordsFinais[0],
					longitude: coordsFinais[1],
					cota_terreno: cotaEstimadaOficial,
				}),
			});

			const data = await resp.json();
			const cotaCalculada = data?.perfil?.cota_terreno ?? cotaEstimadaOficial ?? null;

			const usuarioAtualizado = {
				...usuario,
				residencia: {
					endereco: enderecoCompleto,
					cidade: casaCidade || null,
					bairro: casaBairro,
					whatsapp: casaWhatsapp,
					coords: coordsFinais,
					cota: cotaCalculada,
				},
			};

			setUsuario(usuarioAtualizado);
			localStorage.setItem("usuario_sentinela", JSON.stringify(usuarioAtualizado));
			setModalCasaAberto(false);
		} catch (err) {
			const usuarioAtualizado = {
				...usuario,
				residencia: {
					endereco: enderecoCompleto,
					cidade: casaCidade || null,
					bairro: casaBairro,
					whatsapp: casaWhatsapp,
					coords: coordsFinais,
					cota: cotaEstimadaOficial ?? null,
				},
			};
			setUsuario(usuarioAtualizado);
			localStorage.setItem("usuario_sentinela", JSON.stringify(usuarioAtualizado));
			setModalCasaAberto(false);
		} finally {
			setSalvandoCasa(false);
		}
	};

	const handleArrastarCasa = async (e) => {
		const novaPos = e.target.getLatLng();
		const novasCoords = [novaPos.lat, novaPos.lng];
		const cotaEstimadaArrasto = estimarCotaTerreno(
			novasCoords[0],
			novasCoords[1],
			usuario.residencia?.endereco || "",
			listaRuas,
			usuario.residencia?.cidade || null
		);

		try {
			const resp = await fetch(`${API_BASE}/api/v1/perfil/salvar/`, {
				method: "POST",
				headers: { "Content-Type": "application/json", Authorization: `Token ${localStorage.getItem("sentinela_token") || ""}` },
				body: JSON.stringify({
					email: usuario.email,
					nome: usuario.nome,
					whatsapp: usuario.residencia?.whatsapp || "",
					endereco_completo:
						usuario.residencia?.endereco || "Residência Ajustada",
					bairro: usuario.residencia?.bairro || "",
					latitude: novasCoords[0],
					longitude: novasCoords[1],
					cota_terreno: cotaEstimadaArrasto,
				}),
			});

			const data = await resp.json();
			const cotaNova =
				data?.perfil?.cota_terreno ?? cotaEstimadaArrasto ?? null;

			const usuarioAtualizado = {
				...usuario,
				residencia: {
					...usuario.residencia,
					coords: novasCoords,
					cota: cotaNova,
				},
			};

			setUsuario(usuarioAtualizado);
			localStorage.setItem("usuario_sentinela", JSON.stringify(usuarioAtualizado));
		} catch (err) {
			const usuarioAtualizado = {
				...usuario,
				residencia: {
					...usuario.residencia,
					coords: novasCoords,
					cota: cotaEstimadaArrasto ?? usuario.residencia?.cota ?? null,
				},
			};
			setUsuario(usuarioAtualizado);
			localStorage.setItem("usuario_sentinela", JSON.stringify(usuarioAtualizado));
		}
	};

	const handleSalvarRotaAtual = async () => {
		if (!usuario || !pontoOrigem || !pontoDestino || !dadosRota) return;
		const apelido = window.prompt("Dê um nome para esta rota:", "Minha Rota");
		if (!apelido) return;

		try {
			const resp = await fetch(`${API_BASE}/api/v1/rotas/salvar/`, {
				method: "POST",
				headers: { "Content-Type": "application/json", Authorization: `Token ${localStorage.getItem("sentinela_token") || ""}` },
				body: JSON.stringify({
					email: usuario.email,
					nome: apelido,
					origem_nome: textoOrigem,
					origem_coords: pontoOrigem,
					destino_nome: textoDestino,
					destino_coords: pontoDestino,
					cota_corte: 19.5,
					distancia: dadosRota.distancia,
					tempo: dadosRota.tempo,
				}),
			});

			if (resp.ok) {
				alert("Rota salva nos seus favoritos.");
				carregarRotasSalvas(usuario.email);
			}
		} catch (e) {
			alert("Erro ao salvar rota.");
		}
	};

	const handleCarregarRotaSalva = (rota) => {
		setPontoOrigem(rota.origem_coords);
		setTextoOrigem(rota.origem_nome);
		setPontoDestino(rota.destino_coords);
		setTextoDestino(rota.destino_nome);
		setModalRotasSalvasAberto(false);
		setPainelRotaAberto(true);
	};

	const handleExcluirRota = async (id, e) => {
		e.stopPropagation();
		if (!window.confirm("Excluir esta rota salva?")) return;
		try {
			await fetch(`${API_BASE}/api/v1/rotas/${id}/excluir/`, {
				method: "POST",
				headers: { Authorization: `Token ${localStorage.getItem("sentinela_token") || ""}` },
			});
			setMinhasRotas(minhasRotas.filter((r) => r.id !== id));
		} catch (err) {}
	};

	const handleLogout = () => {
		setUsuario(null);
		limparSessaoLocal(); // token+cache; resíduo preservado p/ resgate
		setPainelRotaAberto(false);
	};

	const tentarAbrirRotas = () => {
		// Rota segura é livre, sem cadastro
		setPainelRotaAberto(!painelRotaAberto);
	};

	// A animação do simulador (play até 33,67 m) vive no
	// MetricsBottomSheet; aqui havia uma cópia morta com teto de 32,0 m
	// que nunca era acionada (removida na batelada de rotas, item 10).

	const getStatusCor = (nivel) => {
		// Limiares oficiais SGB (86879300): 15m Atenção, 17m Alerta, 19m Inundação
		if (nivel >= 21.0) return { bg: "bg-[#b42318]", text: "INUNDAÇÃO SEVERA" };
		if (nivel >= LIMIARES_COTA.inundacao) return { bg: "bg-[#b42318]", text: "COTA DE INUNDAÇÃO" };
		if (nivel >= LIMIARES_COTA.alerta) return { bg: "bg-[#fdf0e6]0", text: "COTA DE ALERTA" };
		if (nivel >= LIMIARES_COTA.atencao) return { bg: "bg-[#a85b06]", text: "COTA DE ATENÇÃO" };
		return { bg: "bg-[#177245]", text: "NORMAL" };
	};

	const status = getStatusCor(nivelAtivo);

	// Pré-processamento único da malha de ruas (JSON.parse roda apenas quando listaRuas muda)
	const segmentosBase = React.useMemo(() => {
		const segs = [];
		for (const rua of listaRuas) {
			if (!rua.coordenadas_json) continue;
			let rawCoords = rua.coordenadas_json;
			if (typeof rawCoords === "string") {
				try {
					rawCoords = JSON.parse(rawCoords);
				} catch (e) {
					continue;
				}
			}
			if (!Array.isArray(rawCoords)) continue;

			let listaSegmentos = [];
			if (
				typeof rawCoords[0] === "object" &&
				!Array.isArray(rawCoords[0]) &&
				rawCoords[0]?.coords
			) {
				for (const seg of rawCoords) {
					const resolvida = resolverCotaSegmento(seg, rua.cidade || "lajeado");
					listaSegmentos.push({
						// Cota já na régua: mancha oficial onde cobre,
						// DEM preenchimento; sem dado: null explícito.
						cota: resolvida.cota,
						incerteza: resolvida.incerteza,
						classe: resolvida.classe,
						fonte: resolvida.fonte,
						ponte: Boolean(seg.ponte),
						coords: seg.coords,
						calibrado_asfalto: Boolean(seg.calibrado_asfalto),
						resolvida: true,
					});
				}
			} else if (
				Array.isArray(rawCoords[0]) &&
				Array.isArray(rawCoords[0][0])
			) {
				for (const coords of rawCoords) {
					listaSegmentos.push({
						cota: rua.cota_bloqueio,
						coords,
						calibrado_asfalto: false,
					});
				}
			} else {
				listaSegmentos.push({
					cota: rua.cota_bloqueio,
					coords: rawCoords,
					calibrado_asfalto: false,
				});
			}

			listaSegmentos.forEach((t, sIdx) => {
				if (!t.coords || !Array.isArray(t.coords) || t.coords.length < 2) return;
				segs.push({
					id: `pista-${rua.id}-${sIdx}`,
					sIdx,
					nome: rua.nome,
					cota: t.resolvida ? t.cota : converterElevacaoDemParaRegua(t.cota),
					incerteza: t.incerteza ?? null,
					classe: t.classe || null,
					fonte: t.fonte || null,
					ponte: Boolean(t.ponte),
					coords: t.coords,
					isCalibrado: Boolean(t.calibrado_asfalto),
				});
			});
		}
		return segs;
	}, [listaRuas]);

	// Trechos bloqueados aparecem só como rua vermelha (decisão do Rodolfo em 2026-12-18): sem marcadores X sobre o mapa.

	// Seleção de lugar salvo vem do App (conta fechada, mapa captura).
	const modoSelecaoEfetivo = selecaoLugarAtiva ? "lugar" : modoSelecao;

	const selecionarPontoNoMapa = (coords) => {
		if (modoSelecaoEfetivo === "lugar") {
			if (onLugarSelecionado) onLugarSelecionado(coords);
			return;
		}
		if (modoSelecao === "origem") {
			setPontoOrigem(coords);
			setTextoOrigem(`Ponto A selecionado no mapa`);
		} else if (modoSelecao === "destino") {
			setPontoDestino(coords);
			setTextoDestino(`Ponto B selecionado no mapa`);
		} else if (modoSelecao === "casa") {
			setCasaCoords(coords);
			setCasaEndereco(`Ponto exato marcado no mapa`);
			setModalCasaAberto(true); // volta ao formulário para conferir e salvar
		}
		setModoSelecao(null);
	};

	
	const gerarRotaRef = useRef(null);
	useEffect(() => {
		const handlerTrigger = () => {
			if (gerarRotaRef.current) gerarRotaRef.current();
		};
		window.addEventListener('trigger-gerar-rota', handlerTrigger);
		return () => window.removeEventListener('trigger-gerar-rota', handlerTrigger);
	}, []);

	// Grafo da malha calibrada, construído sob demanda na primeira rota
	// (não trava a abertura do mapa) e reaproveitado enquanto a base
	// não mudar.
	const grafoRotaRef = useRef(null);
	const obterGrafoRota = () => {
		if (!grafoRotaRef.current || grafoRotaRef.current.base !== segmentosBase) {
			grafoRotaRef.current = { base: segmentosBase, grafo: construirGrafo(segmentosBase) };
		}
		return grafoRotaRef.current.grafo;
	};

	const gerarRotaAntiEnchente = async () => {
		if (!pontoOrigem || !pontoDestino) {
			if (setErroRota) setErroRota("Selecione a origem e o destino nas sugestões para calcular a rota.");
			return;
		}
		if (calculandoRotaRef.current) return;
		// Sem leitura oficial e sem simulação não existe rota "segura":
		// erro explícito, nenhum nível 0 silencioso.
		if (nivelAtivo === null || nivelAtivo === undefined || !Number.isFinite(Number(nivelAtivo))) {
			setDadosRota(null);
			if (setErroRota) {
				setErroRota("Sem leitura do rio agora: não dá para afirmar uma rota segura. Aguarde a leitura oficial ou use o simulador.");
			}
			return;
		}
		if (!segmentosBase.length) {
			if (setErroRota) setErroRota("Malha de ruas ainda carregando. Tente de novo em instantes.");
			return;
		}
		calculandoRotaRef.current = true;
		setCalculandoRota(true);
		if (setErroRota) setErroRota(null);
		const nivelUsado = Number(nivelAtivo);
		const simulacaoUsada = Boolean(simulacaoAtiva && cotaSimulada !== null && cotaSimulada !== undefined);
		const origemUsada = pontoOrigem;
		const destinoUsado = pontoDestino;

		try {
			const grafo = obterGrafoRota();
			let resultado = calcularRota(grafo, origemUsada, destinoUsado, nivelUsado);

			if (resultado.status === "sem-leitura") {
				setDadosRota(null);
				if (setErroRota) setErroRota(resultado.erro);
				return;
			}
			if (resultado.status === "ambos-ilhados") {
				setDadosRota(null);
				if (setErroRota) setErroRota(resultado.avisos[resultado.avisos.length - 1]);
				return;
			}

			// OSRM só fora da malha de verdade (fora-da-malha): uma chamada,
			// avaliada contra os bloqueios conhecidos e nunca rotulada
			// segura. sem-rota-malha é destino/origem dentro da malha sem
			// caminho seco conhecido (ilhado ou ilha seca desconectada):
			// nada de rota externa desenhada por cima da área alagada
			// (batelada de rotas 23/12, item 4).
			if (resultado.status === "sem-rota-malha") {
				setDadosRota(null);
				if (setErroRota) {
					setErroRota(
						resultado.origemBloqueada
							? "Origem em trecho bloqueado neste nível e sem ponto seco alcançável até o destino. Sem rota de carro sem atravessar água."
							: resultado.destinoBloqueado
								? "Destino em trecho bloqueado neste nível e sem ponto seco alcançável. Sem rota de carro sem atravessar água."
								: "Não há caminho seco conhecido entre origem e destino pela malha monitorada neste nível (trecho ilhado ou desconectado). Não desenhamos rota externa por cima de área alagada ou não verificada.",
					);
				}
				return;
			}
			if (resultado.status === "fora-da-malha") {
				const avisosBase = resultado.avisos || [];
				try {
					const url = `https://router.project-osrm.org/route/v1/driving/${origemUsada[1]},${origemUsada[0]};${destinoUsado[1]},${destinoUsado[0]}?overview=full&geometries=geojson`;
					const controller = new AbortController();
					const timer = setTimeout(() => controller.abort(), 12000);
					let data;
					try {
						const resp = await fetch(url, { signal: controller.signal });
						if (!resp.ok) throw new Error(`OSRM HTTP ${resp.status}`);
						data = await resp.json();
					} finally {
						clearTimeout(timer);
					}
					const rotaOsrm = data.routes && data.routes[0];
					if (!rotaOsrm) throw new Error("OSRM sem rota");
					const coords = rotaOsrm.geometry.coordinates.map((c) => [c[1], c[0]]);
					const avaliacao = avaliarRotaExterna(grafo, coords, nivelUsado);
					const avisos = [
						...avisosBase,
						"Rota calculada fora da malha calibrada: trechos fora da malha calibrada não foram verificados contra enchente.",
					];
					if (avaliacao.cruzaBloqueio) {
						avisos.push("Atenção: esta rota cruza trecho estimado como bloqueado neste nível.");
					} else if (avaliacao.trechoIncerto) {
						avisos.push("Rota com trecho incerto: margem dentro da incerteza da cota estimada.");
					}
					resultado = {
						status: "externa",
						segura: false,
						trechoIncerto: avaliacao.trechoIncerto || avaliacao.cruzaBloqueio,
						cruzaBloqueio: avaliacao.cruzaBloqueio,
						foraCobertura: true,
						coberturaFracao: avaliacao.coberturaFracao,
						avisos,
						coords,
						coordsCarro: coords,
						coordsBloqueado: [],
						pontoParada: null,
						pontoAncoraSegura: null,
						distanciaRestanteMetros: 0,
						distanciaM: Math.round(rotaOsrm.distance),
						distancia: (rotaOsrm.distance / 1000).toFixed(1),
						tempo: Math.max(1, Math.round(rotaOsrm.duration / 60)),
					};
				} catch (e) {
					setDadosRota(null);
					if (setErroRota) {
						setErroRota(
							e?.name === "AbortError"
								? "O cálculo da rota demorou demais e foi interrompido. Tente de novo."
								: "Não foi possível calcular o trajeto entre esses pontos. Confira origem e destino e tente de novo.",
						);
					}
					return;
				}
			}

			setDadosRota({
				...resultado,
				coordsBloqueado: resultado.coordsBloqueado || [],
				nivelUsado,
				simulacao: simulacaoUsada,
				origemUsada,
				destinoUsado,
				desatualizada: false,
			});
		} catch (err) {
			console.error("Erro ao calcular rota:", err);
			if (setErroRota) setErroRota("Erro ao calcular a rota. Tente de novo.");
		} finally {
			calculandoRotaRef.current = false;
			setCalculandoRota(false);
		}
	};
	gerarRotaRef.current = gerarRotaAntiEnchente;

	// Rota não fica "segura" com nível velho: se o nível real ou a
	// simulação mudar depois do cálculo, marca desatualizada e recalcula
	// (com respiro para o arrastar do slider). Origem/destino novos
	// invalidam a rota anterior.
	const dadosRotaRef = useRef(null);
	dadosRotaRef.current = dadosRota;
	useEffect(() => {
		const rota = dadosRotaRef.current;
		if (!rota || calculandoRotaRef.current) return;
		const mesmoPonto = (a, b) =>
			a && b && Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
		if (
			rota.origemUsada &&
			(!mesmoPonto(rota.origemUsada, pontoOrigem) || !mesmoPonto(rota.destinoUsado, pontoDestino))
		) {
			setDadosRota(null);
			return;
		}
		const simulacaoAgora = Boolean(simulacaoAtiva && cotaSimulada !== null && cotaSimulada !== undefined);
		const nivelMudou =
			nivelAtivo === null ||
			nivelAtivo === undefined ||
			Math.abs(Number(nivelAtivo) - Number(rota.nivelUsado)) > 0.01 ||
			simulacaoAgora !== Boolean(rota.simulacao);
		if (!nivelMudou) return;
		if (nivelAtivo === null || nivelAtivo === undefined) {
			setDadosRota(null);
			if (setErroRota) {
				setErroRota("Sem leitura do rio agora: a rota anterior foi removida porque não dá para afirmar segurança sem leitura.");
			}
			return;
		}
		if (!rota.desatualizada) setDadosRota({ ...rota, desatualizada: true });
		const timer = setTimeout(() => {
			if (gerarRotaRef.current) gerarRotaRef.current();
		}, 800);
		return () => clearTimeout(timer);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [nivelAtivo, simulacaoAtiva, cotaSimulada, pontoOrigem, pontoDestino]);
	// CÁLCULO PREDITIVO DO SENTINELA (RESIDÊNCIA)
	const margemCasa = usuario?.residencia && Number.isFinite(Number(usuario.residencia.cota)) && usuario.residencia.cota !== null
		? Number((usuario.residencia.cota - nivelAtivo).toFixed(1))
		: null;
	const casaEmRisco = margemCasa !== null && margemCasa <= 0.0;

	let estimativaHorasCasa = null;
	if (isSubindo && margemCasa !== null && margemCasa > 0 && velocidadeCmH > 0) {
		const horas = (margemCasa * 100) / velocidadeCmH;
		estimativaHorasCasa = horas <= 72 ? Math.round(horas) : null;
	}

	return (
		<div className="nc-mapa-root w-full flex flex-col font-sans select-none relative overflow-hidden bg-[#e9e4d2]" style={{ height: "100dvh" }}>
			{/* MODAL: MINHAS ROTAS SALVAS */}
			{modalRotasSalvasAberto && (
				<div
					style={{ zIndex: 3000 }}
					className="fixed inset-0 bg-[#04303f]/70 flex items-end sm:items-center justify-center p-0 sm:p-4">
					<div className="nc-folha w-full sm:max-w-md p-6 transition-all max-h-[92dvh] flex flex-col">
						<div className="flex justify-between items-center pb-3 border-b">
							<div className="flex items-center gap-2">
								<span className="w-10 h-10 rounded-xl bg-[#d8f651] border-[1.5px] border-[#04303f] text-[#04303f] flex items-center justify-center"><IconeEstrela size={20} /></span>
								<div>
									<h3 className="font-black text-[#04303f] text-base leading-tight">
										Minhas Rotas Salvas
									</h3>
									<p className="text-[11px] text-[#5d6b60]">{usuario?.email}</p>
								</div>
							</div>
							<button
								onClick={() => setModalRotasSalvasAberto(false)}
								className="text-[#8a958c] hover:text-[#5d6b60] font-bold">
								<IconeFechar size={17} />
							</button>
						</div>

						<div className="flex-1 overflow-y-auto divide-y divide-[#f6f1e3] my-3 space-y-2">
							{minhasRotas.length === 0 ? (
								<div className="text-center py-8 text-[#5d6b60] text-xs">
									<span className="mx-auto mb-2 w-11 h-11 rounded-xl bg-[#f6f1e3] border-[1.5px] border-[#ddd3ba] text-[#0b7a6b] flex items-center justify-center"><IconeRotas size={22} /></span>
									Você ainda não salvou nenhuma rota.
									<br />
									Trace uma rota e toque em <strong>Salvar rota</strong>.
								</div>
							) : (
								minhasRotas.map((r) => {
									const margem = Number((r.cota_corte - nivelAtivo).toFixed(1));
									const bloqueada = margem <= 0;

									let tempoCorte = null;
									if (isSubindo && margem > 0 && velocidadeCmH > 0) {
										const h = (margem * 100) / velocidadeCmH;
										tempoCorte = h <= 72 ? Math.round(h) : null;
									}

									return (
										<div
											key={r.id}
											onClick={() => handleCarregarRotaSalva(r)}
											className="p-3 bg-[#fffdf4] hover:bg-[#f6f1e3] border border-[#ddd3ba] hover:border-[#ddd3ba] rounded-xl cursor-pointer transition flex justify-between items-center">
											<div className="min-w-0 flex-1 pr-2">
												<h4 className="font-bold text-[#04303f] text-xs flex items-center gap-1.5">
													<IconeRotas size={15} className="text-[#0b7a6b] shrink-0" /> {r.nome}
												</h4>
												<p className="text-[11px] text-[#5d6b60] truncate mt-0.5">
													De: {r.origem_nome}
												</p>
												<p className="text-[11px] text-[#5d6b60] truncate">
													Para: {r.destino_nome}
												</p>
												<div className="mt-1 flex items-center gap-2 text-[10px]">
													<span
														className={`px-2 py-0.5 rounded font-bold ${
															bloqueada
																? "bg-[#fbe9e6] text-[#b42318]"
																: tempoCorte !== null && tempoCorte <= 24
																	? "bg-[#fdeadd] text-[#bc4309]"
																	: "bg-[#e0efe7] text-[#177245]"
														}`}>
														{bloqueada
															? "INUNDADA"
															: tempoCorte !== null
																? `Corte em ~${tempoCorte}h (+${margem} m)`
																: `LIVRE (+${margem} m)`}
													</span>
													<span className="text-[#8a958c] font-mono">
														{r.distancia} km
													</span>
												</div>
											</div>
											<button
												onClick={(e) => handleExcluirRota(r.id, e)}
												className="text-[#8a958c] hover:text-[#b42318] p-2 text-sm">
												<IconeLixeira size={15} />
											</button>
										</div>
									);
								})
							)}
						</div>

						<button
							onClick={() => setModalRotasSalvasAberto(false)}
							className="w-full bg-[#f6f1e3] hover:bg-[#ddd3ba] text-[#17251f] font-bold py-2.5 rounded-xl text-xs">
							Fechar
						</button>
					</div>
				</div>
			)}

			{/* MODAL: MEU PERFIL (USUÁRIO LOGADO) */}
			{modalPerfilAberto && usuario && (
				<div
					style={{ zIndex: 3000 }}
					className="fixed inset-0 bg-[#04303f]/70 flex items-end sm:items-center justify-center p-0 sm:p-4">
					<div className="nc-folha w-full sm:max-w-md p-6 transition-all max-h-[92dvh] overflow-y-auto overscroll-contain">
						<div className="flex justify-between items-center pb-3 border-b border-[#f6f1e3]">
							<div className="flex items-center gap-3">
								<div className="w-11 h-11 rounded-full bg-[#0b7a6b] text-white flex items-center justify-center text-lg font-bold shadow-md">
									{usuario.nome ? usuario.nome.charAt(0).toUpperCase() : "U"}
								</div>
								<div>
									<h3 className="font-bold text-[#04303f] text-base leading-tight">
										{usuario.nome || "Minha Conta"}
									</h3>
									<p className="text-xs text-[#5d6b60]">{usuario.email}</p>
								</div>
							</div>
							<button
								onClick={() => setModalPerfilAberto(false)}
								className="text-[#8a958c] hover:text-[#5d6b60] text-lg font-bold p-1">
								<IconeFechar size={17} />
							</button>
						</div>

						<div className="space-y-2.5 my-4">
							{/* Status da Casa */}
							<div
								onClick={() => {
									setModalPerfilAberto(false);
									setModalCasaAberto(true);
								}}
								className="p-3.5 bg-[#fffdf4] hover:bg-[#eef6f1] border border-[#ddd3ba] rounded-2xl flex items-center justify-between cursor-pointer transition">
								<div className="flex items-center gap-3">
									<span className="w-10 h-10 rounded-xl bg-[#d8f651] border-[1.5px] border-[#04303f] text-[#04303f] flex items-center justify-center shrink-0"><IconeCasa size={20} /></span>
									<div>
										<p className="text-xs font-bold text-[#04303f]">
											{usuario.residencia
												? "Configuração da Minha Casa"
												: "Cadastrar Minha Residência"}
										</p>
										<p className="text-[11px] text-[#5d6b60]">
											{usuario.residencia
												? `${usuario.residencia.endereco || "Casa"} • Cota: ${usuario.residencia.cota ?? "sem dado"}${usuario.residencia.cota != null ? "m" : ""}`
												: "Monitore a altitude do seu terreno"}
										</p>
									</div>
								</div>
								<IconeChevronDireita size={16} className="text-[#5d6b60] shrink-0" />
							</div>

							{/* Minhas Rotas Salvas */}
							<div
								onClick={() => {
									setModalPerfilAberto(false);
									setModalRotasSalvasAberto(true);
								}}
								className="p-3.5 bg-[#fffdf4] hover:bg-[#fff7e0] border border-[#ddd3ba] rounded-2xl flex items-center justify-between cursor-pointer transition">
								<div className="flex items-center gap-3">
									<span className="w-10 h-10 rounded-xl bg-[#d8f651] border-[1.5px] border-[#04303f] text-[#04303f] flex items-center justify-center"><IconeEstrela size={20} /></span>
									<div>
										<p className="text-xs font-bold text-[#04303f]">
											Minhas Rotas Salvas
										</p>
										<p className="text-[11px] text-[#5d6b60]">
											{minhasRotas.length > 0
												? `${minhasRotas.length} rotas salvas`
												: "Nenhuma rota salva ainda"}
										</p>
									</div>
								</div>
								<IconeChevronDireita size={16} className="text-[#5d6b60] shrink-0" />
							</div>

							{/* Notificações Push */}
							<div
								onClick={ativarNotificacoesPush}
								className="p-3.5 bg-[#fffdf4] hover:bg-[#eef6f1] border border-[#ddd3ba] rounded-2xl flex items-center justify-between cursor-pointer transition">
								<div className="flex items-center gap-3">
									<span className="w-10 h-10 rounded-xl bg-[#d8f651] border-[1.5px] border-[#04303f] text-[#04303f] flex items-center justify-center shrink-0"><IconeSino size={20} /></span>
									<div>
										<p className="text-xs font-bold text-[#04303f]">
											Notificações Push no Celular
										</p>
										<p className="text-[11px] text-[#5d6b60]">
											{permissaoPush === "granted"
												? "Ativadas com sucesso"
												: "Clique para permitir avisos"}
										</p>
									</div>
								</div>
								<span
									className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
										permissaoPush === "granted"
											? "bg-[#e0efe7] text-[#177245]"
											: "bg-[#fff3d6] text-[#a85b06]"
									}`}>
									{permissaoPush === "granted" ? "Ativo" : "Ativar"}
								</span>
							</div>
						</div>

						{/* Botão Sair */}
						<button
							onClick={() => {
								handleLogout();
								setModalPerfilAberto(false);
							}}
							className="w-full bg-[#fdf0ee] hover:bg-[#fbe9e6] text-[#b42318] font-bold py-2.5 rounded-xl text-xs transition border border-[#f0c4bd]">
							Desconectar da Conta
						</button>
					</div>
				</div>
			)}

			{/* MODAL AUTH REAL COM LGPD */}
			<AuthLGPDModal
				isOpen={modalAuthAberto}
				onClose={() => setModalAuthAberto(false)}
				onLoginSucesso={(user) => {
					setUsuario(user);
					if (!user.residencia) setModalCasaAberto(true);
				}}
			/>

			{/* PASSO 2: CONFIGURAR CASA COM TESTE DE ALERTA PUSH */}
			{modalCasaAberto && (
				<div
					style={{ zIndex: 3000 }}
					className="fixed inset-0 bg-[#04303f]/70 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
					<div className="nc-folha w-full sm:max-w-md p-6 transition-all max-h-[92dvh] overflow-y-auto overscroll-contain">
						<div className="flex justify-between items-center pb-3 border-b border-[#f6f1e3]">
							<div>
								<h3 className="font-semibold text-[#04303f] text-base leading-tight">
									Minha casa
								</h3>
								<p className="text-xs text-[#5d6b60] mt-0.5">{usuario?.email}</p>
							</div>
							<button
								onClick={() => setModalCasaAberto(false)}
								className="w-8 h-8 rounded-full flex items-center justify-center text-[#8a958c] hover:text-[#5d6b60] hover:bg-[#f6f1e3] transition">
								<IconeFechar size={17} />
							</button>
						</div>

						{/* BOTÃO TESTAR NOTIFICAÇÃO NO CELULAR */}
						{usuario?.residencia && (
							<div className="my-3 p-3 bg-[#fffdf4] border border-[#ddd3ba] rounded-xl flex items-center justify-between gap-2">
								<div>
									<p className="font-semibold text-[#04303f] text-xs">
										Alertas no celular
									</p>
									<p className="text-[11px] text-[#5d6b60]">
										Avisa na troca de situação do rio e quando ele se aproxima dos seus lugares salvos. Teste neste aparelho.
									</p>
								</div>
								<button
									type="button"
									onClick={testarNotificacaoEmergencia}
									className="bg-[#04303f] hover:bg-[#17251f] text-white text-xs font-semibold px-3 py-1.5 rounded-lg shadow-sm transition active:scale-95 whitespace-nowrap">
									Testar Alerta
								</button>
							</div>
						)}

						<form onSubmit={handleSalvarCasa} className="space-y-3.5 mt-3">
							{/* CAMPO CEP COM AUTO-PREENCHIMENTO */}
							<div>
								<div className="flex items-center justify-between mb-1">
									<label className="text-xs font-medium text-[#17251f] block">
										CEP (Opcional)
									</label>
									{buscandoCep && (
										<span className="text-[11px] text-[#5d6b60] animate-pulse">
											Buscando logradouro...
										</span>
									)}
								</div>
								<div className="relative">
									<input
										type="text"
										maxLength={9}
										placeholder="95900-000"
										value={casaCep}
										onChange={(e) => handleBuscarCep(e.target.value)}
										className="w-full text-xs p-2.5 bg-[#fffdf4] border border-[#ddd3ba] rounded-xl focus:bg-white focus:border-[#04303f] outline-none transition"
									/>
								</div>
							</div>

							{/* CAMPO RUA / ENDEREÇO */}
							<div className="relative">
								<label className="text-xs font-medium text-[#17251f] mb-1 block">
									Logradouro / Rua
								</label>
								<div className="flex gap-2">
									<input
										type="text"
										placeholder="Ex: Bento Gonçalves, Alfonso Haas..."
										value={casaEndereco}
										onChange={(e) => {
											setCasaEndereco(e.target.value);
											setCasaCoords(null);
											buscarDestinos(e.target.value, setSugestoesCasa);
										}}
										className="flex-1 text-xs p-2.5 bg-[#fffdf4] border border-[#ddd3ba] rounded-xl focus:bg-white focus:border-[#04303f] outline-none transition"
										required
									/>
									<button
										type="button"
										onClick={() => {
											setModoSelecao("casa");
											setModalCasaAberto(false);
										}}
										className="bg-[#f6f1e3] hover:bg-[#ddd3ba] border border-[#ddd3ba] text-[#17251f] text-xs px-3 py-2 rounded-xl font-medium transition active:scale-95 shadow-sm whitespace-nowrap">
										No Mapa
									</button>
								</div>

								{sugestoesCasa.length > 0 && (
									<div className="absolute left-0 right-0 top-full mt-1 bg-white border border-[#ddd3ba] rounded-xl shadow-xl z-50 overflow-hidden divide-y divide-[#f6f1e3] max-h-52 overflow-y-auto">
										<div className="p-2 bg-[#fffdf4] flex items-center justify-between text-xs text-[#5d6b60] font-medium border-b border-[#f6f1e3]">
											<span>Endereços sugeridos</span>
											<button
												type="button"
												onClick={() => setSugestoesCasa([])}
												className="text-[#8a958c] hover:text-[#17251f] px-1">
												<IconeFechar size={17} />
											</button>
										</div>
										{sugestoesCasa.map((s, idx) => (
											<div
												key={idx}
												onClick={() => {
													setCasaEndereco(s.nome);
													setCasaCoords(s.coords);
													setSugestoesCasa([]);
												}}
												className="text-xs p-2.5 hover:bg-[#fffdf4] cursor-pointer flex items-center justify-between gap-2">
												<div className="min-w-0 flex-1">
													<p className="font-semibold text-[#04303f] truncate">
														{s.nome}
													</p>
													<p className="text-[10px] text-[#5d6b60] truncate">
														{s.detalhe}
													</p>
												</div>
												{s.cota && (
													<span className="text-[11px] bg-[#f6f1e3] text-[#17251f] font-bold px-2 py-0.5 rounded-lg border border-[#ddd3ba]">
														{s.cota.toFixed(1)} m
													</span>
												)}
											</div>
										))}
									</div>
								)}
							</div>

							<div className="flex gap-2">
								<div className="w-1/3">
									<label className="text-xs font-medium text-[#17251f] mb-1 block">
										Número
									</label>
									<input
										type="text"
										placeholder="Ex: 145"
										value={casaNumero}
										onChange={(e) => setCasaNumero(e.target.value)}
										className="w-full text-xs p-2.5 bg-[#fffdf4] border border-[#ddd3ba] rounded-xl focus:bg-white focus:border-[#04303f] outline-none transition"
									/>
								</div>
								<div className="flex-1">
									<label className="text-xs font-medium text-[#17251f] mb-1 block">
										Bairro
									</label>
									<input
										type="text"
										placeholder="Ex: Carneiros, Centro..."
										value={casaBairro}
										onChange={(e) => setCasaBairro(e.target.value)}
										className="w-full text-xs p-2.5 bg-[#fffdf4] border border-[#ddd3ba] rounded-xl focus:bg-white focus:border-[#04303f] outline-none transition"
									/>
								</div>
							</div>

							<button
								type="submit"
								disabled={salvandoCasa}
								className="w-full bg-[#04303f] hover:bg-[#17251f] text-white font-semibold py-2.5 rounded-xl text-xs shadow-sm transition active:scale-98">
								{salvandoCasa
									? "Calculando altitude do terreno..."
									: "Salvar Residência"}
							</button>
						</form>
					</div>
				</div>
			)}

			{/* DICA DE CLIQUE NO MAPA */}
			{modoSelecaoEfetivo && (
				<div
					style={{ zIndex: 1150, top: `${alturaTopo + 20}px` }}
					className="absolute left-3 right-3 max-w-md mx-auto bg-[#04303f] text-white px-4 py-2.5 rounded-2xl border-[1.5px] border-[#04303f] shadow-[3px_3px_0_rgba(4,48,63,.5)] text-[13px] font-bold flex items-center justify-between gap-2">
					<span className="flex items-center gap-2 min-w-0">
						<IconePin size={17} className="text-[#d8f651] shrink-0" />
						Toque no mapa para marcar{" "}
						{modoSelecaoEfetivo === "casa"
							? "o lote exato da sua casa"
							: modoSelecaoEfetivo === "lugar"
								? "o lugar que quer salvar"
								: modoSelecaoEfetivo === "origem"
									? "o ponto A"
									: "o ponto B"}
					</span>
					<button
						onClick={() => {
							if (modoSelecaoEfetivo === "lugar") {
								if (onCancelarSelecaoLugar) onCancelarSelecaoLugar();
								return;
							}
							setModoSelecao(null);
							if (modoSelecao === "casa") setModalCasaAberto(true);
						}}
						aria-label="Cancelar marcação"
						className="shrink-0 w-8 h-8 flex items-center justify-center rounded-lg bg-white/15">
						<IconeFechar size={15} />
					</button>
				</div>
			)}

			{/* MAPA */}
			<div className="flex-1 w-full relative z-0">
				{/* COMPONENTES MODULARES MOBILE DA FOTO */}


				<MapContainer zoomControl={false}
					ref={mapRef}
					center={config.centro}
					zoom={config.zoom}
					preferCanvas={true}
					style={{ width: "100%", height: "100%" }}
					minZoom={10}
					maxZoom={19}>
					{/* Zoom +/− só no desktop (CSS esconde <1024px) */}
					<ZoomControl position="bottomright" />
					<CapturadorDeCliques
						modoSelecao={modoSelecaoEfetivo}
						onPontoSelecionado={selecionarPontoNoMapa}
					/>

					{/* Camada base escolhida na legenda (sem controle solto do Leaflet) */}
					{camadaBase === "topografia" ? (
						<TileLayer
							key="topografia"
							url="https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png"
							attribution="&copy; OpenStreetMap, SRTM · OpenTopoMap (CC-BY-SA)"
							maxZoom={17}
						/>
					) : (
						<TileLayer
							key="ruas"
							url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
							attribution="&copy; OpenStreetMap"
							maxZoom={19}
						/>
					)}

					{/* Mancha oficial progressiva, abaixo das ruas */}
					<CamadaManchaOficial nivelAtivo={nivelAtivo} ligada={manchaLigada} />

					{/* Ruas (Camada Canvas Imperativa com Atualização Diferencial Zero-Lag) */}
					<CamadaRuasOtimizada
						segmentosBase={segmentosBase}
						nivelAtivo={nivelAtivo}
						toqueAtivo={!modoSelecaoEfetivo}
						alturaTopo={alturaTopo}
					/>

					{/* ROTA NAVEGÁVEL DE CARRO (ROXO VIBRANTE DE ALTO CONTRASTE) */}
					{dadosRota &&
						dadosRota.coordsCarro &&
						dadosRota.coordsCarro.length > 1 && (
							<>
								{/* Contorno escuro para destacar sobre qualquer fundo */}
								<Polyline
									positions={dadosRota.coordsCarro}
									pathOptions={{ color: "#04303f", weight: 9, opacity: 0.55 }}
								/>
								{/* Linha principal: verde-azulada só rota segura verificada;
								    âmbar quando incerta/ilhada/externa/fora de cobertura/
								    classe C; vermelha tracejada se cruza bloqueio conhecido. */}
								<Polyline
									positions={dadosRota.coordsCarro}
									pathOptions={
										nivelApresentacaoRota(dadosRota) === "segura"
											? { color: "#0b7a6b", weight: 5, opacity: 1.0 }
											: nivelApresentacaoRota(dadosRota) === "bloqueio"
												? { color: "#b42318", weight: 5, opacity: 0.95, dashArray: "8, 12" }
												: {
													color: "#a85b06",
													weight: 5,
													opacity: 1.0,
													dashArray: dadosRota.status === "externa" ? "2, 8" : null,
												}
									}
								/>
							</>
						)}

					{/* ROTA INTRANSITÁVEL / A PÉ (TRACEJADO VERMELHO DE ALERTA) */}
					{dadosRota &&
						dadosRota.coordsBloqueado &&
						dadosRota.coordsBloqueado.length > 1 && (
							<Polyline
								positions={dadosRota.coordsBloqueado}
								pathOptions={{
									color: "#b42318",
									weight: 5,
									opacity: 0.9,
									dashArray: "8, 12",
								}}
							/>
						)}

					{/* MARCADOR NO PONTO LIMITE DO CARRO (ONDE COMEÇA A ÁGUA) */}
					{dadosRota && dadosRota.pontoParada && (
						<Marker
							position={dadosRota.pontoParada}
							icon={L.divIcon({
								className: "custom-stop-marker",
								html: `
              <div style="background-color: #b42318; color: white; border-radius: 9999px; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; font-size: 17px; font-weight: 800; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.4); border: 2px solid white; cursor: pointer;">
                ×
              </div>
            `,
								iconSize: [32, 32],
								iconAnchor: [16, 16],
							})}>
							<Popup autoPanPaddingTopLeft={[16, alturaTopo + 24]} autoPanPaddingBottomRight={[16, 230]}>
								<div style={{ textAlign: "center", minWidth: "180px" }}>
									<div
										style={{
											fontWeight: "bold",
											color: "#b42318",
											fontSize: "13px",
										}}>
										LIMITE DE ACESSO DE CARRO
									</div>
									<p
										style={{
											margin: "6px 0 0",
											fontSize: "12px",
											color: "#5d6b60",
										}}>
										A partir deste ponto a via encontra-se{" "}
										<strong>submersa ou intransponível</strong>.
									</p>
								</div>
							</Popup>
						</Marker>
					)}

					{/* Marcador da Localização GPS Atual do Usuário */}
					{localizacaoGPS && (
						<Marker position={localizacaoGPS} icon={iconeUsuarioGPS}>
							<Popup autoPanPaddingTopLeft={[16, alturaTopo + 24]} autoPanPaddingBottomRight={[16, 230]}>
								<div className="text-xs p-1 font-sans">
									<h4 className="font-bold text-[#0b7a6b] text-sm flex items-center gap-1">
										Você está aqui
									</h4>
									<p className="text-[#5d6b60] text-[11px] mt-0.5">
										Posição obtida pelo GPS do seu dispositivo.
									</p>
									<button
										onClick={() => {
											setPontoOrigem(localizacaoGPS);
											setTextoOrigem("Minha Posição Atual (GPS)");
											setPainelRotaAberto(true);
										}}
										className="mt-2 w-full bg-[#0b7a6b] hover:bg-[#0b7a6b] text-white font-bold py-1 px-2 rounded text-[11px] transition shadow-xs cursor-pointer">
										Traçar Rota a Partir Daqui
									</button>
								</div>
							</Popup>
						</Marker>
					)}

					{usuario?.residencia?.coords && (
						<Marker
							position={usuario.residencia.coords}
							icon={iconeCasa}
							draggable={true}
							eventHandlers={{
								dragend: (e) => {
									const pos = e.target.getLatLng();
									const novasCoords = [
										parseFloat(pos.lat.toFixed(6)),
										parseFloat(pos.lng.toFixed(6)),
									];
									setCasaCoords(novasCoords);
									if (typeof setUsuario === "function" && usuario) {
										setUsuario((prev) => ({
											...prev,
											residencia: { ...prev.residencia, coords: novasCoords },
										}));
									}
								},
							}}>
							<Popup autoPanPaddingTopLeft={[16, alturaTopo + 24]} autoPanPaddingBottomRight={[16, 230]}>
								<div className="text-xs p-1 font-sans min-w-[200px]">
									<h4 className="font-bold text-[#04303f] text-sm">
										{usuario.residencia.endereco || "Minha residência"}
									</h4>
									{usuario.residencia.bairro && (
										<p className="text-[#5d6b60]">{usuario.residencia.bairro}</p>
									)}
									<div className="mt-1.5 pt-1.5 border-t border-[#f6f1e3] flex flex-col gap-0.5">
										<p className="text-[#17251f]">
											Altitude do Solo:{" "}
											<strong className="text-[#0b7a6b]">
												{usuario.residencia.cota != null ? `${usuario.residencia.cota}m` : "sem dado"}
											</strong>
										</p>
										<p className="text-[#17251f]">
											Situação Atual:{" "}
											<strong
												className={
													margemCasa > 1
														? "text-[#177245]"
														: margemCasa > 0
															? "text-[#a85b06]"
															: "text-[#b42318]"
												}>
												{margemCasa === null ? "Sem cota calibrada para este endereço" : margemCasa > 0
													? `Margem estimada ${formatarMargemFaixa(usuario.residencia.cota, nivelAtivo)}`
													: `Submerso por ${Math.abs(margemCasa)}m`}
											</strong>
										</p>
									</div>
								</div>
							</Popup>
						</Marker>
					)}

					{/* TODOS OS DEMAIS PONTOS DE INTERESSE SALVOS DO USUÁRIO */}
					{usuario?.pontosInteresse?.map((pt) => {
						if (!pt.coords || !Array.isArray(pt.coords)) return null;
						// Calcula a cota precisa com base na localização exata das coordenadas do pino no terreno
						const cotaPrecisaGPS = estimarCotaTerreno(pt.coords[0], pt.coords[1], pt.endereco || pt.nome, listaRuas);
						const cotaPt = Number(cotaPrecisaGPS || pt.cota || 19.5);
						const margemPt = Number((cotaPt - nivelAtivo).toFixed(1));

						return (
							<Marker
								key={`pt-interesse-${pt.id}`}
								position={pt.coords}
								icon={iconePontoInteresse}>
								<Popup autoPanPaddingTopLeft={[16, alturaTopo + 24]} autoPanPaddingBottomRight={[16, 230]}>
									<div className="text-xs p-1 font-sans min-w-[200px]">
										<div className="flex items-center gap-1.5 mb-0.5">
											<IconePin size={16} className="text-[#0b7a6b] shrink-0" />
											<h4 className="font-bold text-[#04303f] text-sm truncate">
												{pt.nome}
											</h4>
										</div>
										<p className="text-[#5d6b60] text-[11px] mb-1.5">
											{pt.endereco}
										</p>
										<div className="pt-1.5 border-t border-[#f6f1e3] flex flex-col gap-0.5">
											<p className="text-[#17251f]">
												Altitude:{" "}
												<strong className="text-[#0b7a6b]">
													{cotaPt.toFixed(1)}m
												</strong>
											</p>
											<p className="text-[#17251f]">
												Situação:{" "}
												<strong
													className={
														margemPt > 1
															? "text-[#177245]"
															: margemPt > 0
																? "text-[#a85b06]"
																: "text-[#b42318]"
													}>
													{margemPt > 0
														? `Margem estimada ${formatarMargemFaixa(cotaPt, nivelAtivo)}`
														: `Submerso por ${Math.abs(margemPt)}m`}
												</strong>
											</p>
										</div>
									</div>
								</Popup>
							</Marker>
						);
					})}
					{pontoBusca?.coords && (
						<Marker position={pontoBusca.coords} icon={iconeBusca}>
							<Popup autoPanPaddingTopLeft={[16, alturaTopo + 24]} autoPanPaddingBottomRight={[16, 240]}>
								<div className="text-xs p-1 font-sans min-w-[200px]">
									<h4 className="font-bold text-[#04303f] text-sm">{pontoBusca.nome}</h4>
									{pontoBusca.detalhe && <p className="text-[#5d6b60] text-[11px] mt-0.5">{pontoBusca.detalhe}</p>}
									{pontoBusca.cota !== null && pontoBusca.cota !== undefined ? (
										<p className="text-[#17251f] mt-1.5">
											Cota estimada (régua ANA):{" "}
											<strong className="text-[#0b7a6b]">
												{Number(pontoBusca.cota).toFixed(1).replace(".", ",")} m (±1,0 m)
											</strong>
										</p>
									) : (
										<p className="text-[#5d6b60] mt-1.5 font-semibold">
											Sem dado de cota neste endereço — trate como incerto.
										</p>
									)}
								</div>
							</Popup>
						</Marker>
					)}
					{pontoOrigem && <Marker position={pontoOrigem} icon={iconeOrigem} />}
					{pontoDestino && (
						<Marker position={pontoDestino} icon={iconeDestino} />
					)}

				</MapContainer>
			</div>
		</div>
	);
};

export default MapaInterativo;
