import React, { useState, useEffect } from 'react';
import { 
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, 
  PieChart, Pie, Cell, CartesianGrid 
} from 'recharts';
import { 
  Activity, Users, Smartphone, ArrowLeft, RefreshCw, 
  ShieldCheck, Gauge, Layers, Lock, KeyRound, AlertCircle
} from 'lucide-react';

const COLORS = ['#2563eb', '#06b6d4', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899'];
const ADMIN_STORAGE_KEY = 'fw_adm_token_session';

export default function AnalyticsDashboard({ onVoltar }) {
  const [autenticado, setAutenticado] = useState(false);
  const [senhaInput, setSenhaInput] = useState('');
  const [erroLogin, setErroLogin] = useState('');
  const [loadingLogin, setLoadingLogin] = useState(false);

  const [loading, setLoading] = useState(false);
  const [metricas, setMetricas] = useState(null);
  const [erro, setErro] = useState(null);
  const [abaAtiva, setAbaAtiva] = useState('visao_geral'); // visao_geral | simulacoes | eventos

  // Verifica se já estava logado na sessão do navegador
  useEffect(() => {
    const tokenSalvo = sessionStorage.getItem(ADMIN_STORAGE_KEY);
    if (tokenSalvo) {
      setAutenticado(true);
      carregarMetricas(tokenSalvo);
    }
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!senhaInput.trim()) return;
    setLoadingLogin(true);
    setErroLogin('');

    try {
      const resp = await fetch('/api/telemetria', {
        headers: {
          'Authorization': `Bearer ${senhaInput.trim()}`
        }
      });

      if (resp.status === 401) {
        throw new Error('Senha de administrador incorreta.');
      }

      if (!resp.ok) {
        throw new Error('Erro ao autenticar. Tente novamente.');
      }

      const data = await resp.json();
      sessionStorage.setItem(ADMIN_STORAGE_KEY, senhaInput.trim());
      setAutenticado(true);
      setMetricas(data);
    } catch (err) {
      setErroLogin(err.message);
    } finally {
      setLoadingLogin(false);
    }
  };

  const carregarMetricas = async (customToken) => {
    const token = customToken || sessionStorage.getItem(ADMIN_STORAGE_KEY);
    if (!token) return;

    setLoading(true);
    setErro(null);
    try {
      const resp = await fetch('/api/telemetria', {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      if (resp.status === 401) {
        sessionStorage.removeItem(ADMIN_STORAGE_KEY);
        setAutenticado(false);
        throw new Error('Sessão expirada. Digite a senha novamente.');
      }
      if (!resp.ok) throw new Error('Não foi possível carregar as métricas.');
      const data = await resp.json();
      setMetricas(data);
    } catch (e) {
      setErro(e.message);
    } finally {
      setLoading(false);
    }
  };

  // Se não estiver autenticado, exibe a tela de bloqueio com chave secreta
  if (!autenticado) {
    return (
      <div 
        className="min-h-screen w-full bg-nc-tinta text-nc-papel flex flex-col items-center justify-center p-4 selection:bg-nc-rio selection:text-nc-branco"
        style={{ touchAction: 'pan-y' }}
      >
        <div className="w-full max-w-sm bg-nc-tinta border border-nc-tinta rounded-3xl p-6 sm:p-8 shadow-[5px_5px_0_rgba(4,48,63,.55)] space-y-6 animate-in fade-in zoom-in-95 duration-200">
          
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-nc-rio/10 border border-nc-rio/20 text-nc-rio flex items-center justify-center mx-auto shadow-inner">
              <Lock className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-bold text-nc-branco tracking-tight">Painel Reservado</h2>
            <p className="text-xs text-nc-sec">
              Digite a chave mestre de administrador para acessar a telemetria e o tráfego do Na Cota.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-[11px] font-semibold text-nc-sec uppercase tracking-wider mb-1.5">
                Senha de Acesso
              </label>
              <div className="relative">
                <input
                  type="password"
                  value={senhaInput}
                  onChange={(e) => setSenhaInput(e.target.value)}
                  placeholder="••••••••••••"
                  autoFocus
                  className="w-full bg-nc-tinta/80 border border-nc-tinta rounded-xl px-4 py-2.5 text-sm text-nc-branco placeholder-nc-texto focus:outline-none focus:border-nc-rio focus:ring-1 focus:ring-nc-rio transition font-mono"
                />
                <KeyRound className="w-4 h-4 text-nc-texto absolute right-3 top-3 pointer-events-none" />
              </div>
            </div>

            {erroLogin && (
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-nc-inundacao/10 border border-nc-inundacao/20 text-nc-inundacao text-xs animate-in fade-in">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{erroLogin}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loadingLogin || !senhaInput}
              className="w-full py-3 bg-nc-rio hover:bg-nc-rio active:scale-95 text-nc-branco font-bold text-xs rounded-xl shadow-lg shadow-nc-rio/20 transition disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
            >
              {loadingLogin ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Desbloquear Painel'}
            </button>
          </form>

          <div className="pt-2 text-center border-t border-nc-tinta/80">
            <button
              onClick={onVoltar}
              className="text-xs text-nc-sec hover:text-nc-filete transition flex items-center gap-1.5 mx-auto cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar ao Na Cota</span>
            </button>
          </div>

        </div>
      </div>
    );
  }

  return (
    <div 
      className="w-full min-h-screen bg-nc-tinta text-nc-papel flex flex-col font-sans selection:bg-nc-rio selection:text-nc-branco"
      style={{ touchAction: 'auto' }}
    >
      
      {/* Barra de Topo do Painel */}
      <header className="bg-nc-tinta/90 backdrop-blur-md border-b border-nc-texto/60 sticky top-0 z-20 px-4 py-3.5">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          
          <div className="flex items-center gap-3">
            <button
              onClick={onVoltar}
              className="p-2 hover:bg-nc-texto rounded-xl transition text-nc-filete hover:text-nc-branco cursor-pointer"
              title="Voltar ao mapa"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold text-nc-branco tracking-tight">
                  Na Cota Analytics & Telemetria
                </h1>
                <span className="text-[10px] font-semibold bg-nc-rio/20 text-nc-rio border border-nc-rio/30 px-2 py-0.5 rounded-full">
                  Admin Restrito
                </span>
              </div>
              <p className="text-xs text-nc-sec">
                Monitoramento de acessos, simulações de cota e adoção de rotas em tempo real
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => carregarMetricas()}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-nc-texto hover:bg-nc-texto active:scale-95 text-xs font-semibold rounded-lg text-nc-filete transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Atualizar</span>
            </button>
            <button
              onClick={() => {
                sessionStorage.removeItem(ADMIN_STORAGE_KEY);
                setAutenticado(false);
              }}
              className="px-2.5 py-1.5 text-xs font-semibold text-nc-sec hover:text-nc-inundacao hover:bg-nc-texto/50 rounded-lg transition cursor-pointer"
              title="Bloquear painel"
            >
              Bloquear
            </button>
          </div>

        </div>
      </header>

      {/* Conteúdo Principal com Rolagem Livre */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 space-y-6">

        {/* Abas */}
        <div className="flex items-center gap-2 border-b border-nc-tinta pb-2 overflow-x-auto">
          <button
            onClick={() => setAbaAtiva('visao_geral')}
            className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition whitespace-nowrap cursor-pointer ${
              abaAtiva === 'visao_geral'
                ? 'bg-nc-rio text-nc-branco shadow-sm'
                : 'text-nc-sec hover:text-nc-filete hover:bg-nc-tinta'
            }`}
          >
            Visão Geral & Dispositivos
          </button>
          <button
            onClick={() => setAbaAtiva('simulacoes')}
            className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition whitespace-nowrap cursor-pointer ${
              abaAtiva === 'simulacoes'
                ? 'bg-nc-rio text-nc-branco shadow-sm'
                : 'text-nc-sec hover:text-nc-filete hover:bg-nc-tinta'
            }`}
          >
            Comportamento & Cotas Simuladas
          </button>
          <button
            onClick={() => setAbaAtiva('eventos')}
            className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition whitespace-nowrap cursor-pointer ${
              abaAtiva === 'eventos'
                ? 'bg-nc-rio text-nc-branco shadow-sm'
                : 'text-nc-sec hover:text-nc-filete hover:bg-nc-tinta'
            }`}
          >
            Feed de Telemetria (Logs)
          </button>
          <button
            onClick={() => setAbaAtiva('demografia')}
            className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition whitespace-nowrap cursor-pointer ${
              abaAtiva === 'demografia'
                ? 'bg-nc-rio text-nc-branco shadow-sm'
                : 'text-nc-sec hover:text-nc-filete hover:bg-nc-tinta'
            }`}
          >
            👥 Perfil & Demografia (Idade/Gênero)
          </button>
        </div>

        {/* Cartões de Indicadores Chave (KPIs) */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
          
          <div className="bg-nc-tinta/90 border border-nc-texto/60 rounded-2xl p-4 flex flex-col justify-between shadow-lg">
            <div className="flex items-center justify-between text-nc-sec">
              <span className="text-xs font-medium">Eventos Rastreados</span>
              <Activity className="w-4 h-4 text-nc-rio" />
            </div>
            <div className="mt-2">
              <p className="text-2xl sm:text-3xl font-extrabold text-nc-branco">
                {metricas?.resumo?.totalEventos || '--'}
              </p>
              <p className="text-[11px] text-nc-normal mt-0.5 flex items-center gap-1">
                <span>↑ Em tempo real</span>
              </p>
            </div>
          </div>

          <div className="bg-nc-tinta/90 border border-nc-texto/60 rounded-2xl p-4 flex flex-col justify-between shadow-lg">
            <div className="flex items-center justify-between text-nc-sec">
              <span className="text-xs font-medium">Usuários Estimados</span>
              <Users className="w-4 h-4 text-nc-rio" />
            </div>
            <div className="mt-2">
              <p className="text-2xl sm:text-3xl font-extrabold text-nc-branco">
                {metricas?.resumo?.usuariosEstimados || '--'}
              </p>
              <p className="text-[11px] text-nc-sec mt-0.5">
                Baseado em client_id
              </p>
            </div>
          </div>

          <div className="bg-nc-tinta/90 border border-nc-texto/60 rounded-2xl p-4 flex flex-col justify-between shadow-lg">
            <div className="flex items-center justify-between text-nc-sec">
              <span className="text-xs font-medium">Instalações PWA Ativas</span>
              <Smartphone className="w-4 h-4 text-nc-atencao" />
            </div>
            <div className="mt-2">
              <p className="text-2xl sm:text-3xl font-extrabold text-nc-branco">
                {metricas?.resumo?.pwaInstalados || '--'}
              </p>
              <p className="text-[11px] text-nc-atencao/90 mt-0.5">
                {metricas?.resumo?.taxaPWA || '0%'} do total de acessos
              </p>
            </div>
          </div>

          <div className="bg-nc-tinta/90 border border-nc-texto/60 rounded-2xl p-4 flex flex-col justify-between shadow-lg">
            <div className="flex items-center justify-between text-nc-sec">
              <span className="text-xs font-medium">Conformidade LGPD</span>
              <ShieldCheck className="w-4 h-4 text-nc-normal" />
            </div>
            <div className="mt-2">
              <p className="text-xl sm:text-2xl font-extrabold text-[#a9d3ae]">
                100% Opt-in
              </p>
              <p className="text-[11px] text-nc-sec mt-0.5">
                Banner de cookies ativo
              </p>
            </div>
          </div>

        </div>

        {/* Conteúdo da Aba: Visão Geral */}
        {abaAtiva === 'visao_geral' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            
            {/* Gráfico 1: Acessos por Tela / Página */}
            <div className="bg-nc-tinta/80 border border-nc-texto/60 rounded-2xl p-5 shadow-lg flex flex-col">
              <h3 className="text-sm font-bold text-nc-branco mb-1 flex items-center gap-2">
                <Layers className="w-4 h-4 text-nc-rio" />
                Acessos por Tela e Seção
              </h3>
              <p className="text-xs text-nc-sec mb-4">
                Distribuição de navegação entre o Portal Editorial e o Mapa Interativo
              </p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metricas?.paginas || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" vertical={false} />
                    <XAxis dataKey="nome" stroke="#94a3b8" fontSize={11} />
                    <YAxis stroke="#94a3b8" fontSize={11} />
                    <Tooltip 
                      contentStyle={{ backgroundColor: '#1e293b', borderColor: '#475569', borderRadius: '8px', color: '#fff' }}
                    />
                    <Bar dataKey="views" fill="#3b82f6" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Gráfico 2: Sistemas Operacionais & Dispositivos */}
            <div className="bg-nc-tinta/80 border border-nc-texto/60 rounded-2xl p-5 shadow-lg flex flex-col">
              <h3 className="text-sm font-bold text-nc-branco mb-1 flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-nc-normal" />
                Distribuição de Dispositivos (OS)
              </h3>
              <p className="text-xs text-nc-sec mb-4">
                Proporção de acessos via Mobile (Android/iOS) vs Desktop (Windows/macOS)
              </p>
              <div className="h-64 w-full flex items-center justify-center">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={metricas?.dispositivos?.filter(d => d.valor > 0) || []}
                      dataKey="valor"
                      nameKey="nome"
                      cx="50%"
                      cy="50%"
                      outerRadius={80}
                      label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                      labelLine={false}
                    >
                      {(metricas?.dispositivos || []).map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip 
                      contentStyle={{ backgroundColor: '#1e293b', borderColor: '#475569', borderRadius: '8px', color: '#fff' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

          </div>
        )}

        {/* Conteúdo da Aba: Simulações & Comportamento */}
        {abaAtiva === 'simulacoes' && (
          <div className="space-y-6">
            <div className="bg-nc-tinta/80 border border-nc-texto/60 rounded-2xl p-5 shadow-lg">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-nc-branco flex items-center gap-2">
                    <Gauge className="w-4 h-4 text-nc-atencao" />
                    Cotas Mais Testadas no Simulador de Enchente
                  </h3>
                  <p className="text-xs text-nc-sec mt-0.5">
                    Revela o nível de preocupação e cenários de cheia que os cidadãos de Lajeado estão prevenindo
                  </p>
                </div>
              </div>

              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metricas?.cotasSimuladas || []} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" horizontal={false} />
                    <XAxis type="number" stroke="#94a3b8" fontSize={11} />
                    <YAxis dataKey="faixa" type="category" stroke="#94a3b8" fontSize={11} width={180} />
                    <Tooltip 
                      contentStyle={{ backgroundColor: '#1e293b', borderColor: '#475569', borderRadius: '8px', color: '#fff' }}
                    />
                    <Bar dataKey="acessos" fill="#f59e0b" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {/* Conteúdo da Aba: Demografia e Perfis */}
        {abaAtiva === 'demografia' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              
              {/* Gráfico 1: Faixas Etárias */}
              <div className="bg-nc-tinta/80 border border-nc-texto/60 rounded-2xl p-5 shadow-lg">
                <h3 className="text-sm sm:text-base font-bold text-nc-branco mb-1 flex items-center gap-2">
                  <span>🎂</span> Distribuição por Faixa Etária
                </h3>
                <p className="text-xs text-nc-sec mb-4">
                  Idades informadas pelos moradores no perfil comunitário e rastreadas via GA4 Signals
                </p>

                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={Object.entries(metricas?.demografia?.faixas || {}).map(([faixa, total]) => ({ faixa, total }))}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" vertical={false} />
                      <XAxis dataKey="faixa" stroke="#94a3b8" fontSize={11} />
                      <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                      <Tooltip
                        contentStyle={{ backgroundColor: '#1e293b', borderColor: '#475569', borderRadius: '8px', color: '#fff' }}
                      />
                      <Bar dataKey="total" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Gráfico 2: Proporção por Gênero */}
              <div className="bg-nc-tinta/80 border border-nc-texto/60 rounded-2xl p-5 shadow-lg">
                <h3 className="text-sm sm:text-base font-bold text-nc-branco mb-1 flex items-center gap-2">
                  <span>⚧️</span> Proporção por Gênero
                </h3>
                <p className="text-xs text-nc-sec mb-4">
                  Público atendido entre moradores e socorristas
                </p>

                <div className="h-64 w-full flex items-center justify-center">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={Object.entries(metricas?.demografia?.genero || {}).map(([nome, valor]) => ({ nome, valor }))}
                        cx="50%"
                        cy="50%"
                        innerRadius={55}
                        outerRadius={85}
                        paddingAngle={4}
                        dataKey="valor"
                        nameKey="nome"
                        label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                      >
                        {Object.entries(metricas?.demografia?.genero || {}).map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip 
                        contentStyle={{ backgroundColor: '#1e293b', borderColor: '#475569', borderRadius: '8px', color: '#fff' }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>

            </div>

            {/* Banner de Integração com Google Analytics 4 */}
            <div className="bg-gradient-to-r from-nc-rio/40 via-nc-rio/30 to-nc-tinta p-5 rounded-2xl border border-nc-rio/30 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div>
                <h4 className="text-sm font-bold text-nc-branco flex items-center gap-2">
                  <span>⚡</span> Google Analytics 4 (GA4 Signals) Ativo
                </h4>
                <p className="text-xs text-nc-filete mt-1 max-w-2xl">
                  A tag de mensuração do Google Analytics está instalada e configurada com <strong>allow_google_signals: true</strong>. Relatórios detalhados com inferência de idade e afinidades de interesse podem ser acessados diretamente em tempo real pelo console do GA4 sem custos.
                </p>
              </div>
              <a
                href="https://analytics.google.com/"
                target="_blank"
                rel="noreferrer"
                className="px-4 py-2 bg-nc-rio hover:bg-nc-rio text-nc-branco font-bold text-xs rounded-xl shadow-md transition whitespace-nowrap active:scale-95"
              >
                Abrir Console GA4 ↗
              </a>
            </div>
          </div>
        )}

        {/* Conteúdo da Aba: Eventos em Tempo Real (Logs) */}
        {abaAtiva === 'eventos' && (
          <div className="bg-nc-tinta/80 border border-nc-texto/60 rounded-2xl p-5 shadow-lg">
            <h3 className="text-sm sm:text-base font-bold text-nc-branco mb-1 flex items-center gap-2">
              <Activity className="w-4 h-4 text-nc-rio" />
              Feed Recente de Telemetria Anônima
            </h3>
            <p className="text-xs text-nc-sec mb-4">
              Últimas interações registradas no frontend com localização aproximada via Vercel Edge
            </p>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-nc-filete">
                <thead className="bg-nc-tinta/60 text-nc-sec uppercase font-semibold text-[10px] tracking-wider border-b border-nc-texto">
                  <tr>
                    <th className="py-2.5 px-3">Horário</th>
                    <th className="py-2.5 px-3">Evento</th>
                    <th className="py-2.5 px-3">Dispositivo / App</th>
                    <th className="py-2.5 px-3">Localização (Edge)</th>
                    <th className="py-2.5 px-3">Detalhes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-nc-tinta font-mono">
                  {(metricas?.ultimosEventos && metricas.ultimosEventos.length > 0) ? (
                    metricas.ultimosEventos.map((evt, idx) => (
                      <tr key={idx} className="hover:bg-nc-texto/30 transition">
                        <td className="py-2 px-3 text-nc-sec">
                          {evt.timestamp ? new Date(evt.timestamp).toLocaleTimeString('pt-BR') : '--'}
                        </td>
                        <td className="py-2 px-3 font-semibold text-nc-rio">
                          {evt.event_type}
                        </td>
                        <td className="py-2 px-3 text-nc-filete">
                          {evt.device?.os || 'Outro'} ({evt.device?.browser || 'Web'})
                          {evt.device?.isPWA && <span className="ml-1.5 text-[10px] bg-nc-normal/20 text-nc-normal px-1 py-0.5 rounded">PWA</span>}
                        </td>
                        <td className="py-2 px-3 text-nc-filete">
                          {evt.geo ? `${evt.geo.city}/${evt.geo.region}` : 'Lajeado/RS'}
                        </td>
                        <td className="py-2 px-3 text-nc-sec truncate max-w-xs">
                          {JSON.stringify(evt.data || {})}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="5" className="py-6 text-center text-nc-sec">
                        Nenhum evento registrado no buffer ainda nesta sessão. Os acessos ao site serão listados aqui.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

      </main>
    </div>
  );
}
