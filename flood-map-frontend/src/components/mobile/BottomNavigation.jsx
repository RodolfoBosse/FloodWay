import React from "react";
import { Compass, Route, SlidersHorizontal, BookOpen, User } from "lucide-react";

const BottomNavigation = ({
  abaAtiva = "mapa",
  onMapaClick,
  onRotasClick,
  onGraficosClick,
  onSimularClick,
  onInfoClick,
  onContaClick,
  usuario = null,
  isSimulando = false,
  painelRotaAberto = false,
}) => {
  return (
    <div
      style={{ zIndex: 1200 }}
      className="nc-nav fixed bottom-0 left-0 right-0 px-2 flex justify-around sm:justify-center sm:gap-10 items-center pointer-events-auto"
    >
      {/* 1. Mapa */}
      <button
        onClick={onMapaClick}
        className={`flex flex-col items-center gap-0.5 transition ${abaAtiva === "mapa" && !painelRotaAberto ? "ativo" : ""}`}
      >
        <Compass size={21} strokeWidth={abaAtiva === "mapa" && !painelRotaAberto ? 2.2 : 1.7} />
        <span className="text-[11px] font-bold tracking-tight">Mapa</span>
      </button>

      {/* 2. Rotas */}
      <button
        onClick={onRotasClick}
        className={`flex flex-col items-center gap-0.5 transition ${painelRotaAberto ? "ativo" : ""}`}
      >
        <Route size={21} strokeWidth={painelRotaAberto ? 2.2 : 1.7} />
        <span className="text-[11px] font-bold tracking-tight">Rotas</span>
      </button>

      {/* 3. Simular */}
      <button
        onClick={onSimularClick}
        className={`flex flex-col items-center gap-0.5 transition ${isSimulando ? "ativo" : ""}`}
      >
        <SlidersHorizontal size={21} strokeWidth={isSimulando ? 2.2 : 1.7} />
        <span className="text-[11px] font-bold tracking-tight">Simular</span>
      </button>

      {/* 4. Guia / Sobre */}
      <button
        onClick={onInfoClick}
        className={`flex flex-col items-center gap-0.5 transition ${abaAtiva === "info" ? "ativo" : ""}`}
      >
        <BookOpen size={21} strokeWidth={abaAtiva === "info" ? 2.2 : 1.7} />
        <span className="text-[11px] font-bold tracking-tight">Guia</span>
      </button>

      {/* 5. Conta (login/alertas — saíram do topo do mapa) */}
      <button
        onClick={onContaClick}
        className="flex flex-col items-center gap-0.5 transition"
        aria-label={usuario ? "Minha conta e alertas" : "Entrar ou criar conta"}
      >
        {usuario?.nome ? (
          <span className="w-[21px] h-[21px] rounded-md bg-[#d8f651] text-[#04303f] text-[12px] font-extrabold flex items-center justify-center">
            {usuario.nome.charAt(0).toUpperCase()}
          </span>
        ) : (
          <User size={21} strokeWidth={1.7} />
        )}
        <span className="text-[11px] font-bold tracking-tight">Conta</span>
      </button>
    </div>
  );
};

export default BottomNavigation;
