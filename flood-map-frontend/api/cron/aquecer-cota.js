/**
 * Crons consolidados numa função só (teto de 12 funções do Hobby;
 * meta interna: no máximo 11 — guarda em tests/operacao-p0.test.mjs).
 * GET (padrão): aquecedor programado (decisão 4A, 2026-12-14), força a
 * revalidação da leitura oficial e persiste no KV.
 * GET ?tarefa=backup: snapshot diário do KV (03:17), devolve só o resumo.
 * POST ?tarefa=backup&id=AAAA-MM-DD: restauração em dry-run; só executa
 * com ?confirmar=1. Tudo fail-closed com CRON_SECRET.
 */
import { aquecerCacheCota } from '../_cota-oficial.js';
import { configKv, kv, prefixoAmbiente, ambienteKv } from '../_conta.js';
import { segredoConfere } from '../_security.js';
import { executarBackup, restaurarBackup } from '../_backup.js';

async function backup(req, res) {
  const cfg = configKv();
  if (!cfg) return res.status(503).json({ status: 'erro', erro: 'servico_indisponivel' });
  try {
    if (req.method === 'POST') {
      const id = String(req.query?.id || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(id)) return res.status(400).json({ status: 'erro', erro: 'id_invalido' });
      const r = await restaurarBackup(cfg, kv, prefixoAmbiente(), id, { confirmar: req.query?.confirmar === '1' });
      return res.status(r.ok ? 200 : 404).json({ status: r.ok ? 'ok' : 'erro', ...r });
    }
    const r = await executarBackup(cfg, kv, prefixoAmbiente(), ambienteKv());
    console.log('[backup-kv]', JSON.stringify(r));
    return res.status(200).json({ status: 'ok', ...r });
  } catch (err) {
    console.warn('[backup-kv] falhou:', err.message);
    return res.status(502).json({ status: 'erro', erro: 'backup_falhou' });
  }
}

export default async function handler(req, res) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo) {
    return res.status(503).json({ status: 'erro', erro: 'aquecedor_nao_configurado' });
  }
  const token = String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!segredoConfere(token, segredo)) {
    return res.status(401).json({ status: 'erro', erro: 'nao_autorizado' });
  }
  if (req.query?.tarefa === 'backup') return backup(req, res);
  try {
    const cota = await aquecerCacheCota();
    return res.status(200).json({
      status: 'sucesso',
      nivel: cota.nivel,
      data_leitura: cota.data_leitura,
      minutos_atras: cota.minutos_atras,
      origem_leitura: cota.origem_leitura || null,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    return res.status(502).json({ status: 'erro', erro: 'fonte_oficial_indisponivel' });
  }
}
