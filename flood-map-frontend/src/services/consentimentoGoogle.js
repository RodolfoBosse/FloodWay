/**
 * Scripts do Google (Analytics/AdSense) só carregam DEPOIS do
 * consentimento de analytics/publicidade. Antes da escolha — e na
 * recusa — nenhum script do Google é injetado (auditoria P0).
 * A meta google-adsense-account no HTML é só verificação de posse,
 * não carrega script nem cookie.
 */
export const GTM_ID = 'GTM-NDTDQ2PM';
export const ADSENSE_CLIENT = 'ca-pub-3566074526946852';

export function podeCarregarGoogle(decisao) {
  return Boolean(decisao && decisao.analytics === true);
}

export function urlsScriptsGoogle() {
  return [
    `https://www.googletagmanager.com/gtag/js?id=${GTM_ID}`,
    `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`,
  ];
}

let carregado = false;
/** Injeta gtag+AdSense uma única vez, só com consentimento. */
export function carregarScriptsGoogle(decisao, doc = typeof document !== 'undefined' ? document : null, win = typeof window !== 'undefined' ? window : null) {
  if (!podeCarregarGoogle(decisao) || !doc || carregado) return false;
  carregado = true;
  if (win) {
    win.dataLayer = win.dataLayer || [];
    win.gtag = win.gtag || function gtag() { win.dataLayer.push(arguments); };
    win.gtag('js', new Date());
    win.gtag('config', GTM_ID, { send_page_view: true, allow_google_signals: true, cookie_flags: 'SameSite=None;Secure' });
  }
  for (const src of urlsScriptsGoogle()) {
    if (doc.querySelector && doc.querySelector(`script[src="${src}"]`)) continue;
    const s = doc.createElement('script');
    s.async = true; s.src = src; s.crossOrigin = 'anonymous';
    (doc.head || doc.body).appendChild(s);
  }
  return true;
}
export const __resetConsentimentoGoogleParaTeste = () => { carregado = false; };
