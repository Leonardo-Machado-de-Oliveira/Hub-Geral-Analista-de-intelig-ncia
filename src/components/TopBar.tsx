import { Loader2, Menu, Moon, PlugZap, Settings, Sun } from 'lucide-react';
import type { CompyConnectionState, NavSection, ThemeMode } from '@/src/types/compy';

interface TopBarProps {
  activeSection: NavSection;
  emissionsHubOpen: boolean;
  connectionState: CompyConnectionState;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onTestConnection: () => void;
  onOpenConfig: () => void;
  onOpenMobileMenu: () => void;
}

const SECTION_TITLES: Record<NavSection, string> = {
  overview: 'Visão Geral',
  generate: 'Emissão de Boleto Externo',
  query: 'Consulta de Títulos',
  midia_avulsa: 'Emissão de Mídia Avulsa',
  epj_epf: 'Pedidos e-PJ / e-PF',
  epj_epf_historico: 'Histórico e-PJ / e-PF',
  bulk_correcao: 'Correção de Pedidos em Massa',
  empenhos: 'Gestão de Empenhos',
  history: 'Histórico de Operações',
  diagnostics: 'Diagnósticos e Logs',
};

export function TopBar({
  activeSection,
  emissionsHubOpen,
  connectionState,
  theme,
  onToggleTheme,
  onTestConnection,
  onOpenConfig,
  onOpenMobileMenu,
}: TopBarProps) {
  const isTesting = connectionState.status === 'testing';
  const pageTitle = emissionsHubOpen ? 'Hub de Emissões' : SECTION_TITLES[activeSection];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-sm transition-colors">
      <div className="flex h-16 items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Left: Mobile toggle + Breadcrumb */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Abrir menu lateral"
            className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#334155] cursor-pointer"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="hidden sm:inline text-slate-400 dark:text-slate-500 whitespace-nowrap">
              Hub Geral
            </span>
            <span className="hidden sm:inline text-slate-300 dark:text-slate-700" aria-hidden="true">
              /
            </span>
            <h1 className="font-display text-base font-bold text-[#1E293B] dark:text-[#F8FAFC] truncate">
              {pageTitle}
            </h1>
          </div>
        </div>

        {/* Right: Compy status + Test connection + Theme toggle + Settings */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <div className="hidden xl:flex items-center gap-2 text-xs text-slate-600 dark:text-[#CBD5E1] mr-1">
            <span>Compy:</span>
            <span
              className={`font-semibold whitespace-nowrap ${
                connectionState.status === 'ok'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : connectionState.status === 'error' || connectionState.status === 'cors_error'
                    ? 'text-red-700 dark:text-red-400'
                    : connectionState.status === 'testing'
                      ? 'text-[#0057B8] dark:text-blue-400'
                      : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {connectionState.message}
            </span>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Ativar Modo Claro' : 'Ativar Modo Escuro'}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#334155] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            ) : (
              <Moon className="h-3.5 w-3.5 text-slate-600 shrink-0" />
            )}
            <span className="hidden sm:inline">
              {theme === 'dark' ? 'Modo Claro' : 'Modo Escuro'}
            </span>
          </button>

          <button
            type="button"
            onClick={onTestConnection}
            disabled={isTesting}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#334155] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isTesting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0057B8] dark:text-blue-400" />
            ) : (
              <PlugZap className="h-3.5 w-3.5 text-[#0057B8] dark:text-blue-400" />
            )}
            <span className="hidden md:inline">
              {isTesting ? 'Testando...' : 'Testar conexão'}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenConfig}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0057B8] hover:bg-[#004494] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Configurações</span>
          </button>
        </div>
      </div>
    </header>
  );
}
