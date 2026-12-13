import React, { useMemo } from 'react';
import { AlertTriangle, X, Undo2, Navigation } from 'lucide-react';
import { estimarCotaTerreno } from '../../services/locaisLajeado';

export default function AlertaSimulacaoAtiva({
  cotaSimulada,
  cotaReal,
  onResetarCota,
  onAbrirRotas,
  usuario = null,
  ruas = []
}) {
  const delta = Math.round((cotaSimulada - cotaReal) * 10) / 10;
  const isAcima = delta > 0;

  // Pré-calcula as cotas dos locais monitorados uma única vez quando usuário ou ruas mudarem
  const locaisMonitorados = useMemo(() => {
    const lista = [];
    if (usuario?.residencia?.cota) {
      lista.push({
        nome: 'Sua Residência',
        cota: Number(usuario.residencia.cota),
        tipo: 'residencia',
      });
    }
    if (Array.isArray(usuario?.pontosInteresse)) {
      usuario.pontosInteresse.forEach((p) => {
        let cotaRealista = Number(p.cota);
        if (p.coords && Array.isArray(p.coords)) {
          const cotaGPS = estimarCotaTerreno(p.coords[0], p.coords[1], p.endereco || p.nome, ruas);
          if (cotaGPS && (isNaN(cotaRealista) || cotaRealista === 29.2 || cotaRealista === 24.0)) {
            cotaRealista = cotaGPS;
          }
        }
        if (cotaRealista) {
          lista.push({
            nome: p.nome,
            cota: cotaRealista,
            tipo: 'ponto',
          });
        }
      });
    }
    return lista;
  }, [usuario, ruas]);

  // Verifica se a residência ou algum ponto monitorado está atingido pela simulação
  let localAtingido = null;
  for (const loc of locaisMonitorados) {
    if (cotaSimulada >= loc.cota) {
      const diff = Number((cotaSimulada - loc.cota).toFixed(1));
      localAtingido = {
        nome: loc.nome,
        detalhe: loc.tipo === 'residencia'
          ? `Água atingindo a cota por +${diff}m`
          : `Água atingindo o local por +${diff}m`,
        tipo: loc.tipo,
      };
      break;
    }
  }

  const isEmergencia = !!localAtingido;

  return (
    <div className="fixed top-[144px] left-3 right-3 max-w-md mx-auto z-[2400] pointer-events-auto animate-in slide-in-from-top-3 duration-300">
      <div className={`text-nc-branco rounded-2xl p-2.5 sm:p-3 shadow-[4px_4px_0_rgba(4,48,63,.45)] border flex items-center justify-between gap-2.5 transition-all ${
        isEmergencia
          ? "bg-nc-inundacao/95 border-nc-inundacao/80 ring-2 ring-nc-inundacao/30"
          : "bg-nc-tinta/95 border-nc-texto/80"
      }`}>
        
        {/* Ícone e Texto */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${
            isEmergencia
              ? "bg-nc-inundacao/20 text-nc-inundacao border-nc-inundacao/40 animate-pulse"
              : "bg-nc-atencao/20 text-nc-atencao border-nc-atencao/30"
          }`}>
            <AlertTriangle size={16} strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className={`text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded border ${
                isEmergencia
                  ? "bg-nc-inundacao/80 text-[#e8a598] border-nc-inundacao"
                  : "bg-nc-tinta text-nc-filete border-nc-texto"
              }`}>
                {isEmergencia ? "Local Atingido" : "Simulação Ativa"}
              </span>
              <span className="font-bold text-sm text-nc-branco tabular-nums">
                {Number(cotaSimulada).toFixed(2)} m
              </span>
              {!isEmergencia && (
                <span className="text-[11px] text-nc-atencao font-medium">
                  ({isAcima ? `+${delta}m` : `${delta}m`})
                </span>
              )}
            </div>
            <p className="text-[11px] text-nc-filete leading-tight truncate mt-0.5">
              {isEmergencia
                ? `${localAtingido.nome}: ${localAtingido.detalhe}`
                : "Mancha e rotas calculando desvios sobre este nível."}
            </p>
          </div>
        </div>

        {/* Botão de Ação: Se atingido permite ir para rotas de fuga, senão restaura cota real */}
        <div className="flex items-center gap-1.5 shrink-0">
          {isEmergencia && onAbrirRotas && (
            <button
              onClick={onAbrirRotas}
              className="flex items-center gap-1 bg-nc-inundacao hover:bg-nc-inundacao text-nc-branco active:scale-95 text-xs font-semibold px-2 py-1.5 rounded-xl shadow-sm transition cursor-pointer"
              title="Calcular rotas de fuga imediatamente"
            >
              <Navigation size={12} strokeWidth={2.5} />
              <span>Rotas</span>
            </button>
          )}

          <button
            onClick={onResetarCota}
            className="flex items-center gap-1 bg-nc-branco hover:bg-nc-papel text-nc-tinta active:scale-95 text-xs font-semibold px-2.5 py-1.5 rounded-xl shadow-sm transition cursor-pointer"
            title="Voltar para a cota oficial do Rio Taquari"
          >
            <Undo2 size={13} strokeWidth={2} />
            <span>Ao Vivo</span>
          </button>
        </div>

      </div>
    </div>
  );
}
