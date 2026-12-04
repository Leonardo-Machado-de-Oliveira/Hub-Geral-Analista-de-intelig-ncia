import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  History as HistoryIcon,
  Loader2,
  PencilLine,
  PlugZap,
  RefreshCw,
  Rocket,
  Search,
  Server,
  Settings,
  XCircle,
} from 'lucide-react';
import type {
  BackendHealthState,
  CompyConfig,
  CompyConnectionState,
  ExecutionRecord,
  HistoryEntry,
  NavSection,
} from '@/src/types/compy';
import { extractConfigHost, formatDurationMs, maskCpfCnpj } from '@/src/lib/compy';
import { OperationStatusTag } from '@/src/components/StatusPill';

interface OverviewPageProps {
  history: HistoryEntry[];
  config: CompyConfig;
  backendHealth: BackendHealthState;
  connectionState: CompyConnectionState;
  onNavigate: (section: NavSection) => void;
  onOpenEmissionsHub: () => void;
  onCheckBackendHealth: () => void;
  onTestConnection: () => void;
  onOpenConfig: () => void;
  onOpenDetails: (exec: ExecutionRecord | null, fallback?: HistoryEntry) => void;
  onSelectXPed: (xPed: string) => void;
}

export function OverviewPage({
  history,
  config,
  backendHealth,
  connectionState,
  onNavigate,
  onOpenEmissionsHub,
  onCheckBackendHealth,
  onTestConnection,
  onOpenConfig,
  onOpenDetails,
  onSelectXPed,
}: OverviewPageProps) {
  const totalOps = history.length;
  const successOps = history.filter((h) => h.status === 'sucesso').length;
  const errorOps = history.filter((h) => h.status === 'erro').length;
  const partialOps = history.filter((h) => h.status === 'parcial').length;

  const recentOps = history.slice(0, 6);
  const host = extractConfigHost(config);

  const backendLabel =
    backendHealth.status === 'online'
      ? 'Servidor Online'
      : backendHealth.status === 'checking'
        ? 'Verificando servidor...'
        : 'Servidor Indisponível';

  const compyLabel =
    connectionState.status === 'ok'
      ? `ERP ${connectionState.message}`
      : connectionState.status === 'testing'
        ? 'Testando ERP...'
        : connectionState.status === 'cors_error' || connectionState.status === 'error'
          ? `ERP: ${connectionState.message}`
          : 'ERP não testado';

  return (
    <div className="space-y-6">
      {/* Executive Hero + Discrete Connection Status */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] p-6 sm:p-7 space-y-6 transition-colors">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#1E293B] dark:text-[#F8FAFC] text-balance">
              Central de Emissões e Inteligência de Títulos
            </h2>
            <p className="text-sm text-slate-600 dark:text-[#CBD5E1] leading-relaxed">
              Sistema integrado ao ERP para emissão, consulta, correção e rastreabilidade de operações financeiras.
            </p>
          </div>

          {/* Discrete Backend / Compy Status */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400 shrink-0 lg:pt-1">
            <span
              className={
                backendHealth.status === 'online'
                  ? 'font-medium text-emerald-700 dark:text-emerald-400'
                  : backendHealth.status === 'offline'
                    ? 'font-medium text-red-700 dark:text-red-400'
                    : 'font-medium text-slate-600 dark:text-slate-300'
              }
            >
              {backendLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span
              className={
                connectionState.status === 'ok'
                  ? 'font-medium text-emerald-700 dark:text-emerald-400'
                  : connectionState.status === 'error' || connectionState.status === 'cors_error'
                    ? 'font-medium text-red-700 dark:text-red-400'
                    : 'font-medium text-slate-600 dark:text-slate-300'
              }
            >
              {compyLabel}
            </span>
          </div>
        </div>

        {/* Quick Actions Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onOpenEmissionsHub}
            className="flex items-center justify-between gap-3 rounded-xl bg-[#0057B8] hover:bg-[#004494] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] px-4 py-3 text-left text-white transition-colors cursor-pointer"
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">Acessar Hub de Emissões</div>
              <div className="text-[11px] text-white/80 truncate mt-0.5">Boleto externo e mídias</div>
            </div>
            <Rocket className="h-4 w-4 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('query')}
            className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0F172A]/60 hover:bg-slate-100 dark:hover:bg-[#334155] px-4 py-3 text-left transition-colors cursor-pointer"
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#1E293B] dark:text-[#F8FAFC] truncate">
                Consultar Título
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                Pedido e boleto no ERP
              </div>
            </div>
            <Search className="h-4 w-4 text-[#0057B8] dark:text-blue-400 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('bulk_correcao')}
            className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0F172A]/60 hover:bg-slate-100 dark:hover:bg-[#334155] px-4 py-3 text-left transition-colors cursor-pointer"
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#1E293B] dark:text-[#F8FAFC] truncate">
                Correção em Massa
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                Valor e CPF/CNPJ em lote
              </div>
            </div>
            <PencilLine className="h-4 w-4 text-[#0057B8] dark:text-blue-400 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0F172A]/60 hover:bg-slate-100 dark:hover:bg-[#334155] px-4 py-3 text-left transition-colors cursor-pointer"
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#1E293B] dark:text-[#F8FAFC] truncate">
                Visualizar Histórico
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                Auditoria e logs locais
              </div>
            </div>
            <HistoryIcon className="h-4 w-4 text-[#0057B8] dark:text-blue-400 shrink-0" />
          </button>

          <button
            type="button"
            onClick={onTestConnection}
            disabled={connectionState.status === 'testing'}
            className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0F172A]/60 hover:bg-slate-100 dark:hover:bg-[#334155] disabled:opacity-60 px-4 py-3 text-left transition-colors cursor-pointer"
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#1E293B] dark:text-[#F8FAFC] truncate">
                {connectionState.status === 'testing' ? 'Testando Conexão...' : 'Testar Conexão'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                Sonda direta ws.Pedido
              </div>
            </div>
            {connectionState.status === 'testing' ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#0057B8] dark:text-blue-400 shrink-0" />
            ) : (
              <PlugZap className="h-4 w-4 text-[#0057B8] dark:text-blue-400 shrink-0" />
            )}
          </button>
        </div>
      </section>

      {/* KPI Cards (strictly derived from localStorage history) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] p-5 transition-colors">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Total de operações</span>
            <HistoryIcon className="h-4 w-4 text-[#0057B8] dark:text-blue-400" />
          </div>
          <div className="mt-2.5 font-display text-2xl font-bold text-[#1E293B] dark:text-[#F8FAFC] tabular-nums">
            {totalOps}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-[#CBD5E1]/80">
            Registros salvos neste navegador (máx. 50)
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] p-5 transition-colors">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Operações concluídas</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-2.5 font-display text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {successOps}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-[#CBD5E1]/80">
            Finalizadas com retorno esperado
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] p-5 transition-colors">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Operações com erro</span>
            <XCircle className="h-4 w-4 text-red-600 dark:text-red-400" />
          </div>
          <div className="mt-2.5 font-display text-2xl font-bold text-red-700 dark:text-red-400 tabular-nums">
            {errorOps}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-[#CBD5E1]/80">
            Falhas de validação, negócio ou transporte
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] p-5 transition-colors">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Operações parciais / alertas</span>
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="mt-2.5 font-display text-2xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
            {partialOps}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-[#CBD5E1]/80">
            Pedido criado aguardando título ou divergência
          </div>
        </div>
      </section>

      {/* Status Cards: Backend + ERP Configuration */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        {/* Backend & Compy Connection Status */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-[#0057B8] dark:text-blue-400" />
              <h3 className="font-display text-sm font-bold text-[#1E293B] dark:text-[#F8FAFC]">
                Status da Conexão (Backend e ERP)
              </h3>
            </div>
            <button
              type="button"
              onClick={onCheckBackendHealth}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0057B8] dark:text-blue-400 hover:underline cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              Atualizar
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-[#0F172A]/60 px-4 py-3">
              <div>
                <div className="font-semibold text-[#1E293B] dark:text-[#F8FAFC]">
                  Servidor da Aplicação (/api/health)
                </div>
                <div className="text-slate-500 dark:text-[#CBD5E1] mt-0.5">
                  {backendHealth.erpTransport || 'Transporte ERP: navegador-direto (CORS)'}
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-0.5 font-semibold whitespace-nowrap ${
                  backendHealth.status === 'online'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : backendHealth.status === 'checking'
                      ? 'border-sky-200 bg-sky-50 text-[#0057B8] dark:border-blue-800/70 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'border-red-200 bg-red-50 text-red-800 dark:border-red-800/70 dark:bg-red-950/60 dark:text-red-300'
                }`}
              >
                {backendHealth.status === 'online'
                  ? 'Online'
                  : backendHealth.status === 'checking'
                    ? 'Verificando...'
                    : 'Indisponível'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-[#0F172A]/60 px-4 py-3">
              <div className="min-w-0">
                <div className="font-semibold text-[#1E293B] dark:text-[#F8FAFC]">
                  Conexão Direta ERP Compy (CORS)
                </div>
                <div
                  className="text-slate-500 dark:text-[#CBD5E1] mt-0.5 truncate"
                  title={connectionState.message}
                >
                  {connectionState.message}
                </div>
              </div>
              <button
                type="button"
                onClick={onTestConnection}
                disabled={connectionState.status === 'testing'}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#1E293B] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#334155] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {connectionState.status === 'testing' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0057B8] dark:text-blue-400" />
                ) : (
                  <PlugZap className="h-3.5 w-3.5 text-[#0057B8] dark:text-blue-400" />
                )}
                {connectionState.status === 'testing' ? 'Testando...' : 'Testar agora'}
              </button>
            </div>
          </div>
        </div>

        {/* ERP Configuration Summary */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Settings className="h-4 w-4 text-[#0057B8] dark:text-blue-400" />
              <h3 className="font-display text-sm font-bold text-[#1E293B] dark:text-[#F8FAFC]">
                Configuração Ativa do ERP
              </h3>
            </div>
            <button
              type="button"
              onClick={onOpenConfig}
              className="text-xs font-semibold text-[#0057B8] dark:text-blue-400 hover:underline cursor-pointer"
            >
              Editar configurações
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-[#0F172A]/60 p-3 sm:col-span-2">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Host / Endpoint</div>
              <div
                className="mt-0.5 font-mono font-semibold text-[#1E293B] dark:text-[#F8FAFC] truncate"
                title={config.endpoint}
              >
                {host}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-[#0F172A]/60 p-3">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Domain · License</div>
              <div className="mt-0.5 font-mono font-semibold text-[#1E293B] dark:text-[#F8FAFC] truncate">
                {config.domain} · {config.license}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-[#0F172A]/60 p-3">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Usuário (user)</div>
              <div className="mt-0.5 font-mono font-semibold text-[#1E293B] dark:text-[#F8FAFC] tabular-nums">
                {config.user}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-[#0F172A]/60 p-3">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Timeout / Intervalo</div>
              <div className="mt-0.5 font-mono font-semibold text-[#1E293B] dark:text-[#F8FAFC] tabular-nums">
                {config.timeoutSec}s · {config.intervaloSec}s
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-[#0F172A]/60 p-3">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Tentativas (Ped / Tit)</div>
              <div className="mt-0.5 font-mono font-semibold text-[#1E293B] dark:text-[#F8FAFC] tabular-nums">
                {config.confTentativas}× · {config.titTentativas}×
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Recent Operations Activity */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-6 py-4">
          <div>
            <h3 className="font-display text-sm font-bold text-[#1E293B] dark:text-[#F8FAFC]">
              Atividades Recentes
            </h3>
            <p className="text-xs text-slate-500 dark:text-[#CBD5E1] mt-0.5">
              Últimas operações registradas neste navegador
            </p>
          </div>
          {totalOps > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0057B8] dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
            >
              Ver histórico completo
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {recentOps.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="text-sm font-semibold text-[#1E293B] dark:text-[#F8FAFC]">
              Nenhuma operação registrada ainda
            </div>
            <p className="text-xs text-slate-500 dark:text-[#CBD5E1] max-w-md mx-auto">
              As emissões e consultas de título realizadas nesta estação aparecerão aqui automaticamente.
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={onOpenEmissionsHub}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0057B8] hover:bg-[#004494] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <Rocket className="h-3.5 w-3.5" />
                Acessar Hub de Emissões
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0F172A]/70 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 pl-6 pr-3 whitespace-nowrap">Data e hora</th>
                  <th className="py-3 px-3 whitespace-nowrap">Número do pedido</th>
                  <th className="py-3 px-3 whitespace-nowrap">Documento</th>
                  <th className="py-3 px-3 whitespace-nowrap">Tipo</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Valor</th>
                  <th className="py-3 px-3 whitespace-nowrap">Status</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Duração</th>
                  <th className="py-3 pl-3 pr-6 text-right whitespace-nowrap">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentOps.map((item, idx) => {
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
                        ? 'Boleto externo'
                        : item.mode === 'midia_avulsa'
                          ? `Mídia avulsa${item.produto ? ` · ${item.produto}` : ''}`
                          : item.mode === 'epj_epf'
                            ? `Pedido ${item.produto ?? 'e-PJ/e-PF'}`
                            : 'Operação';

                  return (
                    <tr
                      key={item.id || `${item.xPed}-${idx}`}
                      className="hover:bg-slate-50/80 dark:hover:bg-[#334155]/40 transition-colors"
                    >
                      <td className="py-3 pl-6 pr-3 font-mono text-slate-600 dark:text-[#CBD5E1] whitespace-nowrap tabular-nums">
                        {whenStr}
                      </td>
                      <td className="py-3 px-3 font-mono whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSelectXPed(item.xPed)}
                          title="Clique para usar este xPed no formulário"
                          className="font-semibold text-[#0057B8] dark:text-blue-400 hover:underline cursor-pointer"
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
                      <td className="py-3 px-3 text-right font-mono font-semibold text-[#1E293B] dark:text-[#F8FAFC] whitespace-nowrap tabular-nums">
                        {item.valorDisplay || '--'}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <OperationStatusTag status={item.status} />
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                        {formatDurationMs(item.durationMs)}
                      </td>
                      <td className="py-3 pl-3 pr-6 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenDetails(item.execution || null, item)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-[#CBD5E1] hover:border-[#0057B8] dark:hover:border-blue-400 hover:text-[#0057B8] dark:hover:text-blue-300 transition-colors cursor-pointer"
                        >
                          <Eye className="h-3 w-3" />
                          Ver detalhes
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
