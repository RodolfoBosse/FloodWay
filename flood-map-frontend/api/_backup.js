/**
 * Backup/restauração do KV (auditoria P0): snapshot das chaves do
 * ambiente (nacota:<env>:*) com checksum, guardado no próprio KV
 * com retenção, e restauração com dry-run por padrão.
 * Limite honesto: snapshot no mesmo KV protege contra apagamento/
 * corrupção lógica, NÃO contra perda da conta/banco — exportar para
 * fora continua sendo passo manual do Rodolfo (ver docs/OPERACAO.md).
 * Sessões e rate-limit ficam fora (efêmeros, e sessão é credencial).
 */
import { createHash } from 'node:crypto';

export const RETENCAO_BACKUPS = 7;
const FORA = [':sessao:', ':sessoes:', ':rl:', ':backup:'];
export const chaveNoBackup = (chave, prefixo) =>
  typeof chave === 'string' && chave.startsWith(prefixo) && !FORA.some((f) => chave.includes(f));

export const checksum = (texto) => createHash('sha256').update(String(texto)).digest('hex');

export function montarBackup(entradas, { ambiente, agora = new Date() } = {}) {
  const ordenadas = [...entradas].sort((a, b) => a.chave.localeCompare(b.chave));
  const corpo = JSON.stringify(ordenadas);
  return {
    versao: 1, ambiente, criado_em: agora.toISOString(),
    total_chaves: ordenadas.length, checksum: checksum(corpo), entradas: ordenadas,
  };
}

export function validarBackup(backup, prefixo) {
  if (!backup || backup.versao !== 1 || !Array.isArray(backup.entradas)) return { ok: false, erro: 'formato_invalido' };
  if (checksum(JSON.stringify(backup.entradas)) !== backup.checksum) return { ok: false, erro: 'checksum_diverge' };
  for (const e of backup.entradas) {
    if (!chaveNoBackup(e.chave, prefixo)) return { ok: false, erro: `chave_fora_do_ambiente:${e.chave}` };
    if (!['string', 'set'].includes(e.tipo)) return { ok: false, erro: `tipo_invalido:${e.chave}` };
  }
  return { ok: true, total: backup.entradas.length };
}

/** Comandos de restauração (sem executar): SET p/ string, SADD p/ set. */
export function planoRestauracao(backup) {
  return backup.entradas.map((e) => e.tipo === 'set'
    ? ['SADD', e.chave, ...(Array.isArray(e.valor) ? e.valor : [])]
    : ['SET', e.chave, String(e.valor ?? '')]).filter((c) => c.length > 2 || c[0] === 'SET');
}

/** Coleta todas as chaves do ambiente via SCAN paginado. */
export async function coletarEntradas(cfg, kvFn, prefixo, { limite = 5000 } = {}) {
  const entradas = []; let cursor = '0';
  do {
    const r = await kvFn(cfg, ['SCAN', cursor, 'MATCH', `${prefixo}*`, 'COUNT', '200']);
    cursor = String(Array.isArray(r) ? r[0] : '0');
    const chaves = (Array.isArray(r) ? r[1] : []) || [];
    for (const chave of chaves) {
      if (!chaveNoBackup(chave, prefixo)) continue;
      const tipo = await kvFn(cfg, ['TYPE', chave]);
      if (tipo === 'string') entradas.push({ chave, tipo, valor: await kvFn(cfg, ['GET', chave]) });
      else if (tipo === 'set') entradas.push({ chave, tipo, valor: (await kvFn(cfg, ['SMEMBERS', chave])) || [] });
      if (entradas.length >= limite) return entradas;
    }
  } while (cursor !== '0');
  return entradas;
}

export async function executarBackup(cfg, kvFn, prefixo, ambiente) {
  const entradas = await coletarEntradas(cfg, kvFn, prefixo);
  const backup = montarBackup(entradas, { ambiente });
  const id = backup.criado_em.slice(0, 10);
  const chave = `${prefixo}backup:${id}`;
  await kvFn(cfg, ['SET', chave, JSON.stringify(backup), 'EX', String(35 * 24 * 3600)]);
  await kvFn(cfg, ['SADD', `${prefixo}backup:index`, id]);
  const ids = ((await kvFn(cfg, ['SMEMBERS', `${prefixo}backup:index`])) || []).sort();
  for (const velho of ids.slice(0, Math.max(0, ids.length - RETENCAO_BACKUPS))) {
    await kvFn(cfg, ['DEL', `${prefixo}backup:${velho}`]);
    await kvFn(cfg, ['SREM', `${prefixo}backup:index`, velho]);
  }
  return { id, total_chaves: backup.total_chaves, checksum: backup.checksum };
}

export async function restaurarBackup(cfg, kvFn, prefixo, id, { confirmar = false } = {}) {
  const bruto = await kvFn(cfg, ['GET', `${prefixo}backup:${id}`]);
  if (!bruto) return { ok: false, erro: 'backup_nao_encontrado' };
  let backup; try { backup = JSON.parse(bruto); } catch { return { ok: false, erro: 'backup_corrompido' }; }
  const v = validarBackup(backup, prefixo);
  if (!v.ok) return v;
  const plano = planoRestauracao(backup);
  if (!confirmar) return { ok: true, dry_run: true, total_chaves: v.total, comandos: plano.length };
  for (const comando of plano) await kvFn(cfg, comando);
  return { ok: true, dry_run: false, total_chaves: v.total, comandos: plano.length };
}
