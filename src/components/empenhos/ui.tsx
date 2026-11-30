import type { ReactNode } from 'react';
import { CheckCircle2, Copy } from 'lucide-react';
import type { EmpenhoStatus } from '@/src/lib/empenhos';
import { STATUS_LABEL } from '@/src/lib/empenhos';

// Peças visuais compartilhadas pelas telas de empenho (mesmo padrão das demais telas do hub).

export const cls = {
  card: 'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] shadow-xs overflow-hidden',
  cardHeader:
    'flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-6 py-4',
  title: 'font-display text-base font-bold text-[#1E293B] dark:text-[#F8FAFC]',
  subtitle: 'mt-0.5 text-xs text-slate-500 dark:text-[#CBD5E1]',
  label: 'block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1',
  input:
    'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-sm text-[#1E293B] dark:text-[#F8FAFC] placeholder:text-slate-400 focus:border-[#0057B8] dark:focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0057B8]/20 disabled:bg-slate-50 dark:disabled:bg-slate-900/60',
  btnPrimary:
    'inline-flex items-center gap-2 rounded-xl bg-[#0057B8] dark:bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#004494] dark:hover:bg-[#1D4ED8] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer',
  btnSecondary:
    'inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold text-[#1E293B] dark:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#334155] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer',
  btnDanger:
    'inline-flex items-center gap-1.5 rounded-xl border border-red-200 dark:border-red-800/60 bg-white dark:bg-[#1E293B] px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer',
  th: 'px-3 py-2.5 font-semibold',
  td: 'px-3 py-2 align-top',
  mono: 'font-mono text-xs',
};

const STATUS_COLOR: Record<EmpenhoStatus, string> = {
  recebido: 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300',
  aguardando_conferencia: 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-300',
  aguardando_correcao: 'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300',
  aguardando_faturamento: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300',
  aguardando_boleto: 'border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800/70 dark:bg-violet-950/50 dark:text-violet-300',
  concluido: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300',
  erro: 'border-red-200 bg-red-50 text-red-800 dark:border-red-800/70 dark:bg-red-950/50 dark:text-red-300',
  cancelado: 'border-slate-200 bg-slate-100 text-slate-500 line-through dark:border-slate-700 dark:bg-slate-900 dark:text-slate-500',
};

export function EmpenhoStatusPill({ status }: { status: EmpenhoStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${STATUS_COLOR[status]}`}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

export function Aviso({ tipo, children }: { tipo: 'info' | 'warn' | 'erro' | 'ok'; children: ReactNode }) {
  const c =
    tipo === 'erro'
      ? 'border-red-200 dark:border-red-800/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300'
      : tipo === 'warn'
        ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
        : tipo === 'ok'
          ? 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
          : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-600 dark:text-[#CBD5E1]';
  return <div className={`rounded-xl border px-4 py-2.5 text-xs ${c}`}>{children}</div>;
}

export function Secao({
  numero,
  titulo,
  descricao,
  concluida,
  acoes,
  children,
  id,
}: {
  numero: number;
  titulo: string;
  descricao?: string;
  concluida: boolean;
  acoes?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section id={id} className={cls.card}>
      <div className={cls.cardHeader}>
        <div className="flex items-center gap-3">
          <div
            className={`flex h-8 w-8 items-center justify-center rounded-xl text-sm font-bold ${
              concluida
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-[#0057B8]/10 text-[#0057B8] dark:bg-[#2563EB]/15 dark:text-[#60A5FA]'
            }`}
          >
            {concluida ? <CheckCircle2 className="h-4 w-4" /> : numero}
          </div>
          <div>
            <h3 className={cls.title}>{titulo}</h3>
            {descricao && <p className={cls.subtitle}>{descricao}</p>}
          </div>
        </div>
        {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
      </div>
      <div className="p-6 space-y-4">{children}</div>
    </section>
  );
}

export function CopiarCampo({
  rotulo,
  valor,
  onCopy,
  mono = true,
  multilinha = false,
}: {
  rotulo: string;
  valor: string;
  onCopy: (text: string, label: string) => void;
  mono?: boolean;
  multilinha?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 px-3 py-2">
      <div className="min-w-0">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{rotulo}</div>
        <div
          className={`text-sm text-[#1E293B] dark:text-[#F8FAFC] break-words ${mono ? 'font-mono' : ''} ${multilinha ? 'whitespace-pre-wrap' : ''}`}
        >
          {valor || <span className="text-slate-400">--</span>}
        </div>
      </div>
      <button
        type="button"
        disabled={!valor}
        onClick={() => onCopy(valor, rotulo)}
        className={cls.btnSecondary}
        title={`Copiar ${rotulo}`}
      >
        <Copy className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
