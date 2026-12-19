import React, { useEffect, useState } from "react";
import { ArrowRight, IconeFechar, LogoNaCota } from "../icons";
import {
  detectarAppWidgetInstalado,
  deveMostrarAvisoWidget,
  lerDispensaAvisoWidget,
  salvarDispensaAvisoWidget,
} from "../../services/avisoWidget";
import { lerConsentimento } from "../../services/consentimentoCookies";
import { comIdadeRecalculada } from "../../services/cotas";

/**
 * Card de entrada do widget: aparece uma vez, fecha no X e não volta
 * (dispensa persistida no aparelho). Suprimido só em Atenção/Alerta/
 * Inundação, sem nenhuma leitura e enquanto o consentimento de
 * cookies não foi decidido — consentimento primeiro, um de cada vez.
 * Leitura desatualizada em Normal não suprime (a fonte publica de
 * hora em hora; a idade é declarada na faixa da cota).
 */
export default function AvisoWidget({ cotaAtual, onAbrirWidget }) {
  const [dispensado, setDispensado] = useState(() =>
    typeof window === "undefined" ? true : lerDispensaAvisoWidget(localStorage)
  );
  const [consentimentoDecidido, setConsentimentoDecidido] = useState(() =>
    typeof window === "undefined" ? false : Boolean(lerConsentimento(localStorage))
  );
  const [pronto, setPronto] = useState(false);
  // Trava de sessão: uma vez exibido, fica até fechar ou abrir a
  // página — outro popup chegando não desmonta o aviso (19/12).
  const [jaExibido, setJaExibido] = useState(false);
  const [appInstalado, setAppInstalado] = useState(false);

  useEffect(() => {
    // Mapa e cota primeiro; o aviso entra logo depois da abertura.
    const timer = setTimeout(() => setPronto(true), 1200);
    const aoDecidirCookies = () => setConsentimentoDecidido(true);
    window.addEventListener("cookie_consent_changed", aoDecidirCookies);
    // Já tem o app do widget? Então nem divulga. Sem a API
    // (fora do Chrome/Android) segue o fluxo normal.
    let vivo = true;
    detectarAppWidgetInstalado(navigator).then((instalado) => {
      if (vivo && instalado) setAppInstalado(true);
    });
    return () => {
      vivo = false;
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
      jaExibido,
      appInstalado,
    });

  useEffect(() => {
    if (mostrar) setJaExibido(true);
  }, [mostrar]);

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
      className="pointer-events-auto sticky top-0 z-10 shrink-0 bg-[#04303f] text-white p-3 rounded-2xl border-[1.5px] border-[#04303f] shadow-[3px_3px_0_rgba(4,48,63,.5)] animate-in slide-in-from-top duration-300"
    >
      {/* Compacto de propósito: primeiro da pilha, logo abaixo da busca,
          inteiro na primeira tela mesmo com o painel inferior aberto. */}
      <div className="flex items-center gap-2.5">
        <LogoNaCota size={36} />
        <div className="flex-1 min-w-0">
          <h4 className="font-extrabold text-[13px] text-white leading-tight">
            O rio na tela inicial
          </h4>
          <p className="text-[11.5px] text-[#bfe3da] leading-snug mt-0.5">
            Widget Android com nível, velocidade e chuva, sem abrir o app.
          </p>
        </div>
        <button
          type="button"
          onClick={dispensar}
          className="self-start text-[#8a958c] hover:text-white p-1 -mr-1 -mt-1 rounded-full transition shrink-0"
          aria-label="Fechar aviso do widget"
        >
          <IconeFechar size={16} />
        </button>
      </div>
      <button
        type="button"
        onClick={abrir}
        className="nc-btn-primario w-full mt-2.5 py-2 px-3 text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
      >
        <span>Ver o widget</span>
        <ArrowRight size={14} />
      </button>
      {/* Para quem já instalou e a detecção automática não enxergou
          (APK por fora da loja, outro navegador): dispensa para
          sempre neste aparelho, mesmo caminho do X. */}
      <button
        type="button"
        onClick={dispensar}
        className="w-full mt-1 py-1 text-[11px] font-semibold text-[#8fb8ad] underline underline-offset-2 hover:text-white transition"
      >
        Já tenho o widget
      </button>
    </div>
  );
}
