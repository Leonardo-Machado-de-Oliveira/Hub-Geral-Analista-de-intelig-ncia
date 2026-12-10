import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Eye, FileText, Filter, Search, Trash2 } from 'lucide-react';
import type { ExecutionRecord, HistoryEntry, OperationStatus, StepState } from '@/src/types/compy';
import { formatDurationMs, maskCpfCnpj } from '@/src/lib/compy';
import { OperationStatusTag } from '@/src/components/StatusPill';

interface HistoryPageProps {
  history: HistoryEntry[];
  onClearHistory: () => void;
  onOpenDetails: (exec: ExecutionRecord | null, fallback: HistoryEntry) => void;
  onOpenBoleto: (link: string) => void;
  onSelectXPed: (xPed: string) => void;
}

function getStepDotClass(state: StepState): string {
  switch (state) {
    case 'ok':
      return 'bg-emerald-500 dark:bg-emerald-400';
    case 'erro':
      return 'bg-red-500 dark:bg-red-400';
    case 'aviso':
      return 'bg-amber-500 dark:bg-amber-400';
    case 'rodando':
      return 'bg-[#0057B8] dark:bg-[#60A5FA]';
    case 'pulado':
      return 'bg-slate-300 dark:bg-slate-600';
    default:
      return 'bg-slate-200 dark:bg-slate-700';
  }
}

export function HistoryPage({
  history,
  onClearHistory,
  onOpenDetails,
  onOpenBoleto,
  onSelectXPed,
}: HistoryPageProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OperationStatus>('all');
  const [modeFilter, setModeFilter] = useState<'all' | 'criar_e_buscar' | 'so_consultar_titulo' | 'midia_avulsa' | 'epj_epf'>('all');
  const [confirmClear, setConfirmClear] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(true);

  const activeFiltersCount =
    (searchTerm.trim() !== '' ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0) +
    (modeFilter !== 'all' ? 1 : 0);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return history.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (modeFilter !== 'all') {
        if (item.mode !== modeFilter) return false;
      }
      if (q) {
        const matchXPed = (item.xPed || '').toLowerCase().includes(q);
        const matchDoc = (item.docDigits || '').includes(q) || (item.clienteMasked || '').toLowerCase().includes(q);
        if (!matchXPed && !matchDoc) return false;
      }
      return true;
    });
  }, [history, searchTerm, statusFilter, modeFilter]);

  return (
    <div className="space-y-4">
      {/* Filter Toolbar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-100 dark:border-slate-800/80">
          <button
            type="button"
            onClick={() => setFiltersOpen((prev) => !prev)}
            className="inline-flex items-center gap-2 text-xs font-semibold text-[#1E293B] dark:text-[#F8FAFC] hover:text-[#0057B8] dark:hover:text-[#60A5FA] transition-colors cursor-pointer"
          >
            <Filter className="h-3.5 w-3.5 text-[#0057B8] dark:text-[#60A5FA]" />
            <span>Filtros de pesquisa</span>
            {activeFiltersCount > 0 && (
              <span className="rounded-md bg-[#0057B8]/10 dark:bg-[#2563EB]/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#0057B8] dark:text-[#93C5FD]">
                {activeFiltersCount} ativo(s)
              </span>
            )}
            {filtersOpen ? (
              <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            )}
          </button>

          {/* Clear History with inline confirmation (no window.confirm) */}
          <div className="flex items-center gap-2 shrink-0">
            {history.length > 0 && !confirmClear && (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 dark:border-red-800/60 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Limpar histórico
              </button>
            )}
            {confirmClear && (
              <div className="flex items-center gap-2 rounded-xl border border-red-200 dark:border-red-800/60 bg-red-50 dark:bg-red-950/40 px-3 py-1.5">
                <span className="text-xs font-medium text-red-800 dark:text-red-200">Confirmar limpeza?</span>
                <button
                  type="button"
                  onClick={() => {
                    onClearHistory();
                    setConfirmClear(false);
                  }}
                  className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700 cursor-pointer"
                >
                  Sim, limpar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded-lg bg-white dark:bg-[#1E293B] px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-[#CBD5E1] border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-[#334155] cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>
        </div>

        {filtersOpen && (
          <div className="p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-slate-500" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por xPed ou CPF/CNPJ..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] pl-9 pr-3 py-2 text-xs text-[#1E293B] dark:text-[#F8FAFC] placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#0057B8] dark:focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0057B8]/20 dark:focus:ring-[#2563EB]/30"
              />
            </div>

            <div className="flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-[#0F172A] p-1 border border-slate-200 dark:border-slate-800">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'sucesso', label: 'Sucesso' },
                  { id: 'parcial', label: 'Parcial' },
                  { id: 'erro', label: 'Erro' },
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

            <select
              aria-label="Filtrar por tipo de operação"
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value as typeof modeFilter)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-medium text-[#1E293B] dark:text-[#F8FAFC] focus:border-[#0057B8] dark:focus:border-[#2563EB] focus:outline-none"
            >
              <option value="all">Todos os tipos</option>
              <option value="criar_e_buscar">Gerar boleto</option>
              <option value="so_consultar_titulo">Consultar título</option>
              <option value="midia_avulsa">Mídia avulsa</option>
              <option value="epj_epf">e-PJ / e-PF</option>
            </select>
          </div>
        )}
      </div>

      {/* Operations Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-5 py-4 bg-slate-50/70 dark:bg-slate-900/40">
          <h2 className="font-display text-sm font-bold text-[#1E293B] dark:text-[#F8FAFC]">
            Histórico de Operações ({filtered.length}
            {filtered.length !== history.length ? ` de ${history.length}` : ''})
          </h2>
          <span className="text-xs text-slate-500 dark:text-[#CBD5E1]">
            Últimas 50 operações no navegador
          </span>
        </div>

        {filtered.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500 dark:text-[#CBD5E1]">
            {history.length === 0
              ? 'Nenhuma execução registrada ainda.'
              : 'Nenhuma operação corresponde aos filtros selecionados.'}
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[600px]">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-3 pl-5 pr-3 whitespace-nowrap">Data e hora</th>
                  <th className="py-3 px-3 whitespace-nowrap">Número do pedido</th>
                  <th className="py-3 px-3 whitespace-nowrap">Documento mascarado</th>
                  <th className="py-3 px-3 whitespace-nowrap">Tipo de operação</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Valor</th>
                  <th className="py-3 px-3 whitespace-nowrap">Status</th>
                  <th className="py-3 px-3 whitespace-nowrap">Etapas</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Duração</th>
                  <th className="py-3 pl-3 pr-5 text-right whitespace-nowrap">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filtered.map((item, idx) => {
                  const whenStr = item.when
                    ? new Date(item.when).toLocaleString('pt-BR', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })
                    : '--';
                  const docMasked =
                    item.clienteMasked ||
                    (item.docDigits ? maskCpfCnpj(item.docDigits) : '--');
                  const modeLabel =
                    item.mode === 'so_consultar_titulo'
                      ? 'Consultar título'
                      : item.mode === 'criar_e_buscar'
                        ? 'Gerar boleto'
                        : item.mode === 'midia_avulsa'
                          ? `Mídia avulsa${item.produto ? ` · ${item.produto}` : ''}`
                          : item.mode === 'epj_epf'
                            ? `Pedido ${item.produto ?? 'e-PJ/e-PF'}`
                            : 'Operação';

                  return (
                    <tr
                      key={item.id || `${item.xPed}-${idx}`}
                      className="odd:bg-white even:bg-slate-50/40 dark:odd:bg-[#1E293B] dark:even:bg-[#0F172A]/40 hover:bg-slate-100/70 dark:hover:bg-[#334155]/60 transition-colors"
                    >
                      <td className="py-3 pl-5 pr-3 font-mono text-slate-600 dark:text-[#CBD5E1] whitespace-nowrap tabular-nums">
                        {whenStr}
                      </td>
                      <td className="py-3 px-3 font-mono whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSelectXPed(item.xPed)}
                          title="Clique para preencher este xPed no formulário"
                          className="font-semibold text-[#0057B8] dark:text-[#60A5FA] hover:underline cursor-pointer"
                        >
                          {item.xPed || '--'}
                        </button>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-700 dark:text-[#CBD5E1] whitespace-nowrap tabular-nums">
                        {docMasked}
                      </td>
                      <td className="py-3 px-3 text-slate-700 dark:text-[#CBD5E1] whitespace-nowrap">
                        {modeLabel}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-medium text-[#1E293B] dark:text-[#F8FAFC] whitespace-nowrap tabular-nums">
                        {item.valorDisplay || '--'}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <OperationStatusTag status={item.status} />
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {item.execution?.steps ? (
                          <div className="inline-flex items-center gap-1" title="Timeline das 5 etapas">
                            {item.execution.steps.map((step, sIdx) => (
                              <span key={sIdx} className="inline-flex items-center gap-1">
                                <span
                                  title={`${step.label}: ${step.msg}`}
                                  className={`h-2 w-2 rounded-full ${getStepDotClass(step.state)}`}
                                />
                                {sIdx < item.execution!.steps.length - 1 && (
                                  <span className="h-px w-2 bg-slate-200 dark:bg-slate-700" />
                                )}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-600">--</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                        {formatDurationMs(item.durationMs)}
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {!item.boletoLink && item.pdfNaoSalvo && (
                            <span
                              title="O PDF não fica guardado no histórico. Use 'Consultar título' para obtê-lo de novo."
                              className="text-[10px] font-medium text-slate-400"
                            >
                              PDF não salvo
                            </span>
                          )}
                          {item.boletoLink && (
                            <button
                              type="button"
                              onClick={() => onOpenBoleto(item.boletoLink!)}
                              title="Abrir boleto"
                              className="inline-flex items-center justify-center rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/50 p-1.5 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors cursor-pointer"
                            >
                              <FileText className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenDetails(item.execution || null, item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-[#CBD5E1] hover:border-[#0057B8] dark:hover:border-[#2563EB] hover:text-[#0057B8] dark:hover:text-[#60A5FA] transition-colors cursor-pointer"
                          >
                            <Eye className="h-3 w-3" />
                            Ver detalhes
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
