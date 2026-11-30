import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Code2,
  Loader2,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Square,
} from 'lucide-react';
import type { CompyConfig, ExecutionRecord, FormInputs } from '@/src/types/compy';
import {
  extractConfigHost,
  formatCpfCnpj,
  formatDateYMD,
  getTodayLocalMidnight,
  onlyDigits,
  validateCpfCnpj,
  type FieldErrorMap,
} from '@/src/lib/compy';
import { ExecutionStepper } from '@/src/components/ExecutionStepper';
import { OperationResultSummary } from '@/src/components/OperationResultSummary';

export interface FormStateValues {
  xPed: string;
  clienteDoc: string;
  valorRaw: string;
  vencYmd: string;
  cProdRaw: string;
  qComRaw: string;
  codigoObjetivo: string;
  codigoClassificacao: string;
  codigoCobranca: string;
  faturar: boolean;
}

interface OrderOperationPageProps {
  mode: 'generate' | 'query';
  formValues: FormStateValues;
  fieldErrors: FieldErrorMap;
  config: CompyConfig;
  isRunning: boolean;
  currentExecution: ExecutionRecord | null;
  onChangeField: <K extends keyof FormStateValues>(key: K, value: FormStateValues[K]) => void;
  onRegenerateXPed: () => void;
  /** Buscando o próximo BOLETOEXTERNANN livre no Compy. */
  xPedGerando?: boolean;
  onSubmitGenerate: () => void;
  onSubmitQuery: () => void;
  onStopExecution: () => void;
  onOpenPayloadModal: (inputs: FormInputs) => void;
  onOpenDetails: (exec: ExecutionRecord) => void;
  onOpenBoleto: (link: string) => void;
  onDownloadBoleto: (link: string, xPed: string) => void;
  onCopy?: (text: string, label: string) => void;
  onBackToHub?: () => void;
  toFormInputs: (vals: FormStateValues) => FormInputs;
}

export function OrderOperationPage({
  mode,
  formValues,
  fieldErrors,
  config,
  isRunning,
  currentExecution,
  onChangeField,
  onRegenerateXPed,
  xPedGerando = false,
  onSubmitGenerate,
  onSubmitQuery,
  onStopExecution,
  onOpenPayloadModal,
  onOpenDetails,
  onOpenBoleto,
  onDownloadBoleto,
  onCopy,
  onBackToHub,
  toFormInputs,
}: OrderOperationPageProps) {
  const [paramsExpanded, setParamsExpanded] = useState(false);

  const docDigits = onlyDigits(formValues.clienteDoc);
  const docValidation = docDigits ? validateCpfCnpj(docDigits) : null;
  const host = extractConfigHost(config);

  const handleSetVencOffset = (days: number) => {
    const d = getTodayLocalMidnight();
    d.setDate(d.getDate() + days);
    onChangeField('vencYmd', formatDateYMD(d));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'generate') {
      onSubmitGenerate();
    } else {
      onSubmitQuery();
    }
  };

  const isGenerate = mode === 'generate';

  return (
    <div className="space-y-6">
      {/* Breadcrumb back to Hub de Emissões when in generate mode */}
      {isGenerate && onBackToHub && (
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
              Emissão de Boleto Externo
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

      {/* Subtle Network/CORS Notice */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/80 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
        <div className="flex items-center gap-2.5">
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            Chamadas diretas do navegador para o Compy (<strong className="font-mono">{host}</strong>). Necessário estar na rede corporativa com extensão de CORS habilitada.
          </span>
        </div>
      </div>

      {/* Main Operation Form Card */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] overflow-hidden transition-colors">
        <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0F172A]/50 px-6 py-4">
          <h2 className="font-display text-base font-bold text-[#1E293B] dark:text-[#F8FAFC]">
            {isGenerate ? 'Dados do Pedido e Título' : 'Consulta Direta de Título no Compy'}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-[#CBD5E1]">
            {isGenerate
              ? 'Preencha os campos para validar, criar o pedido (ws.SavePedido) e buscar o título/boleto (ws.Titulo).'
              : 'Informe o identificador do pedido (xPed) para consultar o pedido e obter os dados do título/boleto diretamente no Compy.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-6 space-y-6">
          {/* Group 1: Identificação e Cliente */}
          <div className="space-y-4">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 pb-2">
              Identificação e Cliente
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* xPed */}
              <div>
                <label htmlFor="xPedInput" className="block text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] mb-1.5">
                  Identificador do Pedido (xPed) <span className="text-red-600 dark:text-red-400">*</span>
                </label>
                <div className="flex gap-2">
                  <input
                    id="xPedInput"
                    type="text"
                    required
                    value={formValues.xPed}
                    onChange={(e) => onChangeField('xPed', e.target.value)}
                    placeholder={xPedGerando ? 'Gerando número...' : 'BOLETOEXTERNA01'}
                    className={`flex-1 rounded-xl border px-3.5 py-2.5 font-mono text-sm font-semibold text-[#1E293B] dark:text-[#F8FAFC] bg-white dark:bg-[#0F172A] focus:outline-none focus:ring-2 ${
                      fieldErrors.xPed
                        ? 'border-red-400 dark:border-red-500 focus:border-red-500 focus:ring-red-200 dark:focus:ring-red-900/40'
                        : 'border-slate-300 dark:border-slate-700 focus:border-[#0057B8] dark:focus:border-blue-500 focus:ring-[#0057B8]/20 dark:focus:ring-blue-500/25'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={onRegenerateXPed}
                    disabled={xPedGerando}
                    title="Buscar o próximo BOLETOEXTERNA livre no Compy"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#334155] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {xPedGerando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                    Gerar outro
                  </button>
                </div>
                {fieldErrors.xPed && (
                  <p className="mt-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300">
                    {fieldErrors.xPed}
                  </p>
                )}
              </div>

              {/* CPF / CNPJ */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="clienteDoc" className="block text-xs font-semibold text-slate-700 dark:text-[#CBD5E1]">
                    CPF ou CNPJ do Cliente {isGenerate && <span className="text-red-600 dark:text-red-400">*</span>}
                  </label>
                  <span
                    className={`text-[11px] font-medium ${
                      !docValidation
                        ? 'text-slate-400 dark:text-slate-500'
                        : docValidation.valid
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {!docValidation
                      ? isGenerate
                        ? 'CPF (11) ou CNPJ (14)'
                        : 'Opcional se já constar no pedido'
                      : docValidation.valid
                        ? docValidation.type === 'cnpj'
                          ? 'CNPJ válido'
                          : 'CPF válido'
                        : docDigits.length > 11
                          ? 'CNPJ incompleto/inválido'
                          : 'CPF incompleto/inválido'}
                  </span>
                </div>
                <input
                  id="clienteDoc"
                  type="text"
                  maxLength={18}
                  required={isGenerate}
                  value={formValues.clienteDoc}
                  onChange={(e) => onChangeField('clienteDoc', formatCpfCnpj(e.target.value))}
                  placeholder="000.000.000-00 ou 00.000.000/0000-00"
                  className={`w-full rounded-xl border px-3.5 py-2.5 font-mono text-sm text-[#1E293B] dark:text-[#F8FAFC] bg-white dark:bg-[#0F172A] focus:outline-none focus:ring-2 ${
                    fieldErrors.clienteDoc || (docValidation && !docValidation.valid)
                      ? 'border-red-400 dark:border-red-500 focus:border-red-500 focus:ring-red-200 dark:focus:ring-red-900/40'
                      : docValidation && docValidation.valid
                        ? 'border-emerald-400 dark:border-emerald-600 focus:border-emerald-500 focus:ring-emerald-200 dark:focus:ring-emerald-900/40'
                        : 'border-slate-300 dark:border-slate-700 focus:border-[#0057B8] dark:focus:border-blue-500 focus:ring-[#0057B8]/20 dark:focus:ring-blue-500/25'
                  }`}
                />
                {(fieldErrors.clienteDoc || (docValidation && !docValidation.valid)) && (
                  <p className="mt-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300">
                    {fieldErrors.clienteDoc || docValidation?.error}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Group 2 & 3 only for Generate Boleto */}
          {isGenerate && (
            <>
              <div className="space-y-4">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 pb-2">
                  Valores e Vencimento
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
                  {/* Valor */}
                  <div>
                    <label htmlFor="valorProd" className="block text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] mb-1.5">
                      Valor (R$) <span className="text-red-600 dark:text-red-400">*</span>
                    </label>
                    <div className="flex rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] overflow-hidden focus-within:border-[#0057B8] dark:focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-[#0057B8]/20 dark:focus-within:ring-blue-500/25">
                      <span className="inline-flex items-center border-r border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                        R$
                      </span>
                      <input
                        id="valorProd"
                        type="text"
                        inputMode="decimal"
                        required
                        value={formValues.valorRaw}
                        onChange={(e) => onChangeField('valorRaw', e.target.value)}
                        placeholder="150,00"
                        className="flex-1 bg-transparent px-3.5 py-2.5 font-mono text-sm font-bold text-[#1E293B] dark:text-[#F8FAFC] focus:outline-none tabular-nums"
                      />
                    </div>
                    {fieldErrors.valorProd && (
                      <p className="mt-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300">
                        {fieldErrors.valorProd}
                      </p>
                    )}
                  </div>

                  {/* Vencimento + Quick buttons */}
                  <div>
                    <label htmlFor="tituloVencimento" className="block text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] mb-1.5">
                      Vencimento (máx +10 dias) <span className="text-red-600 dark:text-red-400">*</span>
                    </label>
                    <input
                      id="tituloVencimento"
                      type="date"
                      required
                      value={formValues.vencYmd}
                      onChange={(e) => onChangeField('vencYmd', e.target.value)}
                      className={`w-full rounded-xl border px-3.5 py-2.5 font-mono text-sm text-[#1E293B] dark:text-[#F8FAFC] bg-white dark:bg-[#0F172A] focus:outline-none focus:ring-2 ${
                        fieldErrors.tituloVencimento
                          ? 'border-red-400 dark:border-red-500 focus:border-red-500 focus:ring-red-200 dark:focus:ring-red-900/40'
                          : 'border-slate-300 dark:border-slate-700 focus:border-[#0057B8] dark:focus:border-blue-500 focus:ring-[#0057B8]/20 dark:focus:ring-blue-500/25'
                      }`}
                    />
                    {fieldErrors.tituloVencimento && (
                      <p className="mt-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300">
                        {fieldErrors.tituloVencimento}
                      </p>
                    )}

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1">Atalhos:</span>
                      {[
                        { label: 'Hoje', days: 0 },
                        { label: '+1', days: 1 },
                        { label: '+3', days: 3 },
                        { label: '+5', days: 5 },
                        { label: '+7', days: 7 },
                        { label: '+10 (máx)', days: 10 },
                      ].map((btn) => (
                        <button
                          key={btn.days}
                          type="button"
                          onClick={() => handleSetVencOffset(btn.days)}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                            btn.days === 10
                              ? 'border-[#0057B8]/30 dark:border-blue-700/60 bg-sky-50/70 dark:bg-blue-950/50 text-[#0057B8] dark:text-blue-300 hover:bg-sky-100 dark:hover:bg-blue-900/60'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-600 dark:text-[#CBD5E1] hover:bg-slate-50 dark:hover:bg-[#334155]'
                          }`}
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Group 3: Parâmetros do pedido (ws.SavePedido) */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setParamsExpanded((prev) => !prev)}
                  className="w-full flex items-center justify-between bg-slate-50 dark:bg-[#0F172A]/60 px-4 py-3 text-left text-xs font-semibold text-slate-800 dark:text-[#F8FAFC] hover:bg-slate-100/80 dark:hover:bg-[#334155]/50 transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Settings2 className="h-4 w-4 text-[#0057B8] dark:text-blue-400 shrink-0" />
                    <span className="truncate">Parâmetros do pedido (ws.SavePedido)</span>
                    <span className="hidden sm:inline font-mono font-normal text-slate-500 dark:text-slate-400 truncate">
                      · cProd {formValues.cProdRaw} · Objetivo {formValues.codigoObjetivo} · Cobrança {formValues.codigoCobranca}
                    </span>
                  </span>
                  {paramsExpanded ? (
                    <ChevronUp className="h-4 w-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  )}
                </button>

                {paramsExpanded && (
                  <div className="border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                    <div>
                      <label htmlFor="cProd" className="block text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] mb-1">
                        cProd <span className="text-red-600 dark:text-red-400">*</span>
                      </label>
                      <input
                        id="cProd"
                        type="number"
                        min={1}
                        step={1}
                        required
                        value={formValues.cProdRaw}
                        onChange={(e) => onChangeField('cProdRaw', e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 font-mono text-sm text-[#1E293B] dark:text-[#F8FAFC] focus:border-[#0057B8] dark:focus:border-blue-500 focus:outline-none"
                      />
                      {fieldErrors.cProd && (
                        <p className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">{fieldErrors.cProd}</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="qCom" className="block text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] mb-1">
                        qCom <span className="text-red-600 dark:text-red-400">*</span>
                      </label>
                      <input
                        id="qCom"
                        type="number"
                        min={1}
                        step="any"
                        required
                        value={formValues.qComRaw}
                        onChange={(e) => onChangeField('qComRaw', e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 font-mono text-sm text-[#1E293B] dark:text-[#F8FAFC] focus:border-[#0057B8] dark:focus:border-blue-500 focus:outline-none"
                      />
                      {fieldErrors.qCom && (
                        <p className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">{fieldErrors.qCom}</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="codigoObjetivo" className="block text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] mb-1">
                        codigoObjetivo <span className="text-red-600 dark:text-red-400">*</span>
                      </label>
                      <input
                        id="codigoObjetivo"
                        type="text"
                        required
                        value={formValues.codigoObjetivo}
                        onChange={(e) => onChangeField('codigoObjetivo', e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 font-mono text-sm text-[#1E293B] dark:text-[#F8FAFC] focus:border-[#0057B8] dark:focus:border-blue-500 focus:outline-none"
                      />
                      {fieldErrors.codigoObjetivo && (
                        <p className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">{fieldErrors.codigoObjetivo}</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="codigoClassificacao" className="block text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] mb-1">
                        codigoClassificacao <span className="font-normal text-slate-400">(opcional)</span>
                      </label>
                      <input
                        id="codigoClassificacao"
                        type="text"
                        placeholder="Opcional"
                        value={formValues.codigoClassificacao}
                        onChange={(e) => onChangeField('codigoClassificacao', e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 font-mono text-sm text-[#1E293B] dark:text-[#F8FAFC] focus:border-[#0057B8] dark:focus:border-blue-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label htmlFor="codigoCobranca" className="block text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] mb-1">
                        codigoCobranca <span className="text-red-600 dark:text-red-400">*</span>
                      </label>
                      <input
                        id="codigoCobranca"
                        type="text"
                        required
                        value={formValues.codigoCobranca}
                        onChange={(e) => onChangeField('codigoCobranca', e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 font-mono text-sm text-[#1E293B] dark:text-[#F8FAFC] focus:border-[#0057B8] dark:focus:border-blue-500 focus:outline-none"
                      />
                      {fieldErrors.codigoCobranca && (
                        <p className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">{fieldErrors.codigoCobranca}</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="faturar" className="block text-xs font-semibold text-slate-700 dark:text-[#CBD5E1] mb-1">
                        faturar
                      </label>
                      <select
                        id="faturar"
                        value={formValues.faturar ? 'true' : 'false'}
                        onChange={(e) => onChangeField('faturar', e.target.value === 'true')}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 font-mono text-sm text-[#1E293B] dark:text-[#F8FAFC] focus:border-[#0057B8] dark:focus:border-blue-500 focus:outline-none"
                      >
                        <option value="false">false</option>
                        <option value="true">true</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* General Form Error */}
          {fieldErrors.general && (
            <div className="rounded-xl border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs font-semibold text-red-800 dark:text-red-300">
              {fieldErrors.general}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2.5">
              {isGenerate ? (
                <button
                  type="submit"
                  disabled={isRunning}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0057B8] hover:bg-[#004494] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {isRunning ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  {isRunning ? 'Executando no Compy...' : 'Criar pedido no Compy e buscar título'}
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={isRunning}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0057B8] hover:bg-[#004494] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {isRunning ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                  {isRunning ? 'Consultando no Compy...' : 'Só consultar título'}
                </button>
              )}

              {isGenerate && (
                <button
                  type="button"
                  onClick={() => onOpenPayloadModal(toFormInputs(formValues))}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#334155] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Code2 className="h-4 w-4 text-[#0057B8] dark:text-blue-400" />
                  Ver payload
                </button>
              )}
            </div>

            {isRunning && (
              <button
                type="button"
                onClick={onStopExecution}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Parar
              </button>
            )}
          </div>
        </form>
      </section>

      {/* Execution Progress & Result Summary */}
      {currentExecution && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] p-6 space-y-5 transition-colors">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-[#1E293B] dark:text-[#F8FAFC]">
                Acompanhamento da Execução
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#CBD5E1] mt-0.5 font-mono tabular-nums">
                {currentExecution.xPed || '--'} · {currentExecution.calls.length}{' '}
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
              onOpenDetails={(exec) => onOpenDetails(exec)}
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
