import { ArrowRight, BadgeCheck, Building2, CheckCircle2, Tv } from 'lucide-react';
import type { NavSection } from '@/src/types/compy';

interface EmissionsHubPageProps {
  onSelectOperation: (section: Extract<NavSection, 'generate' | 'midia_avulsa' | 'epj_epf'>) => void;
}

const EMISSION_CARDS: Array<{
  id: Extract<NavSection, 'generate' | 'midia_avulsa' | 'epj_epf'>;
  title: string;
  description: string;
  icon: typeof Building2;
  stages: string[];
}> = [
  {
    id: 'generate',
    title: 'Emissão de Boleto Externo',
    description:
      'Emissão de títulos oriundos de processos externos, com numeração sequencial BOLETOEXTERNA e conferência automática no ERP.',
    icon: Building2,
    stages: ['Pré-checagem', 'Gravação', 'Conferência', 'Título'],
  },
  {
    id: 'midia_avulsa',
    title: 'Emissão de Mídia Avulsa',
    description: 'Emissão de títulos para vendas avulsas de mídia.',
    icon: Tv,
    stages: ['Pré-checagem', 'Gravação', 'Conferência', 'Título'],
  },
  {
    id: 'epj_epf',
    title: 'Pedidos e-PJ / e-PF',
    description:
      'Venda e-commerce de certificados e-PJ e e-PF, identificada pelo protocolo (E_PJ_/E_PF_), com histórico auditável de todas as operações.',
    icon: BadgeCheck,
    stages: ['Pré-checagem', 'Gravação', 'Conferência', 'Título'],
  },
];

export function EmissionsHubPage({ onSelectOperation }: EmissionsHubPageProps) {
  return (
    <div className="space-y-6">
      {/* Header Section */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] p-6 sm:p-7">
        <div className="max-w-2xl space-y-1.5">
          <h2 className="font-display text-xl font-bold text-[#1E293B] dark:text-[#F8FAFC] text-balance">
            Hub de Emissões
          </h2>
          <p className="text-sm text-slate-600 dark:text-[#CBD5E1] leading-relaxed">
            Selecione o fluxo de emissão de títulos que deseja operar no ERP Compy. Todas as etapas contam com pré-checagem de duplicidade, conferência e rastreabilidade completa.
          </p>
        </div>
      </section>

      {/* Emission Cards Grid */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
        {EMISSION_CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <article
              key={card.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] p-6 transition-colors hover:border-[#0057B8]/40 dark:hover:border-blue-500/50"
            >
              <div className="space-y-4">
                <div className="flex items-start gap-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0057B8]/10 text-[#0057B8] dark:bg-[#2563EB]/20 dark:text-blue-400">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display text-base font-bold text-[#1E293B] dark:text-[#F8FAFC]">
                      {card.title}
                    </h3>
                    <p className="mt-1.5 text-sm text-slate-600 dark:text-[#CBD5E1] leading-relaxed">
                      {card.description}
                    </p>
                  </div>
                </div>

                {/* Visual summary of flow stages (informational only) */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
                    Etapas da operação
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-700 dark:text-[#CBD5E1]">
                    {card.stages.map((stage, idx) => (
                      <span key={stage} className="inline-flex items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <CheckCircle2 className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                          {stage}
                        </span>
                        {idx < card.stages.length - 1 && (
                          <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                            →
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => onSelectOperation(card.id)}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0057B8] hover:bg-[#004494] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
                >
                  Iniciar Operação
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
