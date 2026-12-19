import React from "react";
import { ArrowRight, LogoNaCota, Map as MapIcon } from "../icons";

/* Página /widget — widget Android do Na Cota.
 * Versão de teste por APK direto do site; Google Play ainda não existe,
 * então o espaço fica reservado e declarado, sem selo nem link falso.
 * Imagens são os mockups do desenho aprovado, com valores de exemplo. */

export const APK_WIDGET_PAGINA = {
  href: "/widget/nacota-widget-prototipo.apk",
  arquivo: "nacota-widget-prototipo.apk",
  versao: "0.1.4-prototipo",
  versionCode: 5,
  tamanho: "1.078.801 bytes (cerca de 1,03 MB)",
  sha256: "ba75cb990a34588e48c5c7b3de0b416322a6a56a8803fa75d189ce8a88398165",
};

const O_QUE_MOSTRA = [
  {
    titulo: "Nível do rio e velocidade",
    texto:
      "O nível do Rio Taquari na leitura oficial ANA/SGB de Porto de Estrela, com a situação na régua — Normal, Atenção a partir de 15 m, Alerta a partir de 17 m e Inundação a partir de 19 m —, a velocidade de subida ou descida e o horário da leitura. Sem leitura recente, ele declara isso em vez de fingir um número.",
  },
  {
    titulo: "Clima de hoje em Lajeado",
    texto: "A condição do tempo de hoje na cidade, ao lado do nível, para olhar uma vez e entender o dia.",
  },
  {
    titulo: "Chuva em Lajeado: hoje e 7 dias",
    texto: "Quanto de chuva está previsto para hoje e para os próximos 7 dias em Lajeado.",
  },
  {
    titulo: "Chuva nas cabeceiras: hoje e 7 dias",
    texto:
      "A chuva prevista rio acima, nas cabeceiras da bacia, hoje e nos próximos 7 dias. É o que pode vir descendo — previsão, não promessa de nível.",
  },
];

const TAMANHOS = [
  { nome: "4 × 1 · faixa", texto: "Para tela inicial cheia: nível, situação e o resumo da chuva numa faixa só." },
  { nome: "2 × 2 · compacto", texto: "Nível, situação, tendência e horário, ocupando pouco espaço." },
  { nome: "4 × 2 · principal", texto: "O tamanho cheio: nível grande, régua dos limiares 15/17/19 m e a chuva." },
  { nome: "Expandido", texto: "Esticando o widget, entra o detalhe completo: clima, chuva de Lajeado e das cabeceiras." },
];

const PASSOS_INSTALAR = [
  "Baixa o APK pelo botão desta página, no próprio celular Android.",
  "Abre o arquivo baixado — pela notificação de download ou pelo app Arquivos, na pasta Downloads.",
  "O Android avisa que o app veio de fora da loja. Toca em Configurações na tela do aviso e ativa Permitir desta fonte. É a permissão para o navegador ou o Arquivos instalar; dá para desativar depois.",
  "Volta e toca em Instalar. Se o Play Protect perguntar, toca em Mais detalhes e depois em Instalar mesmo assim — é o comportamento normal para APK fora da loja.",
  "Abre o app Na Cota uma vez, para ele buscar a primeira leitura.",
];

const PASSOS_WIDGET = [
  "Pressiona um espaço vazio da tela inicial até abrir o menu.",
  "Toca em Widgets e procura Na Cota.",
  "Arrasta o widget para a tela inicial.",
  "Para trocar de tamanho, pressiona o widget e arrasta as bordas: encolhendo vira compacto ou faixa; esticando, abre o expandido.",
];

function Figura({ src, alt, legenda, largura = 980, altura }) {
  return (
    <figure className="min-w-0">
      <img
        src={src}
        alt={alt}
        width={largura}
        height={altura}
        loading="lazy"
        className="w-full h-auto block border-[1.5px] border-[#ddd3ba] rounded-[14px] bg-[#efe8d3]"
      />
      <figcaption className="text-[11px] sm:text-xs text-[#5d6b60] font-semibold mt-2 leading-relaxed">
        {legenda}
      </figcaption>
    </figure>
  );
}

function BotaoDownload({ className = "" }) {
  return (
    <a
      href={APK_WIDGET_PAGINA.href}
      download={APK_WIDGET_PAGINA.arquivo}
      className={`nc-btn-primario inline-flex items-center justify-center gap-2 text-sm px-5 py-3.5 cursor-pointer ${className}`}
    >
      <span>Baixar o APK de teste</span>
      <ArrowRight size={16} />
    </a>
  );
}

export default function WidgetPage({ onIniciarNavegacao, onAbrirGuia, onAbrirPolitica, onAbrirTermos }) {
  return (
    <div className="nc-portal w-full min-h-screen text-[#17251f] flex flex-col items-center" style={{ touchAction: "auto" }}>
      <header className="nc-portal-topo w-full sticky top-0 z-30 px-3 min-[360px]:px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <LogoNaCota size={44} />
          <div className="min-w-0">
            <p className="font-extrabold text-xl text-white tracking-tight leading-none">Na Cota</p>
            <span className="text-[11px] min-[360px]:text-xs text-[#d8f651] font-bold whitespace-nowrap">
              sempre de olho na cota
            </span>
          </div>
        </div>
        <button
          onClick={onIniciarNavegacao}
          className="nc-btn-primario active:scale-95 text-xs px-2.5 min-[360px]:px-3.5 py-2 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
        >
          <MapIcon size={14} />
          <span>Ver no mapa</span>
        </button>
      </header>

      <main className="nc-portal-conteudo w-full max-w-2xl px-4 py-5 space-y-4">
        {/* Abertura: o que é, para quem, qual a ação */}
        <section className="nc-hero p-4 min-[360px]:p-6">
          <div className="grid gap-5 sm:grid-cols-[1fr_240px] sm:items-center">
            <div className="min-w-0 space-y-3">
              <h1 className="text-2xl min-[360px]:text-[28px] font-black leading-tight tracking-tight">
                O rio na tela inicial do celular
              </h1>
              <p className="text-sm text-[#d7ece5] leading-relaxed">
                O widget Android do Na Cota mostra o nível do Rio Taquari em Lajeado e Estrela sem abrir
                aplicativo nenhum: nível, situação, clima e chuva, com o horário da leitura sempre visível.
              </p>
              <p className="text-xs font-bold text-[#d8f651] leading-relaxed">
                15 m Atenção · 17 m Alerta · 19 m Inundação
              </p>
              <div className="pt-1">
                <BotaoDownload className="w-full sm:w-auto" />
                <p className="text-[11px] text-[#bfe3da] font-semibold mt-2 leading-relaxed">
                  Versão de teste {APK_WIDGET_PAGINA.versao}, direto daqui. Ainda não está na Google Play —
                  o Android vai pedir uma permissão manual para instalar, e o passo a passo está logo abaixo.
                </p>
              </div>
            </div>
            <Figura
              src="/widget/tela-inicial-clara.png"
              alt="Desenho do widget do Na Cota numa tela inicial clara de celular, mostrando nível de exemplo de 13,05 m, situação Normal e chuva rio acima"
              legenda="Desenho do widget na tela inicial. Valores de exemplo — no celular, entra a leitura real."
              largura={900}
              altura={1600}
            />
          </div>
        </section>

        {/* O que ele mostra */}
        <section className="nc-secao p-4 min-[360px]:p-6 space-y-1">
          <h2 className="text-lg font-black text-[#04303f] leading-snug pb-2">O que o widget mostra</h2>
          {O_QUE_MOSTRA.map((item) => (
            <div key={item.titulo} className="nc-linha-dado">
              <h3 className="text-sm font-extrabold text-[#04303f]">{item.titulo}</h3>
              <p className="text-xs sm:text-sm text-[#5d6b60] leading-relaxed mt-0.5">{item.texto}</p>
            </div>
          ))}
          <p className="text-[11px] sm:text-xs text-[#5d6b60] font-semibold leading-relaxed pt-3">
            Fonte do nível: telemetria oficial ANA/SGB, estação de Porto de Estrela. O widget é uma vitrine
            rápida — mapa, cotas por rua e rotas continuam aqui no site.
          </p>
        </section>

        {/* Tamanhos */}
        <section className="nc-secao p-4 min-[360px]:p-6 space-y-4">
          <div>
            <h2 className="text-lg font-black text-[#04303f] leading-snug">Quatro tamanhos, a mesma leitura</h2>
            <p className="text-xs sm:text-sm text-[#5d6b60] leading-relaxed mt-1">
              Do faixa ao expandido, muda o detalhe — nunca a verdade: nível, situação e horário da leitura
              aparecem em todos.
            </p>
          </div>
          <Figura
            src="/widget/tamanhos.png"
            alt="Desenho dos tamanhos do widget: 4 por 2 principal, 2 por 2 compacto e 4 por 1 faixa, todos com nível de exemplo de 13,05 m"
            legenda="Tamanhos do desenho aprovado, com valores de exemplo. O expandido é o 4 × 2 esticado, com o detalhe de clima e chuva."
            largura={980}
            altura={1780}
          />
          <div>
            {TAMANHOS.map((t) => (
              <div key={t.nome} className="nc-linha-dado flex gap-3 items-baseline">
                <span className="text-sm font-extrabold text-[#04303f] whitespace-nowrap tabular-nums">{t.nome}</span>
                <p className="text-xs sm:text-sm text-[#5d6b60] leading-relaxed min-w-0">{t.texto}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Estados */}
        <section className="nc-secao p-4 min-[360px]:p-6 space-y-4">
          <div>
            <h2 className="text-lg font-black text-[#04303f] leading-snug">A cor muda com o rio</h2>
            <p className="text-xs sm:text-sm text-[#5d6b60] leading-relaxed mt-1">
              Normal, Atenção, Alerta e Inundação têm cor própria, sempre com a situação escrita por extenso.
              E quando a estação fica sem leitura recente, o widget diz <strong>Sem leitura</strong> e mostra a
              última conhecida com o horário — número fingido, nunca.
            </p>
          </div>
          <Figura
            src="/widget/estados-4x2.png"
            alt="Desenho dos cinco estados do widget 4 por 2: Normal, Atenção, Alerta, Inundação e Sem leitura, com valores de exemplo"
            legenda="Os cinco estados no tamanho principal. Valores de exemplo; os limiares são os oficiais de Porto de Estrela."
            largura={980}
            altura={2620}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Figura
              src="/widget/compacto-faixa-estados.png"
              alt="Desenho dos estados do widget nos tamanhos compacto e faixa"
              legenda="Compacto e faixa nos mesmos estados. Valores de exemplo."
              largura={980}
              altura={1180}
            />
            <Figura
              src="/widget/tela-inicial-escura.png"
              alt="Desenho do widget do Na Cota numa tela inicial escura de celular"
              legenda="No desenho, também em tela inicial escura. Valores de exemplo."
              largura={900}
              altura={1600}
            />
          </div>
        </section>

        {/* Instalação da versão de teste */}
        <section className="nc-secao p-4 min-[360px]:p-6 space-y-4">
          <div>
            <h2 className="text-lg font-black text-[#04303f] leading-snug">Instalar a versão de teste</h2>
            <p className="text-xs sm:text-sm text-[#5d6b60] leading-relaxed mt-1">
              Por enquanto o widget é distribuído como APK direto desta página, para teste. Não é a versão da
              loja: o Android vai avisar que o app veio de fora da Google Play e pedir uma permissão manual.
              Isso é esperado — e é justamente por isso que o arquivo, a versão e o código de conferência
              estão declarados aqui embaixo.
            </p>
          </div>

          <ol className="space-y-2.5">
            {PASSOS_INSTALAR.map((passo, i) => (
              <li key={passo} className="flex gap-3 items-start">
                <span className="shrink-0 w-6 h-6 rounded-[7px] bg-[#04303f] text-[#d8f651] text-xs font-black flex items-center justify-center tabular-nums">
                  {i + 1}
                </span>
                <p className="text-xs sm:text-sm text-[#17251f] leading-relaxed min-w-0">{passo}</p>
              </li>
            ))}
          </ol>

          <h3 className="text-sm font-extrabold text-[#04303f] pt-1">Colocar o widget na tela inicial</h3>
          <ol className="space-y-2.5">
            {PASSOS_WIDGET.map((passo, i) => (
              <li key={passo} className="flex gap-3 items-start">
                <span className="shrink-0 w-6 h-6 rounded-[7px] border-[1.5px] border-[#04303f] text-[#04303f] text-xs font-black flex items-center justify-center tabular-nums">
                  {i + 1}
                </span>
                <p className="text-xs sm:text-sm text-[#17251f] leading-relaxed min-w-0">{passo}</p>
              </li>
            ))}
          </ol>

          <div className="border-[1.5px] border-[#ecd9ae] bg-[#fff7e0] rounded-[14px] p-3.5">
            <p className="text-xs sm:text-sm text-[#a85b06] font-bold leading-relaxed">
              Baixa só daqui. Se alguém te mandar este APK por outro caminho, não instala: confere nesta
              página se a versão e o SHA-256 batem com o arquivo que tu recebeste.
            </p>
          </div>
        </section>

        {/* Download + conferência */}
        <section className="nc-hero p-4 min-[360px]:p-6 space-y-4">
          <div>
            <h2 className="text-lg font-black leading-snug">Baixar e conferir</h2>
            <p className="text-xs sm:text-sm text-[#d7ece5] leading-relaxed mt-1">
              O mesmo arquivo que esta página anuncia é o que o site entrega. Quem quiser conferir, compara o
              SHA-256 do download com o código abaixo.
            </p>
          </div>
          <BotaoDownload className="w-full sm:w-auto" />
          <dl className="text-xs sm:text-sm space-y-2">
            <div className="flex flex-wrap gap-x-2">
              <dt className="font-bold text-[#d8f651]">Arquivo</dt>
              <dd className="font-semibold break-all">{APK_WIDGET_PAGINA.arquivo}</dd>
            </div>
            <div className="flex flex-wrap gap-x-2">
              <dt className="font-bold text-[#d8f651]">Versão de teste</dt>
              <dd className="font-semibold tabular-nums">
                {APK_WIDGET_PAGINA.versao} (versionCode {APK_WIDGET_PAGINA.versionCode})
              </dd>
            </div>
            <div className="flex flex-wrap gap-x-2">
              <dt className="font-bold text-[#d8f651]">Tamanho</dt>
              <dd className="font-semibold tabular-nums">{APK_WIDGET_PAGINA.tamanho}</dd>
            </div>
            <div>
              <dt className="font-bold text-[#d8f651]">SHA-256</dt>
              <dd className="font-mono text-[11px] sm:text-xs break-all leading-relaxed mt-0.5">
                {APK_WIDGET_PAGINA.sha256}
              </dd>
            </div>
          </dl>
        </section>

        {/* Espaço reservado: Google Play ainda não existe */}
        <section
          aria-label="Google Play em preparação"
          className="border-[1.5px] border-dashed border-[#b98a2f] rounded-[16px] p-4 min-[360px]:p-6 bg-[#fffdf4]"
        >
          <h2 className="text-base font-black text-[#04303f] leading-snug">Google Play: em preparação</h2>
          <p className="text-xs sm:text-sm text-[#5d6b60] leading-relaxed mt-1">
            Este espaço fica reservado para o botão da loja. O app ainda não foi publicado na Google Play,
            então não há selo nem link para clicar — quando publicar, o botão entra aqui e a instalação vira
            a comum, sem permissão manual. Até lá, vale a versão de teste acima.
          </p>
        </section>
      </main>

      <footer className="w-full border-t border-[#ddd3ba]/80 bg-white py-6 px-4 mt-6 text-center text-xs text-[#5d6b60]">
        <div className="max-w-xl mx-auto flex flex-col items-center gap-3">
          <div className="flex flex-wrap items-center justify-center gap-3 font-semibold">
            <button onClick={onIniciarNavegacao} className="hover:text-[#0b7a6b] underline cursor-pointer">
              Mapa
            </button>
            <span>•</span>
            <button onClick={onAbrirGuia} className="hover:text-[#0b7a6b] underline cursor-pointer">
              Guia do rio
            </button>
            <span>•</span>
            <button onClick={onAbrirPolitica} className="hover:text-[#0b7a6b] underline cursor-pointer">
              Política de Privacidade
            </button>
            <span>•</span>
            <button onClick={onAbrirTermos} className="hover:text-[#0b7a6b] underline cursor-pointer">
              Termos de Uso
            </button>
          </div>
          <span className="text-[11px] text-[#8a958c]">
            © 2026 Na Cota • sempre de olho na cota — Lajeado e Estrela
          </span>
        </div>
      </footer>
    </div>
  );
}
