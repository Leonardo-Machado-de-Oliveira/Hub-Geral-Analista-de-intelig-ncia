import {
  Activity,
  Copy,
  Download,
  Eye,
  FileCode2,
  Loader2,
  PlugZap,
  RefreshCw,
  Server,
} from 'lucide-react';
import type {
  BackendHealthState,
  CompyConfig,
  CompyConnectionState,
  ExecutionRecord,
  HistoryEntry,
} from '@/src/types/compy';
import {
  extractConfigHost,
  formatDurationMs,
  formatLogText,
} from '@/src/lib/compy';
import { JsonCodeBlock } from '@/src/components/JsonCodeBlock';
import { OperationStatusTag } from '@/src/components/StatusPill';

interface DiagnosticsPageProps {
  config: CompyConfig;
  backendHealth: BackendHealthState;
  connectionState: CompyConnectionState;
  currentExecution: ExecutionRecord | null;
  history: HistoryEntry[];
  onCheckBackendHealth: () => void;
  onTestConnection: () => void;
  onDownloadHtml: () => void;
  onOpenDetails: (exec: ExecutionRecord | null, fallback?: HistoryEntry) => void;
  onCopy: (text: string, label: string) => void;
}

export function DiagnosticsPage({
  config,
  backendHealth,
  connectionState,
  currentExecution,
  history,
  onCheckBackendHealth,
  onTestConnection,
  onDownloadHtml,
  onOpenDetails,
  onCopy,
}: DiagnosticsPageProps) {
  const host = extractConfigHost(config);

  const latestExec =
    currentExecution ||
    history.find((h) => Boolean(h.execution))?.execution ||
    null;

  const handleExportJson = (exec: ExecutionRecord) => {
    const blob = new Blob([JSON.stringify(exec, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `execucao-${(exec.xPed || 'safetitulo').replace(/[^A-Za-z0-9_\-.]/g, '_')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  return (
    <div className="space-y-6">
      {/* Top Diagnostic Cards: Backend + Compy Test + Standalone Download */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Backend Health */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0057B8]/10 dark:bg-[#2563EB]/15 text-[#0057B8] dark:text-[#60A5FA]">
                <Server className="h-4 w-4" />
              </div>
              <h2 className="font-display text-sm font-bold text-[#1E293B] dark:text-[#F8FAFC]">
                Saúde do Servidor (/api/health)
              </h2>
            </div>
            <button
              type="button"
              onClick={onCheckBackendHealth}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-50 dark:hover:bg-[#334155] transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Verificar
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0F172A]/70 p-4 text-xs space-y-2">
            <div className="flex justify-between gap-3">
              <span className="text-slate-500 dark:text-slate-400">Status</span>
              <span
                className={`font-mono font-semibold ${
                  backendHealth.status === 'online'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : backendHealth.status === 'offline'
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-[#1E293B] dark:text-[#F8FAFC]'
                }`}
              >
                {backendHealth.status.toUpperCase()}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-500 dark:text-slate-400">Serviço</span>
              <span className="font-mono text-slate-800 dark:text-[#CBD5E1]">
                {backendHealth.service || '--'}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-500 dark:text-slate-400">Transporte ERP</span>
              <span className="font-mono text-slate-800 dark:text-[#CBD5E1]">
                {backendHealth.erpTransport || 'navegador-direto (CORS)'}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-500 dark:text-slate-400">Última checagem</span>
              <span className="font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                {backendHealth.checkedAt
                  ? new Date(backendHealth.checkedAt).toLocaleTimeString('pt-BR')
                  : '--'}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
            <span className="text-xs text-slate-500 dark:text-[#CBD5E1]">
              Exportação offline da página
            </span>
            <button
              type="button"
              onClick={onDownloadHtml}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-[#1E293B] dark:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#334155] transition-colors cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-[#0057B8] dark:text-[#60A5FA]" />
              Baixar HTML
            </button>
          </div>
        </div>

        {/* Compy CORS Probe */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0057B8]/10 dark:bg-[#2563EB]/15 text-[#0057B8] dark:text-[#60A5FA]">
                <Activity className="h-4 w-4" />
              </div>
              <h2 className="font-display text-sm font-bold text-[#1E293B] dark:text-[#F8FAFC]">
                Diagnóstico de Rede / CORS com Compy
              </h2>
            </div>
            <button
              type="button"
              onClick={onTestConnection}
              disabled={connectionState.status === 'testing'}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0057B8] dark:bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#004494] dark:hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {connectionState.status === 'testing' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <PlugZap className="h-3.5 w-3.5" />
              )}
              {connectionState.status === 'testing' ? 'Testando...' : 'Testar conexão'}
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0F172A]/70 p-4 text-xs space-y-2">
            <div className="flex justify-between gap-3">
              <span className="text-slate-500 dark:text-slate-400 shrink-0">Endpoint alvo</span>
              <span className="font-mono text-[#1E293B] dark:text-[#F8FAFC] truncate" title={config.endpoint}>
                {host}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-500 dark:text-slate-400 shrink-0">Resultado</span>
              <span
                className={`font-semibold text-right ${
                  connectionState.status === 'ok'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : connectionState.status === 'error' || connectionState.status === 'cors_error'
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-slate-700 dark:text-[#CBD5E1]'
                }`}
              >
                {connectionState.message}
              </span>
            </div>
            {connectionState.lastTrace && (
              <div className="flex justify-between gap-3">
                <span className="text-slate-500 dark:text-slate-400 shrink-0">Status HTTP / Latência</span>
                <span className="font-mono text-slate-800 dark:text-[#CBD5E1] tabular-nums">
                  {connectionState.lastTrace.fetchError
                    ? 'Erro de transporte'
                    : `HTTP ${connectionState.lastTrace.httpStatus}`}{' '}
                  · {connectionState.lastTrace.durationMs} ms
                </span>
              </div>
            )}
          </div>

          {connectionState.lastTrace && (
            <JsonCodeBlock
              label="Última resposta do teste (ws.Pedido xPed=0)"
              value={connectionState.lastTrace.responseBodyRaw}
              rawText={
                connectionState.lastTrace.fetchError
                  ? `[ERRO DE TRANSPORTE] ${connectionState.lastTrace.fetchError}`
                  : connectionState.lastTrace.responseBodyRaw || '(vazio)'
              }
              maxHeightClass="max-h-36"
              onCopy={onCopy}
            />
          )}
        </div>
      </div>

      {/* Latest Execution Full Technical Log Inspector */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0057B8]/10 dark:bg-[#2563EB]/15 text-[#0057B8] dark:text-[#60A5FA]">
              <FileCode2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-sm font-bold text-[#1E293B] dark:text-[#F8FAFC]">
                Log Técnico da Última Execução
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#CBD5E1] mt-0.5 font-mono tabular-nums">
                {latestExec
                  ? `${latestExec.xPed || '--'} · ${latestExec.calls.length} chamadas · ${formatDurationMs(latestExec.durationMs)}`
                  : 'Nenhuma execução completa disponível nesta sessão ainda.'}
              </p>
            </div>
          </div>

          {latestExec && (
            <div className="flex flex-wrap items-center gap-2">
              {latestExec.result && <OperationStatusTag status={latestExec.result.status} />}
              <button
                type="button"
                onClick={() => onCopy(formatLogText(latestExec), 'Log completo')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-50 dark:hover:bg-[#334155] transition-colors cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                Copiar log
              </button>
              <button
                type="button"
                onClick={() => handleExportJson(latestExec)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-50 dark:hover:bg-[#334155] transition-colors cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Exportar JSON
              </button>
              <button
                type="button"
                onClick={() => onOpenDetails(latestExec)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0057B8] dark:bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#004494] dark:hover:bg-[#1D4ED8] transition-colors cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5" />
                Ver detalhes completos
              </button>
            </div>
          )}
        </div>

        <div className="p-6">
          {latestExec ? (
            <JsonCodeBlock
              label={`Log consolidado — ${latestExec.xPed || latestExec.id}`}
              value={formatLogText(latestExec)}
              rawText={formatLogText(latestExec)}
              maxHeightClass="max-h-96"
              onCopy={onCopy}
            />
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F172A]/60 p-8 text-center text-xs text-slate-500 dark:text-[#CBD5E1]">
              Execute uma geração de boleto ou consulta de título para visualizar o log técnico consolidado aqui, ou abra qualquer registro no Histórico de operações.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
