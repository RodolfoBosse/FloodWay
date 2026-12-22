import React from "react";

/* ------------------------------------------------------------------ */
/* Ícones próprios do Na Cota (Vitrino, 13/12/2026)                   */
/* Um sistema só: grade 24, traço 1,9, pontas redondas, geometria     */
/* simples desenhada para ler em 20px no celular. Nada de emoji como  */
/* ícone e nada de biblioteca genérica misturada com tamanhos soltos. */
/* O gesto da marca entra onde faz sentido: régua com marcas no       */
/* Simular, pin no Mapa/Rotas, onda no clima/guia.                    */
/* ------------------------------------------------------------------ */

function base(children) {
  return function Icone({ size = 24, strokeWidth = 1.9, className = "", ...rest }) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
        focusable="false"
        {...rest}
      >
        {children}
      </svg>
    );
  };
}


/* Marca final aprovada por Rodolfo (14/12/2026): arte raster oficial
   (pin com régua 19/17/15 e água subindo nas cores do app). Não
   redesenhar em vetor — a versão desenhada deformava em tamanho pequeno. */
export function LogoNaCota({ size = 40, className = "" }) {
  return (
    <img
      src="/icon-192.png"
      alt="Na Cota"
      width={size}
      height={size}
      className={className}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.24), display: "block", flexShrink: 0 }}
      draggable={false}
    />
  );
}

/* Navegação principal */
export const IconeMapa = base(
  <>
    <path d="M4 5.5 9 3.8l6 1.7 5-1.7v14.7l-5 1.7-6-1.7-5 1.7Z" />
    <path d="M9 3.8v14.7M15 5.5v14.7" />
    <circle cx="12" cy="10.5" r="2.1" fill="currentColor" stroke="none" />
  </>
);

export const IconeRotas = base(
  <>
    <circle cx="5.5" cy="18.5" r="2.3" />
    <path d="M7.6 17.2C11 14.8 9.4 11 12.6 9.2c1.9-1.1 3.4-1.3 4.6-1.2" strokeDasharray="0.1 3.4" strokeWidth="2.4" />
    <path d="M17.5 3.8a3.4 3.4 0 0 1 3.4 3.4c0 2.5-3.4 5.6-3.4 5.6s-3.4-3.1-3.4-5.6a3.4 3.4 0 0 1 3.4-3.4Z" />
    <circle cx="17.5" cy="7.2" r="1.2" fill="currentColor" stroke="none" />
  </>
);

/* Simular: a régua do rio com a onda subindo — gesto da marca */
export const IconeSimular = base(
  <>
    <path d="M6 3.5v17" />
    <path d="M6 6.5h3M6 10.5h4.2M6 14.5h3M6 18.5h4.2" />
    <path d="M13.5 15.5c1.8-2 3.4 1.6 5.2-.4" />
    <path d="M13.5 19.5c1.8-2 3.4 1.6 5.2-.4" />
  </>
);

export const IconeGuia = base(
  <>
    <path d="M12 6.2C10.3 4.7 7.6 4.2 4.5 4.6v13.2c3.1-.4 5.8.1 7.5 1.6 1.7-1.5 4.4-2 7.5-1.6V4.6c-3.1-.4-5.8.1-7.5 1.6Z" />
    <path d="M12 6.2v13.2" />
  </>
);

export const IconeConta = base(
  <>
    <circle cx="12" cy="8.2" r="3.6" />
    <path d="M4.8 20.2c1.2-3.4 3.9-5 7.2-5s6 1.6 7.2 5" />
  </>
);

/* Ações do mapa */
export const IconeGPS = base(
  <>
    <circle cx="12" cy="12" r="6.4" />
    <path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3" />
    <circle cx="12" cy="12" r="1.9" fill="currentColor" stroke="none" />
  </>
);

export const IconeLegenda = base(
  <>
    <path d="M8.5 6h11M8.5 12h11M8.5 18h11" />
    <path d="M4.2 6h.1M4.2 12h.1M4.2 18h.1" strokeWidth="2.8" />
  </>
);

export const IconeBusca = base(
  <>
    <circle cx="10.8" cy="10.8" r="6.3" />
    <path d="m15.6 15.6 4.9 4.9" />
  </>
);

export const IconeFechar = base(<path d="M6 6l12 12M18 6L6 18" />);
export const IconeChevronCima = base(<path d="m5.5 14.5 6.5-6.5 6.5 6.5" />);
export const IconeChevronBaixo = base(<path d="m5.5 9.5 6.5 6.5 6.5-6.5" />);
export const IconeChevronDireita = base(<path d="m9.5 5.5 6.5 6.5-6.5 6.5" />);
export const IconeVoltar = base(<path d="M9.5 5.5 4 11l5.5 5.5M4.5 11H15a5 5 0 0 1 0 10h-3" />);
export const IconeSetaVoltar = base(<path d="M19.5 12h-15M10 6l-6 6 6 6" />);
export const IconeMais = base(<path d="M12 5v14M5 12h14" />);
export const IconeMenos = base(<path d="M5 12h14" />);
export const IconeCheck = base(<path d="m4.5 12.5 5 5 10-11" />);
export const IconePlay = base(<path d="M7.5 4.8v14.4L19 12Z" fill="currentColor" stroke="none" />);
export const IconePause = base(
  <>
    <path d="M8 5v14M16 5v14" strokeWidth="3" />
  </>
);
export const IconeAtualizar = base(
  <>
    <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
    <path d="M19.8 3.8v4.4h-4.4" />
  </>
);
export const IconeBaixar = base(
  <>
    <path d="M12 4v11M7 10.5l5 5 5-5" />
    <path d="M4.5 19.5h15" />
  </>
);
export const IconeCompartilhar = base(
  <>
    <path d="M12 15.5v-11M7.5 8 12 3.5 16.5 8" />
    <path d="M5 13v6.5h14V13" />
  </>
);
export const IconeSair = base(
  <>
    <path d="M14.5 4.5H7A2.5 2.5 0 0 0 4.5 7v10A2.5 2.5 0 0 0 7 19.5h7.5" />
    <path d="M10.5 12h9M16 8l4 4-4 4" />
  </>
);
export const IconeLixeira = base(
  <>
    <path d="M4.5 6.5h15M9.5 6V4.5h5V6M6.5 6.5l1 13h9l1-13" />
    <path d="M10 10.5v5.5M14 10.5v5.5" />
  </>
);

/* Situação e aviso */
export const IconeAlerta = base(
  <>
    <path d="M12 4 21 19.5H3Z" />
    <path d="M12 10v4.2" />
    <path d="M12 17.2h.1" strokeWidth="2.8" />
  </>
);
export const IconeInfo = base(
  <>
    <circle cx="12" cy="12" r="8.6" />
    <path d="M12 11v5" />
    <path d="M12 7.8h.1" strokeWidth="2.8" />
  </>
);
export const IconeEscudo = base(
  <>
    <path d="M12 3.5 5 6v5.5c0 4.4 2.9 7.4 7 9 4.1-1.6 7-4.6 7-9V6Z" />
    <path d="m8.8 11.8 2.3 2.3 4.1-4.6" />
  </>
);
export const IconeSino = base(
  <>
    <path d="M6 16.5v-5a6 6 0 0 1 12 0v5l1.6 3H4.4Z" />
    <path d="M10 21a2.2 2.2 0 0 0 4 0" />
  </>
);
export const IconeSinoAtivo = base(
  <>
    <path d="M6 16.5v-5a6 6 0 0 1 12 0v5l1.6 3H4.4Z" />
    <path d="M10 21a2.2 2.2 0 0 0 4 0" />
    <path d="M3.5 6.5a9 9 0 0 1 2-2.6M20.5 6.5a9 9 0 0 0-2-2.6" />
  </>
);

/* Lugares e conta */
export const IconePin = base(
  <>
    <path d="M12 20.8S5.5 15 5.5 9.8a6.5 6.5 0 0 1 13 0C18.5 15 12 20.8 12 20.8Z" />
    <circle cx="12" cy="9.8" r="2.3" />
  </>
);
export const IconeCasa = base(
  <>
    <path d="m4 11 8-6.5L20 11" />
    <path d="M6 9.5V20h12V9.5" />
    <path d="M10 20v-5h4v5" />
  </>
);
export const IconeMarcador = base(<path d="M6.5 4h11v16.5L12 15.8l-5.5 4.7Z" />);
export const IconeEstrela = base(
  <path d="m12 4 2.3 4.9 5.4.7-3.9 3.7 1 5.3-4.8-2.6-4.8 2.6 1-5.3L4.3 9.6l5.4-.7Z" />
);
export const IconeEmail = base(
  <>
    <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
    <path d="m4.5 7.5 7.5 5.5 7.5-5.5" />
  </>
);
export const IconeCadeado = base(
  <>
    <rect x="5.5" y="10.5" width="13" height="9.5" rx="2" />
    <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    <circle cx="12" cy="15.2" r="1.4" fill="currentColor" stroke="none" />
  </>
);
export const IconeTelefone = base(
  <path d="M6.5 3.8h3l1.5 4.5-2 1.8a12.5 12.5 0 0 0 5 5l1.8-2 4.5 1.5v3a2 2 0 0 1-2.2 2A17.5 17.5 0 0 1 4.5 6a2 2 0 0 1 2-2.2Z" />
);
export const IconeDocumento = base(
  <>
    <path d="M7 3.5h7l4 4v13H7Z" />
    <path d="M14 3.5v4h4M9.8 12.5h4.5M9.8 16h4.5" />
  </>
);
export const IconeCelular = base(
  <>
    <rect x="7" y="3" width="10" height="18" rx="2.2" />
    <path d="M10.8 17.8h2.4" />
  </>
);
export const IconeOlho = base(
  <>
    <path d="M3 12c2.4-4 5.4-6 9-6s6.6 2 9 6c-2.4 4-5.4 6-9 6s-6.6-2-9-6Z" />
    <circle cx="12" cy="12" r="2.8" />
  </>
);
export const IconeGrafico = base(
  <>
    <path d="M4 4v15.5h16" />
    <path d="m7 14.5 4-4.5 3 2.5 4.5-5.5" />
  </>
);
export const IconeTendencia = base(
  <>
    <path d="m4 16.5 6-6 3.5 3L19 8" />
    <path d="M14.5 7.8H19v4.5" />
  </>
);
export const IconeRelogio = base(
  <>
    <circle cx="12" cy="12" r="8.4" />
    <path d="M12 7.5V12l3.2 2" />
  </>
);
export const IconeOndas = base(
  <>
    <path d="M3 9c2.5-2.6 5 2.6 7.5 0S15.5 11.6 18 9c.8-.9 1.8-1 3-.4" />
    <path d="M3 15c2.5-2.6 5 2.6 7.5 0s5 2.6 7.5 0c.8-.9 1.8-1 3-.4" />
  </>
);
export const IconeClima = base(
  <>
    <path d="M7 15.5a4.3 4.3 0 1 1 .8-8.5A5.2 5.2 0 0 1 17.9 9 3.6 3.6 0 0 1 17 15.5Z" />
    <path d="M8.5 18.8l-.8 2M12.5 18.8l-.8 2M16.5 18.8l-.8 2" />
  </>
);
export const IconeSol = base(
  <>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6" />
  </>
);
export const IconeNuvem = base(
  <path d="M7 18.5a4.3 4.3 0 1 1 .8-8.5A5.2 5.2 0 0 1 17.9 11 3.6 3.6 0 0 1 17 18.5Z" />
);
export const IconeVento = base(
  <>
    <path d="M3.5 8.5h9.8a2.8 2.8 0 1 0-2.8-2.8" />
    <path d="M3.5 12.8h13.8a2.8 2.8 0 1 1-2.8 2.8" />
    <path d="M3.5 17h6" />
  </>
);
export const IconeGota = base(
  <path d="M12 3.8s6 6.6 6 10.4a6 6 0 0 1-12 0C6 10.4 12 3.8 12 3.8Z" />
);
export const IconeTermometro = base(
  <>
    <path d="M10 4.5a2 2 0 0 1 4 0v9.2a4.4 4.4 0 1 1-4 0Z" />
    <circle cx="12" cy="17.6" r="1.7" fill="currentColor" stroke="none" />
  </>
);
export const IconeCarregando = base(
  <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
);
export const IconeMaisQuadrado = base(
  <>
    <rect x="4" y="4" width="16" height="16" rx="3" />
    <path d="M12 8.5v7M8.5 12h7" />
  </>
);
export const IconeBalanca = base(
  <>
    <path d="M12 4v13M7 20.5h10" />
    <path d="M5 7h14" />
    <path d="m5 7-2.5 5.5h5ZM19 7l-2.5 5.5h5" />
  </>
);
export const IconeBancoDados = base(
  <>
    <ellipse cx="12" cy="5.5" rx="7.5" ry="2.8" />
    <path d="M4.5 5.5v13c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-13" />
    <path d="M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8" />
  </>
);
export const IconePessoas = base(
  <>
    <circle cx="9" cy="8.5" r="3.2" />
    <path d="M3.5 19.5c.9-3 2.9-4.4 5.5-4.4s4.6 1.4 5.5 4.4" />
    <path d="M15.5 5.7a3.2 3.2 0 0 1 0 5.7M17.8 15.4c1.4.7 2.4 2 2.9 4.1" />
  </>
);
export const IconeChave = base(
  <>
    <circle cx="8" cy="15.5" r="4.5" />
    <path d="m11.2 12.3 8-8M16.5 7l3 3M13.8 9.7l2.2 2.2" />
  </>
);

/* Apelidos com os nomes antigos, para troca mecânica de importação
   onde o desenho novo já resolve. Preferir os nomes semânticos acima
   em código novo. */
export const Compass = IconeMapa;
export const Route = IconeRotas;
export const SlidersHorizontal = IconeSimular;
export const Sliders = IconeSimular;
export const BookOpen = IconeGuia;
export const User = IconeConta;
export const Navigation = IconeGPS;
export const Navigation2 = IconeGPS;
export const Layers = IconeLegenda;
export const Search = IconeBusca;
export const X = IconeFechar;
export const ChevronUp = IconeChevronCima;
export const ChevronDown = IconeChevronBaixo;
export const ChevronRight = IconeChevronDireita;
export const Undo2 = IconeVoltar;
export const ArrowLeft = IconeSetaVoltar;
export const Plus = IconeMais;
export const Minus = IconeMenos;
export const Check = IconeCheck;
export const CheckCircle = base(
  <>
    <circle cx="12" cy="12" r="8.6" />
    <path d="m8.2 12.4 2.6 2.6 5-5.6" />
  </>
);
export const Play = IconePlay;
export const Pause = IconePause;
export const RefreshCw = IconeAtualizar;
export const RotateCcw = IconeAtualizar;
export const Download = IconeBaixar;
export const Share = IconeCompartilhar;
export const LogOut = IconeSair;
export const Trash2 = IconeLixeira;
export const AlertTriangle = IconeAlerta;
export const AlertCircle = IconeInfo;
export const ShieldCheck = IconeEscudo;
export const Shield = IconeEscudo;
export const Bell = IconeSino;
export const BellRing = IconeSinoAtivo;
export const MapPin = IconePin;
export const Home = IconeCasa;
export const Bookmark = IconeMarcador;
export const Star = IconeEstrela;
export const Mail = IconeEmail;
export const Lock = IconeCadeado;
export const Phone = IconeTelefone;
export const FileText = IconeDocumento;
export const Smartphone = IconeCelular;
export const Eye = IconeOlho;
export const LineChart = IconeGrafico;
export const TrendingUp = IconeTendencia;
export const Clock = IconeRelogio;
export const Waves = IconeOndas;
export const CloudRain = IconeClima;
export const Loader2 = IconeCarregando;
export const PlusSquare = IconeMaisQuadrado;
export const Scale = IconeBalanca;
export const Database = IconeBancoDados;
export const Users = IconePessoas;
export const KeyRound = IconeChave;
export const Cookie = base(
  <>
    <circle cx="12" cy="12" r="8.4" />
    <path d="M9 9.5h.1M14.5 8.5h.1M10 14.8h.1M15.2 14h.1M12.4 11.6h.1" strokeWidth="2.8" />
  </>
);
export const Sparkles = IconeInfo;
export const MoreHorizontal = base(
  <path d="M5 12h.1M12 12h.1M19 12h.1" strokeWidth="3" />
);
export const GitFork = IconeRotas;
export const Sun = IconeSol;
export const Cloud = IconeNuvem;
export const CloudLightning = base(
  <>
    <path d="M7 14.5a4.3 4.3 0 1 1 .8-8.5A5.2 5.2 0 0 1 17.9 8 3.6 3.6 0 0 1 17 14.5Z" />
    <path d="m12.5 13.5-2.2 4h3.4l-2.2 4" />
  </>
);
export const Wind = IconeVento;
export const Droplets = IconeGota;
export const Calendar = base(
  <>
    <rect x="4" y="5.5" width="16" height="15" rx="2" />
    <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
  </>
);
export const Radio = base(
  <>
    <circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" />
    <path d="M8.5 15.5a5 5 0 0 1 0-7M15.5 8.5a5 5 0 0 1 0 7M6 18a8.5 8.5 0 0 1 0-12M18 6a8.5 8.5 0 0 1 0 12" />
  </>
);
export const ExternalLink = base(
  <>
    <path d="M14 4.5h5.5V10M19.5 4.5 11 13" />
    <path d="M19 14v5.5H5V5.5h5" />
  </>
);
export const ShieldAlert = IconeEscudo;
export const ArrowRight = base(<path d="M4.5 12h15M14 6l6 6-6 6" />);
export const History = base(
  <>
    <path d="M4.5 12a7.5 7.5 0 1 1 2.2 5.3" />
    <path d="M4.2 20.2v-4.4h4.4M12 8v4.5l3.2 2" />
  </>
);
export const Map = IconeMapa;
export const Activity = base(<path d="M3.5 12h4l2.5-6 4 12 2.5-6h4" />);
export const Gauge = base(
  <>
    <path d="M4.5 19a9 9 0 1 1 15 0" />
    <path d="m12 14.5 4-5" />
    <circle cx="12" cy="14.5" r="1.4" fill="currentColor" stroke="none" />
  </>
);

/* Céu de instrumento (22/12/2026): dia/noite e condições que faltavam,
   mesmo sistema de traço. Neutro = sem dado, nunca chuva fingida. */
export const IconeLua = base(
  <path d="M19.5 14.5A8.5 8.5 0 1 1 9.5 4.5a7 7 0 0 0 10 10Z" />
);
export const IconeNuvemSol = base(
  <>
    <circle cx="8" cy="7.5" r="3" />
    <path d="M8 2.5v1.4M3 7.5h1.4M4.5 4l1 1M11.5 4l-1 1" />
    <path d="M9.5 20a3.8 3.8 0 1 1 .7-7.5A4.6 4.6 0 0 1 19.4 14 3.2 3.2 0 0 1 18.6 20Z" />
  </>
);
export const IconeNuvemLua = base(
  <>
    <path d="M16.5 9.5A5 5 0 1 1 10.5 3.8a4.2 4.2 0 0 0 6 5.7Z" />
    <path d="M8.5 20.5a3.8 3.8 0 1 1 .7-7.5A4.6 4.6 0 0 1 18.4 14.5a3.2 3.2 0 0 1-.8 6Z" />
  </>
);
export const IconeNevoeiro = base(
  <>
    <path d="M7 14.5a4.3 4.3 0 1 1 .8-8.5A5.2 5.2 0 0 1 17.9 8 3.6 3.6 0 0 1 17 14.5Z" />
    <path d="M5 17.8h14M7.5 21h9" />
  </>
);
export const IconeGaroa = base(
  <>
    <path d="M7 14.5a4.3 4.3 0 1 1 .8-8.5A5.2 5.2 0 0 1 17.9 8 3.6 3.6 0 0 1 17 14.5Z" />
    <path d="M8.5 18h.1M12.5 18h.1M16.5 18h.1M10.5 21h.1M14.5 21h.1" strokeWidth="2.8" />
  </>
);
export const IconeNeve = base(
  <>
    <path d="M7 13.5a4.3 4.3 0 1 1 .8-8.5A5.2 5.2 0 0 1 17.9 7 3.6 3.6 0 0 1 17 13.5Z" />
    <path d="M8.5 17.5v3M7.2 18.2l2.6 1.6M9.8 18.2l-2.6 1.6M15.5 17.5v3M14.2 18.2l2.6 1.6M16.8 18.2l-2.6 1.6" />
  </>
);
export const IconeClimaNeutro = base(
  <>
    <circle cx="12" cy="12" r="8.4" strokeDasharray="3.5 3" />
    <path d="M8.5 12h7" />
  </>
);
export const Moon = IconeLua;
export const CloudSun = IconeNuvemSol;
export const CloudMoon = IconeNuvemLua;
export const CloudFog = IconeNevoeiro;
export const CloudDrizzle = IconeGaroa;
export const Snowflake = IconeNeve;
