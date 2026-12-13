import React from "react";
import { Search, X } from "lucide-react";

// Barra de busca/rotas enxuta. Login e alertas saíram do topo: vivem na
// navegação inferior ("Conta"). GPS fica ao lado do selo da cota.
// Sem posicionamento próprio: quem empilha é o contêiner do topo no App,
// para nunca haver uma parte sobre a outra.
const TopSearchBar = ({
  textoBusca = "",
  onBuscarClick,
  temRotaAtiva = false,
  onLimparRota,
}) => {
  return (
    <header className="nc-topo flex items-center px-3.5 py-2 pointer-events-auto">
      <button
        type="button"
        onClick={onBuscarClick}
        className="flex-1 min-w-0 flex items-center text-left outline-none bg-transparent py-0.5"
        aria-label="Buscar endereço e planejar rota"
      >
        <img src="/logo-pin.svg" alt="" className="w-7 h-7 mr-2 shrink-0" />
        <Search size={16} className="text-[#d8f651] mr-2 shrink-0" strokeWidth={2.2} />
        <span className="truncate text-white font-bold text-[13px]">
          {textoBusca || (temRotaAtiva ? "Rota ativa no mapa" : "Buscar rua, bairro ou destino")}
        </span>
      </button>

      {temRotaAtiva && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (onLimparRota) onLimparRota();
          }}
          className="flex items-center gap-1 bg-[#b42318] text-white border border-[#b42318] px-2.5 py-1.5 rounded-lg text-xs font-bold active:scale-95 transition ml-2 shrink-0"
          title="Encerrar navegação e limpar trajeto"
        >
          <X size={13} strokeWidth={2.2} />
          <span>Encerrar</span>
        </button>
      )}
    </header>
  );
};

export default TopSearchBar;
