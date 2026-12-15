/**
 * Sessão local honesta (caso 2026-12-15): o usuário restaurado do
 * cache do aparelho NÃO prova login. Token antigo (de antes das
 * sessões no KV) ou revogado fazia a tela parecer logada enquanto o
 * servidor respondia 401 ao ativar alertas — beco sem saída.
 * Regra: 401 do servidor limpa token + cache de usuário e o fluxo
 * reabre o login; falha de rede/5xx mantém o cache (offline não
 * desloga ninguém). dados_perfil_* (casa/pontos) nunca é apagado:
 * ao relogar, os lugares voltam.
 */
export const CHAVE_TOKEN = "sentinela_token";
export const CHAVE_USUARIO = "usuario_sentinela";

/** O que fazer com a sessão local diante da resposta do /me. */
export function decidirSincronizacaoSessao(statusHttp) {
  if (statusHttp === 200) return "valida";
  if (statusHttp === 401 || statusHttp === 403) return "expirada";
  return "indisponivel"; // rede/5xx/sem resposta: não deslogar
}

/** Cache de usuário sem token não é login: é só memória da tela. */
export function usuarioCacheValido(usuario, token) {
  return Boolean(usuario && token);
}

export function limparSessaoLocal(storage) {
  const alvo = storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
  if (!alvo) return;
  try { alvo.removeItem(CHAVE_TOKEN); } catch (e) { /* sem armazenamento */ }
  try { alvo.removeItem(CHAVE_USUARIO); } catch (e) { /* sem armazenamento */ }
}

/** Falha de push por sessão vira re-login direto, não alerta morto. */
export function motivoAuthAposFalhaPush(registro) {
  return registro && !registro.ok && registro.motivo === "sem-sessao"
    ? "sessao-expirada"
    : null;
}
