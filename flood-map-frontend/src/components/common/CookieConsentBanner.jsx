import React, { useState, useEffect } from 'react';
import { IconeEscudo, IconeChevronDireita, IconeFechar, IconeInfo } from '../icons';
import { carregarScriptsGoogle } from '../../services/consentimentoGoogle';

const COOKIE_CONSENT_KEY = 'floodway_cookie_consent_v1';

export function getCookieConsentStatus() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(COOKIE_CONSENT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function hasAnalyticsConsent() {
  const consent = getCookieConsentStatus();
  return consent && consent.analytics === true;
}

export default function CookieConsentBanner({ onAbrirPolitica, emFluxo = false }) {
  const [visivel, setVisivel] = useState(false);
  const [detalhesAbertos, setDetalhesAbertos] = useState(false);

  useEffect(() => {
    const status = getCookieConsentStatus();
    if (status) carregarScriptsGoogle(status);
    if (!status) {
      // Pequeno delay para animação suave após carregamento da tela
      const timer = setTimeout(() => setVisivel(true), 800);
      return () => clearTimeout(timer);
    }
  }, []);

  const salvarDecisao = (analyticsAceito) => {
    const decisao = {
      essential: true, // Essenciais sempre ativos (sessão, PWA, cache de cota)
      analytics: analyticsAceito,
      timestamp: new Date().toISOString(),
      version: '1.0'
    };
    try {
      localStorage.setItem(COOKIE_CONSENT_KEY, JSON.stringify(decisao));
      // Dispara evento customizado para que o serviço de telemetria saiba da autorização na hora
      window.dispatchEvent(new CustomEvent('cookie_consent_changed', { detail: decisao }));
      carregarScriptsGoogle(decisao);
    } catch (e) {
      console.warn('Erro ao salvar consentimento de cookies:', e);
    }
    setVisivel(false);
  };

  if (!visivel) return null;

  return (
    <div className={emFluxo ? "pointer-events-none animate-in fade-in slide-in-from-top-3 duration-300" : "fixed left-0 right-0 z-[1200] px-3 pointer-events-none animate-in fade-in slide-in-from-bottom duration-300"} style={emFluxo ? undefined : { bottom: "calc(12px + env(safe-area-inset-bottom))" }}>
      <div className="max-w-2xl mx-auto bg-[#fffdf4] border-[1.5px] border-[#04303f] rounded-2xl shadow-[4px_4px_0_rgba(4,48,63,.55)] p-3 pointer-events-auto text-[#17251f]">
        
        {/* Cabeçalho */}
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#d8f651] text-[#04303f] flex items-center justify-center shrink-0 border-[1.5px] border-[#04303f]">
            <IconeEscudo size={20} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm sm:text-base font-bold text-[#04303f] tracking-tight flex items-center gap-1.5">
                Privacidade e cookies
                <span className="text-[10px] font-extrabold bg-[#e6f4ea] text-[#177245] px-1.5 py-0.5 rounded-md border border-[#177245]">
                  LGPD
                </span>
              </h3>
              <button 
                onClick={() => salvarDecisao(false)}
                className="text-[#8a958c] hover:text-[#5d6b60] p-1 -mr-1"
                aria-label="Fechar e manter apenas essenciais"
              >
                <IconeFechar size={16} />
              </button>
            </div>
            
            <p className="text-xs text-[#5d6b60] mt-0.5 leading-snug">
              Cookies essenciais e telemetria anônima opcional. Seus dados nunca são vendidos.
            </p>

            {/* Alternar detalhes */}
            <button
              onClick={() => setDetalhesAbertos(!detalhesAbertos)}
              className="mt-2 text-xs font-semibold text-[#0b7a6b] hover:text-[#04303f] flex items-center gap-1 transition-colors"
            >
              <span>{detalhesAbertos ? 'Ocultar detalhes' : 'Ver finalidades e cookies'}</span>
              <IconeChevronDireita size={14} className={`transition-transform duration-200 ${detalhesAbertos ? 'rotate-90' : ''}`} />
            </button>
          </div>
        </div>

        {/* Detalhes expansíveis */}
        {detalhesAbertos && (
          <div className="mt-3 pt-3 border-t border-[#f6f1e3] space-y-2 text-xs text-[#5d6b60] max-h-[38dvh] overflow-y-auto overscroll-contain pr-1">
            <div className="flex items-start gap-2 bg-[#fffdf4] p-2.5 rounded-xl border border-[#f6f1e3]">
              <IconeEscudo size={16} className="text-[#177245] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-[#17251f]">Essenciais & Segurança (Obrigatórios)</p>
                <p className="text-[11px] text-[#5d6b60] mt-0.5">
                  Salvam offline as configurações do seu endereço, cota de inundação segura e autenticação Google.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2 bg-[#fffdf4] p-2.5 rounded-xl border border-[#f6f1e3]">
<IconeInfo size={16} className="text-[#0b7a6b] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-[#17251f]">Métricas & Telemetria Anônima (Opcionais)</p>
                <p className="text-[11px] text-[#5d6b60] mt-0.5">
                  Coletam resoluções de tela, cotas simuladas mais pesquisadas e desempenho de rotas para apoiar a Defesa Civil e a evolução do app.
                </p>
              </div>
            </div>

            {onAbrirPolitica && (
              <p className="text-[11px] text-[#5d6b60] pt-1">
                Para saber mais, leia nossa{' '}
                <button
                  onClick={() => onAbrirPolitica()}
                  className="text-[#0b7a6b] hover:underline font-medium inline"
                >
                  Política de Privacidade Completa
                </button>.
              </p>
            )}
          </div>
        )}

        {/* Ações / Botões */}
        <div className="mt-3 flex flex-row items-stretch sm:items-center justify-end gap-2 pt-3 border-t border-[#ddd3ba]">
          <button
            onClick={() => salvarDecisao(false)}
            className="flex-1 sm:flex-none px-4 py-2.5 text-xs sm:text-sm font-bold text-[#04303f] bg-[#f6f1e3] border-[1.5px] border-[#04303f] rounded-xl transition-colors text-center"
          >
            Só essenciais
          </button>
          
          <button
            onClick={() => salvarDecisao(true)}
            className="nc-btn-tinta flex-1 sm:flex-none px-5 py-2.5 text-xs sm:text-sm active:scale-95 transition-all text-center"
          >
            Aceitar e continuar
          </button>
        </div>

      </div>
    </div>
  );
}
