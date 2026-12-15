/**
 * Rotas salvas (Fatia 2): exigem sessão válida, dono vem da sessão
 * (nunca do cliente), persistidas no KV por usuário, ids aleatórios.
 * Ninguém lista, salva ou exclui rota de outro e-mail.
 */
import { randomUUID } from 'node:crypto';
import { setSecureCorsHeaders, checkRateLimit } from './_security.js';
import { configKv, kv, chaveRotas, validarSessao, lerJson } from './_conta.js';

function coordsValidas(c) {
  if (!c || typeof c !== 'object') return null;
  const lat = Number(c.lat ?? c.latitude);
  const lng = Number(c.lng ?? c.lon ?? c.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

export default async function handler(req, res) {
  setSecureCorsHeaders(req, res, 'GET,POST,OPTIONS,DELETE');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!checkRateLimit(req, 60, 60)) {
    return res.status(429).json({ erro: 'Muitas requisições. Aguarde um instante.' });
  }
  const cfg = configKv();
  if (!cfg) return res.status(503).json({ erro: 'Rotas salvas indisponíveis neste ambiente.' });

  try {
    const usuarioId = await validarSessao(cfg, req);
    if (!usuarioId) return res.status(401).json({ erro: 'Entre na sua conta para ver suas rotas salvas.' });

    const { action, id } = req.query;
    const rotas = (await lerJson(cfg, chaveRotas(usuarioId))) || [];

    if (req.method === 'GET' || action === 'listar') {
      return res.status(200).json({ rotas });
    }

    if (req.method === 'POST' && (action === 'salvar' || !action)) {
      const data = req.body || {};
      const novaRota = {
        id: randomUUID(),
        nome: String(data.nome || 'Minha Rota').substring(0, 80),
        origem_nome: String(data.origem_nome || '').substring(0, 150),
        origem_coords: coordsValidas(data.origem_coords),
        destino_nome: String(data.destino_nome || '').substring(0, 150),
        destino_coords: coordsValidas(data.destino_coords),
        distancia: String(data.distancia || '0').substring(0, 20),
        tempo: Number.isFinite(Number(data.tempo)) ? Number(data.tempo) : 0,
        criado_em: new Date().toISOString(),
      };
      const atualizadas = [novaRota, ...rotas].slice(0, 100);
      await kv(cfg, ['SET', chaveRotas(usuarioId), JSON.stringify(atualizadas)]);
      return res.status(201).json({ status: 'sucesso', rota: novaRota });
    }

    if (req.method === 'DELETE' || action === 'excluir') {
      const rotaId = String(id || req.body?.id || '');
      const filtradas = rotas.filter((r) => String(r.id) !== rotaId);
      if (filtradas.length === rotas.length) {
        return res.status(404).json({ erro: 'Rota não encontrada.' });
      }
      await kv(cfg, ['SET', chaveRotas(usuarioId), JSON.stringify(filtradas)]);
      return res.status(200).json({ status: 'sucesso', mensagem: 'Rota removida.' });
    }
  } catch (err) {
    console.error('Erro em rotas salvas:', err?.message);
    return res.status(503).json({ erro: 'Não foi possível concluir agora. Tente de novo em instantes.' });
  }
  return res.status(405).json({ erro: 'Método não permitido.' });
}
