import React from 'react';

/**
 * Componente para Anúncios Patrocinados Diretos (Parceiros Locais / Regionais)
 * Perfeito para empresas de Lajeado e Vale do Taquari (Unimed, Sicredi, Imec, Construtoras, etc.)
 */
export default function BannerPatrocinador({
  titulo = "Apoiador Oficial da Prevenção",
  nome = "Sicredi Integração RS/MG",
  descricao = "Apoiando iniciativas de prevenção, reconstrução e monitoramento no Vale do Taquari.",
  link = "https://www.sicredi.com.br",
  logoUrl = null,
  iniciais = "SI",
  corLogo = "bg-nc-normal",
  tag = "Parceiro Oficial",
}) {
  return (
    <div className="w-full bg-nc-papel border border-[#a9d3ae]/80 rounded-2xl p-3.5 my-2.5 shadow-xs select-none transition hover:border-[#a9d3ae]">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-1.5">
          <span className="text-[12px]"></span>
          <span className="text-[10px] font-bold text-nc-normal uppercase tracking-wide">
            {titulo}
          </span>
        </div>
        <span className="text-[9px] bg-[#e6f2e4]/80 text-nc-normal font-bold px-2 py-0.5 rounded-full">
          {tag}
        </span>
      </div>

      <div className="flex items-center gap-3">
        {/* Logo da Empresa */}
        {logoUrl ? (
          <img
            src={logoUrl}
            alt={nome}
            className="w-11 h-11 rounded-xl object-contain bg-nc-branco border border-nc-papel p-1 shrink-0 shadow-xs"
          />
        ) : (
          <div className={`w-11 h-11 rounded-xl ${corLogo} text-nc-branco font-black flex items-center justify-center shrink-0 shadow-xs text-sm tracking-wider`}>
            {iniciais}
          </div>
        )}

        <div className="flex-1 min-w-0 pr-1">
          <h4 className="text-xs font-bold text-nc-tinta truncate leading-tight">{nome}</h4>
          <p className="text-[11px] text-nc-texto leading-snug line-clamp-2 mt-0.5">
            {descricao}
          </p>
        </div>

        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className="bg-nc-normal hover:bg-nc-normal active:scale-95 text-nc-branco text-[11px] font-bold px-3.5 py-2 rounded-xl shadow-xs transition shrink-0"
        >
          Visitar
        </a>
      </div>
    </div>
  );
}
