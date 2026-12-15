import { limparSessaoLocal } from "./sessao.js";

/**
 * Converte chave base64 URL-safe para Uint8Array para uso na Web Push API
 */
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/**
 * Registra o aparelho no servidor para receber notificações Web Push
 * mesmo com o aplicativo fechado ou telefone travado.
 *
 * Nunca falha em silêncio: devolve { ok, motivo, mensagem } para a
 * interface mostrar exatamente o que faltou (sessão, VAPID do servidor,
 * permissão, suporte do navegador ou erro do servidor).
 */
const falhaPush = (motivo, mensagem) => ({ ok: false, motivo, mensagem });

export async function registrarWebPushServerSide(usuario) {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return falhaPush("sem-suporte", "Este navegador não suporta alertas no celular. Tente pelo Chrome atualizado ou instale o Na Cota na tela inicial.");
  }
  if (Notification.permission !== "granted") {
    return falhaPush(
      Notification.permission === "denied" ? "permissao-negada" : "permissao-pendente",
      Notification.permission === "denied"
        ? "As notificações estão bloqueadas para este site. Libere em Configurações do navegador > Permissões do site > Notificações e tente de novo."
        : "A permissão de notificações ainda não foi concedida. Toque no botão e escolha Permitir quando o navegador perguntar."
    );
  }
  // Sessão primeiro: assinar no navegador sem conta só cria assinatura órfã.
  const token = localStorage.getItem("sentinela_token");
  if (!token) {
    return falhaPush("sem-sessao", "Entre na sua conta para ativar os alertas neste aparelho.");
  }

  try {
    // Chave VAPID do servidor: sem ela não existe assinatura possível.
    // (Era a falha silenciosa: GET devolvia publicKey vazia e nada acontecia.)
    const respChave = await fetch("/api/notificacoes/inscrever");
    const dadosChave = await respChave.json().catch(() => null);
    const publicKey = dadosChave?.publicKey;
    if (!respChave.ok || !publicKey) {
      return falhaPush(
        "servidor-sem-vapid",
        dadosChave?.erro || "Os alertas ainda não estão configurados no servidor. A permissão ficou registrada; tente de novo mais tarde."
      );
    }

    // Garante o service worker registrado e ativo antes de assinar
    // (não depende de outra tela ter registrado antes).
    await navigator.serviceWorker.register("/sw.js");
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => setTimeout(() => reject(new Error("sw-timeout")), 10000)),
    ]);
    if (!reg.pushManager) {
      return falhaPush("sem-suporte", "Este navegador não suporta alertas no celular.");
    }

    // Assinatura antiga com outra chave VAPID nunca recebe alerta: troca.
    const chaveBytes = urlBase64ToUint8Array(publicKey);
    let subscription = await reg.pushManager.getSubscription();
    if (subscription) {
      const atual = subscription.options?.applicationServerKey;
      const mesmaChave = atual && new Uint8Array(atual).length === chaveBytes.length &&
        new Uint8Array(atual).every((b, i) => b === chaveBytes[i]);
      if (!mesmaChave) {
        await subscription.unsubscribe().catch(() => {});
        subscription = null;
      }
    }
    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: chaveBytes,
      });
    }

    // Coleta as cotas e locais monitorados do usuário
    const locais = [];
    if (usuario?.residencia) {
      locais.push({
        nome: "Residência Principal",
        endereco: usuario.residencia.endereco || "Minha Casa",
        cota: Number(usuario.residencia.cota) || null,
        tipo: "residencia"
      });
    }
    if (Array.isArray(usuario?.pontosInteresse)) {
      usuario.pontosInteresse.forEach((p) => {
        locais.push({
          nome: p.nome,
          endereco: p.endereco,
          cota: Number(p.cota) || null,
          tipo: "ponto"
        });
      });
    }

    const respSalvar = await fetch("/api/notificacoes/inscrever", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Token ${token}` },
      body: JSON.stringify({ subscription, locais: locais.filter((l) => l.cota) })
    });
    if (!respSalvar.ok) {
      // 401 com token local = sessão morta no servidor (token antigo/
      // revogado). Limpa já: a tela não pode seguir "logada" pelo cache
      // e o próximo passo é relogar, não repetir o mesmo clique.
      if (respSalvar.status === 401) limparSessaoLocal();
      const dados = await respSalvar.json().catch(() => null);
      return falhaPush(
        respSalvar.status === 401 ? "sem-sessao" : "servidor-erro",
        dados?.erro || "Não foi possível registrar este aparelho agora. Tente de novo em instantes."
      );
    }
    return { ok: true, motivo: "registrado", mensagem: "Alertas registrados neste aparelho." };
  } catch (err) {
    console.warn("Falha ao registrar Web Push Server-Side:", err);
    if (err?.name === "NotAllowedError") {
      return falhaPush("permissao-negada", "O navegador não permitiu as notificações. Libere em Configurações do navegador > Permissões do site > Notificações e tente de novo.");
    }
    return falhaPush("erro", "Não foi possível registrar este aparelho agora. Confira a conexão e tente de novo.");
  }
}

/** Mensagem amigável para cada resultado de permissão (nunca silêncio). */
export function mensagemPermissao(perm) {
  if (perm === "granted") return null;
  if (perm === "denied") return "As notificações estão bloqueadas para este site. Libere em Configurações do navegador > Permissões do site > Notificações e tente de novo.";
  if (perm === "unsupported") return "Este navegador não suporta notificações. Tente pelo Chrome atualizado ou instale o Na Cota na tela inicial.";
  // Chrome Android atual: o pedido é um aviso leve, não-bloqueante, que
  // expira sem decisão e devolve "default" — não é bloqueio nem erro nosso.
  // A concessão continua disponível nos controles do site ("Inscreva-se");
  // ao conceder por lá, observarConcessaoNotificacao conclui a inscrição.
  return "O Chrome não mostrou o pedido de permissão agora. Toque no cadeado ao lado do endereço > Permissões > Notificações > Inscreva-se. Assim que você permitir, o Na Cota conclui a ativação sozinho neste aparelho.";
}

/**
 * O que fazer com cada estado de permissão:
 * granted -> registrar; default -> observar concessão posterior e orientar;
 * denied -> orientar desbloqueio; unsupported -> orientar outro navegador.
 */
export function decidirAcaoPermissao(perm) {
  if (perm === "granted") return "registrar";
  if (perm === "denied") return "orientar-desbloqueio";
  if (perm === "unsupported") return "orientar-navegador";
  return "observar-e-orientar";
}

/**
 * Escuta a concessão feita fora do prompt (controles do site do Chrome,
 * botão "Inscreva-se") e chama aoConceder uma única vez quando virar
 * "granted". Sem Permissions API, devolve função vazia sem quebrar.
 * Retorna função de limpeza.
 */
export async function observarConcessaoNotificacao(aoConceder, permissionsApi) {
  const api = permissionsApi ??
    (typeof navigator !== "undefined" ? navigator.permissions : undefined);
  if (!api?.query || typeof aoConceder !== "function") return () => {};
  let status;
  try {
    status = await api.query({ name: "notifications" });
  } catch (_) {
    return () => {};
  }
  let chamou = false;
  const tratar = () => {
    if (!chamou && status.state === "granted") {
      chamou = true;
      aoConceder();
    }
  };
  status.addEventListener?.("change", tratar);
  if (!status.addEventListener) status.onchange = tratar;
  return () => {
    status.removeEventListener?.("change", tratar);
    if (status.onchange === tratar) status.onchange = null;
  };
}

export async function solicitarPermissaoNotificacao() {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  if (Notification.permission === "granted") {
    return "granted";
  }
  try {
    const perm = await Notification.requestPermission();
    return perm;
  } catch (e) {
    console.warn("Erro ao pedir permissao de notificacao:", e);
    return "denied";
  }
}

export async function dispararAlertaLocal(titulo, mensagem, tag = "alerta-floodway") {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return false;
  }

  // Se ainda não tiver permissão, tenta solicitar
  if (Notification.permission !== "granted") {
    if (Notification.permission !== "denied") {
      const perm = await solicitarPermissaoNotificacao();
      if (perm !== "granted") return false;
    } else {
      return false;
    }
  }

  try {
    // 1. Tenta via ServiceWorker primeiro (padrão Android/PWA)
    if ("serviceWorker" in navigator) {
      try {
        const reg = await navigator.serviceWorker.ready;
        if (reg && reg.showNotification) {
          await reg.showNotification(titulo, {
            body: mensagem,
            icon: "/icon-192.png",
            badge: "/icon-192.png",
            vibrate: [300, 100, 300, 100, 300],
            tag: tag,
            renotify: true,
          });
          return true;
        }
      } catch (swErr) {
        console.warn("ServiceWorker showNotification falhou, tentando fallback window:", swErr);
      }
    }

    // 2. Fallback direto via new Notification
    try {
      new Notification(titulo, {
        body: mensagem,
        icon: "/icon-192.png",
        tag: tag,
      });
    } catch (winErr) {
      console.warn("new Notification falhou:", winErr);
    }
    return true;
  } catch (err) {
    console.warn("Erro ao disparar notificacao local:", err);
    return false;
  }
}
