import {
  Activity,
  FileCheck2,
  History,
  ScrollText,
  Home,
  PencilLine,
  Rocket,
  Search,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { CompyConfig, CompyConnectionState, NavSection } from '@/src/types/compy';
import { extractConfigHost } from '@/src/lib/compy';

interface SidebarProps {
  activeSection: NavSection;
  emissionsHubOpen: boolean;
  onNavigate: (section: NavSection) => void;
  onOpenEmissionsHub: () => void;
  config: CompyConfig;
  connectionState: CompyConnectionState;
  onOpenConfig: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

type SidebarItem =
  | {
      kind: 'section';
      id: NavSection;
      label: string;
      icon: typeof Home;
    }
  | {
      kind: 'hub';
      id: 'emissions_hub';
      label: string;
      icon: typeof Rocket;
    }
  | {
      kind: 'action';
      id: 'config_action';
      label: string;
      icon: typeof Settings;
    };

const NAV_GROUPS: Array<{ label: string; items: SidebarItem[] }> = [
  {
    label: 'Principal',
    items: [
      { kind: 'section', id: 'overview', label: 'Visão Geral', icon: Home },
      { kind: 'hub', id: 'emissions_hub', label: 'Hub de Emissões', icon: Rocket },
      { kind: 'section', id: 'query', label: 'Consulta de Títulos', icon: Search },
      { kind: 'section', id: 'history', label: 'Histórico de Operações', icon: History },
      { kind: 'section', id: 'epj_epf_historico', label: 'Histórico e-PJ / e-PF', icon: ScrollText },
    ],
  },
  {
    label: 'Soluções em Massa',
    items: [
      {
        kind: 'section',
        id: 'bulk_correcao',
        label: 'Correção de Pedidos em Massa',
        icon: PencilLine,
      },
      {
        kind: 'section',
        id: 'empenhos',
        label: 'Gestão de Empenhos',
        icon: FileCheck2,
      },
    ],
  },
  {
    label: 'Sistema',
    items: [
      { kind: 'section', id: 'diagnostics', label: 'Diagnósticos e Logs', icon: Activity },
      { kind: 'action', id: 'config_action', label: 'Configurações', icon: Settings },
    ],
  },
];

export function Sidebar({
  activeSection,
  emissionsHubOpen,
  onNavigate,
  onOpenEmissionsHub,
  config,
  connectionState,
  onOpenConfig,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const host = extractConfigHost(config);
  const isInEmissionsFlow =
    emissionsHubOpen ||
    activeSection === 'generate' ||
    activeSection === 'midia_avulsa' ||
    activeSection === 'epj_epf';

  const navContent = (
    <div className="flex h-full flex-col bg-white dark:bg-[#020817] text-[#1E293B] dark:text-[#F8FAFC] select-none transition-colors">
      {/* Brand Header */}
      <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80 px-5 py-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0057B8] dark:bg-[#2563EB] text-white shadow-xs">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="font-display text-sm font-bold tracking-tight text-[#1E293B] dark:text-[#F8FAFC] truncate">
              Hub Geral
            </div>
            <div className="text-[11px] text-slate-500 dark:text-[#CBD5E1]/80 truncate">
              Analista de Inteligência · Safeweb
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Fechar menu"
          className="lg:hidden rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#334155] dark:hover:text-white cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-5 px-3 py-5 overflow-y-auto wire-scroll" aria-label="Menu principal">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="space-y-1">
            <div className="px-3 pb-1.5 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
              {group.label}
            </div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active =
                item.kind === 'hub'
                  ? isInEmissionsFlow
                  : item.kind === 'section'
                    ? !emissionsHubOpen && activeSection === item.id
                    : false;

              const handleClick = () => {
                if (item.kind === 'hub') {
                  onOpenEmissionsHub();
                } else if (item.kind === 'action') {
                  onOpenConfig();
                } else {
                  onNavigate(item.id);
                }
                onCloseMobile();
              };

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={handleClick}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors text-left cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#0057B8]/10 text-[#0057B8] font-semibold dark:bg-[#2563EB]/20 dark:text-blue-300'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-[#1E293B] dark:text-[#CBD5E1] dark:hover:bg-[#334155]/70 dark:hover:text-white'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active
                        ? 'text-[#0057B8] dark:text-blue-400'
                        : 'text-slate-400 dark:text-slate-400'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Bottom ERP Context */}
      <div className="border-t border-slate-200 dark:border-slate-800/80 p-3.5">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0F172A]/70 px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>Compy (CORS)</span>
            <span
              className={`font-semibold ${
                connectionState.status === 'ok'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : connectionState.status === 'error' || connectionState.status === 'cors_error'
                    ? 'text-red-700 dark:text-red-400'
                    : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {connectionState.status === 'ok'
                ? 'Conectado'
                : connectionState.status === 'testing'
                  ? 'Testando'
                  : connectionState.status === 'cors_error' || connectionState.status === 'error'
                    ? 'Atenção'
                    : 'Aguardando'}
            </span>
          </div>
          <div
            className="mt-1 font-mono text-xs font-medium text-[#1E293B] dark:text-[#F8FAFC] truncate"
            title={config.endpoint}
          >
            {host}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {config.domain} · lic. {config.license} · {config.user}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-r border-slate-200 dark:border-slate-800">
        <div className="sticky top-0 h-screen w-64">{navContent}</div>
      </aside>

      {/* Mobile / Tablet Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full shadow-2xl border-r border-slate-200 dark:border-slate-800">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
