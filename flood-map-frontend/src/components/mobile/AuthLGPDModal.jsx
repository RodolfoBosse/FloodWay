import React, { useState, useEffect, useRef } from 'react';
import { ShieldCheck, Mail, Lock, User, Phone, CheckCircle, AlertCircle, X, ChevronRight, FileText, BellRing, Download } from 'lucide-react';
import { API_BASE } from '../../services/config';
import { solicitarPermissaoNotificacao, registrarWebPushServerSide, mensagemPermissao } from '../../services/notificationService';


// Resposta vazia/não-JSON ou falha de rede nunca vira erro técnico cru na tela
const ERRO_CONEXAO = 'Não foi possível falar com o servidor agora. Tente de novo em instantes ou entre com o Google.';
async function lerJsonSeguro(resp) {
  const texto = await resp.text().catch(() => '');
  if (!texto) return null;
  try { return JSON.parse(texto); } catch { return null; }
}
function erroAmigavel(err, padrao) {
  const msg = err?.message || '';
  if (!msg || /unexpected|json|failed to fetch|network/i.test(msg)) return ERRO_CONEXAO;
  return msg || padrao;
}

const GOOGLE_CLIENT_ID = "805141222292-s107aoun4h2d5vgrl2381t1iseivj28v.apps.googleusercontent.com";

export default function AuthLGPDModal({ isOpen, onClose, onLoginSucesso, motivo = null }) {
  const [modo, setModo] = useState('login'); // 'login' | 'cadastro' | 'termos'
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [aceitouLGPD, setAceitouLGPD] = useState(false);
  
  const [carregando, setCarregando] = useState(false);
  const [usuarioLogado, setUsuarioLogado] = useState(null);
  const [pushStatus, setPushStatus] = useState(''); // '' | 'ativando' | 'ativo' | 'negado' | 'erro'
  const [pushMensagem, setPushMensagem] = useState('');
  const [installPrompt, setInstallPrompt] = useState(null);
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');

  const googleBtnRef = useRef(null);

  // Cadastro ofertado pelo alerta push já abre na aba de criar conta
  useEffect(() => {
    if (isOpen && motivo === 'alertas') setModo('cadastro');
  }, [isOpen, motivo]);

  // Prompt nativo de instalação do PWA (Android/Chrome), quando disponível
  useEffect(() => {
    const handleBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  const isStandalone = typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true);
  const isIOS = typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);

  const ativarAlertasPush = async () => {
    setPushStatus('ativando');
    setPushMensagem('');
    const perm = await solicitarPermissaoNotificacao();
    if (perm !== 'granted') {
      setPushMensagem(mensagemPermissao(perm) || '');
      setPushStatus('negado');
      return;
    }
    const registro = await registrarWebPushServerSide(usuarioLogado);
    if (!registro.ok) setPushMensagem(registro.mensagem);
    setPushStatus(registro.ok ? 'ativo' : 'erro');
  };

  const instalarApp = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    try { await installPrompt.userChoice; } catch (_) {}
    setInstallPrompt(null);
  };

  // Inicialização e Renderização do Google One Tap e Botão Oficial
  useEffect(() => {
    if (!isOpen) return;

    const setupGoogle = () => {
      if (typeof window !== 'undefined' && window.google?.accounts?.id) {
        try {
          window.google.accounts.id.initialize({
            client_id: GOOGLE_CLIENT_ID,
            callback: handleGoogleCallback,
            auto_select: false,
            cancel_on_tap_outside: true,
          });

          // Renderiza o botão nativo do Google
          if (googleBtnRef.current) {
            window.google.accounts.id.renderButton(googleBtnRef.current, {
              type: 'standard',
              theme: 'outline',
              size: 'large',
              text: 'continue_with',
              shape: 'pill',
              width: '100%',
              logo_alignment: 'center',
            });
          }

          // Ativa o prompt One Tap nativo (aquele que sobe no celular)
          window.google.accounts.id.prompt();
        } catch (e) {
          console.warn('Erro ao inicializar Google Sign-In:', e);
        }
      }
    };

    const timer = setTimeout(setupGoogle, 300);
    return () => clearTimeout(timer);
  }, [isOpen, modo]);

  if (!isOpen) return null;

  const handleGoogleCallback = async (response) => {
    if (!response.credential) return;
    setCarregando(true);
    setErro('');

    try {
      const resp = await fetch(`${API_BASE}/api/v1/auth/google/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: response.credential }),
      });

      const data = await lerJsonSeguro(resp);
      if (!resp.ok || !data) {
        throw new Error(data?.erro || ERRO_CONEXAO);
      }

      if (data.token) {
        localStorage.setItem('sentinela_token', data.token);
      }
      if (data.usuario) {
        // Recupera dados salvos localmente do usuário (casa, pontos de interesse, rotas) para nunca perder ao relogar
        let dadosCompletos = { ...data.usuario };
        try {
          const dadosSalvos = localStorage.getItem(`dados_perfil_${data.usuario.email}`);
          if (dadosSalvos) {
            const parsed = JSON.parse(dadosSalvos);
            dadosCompletos = {
              ...dadosCompletos,
              ...parsed,
              residencia: parsed.residencia || dadosCompletos.residencia,
              pontosInteresse: parsed.pontosInteresse || dadosCompletos.pontosInteresse || [],
            };
          }
        } catch (_) {}

        localStorage.setItem('usuario_sentinela', JSON.stringify(dadosCompletos));
        if (onLoginSucesso) onLoginSucesso(dadosCompletos);
      }

      setSucesso(`Bem-vindo, ${data.usuario.nome}!`);
      if (motivo === 'alertas') {
        setUsuarioLogado(data.usuario);
        setModo('alertas');
      } else {
        setTimeout(() => {
          resetForm();
          onClose();
        }, 700);
      }

    } catch (err) {
      setErro(erroAmigavel(err, 'Erro ao conectar com Google.'));
    } finally {
      setCarregando(false);
    }
  };

  const resetForm = () => {
    setErro('');
    setSucesso('');
    setNome('');
    setEmail('');
    setSenha('');
    setWhatsapp('');
    setAceitouLGPD(false);
  };

  const handleTrocaModo = (novoModo) => {
    setErro('');
    setSucesso('');
    setModo(novoModo);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErro('');
    setSucesso('');

    if (modo === 'cadastro' && !aceitouLGPD) {
      setErro('Você precisa aceitar os Termos de Privacidade e LGPD para criar uma conta.');
      return;
    }

    setCarregando(true);
    try {
      const endpoint = modo === 'cadastro' 
        ? `${API_BASE}/api/v1/auth/cadastro/`
        : `${API_BASE}/api/v1/auth/login/`;

      const payload = modo === 'cadastro' 
        ? { nome, email, senha, whatsapp, aceitou_lgpd: aceitouLGPD }
        : { email, senha };

      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await lerJsonSeguro(resp);

      if (!resp.ok || !data) {
        throw new Error(data?.erro || ERRO_CONEXAO);
      }

      if (data.token) {
        localStorage.setItem('sentinela_token', data.token);
      }
      if (data.usuario) {
        localStorage.setItem('usuario_sentinela', JSON.stringify(data.usuario));
        if (onLoginSucesso) {
          onLoginSucesso(data.usuario);
        }
      }

      setSucesso(modo === 'cadastro' ? 'Conta criada com sucesso!' : 'Login realizado!');
      if (motivo === 'alertas' && data.usuario) {
        setUsuarioLogado(data.usuario);
        setModo('alertas');
      } else {
        setTimeout(() => {
          resetForm();
          onClose();
        }, 700);
      }

    } catch (err) {
      setErro(erroAmigavel(err, 'Erro de conexão com o servidor.'));
    } finally {
      setCarregando(false);
    }
  };

  return (
    <div style={{ zIndex: 3500 }} className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-6 shadow-2xl transition-all max-h-[92vh] overflow-y-auto">
        
        {/* Cabeçalho */}
        <div className="flex justify-between items-center pb-3 border-b border-slate-100">
          <div>
            <h3 className="font-semibold text-slate-900 text-base leading-tight">
              {modo === 'login' ? 'Entrar no Na Cota' : modo === 'cadastro' ? 'Criar Conta' : modo === 'alertas' ? 'Alertas no Celular (em preparação)' : 'Termos & Privacidade'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {motivo === 'alertas'
                ? 'Consulta e rotas são livres, sem cadastro. A conta serve para endereços salvos. Alertas no celular estão em preparação e ainda não estão ativos.'
                : 'Nível do rio e rotas seguras em Lajeado e Estrela'}
            </p>
          </div>
          <button 
            onClick={onClose} 
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* PASSO PÓS-CADASTRO: INSTALAÇÃO PWA + PERMISSÃO PUSH */}
        {modo === 'alertas' ? (
          <div className="mt-4 space-y-3">
            {sucesso && (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl text-xs flex items-center gap-2">
                <CheckCircle className="w-4 h-4 shrink-0 text-emerald-500" />
                <span>{sucesso}</span>
              </div>
            )}
            <p className="text-xs text-gray-600 leading-relaxed">
              Os alertas no celular estão em preparação e ainda não estão ativos. Se quiser deixar tudo pronto para quando ligarmos, faltam dois passos rápidos:
              {!isStandalone && ' instalar o Na Cota na tela inicial e'} permitir as notificações neste celular.
            </p>

            {!isStandalone && installPrompt && (
              <button
                type="button"
                onClick={instalarApp}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2.5 rounded-xl text-xs transition active:scale-[0.98] flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>1. Instalar o app na tela inicial</span>
              </button>
            )}
            {!isStandalone && !installPrompt && isIOS && (
              <p className="text-[11px] text-gray-500 bg-gray-50 border border-gray-200 rounded-xl p-2.5 leading-relaxed">
                1. No Safari, toque em <strong>Compartilhar</strong> e depois em <strong>Adicionar à Tela de Início</strong>. Abra o Na Cota pelo ícone.
              </p>
            )}

            <button
              type="button"
              onClick={ativarAlertasPush}
              disabled={pushStatus === 'ativando' || pushStatus === 'ativo'}
              className="w-full bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-semibold py-2.5 rounded-xl text-xs transition active:scale-[0.98] flex items-center justify-center gap-2"
            >
              <BellRing className="w-4 h-4 text-amber-400" />
              <span>
                {pushStatus === 'ativo'
                  ? 'Permissão registrada neste celular'
                  : pushStatus === 'ativando'
                    ? 'Registrando permissão...'
                    : `${isStandalone ? '' : '2. '}Permitir notificações de alerta`}
              </span>
            </button>

            {pushStatus === 'negado' && (
              <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5 leading-relaxed">
                {pushMensagem || 'A permissão foi negada. Você pode liberá-la depois nas configurações do navegador/app, na seção de notificações do Na Cota.'}
              </p>
            )}
            {pushStatus === 'erro' && (
              <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5 leading-relaxed">
                {pushMensagem || 'Permissão concedida, mas o registro no servidor falhou agora. Tente de novo pelo sino de alertas no mapa.'}
              </p>
            )}

            <button
              type="button"
              onClick={() => { resetForm(); setPushStatus(''); onClose(); }}
              className="w-full bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-medium py-2.5 rounded-xl text-xs transition"
            >
              {pushStatus === 'ativo' ? 'Concluir' : 'Agora não'}
            </button>
          </div>
        ) : modo === 'termos' ? (
          <div className="mt-4 text-xs text-gray-600 space-y-3">
            <div className="flex items-center gap-2 text-blue-600 font-bold text-sm">
              <ShieldCheck className="w-5 h-5" />
              <span>Política de Privacidade & LGPD</span>
            </div>
            <div className="bg-gray-50 p-3.5 rounded-xl border border-gray-200 max-h-60 overflow-y-auto space-y-2.5 text-[11px] leading-relaxed">
              <p>
                <strong>1. Compromisso com sua Privacidade:</strong> Em conformidade com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018 - LGPD), o Na Cota coleta exclusivamente as informações estritamente necessárias para a prestação de serviços de alerta preventivo contra enchentes e cálculo de rotas seguras.
              </p>
              <p>
                <strong>2. Dados Coletados:</strong> Nome, e-mail para autenticação, número de WhatsApp (opcional, guardado no perfil; não enviamos mensagens por WhatsApp) e localização da residência/empresa para comparação com a altimetria do terreno.
              </p>
              <p>
                <strong>3. Cookies e Google AdSense:</strong> O Na Cota veicula anúncios institucionais por meio do Google AdSense. O Google utiliza cookies para veicular anúncios com base em visitas anteriores. Os usuários podem desativar a personalização de anúncios acessando as Configurações de Anúncios do Google.
              </p>
              <p>
                <strong>4. Segurança e Criptografia:</strong> Suas credenciais são armazenadas com hash criptográfico irreversível. Nenhuma informação pessoal ou de localização é comercializada ou compartilhada com terceiros para fins de marketing.
              </p>
              <p>
                <strong>5. Seus Direitos (Art. 18 da LGPD):</strong> Você pode a qualquer momento consultar seus dados, solicitar correção ou requerer a exclusão completa e definitiva de sua conta e histórico em nosso sistema.
              </p>
            </div>
            <button
              onClick={() => setModo('cadastro')}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 rounded-xl text-xs transition"
            >
              Voltar ao Cadastro
            </button>
          </div>
        ) : (
          /* MODO LOGIN OU CADASTRO */
          <div className="mt-4">
            
            {/* BOTÃO OFICIAL GOOGLE SIGN-IN */}
            <div className="mb-4">
              <p className="text-[11px] text-gray-500 font-medium text-center mb-2">
                Acesse instantaneamente com a conta do seu aparelho
              </p>
              <div ref={googleBtnRef} className="flex justify-center w-full min-h-[44px]"></div>
            </div>

            <div className="relative my-4 text-center">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-gray-200"></div>
              </div>
              <span className="relative bg-white px-3 text-[10px] text-gray-400 font-semibold uppercase tracking-wider">
                ou com seu e-mail
              </span>
            </div>

            {/* Seletor de Abas */}
            <div className="flex bg-slate-100 p-1 rounded-xl mb-3 border border-slate-200/60">
              <button
                type="button"
                onClick={() => handleTrocaModo('login')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition ${
                  modo === 'login' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Entrar
              </button>
              <button
                type="button"
                onClick={() => handleTrocaModo('cadastro')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition ${
                  modo === 'cadastro' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Criar Nova Conta
              </button>
            </div>

            {/* Mensagens de Sucesso ou Erro */}
            {erro && (
              <div className="mb-3.5 p-2.5 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                <span>{erro}</span>
              </div>
            )}
            {sucesso && (
              <div className="mb-3.5 p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl text-xs flex items-center gap-2">
                <CheckCircle className="w-4 h-4 shrink-0 text-emerald-500" />
                <span>{sucesso}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3">
              {modo === 'cadastro' && (
                <div>
                  <label className="text-[11px] font-semibold text-gray-600 block mb-1">
                    Nome Completo
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      placeholder="Ex: Carlos Silva"
                      value={nome}
                      onChange={(e) => setNome(e.target.value)}
                      className="w-full text-xs pl-9 pr-3 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                      required
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="text-[11px] font-semibold text-gray-600 block mb-1">
                  E-mail
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                  <input
                    type="email"
                    placeholder="seu.email@exemplo.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full text-xs pl-9 pr-3 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-gray-600 block mb-1">
                  Senha {modo === 'cadastro' && <span className="text-gray-400 font-normal">(mínimo 8 caracteres)</span>}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                  <input
                    type="password"
                    placeholder="••••••••"
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    className="w-full text-xs pl-9 pr-3 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                </div>
              </div>

              {modo === 'cadastro' && (
                <div>
                  <label className="text-[11px] font-semibold text-gray-600 block mb-1">
                    WhatsApp <span className="text-gray-400 font-normal">(Opcional)</span>
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                    <input
                      type="tel"
                      placeholder="(51) 99999-9999"
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value)}
                      className="w-full text-xs pl-9 pr-3 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
              )}

              {/* Termos de Aceite LGPD */}
              {modo === 'cadastro' && (
                <div className="pt-1.5 pb-1">
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={aceitouLGPD}
                      onChange={(e) => setAceitouLGPD(e.target.checked)}
                      className="mt-0.5 rounded text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                    />
                    <span className="text-[11px] text-gray-600 leading-tight">
                      Li e concordo com o uso dos meus dados para alertas e rotas de segurança conforme a{' '}
                      <button
                        type="button"
                        onClick={() => setModo('termos')}
                        className="text-blue-600 underline font-semibold hover:text-blue-800"
                      >
                        Política de Privacidade (LGPD)
                      </button>.
                    </span>
                  </label>
                </div>
              )}

              <button
                type="submit"
                disabled={carregando}
                className="w-full mt-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-semibold py-2.5 rounded-xl text-xs shadow-sm transition active:scale-[0.98] flex items-center justify-center gap-2"
              >
                {carregando ? (
                  <span>Processando...</span>
                ) : modo === 'login' ? (
                  <>
                    <span>Entrar com E-mail</span>
                    <ChevronRight className="w-4 h-4" />
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    <span>Concluir Cadastro</span>
                  </>
                )}
              </button>
            </form>

            <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-500">
              <span className="flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                Dados protegidos por criptografia
              </span>
              <button
                type="button"
                onClick={() => setModo('termos')}
                className="text-gray-400 hover:text-gray-600 hover:underline"
              >
                Termos & LGPD
              </button>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
