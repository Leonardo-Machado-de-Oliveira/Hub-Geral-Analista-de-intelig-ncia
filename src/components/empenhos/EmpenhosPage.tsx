import { useMemo, useState } from 'react';
import { ClipboardPaste, FileText, Inbox, Search, UserRound } from 'lucide-react';
import type { CompyConfig, ToastItem } from '@/src/types/compy';
import {
  ETAPAS,
  STATUS_LABEL,
  calcularStatus,
  encontrarDuplicado,
  etapaAtual,
  hashTexto,
  loadEmpenhos,
  loadOperador,
  novoEmpenho,
  parseEmpenhoEmail,
  saveEmpenhos,
  saveOperador,
  salvarAnexo,
  totalEsperado,
  type EmpenhoRecord,
  type EmpenhoStatus,
  type ParseEmpenhoResult,
} from '@/src/lib/empenhos';
import {
  formatCpfCnpj,
  formatCurrencyBR,
  formatDateBR,
  formatDateYMD,
  getTodayLocalMidnight,
  parseYMDLocal,
} from '@/src/lib/compy';
import { Aviso, EmpenhoStatusPill, cls } from '@/src/components/empenhos/ui';
import { EmpenhoDetalhe } from '@/src/components/empenhos/EmpenhoDetalhe';

interface EmpenhosPageProps {
  config: CompyConfig;
  onNotify: (message: string, variant?: ToastItem['variant']) => void;
  onCopy: (text: string, label: string) => void;
}

const CAMPO_LABEL: Record<string, string> = {
  oc: 'Ordem de Compra',
  protocolos: 'Protocolo(s)',
  modelo: 'Modelo',
  formaPagamento: 'Forma de pagamento',
  valor: 'Valor',
  vencimentoRaw: 'Vencimento',
  cnpj: 'CNPJ para faturamento',
  razaoSocial: 'Razão Social',
  retencaoIR: 'Retenção de IR 4,80%',
};

export function EmpenhosPage({ config, onNotify, onCopy }: EmpenhosPageProps) {
  const [lista, setLista] = useState<EmpenhoRecord[]>(() => loadEmpenhos());
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);
  const [operador, setOperador] = useState(() => loadOperador());
  const [filtro, setFiltro] = useState<'todos' | 'pendentes' | EmpenhoStatus>('pendentes');
  const [busca, setBusca] = useState('');

  // Importação
  const [importAberto, setImportAberto] = useState(false);
  const [assunto, setAssunto] = useState('');
  const [texto, setTexto] = useState('');
  const [recebidoEm, setRecebidoEm] = useState(() => formatDateYMD(getTodayLocalMidnight()));
  const [solicitante, setSolicitante] = useState('');
  const [anexo, setAnexo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<ParseEmpenhoResult | null>(null);
  const [aceitarDuplicado, setAceitarDuplicado] = useState(false);

  const gravar = (nova: EmpenhoRecord[]) => {
    try {
      saveEmpenhos(nova);
    } catch {
      onNotify('Não foi possível salvar no navegador (armazenamento cheio).', 'danger');
    }
  };

  const persistir = (nova: EmpenhoRecord[]) => {
    setLista(nova);
    gravar(nova);
  };

  // Atualização funcional: as etapas com várias chamadas ao ERP salvam a cada passo.
  const atualizar = (rec: EmpenhoRecord) => {
    setLista((prev) => {
      const nova = prev.map((r) => (r.id === rec.id ? rec : r));
      gravar(nova);
      return nova;
    });
  };

  const comStatus = useMemo(
    () => lista.map((r) => ({ r, status: calcularStatus(r), etapa: etapaAtual(r) })),
    [lista]
  );

  const kpis = useMemo(() => {
    const c = (s: EmpenhoStatus[]) => comStatus.filter((x) => s.includes(x.status)).length;
    return [
      { id: 'todos' as const, label: 'Total recebidos', valor: comStatus.filter((x) => x.status !== 'cancelado').length },
      { id: 'aguardando_conferencia' as const, label: 'Pendentes de conferência', valor: c(['recebido', 'aguardando_conferencia']) },
      { id: 'aguardando_correcao' as const, label: 'Pendentes de correção', valor: c(['aguardando_correcao']) },
      { id: 'aguardando_faturamento' as const, label: 'Pendentes de faturamento', valor: c(['aguardando_faturamento']) },
      { id: 'aguardando_boleto' as const, label: 'Aguardando boleto', valor: c(['aguardando_boleto']) },
      { id: 'concluido' as const, label: 'Concluídos', valor: c(['concluido']) },
      { id: 'erro' as const, label: 'Com erro', valor: c(['erro']) },
    ];
  }, [comStatus]);

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return comStatus
      .filter((x) => {
        if (filtro === 'todos') return true;
        if (filtro === 'pendentes') return !['concluido', 'cancelado'].includes(x.status);
        if (filtro === 'aguardando_conferencia') return x.status === 'recebido' || x.status === 'aguardando_conferencia';
        return x.status === filtro;
      })
      .filter((x) => {
        if (!q) return true;
        const r = x.r;
        return [r.original.oc, r.editado.razaoSocial, r.editado.cnpj, ...r.protocolos.map((p) => p.utilizado), ...r.protocolos.map((p) => p.original)]
          .join(' ')
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => b.r.criadoEm.localeCompare(a.r.criadoEm));
  }, [comStatus, filtro, busca]);

  const refRecebimento = parseYMDLocal(recebidoEm) ?? getTodayLocalMidnight();
  const duplicado = previa
    ? encontrarDuplicado(lista, hashTexto(`${assunto}\n${texto}`), previa.dados.oc, previa.dados.cnpj)
    : null;

  const interpretar = () => {
    if (!texto.trim()) {
      onNotify('Cole o texto do e-mail.', 'warning');
      return;
    }
    setPrevia(parseEmpenhoEmail(texto, assunto, refRecebimento));
    setAceitarDuplicado(false);
  };

  const registrarEmpenho = async () => {
    if (!previa) return;
    if (duplicado && !aceitarDuplicado) return;
    const origem = `${assunto}\n${texto}`;
    let rec = novoEmpenho(previa, origem, recebidoEm, solicitante.trim(), operador);
    if (anexo) {
      try {
        await salvarAnexo(rec.id, anexo);
        rec = { ...rec, anexo: { nome: anexo.name, tipo: anexo.type, tamanho: anexo.size } };
      } catch {
        onNotify('Não foi possível guardar o documento anexado; anexe novamente na conferência.', 'warning');
      }
    }
    if (duplicado) {
      rec = {
        ...rec,
        auditoria: [
          ...rec.auditoria,
          {
            em: new Date().toISOString(),
            usuario: operador || 'operador',
            acao: 'Registrado apesar de duplicidade',
            detalhe: `Semelhante ao registro ${duplicado.id} (OC ${duplicado.original.oc})`,
          },
        ],
      };
    }
    persistir([rec, ...lista]);
    setTexto('');
    setAssunto('');
    setSolicitante('');
    setAnexo(null);
    setPrevia(null);
    setImportAberto(false);
    setSelecionadoId(rec.id);
    onNotify(`Empenho OC ${rec.original.oc || '?'} registrado. Confira os dados.`, 'success');
  };

  const selecionado = selecionadoId ? lista.find((r) => r.id === selecionadoId) : null;
  if (selecionado) {
    return (
      <EmpenhoDetalhe
        registro={selecionado}
        todos={lista}
        config={config}
        operador={operador}
        onChange={atualizar}
        onVoltar={() => setSelecionadoId(null)}
        onNotify={onNotify}
        onCopy={onCopy}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Indicadores */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {kpis.map((k) => (
          <button
            key={k.id}
            type="button"
            onClick={() => setFiltro(k.id)}
            className={`text-left rounded-2xl border px-4 py-3 transition-colors cursor-pointer ${
              filtro === k.id
                ? 'border-[#0057B8] dark:border-[#2563EB] bg-[#0057B8]/5 dark:bg-[#2563EB]/10'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] hover:bg-slate-50 dark:hover:bg-[#334155]/40'
            }`}
          >
            <div className="font-display text-2xl font-bold tabular-nums text-[#1E293B] dark:text-[#F8FAFC]">{k.valor}</div>
            <div className="mt-0.5 text-[11px] leading-tight text-slate-500 dark:text-[#CBD5E1]">{k.label}</div>
          </button>
        ))}
      </div>

      {/* Novo empenho */}
      <section className={cls.card}>
        <div className={cls.cardHeader}>
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0057B8]/10 dark:bg-[#2563EB]/15 text-[#0057B8] dark:text-[#60A5FA]">
              <Inbox className="h-4 w-4" />
            </div>
            <div>
              <h2 className={cls.title}>Gestão de empenhos</h2>
              <p className={cls.subtitle}>
                Cole o e-mail recebido na caixa empenho@safeweb.com.br, confira, corrija os pedidos, fature no ERP e busque o boleto.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-[#CBD5E1]">
              <UserRound className="h-3.5 w-3.5" />
              <input
                value={operador}
                onChange={(e) => {
                  setOperador(e.target.value);
                  saveOperador(e.target.value);
                }}
                placeholder="Seu nome (histórico)"
                className={`${cls.input} !w-44 !py-1.5 !text-xs`}
              />
            </label>
            <button type="button" className={cls.btnPrimary} onClick={() => setImportAberto((v) => !v)}>
              <ClipboardPaste className="h-4 w-4" />
              {importAberto ? 'Fechar' : 'Novo empenho'}
            </button>
          </div>
        </div>

        {importAberto && (
          <div className="p-6 space-y-4">
            <Aviso tipo="info">
              No Outlook, abra o e-mail, selecione o conteúdo (Ctrl+A) e copie (Ctrl+C). Cole abaixo junto com o assunto e anexe o
              documento da OC/empenho. Nada é alterado no ERP nesta etapa.
            </Aviso>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-3">
                <label className={cls.label}>Assunto do e-mail</label>
                <input
                  className={cls.input}
                  value={assunto}
                  onChange={(e) => setAssunto(e.target.value)}
                  placeholder="NF EMPENHO 1799 - PROTOCOLO 1011111640, 1011111730 - DEPARTAMENTO ..."
                />
              </div>
              <div>
                <label className={cls.label}>Data de recebimento</label>
                <input type="date" className={cls.input} value={recebidoEm} onChange={(e) => setRecebidoEm(e.target.value)} />
              </div>
              <div>
                <label className={cls.label}>Solicitante (opcional)</label>
                <input className={cls.input} value={solicitante} onChange={(e) => setSolicitante(e.target.value)} placeholder="Ex.: Cristina / Prefeitura" />
              </div>
              <div>
                <label className={cls.label}>Documento da OC/empenho (PDF)</label>
                <input
                  type="file"
                  accept="application/pdf,image/*"
                  onChange={(e) => setAnexo(e.target.files?.[0] ?? null)}
                  className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-2 file:rounded-lg file:border-0 file:bg-slate-100 dark:file:bg-slate-800 file:px-3 file:py-1.5 file:text-xs file:font-semibold"
                />
              </div>
              <div className="sm:col-span-3">
                <label className={cls.label}>
                  Corpo do e-mail <span className="text-red-600">*</span>
                </label>
                <textarea
                  className={`${cls.input} font-mono`}
                  rows={10}
                  value={texto}
                  onChange={(e) => {
                    setTexto(e.target.value);
                    setPrevia(null);
                  }}
                  placeholder={'Ordem de Compra: 1799\nProtocolo: 1011111640, 1011111730, 1011111844\nModelo: e-CPF A1\nForma de Pagamento: Boleto\nValor: R$ 420,00\nVencimento: 24/08/2026\nCNPJ para faturamento: 90.940.172/0001-38\nRazão Social: ...\nDeverá ser Retido IR de 4,80%? Não'}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={cls.btnSecondary} onClick={interpretar}>
                <FileText className="h-3.5 w-3.5" /> Interpretar e-mail
              </button>
            </div>

            {previa && (
              <div className="space-y-3">
                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-sm">
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {[
                        ['oc', previa.dados.oc],
                        ['protocolos', previa.dados.protocolos.join(', ')],
                        ['modelo', previa.dados.modelo],
                        ['formaPagamento', previa.dados.formaPagamento],
                        [
                          'valor',
                          previa.dados.valor !== null
                            ? `${formatCurrencyBR(previa.dados.valor)} (${previa.dados.modoValor === 'unitario' ? 'unitário' : 'total'})`
                            : '',
                        ],
                        [
                          'vencimentoRaw',
                          previa.dados.vencimentoRaw
                            ? `${previa.dados.vencimentoRaw}${previa.dados.vencimentoYmd ? ` → ${formatDateBR(previa.dados.vencimentoYmd)}` : ''}`
                            : '',
                        ],
                        ['cnpj', previa.dados.cnpj ? formatCpfCnpj(previa.dados.cnpj) : previa.dados.cnpjRaw],
                        ['razaoSocial', previa.dados.razaoSocial],
                        ['retencaoIR', previa.dados.retencaoIR === null ? '' : previa.dados.retencaoIR ? 'Sim' : 'Não'],
                      ].map(([k, v]) => {
                        const falta = previa.faltando.includes(k as never) || !v;
                        return (
                          <tr key={k} className={falta ? 'bg-amber-50/70 dark:bg-amber-950/20' : ''}>
                            <td className="px-3 py-2 text-xs font-semibold text-slate-500 dark:text-slate-400 w-56">{CAMPO_LABEL[k]}</td>
                            <td className="px-3 py-2 text-[#1E293B] dark:text-[#F8FAFC]">
                              {v || <span className="text-amber-700 dark:text-amber-300 text-xs">não encontrado — preencher na conferência</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {previa.avisos.map((a, i) => (
                  <Aviso key={i} tipo="warn">
                    {a}
                  </Aviso>
                ))}
                {duplicado && (
                  <Aviso tipo="erro">
                    <div className="font-semibold">Possível duplicidade</div>
                    Já existe o registro da OC {duplicado.original.oc} ({STATUS_LABEL[calcularStatus(duplicado)]}, recebido em{' '}
                    {formatDateBR(duplicado.recebidoEm)}).{' '}
                    <button type="button" className="underline font-semibold" onClick={() => setSelecionadoId(duplicado.id)}>
                      Abrir registro existente
                    </button>
                    <label className="mt-2 flex items-center gap-2">
                      <input type="checkbox" checked={aceitarDuplicado} onChange={(e) => setAceitarDuplicado(e.target.checked)} />
                      Registrar mesmo assim (ex.: novo pedido de correção da mesma OC)
                    </label>
                  </Aviso>
                )}
                <button
                  type="button"
                  className={cls.btnPrimary}
                  disabled={Boolean(duplicado) && !aceitarDuplicado}
                  onClick={registrarEmpenho}
                >
                  Registrar empenho
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Lista */}
      <section className={cls.card}>
        <div className={cls.cardHeader}>
          <div>
            <h2 className={cls.title}>Empenhos</h2>
            <p className={cls.subtitle}>
              {filtrados.length} registro(s) · filtro:{' '}
              {filtro === 'todos' ? 'todos' : filtro === 'pendentes' ? 'pendentes' : STATUS_LABEL[filtro]}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select className={`${cls.input} !w-auto !py-1.5 !text-xs`} value={filtro} onChange={(e) => setFiltro(e.target.value as typeof filtro)}>
              <option value="pendentes">Pendentes</option>
              <option value="todos">Todos</option>
              {(Object.keys(STATUS_LABEL) as EmpenhoStatus[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
            <div className="relative">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                className={`${cls.input} !w-56 !py-1.5 !pl-8 !text-xs`}
                placeholder="OC, protocolo, CNPJ, razão social"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className={cls.th}>OC</th>
                <th className={cls.th}>Recebido</th>
                <th className={cls.th}>Razão social</th>
                <th className={cls.th}>Protocolos</th>
                <th className={cls.th}>Valor</th>
                <th className={cls.th}>Etapa</th>
                <th className={cls.th}>Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filtrados.map(({ r, status, etapa }) => {
                const total = totalEsperado(r.editado, r.protocolos.length);
                return (
                  <tr
                    key={r.id}
                    onClick={() => setSelecionadoId(r.id)}
                    className="cursor-pointer hover:bg-slate-100/60 dark:hover:bg-[#334155]/60 transition-colors"
                  >
                    <td className={`${cls.td} ${cls.mono} font-semibold text-[#1E293B] dark:text-[#F8FAFC]`}>{r.original.oc || '--'}</td>
                    <td className={`${cls.td} text-xs text-slate-600 dark:text-[#CBD5E1]`}>{formatDateBR(r.recebidoEm)}</td>
                    <td className={`${cls.td} text-xs text-[#1E293B] dark:text-[#F8FAFC]`}>
                      {r.editado.razaoSocial || '--'}
                      <div className="font-mono text-[11px] text-slate-500">{r.editado.cnpj ? formatCpfCnpj(r.editado.cnpj) : ''}</div>
                    </td>
                    <td className={`${cls.td} ${cls.mono} text-slate-600 dark:text-[#CBD5E1]`}>
                      {r.protocolos.map((p) => p.utilizado).join(', ')}
                    </td>
                    <td className={`${cls.td} ${cls.mono} tabular-nums`}>{total !== null ? formatCurrencyBR(total) : '--'}</td>
                    <td className={`${cls.td} text-xs text-slate-600 dark:text-[#CBD5E1]`}>
                      {status === 'concluido' || status === 'cancelado' ? '—' : `${etapa + 1}/9 · ${ETAPAS[etapa]}`}
                    </td>
                    <td className={cls.td}>
                      <EmpenhoStatusPill status={status} />
                    </td>
                  </tr>
                );
              })}
              {filtrados.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    Nenhum empenho neste filtro. Use “Novo empenho” para registrar um e-mail recebido.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
