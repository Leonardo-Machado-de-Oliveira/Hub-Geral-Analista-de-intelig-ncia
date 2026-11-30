import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import type { ToastItem } from '@/src/types/compy';

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (!toasts.length) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const styleMap = {
          success:
            'border-emerald-200 bg-white text-[#1E293B] dark:border-emerald-800/80 dark:bg-[#1E293B] dark:text-[#F8FAFC]',
          danger:
            'border-red-200 bg-white text-[#1E293B] dark:border-red-800/80 dark:bg-[#1E293B] dark:text-[#F8FAFC]',
          warning:
            'border-amber-200 bg-white text-[#1E293B] dark:border-amber-800/80 dark:bg-[#1E293B] dark:text-[#F8FAFC]',
          info:
            'border-slate-200 bg-white text-[#1E293B] dark:border-slate-700 dark:bg-[#1E293B] dark:text-[#F8FAFC]',
        };
        const iconMap = {
          success: <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />,
          danger: <XCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />,
          warning: <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />,
          info: <Info className="h-4 w-4 text-[#0057B8] dark:text-blue-400 shrink-0" />,
        };

        return (
          <div
            key={t.id}
            role="alert"
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 shadow-lg text-xs font-medium transition-colors ${styleMap[t.variant]}`}
          >
            <div className="mt-0.5">{iconMap[t.variant]}</div>
            <div className="flex-1 leading-relaxed">{t.message}</div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Fechar notificação"
              className="text-slate-400 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
