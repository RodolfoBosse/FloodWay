import React from "react";
import { Search, Bell, User, X, Navigation } from "lucide-react";

const TopSearchBar = ({
  textoBusca = "",
  onBuscarClick,
  onNotifClick,
  onPerfilClick,
  onGpsClick,
  obtendoGPS = false,
  usuario = null,
  temRotaAtiva = false,
  onLimparRota,
}) => {
  return (
    <header
      style={{ zIndex: 1200 }}
      className="nc-topo fixed top-3 left-3 right-3 max-w-md mx-auto flex items-center px-3.5 py-2 pointer-events-auto"
    >
      <button
        type="button"
        onClick={onBuscarClick}
        className="flex-1 flex items-center text-left text-slate-400 text-xs outline-none bg-transparent py-0.5"
      >
        <img src="/logo-pin.svg" alt="" className="w-7 h-7 mr-2 shrink-0" /><Search size={16} className="text-[#d8f651] mr-2 shrink-0" strokeWidth={2.2} />
        <span className="truncate text-white font-bold text-[13px]">
          {textoBusca || (temRotaAtiva ? "Rota ativa no mapa" : "Na Cota · para onde você vai?")}
        </span>
      </button>

      {temRotaAtiva && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (onLimparRota) onLimparRota();
          }}
          className="flex items-center gap-1 bg-[#b42318] text-white border border-[#b42318] px-2.5 py-1 rounded-lg text-xs font-bold active:scale-95 transition mr-1.5"
          title="Encerrar navegação e limpar trajeto"
        >
          <X size={13} strokeWidth={2.2} />
          <span>Encerrar</span>
        </button>
      )}

      <div className="flex items-center gap-1.5 ml-1.5 shrink-0 border-l border-white/25 pl-2">
        {onGpsClick && (
          <button
            type="button"
            onClick={onGpsClick}
            disabled={obtendoGPS}
            className={`w-9 h-9 rounded-[10px] flex items-center justify-center transition active:scale-95 ${
              obtendoGPS
                ? "bg-[#d8f651] text-[#04303f]"
                : "text-white hover:bg-white/20 bg-white/10"
            }`}
            title="Minha Localização GPS"
          >
            <Navigation size={16} strokeWidth={1.8} className={obtendoGPS ? "animate-spin" : "transform rotate-45"} />
          </button>
        )}

        <button
          type="button"
          onClick={onNotifClick}
          className="w-9 h-9 rounded-[10px] flex items-center justify-center text-white bg-white/10 hover:bg-white/20 active:scale-95 transition"
          title="Alertas e Notificações"
        >
          <Bell size={16} strokeWidth={1.8} />
        </button>

        <button
          type="button"
          onClick={onPerfilClick}
          className={`w-9 h-9 rounded-[10px] flex items-center justify-center active:scale-95 transition ${
            usuario
              ? "bg-[#d8f651] text-[#04303f] font-extrabold text-xs"
              : "text-white hover:bg-white/20 bg-white/10"
          }`}
          title={usuario ? usuario.nome || "Minha Conta" : "Entrar com Google ou E-mail"}
        >
          {usuario ? (
            <span>{usuario.nome ? usuario.nome.charAt(0).toUpperCase() : "U"}</span>
          ) : (
            <User size={16} strokeWidth={1.8} />
          )}
        </button>
      </div>
    </header>
  );
};

export default TopSearchBar;
