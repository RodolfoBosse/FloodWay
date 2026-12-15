/**
 * Sessão local honesta (caso 2026-12-15): o usuário restaurado do
 * cache do aparelho NÃO prova login. Token antigo (de antes das
 * sessões no KV) ou revogado fazia a tela parecer logada enquanto o
 * servidor respondia 401 ao ativar alertas — beco sem saída.
 * Regra: 401 do servidor limpa token + cache de usuário e o fluxo
 * reabre o login; falha de rede/5xx mantém o cache (offline não
 * desloga ninguém).
 *
 * Servidor manda, aparelho exibe: usuario_sentinela é só espelho do
 * usuário devolvido pelo servidor. Logout/exclusão (e o 401) apagam
 * também o resíduo local dados_perfil_* e rotas_* de versões antigas —
 * casa, pontos e rotas voltam do servidor ao relogar, nunca de uma
 * cópia escondida no aparelho que possa divergir ou vazar para a
 * próxima conta neste dispositivo.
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

const PREFIXOS_RESIDUO = ["dados_perfil_", "rotas_"];

export function limparSessaoLocal(storage) {
  const alvo = storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
  if (!alvo) return;
  const apagar = (chave) => {
    try { alvo.removeItem(chave); } catch (e) { /* sem armazenamento */ }
  };
  apagar(CHAVE_TOKEN);
  apagar(CHAVE_USUARIO);
  // Resíduo por e-mail de versões antigas: coleta as chaves antes de
  // apagar (remover durante a iteração desloca os índices do Storage).
  let chaves = [];
  try {
    if (typeof alvo.key === "function" && typeof alvo.length === "number") {
      for (let i = 0; i < alvo.length; i++) {
        const chave = alvo.key(i);
        if (chave) chaves.push(chave);
      }
    } else {
      chaves = Object.keys(alvo);
    }
  } catch (e) { /* sem enumeração: token/cache já foram apagados */ }
  for (const chave of chaves) {
    if (PREFIXOS_RESIDUO.some((prefixo) => chave.startsWith(prefixo))) apagar(chave);
  }
}

/** Falha de push por sessão vira re-login direto, não alerta morto. */
export function motivoAuthAposFalhaPush(registro) {
  return registro && !registro.ok && registro.motivo === "sem-sessao"
    ? "sessao-expirada"
    : null;
}
