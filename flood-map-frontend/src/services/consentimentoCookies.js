/**
 * Consentimento de cookies versionado.
 *
 * A v1 cobria só telemetria. Desde o P0, o aceite também libera os
 * scripts do Google (Analytics/AdSense), então decisão antiga não vale
 * para a finalidade nova: sem decisão v2, o banner aparece de novo e
 * nenhum script opcional carrega.
 */
export const COOKIE_CONSENT_KEY = 'floodway_cookie_consent_v2';
export const COOKIE_CONSENT_LEGACY_KEY = 'floodway_cookie_consent_v1';
export const COOKIE_CONSENT_VERSION = '2.0';

export function interpretarConsentimento(raw) {
  if (!raw) return null;
  try {
    const decisao = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!decisao || decisao.version !== COOKIE_CONSENT_VERSION) return null;
    if (typeof decisao.analytics !== 'boolean') return null;
    return decisao;
  } catch {
    return null;
  }
}

export function lerConsentimento(storage) {
  if (!storage) return null;
  try {
    return interpretarConsentimento(storage.getItem(COOKIE_CONSENT_KEY));
  } catch {
    return null;
  }
}

export function montarDecisaoConsentimento(analyticsAceito, agora = new Date()) {
  return {
    essential: true,
    analytics: analyticsAceito === true,
    timestamp: agora.toISOString(),
    version: COOKIE_CONSENT_VERSION,
  };
}

export function salvarConsentimento(storage, decisao) {
  storage.setItem(COOKIE_CONSENT_KEY, JSON.stringify(decisao));
  storage.removeItem(COOKIE_CONSENT_LEGACY_KEY);
}
