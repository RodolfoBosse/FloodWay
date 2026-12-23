import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  Compass,
  AlertTriangle,
  CloudRain,
  History,
  Waves,
  Map as MapIcon, LogoNaCota
} from "../icons";
import GoogleAdSenseBlock from "../common/GoogleAdSenseBlock";
import { LIMIARES_COTA, REGUA_NIVEL, pctReguaNivel, parseDataLeitura, statusCota, textoFonteHorario } from "../../services/cotas";
import { detectarAppWidgetInstalado } from "../../services/avisoWidget";

/* ------------------------------------------------------------------ */
/* Formatação pt-BR e leitura defensiva dos contratos da API          */
/* ------------------------------------------------------------------ */

/** Número finito ou null — campo ausente não vira número inventado. */
function numero(valor) {
  if (valor === null || valor === undefined || valor === "") return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

/** Formata com vírgula decimal e separador de milhar pt-BR. */
function fmt(valor, casas = 1) {
  const n = numero(valor);
  if (n === null) return null;
  return n.toLocaleString("pt-BR", {
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  });
}

/** Vazão: sem casa decimal quando grande, uma casa quando pequena. */
function fmtVazao(valor) {
  const n = numero(valor);
  if (n === null) return null;
  return fmt(n, Math.abs(n) >= 100 ? 0 : 1);
}

/** "há 12 min" / "há 3h" / "há 2 dias" a partir de minutos ou da data. */
function textoIdade(minutosAtras, dataLeitura) {
  let minutos = numero(minutosAtras);
  const data = parseDataLeitura(dataLeitura);
  if (data) {
    // A data original manda: minutos_atras envelhece junto com cache.
    minutos = Math.max(0, Math.round((Date.now() - data.getTime()) / 60000));
  }
  if (minutos === null) return null;
  if (minutos < 2) return "agora há pouco";
  if (minutos < 60) return `há ${Math.round(minutos)} min`;
  if (minutos < 48 * 60) return `há ${Math.round(minutos / 60)}h`;
  return `há ${Math.round(minutos / (24 * 60))} dias`;
}

/** "leitura às 13:42 (há 12 min)" — ou null sem horário conhecido. */
function textoHorarioIdade(dataLeitura, minutosAtras) {
  const data = parseDataLeitura(dataLeitura);
  const idade = textoIdade(minutosAtras, dataLeitura);
  if (!data) return idade ? `leitura ${idade}` : null;
  const hora = data.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
  return idade ? `leitura às ${hora} (${idade})` : `leitura às ${hora}`;
}

/** Busca JSON de um endpoint da home sem derrubar a página se falhar. */
function useDadosApi(url) {
  const [estado, setEstado] = useState({ dados: null, carregando: true, erro: false });

  useEffect(() => {
    const controle = new AbortController();
    fetch(url, { signal: controle.signal })
      .then((resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.json();
      })
      .then((dados) => setEstado({ dados, carregando: false, erro: false }))
      .catch((e) => {
        if (e?.name !== "AbortError") {
          setEstado({ dados: null, carregando: false, erro: true });
        }
      });
    return () => controle.abort();
  }, [url]);

  return estado;
}

/* ------------------------------------------------------------------ */
/* Seção: o que vem descendo (estações a montante)                    */
/* ------------------------------------------------------------------ */

function textoTendenciaMontante(tendenciaCmH) {
  const t = numero(tendenciaCmH);
  if (t === null) return null;
  if (t > 0.5) return { texto: `subindo ${fmt(t, 1)} cm/h`, classe: "text-[#bc4309]" };
  if (t < -0.5) return { texto: `descendo ${fmt(Math.abs(t), 1)} cm/h`, classe: "text-[#177245]" };
  return { texto: `estável (${fmt(t, 1)} cm/h)`, classe: "text-[#5d6b60]" };
}

function SecaoMontante() {
  const { dados, carregando, erro } = useDadosApi("/api/montante");
  const estacoes = Array.isArray(dados?.estacoes) ? dados.estacoes : [];
  const fonte = typeof dados?.fonte === "string" && !/^https?:\/\//i.test(dados.fonte)
    ? dados.fonte
    : null;

  return (
    <section className="nc-secao p-6 shadow-[0_4px_24px_rgba(0,0,0,0.04)] border border-[#f6f1e3] space-y-3">
      <div className="flex items-center gap-2 text-[#0b7a6b] font-extrabold text-sm">
        <Waves size={18} />
        <span>O que vem descendo</span>
      </div>
      <p className="text-xs sm:text-sm text-[#5d6b60] leading-relaxed">
        É o que vem de rio acima. Se esses números subirem, pode chegar
        mais água aqui — mas não é previsão. Fica de olho no nível em
        Porto de Estrela, aqui em cima.
      </p>

      {carregando && (
        <p className="text-xs text-[#8a958c] font-medium">Buscando as estações rio acima…</p>
      )}
      {!carregando && erro && (
        <p className="text-xs text-[#5d6b60] font-medium">
          Não carregou agora. O nível de Porto de Estrela, aqui em cima,
          continua valendo.
        </p>
      )}
      {!carregando && !erro && estacoes.length === 0 && (
        <p className="text-xs text-[#5d6b60] font-medium">
          Nenhuma estação rio acima com dado agora.
        </p>
      )}

      {!carregando && !erro && estacoes.length > 0 && (
        <ul className="space-y-2.5">
          {estacoes.map((estacao, indice) => {
            const nivel = numero(estacao?.nivel_m);
            const semDado = Boolean(estacao?.erro) || nivel === null;
            const chuva24h = fmt(estacao?.chuva_24h_mm, 1);
            const vazao = fmtVazao(estacao?.vazao_m3s);
            const tendencia = textoTendenciaMontante(estacao?.tendencia_cm_h);
            const horario = textoHorarioIdade(estacao?.data_leitura, estacao?.minutos_atras);
            return (
              <li
                key={estacao?.codigo ?? indice}
                className="p-3.5 bg-[#fffdf4] rounded-2xl border border-[#f6f1e3]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-sm font-bold text-[#04303f] block truncate">
                      {estacao?.nome || estacao?.codigo || "Estação rio acima"}
                    </span>
                    {estacao?.rio && (
                      <span className="text-[11px] text-[#bfe3da] font-medium">{estacao.rio}</span>
                    )}
                  </div>
                  {semDado ? (
                    <span className="text-xs font-bold text-[#8a958c] whitespace-nowrap pt-1">
                      sem dado agora
                    </span>
                  ) : (
                    <div className="text-right whitespace-nowrap">
                      <span className="text-lg font-black text-[#04303f] leading-none block">
                        {fmt(nivel, 2)} m
                      </span>
                      <span className="text-[10px] text-[#8a958c] font-semibold">
                        régua local da estação
                      </span>
                    </div>
                  )}
                </div>

                {!semDado && (chuva24h || vazao || tendencia || horario) && (
                  <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-[11px] font-semibold text-[#5d6b60]">
                    {chuva24h && <span>Chuva 24h: {chuva24h} mm</span>}
                    {vazao && <span>Vazão: {vazao} m³/s</span>}
                    {tendencia && <span className={tendencia.classe}>{tendencia.texto}</span>}
                    {horario && <span className="text-[#8a958c]">{horario}</span>}
                  </div>
                )}
                {!semDado && estacao?.qualidade_ok === false && (
                  <p className="text-[11px] font-semibold text-[#a85b06] mt-1.5">
                    A ANA sinalizou problema na qualidade desta leitura.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {fonte && (
        <p className="text-[11px] text-[#8a958c] font-medium">Fonte: {fonte}</p>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Seção: histórico consolidado                                       */
/* ------------------------------------------------------------------ */

const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];
const MESES_CURTOS = [
  "jan", "fev", "mar", "abr", "mai", "jun",
  "jul", "ago", "set", "out", "nov", "dez",
];

/** "2026-06" -> { longo: "junho de 2026", curto: "jun/2026" } ou null. */
function rotuloAnoMes(anoMes) {
  const m = String(anoMes ?? "").match(/^(\d{4})-(\d{2})/);
  if (!m) return null;
  const mes = Number(m[2]) - 1;
  if (mes < 0 || mes > 11) return null;
  return { longo: `${MESES[mes]} de ${m[1]}`, curto: `${MESES_CURTOS[mes]}/${m[1]}` };
}

/** Dia pode vir como número ou data completa; devolve o dia do mês. */
function diaDoMes(dia) {
  if (typeof dia === "string" && dia.includes("-")) {
    const n = Number(dia.slice(-2));
    return Number.isFinite(n) ? n : null;
  }
  const n = numero(dia);
  return n === null ? null : Math.round(n);
}

function GraficoHistorico({ dias, maxima, referenciaMaio24 }) {
  const largura = 320;
  const altura = 140;
  const margemEsq = 30;
  const margemDir = 34;
  const margemTopo = 10;
  const margemBase = 8;
  const areaLargura = largura - margemEsq - margemDir;
  const areaAltura = altura - margemTopo - margemBase;
  // Escala cobre pelo menos até a cota de inundação para os limiares
  // oficiais aparecerem; a referência de maio/24 só entra se couber.
  const yMax = Math.max(LIMIARES_COTA.inundacao + 1, maxima * 1.1);
  const y = (valor) => margemTopo + areaAltura - (valor / yMax) * areaAltura;
  const passo = areaLargura / dias.length;
  const larguraBarra = Math.max(2, passo * 0.7);

  const corBarra = (nivel) =>
    nivel >= LIMIARES_COTA.inundacao ? "#b42318"
    : nivel >= LIMIARES_COTA.alerta ? "#bc4309"
    : nivel >= LIMIARES_COTA.atencao ? "#a85b06"
    : "#177245";

  const limiares = [
    { valor: LIMIARES_COTA.atencao, rotulo: "Atenção", cor: "#a85b06" },
    { valor: LIMIARES_COTA.alerta, rotulo: "Alerta", cor: "#bc4309" },
    { valor: LIMIARES_COTA.inundacao, rotulo: "Inundação", cor: "#b42318" },
  ].filter((l) => l.valor <= yMax);

  return (
    <svg
      viewBox={`0 0 ${largura} ${altura}`}
      className="w-full h-auto"
      role="img"
      aria-label={`Gráfico de barras do nível diário consolidado, máxima de ${fmt(maxima, 2)} metros no período`}
    >
      {[0, yMax / 2, yMax].map((valor) => (
        <g key={valor}>
          <line
            x1={margemEsq}
            x2={largura - margemDir}
            y1={y(valor)}
            y2={y(valor)}
            stroke="#ddd3ba"
            strokeWidth="1"
          />
          <text x={margemEsq - 4} y={y(valor) + 3} textAnchor="end" fontSize="8" fill="#8a958c">
            {fmt(valor, 0)}m
          </text>
        </g>
      ))}

      {dias.map((d, i) => (
        <rect
          key={d.dia}
          x={margemEsq + i * passo + (passo - larguraBarra) / 2}
          y={y(d.nivel)}
          width={larguraBarra}
          height={Math.max(1, margemTopo + areaAltura - y(d.nivel))}
          rx="1.5"
          fill={corBarra(d.nivel)}
        >
          <title>{`Dia ${d.dia}: ${fmt(d.nivel, 2)} m`}</title>
        </rect>
      ))}

      {limiares.map((l) => (
        <g key={l.rotulo}>
          <line
            x1={margemEsq}
            x2={largura - margemDir}
            y1={y(l.valor)}
            y2={y(l.valor)}
            stroke={l.cor}
            strokeWidth="1"
            strokeDasharray="3 3"
            opacity="0.7"
          />
          <text x={largura - margemDir + 3} y={y(l.valor) + 3} fontSize="7.5" fill={l.cor} fontWeight="bold">
            {fmt(l.valor, 0)}m
          </text>
        </g>
      ))}

      {referenciaMaio24 !== null && referenciaMaio24 <= yMax && (
        <g>
          <line
            x1={margemEsq}
            x2={largura - margemDir}
            y1={y(referenciaMaio24)}
            y2={y(referenciaMaio24)}
            stroke="#7f1d1d"
            strokeWidth="1.5"
            strokeDasharray="5 3"
          />
          <text x={largura - margemDir + 3} y={y(referenciaMaio24) + 3} fontSize="7.5" fill="#7f1d1d" fontWeight="bold">
            {fmt(referenciaMaio24, 2)}m
          </text>
        </g>
      )}
    </svg>
  );
}

function SecaoHistorico() {
  const { dados, carregando, erro } = useDadosApi("/api/historico");

  const meses = (Array.isArray(dados?.meses) ? dados.meses : [])
    .map((mes) => ({
      anoMes: mes?.ano_mes,
      dias: (Array.isArray(mes?.dias) ? mes.dias : [])
        .map((d) => ({ dia: diaDoMes(d?.dia), nivel: numero(d?.nivel_m) }))
        .filter((d) => d.dia !== null && d.nivel !== null)
        .sort((a, b) => a.dia - b.dia),
      maxima: numero(mes?.maxima_m),
      diaMaxima: diaDoMes(mes?.dia_maxima),
    }))
    .filter((mes) => mes.dias.length > 0)
    .sort((a, b) => String(a.anoMes).localeCompare(String(b.anoMes)));
  const mesRecente = meses.length > 0 ? meses[meses.length - 1] : null;

  const maxima = mesRecente
    ? mesRecente.maxima ?? Math.max(...mesRecente.dias.map((d) => d.nivel))
    : null;
  const diaMaxima = mesRecente
    ? mesRecente.diaMaxima ??
      mesRecente.dias.reduce((maior, d) => (d.nivel > maior.nivel ? d : maior), mesRecente.dias[0]).dia
    : null;
  const rotuloMes = mesRecente ? rotuloAnoMes(mesRecente.anoMes) : null;

  const referenciaMaio24 =
    numero(dados?.referencia_maio24?.pico_m) ?? LIMIARES_COTA.maio24;
  const dataReferencia = String(dados?.referencia_maio24?.data ?? "").match(
    /^(\d{4})-(\d{2})-(\d{2})/
  );

  const semDado = (Array.isArray(dados?.sem_dado_consolidado)
    ? dados.sem_dado_consolidado
    : []
  )
    .map((item) => {
      const anoMes = typeof item === "object" && item !== null ? item.ano_mes : item;
      return rotuloAnoMes(anoMes)?.curto ?? String(anoMes ?? "");
    })
    .filter(Boolean);

  return (
    <section className="nc-secao p-6 shadow-[0_4px_24px_rgba(0,0,0,0.04)] border border-[#f6f1e3] space-y-3">
      <div className="flex items-center gap-2 text-[#0b7a6b] font-extrabold text-sm">
        <History size={18} />
        <span>Histórico do nível</span>
      </div>

      {carregando && (
        <p className="text-xs text-[#8a958c] font-medium">Buscando o histórico…</p>
      )}
      {!carregando && erro && (
        <p className="text-xs text-[#5d6b60] font-medium">
          Não carregou o histórico agora.
        </p>
      )}
      {!carregando && !erro && !mesRecente && (
        <p className="text-xs text-[#5d6b60] font-medium">
          Histórico ainda indisponível.
        </p>
      )}

      {!carregando && !erro && mesRecente && (
        <>
          <p className="text-xs sm:text-sm text-[#5d6b60] leading-relaxed">
            Como o rio se comportou dia a dia em{" "}
            <strong>{rotuloMes?.longo ?? mesRecente.anoMes}</strong>, o mês
            fechado mais recente na fonte oficial. Não é o nível de hoje.
          </p>
          <GraficoHistorico
            dias={mesRecente.dias}
            maxima={maxima}
            referenciaMaio24={referenciaMaio24}
          />
          <div className="flex justify-between text-[10px] font-bold text-[#8a958c] -mt-1 px-1">
            <span>dia {mesRecente.dias[0].dia}</span>
            <span>dia {mesRecente.dias[mesRecente.dias.length - 1].dia}</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="bg-[#fffdf4] p-3 rounded-2xl border border-[#f6f1e3]">
              <span className="text-[11px] font-bold text-[#5d6b60] block">
                Máxima do mês
              </span>
              <span className="text-base font-black text-[#04303f]">
                {fmt(maxima, 2)} m
              </span>
              <span className="text-[11px] text-[#5d6b60] block">dia {diaMaxima}</span>
            </div>
            <div className="bg-[#fdf0ee]/60 p-3 rounded-2xl border border-[#fbe9e6]">
              <span className="text-[11px] font-bold text-[#b42318] block">
                Referência maio/2024
              </span>
              <span className="text-base font-black text-[#b42318]">
                {fmt(referenciaMaio24, 2)} m
              </span>
              <span className="text-[11px] text-[#b42318] block">
                {dataReferencia
                  ? `pico em ${dataReferencia[3]}/${dataReferencia[2]}/${dataReferencia[1]}`
                  : "pico registrado nesta régua"}
                {referenciaMaio24 > Math.max(LIMIARES_COTA.inundacao + 1, maxima * 1.1)
                  ? " — acima da escala deste gráfico"
                  : ""}
              </span>
            </div>
          </div>
        </>
      )}

      {!carregando && !erro && semDado.length > 0 && (
        <p className="text-[11px] text-[#8a958c] font-medium">
          De {semDado[0]} a {semDado[semDado.length - 1]} ainda não tem
          histórico fechado — a fonte oficial demora para consolidar. O
          nível de hoje está aqui em cima, na leitura mais recente.
        </p>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Página                                                             */
/* ------------------------------------------------------------------ */

export default function PortalEditorialPage({
  cotaAtual,
  onIniciarNavegacao,
  onAbrirPolitica,
  onAbrirTermos,
  onAbrirAnalytics,
  onAbrirAlertas,
  onAbrirWidget
}) {
  // App do widget já instalado: o card de divulgação some do Guia.
  const [widgetInstalado, setWidgetInstalado] = useState(false);
  useEffect(() => {
    let vivo = true;
    detectarAppWidgetInstalado(navigator).then((instalado) => {
      if (vivo && instalado) setWidgetInstalado(true);
    });
    return () => { vivo = false; };
  }, []);

  const nivelRio = numero(cotaAtual?.nivel);
  const statusRio = nivelRio === null ? "Sem leitura" : statusCota(nivelRio);
  const classeStatusRio =
    statusRio === "Inundação" ? "bg-[#fbe9e6] text-[#b42318]"
    : statusRio === "Alerta" ? "bg-[#fdeadd] text-[#bc4309]"
    : statusRio === "Atenção" ? "bg-[#fff3d6] text-[#a85b06]"
    : "bg-[#e0efe7] text-[#177245]";
  const tendenciStatus = (cotaAtual?.velocidade_formatada || "aguardando leitura oficial");

  // Emergência (Alerta/Inundação): a marca recua. Ficam nível, status,
  // tendência, telefones e botão do mapa; chuva, vazão, montante,
  // histórico, editorial e anúncios somem até o rio baixar.
  const emergencia = statusRio === "Alerta" || statusRio === "Inundação";

  const chuva24h = fmt(cotaAtual?.chuva_24h_mm, 1);
  const chuva48h = fmt(cotaAtual?.chuva_48h_mm, 1);
  const vazaoEstimada = fmtVazao(cotaAtual?.vazao_estimada_m3s);
  const qualidadeSinalizada = cotaAtual?.qualidade_ok === false;

  const dataLeitura = parseDataLeitura(cotaAtual?.data_leitura);
  const idadeMin = dataLeitura
    ? Math.max(0, (Date.now() - dataLeitura.getTime()) / 60000)
    : numero(cotaAtual?.minutos_atras) ?? numero(cotaAtual?.atraso_telemetria_min);
  const leituraVelha = Boolean(
    cotaAtual &&
      (cotaAtual.estacao_offline ||
        cotaAtual.leitura_desatualizada ||
        (idadeMin !== null && idadeMin > 120))
  );

  return (
    <div className="nc-portal w-full min-h-screen text-[#17251f] flex flex-col items-center" style={{ touchAction: 'auto' }}>

      {/* BARRA SUPERIOR CLEAN NO PADRÃO DO APP */}
      <header className="nc-portal-topo w-full sticky top-0 z-30 px-3 min-[360px]:px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <LogoNaCota size={44} />
          <div>
            <h1 className="font-extrabold text-xl text-white tracking-tight leading-none">
              Na Cota
            </h1>
            <span className="text-[11px] min-[360px]:text-xs text-[#d8f651] font-bold whitespace-nowrap">{emergencia ? "nível do rio e rotas" : "sempre de olho na cota"}</span>
          </div>
        </div>

        <button
          onClick={onIniciarNavegacao}
          className="nc-btn-primario active:scale-95 text-xs px-2.5 min-[360px]:px-3.5 py-2 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
        >
          <MapIcon size={14} />
          <span>Ver no mapa</span>
        </button>
      </header>

      {/* CONTEÚDO PRINCIPAL (LAYOUT CLEAN, CARD COM BORDAS ARREDONDADAS E SOMBRA LEVE) */}
      <main className="nc-portal-conteudo w-full max-w-2xl px-4 py-5 space-y-4">

        {/* CARD PRINCIPAL DE STATUS DO RIO (MESMO ESTILO DO METRICS BOTTOM SHEET) */}
        <section className="nc-hero p-4 min-[360px]:p-6 space-y-4">
          <div className="flex justify-between items-start">
            <div>
              <span className="text-[12px] font-bold text-[#bfe3da] block mb-1">
                Nível do Rio Taquari
              </span>
              <div className="flex items-baseline gap-2">
                <span className="text-[50px] min-[360px]:text-[64px] sm:text-7xl font-extrabold text-white tabular-nums tracking-[-0.03em] whitespace-nowrap leading-none">
                  {nivelRio === null ? "—" : <>{fmt(nivelRio, 2)}<span className="text-3xl text-[#d8f651]"> m</span></>}
                </span>
              </div>
            </div>

            <div className="flex flex-col items-end gap-1.5 shrink-0">
              <span className={`nc-situacao ${statusRio === "Inundação" ? "inundacao" : statusRio === "Alerta" ? "alerta" : statusRio === "Atenção" ? "atencao" : statusRio === "Normal" ? "normal" : "sem-leitura"}`}>
                {statusRio}
              </span>
              <span className="text-[11px] text-[#bfe3da] font-medium text-right max-w-[104px]">
                {tendenciStatus}
              </span>
            </div>
          </div>

          {/* FRASE DE AÇÃO NA EMERGÊNCIA */}
          {emergencia && (
            <p
              role="alert"
              className={`text-sm font-bold leading-snug rounded-2xl px-4 py-3 border ${
                statusRio === "Inundação"
                  ? "bg-[#fdf0ee] border-[#f0c4bd] text-[#b42318]"
                  : "bg-[#fdf0e6] border-[#bc4309] text-[#bc4309]"
              }`}
            >
              {statusRio === "Inundação"
                ? "Não atravesse área alagada. Vá para um lugar alto. Em emergência, ligue 199 ou 193."
                : "Quem mora perto do rio: deixa rota e pertences prontos e acompanha o nível de perto."}
            </p>
          )}

          {!emergencia && nivelRio !== null && (
            <p className="text-base font-extrabold text-[#d8f651]">
              {statusRio === "Atenção" ? "Chegou na cota de atenção. Fica de olho." : "Tá abaixo da cota de atenção."}
            </p>
          )}
          {/* CHUVA E VAZÃO JUNTO DO NÍVEL (RECUAM NA EMERGÊNCIA) */}
          {!emergencia && (chuva24h || vazaoEstimada) && (
            <div className="grid grid-cols-2 gap-2.5">
              {chuva24h && (
                <div className="bg-white/10 p-3 rounded-xl border border-white/25">
                  <span className="flex items-center gap-1.5 text-[11px] font-bold text-[#d8f651]">
                    <CloudRain size={14} />
                    Chuva 24h na estação
                  </span>
                  <span className="text-lg font-extrabold text-white block mt-0.5 tabular-nums">
                    {chuva24h} mm
                  </span>
                  {chuva48h && (
                    <span className="text-[11px] text-[#bfe3da] font-medium">
                      48h: {chuva48h} mm
                    </span>
                  )}
                </div>
              )}
              {vazaoEstimada && (
                <div className="bg-white/10 p-3 rounded-xl border border-white/25">
                  <span className="flex items-center gap-1.5 text-[11px] font-bold text-[#d8f651]">
                    <Waves size={14} />
                    Vazão estimada
                  </span>
                  <span className="text-lg font-extrabold text-white block mt-0.5 tabular-nums">
                    {vazaoEstimada} m³/s
                  </span>
                  <span className="text-[11px] text-[#bfe3da] font-medium">
                    estimativa, não é medição direta
                  </span>
                </div>
              )}
            </div>
          )}

          {/* RÉGUA VISUAL DE COTAS */}
          <div className="pt-2">
            <div className="nc-regua relative"><span className="seg-normal" /><span className="seg-atencao" /><span className="seg-alerta" /><span className="seg-inundacao" />
              <div className="absolute top-0 bottom-0 w-[2.5px] bg-[#f6f1e3]" style={{ left: `${pctReguaNivel(LIMIARES_COTA.maio24)}%` }} title="Pico de maio/2024: 33,67 m" />
              <div
                className="absolute top-1/2 -translate-y-1/2 w-5 h-5 bg-[#d8f651] border-[2.5px] border-[#04303f] rounded-full transition-all"
                style={{
                  left: `clamp(10px, ${nivelRio === null ? 0 : pctReguaNivel(nivelRio)}%, calc(100% - 10px))`,
                  opacity: nivelRio === null ? 0 : 1,
                  transform: "translate(-50%, -50%)",
                }}
              />
            </div>
            <div className="relative w-full h-5 text-[11px] font-bold text-[#bfe3da] mt-2">
              <span className="absolute left-0">{REGUA_NIVEL.min} m</span>
              <span className="absolute -translate-x-1/2 text-[#f0c46b]" style={{ left: `${pctReguaNivel(LIMIARES_COTA.atencao)}%` }}>15</span>
              <span className="absolute -translate-x-1/2 text-[#f5a26b]" style={{ left: `${pctReguaNivel(LIMIARES_COTA.alerta)}%` }}>17</span>
              <span className="absolute -translate-x-1/2 text-[#f0937f]" style={{ left: `${pctReguaNivel(LIMIARES_COTA.inundacao)}%` }}>19</span>
              <span className="absolute -translate-x-1/2 text-[#f0937f] whitespace-nowrap" style={{ left: `${pctReguaNivel(LIMIARES_COTA.maio24)}%` }}>33,67</span>
              <span className="absolute right-0">{REGUA_NIVEL.max} m</span>
            </div>
            <p className="text-[11px] font-bold mt-0.5"><span className="text-[#f0c46b]">15 Atenção</span><span className="text-[#bfe3da]"> · </span><span className="text-[#f5a26b]">17 Alerta</span><span className="text-[#bfe3da]"> · </span><span className="text-[#f0937f]">19 Inundação</span></p>
            <p className="text-xs text-[#bfe3da] font-semibold mt-1">Para comparar: em maio/2024 o pico foi de {fmt(LIMIARES_COTA.maio24, 2)} m.</p>
            <p className="text-[11px] text-[#bfe3da] font-medium mt-2">
              {textoFonteHorario(cotaAtual)}
            </p>
          </div>

          {/* CONFIANÇA DA LEITURA: QUALIDADE SINALIZADA OU ESTAÇÃO SEM LEITURA RECENTE */}
          {(qualidadeSinalizada || leituraVelha) && (
            <div className="space-y-2">
              {qualidadeSinalizada && (
                <p
                  role="alert"
                  className="flex items-start gap-2 text-xs font-bold text-[#a85b06] bg-[#fff7e0] border border-[#ecd9ae] rounded-2xl px-3.5 py-2.5"
                >
                  <AlertTriangle size={15} className="shrink-0 mt-px" />
                  <span>
                    A ANA sinalizou problema na qualidade desta leitura.
                    Trata o nível aqui de cima com cautela.
                  </span>
                </p>
              )}
              {leituraVelha && (
                <p
                  role="alert"
                  className="flex items-start gap-2 text-xs font-bold text-[#a85b06] bg-[#fff7e0] border border-[#ecd9ae] rounded-2xl px-3.5 py-2.5"
                >
                  <AlertTriangle size={15} className="shrink-0 mt-px" />
                  <span>
                    Sem leitura recente da estação. Confere o horário aqui
                    de cima antes de decidir: o rio pode ter mudado.
                  </span>
                </p>
              )}
            </div>
          )}

          {/* BOTÃO PRINCIPAL DE ACESSO AO MAPA */}
          <div className="pt-2">
            <button
              onClick={onIniciarNavegacao}
              className="nc-btn-primario w-full active:scale-[0.98] text-sm py-3.5 px-4 flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>{emergencia ? "Ver o mapa e as rotas" : "Abrir o mapa de ruas"}</span>
              <ArrowRight size={16} />
            </button>
          </div>
        </section>

        {/* TELEFONES DE EMERGÊNCIA COMPACTOS (VISÍVEIS SEM ROLAR) */}
        <section aria-label="Telefones de emergência" className="grid grid-cols-4 gap-2 text-center">
          {[
            { numero: "199", rotulo: "Defesa Civil", cor: "text-[#b42318]" },
            { numero: "193", rotulo: "Bombeiros", cor: "text-[#b42318]" },
            { numero: "190", rotulo: "Brigada", cor: "text-[#0b7a6b]" },
            { numero: "192", rotulo: "SAMU", cor: "text-[#177245]" },
          ].map((tel) => (
            <a
              key={tel.numero}
              href={`tel:${tel.numero}`}
              className="nc-secao px-1 py-2.5 active:scale-95 transition"
            >
              <span className={`text-base font-black block ${tel.cor}`}>{tel.numero}</span>
              <span className="text-[10px] leading-tight text-[#5d6b60] font-semibold block">{tel.rotulo}</span>
            </a>
          ))}
        </section>

        {/* CONTEÚDO SECUNDÁRIO: SOME EM ALERTA/INUNDAÇÃO */}
        {!emergencia && (
          <>
            {/* CADASTRO PELO ALERTA PUSH (CONSULTA E ROTA SÃO LIVRES) */}
            {onAbrirAlertas && (
              <button
                onClick={onAbrirAlertas}
                className="w-full bg-[#fff7e0] hover:bg-[#fff3d6] active:scale-[0.98] border border-[#ecd9ae] text-[#a85b06] font-bold text-sm py-3 px-4 rounded-2xl shadow-sm transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Ativar alertas no celular</span>
                <ArrowRight size={16} />
              </button>
            )}

            {/* WIDGET ANDROID: botão claro para a página própria /widget */}
            {onAbrirWidget && !widgetInstalado && (
              <section
                aria-label="Widget Android do Na Cota"
                className="bg-[#04303f] text-white rounded-2xl border-[1.5px] border-[#04303f] shadow-[3px_3px_0_rgba(4,48,63,.45)] p-4 min-[360px]:p-5"
              >
                <div className="flex items-start gap-3">
                  <LogoNaCota size={44} />
                  <div className="min-w-0">
                    <h2 className="font-extrabold text-base leading-tight">
                      O rio na tela inicial do celular
                    </h2>
                    <p className="text-[12.5px] text-[#bfe3da] leading-snug mt-1">
                      Widget Android com nível, velocidade de subida, clima
                      de hoje e chuva em Lajeado e nas cabeceiras — sem abrir
                      o app, com o horário da leitura sempre visível.
                    </p>
                  </div>
                </div>
                <button
                  onClick={onAbrirWidget}
                  className="nc-btn-primario w-full mt-4 active:scale-[0.98] text-sm py-3 px-4 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Conhecer o widget</span>
                  <ArrowRight size={16} />
                </button>
              </section>
            )}

            {/* ESTAÇÕES A MONTANTE */}
            <SecaoMontante />

            {/* HISTÓRICO CONSOLIDADO */}
            <SecaoHistorico />

            {/* ARTIGO EDITORIAL 1: O QUE É O NA COTA */}
            <section className="nc-secao p-6 shadow-[0_4px_24px_rgba(0,0,0,0.04)] border border-[#f6f1e3] space-y-3">
              <div className="flex items-center gap-2 text-[#0b7a6b] font-extrabold text-sm">
                <Compass size={18} />
                <span>O que é o Na Cota</span>
              </div>
              <h2 className="text-lg font-black text-[#04303f] leading-snug">
                Tá quanto o rio? E a tua rua?
              </h2>
              <p className="text-xs sm:text-sm text-[#5d6b60] leading-relaxed">
                O <strong>Na Cota</strong> junta duas coisas: o nível oficial do Rio Taquari, medido pela ANA/SGB em Porto de Estrela, e a cota estimada de cada trecho de rua em Lajeado e Estrela. Assim dá para ver onde a água tende a fechar a rua e por onde ainda dá para passar. A cota da rua é estimativa: em Lajeado, derivada da mancha oficial de inundação (±0,5 m) onde ela cobre o trecho; fora dela e em Estrela, de modelo de terreno (±1,0 m ou mais). Não é garantia. Consulta e rota são livres, sem cadastro.
              </p>

              <div className="grid grid-cols-2 gap-2.5 pt-2">
                <div className="bg-[#fffdf4] p-3 rounded-2xl border border-[#f6f1e3]">
                  <span className="text-xs font-bold text-[#04303f] block mb-1">Rota sem bloqueio conhecido</span>
                  <p className="text-[11px] text-[#5d6b60]">
                    Desvio pelos trechos mais altos, fora do que está estimado como bloqueado neste nível.
                  </p>
                </div>
                <div className="bg-[#fffdf4] p-3 rounded-2xl border border-[#f6f1e3]">
                  <span className="text-xs font-bold text-[#04303f] block mb-1">Cota do teu endereço</span>
                  <p className="text-[11px] text-[#5d6b60]">
                    A que altura a tua casa ou rua está na régua do rio, com margem declarada por trecho.
                  </p>
                </div>
              </div>
            </section>

            {/* ANÚNCIO EDITORIAL ADSENSE PERFEITAMENTE INTEGRADO */}
            <div className="nc-secao p-2 shadow-[0_4px_24px_rgba(0,0,0,0.04)] border border-[#f6f1e3] overflow-hidden">
              <GoogleAdSenseBlock />
            </div>

            {/* ARTIGO EDITORIAL 2: GUIA DE COTAS OFICIAIS */}
            <section className="nc-secao p-6 shadow-[0_4px_24px_rgba(0,0,0,0.04)] border border-[#f6f1e3] space-y-3">
              <div className="flex items-center gap-2 text-[#a85b06] font-extrabold text-sm">
                <AlertTriangle size={18} />
                <span>As cotas oficiais, sem mistério</span>
              </div>
              <h2 className="text-lg font-black text-[#04303f] leading-snug">
                O que cada marca da régua quer dizer
              </h2>

              <div className="space-y-2.5 pt-1 text-xs">
                <div className="p-3 bg-[#eef6f1]/60 border border-[#e0efe7] rounded-2xl flex items-center justify-between">
                  <div>
                    <span className="font-bold text-[#04303f] block">Abaixo de 15 m • Normal</span>
                    <span className="text-[11px] text-[#0b7a6b]">Rio dentro da calha, vida normal.</span>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#e0efe7] text-[#04303f]">Normal</span>
                </div>

                <div className="p-3 bg-[#fff7e0]/60 border border-[#fff3d6] rounded-2xl flex items-center justify-between">
                  <div>
                    <span className="font-bold text-[#a85b06] block">15,00 m • Cota de Atenção</span>
                    <span className="text-[11px] text-[#a85b06]">Hora de acompanhar de perto o que vem descendo.</span>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#fff3d6] text-[#a85b06]">Atenção</span>
                </div>

                <div className="p-3 bg-[#fdf0e6]/60 border border-[#fdeadd] rounded-2xl flex items-center justify-between">
                  <div>
                    <span className="font-bold text-[#bc4309] block">17,00 m • Cota de Alerta</span>
                    <span className="text-[11px] text-[#bc4309]">Quem mora perto do rio deixa tudo pronto para sair.</span>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#fdeadd] text-[#bc4309]">Alerta</span>
                </div>

                <div className="p-3 bg-[#fdf0ee]/60 border border-[#fbe9e6] rounded-2xl flex items-center justify-between">
                  <div>
                    <span className="font-bold text-[#b42318] block">19,00 m+ • Cota de Inundação</span>
                    <span className="text-[11px] text-[#b42318]">A partir daqui a água sai da calha. Marca oficial do SGB na estação 86879300.</span>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#fbe9e6] text-[#b42318]">Inundação</span>
                </div>
              </div>
            </section>

            {/* ALERTAS OFICIAIS: COMPLEMENTO, NÃO SUBSTITUTO */}
            <section className="nc-secao p-6 shadow-[0_4px_24px_rgba(0,0,0,0.04)] border border-[#f6f1e3] space-y-3">
              <div className="flex items-center gap-2 text-[#0b7a6b] font-extrabold text-sm">
                <AlertTriangle size={18} />
                <span>Alertas oficiais que complementam o Na Cota</span>
              </div>
              <p className="text-xs sm:text-sm text-[#5d6b60] leading-relaxed">
                O alerta oficial avisa o risco iminente na área. O Na Cota
                mostra nível, rua, rota e tendência o tempo todo. Um não
                substitui o outro — e o Na Cota não dispara o alerta
                oficial. Deixa os dois ligados.
              </p>

              <div className="space-y-2.5 pt-1 text-xs">
                <div className="p-3.5 bg-[#fffdf4] rounded-2xl border border-[#f6f1e3] space-y-1.5">
                  <span className="font-bold text-[#04303f] block text-[13px]">
                    Defesa Civil Alerta, direto no celular
                  </span>
                  <p className="text-[#5d6b60] leading-relaxed">
                    Chega nos celulares que estão na área de risco, sem
                    cadastro e sem custo. No geral, aparelhos Android e
                    iPhone lançados a partir de 2020 são compatíveis, desde
                    que estejam conectados à rede móvel 4G ou 5G — só no
                    Wi-Fi ou em modo avião, não recebe. O alerta{" "}
                    <strong>severo</strong> pede medidas de proteção, faz um
                    “beep” e não soa no modo silencioso. O{" "}
                    <strong>extremo</strong> é o nível máximo, de risco grave
                    e iminente: toca como sirene, mesmo no silencioso, e já
                    vem ativado.
                  </p>
                  <p className="text-[#5d6b60] leading-relaxed">
                    Para o severo chegar, confere se está ligado no teu
                    aparelho: no{" "}
                    <strong>Android</strong>, Configurações → Segurança e
                    emergência → Alertas de emergência sem fio. No{" "}
                    <strong>iPhone</strong>, Ajustes → Notificações →
                    Alertas de Governo.
                  </p>
                </div>

                <div className="p-3.5 bg-[#fffdf4] rounded-2xl border border-[#f6f1e3] space-y-1.5">
                  <span className="font-bold text-[#04303f] block text-[13px]">
                    SMS da Defesa Civil: 40199
                  </span>
                  <p className="text-[#5d6b60] leading-relaxed">
                    Envia um SMS gratuito com o CEP da tua casa para{" "}
                    <a href="sms:40199" className="font-black text-[#04303f] underline">
                      40199
                    </a>{" "}
                    e recebe a confirmação do cadastro. Dá para cadastrar
                    mais de um CEP, um por mensagem — casa, trabalho,
                    casa de quem tu cuida. Para ver o que já está
                    cadastrado, envia CONSULTAR para o mesmo número.
                  </p>
                </div>

                <div className="p-3.5 bg-[#fdf0ee]/60 rounded-2xl border border-[#fbe9e6] space-y-1.5">
                  <span className="font-bold text-[#b42318] block text-[13px]">
                    Emergência agora
                  </span>
                  <p className="text-[#5d6b60] leading-relaxed">
                    Liga{" "}
                    <a href="tel:199" className="font-black text-[#b42318] underline">
                      199
                    </a>{" "}
                    para a Defesa Civil ou{" "}
                    <a href="tel:193" className="font-black text-[#b42318] underline">
                      193
                    </a>{" "}
                    para os Bombeiros. Não espera o rio baixar para pedir
                    ajuda.
                  </p>
                </div>
              </div>

              <p className="text-[11px] text-[#8a958c] font-medium leading-relaxed">
                Fonte: Defesa Civil Nacional, no gov.br —{" "}
                <a
                  href="https://www.gov.br/mdr/pt-br/assuntos/protecao-e-defesa-civil/defesa-civil-alerta/alertas-de-emergencia-sem-fio-2013-cellbroadcast"
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  Defesa Civil Alerta
                </a>{" "}
                e{" "}
                <a
                  href="https://www.gov.br/mdr/pt-br/assuntos/protecao-e-defesa-civil/alertas-de-desastres-1"
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  alertas por SMS
                </a>
                .
              </p>
            </section>

            {/* BOTÃO FINAL INICIAR */}
            <div className="pt-2 text-center">
              <button
                onClick={onIniciarNavegacao}
                className="w-full bg-[#04303f] hover:bg-black active:scale-[0.98] text-white font-bold text-sm py-3.5 px-4 rounded-2xl shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <MapIcon size={18} />
                <span>Abrir mapa e rotas</span>
              </button>
            </div>
          </>
        )}

      </main>

      {/* RODAPÉ LIMPO E FORMAL */}
      <footer className="w-full border-t border-[#ddd3ba]/80 bg-white py-6 px-4 mt-6 text-center text-xs text-[#5d6b60]">
        <div className="max-w-xl mx-auto flex flex-col items-center gap-3">
          <div className="flex flex-wrap items-center justify-center gap-3 font-semibold text-[#5d6b60]">
            <button onClick={onAbrirPolitica} className="hover:text-[#0b7a6b] underline transition cursor-pointer">
              Política de Privacidade
            </button>
            <span>•</span>
            <button onClick={onAbrirTermos} className="hover:text-[#0b7a6b] underline transition cursor-pointer">
              Termos de Uso
            </button>
            <span>•</span>
            <button onClick={onIniciarNavegacao} className="hover:text-[#0b7a6b] underline transition cursor-pointer">
              Mapa
            </button>
          </div>
          <span className="text-[11px] text-[#8a958c]">
            © 2026 Na Cota • sempre de olho na cota — Lajeado e Estrela
          </span>
        </div>
      </footer>
    </div>
  );
}
