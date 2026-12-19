import React, { useEffect, useState } from "react";
import { ArrowRight, IconeFechar, LogoNaCota } from "../icons";
import {
  deveMostrarAvisoWidget,
  lerDispensaAvisoWidget,
  salvarDispensaAvisoWidget,
} from "../../services/avisoWidget";
import { lerConsentimento } from "../../services/consentimentoCookies";
import { comIdadeRecalculada } from "../../services/cotas";

/**
 * Card de entrada do widget: aparece uma vez, fecha no X e não volta
 * (dispensa persistida no aparelho). Suprimido em Atenção/Alerta/
 * Inundação, com leitura desatualizada e enquanto o consentimento de
 * cookies não foi decidido — consentimento primeiro, um de cada vez.
 */
export default function AvisoWidget({ cotaAtual, onAbrirWidget }) {
  const [dispensado, setDispensado] = useState(() =>
    typeof window === "undefined" ? true : lerDispensaAvisoWidget(localStorage)
  );
  const [consentimentoDecidido, setConsentimentoDecidido] = useState(() =>
    typeof window === "undefined" ? false : Boolean(lerConsentimento(localStorage))
  );
  const [pronto, setPronto] = useState(false);

  useEffect(() => {
    // Mapa e cota primeiro; o aviso entra logo depois da abertura.
    const timer = setTimeout(() => setPronto(true), 1200);
    const aoDecidirCookies = () => setConsentimentoDecidido(true);
    window.addEventListener("cookie_consent_changed", aoDecidirCookies);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("cookie_consent_changed", aoDecidirCookies);
    };
  }, []);

  const cota = comIdadeRecalculada(cotaAtual);
  const mostrar =
    pronto &&
    deveMostrarAvisoWidget({
      dispensado,
      consentimentoDecidido,
      nivel: cota?.nivel ?? null,
      leituraDesatualizada: Boolean(cota?.leitura_desatualizada),
      estacaoOffline: Boolean(cota?.estacao_offline),
    });

  if (!mostrar) return null;

  const dispensar = () => {
    salvarDispensaAvisoWidget(localStorage);
    setDispensado(true);
  };

  const abrir = () => {
    // Quem foi ver o widget já foi apresentado: não insistir depois.
    dispensar();
    onAbrirWidget?.();
  };

  return (
    <div
      role="complementary"
      aria-label="Widget Android do Na Cota"
      className="pointer-events-auto bg-[#04303f] text-white p-3.5 rounded-2xl border-[1.5px] border-[#04303f] shadow-[3px_3px_0_rgba(4,48,63,.5)] animate-in slide-in-from-top duration-300"
    >
      <div className="flex items-start gap-3">
        <LogoNaCota size={40} />
        <div className="flex-1 min-w-0">
          <h4 className="font-extrabold text-[13px] text-white leading-tight">
            O rio na tela inicial
          </h4>
          <p className="text-[11.5px] text-[#bfe3da] leading-snug mt-0.5">
            Widget Android com nível, velocidade de subida e chuva, sem
            abrir o app.
          </p>
        </div>
        <button
          type="button"
          onClick={dispensar}
          className="text-[#8a958c] hover:text-white p-1 -mr-1 -mt-1 rounded-full transition shrink-0"
          aria-label="Fechar aviso do widget"
        >
          <IconeFechar size={16} />
        </button>
      </div>
      <button
        type="button"
        onClick={abrir}
        className="nc-btn-primario w-full mt-3 py-2.5 px-3 text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
      >
        <span>Ver o widget</span>
        <ArrowRight size={14} />
      </button>
    </div>
  );
}
