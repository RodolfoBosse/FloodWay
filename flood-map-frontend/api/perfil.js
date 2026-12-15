/**
 * Perfil (Fatia 2): exige sessão, dono vem da sessão, persistido
 * no KV. Cota ausente = null (sem dado), nunca valor inventado.
 */
import { setSecureCorsHeaders, checkRateLimit } from './_security.js';
import { configKv, kv, chavePerfil, validarSessao, lerJson, usuarioPorId, recuperarPerfilCompleto } from './_conta.js';

function cotaOuNull(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : null;
}

function sanitizarLocal(loc) {
  if (!loc || typeof loc !== 'object') return null;
  return {
    nome: String(loc.nome || '').substring(0, 80),
    endereco: String(loc.endereco || '').substring(0, 200),
    bairro: String(loc.bairro || '').substring(0, 80),
    cep: loc.cep ? String(loc.cep).replace(/\D/g, '').substring(0, 8) : null,
    cota: cotaOuNull(loc.cota),
    coords: Array.isArray(loc.coords) && loc.coords.length >= 2
      ? { lat: Number(loc.coords[0]), lng: Number(loc.coords[1]) }
      : loc.coords && Number.isFinite(Number(loc.coords.lat)) && Number.isFinite(Number(loc.coords.lng))
        ? { lat: Number(loc.coords.lat), lng: Number(loc.coords.lng) }
        : null,
  };
}

export default async function handler(req, res) {
  setSecureCorsHeaders(req, res, 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!checkRateLimit(req, 60, 60)) {
    return res.status(429).json({ erro: 'Muitas requisições. Aguarde um instante.' });
  }
  const cfg = configKv();
  if (!cfg) return res.status(503).json({ erro: 'Perfil indisponível neste ambiente.' });

  try {
    const usuarioId = await validarSessao(cfg, req);
    if (!usuarioId) return res.status(401).json({ erro: 'Entre na sua conta para salvar seu perfil.' });

    if (req.method === 'GET') {
      const registro = await usuarioPorId(cfg, usuarioId);
      const perfil = (registro && await recuperarPerfilCompleto(cfg, registro)) || {};
      return res.status(200).json({ status: 'sucesso', perfil: { usuarioId, ...perfil } });
    }

    if (req.method === 'POST') {
      const data = req.body || {};
      const anterior = (await lerJson(cfg, chavePerfil(usuarioId))) || {};
      const perfil = { cota_terreno: null, ...anterior };

      if (data.nome !== undefined) perfil.nome = String(data.nome || '').substring(0, 100);
      if (data.whatsapp !== undefined) perfil.whatsapp = String(data.whatsapp || '').substring(0, 30);
      if (data.endereco_completo !== undefined || data.endereco !== undefined) {
        perfil.endereco = String(data.endereco_completo || data.endereco || '').substring(0, 200);
      }
      if (data.bairro !== undefined) perfil.bairro = String(data.bairro || '').substring(0, 80);
      if (data.cota_terreno !== undefined) perfil.cota_terreno = cotaOuNull(data.cota_terreno);
      if (data.faixaEtaria !== undefined) perfil.faixaEtaria = String(data.faixaEtaria || '').substring(0, 30);
      if (data.genero !== undefined) perfil.genero = String(data.genero || '').substring(0, 30);
      if (data.residencia !== undefined) perfil.residencia = sanitizarLocal(data.residencia);
      else if (perfil.endereco) {
        perfil.residencia = sanitizarLocal({
          nome: 'Residência Principal', endereco: perfil.endereco, bairro: perfil.bairro,
          cota: perfil.cota_terreno,
          coords: data.latitude !== undefined ? [data.latitude, data.longitude] : perfil.residencia?.coords,
        });
      }
      if (Array.isArray(data.pontosInteresse)) {
        perfil.pontosInteresse = data.pontosInteresse.slice(0, 20).map(sanitizarLocal).filter(Boolean);
      }
      perfil.atualizado_em = new Date().toISOString();

      await kv(cfg, ['SET', chavePerfil(usuarioId), JSON.stringify(perfil)]);
      return res.status(200).json({ status: 'sucesso', perfil: { usuarioId, ...perfil } });
    }
  } catch (err) {
    console.error('Erro ao salvar perfil:', err?.message);
    return res.status(503).json({ erro: 'Não foi possível concluir agora. Tente de novo em instantes.' });
  }
  return res.status(405).json({ erro: 'Método não permitido.' });
}
