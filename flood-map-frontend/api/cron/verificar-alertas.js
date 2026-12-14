/**
 * ENDPOINT / CRON JOB SERVERLESS: /api/cron/verificar-alertas
 * Executado periodicamente para avaliar a cota do Rio Taquari
 * e disparar alertas Web Push para celulares com app fechado
 * nos 4 patamares solicitados: 2m, 1m, 0.5m e ATINGIU.
 */
import webpush from 'web-push';
import { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, getVapidDetails } from '../_vapid.js';
import { buscarCotaOficial, FONTE_OFICIAL_LABEL } from '../_cota-oficial.js';
import { avaliarLeituraParaAlerta, sufixoHorarioLeitura } from '../_alerta-leitura.js';

// Configura Web Push se as credenciais estiverem disponíveis nas variáveis de ambiente
if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  try {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  } catch (err) {
    console.error("[VAPID] Erro ao inicializar webpush:", err.message);
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');

  try {
    // 1. Obtém a medição oficial mais recente (ANA/SGB, estação 86879300).
    // Sem fonte alternativa e sem nível inventado: se a fonte oficial
    // falhar, nenhum alerta é disparado nesta rodada.
    let cotaRio = null;
    let fonteCota = FONTE_OFICIAL_LABEL;
    let dataLeitura = null;
    let sufixoHorario = '';

    // Cota forçada apenas para testes diretos de homologação
    if (req.query?.cotaTeste) {
      cotaRio = parseFloat(req.query.cotaTeste);
      fonteCota = 'cotaTeste (homologação)';
    } else {
      try {
        const cota = await buscarCotaOficial();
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
    }

    const assinantes = global._floodwayPushSubscriptions || [];
    let alertasDisparados = 0;
    const assinaturasInvalidas = [];

    // 2. Avalia cada usuário cadastrado e suas cotas
    for (const item of assinantes) {
      const { subscription, locais, email } = item;
      if (!subscription || !Array.isArray(locais) || locais.length === 0) continue;

      for (const loc of locais) {
        const cotaLocal = Number(loc.cota || 24.0);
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
              alertasDisparados++;
            } catch (err) {
              console.warn(`Erro ao enviar push para ${email}:`, err?.statusCode || err?.message);
              // Código 410 (Gone) ou 404 indica que a assinatura expirou ou o usuário desinstalou
              if (err?.statusCode === 410 || err?.statusCode === 404) {
                assinaturasInvalidas.push(subscription.endpoint);
              }
            }
          }
        }
      }
    }

    // Limpa inscrições inválidas ou expiradas
    if (assinaturasInvalidas.length > 0) {
      global._floodwayPushSubscriptions = assinantes.filter(
        (sub) => !assinaturasInvalidas.includes(sub.endpoint)
      );
    }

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
    return res.status(500).json({ erro: error.message });
  }
}
