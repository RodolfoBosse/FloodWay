import React, { useState, useEffect, useMemo } from 'react';
import {
  CloudRain, Sun, Cloud, CloudLightning, Wind, Droplets, Calendar,
  X, Clock, Waves, Radio, ExternalLink, Compass, ShieldAlert,
  Moon, CloudSun, CloudMoon, CloudFog, CloudDrizzle, Snowflake, IconeClimaNeutro
} from '../icons';
import { analisarClimaBacia, resumoPonto, horarioDadoBacia } from '../../services/climaBacia';
import {
  descreverCodigoClima, carimboAtualizado, vereditoClima, cenaCeu,
  linhasDeChuva, larguraBarraMm, direcaoVento, rotulosChuvaCard,
  legendaSatelite, textoAtualizacaoSatelite
} from '../../services/climaCeu';

export default function PrevisaoClimaModal({ isOpen, onClose, dadosClima, dadosClimaBacia, nivelRioM }) {
  const [abaAtiva, setAbaAtiva] = useState('geral'); // 'geral' | 'cabeceiras' | 'satelite'
  const [camadaSatelite, setCamadaSatelite] = useState('EXTENT3'); // 'EXTENT3' (Raios GLM) | 'GEOCOLOR'
  const [alertasInmet, setAlertasInmet] = useState([]);
  // Satélite: carregando | ok | erro, com hora real do carregamento.
  const [sateliteEstado, setSateliteEstado] = useState({ status: 'carregando', carregadaEm: null });
  const [sateliteTentativa, setSateliteTentativa] = useState(0);

  // Busca alertas oficiais do INMET para o RS ao abrir o modal
  useEffect(() => {
    if (!isOpen) return;
    let ativo = true;
    const controller = new AbortController();

    fetch('https://radarmeteorologico.com.br/api/v1/alertas?uf=RS', {
      signal: controller.signal
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!ativo || !Array.isArray(data)) return;
        const relevantes = data.filter((alerta) => {
          const texto = JSON.stringify(alerta).toLowerCase();
          return (
            texto.includes('lajeado') ||
            texto.includes('estrela') ||
            texto.includes('taquari') ||
            texto.includes('todo o estado') ||
            texto.includes('encosta')
          );
        });
        setAlertasInmet(relevantes.slice(0, 2));
      })
      .catch(() => {});

    return () => {
      ativo = false;
      controller.abort();
    };
  }, [isOpen]);

  const current = dadosClima?.current || {};
  const daily = dadosClima?.daily || {};
  const hourly = dadosClima?.hourly || {};

  // Próximas 24 horas a partir da hora atual
  const proximas24Horas = useMemo(() => {
    if (!hourly?.time?.length) return [];
    const agoraMs = Date.now() - 3600000; // tolerância de 1h
    const lista = [];
    for (let i = 0; i < hourly.time.length; i++) {
      const tMs = new Date(hourly.time[i]).getTime();
      if (tMs >= agoraMs) {
        lista.push({
          time: hourly.time[i],
          horaLabel: hourly.time[i].slice(11, 16),
          temp: hourly.temperature_2m?.[i],
          chuva: hourly.precipitation?.[i] ?? null,
          prob: hourly.precipitation_probability?.[i] ?? null,
          code: hourly.weather_code?.[i] ?? null,
          isDay: hourly.is_day?.[i] ?? null,
        });
        if (lista.length >= 24) break;
      }
    }
    return lista;
  }, [hourly]);

  // Chuva na bacia em duas seções (onde nasce / o que vem descendo) e
  // selo pela mediana das sub-bacias — lógica em services/climaBacia.js.
  const analiseCabeceiras = useMemo(
    () => analisarClimaBacia(dadosClimaBacia),
    [dadosClimaBacia]
  );
  const estiloSelo = {
    'sem-dado': { cor: 'bg-nc-papel border-nc-filete text-nc-sec', badge: 'bg-nc-sec text-nc-branco' },
    pouca: { cor: 'bg-[#e6f2e4] border-[#a9d3ae] text-nc-normal', badge: 'bg-nc-normal text-nc-branco' },
    prevista: { cor: 'bg-[#f7ead2] border-nc-latao text-nc-atencao', badge: 'bg-nc-atencao text-nc-branco' },
    forte: { cor: 'bg-[#f9e8d8] border-nc-alerta text-nc-alerta', badge: 'bg-nc-alerta text-nc-branco' },
    muita: { cor: 'bg-[#f9e2dc] border-[#e8a598] text-nc-inundacao', badge: 'bg-nc-inundacao text-nc-branco' },
  }[analiseCabeceiras.selo.chave];
  const fmtMm = (v) => (v === null || v === undefined ? 'sem dado' : `${v.toFixed(1).replace('.', ',')} mm`);
  // Barra de mm comparável entre as duas seções (mesma escala) e carimbo
  // do dado da bacia, igual ao da aba Hoje.
  const maiorMmCabeceiras = Math.max(0, ...analiseCabeceiras.secoes.flatMap((secao) =>
    secao.pontos.map((pt) => (typeof pt.prox48h === 'number' ? pt.prox48h : 0))));
  const maiorPontoId = analiseCabeceiras.selo.maior && analiseCabeceiras.selo.maior.prox48h > 0
    ? analiseCabeceiras.selo.maior.id : null;
  const carimboCabeceiras = carimboAtualizado(horarioDadoBacia(dadosClimaBacia));

  // Céu de instrumento + veredito (lógica pura em services/climaCeu.js).
  const temDadoAtual = typeof current.temperature_2m === 'number' || typeof current.weather_code === 'number';
  const descricaoAtual = descreverCodigoClima(current.weather_code, current.is_day);
  const carimbo = carimboAtualizado(current.time);
  const cena = cenaCeu({
    codigo: current.weather_code,
    isDay: current.is_day,
    precipitacaoMm: current.precipitation,
    ventoKmh: current.wind_speed_10m,
    nivelRioM,
    alertaInmetAtivo: alertasInmet.length > 0,
  });
  const veredito = vereditoClima({
    chuvaLocalMm: resumoPonto(dadosClima).prox48h,
    chuvaCabeceirasMm: analiseCabeceiras.selo.mediana48h,
  });
  const vento = direcaoVento(current.wind_direction_10m);
  // Chuva do momento x total previsto do dia: medidas diferentes, rótulos
  // separados no card para não confundir com a lista de 7 dias.
  const chuvaCard = rotulosChuvaCard({
    chuvaAgoraMm: current.precipitation,
    chuvaHojeMm: Array.isArray(daily.precipitation_sum) ? daily.precipitation_sum[0] : null,
  });
  const maiorMm7d = Array.isArray(daily.precipitation_sum)
    ? Math.max(0, ...daily.precipitation_sum.filter((v) => typeof v === 'number'))
    : 0;

  if (!isOpen) return null;

  const ICONES_CLIMA = {
    sol: Sun, lua: Moon, 'nuvem-sol': CloudSun, 'nuvem-lua': CloudMoon,
    nuvem: Cloud, nevoeiro: CloudFog, garoa: CloudDrizzle, chuva: CloudRain,
    neve: Snowflake, tempestade: CloudLightning, neutro: IconeClimaNeutro,
  };
  const getWeatherIcon = (code, size = 20, isDay = 'dia') => {
    const desc = descreverCodigoClima(code, isDay);
    const Icone = ICONES_CLIMA[desc.icone] || IconeClimaNeutro;
    const cor = desc.icone === 'sol' || desc.icone === 'nuvem-sol' ? 'text-nc-atencao'
      : desc.precipitante ? 'text-nc-rio' : 'text-nc-sec';
    return <Icone size={size} className={cor} />;
  };

  const formatDayName = (dateStr) => {
    try {
      const parts = dateStr.split('-');
      const d = new Date(parts[0], parts[1] - 1, parts[2]);
      const hoje = new Date();
      if (d.toDateString() === hoje.toDateString()) return 'Hoje';
      return d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '');
    } catch (e) {
      return dateStr;
    }
  };

  const sateliteUrlBase = camadaSatelite === 'EXTENT3'
    ? 'https://cdn.star.nesdis.noaa.gov/GOES19/GLM/SECTOR/ssa/EXTENT3/latest.jpg'
    : 'https://cdn.star.nesdis.noaa.gov/GOES19/ABI/SECTOR/ssa/GEOCOLOR/latest.jpg';
  const sateliteUrl = sateliteTentativa > 0 ? `${sateliteUrlBase}?tentativa=${sateliteTentativa}` : sateliteUrlBase;
  const trocarCamadaSatelite = (camada) => {
    setCamadaSatelite(camada);
    setSateliteEstado({ status: 'carregando', carregadaEm: null });
  };

  return (
    <div style={{ zIndex: 3500 }} className="fixed inset-0 bg-nc-tinta/70 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div className="nc-folha w-full sm:max-w-lg p-5 sm:p-6 max-h-[92dvh] overflow-y-auto">
        
        {/* Cabeçalho */}
        <div className="flex justify-between items-center pb-3 border-b border-nc-papel">
          <div>
            <h3 className="font-extrabold tracking-tight text-nc-tinta text-lg leading-tight">
              Clima e cabeceiras
            </h3>
            <p className="text-xs text-nc-sec mt-0.5">Lajeado, cabeceiras e satélite NOAA</p>
          </div>
          <button 
            onClick={onClose} 
            className="w-11 h-11 rounded-full flex items-center justify-center text-nc-sec hover:text-nc-texto hover:bg-nc-papel transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Veredito ligado à cota: chuva local x cabeceiras, sem promessa */}
        <p className="mt-3 text-[13px] leading-relaxed font-semibold text-nc-tinta border-l-[3px] border-nc-latao pl-3">
          {veredito.texto}
        </p>

        {/* Abas Internas */}
        <div className="grid grid-cols-3 gap-1.5 bg-nc-papel border border-nc-filete p-1 rounded-xl mt-3">
          <button
            type="button"
            onClick={() => setAbaAtiva('geral')}
            className={`py-1.5 px-0.5 rounded-lg text-[11px] min-[360px]:text-[12px] font-bold whitespace-nowrap transition flex items-center justify-center gap-1 min-[360px]:gap-1.5 ${
              abaAtiva === 'geral' ? 'bg-nc-lima text-nc-tinta border border-nc-tinta' : 'text-nc-texto hover:text-nc-tinta'
            }`}
          >
            <Clock size={13} />
            <span>Hoje</span>
          </button>
          <button
            type="button"
            onClick={() => setAbaAtiva('cabeceiras')}
            className={`py-1.5 px-0.5 rounded-lg text-[11px] min-[360px]:text-[12px] font-bold whitespace-nowrap transition flex items-center justify-center gap-1 min-[360px]:gap-1.5 ${
              abaAtiva === 'cabeceiras' ? 'bg-nc-lima text-nc-tinta border border-nc-tinta' : 'text-nc-texto hover:text-nc-tinta'
            }`}
          >
            <Waves size={13} />
            <span>Cabeceiras</span>
          </button>
          <button
            type="button"
            onClick={() => setAbaAtiva('satelite')}
            className={`py-1.5 px-0.5 rounded-lg text-[11px] min-[360px]:text-[12px] font-bold whitespace-nowrap transition flex items-center justify-center gap-1 min-[360px]:gap-1.5 ${
              abaAtiva === 'satelite' ? 'bg-nc-lima text-nc-tinta border border-nc-tinta' : 'text-nc-texto hover:text-nc-tinta'
            }`}
          >
            <Radio size={13} />
            <span>Satélite</span>
          </button>
        </div>

        {/* Alertas INMET ativos (se houver) */}
        {alertasInmet.length > 0 && (
          <div className="mt-3 space-y-2">
            {alertasInmet.map((alerta, i) => (
              <div key={i} className="p-3 rounded-xl bg-[#f9e2dc] border border-[#e8a598] text-nc-inundacao text-xs flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-nc-inundacao shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-nc-inundacao">{alerta.evento || alerta.severidade || 'Aviso Meteorológico INMET'}</p>
                  {alerta.descricao && (
                    <p className="text-[11px] text-nc-inundacao mt-0.5 ">{alerta.descricao}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ABA 1: GERAL & 24H */}
        {abaAtiva === 'geral' && (
          <div className="animate-in fade-in duration-200">
            {/* Card Atual em Destaque */}
            <div className={`nc-ceu nc-ceu--${cena.tema}${cena.animacao ? ` nc-ceu--anim-${cena.animacao}` : ''} mt-3 p-5 rounded-2xl text-nc-branco border-[1.5px] border-nc-tinta shadow-[4px_4px_0_rgba(11,122,107,.8)] relative overflow-hidden`}>
              {/* Cena do céu (decorativa): só o card muda de material */}
              <div className="nc-ceu-cena" aria-hidden="true">
                {(cena.tema === 'limpo-dia' || cena.tema === 'noite') && <span className="nc-ceu-disco" />}
                {['nublado', 'nevoeiro', 'noite', 'chuva', 'tempestade'].includes(cena.tema) && (
                  <>
                    <span className="nc-ceu-nuvem n1" />
                    <span className="nc-ceu-nuvem n2" />
                    <span className="nc-ceu-nuvem n3" />
                  </>
                )}
                {cena.animacao === 'chuva' && Array.from({ length: linhasDeChuva(cena.intensidadeChuva) }).map((_, i) => (
                  <span
                    key={i}
                    className="nc-ceu-gota"
                    style={{ left: `${(i * 37) % 100}%`, animationDelay: `${-(i % 9) * 0.13}s`, opacity: 0.55 + ((i * 29) % 45) / 100 }}
                  />
                ))}
                {cena.animacao === 'fluxo' && (
                  <>
                    <span className="nc-ceu-fluxo f1" />
                    <span className="nc-ceu-fluxo f2" />
                    <span className="nc-ceu-fluxo f3" />
                  </>
                )}
              </div>
              <div className="flex justify-between items-start relative z-10">
                <div>
                  <span className="text-xs font-bold text-nc-lima block mb-1">
                    {temDadoAtual ? 'Temperatura prevista agora em Lajeado' : 'Clima em Lajeado'}
                  </span>
                  <div className="flex items-baseline gap-2">
                    <span className="text-6xl font-extrabold tracking-[-0.04em] tabular-nums">
                      {typeof current.temperature_2m === 'number' ? `${Math.round(current.temperature_2m)}°` : '—°'}
                    </span>
                    {typeof current.apparent_temperature === 'number' && (
                      <span className="text-xs text-[#9fc6bc] font-semibold">
                        Sensação {Math.round(current.apparent_temperature)}°
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-nc-filete font-medium mt-1">
                    {temDadoAtual ? descricaoAtual.rotulo : 'Sem dado de clima agora — a previsão não respondeu.'}
                  </p>
                  {carimbo && (
                    <p className="text-[11px] text-[#9fc6bc] font-medium mt-0.5">{carimbo}</p>
                  )}
                </div>

                <div className="p-3 bg-nc-tinta2 rounded-2xl border border-[#9fc6bc]/40">
                  {getWeatherIcon(current.weather_code, 28, current.is_day)}
                </div>
              </div>

              {/* Indicadores complementares */}
              <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-[#9fc6bc]/30 text-center relative z-10 text-xs">
                <div className="bg-nc-tinta2 rounded-xl border border-[#9fc6bc]/25 py-2 px-1">
                  <div className="flex items-center justify-center gap-1 text-[#9fc6bc] mb-0.5">
                    <CloudRain size={12} className="shrink-0" />
                    <span className="leading-tight">{chuvaCard.rotuloAgora}</span>
                  </div>
                  <span className="font-semibold text-xs text-nc-branco">{chuvaCard.valorAgora}</span>
                  <span className="block text-[9px] leading-tight text-[#9fc6bc] mt-0.5">
                    {chuvaCard.rotuloHoje}: {chuvaCard.valorHoje}
                  </span>
                </div>
                <div className="bg-nc-tinta2 rounded-xl border border-[#9fc6bc]/25 py-2 px-1">
                  <div className="flex items-center justify-center gap-1 text-[#9fc6bc] mb-0.5">
                    <Wind size={12} />
                    <span>Vento{vento ? ` de ${vento.rotulo}` : ''}</span>
                    {vento && (
                      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
                        <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.5" />
                        <g transform={`rotate(${vento.grausAgulha} 12 12)`}>
                          <path d="M12 3.5 L15 13 L12 11 L9 13 Z" fill="currentColor" />
                        </g>
                      </svg>
                    )}
                  </div>
                  <span className="font-semibold text-xs text-nc-branco">
                    {typeof current.wind_speed_10m === 'number' ? `${Math.round(current.wind_speed_10m)} km/h` : 'sem dado'}
                  </span>
                  {current.wind_gusts_10m > 0 && (
                    <span className="block text-[9px] text-[#9fc6bc]">
                      Rajadas {Math.round(current.wind_gusts_10m)} km/h
                    </span>
                  )}
                </div>
                <div className="bg-nc-tinta2 rounded-xl border border-[#9fc6bc]/25 py-2 px-1">
                  <div className="flex items-center justify-center gap-1 text-[#9fc6bc] mb-0.5">
                    <Droplets size={12} />
                    <span>Umidade</span>
                  </div>
                  <span className="font-semibold text-xs text-nc-branco">{typeof current.relative_humidity_2m === 'number' ? `${current.relative_humidity_2m}%` : 'sem dado'}</span>
                </div>
              </div>
            </div>

            {/* Carrossel Hora a Hora (Próximas 24h) */}
            {proximas24Horas.length > 0 && (
              <div className="mt-4">
                <h4 className="text-xs font-bold text-nc-tinta mb-2 flex items-center gap-1.5">
                  <Clock size={14} className="text-nc-rio" />
                  <span>Próximas 24 Horas</span>
                </h4>
                <div className="flex gap-2 overflow-x-auto pb-2 snap-x">
                  {proximas24Horas.map((h) => (
                    <div
                      key={h.time}
                      className="snap-start shrink-0 w-16 bg-nc-papel border border-nc-filete/80 rounded-xl py-2 px-1.5 flex flex-col items-center text-center"
                    >
                      <span className="text-[10px] font-semibold text-nc-sec">{h.horaLabel}</span>
                      <div className="my-1">{getWeatherIcon(h.code, 18, h.isDay)}</div>
                      <span className="text-xs font-bold text-nc-tinta tabular-nums">
                        {typeof h.temp === 'number' ? `${Math.round(h.temp)}°` : 'sem dado'}
                      </span>
                      <span className={`text-[9px] font-semibold mt-0.5 ${h.chuva > 0 ? 'text-nc-rio' : 'text-nc-sec'}`}>
                        {typeof h.chuva === 'number' && h.chuva > 0
                          ? `${h.chuva.toFixed(1).replace('.', ',')} mm`
                          : typeof h.prob === 'number' ? `${h.prob}%` : 'sem dado'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Previsão Próximos 7 Dias */}
            <div className="mt-3">
              <h4 className="text-xs font-bold text-nc-tinta mb-2 flex items-center gap-1.5">
                <Calendar size={14} className="text-nc-rio" />
                <span>Previsão para os Próximos 7 Dias</span>
              </h4>

              <div className="space-y-1.5 divide-y divide-nc-papel">
                {daily.time && daily.time.map((dia, idx) => {
                  const chuvaDia = typeof daily.precipitation_sum?.[idx] === 'number' ? daily.precipitation_sum[idx] : null;
                  const chuvaAlta = chuvaDia !== null && chuvaDia >= 30;
                  const largura = larguraBarraMm(chuvaDia, maiorMm7d);
                  const prob = daily.precipitation_probability_max?.[idx];
                  const tMax = daily.temperature_2m_max?.[idx];
                  const tMin = daily.temperature_2m_min?.[idx];
                  return (
                    <div key={dia} className={`pt-2 pb-1.5 text-xs ${chuvaAlta ? 'bg-[#f7ead2]/60 px-2 rounded-lg' : ''}`}>
                      <div className="flex items-center justify-between gap-2">
                        <div className="w-24 shrink-0 font-semibold text-nc-texto capitalize text-[11px]">
                          {formatDayName(dia)}
                        </div>
                        <div className="flex items-center gap-1.5 text-nc-sec min-w-[52px]">
                          {getWeatherIcon(daily.weather_code?.[idx], 16)}
                          <span className="text-[10px] text-nc-rio font-bold">
                            {typeof prob === 'number' ? `${prob}%` : 'sem dado'}
                          </span>
                        </div>
                        <div className={`text-[11px] w-20 shrink-0 text-right font-medium tabular-nums ${chuvaAlta ? 'text-nc-atencao font-bold' : 'text-nc-sec'}`}>
                          {chuvaDia === null ? 'sem dado' : chuvaDia > 0 ? `${chuvaDia.toFixed(1).replace('.', ',')} mm` : 'Sem chuva'}
                        </div>
                        <div className="flex items-center gap-1 font-mono text-[11px] min-w-[58px] justify-end tabular-nums">
                          <span className="text-nc-inundacao font-bold">
                            {typeof tMax === 'number' ? `${Math.round(tMax)}°` : '—'}
                          </span>
                          <span className="text-nc-sec">/</span>
                          <span className="text-nc-rio font-bold">
                            {typeof tMin === 'number' ? `${Math.round(tMin)}°` : '—'}
                          </span>
                        </div>
                      </div>
                      {largura !== null && (
                        <div className={`nc-barra-mm mt-1.5 ${chuvaAlta ? 'alta' : ''}`} aria-hidden="true">
                          <span style={{ width: `${largura}%` }} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ABA 2: CABECEIRAS (CHUVA NA BACIA DO TAQUARI-ANTAS) */}
        {abaAtiva === 'cabeceiras' && (
          <div className="mt-3 space-y-4 animate-in fade-in duration-200">
            {/* Selo de resumo: mediana das sub-bacias, não o máximo isolado */}
            <div className={`p-3.5 rounded-xl border ${estiloSelo.cor}`}>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-xs font-bold flex items-center gap-1.5">
                  <Waves size={15} className="shrink-0" />
                  Chuva rio acima (hoje + amanhã)
                </span>
                <span className={`shrink-0 px-2 py-0.5 rounded border border-nc-tinta text-[10px] font-extrabold ${estiloSelo.badge}`}>
                  {analiseCabeceiras.selo.label}
                </span>
              </div>
              <p className="text-[11px] leading-relaxed opacity-90 tabular-nums">
                {analiseCabeceiras.selo.desc}
              </p>
              {carimboCabeceiras && (
                <p className="text-[10px] font-semibold opacity-80 mt-1">{carimboCabeceiras}</p>
              )}
            </div>

            {analiseCabeceiras.secoes.map((secao) => (
              <section key={secao.id} aria-label={secao.titulo}>
                <h4 className="text-[13px] font-extrabold text-nc-tinta">{secao.titulo}</h4>
                <p className="text-[10px] text-nc-sec leading-snug mt-0.5 mb-1">{secao.descricao}</p>
                <div className="flex items-baseline gap-1 text-[9px] font-bold text-nc-sec border-b border-nc-filete pb-1">
                  <span className="flex-1 min-w-0">Cidade · rio</span>
                  <span className="w-14 text-right">Hoje</span>
                  <span className="w-[4.5rem] text-right">Hoje + amanhã</span>
                  <span className="w-14 text-right">7 dias</span>
                </div>
                <ul className="divide-y divide-nc-filete/70">
                  {secao.pontos.map((pt) => {
                    const largura = larguraBarraMm(pt.prox48h, maiorMmCabeceiras);
                    const ehMaior = pt.id === maiorPontoId;
                    return (
                    <li key={pt.id} className={`py-2 ${ehMaior ? 'bg-[#f7ead2]/60 -mx-2 px-2 rounded-lg border-l-[3px] border-nc-latao' : ''}`}>
                      <div className="flex items-baseline gap-1">
                        <span className="flex-1 min-w-0">
                          <span className="block text-xs font-bold text-nc-tinta leading-tight">
                            {pt.nome}
                            {ehMaior && <span className="block min-[360px]:inline min-[360px]:ml-1.5 text-[9px] font-extrabold uppercase tracking-wide text-nc-atencao whitespace-nowrap">maior rio acima</span>}
                          </span>
                          <span className="block text-[10px] text-nc-sec leading-tight">{pt.rio}</span>
                        </span>
                        <span className="w-14 text-right text-[11px] text-nc-sec tabular-nums">{fmtMm(pt.hoje)}</span>
                        <span className={`w-[4.5rem] text-right text-xs font-bold tabular-nums ${pt.prox48h !== null && pt.prox48h >= 40 ? 'text-nc-atencao' : 'text-nc-tinta'}`}>
                          {fmtMm(pt.prox48h)}
                        </span>
                        <span className="w-14 text-right text-[11px] text-nc-rio tabular-nums">{fmtMm(pt.total7d)}</span>
                      </div>
                      {largura !== null && (
                        <div className={`nc-barra-mm mt-1.5 ${pt.prox48h >= 40 ? 'alta' : ''}`} aria-hidden="true">
                          <span style={{ width: `${largura}%` }} />
                        </div>
                      )}
                    </li>
                    );
                  })}
                </ul>
              </section>
            ))}

            <p className="text-[10px] text-nc-sec leading-relaxed border-t border-nc-filete pt-2">
              Previsão de chuva por cidade (Open-Meteo), alinhada às estações rio acima do Guia.
              Chuva prevista não é previsão de nível: quem diz a cota é a leitura oficial no mapa.
              Ponto sem resposta aparece como “sem dado”.
            </p>
          </div>
        )}

        {/* ABA 3: SATÉLITE GOES-19 (NOAA) & RADAR DEFESA CIVIL RS */}
        {abaAtiva === 'satelite' && (
          <div className="mt-3 space-y-3 animate-in fade-in duration-200">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-nc-tinta flex items-center gap-1.5">
                <Compass size={14} className="text-nc-rio" />
                <span>Satélite GOES-19 (NOAA Direto)</span>
              </h4>
              <div className="flex gap-1 bg-nc-papel p-0.5 rounded-lg text-[10px] font-semibold">
                <button
                  type="button"
                  onClick={() => trocarCamadaSatelite('EXTENT3')}
                  className={`px-2 py-1 rounded-md transition ${camadaSatelite === 'EXTENT3' ? 'bg-nc-branco text-nc-tinta shadow-xs' : 'text-nc-sec'}`}
                >
                  Raios (GLM)
                </button>
                <button
                  type="button"
                  onClick={() => trocarCamadaSatelite('GEOCOLOR')}
                  className={`px-2 py-1 rounded-md transition ${camadaSatelite === 'GEOCOLOR' ? 'bg-nc-branco text-nc-tinta shadow-xs' : 'text-nc-sec'}`}
                >
                  Nuvens (GeoColor)
                </button>
              </div>
            </div>

            <p className="text-[11px] leading-relaxed text-nc-texto border-l-[3px] border-nc-latao pl-3">
              {legendaSatelite(camadaSatelite)}
            </p>

            <div className="rounded-2xl overflow-hidden border border-nc-filete bg-nc-tinta relative">
              {sateliteEstado.status === 'erro' ? (
                <div className="w-full h-56 bg-[#04303f] flex flex-col items-center justify-center gap-2 px-6 text-center">
                  <p className="text-sm font-bold text-nc-branco">Sem imagem do satélite agora</p>
                  <p className="text-[11px] text-[#9fc6bc] leading-relaxed">
                    A fonte da NOAA não respondeu. Isso não diz nada sobre o tempo — é só a imagem que faltou.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSateliteEstado({ status: 'carregando', carregadaEm: null });
                      setSateliteTentativa((n) => n + 1);
                    }}
                    className="mt-1 px-3 py-2 bg-nc-lima text-nc-tinta border border-nc-tinta text-xs font-bold rounded-xl"
                  >
                    Tentar de novo
                  </button>
                </div>
              ) : (
                <>
                  <img
                    key={sateliteUrl}
                    src={sateliteUrl}
                    alt={camadaSatelite === 'EXTENT3' ? 'Satélite GOES-19: raios detectados na América do Sul' : 'Satélite GOES-19: nuvens na América do Sul'}
                    className="w-full h-56 object-contain bg-[#04303f]"
                    loading="lazy"
                    onLoad={() => setSateliteEstado({ status: 'ok', carregadaEm: new Date() })}
                    onError={() => setSateliteEstado({ status: 'erro', carregadaEm: null })}
                  />
                  {sateliteEstado.status === 'carregando' && (
                    <p className="absolute inset-x-0 top-3 text-center text-[11px] font-semibold text-[#9fc6bc]">
                      Carregando imagem do satélite…
                    </p>
                  )}
                </>
              )}
              <div className="p-2 bg-nc-tinta/90 text-[10px] text-nc-filete flex justify-between items-center gap-2">
                <span>
                  Fonte direta: NOAA / NESDIS STAR (Setor Sul)
                  {sateliteEstado.status === 'ok' && (
                    <span className="block text-[#9fc6bc]">{textoAtualizacaoSatelite(sateliteEstado.carregadaEm)}</span>
                  )}
                </span>
                <a
                  href="https://www.star.nesdis.noaa.gov/goes/sector.php?sat=G19&sector=ssa"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-nc-rio hover:text-[#9fc6bc] flex items-center gap-1 font-semibold"
                >
                  <span>Ampliar</span>
                  <ExternalLink size={10} />
                </a>
              </div>
            </div>

            {/* Acesso Direto ao Radar da Defesa Civil RS */}
            <div className="p-3.5 rounded-2xl bg-nc-papel border border-nc-filete flex items-center justify-between gap-3">
              <div>
                <h5 className="text-xs font-bold text-nc-tinta">Radar Meteorológico (Defesa Civil RS)</h5>
                <p className="text-[10px] text-nc-sec mt-0.5">
                  Cobertura em tempo real (raio de 150 km) a partir do Morro da Polícia, atualizado a cada 5 min.
                </p>
              </div>
              <a
                href="https://www.defesacivil.rs.gov.br/monitoramento-radar-meteorologico"
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 px-3 py-2 bg-nc-rio hover:bg-nc-rio text-nc-branco text-xs font-semibold rounded-xl flex items-center gap-1.5 transition"
              >
                <span>Abrir Radar</span>
                <ExternalLink size={12} />
              </a>
            </div>
          </div>
        )}

        <div className="mt-5 pt-3 border-t border-nc-papel flex items-center justify-between text-[10px] text-nc-sec">
          <span>Fontes: Open-Meteo · NOAA GOES-19 · avisos INMET · radar Defesa Civil RS</span>
          <button
            onClick={onClose}
            className="text-nc-rio hover:text-nc-rio font-bold"
          >
            Fechar
          </button>
        </div>

      </div>
    </div>
  );
}
