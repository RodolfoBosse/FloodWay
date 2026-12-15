/**
 * Configuração centralizada da URL da API.
 *
 * A API é SEMPRE a mesma origem (""), inclusive em localhost: conta,
 * sessão no KV, rotas, perfil e inscrição push vivem nas funções
 * serverless deste domínio (rewrites /api/v1/* -> /api/*). O backend
 * Django foi aposentado; VITE_API_URL é ignorada de propósito — ela
 * apontava para o Django antigo (floodway.onrender.com), cujo token
 * não existe no KV que valida o push, e ativar alertas voltava 401
 * para sempre, mesmo saindo e entrando de novo (caso 2026-12-15).
 * Em dev local, quem serve /api é o próprio ambiente (ex.: vercel
 * dev), não um Django na porta 8000.
 */
export function resolverApiBase(_envUrl, _hostname) {
  return "";
}

export const API_BASE = resolverApiBase(
  import.meta.env?.VITE_API_URL,
  typeof window !== "undefined" ? window.location.hostname : undefined
);
