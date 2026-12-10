import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  Send,
  Square,
} from 'lucide-react';
import type { CompyConfig, ExecutionRecord, FormInputs, ToastItem } from '@/src/types/compy';
import {
  extractConfigHost,
  formatCpfCnpj,
  formatCurrencyBR,
  formatDateBR,
  formatDateYMD,
  getTodayLocalMidnight,
  onlyDigits,
  parseValorBR,
  validateCpfCnpj,
} from '@/src/lib/compy';
import {
  MIDIA_PRODUTOS,
  MIDIA_QTD_MAX,
  buildMidiaSavePedidoPayload,
  calcularComposicao,
  objetivoDoPedido,
  encontrarProximoMidiaLivre,
  montarComponentes,
  rotuloSelecao,
  loadMidiaParams,
  loadMidiaPrecos,
  saveMidiaParams,
  saveMidiaPrecos,
  saveUltimoMidia,
  validateMidiaPedido,
  type MidiaParams,
  type MidiaProdutoId,
  type MidiaSelecao,
} from '@/src/lib/midiaAvulsa';
import type { CreateFlowOverride } from '@/src/App';
import { ExecutionStepper } from '@/src/components/ExecutionStepper';
import { OperationResultSummary } from '@/src/components/OperationResultSummary';

interface MidiaAvulsaPageProps {
  config: CompyConfig;
  isRunning: boolean;
  currentExecution: ExecutionRecord | null;
  onSubmit: (override: CreateFlowOverride) => void;
  onStopExecution: () => void;
  onOpenDetails: (exec: ExecutionRecord) => void;
  onOpenBoleto: (link: string) => void;
  onDownloadBoleto: (link: string, xPed: string) => void;
  onCopy?: (text: string, label: string) => void;
  onBackToHub?: () => void;
  onNotify: (message: string, variant?: ToastItem['variant']) => void;
}

function vencimentoPadrao(): string {
  const d = getTodayLocalMidnight();
  d.setDate(d.getDate() + 2);
  return formatDateYMD(d);
}

const inputCls =
  'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 text-sm text-[#1E293B] dark:text-[#F8FAFC] focus:border-[#0057B8] dark:focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-[#0057B8]/20 dark:focus:ring-blue-500/25 disabled:bg-slate-50 dark:disabled:bg-slate-900/50';

export function MidiaAvulsaPage({
  config,
  isRunning,
  currentExecution,
  onSubmit,
  onStopExecution,
  onOpenDetails,
  onOpenBoleto,
  onDownloadBoleto,
  onCopy,
  onBackToHub,
  onNotify,
}: MidiaAvulsaPageProps) {
  const host = extractConfigHost(config);

  // Numeração
  const [xPed, setXPed] = useState('');
  const [numero, setNumero] = useState<number | null>(null);
  const [buscandoNumero, setBuscandoNumero] = useState(false);
  const [numeroMsg, setNumeroMsg] = useState<string | null>(null);
  const numeroAbortRef = useRef<AbortController | null>(null);

  // Formulário
  const [clienteDoc, setClienteDoc] = useState('');
  const [selecao, setSelecao] = useState<MidiaSelecao>({});
  const [vencYmd, setVencYmd] = useState(vencimentoPadrao);
  const [errors, setErrors] = useState<string[]>([]);

  // Configurações opcionais
  const [showAvancado, setShowAvancado] = useState(false);
  const [precos, setPrecos] = useState(loadMidiaPrecos);
  const [precosRaw, setPrecosRaw] = useState<Record<string, string>>(() => {
    const p = loadMidiaPrecos();
    return Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v.toFixed(2).replace('.', ',')]));
  });
  const [params, setParams] = useState<MidiaParams>(loadMidiaParams);

  const docInfo = useMemo(() => validateCpfCnpj(clienteDoc), [clienteDoc]);
  const componentes = useMemo(() => montarComponentes(selecao), [selecao]);
  const rotulo = rotuloSelecao(selecao);
  const composicao = useMemo(
    () => (componentes.length > 0 ? calcularComposicao(componentes, precos) : null),
    [componentes, precos]
  );

  const setQtd = (id: MidiaProdutoId, qtd: number) => {
    const n = Math.max(0, Math.min(MIDIA_QTD_MAX, Math.floor(qtd) || 0));
    setSelecao((prev) => ({ ...prev, [id]: n }));
  };

  const gerarNumero = useCallback(async () => {
    numeroAbortRef.current?.abort();
    const controller = new AbortController();
    numeroAbortRef.current = controller;
    setBuscandoNumero(true);
    setNumeroMsg(null);
    try {
      const res = await encontrarProximoMidiaLivre(config, controller.signal, (x) =>
        setNumeroMsg(`Verificando ${x} no Compy...`)
      );
      setXPed(res.xPed);
      setNumero(res.numero);
      setNumeroMsg(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== 'USER_ABORT') {
        setXPed('');
        setNumero(null);
        setNumeroMsg(msg);
        onNotify(`Não foi possível gerar o número do pedido: ${msg}`, 'danger');
      }
    } finally {
      if (numeroAbortRef.current === controller) {
        setBuscandoNumero(false);
        numeroAbortRef.current = null;
      }
    }
  }, [config, onNotify]);

  // Gera o número ao abrir a tela
  useEffect(() => {
    gerarNumero();
    return () => numeroAbortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePrecoChange = (cProd: number, raw: string) => {
    const key = String(cProd);
    const nextRaw = { ...precosRaw, [key]: raw };
    setPrecosRaw(nextRaw);
    const next = { ...precos };
    const n = parseValorBR(raw);
    if (raw.trim() && Number.isFinite(n) && n > 0) next[key] = Number(n.toFixed(2));
    else delete next[key];
    setPrecos(next);
    saveMidiaPrecos(next);
  };

  const handleParamChange = (key: keyof MidiaParams, value: string) => {
    const next = { ...params, [key]: value };
    setParams(next);
    saveMidiaParams(next);
  };

  const validar = () =>
    validateMidiaPedido({ xPed, docInfo, componentes, composicao, vencYmd });

  const handleSubmit = () => {
    if (isRunning || buscandoNumero) return;
    const val = validar();
    setErrors(val.errors);
    if (!val.ok || !composicao || numero === null) return;

    const savePayload = buildMidiaSavePedidoPayload({ xPed, docInfo, composicao, vencYmd, params });
    const numeroUsado = numero;

    // FormInputs mínimo exigido pelo fluxo compartilhado (pré-checagem, conferência, título).
    const inp: FormInputs = {
      xPed,
      docInfo,
      valorRaw: composicao.total !== null ? String(composicao.total) : '',
      valorNum: composicao.total ?? NaN,
      vencYmd,
      cProd: composicao.itens[0].cProd,
      cProdRaw: String(composicao.itens[0].cProd),
      qCom: composicao.itens[0].qCom,
      qComRaw: String(composicao.itens[0].qCom),
      codigoObjetivo: objetivoDoPedido(composicao.itens, params),
      codigoClassificacao: '',
      codigoCobranca: params.codigoCobranca,
      faturar: false,
    };

    onSubmit({
      mode: 'midia_avulsa',
      inp,
      savePayload,
      valorEsperado: composicao.total,
      produto: rotulo,
      validate: validar,
      onPedidoGravado: () => {
        saveUltimoMidia(numeroUsado);
        setXPed('');
        setNumero(null);
        gerarNumero();
      },
    });
  };

  const canSubmit = !isRunning && !buscandoNumero && !!xPed;

  return (
    <div className="space-y-6">
      {/* Breadcrumb back to Hub de Emissões */}
      {onBackToHub && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Navegação estrutural" className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <button
              type="button"
              onClick={onBackToHub}
              className="font-medium text-[#0057B8] dark:text-blue-400 hover:underline cursor-pointer"
            >
              Hub de Emissões
            </button>
            <span aria-hidden="true">›</span>
            <span className="font-semibold text-[#1E293B] dark:text-[#F8FAFC]">
              Emissão de Mídia Avulsa
            </span>
          </nav>

          <button
            type="button"
            onClick={onBackToHub}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#334155] transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar ao Hub
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/80 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
        <div className="flex items-center gap-2.5">
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            Chamadas diretas do navegador para o Compy (<strong className="font-mono">{host}</strong>). Necessário estar na rede corporativa com extensão de CORS habilitada.
          </span>
        </div>
      </div>

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] overflow-hidden transition-colors">
        <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0F172A]/50 px-6 py-4">
          <h2 className="font-display text-base font-bold text-[#1E293B] dark:text-[#F8FAFC]">
            Venda avulsa de mídias
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-[#CBD5E1]">
            Gera o pedido MIDIAAVULSA no Compy (ws.SavePedido), confere (ws.Pedido) e busca o boleto (ws.Titulo).
          </p>
        </div>

        <div className="p-6 space-y-6">
          {/* Seção 1: Identificação */}
          <div className="space-y-4">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 pb-2">
              Identificação e Cliente
            </div>

            {/* Número do pedido */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] mb-1.5">
                Número do pedido
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-[220px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0F172A] px-3.5 py-2.5 font-mono text-sm font-semibold text-[#1E293B] dark:text-[#F8FAFC]">
                  {xPed || (buscandoNumero ? 'Gerando...' : '--')}
                </div>
                <button
                  type="button"
                  onClick={gerarNumero}
                  disabled={isRunning || buscandoNumero}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#334155] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {buscandoNumero ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0057B8] dark:text-blue-400" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5 text-[#0057B8] dark:text-blue-400" />
                  )}
                  Gerar número
                </button>
              </div>
              <p
                className={`mt-1.5 text-xs ${
                  numeroMsg && !buscandoNumero
                    ? 'text-red-700 dark:text-red-400 font-medium'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {numeroMsg ?? 'Próximo número livre, verificado no Compy. A disponibilidade é checada de novo antes de gravar.'}
              </p>
            </div>

            {/* Cliente */}
            <div>
              <label htmlFor="midia-cliente" className="block text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] mb-1.5">
                Cliente (CPF/CNPJ) <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <input
                id="midia-cliente"
                type="text"
                inputMode="numeric"
                value={clienteDoc}
                onChange={(e) => setClienteDoc(formatCpfCnpj(onlyDigits(e.target.value)))}
                disabled={isRunning}
                placeholder="00.000.000/0000-00"
                className={`${inputCls} font-mono`}
              />
              {clienteDoc && (
                <p
                  className={`mt-1.5 text-xs font-medium ${
                    docInfo.valid
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {docInfo.valid
                    ? `${docInfo.type === 'cnpj' ? 'CNPJ' : 'CPF'} válido: ${formatCpfCnpj(docInfo.digits)}`
                    : docInfo.error}
                </p>
              )}
            </div>
          </div>

          {/* Seção 2: Produto e Vencimento */}
          <div className="space-y-4">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 pb-2">
              Produto e Vencimento
            </div>

            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1.5">
                <span className="block text-xs font-semibold text-slate-700 dark:text-[#CBD5E1]">
                  Produtos <span className="text-red-600 dark:text-red-400">*</span>
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Marque um ou mais; todos vão no mesmo pedido e boleto.
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {MIDIA_PRODUTOS.map((p) => {
                  const qtd = selecao[p.id] ?? 0;
                  const ativo = qtd > 0;
                  return (
                    <div
                      key={p.id}
                      className={`rounded-xl border px-3.5 py-3 transition-colors ${
                        ativo
                          ? 'border-[#0057B8] dark:border-blue-500 bg-[#0057B8]/5 dark:bg-blue-500/10'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A]'
                      }`}
                    >
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ativo}
                          disabled={isRunning}
                          onChange={(e) => setQtd(p.id, e.target.checked ? 1 : 0)}
                          className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-[#0057B8] focus:ring-[#0057B8]"
                        />
                        <span className="text-sm font-semibold text-[#1E293B] dark:text-[#F8FAFC]">{p.label}</span>
                      </label>
                      <p className="mt-1 pl-6.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {p.componentes.map((c) => c.nome).join(' + ')}
                      </p>
                      {ativo && (
                        <div className="mt-2.5 flex items-center gap-2 pl-6.5">
                          <button
                            type="button"
                            aria-label={`Diminuir ${p.label}`}
                            disabled={isRunning}
                            onClick={() => setQtd(p.id, qtd - 1)}
                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#334155] disabled:opacity-50 cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <input
                            type="number"
                            min={1}
                            max={MIDIA_QTD_MAX}
                            value={qtd}
                            disabled={isRunning}
                            onChange={(e) => setQtd(p.id, Number(e.target.value))}
                            aria-label={`Quantidade de ${p.label}`}
                            className="h-7 w-14 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-center font-mono text-sm text-[#1E293B] dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#0057B8]/20"
                          />
                          <button
                            type="button"
                            aria-label={`Aumentar ${p.label}`}
                            disabled={isRunning || qtd >= MIDIA_QTD_MAX}
                            onClick={() => setQtd(p.id, qtd + 1)}
                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#334155] disabled:opacity-50 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                          <span className="text-xs text-slate-500 dark:text-slate-400">un.</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {rotulo && (
                <p className="mt-1.5 text-xs font-medium text-[#0057B8] dark:text-blue-400">Selecionado: {rotulo}</p>
              )}
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="midia-venc" className="block text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] mb-1.5">
                  Vencimento do boleto <span className="text-red-600 dark:text-red-400">*</span>
                </label>
                <input
                  id="midia-venc"
                  type="date"
                  value={vencYmd}
                  onChange={(e) => setVencYmd(e.target.value)}
                  disabled={isRunning}
                  className={`${inputCls} font-mono`}
                />
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {vencYmd ? `Enviado como ${formatDateBR(vencYmd)} · entre hoje e +10 dias` : 'Entre hoje e +10 dias'}
                </p>
              </div>
            </div>
          </div>

          {/* Composição */}
          {composicao && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 dark:bg-[#0F172A]/70 text-xs text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Item</th>
                    <th className="px-4 py-2.5 font-semibold">Código</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Qtd.</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Unitário</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {composicao.itens.map((i) => (
                    <tr key={i.cProd}>
                      <td className="px-4 py-2.5 text-[#1E293B] dark:text-[#F8FAFC]">{i.nome}</td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-600 dark:text-[#CBD5E1]">{i.cProd}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-[#1E293B] dark:text-[#F8FAFC] tabular-nums">{i.qCom} UN</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-700 dark:text-[#CBD5E1] tabular-nums">
                        {i.vUnCom !== null ? formatCurrencyBR(i.vUnCom) : 'Compy'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-[#1E293B] dark:text-[#F8FAFC] tabular-nums">
                        {i.vProd !== null ? formatCurrencyBR(i.vProd) : 'Compy'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-[#0F172A]/60 px-4 py-3">
                <span className="text-xs text-slate-500 dark:text-[#CBD5E1]">
                  {composicao.precoPeloErp
                    ? 'Valor definido pela tabela de preços do Compy; aparece na conferência após a gravação.'
                    : 'Valor calculado pelos preços configurados e enviado ao Compy.'}
                </span>
                <span className="font-display text-lg font-bold text-[#0057B8] dark:text-blue-400 tabular-nums">
                  {composicao.total !== null ? formatCurrencyBR(composicao.total) : 'Preço do Compy'}
                </span>
              </div>
            </div>
          )}

          {/* Configurações opcionais */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAvancado((v) => !v)}
              className="flex w-full items-center justify-between bg-slate-50 dark:bg-[#0F172A]/60 px-4 py-3 text-xs font-semibold text-slate-700 dark:text-[#F8FAFC] hover:bg-slate-100/80 dark:hover:bg-[#334155]/50 transition-colors cursor-pointer"
            >
              <span>Configurações (objetivo 02 · cobrança 1 · preços opcionais)</span>
              {showAvancado ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {showAvancado && (
              <div className="border-t border-slate-200 dark:border-slate-700 p-4 space-y-4">
                <div>
                  <p className="text-xs font-semibold text-slate-700 dark:text-[#F8FAFC] mb-1.5">
                    Preço unitário por item (R$)
                  </p>
                  <p className="text-xs text-slate-500 dark:text-[#CBD5E1] mb-3">
                    Deixe em branco para o Compy aplicar a tabela de preços. Só preencha se a gravação via API vier sem valor. O preço só é enviado quando todos os itens selecionados estão preenchidos.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {MIDIA_PRODUTOS.flatMap((p) => p.componentes).map((c) => (
                      <label key={c.cProd} className="flex items-center gap-2 text-xs text-slate-700 dark:text-[#CBD5E1]">
                        <span className="w-44 shrink-0">
                          {c.nome} <span className="font-mono text-slate-400 dark:text-slate-500">({c.cProd})</span>
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={
                            c.precoFixo !== undefined
                              ? c.precoFixo.toFixed(2).replace('.', ',')
                              : (precosRaw[String(c.cProd)] ?? '')
                          }
                          onChange={(e) => handlePrecoChange(c.cProd, e.target.value)}
                          disabled={isRunning || c.precoFixo !== undefined}
                          title={c.precoFixo !== undefined ? 'Preço fixo, não editável' : undefined}
                          placeholder="Compy"
                          className={`${inputCls} font-mono text-right`}
                        />
                      </label>
                    ))}
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs text-slate-700 dark:text-[#CBD5E1]">
                    <span className="block font-semibold mb-1">
                      codigoObjetivo{' '}
                      <span className="font-normal text-slate-500 dark:text-slate-400">
                        (Leitora sozinha usa 01; Leitora com outro produto usa 02)
                      </span>
                    </span>
                    <input
                      type="text"
                      value={params.codigoObjetivo}
                      onChange={(e) => handleParamChange('codigoObjetivo', e.target.value)}
                      disabled={isRunning}
                      placeholder="02"
                      className={`${inputCls} font-mono`}
                    />
                  </label>
                  <label className="text-xs text-slate-700 dark:text-[#CBD5E1]">
                    <span className="block font-semibold mb-1">codigoCobranca</span>
                    <input
                      type="text"
                      value={params.codigoCobranca}
                      onChange={(e) => handleParamChange('codigoCobranca', e.target.value)}
                      disabled={isRunning}
                      placeholder="1 (Boleto Safe2Pay)"
                      className={`${inputCls} font-mono`}
                    />
                  </label>
                </div>
              </div>
            )}
          </div>

          {errors.length > 0 && (
            <div className="rounded-xl border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs font-semibold text-red-800 dark:text-red-300 space-y-1">
              {errors.map((e, i) => (
                <div key={i}>{e}</div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!canSubmit}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0057B8] hover:bg-[#004494] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {isRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {isRunning ? 'Gerando pedido e boleto...' : 'Gerar pedido e boleto'}
            </button>
            {isRunning && (
              <button
                type="button"
                onClick={onStopExecution}
                className="inline-flex items-center gap-2 rounded-xl border border-red-200 dark:border-red-800/70 bg-white dark:bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
              >
                <Square className="h-3.5 w-3.5" />
                Parar
              </button>
            )}
          </div>
        </div>
      </section>

      {currentExecution && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] p-6 space-y-5 transition-colors">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-[#1E293B] dark:text-[#F8FAFC]">
                Acompanhamento da Execução
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#CBD5E1] mt-0.5 font-mono tabular-nums">
                {currentExecution.xPed || '--'} · {currentExecution.produto ?? ''} · {currentExecution.calls.length}{' '}
                {currentExecution.calls.length === 1 ? 'chamada realizada' : 'chamadas realizadas'}
              </p>
            </div>
            {!currentExecution.result && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0057B8] dark:text-blue-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Processando etapas...
              </span>
            )}
          </div>
          <ExecutionStepper steps={currentExecution.steps} />
          {currentExecution.result && (
            <OperationResultSummary
              execution={currentExecution}
              onOpenDetails={onOpenDetails}
              onOpenBoleto={onOpenBoleto}
              onDownloadBoleto={onDownloadBoleto}
              onCopy={onCopy}
            />
          )}
        </section>
      )}
    </div>
  );
}
