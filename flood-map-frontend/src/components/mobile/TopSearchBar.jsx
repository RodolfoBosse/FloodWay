import React from "react";
import { IconeFechar, IconePin } from "../icons";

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
        <span className="w-8 h-8 mr-2.5 shrink-0 rounded-[9px] bg-[#d8f651] text-[#04303f] flex items-center justify-center"><IconePin size={19} strokeWidth={2.1} /></span>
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
          <IconeFechar size={14} />
          <span>Encerrar</span>
        </button>
      )}
    </header>
  );
};

export default TopSearchBar;
