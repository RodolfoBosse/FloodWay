import React, { useEffect, useRef, useState } from "react";
import { IconeFechar, IconePin } from "../icons";
import { buscarDestinosCalibrados } from "../../services/locaisLajeado";

// Busca de endereço recolhida num botão compacto, para o mapa respirar.
// Ao tocar, abre o campo ali mesmo: a pessoa escreve o endereço, escolhe
// e vê a cota dele no mapa — sem cair na tela de rotas (rota é outra
// tarefa, na barra inferior). Login/alertas vivem em "Conta".
const TopSearchBar = ({
  onSelecionarEndereco,
  resultadoNome = "",
  onLimparResultado,
  temRotaAtiva = false,
  onLimparRota,
  onAbertaChange,
}) => {
  const [aberta, setAberta] = useState(false);
  const [termo, setTermo] = useState("");
  const [sugestoes, setSugestoes] = useState([]);
  const [buscando, setBuscando] = useState(false);
  const [buscou, setBuscou] = useState(false);
  const inputRef = useRef(null);
  const pedidoRef = useRef(0);

  useEffect(() => {
    if (aberta) inputRef.current?.focus();
    if (onAbertaChange) onAbertaChange(aberta);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberta]);

  useEffect(() => {
    const texto = termo.trim();
    if (!aberta || texto.length < 2) {
      setSugestoes([]);
      setBuscando(false);
      setBuscou(false);
      return undefined;
    }
    const pedido = ++pedidoRef.current;
    setBuscando(true);
    const timer = setTimeout(async () => {
      try {
        const res = await buscarDestinosCalibrados(texto);
        if (pedidoRef.current !== pedido) return; // resposta velha não sobrescreve
        const vistos = new Set();
        const unicas = (Array.isArray(res) ? res : []).filter((r) => {
          const chave = `${(r.nome || "").toLowerCase()}|${(r.detalhe || "").toLowerCase()}`;
          if (vistos.has(chave)) return false;
          vistos.add(chave);
          return true;
        });
        setSugestoes(unicas.slice(0, 5));
      } catch (e) {
        if (pedidoRef.current !== pedido) return;
        setSugestoes([]);
      } finally {
        if (pedidoRef.current === pedido) {
          setBuscando(false);
          setBuscou(true);
        }
      }
    }, 280);
    return () => clearTimeout(timer);
  }, [termo, aberta]);

  const fechar = () => {
    setAberta(false);
    setTermo("");
    setSugestoes([]);
    setBuscou(false);
  };

  const escolher = (resultado) => {
    if (!resultado?.coords) return;
    fechar();
    if (onSelecionarEndereco) onSelecionarEndereco(resultado);
  };

  if (!aberta) {
    return (
      <div className="flex items-center gap-2 pointer-events-none">
        <button
          type="button"
          onClick={() => setAberta(true)}
          className="nc-topo pointer-events-auto flex items-center gap-2 pl-2 pr-3.5 py-2 text-left"
          aria-label="Buscar endereço e ver a cota dele no mapa"
        >
          <span className="w-8 h-8 shrink-0 rounded-[9px] bg-[#d8f651] text-[#04303f] flex items-center justify-center">
            <IconePin size={19} strokeWidth={2.1} />
          </span>
          <span className="max-w-[46vw] truncate text-white font-bold text-[13px]">
            {resultadoNome || "Buscar endereço"}
          </span>
        </button>
        {resultadoNome && (
          <button
            type="button"
            onClick={onLimparResultado}
            className="nc-topo-btn pointer-events-auto"
            style={{ width: 40, height: 40 }}
            aria-label="Limpar endereço buscado"
            title="Limpar endereço buscado"
          >
            <IconeFechar size={17} />
          </button>
        )}
        {temRotaAtiva && (
          <button
            type="button"
            onClick={onLimparRota}
            className="pointer-events-auto flex items-center gap-1 bg-[#b42318] text-white border border-[#b42318] px-2.5 py-2 rounded-xl text-xs font-bold active:scale-95 transition shrink-0"
            title="Encerrar navegação e limpar trajeto"
          >
            <IconeFechar size={14} />
            <span>Encerrar rota</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <header className="nc-topo pointer-events-auto px-3 py-2.5">
      <div className="flex items-center gap-2">
        <span className="w-8 h-8 shrink-0 rounded-[9px] bg-[#d8f651] text-[#04303f] flex items-center justify-center">
          <IconePin size={19} strokeWidth={2.1} />
        </span>
        <input
          ref={inputRef}
          value={termo}
          onChange={(e) => setTermo(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && sugestoes.length > 0) escolher(sugestoes[0]);
            if (e.key === "Escape") fechar();
          }}
          placeholder="Rua e número, bairro ou lugar"
          aria-label="Escreva o endereço para ver a cota dele no mapa"
          className="flex-1 min-w-0 bg-transparent text-white font-bold text-[14px] placeholder:text-[#9fc6bc] placeholder:font-semibold outline-none py-1.5"
          autoComplete="off"
          enterKeyHint="search"
        />
        <button
          type="button"
          onClick={fechar}
          className="shrink-0 w-9 h-9 rounded-[9px] bg-white/10 text-white flex items-center justify-center"
          aria-label="Fechar busca"
        >
          <IconeFechar size={17} />
        </button>
      </div>

      {termo.trim().length >= 2 && (
        <div className="mt-2 border-t border-white/15 pt-1.5 max-h-[42dvh] overflow-y-auto" role="listbox" aria-label="Resultados da busca">
          {buscando && sugestoes.length === 0 && (
            <p className="px-1 py-2 text-[13px] font-semibold text-[#9fc6bc]">Buscando…</p>
          )}
          {!buscando && buscou && sugestoes.length === 0 && (
            <p className="px-1 py-2 text-[13px] font-semibold text-[#9fc6bc]">
              Nenhum endereço encontrado. Confira a rua e o número.
            </p>
          )}
          {sugestoes.map((s, idx) => (
            <button
              key={`${s.nome}-${idx}`}
              type="button"
              role="option"
              aria-selected="false"
              onClick={() => escolher(s)}
              className="w-full text-left px-1 py-2.5 rounded-lg active:bg-white/10"
            >
              <span className="block truncate text-white font-bold text-[13.5px]">{s.nome}</span>
              {s.detalhe && (
                <span className="block truncate text-[#9fc6bc] font-semibold text-[12px] mt-0.5">{s.detalhe}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </header>
  );
};

export default TopSearchBar;
