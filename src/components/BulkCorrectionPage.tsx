import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Play,
  Square,
} from 'lucide-react';
import type { CompyConfig, OperationStatus, ToastItem } from '@/src/types/compy';
import {
  BULK_MAX_ITEMS,
  buildBulkLogJson,
  parseBulkInput,
  runBulkCorrecao,
  type BulkItemResult,
  type BulkLogEntry,
} from '@/src/lib/bulkCorrecao';
import { triggerBlobDownload } from '@/src/lib/compy';
import { OperationStatusTag } from '@/src/components/StatusPill';

const COPY = {
  title: 'Correção de pedidos em massa',
  description:
    'Altera valor e/ou CPF/CNPJ de faturamento de vários pedidos. Valor: consulta o pedido (ws.Pedido) e grava a retificação (ws.SavePedido). CPF/CNPJ: grava o documento de faturamento (ws.SavePedido).',
  placeholder: '1000:70;86933914020\n1011673416;150,00\n1011632133;;05.054.960/0001-58',
  confirmLabel: 'Confirmo as alterações dos pedidos listados no Compy.',
  helper:
    'Uma linha por pedido: pedido;valor;CPF/CNPJ (separe com ; ou :). Valor e documento são opcionais, mas pelo menos um é obrigatório. Ex.: 1000:70;86933914020 · 1000;70 · 1000;;05054960000158. O valor é o total do pedido e é dividido igualmente entre os itens (cada item com quantidade 1).',
};

interface BulkCorrectionPageProps {
  config: CompyConfig;
  onNotify: (message: string, variant?: ToastItem['variant']) => void;
}

export function BulkCorrectionPage({ config, onNotify }: BulkCorrectionPageProps) {
  const copy = COPY;
  const host = (() => {
    try {
      return new URL(config.endpoint).host;
    } catch {
      return config.endpoint;
    }
  })();

  const [text, setText] = useState('');
  const [confirmado, setConfirmado] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [results, setResults] = useState<BulkItemResult[]>([]);
  const [entries, setEntries] = useState<BulkLogEntry[]>([]);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [interrompido, setInterrompido] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | OperationStatus>('all');
  const abortRef = useRef<AbortController | null>(null);

  const parsed = useMemo(() => parseBulkInput(text), [text]);
  const nonEmptyLines = useMemo(
    () => text.split(/\r?\n/).filter((line) => line.trim() !== '').length,
    [text]
  );
  const hasInput = text.trim() !== '';
  const canRun = !running && parsed.errors.length === 0 && parsed.items.length > 0 && confirmado;

  const handleRun = async () => {
    if (!canRun) return;
    const controller = new AbortController();
    abortRef.current = controller;

    setRunning(true);
    setResults([]);
    setEntries([]);
    setBatchId(null);
    setInterrompido(false);
    setStatusFilter('all');
    setProgress({ done: 0, total: parsed.items.length });

    try {
      const out = await runBulkCorrecao({
        items: parsed.items,
        config,
        signal: controller.signal,
        onProgress: (done, total, result) => {
          setProgress({ done, total });
          setResults((prev) => [...prev, result]);
        },
      });
      setEntries(out.entries);
      setBatchId(out.batchId);
      setInterrompido(out.interrompido);

      const ok = out.results.filter((r) => r.status === 'sucesso').length;
      onNotify(
        `Lote concluído: ${ok} de ${out.results.length} pedido(s) corrigido(s).`,
        ok === out.results.length && !out.interrompido ? 'success' : 'warning'
      );
    } catch {
      onNotify('Falha inesperada na execução do lote.', 'danger');
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleDownloadLog = () => {
    if (!batchId || entries.length === 0) return;
    const json = buildBulkLogJson(entries);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    triggerBlobDownload(blob, `disparos-correcao_pedidos-${batchId}.json`);
  };

  const okCount = results.filter((r) => r.status === 'sucesso').length;
  const errCount = results.filter((r) => r.status === 'erro').length;
  const parcialCount = results.filter((r) => r.status === 'parcial').length;

  const filteredResults = useMemo(() => {
    if (statusFilter === 'all') return results;
    return results.filter((r) => r.status === statusFilter);
  }, [results, statusFilter]);

  const progressPercent = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* CORS Notice */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/90 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
        <div className="flex items-center gap-2.5">
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            Chamadas diretas do navegador para o Compy (<strong className="font-mono">{host}</strong>). Necessário estar na rede corporativa com extensão de CORS habilitada.
          </span>
        </div>
      </div>

      {/* Form card */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0057B8]/10 dark:bg-[#2563EB]/15 text-[#0057B8] dark:text-[#60A5FA]">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-[#1E293B] dark:text-[#F8FAFC]">
                {copy.title}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-[#CBD5E1]">{copy.description}</p>
            </div>
          </div>

          <span
            className={`font-mono text-xs font-semibold tabular-nums rounded-lg border px-2.5 py-1 ${
              nonEmptyLines > BULK_MAX_ITEMS
                ? 'border-red-200 dark:border-red-800/60 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 text-slate-600 dark:text-[#CBD5E1]'
            }`}
          >
            {nonEmptyLines} / {BULK_MAX_ITEMS} linhas
          </span>
        </div>

        <div className="p-6 space-y-5">
          {/* Format reference helper */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-3 text-xs text-slate-600 dark:text-[#CBD5E1] space-y-1.5">
            <div className="font-semibold text-[#1E293B] dark:text-[#F8FAFC]">Formato esperado por linha</div>
            <p className="leading-relaxed">{copy.helper}</p>
            <div className="flex flex-wrap gap-2 pt-1 font-mono text-[11px] text-slate-700 dark:text-slate-300">
              <span className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] px-2 py-0.5">
                pedido;valor;doc
              </span>
              <span className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] px-2 py-0.5">
                pedido:valor;doc
              </span>
              <span className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] px-2 py-0.5">
                pedido;valor
              </span>
              <span className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] px-2 py-0.5">
                pedido;;doc
              </span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="bulk-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Pedidos <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Limite de {BULK_MAX_ITEMS} linhas por lote
              </span>
            </div>
            <textarea
              id="bulk-input"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setConfirmado(false);
              }}
              disabled={running}
              rows={8}
              spellCheck={false}
              placeholder={copy.placeholder}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 font-mono text-sm text-[#1E293B] dark:text-[#F8FAFC] placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#0057B8] dark:focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0057B8]/20 dark:focus:ring-[#2563EB]/30 disabled:bg-slate-50 dark:disabled:bg-slate-900/60"
            />
          </div>

          {hasInput && parsed.errors.length > 0 && (
            <div className="rounded-xl border border-red-200 dark:border-red-800/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs font-medium text-red-800 dark:text-red-300 space-y-1">
              <div className="font-bold">Erros de validação ({parsed.errors.length}):</div>
              <ul className="list-disc pl-4 space-y-0.5 font-mono text-[11px]">
                {parsed.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {hasInput && parsed.errors.length === 0 && parsed.items.length > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{parsed.items.length} pedido(s) pronto(s) para execução.</span>
            </div>
          )}

          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-3 text-xs text-slate-700 dark:text-[#CBD5E1] cursor-pointer">
            <input
              type="checkbox"
              checked={confirmado}
              onChange={(e) => setConfirmado(e.target.checked)}
              disabled={running || parsed.items.length === 0 || parsed.errors.length > 0}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0F172A] text-[#0057B8] dark:text-[#2563EB] focus:ring-[#0057B8]"
            />
            <span>
              {copy.confirmLabel}{' '}
              {parsed.items.length > 0 && (
                <strong className="font-mono text-[#1E293B] dark:text-[#F8FAFC]">
                  ({parsed.items.length})
                </strong>
              )}
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleRun}
              disabled={!canRun}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0057B8] dark:bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#004494] dark:hover:bg-[#1D4ED8] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {running ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              {running ? 'Executando lote...' : 'Executar em lote'}
            </button>

            {running && (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-2 rounded-xl border border-red-200 dark:border-red-800/60 bg-white dark:bg-[#1E293B] px-4 py-2.5 text-sm font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
              >
                <Square className="h-3.5 w-3.5" />
                Parar
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Results card */}
      {(running || results.length > 0) && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] shadow-xs overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-6 py-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#1E293B] dark:text-[#F8FAFC]">
                Resultado do lote
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-[#CBD5E1] font-mono tabular-nums">
                {progress.done}/{progress.total} processado(s) ({progressPercent}%) · {okCount} sucesso
                {parcialCount > 0 ? ` · ${parcialCount} parcial` : ''} · {errCount} erro
                {interrompido && ' · interrompido'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {results.length > 0 && (
                <div className="flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-[#0F172A] p-1 border border-slate-200 dark:border-slate-800">
                  {(
                    [
                      { id: 'all', label: `Todos (${results.length})` },
                      { id: 'sucesso', label: `Sucesso (${okCount})` },
                      { id: 'parcial', label: `Parcial (${parcialCount})` },
                      { id: 'erro', label: `Erro (${errCount})` },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setStatusFilter(opt.id)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        statusFilter === opt.id
                          ? 'bg-white dark:bg-[#1E293B] text-[#1E293B] dark:text-[#F8FAFC] shadow-xs'
                          : 'text-slate-600 dark:text-[#CBD5E1] hover:text-[#1E293B] dark:hover:text-[#F8FAFC]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              {!running && batchId && entries.length > 0 && (
                <button
                  type="button"
                  onClick={handleDownloadLog}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold text-[#1E293B] dark:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#334155] transition-colors cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-[#0057B8] dark:text-[#60A5FA]" />
                  Baixar log (JSON)
                </button>
              )}
            </div>
          </div>

          <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-1.5 bg-[#0057B8] dark:bg-[#2563EB] transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <div className="overflow-x-auto max-h-[460px]">
            <table className="w-full text-left text-sm border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-semibold">#</th>
                  <th className="px-4 py-3 font-semibold">xPed</th>
                  <th className="px-4 py-3 font-semibold">Situação</th>
                  <th className="px-4 py-3 font-semibold">Detalhe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredResults.map((r) => (
                  <tr
                    key={`${r.itemIndex}-${r.xPed}`}
                    className="odd:bg-white even:bg-slate-50/40 dark:odd:bg-[#1E293B] dark:even:bg-[#0F172A]/40 hover:bg-slate-100/60 dark:hover:bg-[#334155]/60 transition-colors"
                  >
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {r.itemIndex}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold text-[#1E293B] dark:text-[#F8FAFC]">
                      {r.xPed}
                    </td>
                    <td className="px-4 py-2.5">
                      <OperationStatusTag status={r.status} />
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-[#CBD5E1]">
                      {r.message}
                    </td>
                  </tr>
                ))}
                {filteredResults.length === 0 && results.length > 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                      Nenhum item corresponde ao filtro selecionado.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
