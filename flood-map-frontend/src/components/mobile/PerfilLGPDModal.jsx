import React, { useState, useEffect } from 'react';
import { User, Home, Shield, LogOut, Trash2, X, MapPin, Bell, Plus, Check, Search, Loader2 } from '../icons';
import { API_BASE } from '../../services/config';
import { buscarDestinosCalibrados } from '../../services/locaisLajeado';
import { trackDemografia } from '../../services/telemetryTracker';
import { limparSessaoLocal } from '../../services/sessao';

export default function PerfilLGPDModal({
  isOpen,
  onClose,
  usuario,
  onLogout,
  onUsuarioAtualizado,
  onAbrirConfigCasa,
  cotaAtual = null,
  onAbrirPolitica,
  onAbrirSobre,
  onAbrirTermos,
  onAbrirAnalytics,
  onAtivarModoTeste,
  onSelecionarNoMapa,
  pontoSelecionadoMapa = null,
  onConsumirPontoMapa
}) {
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const [erro, setErro] = useState('');

  const [faixaEtaria, setFaixaEtaria] = useState(usuario?.faixaEtaria || '');
  const [genero, setGenero] = useState(usuario?.genero || '');
  const [salvandoDemo, setSalvandoDemo] = useState(false);
  const [demoSalvaMsg, setDemoSalvaMsg] = useState(false);


  // Lugares salvos moram no servidor (perfil do ID), nunca só no
  // aparelho — era assim que pontos se perdiam (caso 2026-12-15).
  const salvarPerfilServidor = async (campos) => {
    try {
      const token = localStorage.getItem('sentinela_token');
      const resp = await fetch(`${API_BASE}/api/v1/perfil/salvar/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Token ${token || ''}` },
        body: JSON.stringify(campos),
      });
      return resp.ok;
    } catch (_) {
      return false;
    }
  };

  const handleSalvarDemografia = () => {
    setSalvandoDemo(true);
    const usuarioAtualizado = {
      ...usuario,
      faixaEtaria,
      genero
    };
    localStorage.setItem('usuario_sentinela', JSON.stringify(usuarioAtualizado));
    if (onUsuarioAtualizado) onUsuarioAtualizado(usuarioAtualizado);
    salvarPerfilServidor({ faixaEtaria, genero });

    // Envia evento anônimo demográfico para telemetria estruturada e com flush imediato
    try {
      trackDemografia(faixaEtaria, genero);
    } catch (_) {}

    setTimeout(() => {
      setSalvandoDemo(false);
      setDemoSalvaMsg(true);
      setTimeout(() => setDemoSalvaMsg(false), 2500);
    }, 400);
  };
  // Novo Ponto de Interesse
  const [adicionandoPonto, setAdicionandoPonto] = useState(false);
  const [novoCep, setNovoCep] = useState('');
  const [novaCidade, setNovaCidade] = useState('');
  const [buscandoCepPonto, setBuscandoCepPonto] = useState(false);
  const [novoNome, setNovoNome] = useState('');
  const [novoEndereco, setNovoEndereco] = useState('');
  const [novaCota, setNovaCota] = useState('');
  const [novasCoords, setNovasCoords] = useState(null);
  const [sugestoesPonto, setSugestoesPonto] = useState([]);
  const [origemMapa, setOrigemMapa] = useState(null);
  const [salvandoPonto, setSalvandoPonto] = useState(false);
  const [erroPonto, setErroPonto] = useState('');

  // Ponto tocado no mapa: preenche endereço/cota/coordenada e abre o
  // formulário para a pessoa dar nome e conferir antes de salvar.
  useEffect(() => {
    if (!pontoSelecionadoMapa) return;
    setAdicionandoPonto(true);
    setNovoEndereco(pontoSelecionadoMapa.endereco || '');
    setNovoNome((atual) => atual || pontoSelecionadoMapa.nomeSugerido || '');
    setNovaCota(pontoSelecionadoMapa.cota !== null && pontoSelecionadoMapa.cota !== undefined
      ? Number(pontoSelecionadoMapa.cota).toFixed(1)
      : '');
    setNovasCoords(pontoSelecionadoMapa.coords || null);
    setNovoCep('');
    setSugestoesPonto([]);
    setErroPonto('');
    setOrigemMapa(pontoSelecionadoMapa);
    if (onConsumirPontoMapa) onConsumirPontoMapa();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pontoSelecionadoMapa]);

  const handleBuscarCepPonto = async (cepDigitado) => {
    setNovoCep(cepDigitado);
    setNovasCoords(null);
    setNovaCota('');
    setNovaCidade('');
    const cepLimpo = (cepDigitado || '').replace(/\D/g, '');
    if (cepLimpo.length === 8) {
      setBuscandoCepPonto(true);
      try {
        const resp = await fetch(`https://viacep.com.br/ws/${cepLimpo}/json/`);
        if (resp.ok) {
          const data = await resp.json();
          if (!data.erro) {
            if (data.localidade) setNovaCidade(data.localidade);
            const end = data.logradouro ? `${data.logradouro}${data.bairro ? ` - ${data.bairro}` : ''}` : '';
            if (end) {
              setNovoEndereco(end);
              if (!novoNome) {
                setNovoNome(data.logradouro);
              }
              // Coordenada/cota só de resultado da cidade do CEP: logradouro
              // homônimo de Lajeado não empresta ponto nem cota a Teutônia.
              const termo = [data.logradouro, data.bairro, data.localidade].filter(Boolean).join(', ');
              const res = await buscarDestinosCalibrados(termo);
              const norm = (t) => (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
              const compativel = (res || []).find((r) => r.coords &&
                (!r.cidade || norm(r.cidade) === norm(data.localidade)));
              if (compativel) {
                setNovasCoords(compativel.coords);
                if (compativel.cota) setNovaCota(compativel.cota.toFixed(1));
              }
            }
          }
        }
      } catch (e) {
        console.warn('Erro ao consultar CEP para ponto:', e);
      } finally {
        setBuscandoCepPonto(false);
      }
    }
  };

  const handleBuscarSugestoesPonto = async (termo) => {
    setNovoEndereco(termo);
    if (!termo || termo.trim().length < 2) {
      setSugestoesPonto([]);
      return;
    }
    const res = await buscarDestinosCalibrados(termo);
    setSugestoesPonto(res || []);
  };

  const handleSelecionarSugestaoPonto = (s) => {
    setNovoEndereco(`${s.nome} (${s.detalhe})`);
    if (!novoNome) {
      setNovoNome(s.nome.split('-')[0].trim());
    }
    if (s.cota) {
      setNovaCota(s.cota.toFixed(1));
    } else {
      setNovaCota('');
    }
    if (s.coords) {
      setNovasCoords(s.coords);
    }
    setSugestoesPonto([]);
  };

  if (!isOpen || !usuario) return null;

  const pontos = usuario.pontosInteresse || [];

  const handleSalvarPonto = async () => {
    const enderecoFormatado = novoEndereco.trim();
    if (!enderecoFormatado) return;

    let coordsFinais = novasCoords;
    let cotaCalculada = parseFloat(novaCota);

    // Se o usuário digitou livremente sem clicar na lista suspensa
    if ((!coordsFinais || isNaN(cotaCalculada)) && enderecoFormatado) {
      try {
        const termo = novaCidade && !enderecoFormatado.toLowerCase().includes(novaCidade.toLowerCase())
          ? `${enderecoFormatado}, ${novaCidade}` : enderecoFormatado;
        const busca = await buscarDestinosCalibrados(termo);
        const norm = (t) => (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        const primeiro = (busca || []).find((r) => r.coords &&
          (!novaCidade || !r.cidade || norm(r.cidade) === norm(novaCidade)));
        if (primeiro) {
          if (!coordsFinais) coordsFinais = primeiro.coords;
          if (isNaN(cotaCalculada) && primeiro.cota) cotaCalculada = primeiro.cota;
        }
      } catch (_) {}
    }

    const cotaFinal = !isNaN(cotaCalculada) && cotaCalculada > 0 ? cotaCalculada : null;
    const nomeFinal = novoNome.trim() || enderecoFormatado.split(',')[0].trim();

    const pontoObj = {
      id: Date.now(),
      nome: nomeFinal,
      endereco: enderecoFormatado,
      cep: novoCep ? novoCep.replace(/\D/g, '') : null,
      cidade: novaCidade || null,
      cota: cotaFinal,
      coords: coordsFinais || null,
    };
    const novosPontos = [...pontos, pontoObj];

    // Servidor manda: só fecha e mostra como salvo com confirmação.
    // Sem confirmação, o formulário fica aberto para tentar de novo —
    // lugar salvo só no aparelho já se perdeu uma vez (2026-12-15).
    setSalvandoPonto(true);
    setErroPonto('');
    const salvou = await salvarPerfilServidor({ pontosInteresse: novosPontos });
    setSalvandoPonto(false);
    if (!salvou) {
      setErroPonto('Não foi possível salvar no servidor agora. Confira a conexão e toque em Salvar Local de novo.');
      return;
    }

    const usuarioAtualizado = {
      ...usuario,
      pontosInteresse: novosPontos,
    };
    localStorage.setItem('usuario_sentinela', JSON.stringify(usuarioAtualizado));
    if (onUsuarioAtualizado) onUsuarioAtualizado(usuarioAtualizado);

    setNovoNome('');
    setNovoEndereco('');
    setNovoCep('');
    setNovaCidade('');
    setNovaCota('');
    setNovasCoords(null);
    setSugestoesPonto([]);
    setOrigemMapa(null);
    setAdicionandoPonto(false);
  };

  const handleRemoverPonto = (id) => {
    const novosPontos = pontos.filter(p => p.id !== id);
    const usuarioAtualizado = {
      ...usuario,
      pontosInteresse: novosPontos,
    };

    localStorage.setItem('usuario_sentinela', JSON.stringify(usuarioAtualizado));
    if (onUsuarioAtualizado) onUsuarioAtualizado(usuarioAtualizado);
    salvarPerfilServidor({ pontosInteresse: novosPontos });
  };

  const handleExcluirConta = async () => {
    setExcluindo(true);
    setErro('');
    try {
      const token = localStorage.getItem('sentinela_token');
      const resp = await fetch(`${API_BASE}/api/v1/auth/excluir-conta/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': token ? `Token ${token}` : '',
        },
      });
      if (!resp.ok) {
        throw new Error('Não foi possível excluir agora. Entre de novo na conta e tente outra vez.');
      }

      limparSessaoLocal(undefined, { apagarResiduo: true }); // exclusão apaga tudo
      if (onLogout) onLogout();
      onClose();
    } catch (err) {
      setErro(err.message || 'Erro ao processar exclusão dos dados.');
    } finally {
      setExcluindo(false);
    }
  };

  return (
    <div style={{ zIndex: 3500 }} className="fixed inset-0 bg-nc-tinta/60 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div className="nc-folha w-full sm:max-w-md p-6 max-h-[90vh] overflow-y-auto">
        
        {/* Header */}
        <div className="flex justify-between items-center pb-3 border-b border-nc-papel">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-nc-lima text-nc-tinta flex items-center justify-center font-extrabold text-sm border-[1.5px] border-nc-tinta shadow-[2px_2px_0_rgba(4,48,63,.9)]">
              {usuario.nome ? usuario.nome.charAt(0).toUpperCase() : 'U'}
            </div>
            <div>
              <h3 className="font-extrabold tracking-tight text-nc-tinta text-lg leading-tight">
                {usuario.nome || 'Meu Perfil'}
              </h3>
              <p className="text-[11px] text-nc-sec font-mono">{usuario.email}</p>
            </div>
          </div>
          <button onClick={onClose} className="text-nc-sec hover:text-nc-texto p-1.5 rounded-full hover:bg-nc-papel transition">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Informações da Casa Monitorada */}
        <div className="mt-4 space-y-3">
          <div className="p-3.5 bg-nc-papel/70 border border-nc-filete/80 rounded-2xl">
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-2 text-nc-tinta font-semibold text-xs">
                <Home className="w-4 h-4 text-nc-texto" />
                <span>Residência Principal</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (onAbrirConfigCasa) {
                    onAbrirConfigCasa();
                    onClose();
                  }
                }}
                className="text-[11px] font-semibold text-nc-texto hover:text-nc-tinta bg-nc-branco hover:bg-nc-papel border border-nc-filete px-2.5 py-1 rounded-lg transition shadow-xs"
              >
                {usuario.residencia || usuario.endereco ? "Alterar" : "+ Cadastrar"}
              </button>
            </div>
            {usuario.residencia || usuario.endereco ? (
              <div className="text-[11px] text-nc-texto space-y-1.5">
                <p className="font-semibold text-nc-tinta text-xs">
                  {usuario.residencia?.endereco || usuario.endereco}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {(() => {
                    const cotaCasa = usuario.residencia?.cota ?? usuario.cota_terreno ?? null;
                    if (cotaCasa === null || !Number.isFinite(Number(cotaCasa))) {
                      return <span className="bg-nc-branco text-nc-texto px-2.5 py-0.5 rounded-md font-medium border border-nc-filete">Altitude: <strong>sem dado</strong></span>;
                    }
                    const margem = cotaAtual === null || cotaAtual === undefined ? null : Number(cotaCasa) - cotaAtual;
                    return (<>
                      <span className="bg-nc-branco text-nc-texto px-2.5 py-0.5 rounded-md font-medium border border-nc-filete">
                        Altitude estimada: <strong>{Number(cotaCasa).toFixed(1).replace(".", ",")}m</strong>
                      </span>
                      {margem !== null && (
                        <span className={`px-2.5 py-0.5 rounded-md font-medium ${margem > 2.0 ? 'bg-[#e6f2e4] text-nc-normal border border-[#a9d3ae]/80' : margem > 0 ? 'bg-[#f7ead2] text-nc-atencao border border-nc-latao/80' : 'bg-[#f9e2dc] text-nc-inundacao border border-[#e8a598]/80'}`}>
                          {margem > 0 ? `Folga estimada de +${margem.toFixed(1).replace(".", ",")} m (±1,0 m)` : `Atenção (${Math.abs(margem).toFixed(1).replace(".", ",")}m abaixo do nível)`}
                        </span>
                      )}
                    </>);
                  })()}
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-nc-sec">
                Nenhum endereço salvo. Clique em <strong>+ Cadastrar</strong> para comparar sua residência com a cota do rio. Com os alertas ativados, este aparelho é avisado quando o rio mudar de situação.
              </p>
            )}
          </div>

          {/* Outros Pontos de Interesse Monitorados */}
          <div className="p-3.5 bg-nc-papel/70 border border-nc-filete/80 rounded-2xl space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-nc-tinta font-semibold text-xs">
                <MapPin className="w-4 h-4 text-nc-texto" />
                <span>Outros lugares salvos ({pontos.length})</span>
              </div>
              <button
                type="button"
                onClick={() => setAdicionandoPonto(!adicionandoPonto)}
                className="text-[11px] font-semibold text-nc-tinta hover:text-nc-tinta bg-nc-branco hover:bg-nc-papel border border-nc-filete px-2.5 py-1 rounded-lg transition shadow-xs flex items-center gap-1"
              >
                <Plus size={12} />
                <span>Adicionar</span>
              </button>
            </div>

            {adicionandoPonto && (
              <div className="p-3 bg-nc-branco border border-nc-filete rounded-xl space-y-2.5 text-xs shadow-xs animate-in fade-in">
                {onSelecionarNoMapa && (
                  <button
                    type="button"
                    onClick={onSelecionarNoMapa}
                    className="w-full bg-nc-lima hover:bg-nc-lima border-[1.5px] border-nc-tinta text-nc-tinta font-bold py-2.5 rounded-xl text-xs active:scale-[0.99] transition shadow-[2px_2px_0_rgba(4,48,63,.9)] flex items-center justify-center gap-1.5"
                  >
                    <MapPin size={14} />
                    <span>Selecionar no mapa</span>
                  </button>
                )}
                {origemMapa && (
                  <p className="text-[11px] text-nc-texto bg-nc-papel border border-nc-filete rounded-xl px-2.5 py-2 leading-snug">
                    Ponto marcado no mapa
                    {origemMapa.rua ? <> perto de <strong>{origemMapa.rua}</strong></> : null}.
                    {' '}{origemMapa.semDadoCota
                      ? 'Sem dado de cota neste ponto — trate como incerto.'
                      : <>Cota estimada de <strong>{Number(origemMapa.cota).toFixed(1).replace('.', ',')} m (±1,0 m)</strong>.</>}
                    {' '}Confira, dê um nome e salve.
                  </p>
                )}
                {/* Campo CEP opcional */}
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="text-[11px] font-medium text-nc-texto">Buscar por CEP (Opcional)</label>
                    {buscandoCepPonto && (
                      <span className="text-[10px] text-nc-sec flex items-center gap-1">
                        <Loader2 className="w-3 h-3 animate-spin" /> Buscando...
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    maxLength={9}
                    placeholder="Ex: 95913-518"
                    value={novoCep}
                    onChange={(e) => handleBuscarCepPonto(e.target.value)}
                    className="w-full bg-nc-papel border border-nc-filete rounded-xl px-2.5 py-1.5 text-xs text-nc-tinta outline-none focus:border-nc-tinta focus:ring-2 focus:ring-nc-lima focus:bg-nc-branco transition"
                  />
                </div>

                <div className="relative">
                  <label className="text-[11px] font-medium text-nc-texto block mb-1">Local / Rua / Referência</label>
                  <input
                    type="text"
                    placeholder="Digite ex: Univates, Bento Gonçalves, CEAT, HBB..."
                    value={novoEndereco}
                    onChange={(e) => handleBuscarSugestoesPonto(e.target.value)}
                    className="w-full bg-nc-papel border border-nc-filete rounded-xl px-2.5 py-1.5 text-xs text-nc-tinta outline-none focus:border-nc-tinta focus:ring-2 focus:ring-nc-lima focus:bg-nc-branco transition"
                  />

                  {/* Sugestões Automáticas em Tempo Real */}
                  {sugestoesPonto.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 bg-nc-branco border border-nc-filete rounded-xl shadow-[4px_4px_0_rgba(4,48,63,.45)] z-50 divide-y divide-nc-papel max-h-48 overflow-y-auto">
                      <div className="p-2 bg-nc-papel flex items-center justify-between text-[10px] text-nc-sec font-medium border-b border-nc-papel">
                        <span>Locais calibrados encontrados</span>
                        <button
                          type="button"
                          onClick={() => setSugestoesPonto([])}
                          className="text-nc-sec hover:text-nc-texto px-1 font-semibold"
                        >
                          Fechar
                        </button>
                      </div>
                      {sugestoesPonto.map((s, idx) => (
                        <div
                          key={idx}
                          onClick={() => handleSelecionarSugestaoPonto(s)}
                          className="text-xs p-2.5 hover:bg-nc-papel cursor-pointer flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-nc-tinta truncate">{s.nome}</p>
                            <p className="text-[10px] text-nc-sec truncate">{s.detalhe}</p>
                          </div>
                          {s.cota && (
                            <span className="text-[10px] bg-nc-papel text-nc-texto font-medium px-2 py-0.5 rounded border border-nc-filete">
                              {s.cota.toFixed(1)}m
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label className="text-[11px] font-medium text-nc-texto block mb-1">Nome / Identificador</label>
                  <input
                    type="text"
                    placeholder="Ex: Trabalho, Escola, Comércio..."
                    value={novoNome}
                    onChange={(e) => setNovoNome(e.target.value)}
                    className="w-full bg-nc-papel border border-nc-filete rounded-xl px-2.5 py-1.5 text-xs text-nc-tinta outline-none focus:border-nc-tinta focus:ring-2 focus:ring-nc-lima focus:bg-nc-branco transition"
                  />
                </div>

                <div className="flex gap-2 items-center">
                  <div className="flex-1">
                    <label className="text-[11px] font-medium text-nc-texto block mb-1">Cota Altimétrica (metros)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={novaCota}
                      onChange={(e) => setNovaCota(e.target.value)}
                      className="w-full bg-nc-papel border border-nc-filete rounded-xl px-2.5 py-1.5 text-xs font-semibold text-nc-tinta outline-none focus:border-nc-tinta focus:ring-2 focus:ring-nc-lima focus:bg-nc-branco transition"
                    />
                  </div>
                  {novasCoords && (
                    <div className="flex items-center gap-1 text-[11px] text-nc-normal font-medium pt-5">
                      <Check size={13} className="text-nc-normal" />
                      <span>Posicionado</span>
                    </div>
                  )}
                </div>

                {erroPonto && (
                  <p className="text-[11px] font-medium text-nc-inundacao bg-[#f9e2dc] border border-[#e8a598] rounded-xl px-2.5 py-2 leading-snug">
                    {erroPonto}
                  </p>
                )}
                <div className="flex gap-2 pt-1.5">
                  <button
                    onClick={() => {
                      setAdicionandoPonto(false);
                      setSugestoesPonto([]);
                      setOrigemMapa(null);
                      setErroPonto('');
                    }}
                    className="flex-1 bg-nc-branco hover:bg-nc-papel border border-nc-filete text-nc-texto font-medium py-2 rounded-xl text-xs transition"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={handleSalvarPonto}
                    disabled={salvandoPonto}
                    className="flex-1 bg-nc-tinta hover:bg-nc-tinta disabled:opacity-60 text-nc-branco font-semibold py-2 rounded-xl text-xs active:scale-95 transition shadow-sm"
                  >
                    {salvandoPonto ? 'Salvando…' : 'Salvar Local'}
                  </button>
                </div>
              </div>
            )}

            {pontos.length === 0 && !adicionandoPonto && (
              <p className="text-[11px] text-nc-sec">
                Nenhum ponto adicional cadastrado. Adicione seu trabalho ou escola para acompanhar cotas e rotas de segurança.
              </p>
            )}

            {pontos.map((p) => {
              const temCota = p.cota !== null && p.cota !== undefined && Number.isFinite(Number(p.cota));
              const margem = temCota && cotaAtual !== null && cotaAtual !== undefined
                ? Number(p.cota) - cotaAtual
                : null;
              const isLivre = margem !== null && margem > 0;
              return (
                <div key={p.id} className="p-2.5 bg-nc-branco border border-nc-filete/90 rounded-xl flex items-center justify-between text-xs shadow-xs">
                  <div className="min-w-0 pr-2">
                    <p className="font-semibold text-nc-tinta truncate">{p.nome}</p>
                    <p className="text-[11px] text-nc-sec truncate">{p.endereco} • {temCota ? `Cota: ${Number(p.cota).toFixed(1).replace('.', ',')}m` : 'Cota: sem dado'}</p>
                    {margem !== null && (
                      <p className="text-[11px] font-medium mt-0.5">
                        <span className={isLivre ? "text-nc-normal" : "text-nc-inundacao"}>
                          {isLivre ? `+${margem.toFixed(1)}m livres` : `Submerso por ${Math.abs(margem).toFixed(1)}m`}
                        </span>
                      </p>
                    )}
                  </div>
                  <button
                    onClick={() => handleRemoverPonto(p.id)}
                    className="text-nc-sec hover:text-nc-inundacao p-1.5 rounded-lg hover:bg-[#f9e2dc] transition"
                    title="Remover ponto"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Seção Opcional de Perfil Demográfico para Prevenção */}
          <div className="p-3.5 bg-nc-papel/70 border border-nc-filete/80 rounded-2xl space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-semibold text-nc-tinta flex items-center gap-1.5">
                  <User size={13} className="text-nc-sec" />
                  <span>Perfil Demográfico (Opcional)</span>
                </h4>
                <p className="text-[11px] text-nc-sec">
                  Estatísticas anônimas para planejamento de evacuação e defesa civil no Vale do Taquari.
                </p>
              </div>
              {demoSalvaMsg && (
                <span className="text-[10px] font-semibold text-nc-normal bg-[#e6f2e4] px-2 py-0.5 rounded-lg border border-[#a9d3ae]">
                  Salvo
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="text-[11px] font-medium text-nc-texto block mb-1">Faixa Etária</label>
                <select
                  value={faixaEtaria}
                  onChange={(e) => setFaixaEtaria(e.target.value)}
                  className="w-full bg-nc-branco border border-nc-filete rounded-xl px-2.5 py-1.5 text-xs text-nc-texto outline-none focus:border-nc-sec focus:ring-1 focus:ring-nc-filete"
                >
                  <option value="">Prefiro não informar</option>
                  <option value="18-24">18 a 24 anos</option>
                  <option value="25-34">25 a 34 anos</option>
                  <option value="35-49">35 a 49 anos</option>
                  <option value="50-64">50 a 64 anos</option>
                  <option value="65+">65 anos ou mais</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-medium text-nc-texto block mb-1">Gênero</label>
                <select
                  value={genero}
                  onChange={(e) => setGenero(e.target.value)}
                  className="w-full bg-nc-branco border border-nc-filete rounded-xl px-2.5 py-1.5 text-xs text-nc-texto outline-none focus:border-nc-sec focus:ring-1 focus:ring-nc-filete"
                >
                  <option value="">Prefiro não informar</option>
                  <option value="Feminino">Feminino</option>
                  <option value="Masculino">Masculino</option>
                  <option value="Outro">Outro</option>
                </select>
              </div>
            </div>

            {(faixaEtaria !== (usuario?.faixaEtaria || '') || genero !== (usuario?.genero || '')) && (
              <button
                type="button"
                onClick={handleSalvarDemografia}
                disabled={salvandoDemo}
                className="w-full mt-1 bg-nc-tinta hover:bg-nc-tinta active:scale-95 text-nc-branco font-semibold py-1.5 rounded-xl text-xs transition flex items-center justify-center gap-1 shadow-sm"
              >
                {salvandoDemo ? 'Salvando...' : 'Salvar Informações'}
              </button>
            )}
          </div>

          {/* Dados LGPD */}
          <div className="p-3 bg-nc-papel border border-nc-filete/80 rounded-2xl text-[11px] text-nc-texto">
            <div className="flex items-center gap-1.5 font-semibold text-nc-tinta mb-1">
              <Shield className="w-3.5 h-3.5 text-nc-texto" />
              <span>Conformidade LGPD Ativa</span>
            </div>
            <p className="text-[11px] text-nc-sec leading-relaxed">
              Seus dados de geolocalização e contato são utilizados unicamente para os alertas hidrológicos do Rio Taquari.
            </p>
          </div>

          {erro && (
            <div className="p-2.5 bg-[#f9e2dc] border border-[#e8a598] text-nc-inundacao rounded-xl text-xs font-medium">
              {erro}
            </div>
          )}

          {/* Links Institucionais e LGPD */}
          <div className="pt-2 border-t border-nc-papel flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-nc-sec">
            <button
              onClick={() => {
                onClose();
                if (onAbrirSobre) onAbrirSobre();
              }}
              className="hover:text-nc-tinta transition"
            >
              Sobre o Na Cota
            </button>
            <span>•</span>
            <button
              onClick={() => {
                onClose();
                if (onAbrirPolitica) onAbrirPolitica();
              }}
              className="hover:text-nc-tinta transition"
            >
              Política de Privacidade
            </button>
            <span>•</span>
            <button
              onClick={() => {
                onClose();
                if (onAbrirTermos) onAbrirTermos();
              }}
              className="hover:text-nc-tinta transition"
            >
              Termos de Uso
            </button>
            {onAtivarModoTeste && (
              <>
                <span>•</span>
                <button
                  onClick={() => {
                    onClose();
                    onAtivarModoTeste();
                  }}
                  className="hover:text-nc-tinta font-semibold text-nc-texto transition"
                >
                  Modo Teste / Simulação
                </button>
              </>
            )}
          </div>

          {/* Ações */}
          <div className="pt-2 space-y-2">
            <button
              onClick={() => {
                limparSessaoLocal(); // token+cache; resíduo preservado p/ resgate no relogin
                if (onLogout) onLogout();
                onClose();
              }}
              className="w-full bg-nc-papel hover:bg-nc-filete text-nc-tinta font-semibold py-2.5 rounded-xl text-xs transition flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4 text-nc-texto" />
              <span>Sair da Conta</span>
            </button>

            {!confirmandoExclusao ? (
              <button
                onClick={() => setConfirmandoExclusao(true)}
                className="w-full text-nc-sec hover:text-nc-inundacao hover:bg-[#f9e2dc] font-medium py-2 rounded-xl text-xs transition flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Excluir Meus Dados (Direito LGPD Art. 18)</span>
              </button>
            ) : (
              <div className="p-3 bg-[#f9e2dc] border border-[#e8a598] rounded-xl space-y-2 animate-in fade-in">
                <p className="text-[11px] text-nc-inundacao font-medium text-center">
                  Tem certeza? Todos os seus dados e lugares salvos serão apagados permanentemente.
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => setConfirmandoExclusao(false)}
                    className="flex-1 bg-nc-branco border border-nc-filete text-nc-texto py-1.5 rounded-lg text-xs font-semibold"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={handleExcluirConta}
                    disabled={excluindo}
                    className="flex-1 bg-nc-inundacao hover:bg-nc-inundacao text-nc-branco py-1.5 rounded-lg text-xs font-semibold"
                  >
                    {excluindo ? 'Excluindo...' : 'Sim, Excluir Tudo'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
