/**
 * Configuração centralizada da URL da API.
 *
 * Fora de localhost a API é SEMPRE a mesma origem (""): conta, sessão
 * no KV, rotas, perfil e inscrição push vivem nas funções serverless
 * deste domínio (rewrites /api/v1/* -> /api/*). A variável
 * VITE_API_URL do ambiente apontava para o backend Django antigo
 * (floodway.onrender.com): o login Google era emitido lá, mas o
 * /api/notificacoes/inscrever valida a sessão no KV da Vercel — token
 * de outro backend nunca existe no KV, então ativar alertas voltava
 * 401 para sempre, mesmo saindo e entrando de novo (caso 2026-12-15).
 * VITE_API_URL só vale em desenvolvimento local.
 */
export function resolverApiBase(envUrl, hostname) {
  const local = !hostname || hostname === "localhost" || hostname === "127.0.0.1";
  if (!local) return "";
  return (envUrl !== undefined ? envUrl : "http://localhost:8000").replace(/\/$/, "");
}

export const API_BASE = resolverApiBase(
  import.meta.env?.VITE_API_URL,
  typeof window !== "undefined" ? window.location.hostname : undefined
);
