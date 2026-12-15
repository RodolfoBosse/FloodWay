/**
 * ENDPOINT / CRON JOB SERVERLESS: /api/cron/verificar-alertas
 * Executado periodicamente para avaliar a cota do Rio Taquari
 * e disparar alertas Web Push para celulares com app fechado
 * nos 4 patamares solicitados: 2m, 1m, 0.5m e ATINGIU.
 */
import * as webpush from 'web-push';
import { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, getVapidDetails } from '../_vapid.js';
import { buscarCotaOficial, registrarLeituraMotor, FONTE_OFICIAL_LABEL } from '../_cota-oficial.js';
import { avaliarLeituraParaAlerta, sufixoHorarioLeitura } from '../_alerta-leitura.js';
import { segredoConfere } from '../_security.js';
import { configKv, listarAssinaturasPush, atualizarEstadoAlerta, atualizarEstadoAlertaLimiar, removerAssinaturaPush } from '../_conta.js';
import { avaliarAlertaLimiar, textoAlertaLimiar } from '../_alerta-limiar.js';

// Configura Web Push se as credenciais estiverem disponíveis nas variáveis de ambiente
if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  try {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  } catch (err) {
    console.error("[VAPID] Erro ao inicializar webpush:", err.message);
  }
}

export default async function handler(req, res) {
  // Blindagem (Fatia 1): só o agendador, com CRON_SECRET, chama este
  // endpoint. Sem a variável no ambiente, falha fechado (503) e
  // nenhum alerta é disparado. Nível vem sempre da leitura oficial;
  // parâmetro de teste forjável foi removido.
  if (!process.env.CRON_SECRET) {
    return res.status(503).json({ status: 'erro', erro: 'servico_indisponivel', alertasDisparados: 0 });
  }
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!segredoConfere(token, process.env.CRON_SECRET)) {
    return res.status(401).json({ status: 'erro', erro: 'nao_autorizado', alertasDisparados: 0 });
  }

  try {
    let cotaRio = null;
    let fonteCota = FONTE_OFICIAL_LABEL;
    let dataLeitura = null;
    let sufixoHorario = '';

    try {
      const cota = await buscarCotaOficial();
      // Motor de leitura: esta busca também alimenta o display
      // instantâneo (/api/cota), mesmo se antiga demais para alertar.
      await registrarLeituraMotor(cota);
      const avaliacao = avaliarLeituraParaAlerta(cota);
      if (!avaliacao.alertar) {
        return res.status(502).json({
          status: 'erro',
          erro: 'leitura_desatualizada',
          mensagem: 'Última leitura oficial é antiga demais para alertar; nenhum alerta disparado.',
          fonte: FONTE_OFICIAL_LABEL,
          data_leitura: cota.data_leitura,
          alertasDisparados: 0,
          timestamp: new Date().toISOString()
        });
      }
      cotaRio = cota.nivel;
      dataLeitura = cota.data_leitura;
      if (avaliacao.declararHorario) sufixoHorario = sufixoHorarioLeitura(cota);
    } catch (err) {
      console.warn('Fonte oficial ANA/SGB indisponível no cron de alertas:', err.message);
      return res.status(502).json({
        status: 'erro',
        erro: 'fonte_oficial_indisponivel',
        mensagem: 'Leitura oficial da estação Porto de Estrela (86879300) indisponível; nenhum alerta disparado.',
        fonte: FONTE_OFICIAL_LABEL,
        alertasDisparados: 0,
        timestamp: new Date().toISOString()
      });
    }

    const cfg = configKv();
    if (!cfg) {
      return res.status(503).json({ status: 'erro', erro: 'servico_indisponivel', alertasDisparados: 0 });
    }
    const assinantes = await listarAssinaturasPush(cfg);
    let alertasDisparados = 0;
    const assinaturasInvalidas = [];

    // 2. Avalia cada usuário cadastrado e suas cotas
    for (const item of assinantes) {
      const { subscription, locais, usuarioId } = item;
      if (!subscription) continue;

      // Alerta de estado do rio (Normal/Atenção 15/Alerta 17/
      // Inundação 19m): todo assinante, com ou sem local salvo.
      // Notifica em toda troca de estado, subida e descida, com
      // histerese de 10cm na descida (ver _alerta-limiar.js).
      const avaliacaoLimiar = avaliarAlertaLimiar(cotaRio, item.ultimoAlertaLimiar);
      if (avaliacaoLimiar.disparar) {
        const { titulo, corpo } = textoAlertaLimiar(cotaRio, avaliacaoLimiar);
        try {
          await webpush.sendNotification(subscription, JSON.stringify({
            title: titulo, body: corpo + sufixoHorario, url: '/?alerta=1',
          }));
          item.ultimoAlertaLimiar = avaliacaoLimiar.novoEstado;
          await atualizarEstadoAlertaLimiar(cfg, subscription.endpoint, avaliacaoLimiar.novoEstado);
          alertasDisparados++;
        } catch (err) {
          console.warn('[alerta-limiar] erro ao enviar push:', err?.statusCode || err?.message);
          if (err?.statusCode === 410 || err?.statusCode === 404) {
            assinaturasInvalidas.push(subscription.endpoint);
          }
        }
      } else if (avaliacaoLimiar.novoEstado !== (item.ultimoAlertaLimiar ?? null)) {
        item.ultimoAlertaLimiar = avaliacaoLimiar.novoEstado;
        await atualizarEstadoAlertaLimiar(cfg, subscription.endpoint, avaliacaoLimiar.novoEstado);
      }
      if (!Array.isArray(locais) || locais.length === 0) continue;

      for (const loc of locais) {
        const cotaLocal = Number(loc.cota);
        if (!Number.isFinite(cotaLocal) || cotaLocal <= 0) continue; // sem cota = sem alerta, nunca valor inventado
        const margem = Number((cotaLocal - cotaRio).toFixed(1));

        // Determina o patamar de severidade baseado nas regras:
        // Patamares:
        // - 'atingiu': margem <= 0
        // - '0.5m': 0 < margem <= 0.5
        // - '1.0m': 0.5 < margem <= 1.0
        // - '2.0m': 1.0 < margem <= 2.0
        let patamar = null;
        let titulo = '';
        let corpo = '';

        if (margem <= 0) {
          patamar = 'atingiu';
          titulo = `🚨 ALERTA MÁXIMO: Água Atingindo ${loc.nome}!`;
          corpo = `O Rio Taquari alcançou ${cotaRio.toFixed(2)}m e atingiu a altitude do seu imóvel (${cotaLocal.toFixed(1)}m). Saia da área de risco!`;
        } else if (margem <= 0.5) {
          patamar = '0.5m';
          titulo = `🚨 PERIGO IMINENTE: Rio a apenas ${margem}m de ${loc.nome}!`;
          corpo = `Rio Taquari subindo: faltam apenas 50cm para inundar ${loc.nome} (Cota: ${cotaLocal.toFixed(1)}m). Inicie evacuação preventiva.`;
        } else if (margem <= 1.0) {
          patamar = '1.0m';
          titulo = `⚠️ ALERTA GRAVE: Rio a ${margem}m de ${loc.nome}!`;
          corpo = `Nível do rio em ${cotaRio.toFixed(2)}m. Margem de segurança de apenas 1 metro até seu imóvel. Mantenha rotas de fuga preparadas.`;
        } else if (margem <= 2.0) {
          patamar = '2.0m';
          titulo = `⚠️ AVISO DE ATENÇÃO: Rio se Aproxima de ${loc.nome}`;
          corpo = `O Rio Taquari atingiu ${cotaRio.toFixed(2)}m (a 2 metros da altitude do seu imóvel: ${cotaLocal.toFixed(1)}m). Acompanhe o monitoramento.`;
        }

        if (!patamar && item.ultimoAlertaEnviado) {
          item.ultimoAlertaEnviado = null;
          await atualizarEstadoAlerta(cfg, subscription.endpoint, null);
        }
        // Se estiver em algum patamar de risco e ainda não tiver sido alertado para este mesmo patamar
        if (patamar) {
          const chaveAlerta = `${loc.nome}-${patamar}`;
          if (item.ultimoAlertaEnviado !== chaveAlerta) {
            try {
              const payload = JSON.stringify({
                title: titulo,
                body: corpo + sufixoHorario,
                url: '/?alerta=1'
              });

              await webpush.sendNotification(subscription, payload);
              item.ultimoAlertaEnviado = chaveAlerta;
              await atualizarEstadoAlerta(cfg, subscription.endpoint, chaveAlerta);
              alertasDisparados++;
            } catch (err) {
              console.warn(`Erro ao enviar push para ${usuarioId || 'assinante'}:`, err?.statusCode || err?.message);
              // Código 410 (Gone) ou 404 indica que a assinatura expirou ou o usuário desinstalou
              if (err?.statusCode === 410 || err?.statusCode === 404) {
                assinaturasInvalidas.push(subscription.endpoint);
              }
            }
          }
        }
      }
    }

    // Limpa inscrições inválidas ou expiradas do KV
    for (const endpoint of assinaturasInvalidas) {
      await removerAssinaturaPush(cfg, endpoint);
    }

    console.log(`[verificar-alertas] nivel=${cotaRio} assinantes=${assinantes.length} disparados=${alertasDisparados}`);
    return res.status(200).json({
      status: 'sucesso',
      cotaRio,
      fonte: fonteCota,
      data_leitura: dataLeitura,
      totalAssinantes: assinantes.length,
      alertasDisparados,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Erro no verificador de alertas:', error);
    return res.status(500).json({ status: 'erro', erro: 'erro_interno', alertasDisparados: 0 });
  }
}
