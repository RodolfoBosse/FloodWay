/**
 * Inscrição Web Push (Fatia 3): assinatura persistida no KV e
 * vinculada à sessão do usuário. Sem sessão, sem assinatura —
 * alerta é da conta, com locais monitorados de cota conhecida.
 * GET devolve a chave pública VAPID.
 */
import { setSecureCorsHeaders, checkRateLimit } from '../_security.js';
import { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } from '../_vapid.js';
import { configKv, validarSessao, salvarAssinaturaPush, removerAssinaturaPush } from '../_conta.js';

function sanitizarLocais(locais) {
  if (!Array.isArray(locais)) return [];
  return locais
    .slice(0, 20)
    .map((loc) => {
      const cota = Number(loc?.cota);
      return {
        nome: String(loc?.nome || 'Local monitorado').substring(0, 80),
        endereco: String(loc?.endereco || '').substring(0, 200),
        // Sem cota conhecida = sem alerta para este local, nunca inventar.
        cota: Number.isFinite(cota) && cota > 0 ? Math.round(cota * 10) / 10 : null,
        tipo: String(loc?.tipo || 'ponto').substring(0, 20),
      };
    })
    .filter((loc) => loc.cota !== null);
}

export default async function handler(req, res) {
  setSecureCorsHeaders(req, res, 'GET,POST,OPTIONS,DELETE');
  if (req.method === 'OPTIONS') return res.status(200).end();

  // Sem par VAPID no ambiente não existe assinatura possível: erro
  // explícito em vez de publicKey vazia (que fazia o clique não fazer nada).
  const vapidConfigurado = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);
  if (req.method === 'GET') {
    if (!vapidConfigurado) {
      return res.status(503).json({
        erro: 'Os alertas ainda não estão configurados no servidor. Tente de novo mais tarde.',
        configurado: false,
      });
    }
    return res.status(200).json({ status: 'ok', publicKey: VAPID_PUBLIC_KEY, configurado: true });
  }
  if (!vapidConfigurado) {
    return res.status(503).json({ erro: 'Os alertas ainda não estão configurados no servidor. Tente de novo mais tarde.' });
  }

  if (!checkRateLimit(req, 60, 60)) {
    return res.status(429).json({ erro: 'Muitas requisições. Aguarde um instante.' });
  }
  const cfg = configKv();
  if (!cfg) return res.status(503).json({ erro: 'Alertas indisponíveis neste ambiente.' });

  try {
    const usuarioId = await validarSessao(cfg, req);
    if (!usuarioId) return res.status(401).json({ erro: 'Entre na sua conta para ativar os alertas.' });

    if (req.method === 'POST') {
      const { subscription, locais } = req.body || {};
      if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
        return res.status(400).json({ erro: 'Assinatura de notificação inválida.' });
      }
      if (!String(subscription.endpoint).startsWith('https://')) {
        return res.status(400).json({ erro: 'Assinatura de notificação inválida.' });
      }
      await salvarAssinaturaPush(cfg, {
        subscription,
        usuarioId,
        locais: sanitizarLocais(locais),
      });
      return res.status(200).json({
        status: 'sucesso',
        mensagem: 'Alertas ativados neste aparelho.',
      });
    }

    if (req.method === 'DELETE') {
      const endpoint = req.body?.endpoint;
      if (!endpoint) return res.status(400).json({ erro: 'Informe o aparelho a remover.' });
      await removerAssinaturaPush(cfg, endpoint, usuarioId);
      return res.status(200).json({ status: 'sucesso', mensagem: 'Alertas desativados neste aparelho.' });
    }
  } catch (err) {
    console.error('Erro na inscrição push:', err?.message);
    return res.status(503).json({ erro: 'Não foi possível concluir agora. Tente de novo em instantes.' });
  }
  return res.status(405).json({ erro: 'Método não permitido.' });
}
