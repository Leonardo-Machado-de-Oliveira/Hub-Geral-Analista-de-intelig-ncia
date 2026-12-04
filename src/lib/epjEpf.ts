import type { CallTrace, DocValidationResult, ExecutionRecord } from '@/src/types/compy';
import {
  base64ToPdfBlob,
  formatDateBR,
  getTodayLocalMidnight,
  isNenhumPedidoEncontrado,
  isPureBase64,
  parseValorBR,
  parseYMDLocal,
  triggerBlobDownload,
  triggerNewTabAnchor,
  tryParse,
} from '@/src/lib/compy';

// =========================================================================
// GERAÇÃO DE PEDIDOS e-PJ / e-PF (venda e-commerce)
// =========================================================================

export type EpjEpfProdutoId = 'EPJ' | 'EPF';

export interface EpjEpfProduto {
  id: EpjEpfProdutoId;
  label: string;
  /** Prefixo da identificação do pedido (xPed = prefixo + protocolo). */
  prefixo: string;
  /**
   * Código do produto no COMPY (cProd). `null` = ainda não confirmado:
   * a geração fica bloqueada para o produto até o código ser preenchido aqui.
   */
  cProd: number | null;
}

/**
 * Catálogo dos produtos.
 * - e-PJ: código 2173 (confirmado).
 * - e-PF: código PENDENTE DE DEFINIÇÃO. Não usar código provisório: quando o código
 *   for confirmado, basta preenchê-lo em `cProd` abaixo.
 */
export const EPJ_EPF_PRODUTOS: Record<EpjEpfProdutoId, EpjEpfProduto> = {
  EPJ: { id: 'EPJ', label: 'e-PJ', prefixo: 'E_PJ_', cProd: 2173 },
  EPF: { id: 'EPF', label: 'e-PF', prefixo: 'E_PF_', cProd: null },
};

export const EPJ_EPF_PRODUTO_IDS: EpjEpfProdutoId[] = ['EPJ', 'EPF'];

export function produtoDisponivel(id: EpjEpfProdutoId): boolean {
  const c = EPJ_EPF_PRODUTOS[id].cProd;
  return typeof c === 'number' && Number.isInteger(c) && c > 0;
}

/** Unidade (qCom) obrigatória: 1. */
export const EPJ_EPF_UNIDADE = 1;

/** Objetivo "Venda e-commerce" no COMPY. */
export const EPJ_EPF_CODIGO_OBJETIVO = '01';

/**
 * Pedidos e-PJ/e-PF são faturados na criação: o Compy emite a NF.
 * Usa o campo `faturar` do contrato do ws.SavePedido (o mesmo da emissão de títulos).
 */
export const EPJ_EPF_FATURAR = true;

/**
 * Condição de pagamento: mesmo padrão dos demais módulos (dupList com codigoCobranca,
 * padrão "1" = boleto Safe2Pay, igual à emissão de títulos e à mídia avulsa).
 */
export const EPJ_EPF_COBRANCA_PADRAO = '1';

/** Prazo máximo do vencimento, em dias a partir da criação do pedido. */
export const EPJ_EPF_VENC_MAX_DIAS = 5;

/**
 * Nome do campo de desconto no ws.SavePedido. `null` = ainda não confirmado.
 * Enquanto for null, pedidos com desconto > 0 ficam bloqueados (sem desconto, a geração segue).
 * Nenhum módulo do Hub envia desconto hoje, por isso o campo não é presumido.
 */
export const EPJ_EPF_CAMPO_DESCONTO: string | null = null;

export const EPJ_EPF_PROTOCOLO_MAX = 30;

// -------------------------------------------------------------------------
// Identificação, protocolo e desconto
// -------------------------------------------------------------------------

/** Normaliza o protocolo: sem espaços e em MAIÚSCULAS (o Compy grava o xPed assim). */
export function normalizarProtocolo(raw: string): string {
  return String(raw ?? '').replace(/\s+/g, '').toUpperCase();
}

export function validarProtocolo(protocolo: string): string | null {
  if (!protocolo) return 'Informe o número do protocolo.';
  if (!/^[A-Z0-9]+$/.test(protocolo)) return 'O protocolo deve conter apenas letras e números.';
  if (protocolo.length > EPJ_EPF_PROTOCOLO_MAX) {
    return `O protocolo deve ter no máximo ${EPJ_EPF_PROTOCOLO_MAX} caracteres.`;
  }
  return null;
}

/** E_PJ_12345678 (e-PJ) ou E_PF_12345678 (e-PF). */
export function gerarIdentificacao(produto: EpjEpfProdutoId, protocolo: string): string {
  const p = normalizarProtocolo(protocolo);
  return p ? `${EPJ_EPF_PRODUTOS[produto].prefixo}${p}` : '';
}

export interface DescontoParse {
  ok: boolean;
  /** Valor em reais (0 quando vazio). */
  valor: number;
  error: string | null;
}

/** Vazio ou zero = sem desconto. Aceita formato BR (1.234,56) ou 1234.56. */
export function parseDesconto(raw: string): DescontoParse {
  const txt = String(raw ?? '').trim();
  if (!txt) return { ok: true, valor: 0, error: null };
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(txt)) {
    return { ok: false, valor: NaN, error: 'Desconto inválido. Use o formato 10,00 ou 1.234,56.' };
  }
  const n = parseValorBR(txt);
  if (!Number.isFinite(n) || n < 0) {
    return { ok: false, valor: NaN, error: 'Desconto inválido. Use o formato 10,00 ou 1.234,56.' };
  }
  return { ok: true, valor: Number(n.toFixed(2)), error: null };
}

export function diasAteVencimento(vencYmd: string, hoje: Date = getTodayLocalMidnight()): number | null {
  const venc = parseYMDLocal(vencYmd);
  if (!venc) return null;
  return Math.round((venc.getTime() - hoje.getTime()) / 86400000);
}

export function validarVencimento(vencYmd: string, hoje: Date = getTodayLocalMidnight()): string | null {
  const diff = diasAteVencimento(vencYmd, hoje);
  if (diff === null) return 'Informe uma data de vencimento válida.';
  if (diff < 0) return 'O vencimento não pode ser anterior à data de criação do pedido.';
  if (diff > EPJ_EPF_VENC_MAX_DIAS) {
    return `O vencimento deve ser em até ${EPJ_EPF_VENC_MAX_DIAS} dias a partir de hoje (informado: +${diff} dias).`;
  }
  return null;
}

// -------------------------------------------------------------------------
// Validação completa
// -------------------------------------------------------------------------
export interface EpjEpfFormInput {
  produto: EpjEpfProdutoId | '';
  protocolo: string;
  docInfo: DocValidationResult;
  descontoRaw: string;
  codigoCobranca: string;
  vencYmd: string;
  operador: string;
}

export type EpjEpfFieldErrors = Partial<
  Record<'produto' | 'protocolo' | 'cliente' | 'desconto' | 'cobranca' | 'vencimento' | 'operador', string>
>;

export function validarPedidoEpjEpf(
  inp: EpjEpfFormInput,
  hoje: Date = getTodayLocalMidnight()
): { ok: boolean; errors: string[]; fieldErrors: EpjEpfFieldErrors } {
  const fe: EpjEpfFieldErrors = {};

  if (!inp.produto) {
    fe.produto = 'Selecione o tipo de produto (e-PJ ou e-PF).';
  } else if (!produtoDisponivel(inp.produto)) {
    fe.produto = `O código do produto ${EPJ_EPF_PRODUTOS[inp.produto].label} no COMPY ainda não foi configurado. Geração indisponível.`;
  }

  const protErr = validarProtocolo(normalizarProtocolo(inp.protocolo));
  if (protErr) fe.protocolo = protErr;

  if (!inp.docInfo.valid) fe.cliente = inp.docInfo.error || 'CPF/CNPJ do cliente inválido.';

  const desc = parseDesconto(inp.descontoRaw);
  if (!desc.ok) {
    fe.desconto = desc.error || 'Desconto inválido.';
  } else if (desc.valor > 0 && !EPJ_EPF_CAMPO_DESCONTO) {
    fe.desconto =
      'O envio de desconto ao COMPY ainda não foi confirmado (campo do ws.SavePedido pendente). Gere sem desconto ou aguarde a configuração.';
  }

  if (!inp.codigoCobranca.trim()) fe.cobranca = 'Informe a condição de pagamento (codigoCobranca).';

  const vencErr = validarVencimento(inp.vencYmd, hoje);
  if (vencErr) fe.vencimento = vencErr;

  if (!inp.operador.trim()) fe.operador = 'Informe o usuário responsável pela operação.';

  const errors = Object.values(fe).filter((m): m is string => !!m);
  return { ok: errors.length === 0, errors, fieldErrors: fe };
}

// -------------------------------------------------------------------------
// Payload ws.SavePedido (mesma estrutura da emissão de títulos / mídia avulsa)
// -------------------------------------------------------------------------
export interface EpjEpfPedidoInput {
  produto: EpjEpfProdutoId;
  xPed: string;
  docInfo: DocValidationResult;
  desconto: number;
  codigoCobranca: string;
  vencYmd: string;
}

export function buildEpjEpfSavePedidoPayload(inp: EpjEpfPedidoInput) {
  const cProd = EPJ_EPF_PRODUTOS[inp.produto].cProd;
  if (cProd === null) {
    throw new Error(`Código do produto ${EPJ_EPF_PRODUTOS[inp.produto].label} não configurado.`);
  }
  if (inp.desconto > 0 && !EPJ_EPF_CAMPO_DESCONTO) {
    throw new Error('Campo de desconto do COMPY não configurado.');
  }

  const pedido: Record<string, unknown> = {};
  if (inp.docInfo.type === 'cnpj') {
    pedido.cnpj = inp.docInfo.digits;
    pedido.cnpjFaturamento = inp.docInfo.digits;
  } else {
    pedido.cpf = inp.docInfo.digits;
    pedido.cpfFaturamento = inp.docInfo.digits;
  }
  pedido.xPed = inp.xPed;
  pedido.codigoObjetivo = EPJ_EPF_CODIGO_OBJETIVO;
  pedido.faturar = EPJ_EPF_FATURAR;

  // Sem preço informado: vai código + quantidade e o Compy aplica a própria tabela (como na mídia avulsa).
  const item: Record<string, unknown> = { cProd, qCom: EPJ_EPF_UNIDADE };
  if (inp.desconto > 0 && EPJ_EPF_CAMPO_DESCONTO) {
    item[EPJ_EPF_CAMPO_DESCONTO] = Number(inp.desconto.toFixed(2));
  }
  pedido.prodList = [item];

  pedido.dupList = [
    {
      dVenc: formatDateBR(inp.vencYmd),
      codigoCobranca: inp.codigoCobranca.trim() || EPJ_EPF_COBRANCA_PADRAO,
      podeEnviarImediatamente: true,
    },
  ];

  return { pedidoList: [pedido], sincrono: true };
}

// =========================================================================
// HISTÓRICO (registro persistido no servidor: /api/epj-epf/historico)
// =========================================================================

export type EpjEpfStatus = 'sucesso' | 'falha' | 'pendente';

export interface EpjEpfHistoricoRecord {
  id: string;
  criadoEm: string;
  atualizadoEm: string;
  usuario: string;
  usuarioApi?: string;
  produto: EpjEpfProdutoId;
  codigoProduto: number | null;
  protocolo: string;
  identificacao: string;
  clienteDoc: string;
  clienteTipo: 'cpf' | 'cnpj' | null;
  desconto: number;
  condicaoPagamento: string;
  vencimento: string;
  pedidoCompy: string | null;
  /** Pedido enviado com faturar = true (emissão de NF). */
  faturar?: boolean;
  /** Número da NF, quando o Compy o devolve nas respostas. */
  notaFiscal?: string | null;
  /** Avisos da operação (ex.: NF não identificada no retorno). */
  avisos?: string[];
  /** Arquivo da NF (link, PDF base64 ou XML) encontrado nas respostas do Compy. */
  nfArquivo?: NfArquivo | null;
  status: EpjEpfStatus;
  mensagemCompy: string | null;
  erro: string | null;
  /** Execução completa (etapas e chamadas ao Compy), para auditoria. */
  execucao?: ExecutionRecord | null;
  /** Verificações posteriores no Compy (para operações pendentes). */
  verificacoes?: Array<{ em: string; usuario: string; resultado: string }>;
}

export interface ClassificacaoExecucao {
  status: EpjEpfStatus;
  mensagemCompy: string | null;
  erro: string | null;
  pedidoCompy: string | null;
  notaFiscal: string | null;
  nfArquivo: NfArquivo | null;
  avisos: string[];
}

// -------------------------------------------------------------------------
// Arquivo da NF (DANFE) nas respostas do ws.Titulo / ws.Pedido
// -------------------------------------------------------------------------
export interface NfArquivo {
  /** Caminho do campo na resposta onde a NF foi encontrada (ex.: "linkDanfe"). */
  campo: string;
  tipo: 'url' | 'pdf_base64' | 'xml' | 'data_url';
  valor: string;
}

/** Campo com nome de NF: danfe, nfe, notaFiscal, ou nome começando/terminando em "nf". */
export function isCampoNf(chave: string): boolean {
  const k = chave.toLowerCase();
  return /danfe|nfe|notafiscal|^nf|nf$/.test(k);
}

function classificarValorNf(v: unknown): Pick<NfArquivo, 'tipo' | 'valor'> | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t)) return { tipo: 'url', valor: t };
  if (/^data:/i.test(t)) return { tipo: 'data_url', valor: t };
  if (t.startsWith('<') && /<(nfeProc|NFe|infNFe)\b/.test(t)) return { tipo: 'xml', valor: t };
  if (isPureBase64(t)) {
    const c = t.replace(/\s+/g, '');
    if (c.startsWith('JVBER')) return { tipo: 'pdf_base64', valor: c }; // "%PDF"
    if (c.startsWith('PD94') || c.startsWith('PG5') || c.startsWith('PE5')) {
      try {
        const xml = atob(c);
        if (/<(nfeProc|NFe|infNFe)\b/.test(xml)) return { tipo: 'xml', valor: xml };
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Procura o arquivo da NF num objeto de resposta (até 5 níveis). */
export function encontrarNfEmObjeto(obj: unknown, caminho = '', depth = 0): NfArquivo | null {
  if (depth > 5 || !obj || typeof obj !== 'object') return null;
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      const f = encontrarNfEmObjeto(tryParse(obj[i]), `${caminho}[${i}]`, depth + 1);
      if (f) return f;
    }
    return null;
  }
  const rec = obj as Record<string, unknown>;
  for (const [k, v] of Object.entries(rec)) {
    if (!isCampoNf(k)) continue;
    const c = classificarValorNf(v);
    if (c) return { campo: caminho ? `${caminho}.${k}` : k, ...c };
  }
  for (const [k, v] of Object.entries(rec)) {
    const child = tryParse(v);
    if (child && typeof child === 'object') {
      const f = encontrarNfEmObjeto(child, caminho ? `${caminho}.${k}` : k, depth + 1);
      if (f) return f;
    }
  }
  return null;
}

/** Arquivo da NF nas respostas OK do ws.Titulo e do ws.Pedido de uma execução. */
export function extrairArquivoNf(calls: CallTrace[]): NfArquivo | null {
  for (const c of calls) {
    if (c.interpretacao.tipo !== 'ok') continue;
    if (c.neuron !== 'ws.Titulo' && c.neuron !== 'ws.Pedido') continue;
    const f =
      encontrarNfEmObjeto(c.interpretacao.parsed?.dataObj) ?? encontrarNfEmObjeto(tryParse(c.responseBodyRaw));
    if (f) return f;
  }
  return null;
}

/** Baixa a NF (mesma estratégia do download do boleto). */
export async function baixarNf(
  arq: NfArquivo,
  xPed: string,
  notify: (msg: string, variant?: 'info' | 'success' | 'warning' | 'danger') => void
): Promise<void> {
  const base = `NF-${(xPed || 'pedido').replace(/[^A-Za-z0-9_\-.]/g, '_')}`;
  try {
    if (arq.tipo === 'pdf_base64') {
      triggerBlobDownload(base64ToPdfBlob(arq.valor), `${base}.pdf`);
      return;
    }
    if (arq.tipo === 'xml') {
      triggerBlobDownload(new Blob([arq.valor], { type: 'application/xml' }), `${base}.xml`);
      return;
    }
    if (arq.tipo === 'data_url') {
      const a = document.createElement('a');
      a.href = arq.valor;
      a.download = `${base}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }
    try {
      const res = await fetch(arq.valor);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const ext = /xml/i.test(blob.type) ? 'xml' : 'pdf';
      triggerBlobDownload(blob, `${base}.${ext}`);
    } catch {
      notify('Não foi possível baixar a NF direto (CORS); abrindo em outra aba.', 'warning');
      triggerNewTabAnchor(arq.valor);
    }
  } catch (err) {
    notify(`Falha ao baixar a NF: ${err instanceof Error ? err.message : String(err)}`, 'danger');
  }
}

/**
 * Download manual da NF: hoje a API do Compy (ws.Pedido / ws.Titulo) não devolve a nota.
 * O DANFSe é gerado pela tela do ERP a cada clique, na coluna "Nota" do pedido.
 */
export function avisoNfManual(xPed: string): string {
  return `NF emitida pelo COMPY. Baixe no ERP: Pedidos → ${xPed || 'pedido'} → coluna Nota.`;
}

/** Avisos antigos (anteriores ao download manual) que não devem mais ser exibidos. */
export function isAvisoNfObsoleto(aviso: string): boolean {
  return /Buscar NF no COMPY|número da NF não veio no retorno|arquivo da NF não veio/.test(aviso);
}

const CHAVES_NF = ['nNF', 'numeroNF', 'numeroNf', 'numeroNota', 'numeroNotaFiscal', 'notaFiscal', 'nf', 'NF'];

/**
 * Procura o número da NF nas respostas do Compy (SavePedido, conferência e título).
 * O nome do campo ainda não foi confirmado: se nenhum destes for encontrado, retorna null
 * e a operação recebe um aviso para conferir a NF no COMPY.
 */
export function extrairNotaFiscal(exec: Pick<ExecutionRecord, 'calls'>): string | null {
  for (const c of exec.calls) {
    if (c.interpretacao.tipo !== 'ok') continue;
    const obj = c.interpretacao.parsed?.dataObj;
    if (!obj) continue;
    for (const k of CHAVES_NF) {
      const v = obj[k];
      if ((typeof v === 'string' && v.trim()) || (typeof v === 'number' && v > 0)) return String(v).trim();
    }
  }
  return null;
}

const isFalhaComunicacao = (t: CallTrace) =>
  !!t.fetchError ||
  t.isTimeout ||
  t.interpretacao.tipo === 'transporte' ||
  t.interpretacao.tipo === 'html' ||
  (t.httpStatus !== null && t.httpStatus >= 500);

/** Procura o identificador do pedido no retorno do ws.Pedido (conferência). */
export function extrairPedidoCompy(dataObj: Record<string, unknown> | null | undefined, xPed: string): string {
  if (dataObj) {
    for (const k of ['numero', 'numeroPedido', 'nPed', 'idPedido', 'codigoPedido']) {
      const v = dataObj[k];
      if ((typeof v === 'string' && v.trim()) || typeof v === 'number') return String(v).trim();
    }
    const x = dataObj.xPed;
    if (typeof x === 'string' && x.trim()) return x.trim();
  }
  return xPed;
}

/**
 * Status da operação a partir da execução do fluxo compartilhado.
 * - sucesso: o pedido apareceu na conferência (ws.Pedido) após o ws.SavePedido.
 * - falha: nada foi gravado com certeza (validação, pedido já existente, recusa do Compy,
 *   pré-checagem sem comunicação, ou seja, ws.SavePedido não enviado).
 * - pendente: o ws.SavePedido foi enviado mas não houve confirmação definitiva
 *   (timeout, erro 5xx/rede, ou o pedido ainda não apareceu na conferência).
 */
export function classificarExecucao(exec: ExecutionRecord): ClassificacaoExecucao {
  const r = exec.result;
  const saveCall = exec.calls.find((c) => c.neuron === 'ws.SavePedido');
  const confCalls = exec.calls.filter((c) => c.neuron === 'ws.Pedido' && c.etapa.startsWith('Conferência'));
  const confOk = confCalls.find((c) => c.interpretacao.tipo === 'ok');

  if (confOk) {
    return {
      status: 'sucesso',
      mensagemCompy: saveCall?.interpretacao.msg || r?.title || 'Pedido confirmado no COMPY',
      erro: null,
      pedidoCompy: extrairPedidoCompy(confOk.interpretacao.parsed?.dataObj, exec.xPed),
      notaFiscal: extrairNotaFiscal(exec),
      nfArquivo: extrairArquivoNf(exec.calls),
      avisos: [
        ...(r?.warnings ?? []),
        ...(extrairArquivoNf(exec.calls) ? [] : [avisoNfManual(exec.xPed)]),
      ],
    };
  }

  if (!saveCall) {
    const pre = exec.calls.find((c) => c.etapa === 'Pré-checagem');
    return {
      status: 'falha',
      mensagemCompy: pre ? pre.interpretacao.msg : null,
      erro: r ? `${r.title}${r.message ? ` · ${r.message}` : ''}` : 'Operação não concluída.',
      pedidoCompy: null,
      notaFiscal: null,
      nfArquivo: null,
      avisos: [],
    };
  }

  if (saveCall.interpretacao.tipo !== 'ok') {
    if (isFalhaComunicacao(saveCall)) {
      return {
        status: 'pendente',
        mensagemCompy: saveCall.interpretacao.msg,
        erro: 'Falha de comunicação no ws.SavePedido: o COMPY pode ter gravado o pedido. Verifique antes de gerar de novo.',
        pedidoCompy: null,
        notaFiscal: null,
        nfArquivo: null,
        avisos: [],
      };
    }
    return {
      status: 'falha',
      mensagemCompy: saveCall.interpretacao.msg,
      erro: r?.message || saveCall.interpretacao.msg,
      pedidoCompy: null,
      notaFiscal: null,
      nfArquivo: null,
      avisos: [],
    };
  }

  // SavePedido aceito, mas a conferência não encontrou o pedido (ou falhou / foi interrompida).
  const ultimaConf = confCalls[confCalls.length - 1];
  return {
    status: 'pendente',
    mensagemCompy: saveCall.interpretacao.msg,
    erro: ultimaConf
      ? `Pedido ainda não confirmado na conferência: ${ultimaConf.interpretacao.msg}. Verifique no COMPY antes de gerar de novo.`
      : 'Execução interrompida após o envio ao COMPY. Verifique no COMPY antes de gerar de novo.',
    pedidoCompy: null,
    notaFiscal: null,
    nfArquivo: null,
    avisos: [],
  };
}

/** Resultado de uma verificação posterior (ws.Pedido {xPed}) de uma operação pendente. */
export function classificarVerificacao(trace: CallTrace): {
  status: EpjEpfStatus;
  resultado: string;
  pedidoCompy: string | null;
  notaFiscal?: string | null;
  nfArquivo?: NfArquivo | null;
} {
  if (trace.interpretacao.tipo === 'ok') {
    return {
      status: 'sucesso',
      resultado: 'Pedido encontrado no COMPY.',
      pedidoCompy: extrairPedidoCompy(trace.interpretacao.parsed?.dataObj, ''),
      notaFiscal: extrairNotaFiscal({ calls: [trace] }),
      nfArquivo: extrairArquivoNf([trace]),
    };
  }
  if (isNenhumPedidoEncontrado(trace.interpretacao)) {
    return {
      status: 'falha',
      resultado: 'Pedido não encontrado no COMPY: a solicitação não foi processada.',
      pedidoCompy: null,
    };
  }
  return {
    status: 'pendente',
    resultado: `Não foi possível verificar: ${trace.interpretacao.msg}`,
    pedidoCompy: null,
  };
}

// -------------------------------------------------------------------------
// Filtros do histórico
// -------------------------------------------------------------------------
export interface EpjEpfFiltros {
  produto: EpjEpfProdutoId | 'all';
  status: EpjEpfStatus | 'all';
  de: string; // YYYY-MM-DD (inclusive)
  ate: string; // YYYY-MM-DD (inclusive)
  protocolo: string;
  cliente: string;
}

export const FILTROS_VAZIOS: EpjEpfFiltros = {
  produto: 'all',
  status: 'all',
  de: '',
  ate: '',
  protocolo: '',
  cliente: '',
};

function ymdLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function filtrarHistorico(list: EpjEpfHistoricoRecord[], f: EpjEpfFiltros): EpjEpfHistoricoRecord[] {
  const prot = normalizarProtocolo(f.protocolo);
  const cli = f.cliente.trim().toLowerCase();
  const cliDigits = cli.replace(/\D/g, '');
  return list
    .filter((r) => {
      if (f.produto !== 'all' && r.produto !== f.produto) return false;
      if (f.status !== 'all' && r.status !== f.status) return false;
      const dia = ymdLocal(r.criadoEm);
      if (f.de && dia < f.de) return false;
      if (f.ate && dia > f.ate) return false;
      if (prot && !r.protocolo.includes(prot)) return false;
      if (cli) {
        const okDigits = cliDigits ? r.clienteDoc.includes(cliDigits) : false;
        if (!okDigits) return false;
      }
      return true;
    })
    .sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));
}

/** Operação que impede nova geração para o mesmo produto + protocolo. */
export function encontrarBloqueio(
  list: EpjEpfHistoricoRecord[],
  produto: EpjEpfProdutoId,
  protocolo: string
): EpjEpfHistoricoRecord | null {
  const p = normalizarProtocolo(protocolo);
  return (
    list.find((r) => r.produto === produto && r.protocolo === p && r.status === 'sucesso') ??
    list.find((r) => r.produto === produto && r.protocolo === p && r.status === 'pendente') ??
    null
  );
}

// -------------------------------------------------------------------------
// Cliente HTTP do histórico (servidor Express do Hub)
// -------------------------------------------------------------------------
const API = '/api/epj-epf/historico';

async function lerJson(res: Response): Promise<any> {
  const txt = await res.text();
  try {
    return txt ? JSON.parse(txt) : {};
  } catch {
    return { message: txt };
  }
}

export class HistoricoConflitoError extends Error {
  existente: EpjEpfHistoricoRecord;
  constructor(msg: string, existente: EpjEpfHistoricoRecord) {
    super(msg);
    this.existente = existente;
  }
}

export async function listarHistoricoEpjEpf(): Promise<EpjEpfHistoricoRecord[]> {
  const res = await fetch(API, { headers: { Accept: 'application/json' } });
  const body = await lerJson(res);
  if (!res.ok || !Array.isArray(body?.records)) {
    throw new Error(body?.message || `Histórico indisponível (HTTP ${res.status}).`);
  }
  return body.records as EpjEpfHistoricoRecord[];
}

export async function criarRegistroEpjEpf(
  rec: Omit<EpjEpfHistoricoRecord, 'id' | 'criadoEm' | 'atualizadoEm'>
): Promise<EpjEpfHistoricoRecord> {
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(rec),
  });
  const body = await lerJson(res);
  if (res.status === 409 && body?.existente) {
    throw new HistoricoConflitoError(body.message || 'Operação já registrada.', body.existente);
  }
  if (!res.ok || !body?.record) {
    throw new Error(body?.message || `Não foi possível registrar no histórico (HTTP ${res.status}).`);
  }
  return body.record as EpjEpfHistoricoRecord;
}

export async function atualizarRegistroEpjEpf(
  id: string,
  patch: Partial<Omit<EpjEpfHistoricoRecord, 'id' | 'criadoEm' | 'atualizadoEm'>>
): Promise<EpjEpfHistoricoRecord> {
  let ultimoErro: unknown = null;
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    try {
      const res = await fetch(`${API}/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(patch),
      });
      const body = await lerJson(res);
      if (res.ok && body?.record) return body.record as EpjEpfHistoricoRecord;
      ultimoErro = new Error(body?.message || `HTTP ${res.status}`);
      if (res.status >= 400 && res.status < 500) break;
    } catch (err) {
      ultimoErro = err;
    }
    await new Promise((r) => setTimeout(r, 1000 * tentativa));
  }
  throw ultimoErro instanceof Error ? ultimoErro : new Error(String(ultimoErro));
}
