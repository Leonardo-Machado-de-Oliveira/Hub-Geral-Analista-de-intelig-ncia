import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Download, FileText, History, Loader2, Lock, Send, Square } from 'lucide-react';
import type { CompyConfig, ExecutionRecord, FormInputs, ToastItem } from '@/src/types/compy';
import {
  extractConfigHost,
  formatCpfCnpj,
  formatCurrencyBR,
  formatDateBR,
  formatDateYMD,
  getTodayLocalMidnight,
  onlyDigits,
  validateCpfCnpj,
} from '@/src/lib/compy';
import { loadOperador, saveOperador } from '@/src/lib/empenhos';
import {
  EPJ_EPF_CODIGO_OBJETIVO,
  EPJ_EPF_COBRANCA_PADRAO,
  EPJ_EPF_FATURAR,
  EPJ_EPF_PRODUTOS,
  EPJ_EPF_PRODUTO_IDS,
  EPJ_EPF_UNIDADE,
  EPJ_EPF_VENC_MAX_DIAS,
  HistoricoConflitoError,
  atualizarRegistroEpjEpf,
  baixarNf,
  buildEpjEpfSavePedidoPayload,
  classificarExecucao,
  criarRegistroEpjEpf,
  gerarIdentificacao,
  normalizarProtocolo,
  parseValorProduto,
  produtoDisponivel,
  validarPedidoEpjEpf,
  type EpjEpfFieldErrors,
  type EpjEpfHistoricoRecord,
  type EpjEpfProdutoId,
} from '@/src/lib/epjEpf';
import type { CreateFlowOverride } from '@/src/App';
import { ExecutionStepper } from '@/src/components/ExecutionStepper';
import { OperationResultSummary } from '@/src/components/OperationResultSummary';

interface EpjEpfPageProps {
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
  onOpenHistorico: () => void;
  onNotify: (message: string, variant?: ToastItem['variant']) => void;
}

const inputCls =
  'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 text-sm text-[#1E293B] dark:text-[#F8FAFC] focus:border-[#0057B8] dark:focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-[#0057B8]/20 dark:focus:ring-blue-500/25 disabled:bg-slate-50 dark:disabled:bg-slate-900/50';
const labelCls = 'block text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] mb-1.5';
const errCls = 'mt-1.5 text-xs font-medium text-red-700 dark:text-red-400';
const hintCls = 'mt-1.5 text-xs text-slate-500 dark:text-slate-400';

function vencimentoPadrao(): string {
  const d = getTodayLocalMidnight();
  d.setDate(d.getDate() + 2);
  return formatDateYMD(d);
}

function vencimentoMax(): string {
  const d = getTodayLocalMidnight();
  d.setDate(d.getDate() + EPJ_EPF_VENC_MAX_DIAS);
  return formatDateYMD(d);
}

function Req() {
  return <span className="text-red-600 dark:text-red-400">*</span>;
}

export function EpjEpfPage({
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
  onOpenHistorico,
  onNotify,
}: EpjEpfPageProps) {
  const host = extractConfigHost(config);

  const [produto, setProduto] = useState<EpjEpfProdutoId | ''>('');
  const [protocoloRaw, setProtocoloRaw] = useState('');
  const [clienteDoc, setClienteDoc] = useState('');
  const [valorProdutoRaw, setValorProdutoRaw] = useState('');
  const [codigoCobranca] = useState(EPJ_EPF_COBRANCA_PADRAO);
  const [vencYmd, setVencYmd] = useState(vencimentoPadrao);
  const [operador, setOperador] = useState(loadOperador);
  const [fieldErrors, setFieldErrors] = useState<EpjEpfFieldErrors>({});
  const [bloqueio, setBloqueio] = useState<string | null>(null);
  const [registrando, setRegistrando] = useState(false);
  /** Impede duplo clique entre o registro no histórico e o início do fluxo. */
  const enviandoRef = useRef(false);

  const protocolo = normalizarProtocolo(protocoloRaw);
  const identificacao = produto ? gerarIdentificacao(produto, protocolo) : '';
  const codigoProduto = produto ? EPJ_EPF_PRODUTOS[produto].cProd : null;
  const docInfo = useMemo(() => validateCpfCnpj(clienteDoc), [clienteDoc]);
  const valorProduto = parseValorProduto(valorProdutoRaw);
  const produtoBloqueado = !!produto && !produtoDisponivel(produto);

  const formInput = () => ({
    produto,
    protocolo,
    docInfo,
    valorProdutoRaw,
    codigoCobranca,
    vencYmd,
    operador,
  });

  const limparErro = (k: keyof EpjEpfFieldErrors) => {
    setBloqueio(null);
    setFieldErrors((prev) => {
      if (!prev[k]) return prev;
      const c = { ...prev };
      delete c[k];
      return c;
    });
  };

  const baseRegistro = (p: EpjEpfProdutoId) => ({
    usuario: operador.trim(),
    usuarioApi: config.user,
    produto: p,
    codigoProduto: EPJ_EPF_PRODUTOS[p].cProd,
    protocolo,
    identificacao: gerarIdentificacao(p, protocolo),
    clienteDoc: docInfo.digits,
    clienteTipo: docInfo.type,
    valorProduto: valorProduto.ok ? valorProduto.valor : 0,
    condicaoPagamento: codigoCobranca.trim(),
    vencimento: vencYmd,
    faturar: EPJ_EPF_FATURAR,
  });

  const handleSubmit = async () => {
    if (isRunning || enviandoRef.current) return;
    setBloqueio(null);
    const val = validarPedidoEpjEpf(formInput());
    setFieldErrors(val.fieldErrors);
    if (!val.ok || !produto) return;

    enviandoRef.current = true;
    setRegistrando(true);
    saveOperador(operador.trim());

    // 1. Registro "pendente" no histórico persistente. O servidor recusa (409) se já houver
    //    pedido confirmado ou operação sem confirmação para o mesmo produto + protocolo.
    let registro: EpjEpfHistoricoRecord;
    try {
      registro = await criarRegistroEpjEpf({
        ...baseRegistro(produto),
        pedidoCompy: null,
        status: 'pendente',
        mensagemCompy: null,
        erro: null,
      });
    } catch (err) {
      enviandoRef.current = false;
      setRegistrando(false);
      if (err instanceof HistoricoConflitoError) {
        const ex = err.existente;
        const msg =
          ex.status === 'sucesso'
            ? `Já existe pedido confirmado no COMPY para ${EPJ_EPF_PRODUTOS[produto].label} · protocolo ${protocolo} (${ex.identificacao}). Nova geração bloqueada.`
            : `Há uma operação sem confirmação para ${EPJ_EPF_PRODUTOS[produto].label} · protocolo ${protocolo}. Use "Verificar no COMPY" no histórico antes de tentar de novo.`;
        setBloqueio(msg);
        onNotify(msg, 'warning');
        // A tentativa bloqueada também fica registrada (status falha).
        criarRegistroEpjEpf({
          ...baseRegistro(produto),
          pedidoCompy: null,
          status: 'falha',
          mensagemCompy: null,
          erro: `Bloqueado por duplicidade: ${msg}`,
        }).catch(() => undefined);
      } else {
        const msg = `Histórico indisponível, geração não iniciada: ${err instanceof Error ? err.message : String(err)}`;
        setBloqueio(msg);
        onNotify(msg, 'danger');
      }
      return;
    }

    // 2. Fluxo compartilhado: pré-checagem → ws.SavePedido → conferência → ws.Titulo.
    let savePayload: Record<string, unknown>;
    try {
      savePayload = buildEpjEpfSavePedidoPayload({
        produto,
        xPed: registro.identificacao,
        docInfo,
        valorProduto: valorProduto.valor,
        codigoCobranca,
        vencYmd,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await atualizarRegistroEpjEpf(registro.id, { status: 'falha', erro: msg }).catch(() => undefined);
      enviandoRef.current = false;
      setRegistrando(false);
      setBloqueio(msg);
      return;
    }

    const inp: FormInputs = {
      xPed: registro.identificacao,
      docInfo,
      valorRaw: valorProdutoRaw,
      valorNum: valorProduto.valor,
      vencYmd,
      cProd: codigoProduto as number,
      cProdRaw: String(codigoProduto),
      qCom: EPJ_EPF_UNIDADE,
      qComRaw: String(EPJ_EPF_UNIDADE),
      codigoObjetivo: EPJ_EPF_CODIGO_OBJETIVO,
      codigoClassificacao: '',
      codigoCobranca: codigoCobranca.trim(),
      faturar: EPJ_EPF_FATURAR,
    };

    const revalidar = () => {
      const v = validarPedidoEpjEpf(formInput());
      return { ok: v.ok, errors: v.errors };
    };

    setRegistrando(false);
    enviandoRef.current = false;

    onSubmit({
      mode: 'epj_epf',
      inp,
      savePayload,
      valorEsperado: valorProduto.valor,
      produto: EPJ_EPF_PRODUTOS[produto].label,
      validate: revalidar,
      onPedidoGravado: () => setProtocoloRaw(''),
      onFinalize: (exec) => {
        const c = classificarExecucao(exec);
        atualizarRegistroEpjEpf(registro.id, {
          status: c.status,
          pedidoCompy: c.pedidoCompy,
          notaFiscal: c.notaFiscal,
          nfArquivo: c.nfArquivo,
          avisos: c.avisos,
          mensagemCompy: c.mensagemCompy,
          erro: c.erro,
          execucao: exec,
        })
          .then(() => {
            if (c.status === 'sucesso' && !c.nfArquivo) {
              onNotify('Pedido confirmado, mas a NF ainda não veio no retorno. Use "Buscar NF no COMPY" no histórico.', 'warning');
            }
            if (c.status === 'pendente') {
              onNotify('Operação registrada como PENDENTE: verifique no COMPY antes de tentar de novo.', 'warning');
            }
          })
          .catch((err) =>
            onNotify(
              `Não foi possível atualizar o histórico (o registro ficou como pendente): ${err instanceof Error ? err.message : String(err)}`,
              'danger'
            )
          );
      },
    });
  };

  const busy = isRunning || registrando;
  const nfResultado =
    currentExecution?.result && !isRunning ? classificarExecucao(currentExecution) : null;
  const canSubmit = !busy && !produtoBloqueado;

  return (
    <div className="space-y-6">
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
            <span className="font-semibold text-[#1E293B] dark:text-[#F8FAFC]">Pedidos e-PJ / e-PF</span>
          </nav>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenHistorico}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#334155] transition-colors cursor-pointer"
            >
              <History className="h-3.5 w-3.5" />
              Histórico e-PJ / e-PF
            </button>
            <button
              type="button"
              onClick={onBackToHub}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#334155] transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Voltar ao Hub
            </button>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/80 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
        <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
        <span>
          Chamadas diretas do navegador para o Compy (<strong className="font-mono">{host}</strong>). Necessário estar na rede corporativa com extensão de CORS habilitada.
        </span>
      </div>

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] overflow-hidden transition-colors">
        <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0F172A]/50 px-6 py-4">
          <h2 className="font-display text-base font-bold text-[#1E293B] dark:text-[#F8FAFC]">
            Pedido de venda e-commerce · e-PJ / e-PF
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-[#CBD5E1]">
            Gera o pedido no Compy (ws.SavePedido), confere (ws.Pedido) e busca o boleto (ws.Titulo). Toda tentativa fica no histórico.
          </p>
        </div>

        <div className="p-6 space-y-6">
          {/* Produto */}
          <div className="space-y-4">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 pb-2">
              Produto e Identificação
            </div>

            <div>
              <span className={labelCls}>
                Tipo de produto <Req />
              </span>
              <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Tipo de produto">
                {EPJ_EPF_PRODUTO_IDS.map((id) => {
                  const p = EPJ_EPF_PRODUTOS[id];
                  const disponivel = produtoDisponivel(id);
                  const ativo = produto === id;
                  return (
                    <label
                      key={id}
                      className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 cursor-pointer transition-colors ${
                        ativo
                          ? 'border-[#0057B8] dark:border-blue-500 bg-[#0057B8]/5 dark:bg-blue-500/10'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="epj-epf-produto"
                        value={id}
                        checked={ativo}
                        disabled={busy}
                        onChange={() => {
                          setProduto(id);
                          setValorProdutoRaw(EPJ_EPF_PRODUTOS[id].valorSugerido.toFixed(2).replace('.', ','));
                          limparErro('valorProduto');
                          limparErro('produto');
                        }}
                        className="mt-0.5 h-4 w-4 text-[#0057B8] focus:ring-[#0057B8]"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-[#1E293B] dark:text-[#F8FAFC]">{p.label}</span>
                        {disponivel ? (
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                            Código COMPY {p.cProd}
                          </span>
                        ) : (
                          <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                            <Lock className="h-3 w-3" />
                            Código pendente de definição · geração indisponível
                          </span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
              {fieldErrors.produto && <p className={errCls}>{fieldErrors.produto}</p>}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="epj-protocolo" className={labelCls}>
                  Número do protocolo <Req />
                </label>
                <input
                  id="epj-protocolo"
                  type="text"
                  value={protocoloRaw}
                  onChange={(e) => {
                    setProtocoloRaw(e.target.value);
                    limparErro('protocolo');
                  }}
                  disabled={busy}
                  placeholder="12345678"
                  className={`${inputCls} font-mono`}
                />
                {fieldErrors.protocolo && <p className={errCls}>{fieldErrors.protocolo}</p>}
              </div>
              <div>
                <span className={labelCls}>Identificação do pedido</span>
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0F172A] px-3.5 py-2.5 font-mono text-sm font-semibold text-[#1E293B] dark:text-[#F8FAFC] min-h-[42px]">
                  {identificacao || '--'}
                </div>
                <p className={hintCls}>
                  Gerada automaticamente: {produto ? EPJ_EPF_PRODUTOS[produto].prefixo : 'E_PJ_ / E_PF_'}[protocolo]. Unidade: {EPJ_EPF_UNIDADE}.
                </p>
              </div>
            </div>

            <div>
              <label htmlFor="epj-cliente" className={labelCls}>
                Cliente (CPF/CNPJ) <Req />
              </label>
              <input
                id="epj-cliente"
                type="text"
                inputMode="numeric"
                value={clienteDoc}
                onChange={(e) => {
                  setClienteDoc(formatCpfCnpj(onlyDigits(e.target.value)));
                  limparErro('cliente');
                }}
                disabled={busy}
                placeholder="00.000.000/0000-00"
                className={`${inputCls} font-mono`}
              />
              {fieldErrors.cliente ? (
                <p className={errCls}>{fieldErrors.cliente}</p>
              ) : (
                clienteDoc && (
                  <p
                    className={`mt-1.5 text-xs font-medium ${
                      docInfo.valid ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {docInfo.valid
                      ? `${docInfo.type === 'cnpj' ? 'CNPJ' : 'CPF'} válido: ${formatCpfCnpj(docInfo.digits)}`
                      : docInfo.error}
                  </p>
                )
              )}
            </div>
          </div>

          {/* Pagamento */}
          <div className="space-y-4">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 pb-2">
              Valores, Pagamento e Vencimento
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="epj-valor-produto" className={labelCls}>
                  Valor do produto (R$) <Req />
                </label>
                <input
                  id="epj-valor-produto"
                  type="text"
                  inputMode="decimal"
                  value={valorProdutoRaw}
                  onChange={(e) => {
                    setValorProdutoRaw(e.target.value);
                    limparErro('valorProduto');
                  }}
                  disabled={busy}
                  placeholder={produto ? EPJ_EPF_PRODUTOS[produto].valorSugerido.toFixed(2).replace('.', ',') : '295,00'}
                  className={`${inputCls} font-mono`}
                />
                {fieldErrors.valorProduto ? (
                  <p className={errCls}>{fieldErrors.valorProduto}</p>
                ) : (
                  <p className={hintCls}>
                    {valorProduto.ok
                      ? `Valor enviado: ${formatCurrencyBR(valorProduto.valor)}`
                      : 'Informe o valor em reais (ex: 150,00).'}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="epj-cobranca" className={labelCls}>
                  Condição de pagamento (codigoCobranca) <Req />
                </label>
                <input
                  id="epj-cobranca"
                  type="text"
                  value={codigoCobranca}
                  readOnly
                  disabled
                  title="Fixo: Boleto Safe2Pay"
                  className={`${inputCls} font-mono`}
                />
                {fieldErrors.cobranca ? (
                  <p className={errCls}>{fieldErrors.cobranca}</p>
                ) : (
                  <p className={hintCls}>Fixo em 1 (Boleto Safe2Pay), igual aos demais módulos.</p>
                )}
              </div>
              <div>
                <label htmlFor="epj-venc" className={labelCls}>
                  Data de vencimento <Req />
                </label>
                <input
                  id="epj-venc"
                  type="date"
                  value={vencYmd}
                  min={formatDateYMD(getTodayLocalMidnight())}
                  max={vencimentoMax()}
                  onChange={(e) => {
                    setVencYmd(e.target.value);
                    limparErro('vencimento');
                  }}
                  disabled={busy}
                  className={inputCls}
                />
                {fieldErrors.vencimento ? (
                  <p className={errCls}>{fieldErrors.vencimento}</p>
                ) : (
                  <p className={hintCls}>Até {formatDateBR(vencimentoMax())} (máx. {EPJ_EPF_VENC_MAX_DIAS} dias).</p>
                )}
              </div>
            </div>
          </div>

          {/* Responsável */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="epj-operador" className={labelCls}>
                Usuário responsável <Req />
              </label>
              <input
                id="epj-operador"
                type="text"
                value={operador}
                onChange={(e) => {
                  setOperador(e.target.value);
                  limparErro('operador');
                }}
                disabled={busy}
                placeholder="Seu nome"
                className={inputCls}
              />
              {fieldErrors.operador ? (
                <p className={errCls}>{fieldErrors.operador}</p>
              ) : (
                <p className={hintCls}>Fica gravado em cada operação do histórico.</p>
              )}
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-[#0F172A]/50 px-4 py-3 text-xs text-slate-600 dark:text-[#CBD5E1] space-y-0.5">
              <div>
                Produto: <strong className="font-mono">{codigoProduto ?? '--'}</strong> · Unidade:{' '}
                <strong className="font-mono">{EPJ_EPF_UNIDADE}</strong>
              </div>
              <div>
                Objetivo: <strong className="font-mono">{EPJ_EPF_CODIGO_OBJETIVO}</strong>
              </div>
              <div>
                Faturamento: <strong>{EPJ_EPF_FATURAR ? 'sim, emite NF' : 'não'}</strong> (faturar = {String(EPJ_EPF_FATURAR)})
              </div>
              <div>
                Valor do produto:{' '}
                <strong className="font-mono">
                  {valorProduto.ok ? formatCurrencyBR(valorProduto.valor) : '--'}
                </strong>
              </div>
            </div>
          </div>

          {bloqueio && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs font-semibold text-amber-900 dark:text-amber-200">
              {bloqueio}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!canSubmit}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0057B8] hover:bg-[#004494] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : produtoBloqueado ? <Lock className="h-4 w-4" /> : <Send className="h-4 w-4" />}
              {registrando
                ? 'Registrando no histórico...'
                : isRunning
                  ? 'Gerando pedido...'
                  : produtoBloqueado
                    ? 'Código do produto não configurado'
                    : 'Gerar pedido'}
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
          {nfResultado?.status === 'sucesso' && (
            <div
              className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                nfResultado.nfArquivo
                  ? 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                  : 'border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
              }`}
            >
              <span className="inline-flex items-center gap-2 font-semibold">
                <FileText className="h-4 w-4 shrink-0" />
                {nfResultado.nfArquivo
                  ? `Nota fiscal${nfResultado.notaFiscal ? ` nº ${nfResultado.notaFiscal}` : ''} disponível`
                  : 'NF ainda não veio no retorno do COMPY. Use "Buscar NF no COMPY" no histórico em alguns instantes.'}
              </span>
              {nfResultado.nfArquivo ? (
                <button
                  type="button"
                  onClick={() => baixarNf(nfResultado.nfArquivo!, currentExecution.xPed, onNotify)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Baixar NF
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenHistorico}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-700 px-3.5 py-2 text-xs font-semibold cursor-pointer"
                >
                  <History className="h-3.5 w-3.5" />
                  Abrir histórico
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
