import React, { useState, useEffect, useRef } from 'react';
import { ShieldCheck, Mail, Lock, User, Phone, CheckCircle, AlertCircle, X, ChevronRight, FileText, BellRing, Download } from '../icons';
import { API_BASE } from '../../services/config';
import { solicitarPermissaoNotificacao, registrarWebPushServerSide, mensagemPermissao } from '../../services/notificationService';
import { mesclarResiduoLocal } from '../../services/sessao';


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


// Resgate de lugares antigos: pontos do app antigo só viviam no
// aparelho (dados_perfil_<email>). No login da mesma conta, mescla
// com o servidor, envia o que faltava e só então apaga o resíduo.
// Se o envio falhar, resíduo fica para a próxima tentativa.
async function resgatarLugaresLocais(usuario, token) {
  if (!usuario?.email) return usuario;
  let dados = null;
  try { dados = JSON.parse(localStorage.getItem(`dados_perfil_${usuario.email}`) || 'null'); } catch (_) {}
  if (!dados) return usuario;
  const { usuario: mesclado, precisaSalvar } = mesclarResiduoLocal(usuario, dados);
  if (!precisaSalvar) { localStorage.removeItem(`dados_perfil_${usuario.email}`); return mesclado; }
  try {
    const resp = await fetch(`${API_BASE}/api/v1/perfil/salvar/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Token ${token || ''}` },
      body: JSON.stringify({ residencia: mesclado.residencia || null, pontosInteresse: mesclado.pontosInteresse || [] }),
    });
    if (resp.ok) localStorage.removeItem(`dados_perfil_${usuario.email}`);
  } catch (_) { /* resíduo preservado */ }
  return mesclado;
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

  // Cadastro ofertado pelo alerta push já abre na aba de criar conta.
  // Sessão expirada (conta existe, token morto) abre no login.
  useEffect(() => {
    if (!isOpen) return;
    if (motivo === 'alertas') setModo('cadastro');
    if (motivo === 'sessao-expirada') setModo('login');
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
        data.usuario = await resgatarLugaresLocais(data.usuario, data.token);
        localStorage.setItem('usuario_sentinela', JSON.stringify(data.usuario));
        if (onLoginSucesso) onLoginSucesso(data.usuario);
      }

      setSucesso(`Bem-vindo, ${data.usuario.nome}!`);
      if (motivo === 'alertas' || motivo === 'sessao-expirada') {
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
        data.usuario = await resgatarLugaresLocais(data.usuario, data.token);
        localStorage.setItem('usuario_sentinela', JSON.stringify(data.usuario));
        if (onLoginSucesso) {
          onLoginSucesso(data.usuario);
        }
      }

      setSucesso(modo === 'cadastro' ? 'Conta criada com sucesso!' : 'Login realizado!');
      if ((motivo === 'alertas' || motivo === 'sessao-expirada') && data.usuario) {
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
    <div style={{ zIndex: 3500 }} className="fixed inset-0 bg-nc-tinta/70 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div className="nc-folha w-full sm:max-w-md p-6 max-h-[92dvh] overflow-y-auto">
        
        {/* Cabeçalho */}
        <div className="flex justify-between items-center pb-3 border-b border-nc-papel">
          <div>
            <h3 className="font-extrabold tracking-tight text-nc-tinta text-lg leading-tight">
              {modo === 'login' ? 'Entrar no Na Cota' : modo === 'cadastro' ? 'Criar Conta' : modo === 'alertas' ? 'Alertas no celular' : 'Termos & Privacidade'}
            </h3>
            <p className="text-xs text-nc-sec mt-0.5">
              {motivo === 'sessao-expirada'
                ? 'Sua sessão expirou neste aparelho. Entre de novo para ativar os alertas — seus endereços salvos continuam na sua conta.'
                : motivo === 'alertas'
                  ? 'Consulta e rotas são livres, sem cadastro. A conta serve para alertas e endereços salvos.'
                  : 'Nível do rio e rotas em Lajeado e Estrela. Conta serve para endereços salvos e alertas no celular.'}
            </p>
          </div>
          <button 
            onClick={onClose} 
            className="w-11 h-11 rounded-full flex items-center justify-center text-nc-sec hover:text-nc-texto hover:bg-nc-papel transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* PASSO PÓS-CADASTRO: INSTALAÇÃO PWA + PERMISSÃO PUSH */}
        {modo === 'alertas' ? (
          <div className="mt-4 space-y-3">
            {sucesso && (
              <div className="p-2.5 bg-[#e6f2e4] border border-[#a9d3ae] text-nc-normal rounded-xl text-xs flex items-center gap-2">
                <CheckCircle className="w-4 h-4 shrink-0 text-nc-normal" />
                <span>{sucesso}</span>
              </div>
            )}
            <p className="text-xs text-nc-texto leading-relaxed">
              Para o alerta chegar com o app fechado, faltam dois passos rápidos:
              {!isStandalone && ' instalar o Na Cota na tela inicial e'} permitir as notificações neste celular.
            </p>

            {!isStandalone && installPrompt && (
              <button
                type="button"
                onClick={instalarApp}
                className="nc-btn-primario w-full py-3 text-sm flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>1. Instalar o app na tela inicial</span>
              </button>
            )}
            {!isStandalone && !installPrompt && isIOS && (
              <p className="text-[11px] text-nc-sec bg-nc-papel border border-nc-filete rounded-xl p-2.5 leading-relaxed">
                1. No Safari, toque em <strong>Compartilhar</strong> e depois em <strong>Adicionar à Tela de Início</strong>. Abra o Na Cota pelo ícone para ativar os alertas.
              </p>
            )}

            <button
              type="button"
              onClick={ativarAlertasPush}
              disabled={pushStatus === 'ativando' || pushStatus === 'ativo'}
              className="nc-btn-tinta w-full disabled:opacity-60 py-3 text-sm flex items-center justify-center gap-2"
            >
              <BellRing className="w-4 h-4 text-nc-atencao" />
              <span>
                {pushStatus === 'ativo'
                  ? 'Notificação de teste enviada'
                  : pushStatus === 'ativando'
                    ? 'Ativando alertas...'
                    : `${isStandalone ? '' : '2. '}Permitir notificações de alerta`}
              </span>
            </button>

            {pushStatus === 'negado' && (
              <p className="text-[11px] text-nc-atencao bg-[#f7ead2] border border-nc-latao rounded-xl p-2.5 leading-relaxed">
                {pushMensagem || 'A permissão foi negada. Você pode liberá-la depois nas configurações do navegador/app, na seção de notificações do Na Cota.'}
              </p>
            )}
            {pushStatus === 'erro' && (
              <p className="text-[11px] text-nc-atencao bg-[#f7ead2] border border-nc-latao rounded-xl p-2.5 leading-relaxed">
                {pushMensagem || 'Permissão concedida, mas o registro no servidor falhou agora. Tente de novo pelo sino de alertas no mapa.'}
              </p>
            )}

            <button
              type="button"
              onClick={() => { resetForm(); setPushStatus(''); onClose(); }}
              className="w-full bg-nc-branco hover:bg-nc-papel border border-nc-filete text-nc-texto font-medium py-2.5 rounded-xl text-xs transition"
            >
              {pushStatus === 'ativo' ? 'Concluir' : 'Agora não'}
            </button>
          </div>
        ) : modo === 'termos' ? (
          <div className="mt-4 text-xs text-nc-texto space-y-3">
            <div className="flex items-center gap-2 text-nc-rio font-bold text-sm">
              <ShieldCheck className="w-5 h-5" />
              <span>Política de Privacidade & LGPD</span>
            </div>
            <div className="bg-nc-papel p-3.5 rounded-xl border border-nc-filete max-h-60 overflow-y-auto space-y-2.5 text-[11px] leading-relaxed">
              <p>
                <strong>1. Compromisso com sua Privacidade:</strong> Em conformidade com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018 - LGPD), o Na Cota coleta os dados informados por você para guardar endereços salvos, comparar sua casa com o nível do rio e, se você ativar, enviar alertas no celular quando o rio mudar de situação ou se aproximar de um lugar salvo. O alerta depende da leitura oficial da ANA/SGB e da permissão de notificações do aparelho; ele não substitui os avisos dos órgãos oficiais.
              </p>
              <p>
                <strong>2. Dados Coletados:</strong> Nome, e-mail para autenticação, telefone (opcional, apenas contato; o Na Cota não envia alertas por WhatsApp) e localização da residência/empresa para comparação com a altimetria do terreno.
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
              className="nc-btn-primario w-full py-3 text-sm"
            >
              Voltar ao Cadastro
            </button>
          </div>
        ) : (
          /* MODO LOGIN OU CADASTRO */
          <div className="mt-4">
            
            {/* BOTÃO OFICIAL GOOGLE SIGN-IN */}
            <div className="mb-4">
              <p className="text-[11px] text-nc-sec font-medium text-center mb-2">
                Entre com o Google ou com seu e-mail
              </p>
              <div ref={googleBtnRef} className="flex justify-center w-full min-h-[44px]"></div>
            </div>

            <div className="relative my-4 text-center">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-nc-filete"></div>
              </div>
              <span className="relative bg-nc-branco px-3 text-[10px] text-nc-sec font-semibold uppercase tracking-wider">
                ou com seu e-mail
              </span>
            </div>

            {/* Seletor de Abas */}
            <div className="flex bg-nc-papel p-1 rounded-xl mb-3 border border-nc-filete/60">
              <button
                type="button"
                onClick={() => handleTrocaModo('login')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition ${
                  modo === 'login' ? 'bg-nc-lima border border-nc-tinta text-nc-tinta font-extrabold' : 'text-nc-sec hover:text-nc-tinta'
                }`}
              >
                Entrar
              </button>
              <button
                type="button"
                onClick={() => handleTrocaModo('cadastro')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition ${
                  modo === 'cadastro' ? 'bg-nc-lima border border-nc-tinta text-nc-tinta font-extrabold' : 'text-nc-sec hover:text-nc-tinta'
                }`}
              >
                Criar conta
              </button>
            </div>

            {/* Mensagens de Sucesso ou Erro */}
            {erro && (
              <div className="mb-3.5 p-2.5 bg-[#f9e2dc] border border-[#e8a598] text-nc-inundacao rounded-xl text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-nc-inundacao" />
                <span>{erro}</span>
              </div>
            )}
            {sucesso && (
              <div className="mb-3.5 p-2.5 bg-[#e6f2e4] border border-[#a9d3ae] text-nc-normal rounded-xl text-xs flex items-center gap-2">
                <CheckCircle className="w-4 h-4 shrink-0 text-nc-normal" />
                <span>{sucesso}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3">
              {modo === 'cadastro' && (
                <div>
                  <label className="text-[11px] font-semibold text-nc-texto block mb-1">
                    Nome Completo
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-nc-sec absolute left-3 top-3" />
                    <input
                      type="text"
                      placeholder="Ex: Carlos Silva"
                      value={nome}
                      onChange={(e) => setNome(e.target.value)}
                      className="w-full text-xs pl-9 pr-3 py-2.5 bg-nc-branco border-[1.5px] border-nc-tinta/40 rounded-xl focus:outline-none focus:border-nc-tinta focus:ring-2 focus:ring-nc-lima"
                      required
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="text-[11px] font-semibold text-nc-texto block mb-1">
                  E-mail
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-nc-sec absolute left-3 top-3" />
                  <input
                    type="email"
                    placeholder="seu.email@exemplo.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full text-xs pl-9 pr-3 py-2.5 bg-nc-branco border-[1.5px] border-nc-tinta/40 rounded-xl focus:outline-none focus:border-nc-tinta focus:ring-2 focus:ring-nc-lima"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-nc-texto block mb-1">
                  Senha {modo === 'cadastro' && <span className="text-nc-sec font-normal">(mínimo 8 caracteres)</span>}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-nc-sec absolute left-3 top-3" />
                  <input
                    type="password"
                    placeholder="Sua senha"
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    className="w-full text-xs pl-9 pr-3 py-2.5 bg-nc-branco border-[1.5px] border-nc-tinta/40 rounded-xl focus:outline-none focus:border-nc-tinta focus:ring-2 focus:ring-nc-lima"
                    required
                  />
                </div>
              </div>

              {modo === 'cadastro' && (
                <div>
                  <label className="text-[11px] font-semibold text-nc-texto block mb-1">
                    Telefone de contato <span className="text-nc-sec font-normal">(Opcional)</span>
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-nc-sec absolute left-3 top-3" />
                    <input
                      type="tel"
                      placeholder="(51) 99999-9999"
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value)}
                      className="w-full text-xs pl-9 pr-3 py-2.5 bg-nc-branco border-[1.5px] border-nc-tinta/40 rounded-xl focus:outline-none focus:border-nc-tinta focus:ring-2 focus:ring-nc-lima"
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
                      className="mt-0.5 rounded accent-[#0b7a6b] focus:ring-nc-latao w-4 h-4 cursor-pointer"
                    />
                    <span className="text-[11px] text-nc-texto leading-tight">
                      Li e concordo com o uso dos meus dados para alertas e rotas de segurança conforme a{' '}
                      <button
                        type="button"
                        onClick={() => setModo('termos')}
                        className="text-nc-rio underline font-semibold hover:text-nc-rio"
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
                className="nc-btn-primario w-full mt-2 disabled:opacity-60 py-3 text-sm flex items-center justify-center gap-2"
              >
                {carregando ? (
                  <span>Processando...</span>
                ) : modo === 'login' ? (
                  <>
                    <span>Entrar com e-mail</span>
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

            <div className="mt-4 pt-3 border-t border-nc-papel flex items-center justify-between text-[11px] text-nc-sec">
              <span className="flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-nc-normal" />
                Dados protegidos por criptografia
              </span>
              <button
                type="button"
                onClick={() => setModo('termos')}
                className="text-nc-sec hover:text-nc-texto hover:underline"
              >
                Termos e LGPD
              </button>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
