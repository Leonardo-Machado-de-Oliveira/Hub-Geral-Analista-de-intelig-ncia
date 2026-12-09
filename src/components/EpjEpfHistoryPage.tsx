import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Eye, FileSearch, Loader2, RefreshCw, SearchCheck, X } from 'lucide-react';
import type { CompyConfig, ExecutionRecord, ToastItem } from '@/src/types/compy';
import {
  buildPedidoPayload,
  buildTituloPayload,
  callCompy,
  formatCpfCnpj,
  formatCurrencyBR,
  formatDateBR,
} from '@/src/lib/compy';
import { loadOperador } from '@/src/lib/empenhos';
import {
  EPJ_EPF_PRODUTOS,
  FILTROS_VAZIOS,
  atualizarRegistroEpjEpf,
  baixarNf,
  classificarVerificacao,
  extrairArquivoNf,
  extrairNotaFiscal,
  filtrarHistorico,
  listarHistoricoEpjEpf,
  type EpjEpfFiltros,
  type EpjEpfHistoricoRecord,
  type EpjEpfStatus,
} from '@/src/lib/epjEpf';

interface EpjEpfHistoryPageProps {
  config: CompyConfig;
  onOpenDetails: (exec: ExecutionRecord) => void;
  onNotify: (message: string, variant?: ToastItem['variant']) => void;
}

const STATUS_LABEL: Record<EpjEpfStatus, string> = {
  sucesso: 'Sucesso',
  falha: 'Falha',
  pendente: 'Pendente',
};

const STATUS_CLS: Record<EpjEpfStatus, string> = {
  sucesso:
    'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300',
  falha: 'border-red-200 bg-red-50 text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300',
  pendente:
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300',
};

const ctrlCls =
  'rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs text-[#1E293B] dark:text-[#F8FAFC] focus:border-[#0057B8] dark:focus:border-[#2563EB] focus:outline-none';

function StatusTag({ status }: { status: EpjEpfStatus }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_CLS[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

/** Arquivo da NF do registro (gravado, ou encontrado nas chamadas da execução). */
function nfDoRegistro(r: EpjEpfHistoricoRecord) {
  return r.nfArquivo ?? (r.execucao?.calls ? extrairArquivoNf(r.execucao.calls) : null);
}

function fmtDataHora(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('pt-BR');
}

export function EpjEpfHistoryPage({ config, onOpenDetails, onNotify }: EpjEpfHistoryPageProps) {
  const [records, setRecords] = useState<EpjEpfHistoricoRecord[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [filtros, setFiltros] = useState<EpjEpfFiltros>(FILTROS_VAZIOS);
  const [selecionado, setSelecionado] = useState<EpjEpfHistoricoRecord | null>(null);
  const [verificando, setVerificando] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      setRecords(await listarHistoricoEpjEpf());
    } catch (err) {
      setErro(err instanceof Error ? err.message : String(err));
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const visiveis = useMemo(() => filtrarHistorico(records, filtros), [records, filtros]);
  const contagem = useMemo(() => {
    const c = { all: records.length, EPJ: 0, EPF: 0 };
    for (const r of records) c[r.produto] += 1;
    return c;
  }, [records]);

  const setF = <K extends keyof EpjEpfFiltros>(k: K, v: EpjEpfFiltros[K]) => setFiltros((p) => ({ ...p, [k]: v }));

  const substituir = (rec: EpjEpfHistoricoRecord) => {
    setRecords((prev) => prev.map((r) => (r.id === rec.id ? rec : r)));
    setSelecionado((s) => (s && s.id === rec.id ? rec : s));
  };

  /** Consulta o pedido no COMPY (ws.Pedido) para resolver uma operação pendente. */
  const verificar = async (rec: EpjEpfHistoricoRecord) => {
    setVerificando(rec.id);
    try {
      const trace = await callCompy(config, 'ws.Pedido', 'Verificação de pendência', buildPedidoPayload(rec.identificacao));
      const v = classificarVerificacao(trace);
      const verificacoes = [
        ...(rec.verificacoes ?? []),
        { em: new Date().toISOString(), usuario: loadOperador() || '--', resultado: v.resultado },
      ];
      const patch: Partial<EpjEpfHistoricoRecord> = { verificacoes };
      if (v.status !== 'pendente') {
        patch.status = v.status;
        patch.mensagemCompy = v.resultado;
        if (v.status === 'sucesso') {
          patch.pedidoCompy = v.pedidoCompy || rec.identificacao;
          if (v.notaFiscal) patch.notaFiscal = v.notaFiscal;
          if (v.nfArquivo) patch.nfArquivo = v.nfArquivo;
          patch.erro = null;
        } else {
          patch.erro = 'Verificação: o COMPY não processou a solicitação. Nova tentativa liberada.';
        }
      }
      substituir(await atualizarRegistroEpjEpf(rec.id, patch));
      onNotify(v.resultado, v.status === 'sucesso' ? 'success' : v.status === 'falha' ? 'info' : 'warning');
    } catch (err) {
      onNotify(`Falha ao verificar: ${err instanceof Error ? err.message : String(err)}`, 'danger');
    } finally {
      setVerificando(null);
    }
  };

  /** Consulta ws.Titulo e ws.Pedido de um pedido confirmado para obter a NF emitida. */
  const buscarNf = async (rec: EpjEpfHistoricoRecord) => {
    setVerificando(rec.id);
    try {
      const calls = [
        await callCompy(
          config,
          'ws.Titulo',
          'Busca da NF',
          buildTituloPayload(rec.identificacao, rec.clienteTipo, rec.clienteDoc)
        ),
        await callCompy(config, 'ws.Pedido', 'Busca da NF', buildPedidoPayload(rec.identificacao)),
      ];
      const arquivo = extrairArquivoNf(calls);
      const numero = extrairNotaFiscal({ calls }) ?? rec.notaFiscal ?? null;
      const falhou = calls.every((c) => c.interpretacao.tipo !== 'ok');
      const resultado = arquivo
        ? `NF encontrada (campo ${arquivo.campo}).`
        : falhou
          ? `Não foi possível consultar o COMPY: ${calls[0].interpretacao.msg}`
          : 'NF ainda não disponível no retorno do COMPY.';
      const patch: Partial<EpjEpfHistoricoRecord> = {
        verificacoes: [
          ...(rec.verificacoes ?? []),
          { em: new Date().toISOString(), usuario: loadOperador() || '--', resultado: `Busca da NF: ${resultado}` },
        ],
      };
      if (arquivo) {
        patch.nfArquivo = arquivo;
        patch.avisos = (rec.avisos ?? []).filter((a) => !/arquivo da NF|número da NF/.test(a));
      }
      if (numero) patch.notaFiscal = numero;
      const atualizado = await atualizarRegistroEpjEpf(rec.id, patch);
      substituir(atualizado);
      onNotify(resultado, arquivo ? 'success' : 'warning');
      if (arquivo) await baixarNf(arquivo, rec.identificacao, onNotify);
    } catch (err) {
      onNotify(`Falha ao buscar a NF: ${err instanceof Error ? err.message : String(err)}`, 'danger');
    } finally {
      setVerificando(null);
    }
  };

  const abas: Array<{ id: EpjEpfFiltros['produto']; label: string; n: number }> = [
    { id: 'all', label: 'Todos', n: contagem.all },
    { id: 'EPJ', label: 'e-PJ', n: contagem.EPJ },
    { id: 'EPF', label: 'e-PF', n: contagem.EPF },
  ];

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#1E293B] dark:text-[#F8FAFC]">
              Histórico de pedidos e-PJ / e-PF
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-[#CBD5E1]">
              Todas as tentativas de geração, gravadas no servidor do Hub. Mais recentes primeiro.
            </p>
          </div>
          <button
            type="button"
            onClick={carregar}
            disabled={carregando}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#334155] disabled:opacity-50 cursor-pointer"
          >
            {carregando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Atualizar
          </button>
        </div>

        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Produto">
          {abas.map((a) => (
            <button
              key={a.id}
              type="button"
              role="tab"
              aria-selected={filtros.produto === a.id}
              onClick={() => setF('produto', a.id)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                filtros.produto === a.id
                  ? 'bg-[#0057B8] text-white dark:bg-[#2563EB]'
                  : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-50 dark:hover:bg-[#334155]'
              }`}
            >
              {a.label} <span className="opacity-75 tabular-nums">({a.n})</span>
            </button>
          ))}
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            De
            <input type="date" value={filtros.de} onChange={(e) => setF('de', e.target.value)} className={`${ctrlCls} mt-1 w-full`} />
          </label>
          <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Até
            <input type="date" value={filtros.ate} onChange={(e) => setF('ate', e.target.value)} className={`${ctrlCls} mt-1 w-full`} />
          </label>
          <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Protocolo
            <input
              type="text"
              value={filtros.protocolo}
              onChange={(e) => setF('protocolo', e.target.value)}
              placeholder="12345678"
              className={`${ctrlCls} mt-1 w-full font-mono`}
            />
          </label>
          <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Cliente (CPF/CNPJ)
            <input
              type="text"
              value={filtros.cliente}
              onChange={(e) => setF('cliente', e.target.value)}
              placeholder="Somente números"
              className={`${ctrlCls} mt-1 w-full font-mono`}
            />
          </label>
          <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Status
            <select
              value={filtros.status}
              onChange={(e) => setF('status', e.target.value as EpjEpfFiltros['status'])}
              className={`${ctrlCls} mt-1 w-full`}
            >
              <option value="all">Todos</option>
              <option value="sucesso">Sucesso</option>
              <option value="pendente">Pendente</option>
              <option value="falha">Falha</option>
            </select>
          </label>
        </div>
        {(filtros.de || filtros.ate || filtros.protocolo || filtros.cliente || filtros.status !== 'all') && (
          <button
            type="button"
            onClick={() => setFiltros({ ...FILTROS_VAZIOS, produto: filtros.produto })}
            className="text-xs font-semibold text-[#0057B8] dark:text-blue-400 hover:underline cursor-pointer"
          >
            Limpar filtros
          </button>
        )}
      </section>

      {erro && (
        <div className="rounded-xl border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs font-semibold text-red-800 dark:text-red-300">
          {erro}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 dark:bg-[#0F172A]/60 text-left text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <tr>
              <th className="py-3 pl-5 pr-3">Data/hora</th>
              <th className="px-3">Produto</th>
              <th className="px-3">Identificação</th>
              <th className="px-3">Cliente</th>
              <th className="px-3">Vencimento</th>
              <th className="px-3">NF</th>
              <th className="px-3">Usuário</th>
              <th className="px-3">Status</th>
              <th className="px-3 pr-5 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {visiveis.length === 0 && (
              <tr>
                <td colSpan={9} className="py-10 text-center text-slate-500 dark:text-slate-400">
                  {carregando ? 'Carregando...' : 'Nenhuma operação encontrada.'}
                </td>
              </tr>
            )}
            {visiveis.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50/80 dark:hover:bg-[#334155]/40">
                <td className="py-3 pl-5 pr-3 font-mono whitespace-nowrap tabular-nums text-slate-600 dark:text-[#CBD5E1]">
                  {fmtDataHora(r.criadoEm)}
                </td>
                <td className="px-3 font-semibold">{EPJ_EPF_PRODUTOS[r.produto]?.label ?? r.produto}</td>
                <td className="px-3 font-mono">{r.identificacao}</td>
                <td className="px-3 font-mono whitespace-nowrap">{r.clienteDoc ? formatCpfCnpj(r.clienteDoc) : '--'}</td>
                <td className="px-3 font-mono whitespace-nowrap">{r.vencimento ? formatDateBR(r.vencimento) : '--'}</td>
                <td className="px-3 font-mono whitespace-nowrap">
                  {r.notaFiscal ||
                    (r.status !== 'sucesso' ? '--' : nfDoRegistro(r) ? 'disponível' : (
                      <span className="text-amber-700 dark:text-amber-400">pendente</span>
                    ))}
                </td>
                <td className="px-3">{r.usuario}</td>
                <td className="px-3">
                  <StatusTag status={r.status} />
                </td>
                <td className="px-3 pr-5">
                  <div className="flex justify-end gap-1.5">
                    {r.status === 'pendente' && (
                      <button
                        type="button"
                        onClick={() => verificar(r)}
                        disabled={verificando !== null}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-300 dark:border-amber-700 px-2 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 disabled:opacity-50 cursor-pointer"
                      >
                        {verificando === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <SearchCheck className="h-3 w-3" />}
                        Verificar no COMPY
                      </button>
                    )}
                    {r.status === 'sucesso' && nfDoRegistro(r) && (
                      <button
                        type="button"
                        onClick={() => baixarNf(nfDoRegistro(r)!, r.identificacao, onNotify)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-700 px-2 py-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                      >
                        <Download className="h-3 w-3" />
                        Baixar NF
                      </button>
                    )}
                    {r.status === 'sucesso' && !nfDoRegistro(r) && (
                      <button
                        type="button"
                        onClick={() => buscarNf(r)}
                        disabled={verificando !== null}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-300 dark:border-amber-700 px-2 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 disabled:opacity-50 cursor-pointer"
                      >
                        {verificando === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <FileSearch className="h-3 w-3" />}
                        Buscar NF no COMPY
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelecionado(r)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#334155] cursor-pointer"
                    >
                      <Eye className="h-3 w-3" />
                      Detalhes
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selecionado && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={() => setSelecionado(null)}>
          <aside
            className="h-full w-full max-w-lg overflow-y-auto bg-white dark:bg-[#1E293B] p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
            aria-label="Detalhes da operação"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#1E293B] dark:text-[#F8FAFC]">{selecionado.identificacao}</h3>
                <div className="mt-1">
                  <StatusTag status={selecionado.status} />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelecionado(null)}
                aria-label="Fechar"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-[#334155] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <dl className="grid grid-cols-[150px_1fr] gap-x-3 gap-y-2 text-xs">
              {(
                [
                  ['Data/hora', fmtDataHora(selecionado.criadoEm)],
                  ['Última atualização', fmtDataHora(selecionado.atualizadoEm)],
                  ['Usuário', selecionado.usuario],
                  ['Usuário da API', selecionado.usuarioApi || '--'],
                  ['Produto', EPJ_EPF_PRODUTOS[selecionado.produto]?.label ?? selecionado.produto],
                  ['Código do produto', selecionado.codigoProduto ?? '--'],
                  ['Protocolo', selecionado.protocolo],
                  ['Identificação', selecionado.identificacao],
                  ['Cliente', selecionado.clienteDoc ? formatCpfCnpj(selecionado.clienteDoc) : '--'],
                  [
                    'Valor do produto',
                    typeof selecionado.valorProduto === 'number' && selecionado.valorProduto > 0
                      ? formatCurrencyBR(selecionado.valorProduto)
                      : typeof selecionado.desconto === 'number' && selecionado.desconto > 0
                        ? `Desconto: ${formatCurrencyBR(selecionado.desconto)}`
                        : '--',
                  ],
                  ['Condição de pagamento', selecionado.condicaoPagamento || '--'],
                  ['Vencimento', selecionado.vencimento ? formatDateBR(selecionado.vencimento) : '--'],
                  ['Pedido no COMPY', selecionado.pedidoCompy || '--'],
                  ['Faturamento (NF)', selecionado.faturar ? 'Solicitado (faturar = true)' : 'Não solicitado'],
                  ['Número da NF', selecionado.notaFiscal || (selecionado.status === 'sucesso' && selecionado.faturar ? 'Não informado pelo COMPY · conferir' : '--')],
                  ['Arquivo da NF', nfDoRegistro(selecionado) ? `Disponível (${nfDoRegistro(selecionado)!.tipo} · campo ${nfDoRegistro(selecionado)!.campo})` : selecionado.status === 'sucesso' ? 'Ainda não obtido' : '--'],
                  ['Retorno do COMPY', selecionado.mensagemCompy || '--'],
                  ['Erro', selecionado.erro || '--'],
                ] as Array<[string, string | number]>
              ).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="font-semibold text-slate-500 dark:text-slate-400">{k}</dt>
                  <dd className="font-mono break-words text-[#1E293B] dark:text-[#F8FAFC] whitespace-pre-wrap">{String(v)}</dd>
                </div>
              ))}
            </dl>

            {selecionado.avisos && selecionado.avisos.length > 0 && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                {selecionado.avisos.map((a, i) => (
                  <div key={i}>{a}</div>
                ))}
              </div>
            )}

            {selecionado.verificacoes && selecionado.verificacoes.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">Verificações no COMPY</div>
                {selecionado.verificacoes.map((v, i) => (
                  <div key={i} className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs">
                    <span className="font-mono">{fmtDataHora(v.em)}</span> · {v.usuario} · {v.resultado}
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              {selecionado.status === 'pendente' && (
                <button
                  type="button"
                  onClick={() => verificar(selecionado)}
                  disabled={verificando !== null}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-700 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300 disabled:opacity-50 cursor-pointer"
                >
                  {verificando === selecionado.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <SearchCheck className="h-3.5 w-3.5" />}
                  Verificar no COMPY
                </button>
              )}
              {selecionado.status === 'sucesso' && nfDoRegistro(selecionado) && (
                <button
                  type="button"
                  onClick={() => baixarNf(nfDoRegistro(selecionado)!, selecionado.identificacao, onNotify)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Baixar NF
                </button>
              )}
              {selecionado.status === 'sucesso' && (
                <button
                  type="button"
                  onClick={() => buscarNf(selecionado)}
                  disabled={verificando !== null}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-700 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300 disabled:opacity-50 cursor-pointer"
                >
                  {verificando === selecionado.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSearch className="h-3.5 w-3.5" />}
                  {nfDoRegistro(selecionado) ? 'Buscar NF de novo' : 'Buscar NF no COMPY'}
                </button>
              )}
              {selecionado.execucao && (
                <button
                  type="button"
                  onClick={() => {
                    const exec = selecionado.execucao as ExecutionRecord;
                    setSelecionado(null);
                    onOpenDetails(exec);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0057B8] dark:bg-[#2563EB] px-3 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Ver chamadas ao COMPY
                </button>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
