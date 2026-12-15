/**
 * Sessão local honesta (caso 2026-12-15): o usuário restaurado do
 * cache do aparelho NÃO prova login. Token antigo (de antes das
 * sessões no KV) ou revogado fazia a tela parecer logada enquanto o
 * servidor respondia 401 ao ativar alertas — beco sem saída.
 * Regra: 401 do servidor limpa token + cache de usuário e o fluxo
 * reabre o login; falha de rede/5xx mantém o cache (offline não
 * desloga ninguém).
 *
 * Servidor manda, aparelho exibe: usuario_sentinela é espelho do
 * servidor. MAS pontos de interesse do app antigo só existiam no
 * aparelho (dados_perfil_*): apagar esse resíduo no logout/401 foi
 * perda de dado real (caso 2026-12-15, lugares salvos do Rodolfo).
 * Regra nova: logout/401 apaga token+cache e PRESERVA o resíduo;
 * no próximo login da MESMA conta ele é mesclado, enviado ao
 * servidor e só então apagado. Exclusão de conta apaga tudo.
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

export function limparSessaoLocal(storage, { apagarResiduo = false } = {}) {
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
  if (!apagarResiduo) return; // resíduo é a única cópia de lugares antigos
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

const chaveLocal = (l) => `${String(l?.nome || "").trim().toLowerCase()}|${String(l?.endereco || "").trim().toLowerCase()}`;

/** Resgate do resíduo local no login da mesma conta: união de pontos
 * (servidor + aparelho), residência do servidor vence, a do aparelho
 * entra se o servidor não tiver. precisaSalvar=true quando o aparelho
 * tinha lugar que o servidor não tinha — enviar ao servidor e só
 * depois apagar o resíduo. */
export function mesclarResiduoLocal(usuario, dadosLocais) {
  if (!usuario || !dadosLocais || typeof dadosLocais !== "object") {
    return { usuario, precisaSalvar: false };
  }
  const vistos = new Set();
  const pontos = [];
  for (const l of [...(usuario.pontosInteresse || []), ...(dadosLocais.pontosInteresse || [])]) {
    if (!l || !(l.nome || l.endereco)) continue;
    const k = chaveLocal(l);
    if (vistos.has(k)) continue;
    vistos.add(k);
    pontos.push(l);
  }
  const residencia = usuario.residencia || dadosLocais.residencia || undefined;
  const precisaSalvar =
    pontos.length > (usuario.pontosInteresse || []).length ||
    Boolean(!usuario.residencia && dadosLocais.residencia);
  return {
    usuario: { ...usuario, ...(residencia ? { residencia } : {}), pontosInteresse: pontos },
    precisaSalvar,
  };
}
