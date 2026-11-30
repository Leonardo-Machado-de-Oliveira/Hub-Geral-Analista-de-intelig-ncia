import type { ExecutionStep } from '@/src/types/compy';
import { StepStatusTag } from '@/src/components/StatusPill';

interface ExecutionStepperProps {
  steps: ExecutionStep[];
}

export function ExecutionStepper({ steps }: ExecutionStepperProps) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
      {steps.map((step, idx) => {
        const cardStyles: Record<ExecutionStep['state'], string> = {
          pendente:
            'border-slate-200 bg-slate-50/70 dark:border-slate-700/80 dark:bg-slate-900/50',
          rodando:
            'border-[#0057B8]/40 bg-sky-50/70 dark:border-blue-500/60 dark:bg-blue-950/35',
          ok:
            'border-emerald-200 bg-emerald-50/60 dark:border-emerald-800/70 dark:bg-emerald-950/30',
          erro:
            'border-red-200 bg-red-50/60 dark:border-red-800/70 dark:bg-red-950/30',
          aviso:
            'border-amber-200 bg-amber-50/60 dark:border-amber-800/70 dark:bg-amber-950/30',
          pulado:
            'border-slate-200 bg-slate-50/40 dark:border-slate-800 dark:bg-slate-900/30 opacity-75',
        };

        const indexStyles: Record<ExecutionStep['state'], string> = {
          pendente: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
          rodando: 'bg-[#0057B8] text-white dark:bg-[#2563EB] dark:text-white',
          ok: 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950',
          erro: 'bg-red-600 text-white dark:bg-red-500 dark:text-white',
          aviso: 'bg-amber-500 text-white dark:bg-amber-400 dark:text-slate-950',
          pulado: 'bg-slate-200 text-slate-500 dark:bg-slate-800 dark:text-slate-500',
        };

        return (
          <div
            key={idx}
            className={`rounded-xl border p-3.5 transition-colors ${cardStyles[step.state]}`}
          >
            <div className="flex items-center gap-2 mb-2">
              <span
                className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-bold tabular-nums ${indexStyles[step.state]}`}
              >
                {idx + 1}
              </span>
              <span
                className="text-xs font-semibold text-[#1E293B] dark:text-[#F8FAFC] truncate"
                title={step.label}
              >
                {step.label}
              </span>
            </div>
            <div className="mb-1.5">
              <StepStatusTag state={step.state} />
            </div>
            <p
              className="text-xs text-slate-600 dark:text-[#CBD5E1] leading-snug break-words line-clamp-2"
              title={step.msg}
            >
              {step.msg || 'Aguardando'}
            </p>
          </div>
        );
      })}
    </div>
  );
}
