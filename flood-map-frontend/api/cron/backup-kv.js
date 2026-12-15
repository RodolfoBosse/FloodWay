/**
 * /api/cron/backup-kv — snapshot diário do KV do ambiente.
 * Só com CRON_SECRET (fail-closed). GET = cria backup do dia e
 * devolve só o resumo (nunca os dados). POST ?id=AAAA-MM-DD =
 * restauração em dry-run; só executa com ?confirmar=1.
 */
import { configKv, kv, prefixoAmbiente, ambienteKv } from '../_conta.js';
import { segredoConfere } from '../_security.js';
import { executarBackup, restaurarBackup } from '../_backup.js';

export default async function handler(req, res) {
  if (!process.env.CRON_SECRET) return res.status(503).json({ status: 'erro', erro: 'servico_indisponivel' });
  const token = String(req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();
  if (!segredoConfere(token, process.env.CRON_SECRET)) return res.status(401).json({ status: 'erro', erro: 'nao_autorizado' });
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
