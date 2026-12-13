import React from "react";
import { ArrowLeft, FileText, CheckCircle, AlertCircle, Scale } from "lucide-react";
import GoogleAdSenseBlock from "../common/GoogleAdSenseBlock";

export default function TermosUsoPage({ onVoltar }) {
  return (
    <div className="w-full min-h-screen bg-nc-papel text-nc-tinta flex flex-col items-center p-4 sm:p-6" style={{ touchAction: 'auto' }}>
      <div className="w-full max-w-3xl bg-nc-branco rounded-[18px] border-[1.5px] border-nc-tinta shadow-[5px_5px_0_rgba(11,122,107,.55)] p-6 sm:p-10 my-4">
        {onVoltar && (
          <button
            onClick={onVoltar}
            className="inline-flex items-center gap-2 text-sm font-semibold text-nc-rio hover:text-nc-rio mb-6 group transition"
          >
            <ArrowLeft size={18} className="group-hover:-translate-x-1 transition-transform" />
            Voltar ao Mapa
          </button>
        )}

        <div className="flex items-center gap-3 border-b-2 border-nc-filete pb-5 mb-6">
          <div className="p-3 bg-[#e0efe7]/70 text-nc-rio rounded-xl">
            <Scale size={28} />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-nc-tinta tracking-tight">
              Termos e Condições de Uso
            </h1>
            <p className="text-xs text-nc-sec mt-1">
              Última atualização: Novembro de 2026 • Condições gerais de navegação no Na Cota
            </p>
          </div>
        </div>

        <div className="max-w-none text-nc-texto text-sm sm:text-base leading-relaxed space-y-6">
          <section>
            <h2 className="text-lg font-bold text-nc-tinta flex items-center gap-2">
              <CheckCircle size={20} className="text-nc-rio" /> 1. Aceitação dos Termos
            </h2>
            <p>
              Ao acessar ou utilizar a plataforma Na Cota em quaisquer de seus dispositivos (web, desktop ou mobile), você concorda expressamente com os presentes Termos e com a nossa Política de Privacidade. Se você não concordar com qualquer termo, recomendamos que descontinue o uso do serviço.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-nc-tinta flex items-center gap-2">
              <AlertCircle size={20} className="text-nc-atencao" /> 2. Natureza Informativa e Limitação de Responsabilidade
            </h2>
            <p>
              O Na Cota agrega dados de telemetria de sensores públicos (CPRM, ANA, Defesa Civil) e modelos digitais de elevação do terreno (DEM). Embora nos esforcemos ao máximo para garantir acurácia e atualização contínua:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
              <li>
                Inundações podem sofrer variações causadas por entupimento de bueiros, refluxo de arroios locais, escorregamento de encostas ou represamentos pontuais não detectados por sensores fluviais principais.
              </li>
              <li>
                O serviço é fornecido <em>"no estado em que se encontra" (as-is)</em>. A decisão final de trafegar por uma via, evacuar ou permanecer em uma residência cabe exclusivamente ao cidadão e às ordens das autoridades competentes.
              </li>
            </ul>
          </section>

          <GoogleAdSenseBlock />

          <section>
            <h2 className="text-lg font-bold text-nc-tinta flex items-center gap-2">
              <FileText size={20} className="text-nc-rio" /> 3. Propriedade Intelectual e Uso Aceitável
            </h2>
            <p>
              A marca Na Cota, código de interface, algoritmos de cálculo de rotas e identidade visual são protegidos por legislação de propriedade intelectual. É concedida ao usuário uma licença de uso pessoal, não comercial e gratuita para consulta individual e proteção comunitária.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-nc-tinta">4. Modificações do Serviço</h2>
            <p>
              Reservamo-nos o direito de aprimorar, atualizar ou modificar recursos da plataforma a qualquer momento para garantir a resiliência e estabilidade do sistema durante crises hidrológicas.
            </p>
          </section>
        </div>

        <div className="mt-8 pt-6 border-t border-nc-papel flex justify-between items-center text-xs text-nc-sec">
          <span>© 2026 Na Cota</span>
          {onVoltar && (
            <button onClick={onVoltar} className="text-nc-rio hover:underline font-medium">
              Fechar e Voltar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

