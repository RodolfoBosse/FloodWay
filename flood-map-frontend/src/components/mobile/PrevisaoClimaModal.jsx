import React, { useState, useEffect, useMemo } from 'react';
import {
  CloudRain, Sun, Cloud, CloudLightning, Wind, Droplets, Calendar,
  X, AlertTriangle, Clock, Waves, Radio, ExternalLink, Compass, ShieldAlert
} from '../icons';

export default function PrevisaoClimaModal({ isOpen, onClose, dadosClima, dadosClimaBacia }) {
  const [abaAtiva, setAbaAtiva] = useState('geral'); // 'geral' | 'cabeceiras' | 'satelite'
  const [camadaSatelite, setCamadaSatelite] = useState('EXTENT3'); // 'EXTENT3' (Raios GLM) | 'GEOCOLOR'
  const [alertasInmet, setAlertasInmet] = useState([]);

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
          chuva: hourly.precipitation?.[i] ?? 0,
          prob: hourly.precipitation_probability?.[i] ?? 0,
          code: hourly.weather_code?.[i] ?? 3,
        });
        if (lista.length >= 24) break;
      }
    }
    return lista;
  }, [hourly]);

  // Cálculo dinâmico do Risco Hidrológico nas Cabeceiras
  const analiseCabeceiras = useMemo(() => {
    const calcPonto = (dados, nome, subtitulo, tempoTransito) => {
      const d = dados?.daily;
      if (!d?.precipitation_sum) {
        return { nome, subtitulo, tempoTransito, hoje: 0, prox48h: 0, total7d: 0 };
      }
      const hoje = d.precipitation_sum[0] || 0;
      const amanha = d.precipitation_sum[1] || 0;
      const total7d = d.precipitation_sum.reduce((acc, v) => acc + (v || 0), 0);
      return {
        nome,
        subtitulo,
        tempoTransito,
        hoje: Number(hoje.toFixed(1)),
        prox48h: Number((hoje + amanha).toFixed(1)),
        total7d: Number(total7d.toFixed(1)),
      };
    };

    const pontos = [
      calcPonto(dadosClimaBacia?.lajeado || dadosClima, 'Lajeado', 'Baixo Taquari (Local)', 'Drenagem urbana imediata'),
      calcPonto(dadosClimaBacia?.santaTereza, 'Santa Tereza / Bento', 'Rio das Antas', ''),
      calcPonto(dadosClimaBacia?.guapore, 'Guaporé / Carreiro', 'Cabeceira norte', ''),
    ];

    const maxCabeceira48h = Math.max(pontos[1].prox48h, pontos[2].prox48h);
    let nivelRisco = {
      label: 'Chuva prevista',
      cor: 'bg-[#e6f2e4] border-[#a9d3ae] text-nc-normal',
      badge: 'bg-nc-normal text-nc-branco',
      desc: 'Previsão de chuva rio acima (Open-Meteo). Não é previsão de nível do rio — acompanhe a leitura no mapa.'
    };

    if (maxCabeceira48h >= 100) {
      nivelRisco = {
        label: 'Muita chuva prevista',
        cor: 'bg-[#f9e2dc] border-[#e8a598] text-nc-inundacao',
        badge: 'bg-nc-inundacao text-nc-branco',
        desc: 'Mais de 100 mm previstos hoje + amanhã rio acima. Acompanhe o nível no mapa.'
      };
    } else if (maxCabeceira48h >= 65) {
      nivelRisco = {
        label: 'Chuva forte prevista',
        cor: 'bg-[#f9e8d8] border-nc-alerta text-nc-alerta',
        badge: 'bg-nc-alerta text-nc-branco',
        desc: 'Entre 65 e 100 mm previstos hoje + amanhã rio acima. Acompanhe o nível no mapa.'
      };
    } else if (maxCabeceira48h >= 35) {
      nivelRisco = {
        label: 'Chuva prevista',
        cor: 'bg-[#f7ead2] border-nc-latao text-nc-atencao',
        badge: 'bg-nc-atencao text-nc-branco',
        desc: 'Entre 35 e 65 mm previstos hoje + amanhã rio acima. Acompanhe o nível no mapa.'
      };
    }

    return { pontos, nivelRisco, maxCabeceira48h };
  }, [dadosClima, dadosClimaBacia]);

  if (!isOpen) return null;

  const getWeatherIcon = (code, size = 20) => {
    if (code === 0) return <Sun size={size} className="text-nc-atencao" />;
    if (code === 1 || code === 2) return <Cloud size={size} className="text-nc-atencao" />;
    if (code === 3) return <Cloud size={size} className="text-nc-sec" />;
    if ([51, 53, 55, 61, 63, 65, 80, 81, 82].includes(code)) return <CloudRain size={size} className="text-nc-rio" />;
    if ([95, 96, 99].includes(code)) return <CloudLightning size={size} className="text-nc-rio" />;
    return <CloudRain size={size} className="text-nc-rio" />;
  };

  const getWeatherDescription = (code) => {
    if (code === 0) return 'Céu limpo';
    if (code === 1 || code === 2) return 'Parcialmente nublado';
    if (code === 3) return 'Nublado';
    if ([51, 53, 55].includes(code)) return 'Garoa leve';
    if ([61, 63, 65].includes(code)) return 'Chuva';
    if ([80, 81, 82].includes(code)) return 'Pancadas de chuva';
    if ([95, 96, 99].includes(code)) return 'Tempestade com trovoadas';
    return 'Chuvoso';
  };

  const getWindDirection = (deg) => {
    if (deg === undefined || deg === null) return '';
    const dirs = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'];
    return dirs[Math.round(deg / 45) % 8];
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

  const sateliteUrl = camadaSatelite === 'EXTENT3'
    ? 'https://cdn.star.nesdis.noaa.gov/GOES19/GLM/SECTOR/ssa/EXTENT3/latest.jpg'
    : 'https://cdn.star.nesdis.noaa.gov/GOES19/ABI/SECTOR/ssa/GEOCOLOR/latest.jpg';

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
            <div className="mt-3 p-5 rounded-2xl bg-nc-tinta text-nc-branco border-[1.5px] border-nc-tinta shadow-[4px_4px_0_rgba(11,122,107,.8)] relative overflow-hidden">
              <div className="flex justify-between items-start relative z-10">
                <div>
                  <span className="text-xs font-bold text-nc-lima block mb-1">
                    Temperatura prevista agora em Lajeado
                  </span>
                  <div className="flex items-baseline gap-2">
                    <span className="text-6xl font-extrabold tracking-[-0.04em] tabular-nums">
                      {current.temperature_2m !== undefined ? `${Math.round(current.temperature_2m)}°` : '—'}
                    </span>
                    <span className="text-xs text-[#9fc6bc] font-semibold">
                      {current.apparent_temperature !== undefined ? `Sensação ${Math.round(current.apparent_temperature)}°` : 'sem leitura de clima agora'}
                    </span>
                  </div>
                  <p className="text-xs text-nc-filete font-medium mt-1">
                    {current.weather_code !== undefined ? getWeatherDescription(current.weather_code) : 'Previsão indisponível no momento'}
                  </p>
                </div>

                <div className="p-3 bg-nc-tinta2 rounded-2xl border border-[#9fc6bc]/40">
                  {getWeatherIcon(current.weather_code, 28)}
                </div>
              </div>

              {/* Indicadores complementares */}
              <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-[#9fc6bc]/30 text-center relative z-10 text-xs">
                <div className="bg-nc-tinta2 rounded-xl border border-[#9fc6bc]/25 py-2 px-1">
                  <div className="flex items-center justify-center gap-1 text-[#9fc6bc] mb-0.5">
                    <Droplets size={12} />
                    <span>Chuva</span>
                  </div>
                  <span className="font-semibold text-xs text-nc-branco">{current.precipitation !== undefined ? `${current.precipitation} mm` : '—'}</span>
                </div>
                <div className="bg-nc-tinta2 rounded-xl border border-[#9fc6bc]/25 py-2 px-1">
                  <div className="flex items-center justify-center gap-1 text-[#9fc6bc] mb-0.5">
                    <Wind size={12} />
                    <span>Vento {getWindDirection(current.wind_direction_10m)}</span>
                  </div>
                  <span className="font-semibold text-xs text-nc-branco">
                    {current.wind_speed_10m !== undefined ? `${Math.round(current.wind_speed_10m)} km/h` : '—'}
                  </span>
                  {current.wind_gusts_10m > 0 && (
                    <span className="block text-[9px] text-[#9fc6bc]">
                      Rajadas {Math.round(current.wind_gusts_10m)} km/h
                    </span>
                  )}
                </div>
                <div className="bg-nc-tinta2 rounded-xl border border-[#9fc6bc]/25 py-2 px-1">
                  <div className="flex items-center justify-center gap-1 text-[#9fc6bc] mb-0.5">
                    <CloudRain size={12} />
                    <span>Umidade</span>
                  </div>
                  <span className="font-semibold text-xs text-nc-branco">{current.relative_humidity_2m !== undefined ? `${current.relative_humidity_2m}%` : '—'}</span>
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
                      <div className="my-1">{getWeatherIcon(h.code, 18)}</div>
                      <span className="text-xs font-bold text-nc-tinta tabular-nums">
                        {h.temp !== undefined ? Math.round(h.temp) : '--'}°
                      </span>
                      <span className={`text-[9px] font-semibold mt-0.5 ${h.chuva > 0 ? 'text-nc-rio' : 'text-nc-sec'}`}>
                        {h.chuva > 0 ? `${h.chuva.toFixed(1)}mm` : `${h.prob}%`}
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
                  const chuvaDia = daily.precipitation_sum?.[idx] || 0;
                  const chuvaAlta = chuvaDia >= 30;
                  return (
                    <div key={dia} className={`pt-2 pb-1 flex items-center justify-between text-xs ${chuvaAlta ? 'bg-[#f7ead2]/60 px-2 rounded-lg' : ''}`}>
                      <div className="w-24 font-semibold text-nc-texto capitalize text-[11px]">
                        {formatDayName(dia)}
                      </div>

                      <div className="flex items-center gap-1.5 text-nc-sec min-w-[65px]">
                        {getWeatherIcon(daily.weather_code[idx], 16)}
                        <span className="text-[10px] text-nc-rio font-bold">
                          {daily.precipitation_probability_max?.[idx] > 0 ? `${daily.precipitation_probability_max[idx]}%` : '0%'}
                        </span>
                      </div>

                      <div className={`text-[11px] w-16 text-right font-medium ${chuvaAlta ? 'text-nc-atencao font-bold' : 'text-nc-sec'}`}>
                        {chuvaDia > 0 ? `${chuvaDia.toFixed(1)}mm` : 'Sem chuva'}
                      </div>

                      <div className="flex items-center gap-2 font-mono text-[11px] min-w-[65px] justify-end">
                        <span className="text-nc-inundacao font-bold">
                          {Math.round(daily.temperature_2m_max[idx])}°
                        </span>
                        <span className="text-nc-sec">/</span>
                        <span className="text-nc-rio font-bold">
                          {Math.round(daily.temperature_2m_min[idx])}°
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ABA 2: CABECEIRAS (IMPACTO NO RIO TAQUARI) */}
        {abaAtiva === 'cabeceiras' && (
          <div className="mt-3 space-y-3 animate-in fade-in duration-200">
            {/* Termômetro de Risco Hidrológico */}
            <div className={`p-3.5 rounded-2xl border ${analiseCabeceiras.nivelRisco.cor}`}>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold flex items-center gap-1.5">
                  <Waves size={15} />
                  Chuva prevista rio acima (hoje + amanhã)
                </span>
                <span className={`px-2 py-0.5 rounded-md border border-nc-tinta text-[10px] font-extrabold ${analiseCabeceiras.nivelRisco.badge}`}>
                  {analiseCabeceiras.nivelRisco.label}
                </span>
              </div>
              <p className="text-[11px] leading-relaxed opacity-90">
                {analiseCabeceiras.nivelRisco.desc}
              </p>
            </div>

            {/* Comparativo dos 3 pontos da Bacia */}
            <div className="space-y-2.5">
              {analiseCabeceiras.pontos.map((pt) => (
                <div key={pt.nome} className="p-3 rounded-xl bg-nc-papel border border-nc-filete/80">
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <h5 className="text-xs font-bold text-nc-tinta">{pt.nome}</h5>
                      <p className="text-[10px] text-nc-sec">{pt.subtitulo} • {pt.tempoTransito}</p>
                    </div>
                    <span className="text-[11px] font-bold text-nc-rio bg-[#e0efe7] px-2 py-0.5 rounded-md border border-[#9fc6bc]/60">
                      7 dias: {pt.total7d} mm
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="bg-nc-branco rounded-lg p-2 border border-nc-filete/60 flex justify-between">
                      <span className="text-nc-sec">Hoje:</span>
                      <span className="font-bold text-nc-tinta">{pt.hoje} mm</span>
                    </div>
                    <div className="bg-nc-branco rounded-lg p-2 border border-nc-filete/60 flex justify-between">
                      <span className="text-nc-sec">Hoje + amanhã:</span>
                      <span className={`font-bold ${pt.prox48h >= 40 ? 'text-nc-atencao' : 'text-nc-tinta'}`}>
                        {pt.prox48h} mm
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="p-3 bg-[#f7ead2]/80 border border-nc-latao/70 rounded-xl text-[10px] text-nc-atencao leading-relaxed">
              <strong>Como funciona:</strong> A chuva que cai em Lajeado afeta principalmente a drenagem urbana. Já as enchentes do Rio Taquari são causadas pelo volume acumulado na Serra Gaúcha (Santa Tereza, Guaporé e Antas), que leva de <strong>12 a 24 horas</strong> para chegar até aqui.
            </div>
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
                  onClick={() => setCamadaSatelite('EXTENT3')}
                  className={`px-2 py-1 rounded-md transition ${camadaSatelite === 'EXTENT3' ? 'bg-nc-branco text-nc-tinta shadow-xs' : 'text-nc-sec'}`}
                >
                  Raios (GLM)
                </button>
                <button
                  type="button"
                  onClick={() => setCamadaSatelite('GEOCOLOR')}
                  className={`px-2 py-1 rounded-md transition ${camadaSatelite === 'GEOCOLOR' ? 'bg-nc-branco text-nc-tinta shadow-xs' : 'text-nc-sec'}`}
                >
                  Nuvens (GeoColor)
                </button>
              </div>
            </div>

            <div className="rounded-2xl overflow-hidden border border-nc-filete bg-nc-tinta relative">
              <img
                src={sateliteUrl}
                alt="Satélite GOES-19 América do Sul"
                className="w-full h-56 object-contain bg-[#04303f]"
                loading="lazy"
              />
              <div className="p-2 bg-nc-tinta/90 text-[10px] text-nc-filete flex justify-between items-center">
                <span>Fonte direta: NOAA / NESDIS STAR (Setor Sul)</span>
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
