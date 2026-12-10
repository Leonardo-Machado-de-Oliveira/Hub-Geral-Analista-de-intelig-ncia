import type { CompyConfig, DocValidationResult } from '@/src/types/compy';
import { formatDateBR, getTodayLocalMidnight, parseYMDLocal } from '@/src/lib/compy';
import {
  encontrarProximoLivre,
  formatSequencia,
  loadUltimo,
  saveUltimo,
  type SequenciaDef,
} from '@/src/lib/sequencia';

// =========================================================================
// VENDA AVULSA DE MÍDIAS (TOKEN / CARTÃO / LEITORA)
// =========================================================================

export type MidiaProdutoId = 'TOKEN' | 'CARTAO' | 'LEITORA';

export const CPROD_LEITORA = 5010221;
export const PRECO_FIXO_LEITORA = 150;

export interface MidiaComponente {
  nome: string;
  cProd: number;
  qCom: number;
  /** Preço unitário fixo do item (tem prioridade sobre os preços editáveis da tela). */
  precoFixo?: number;
}

export interface MidiaProduto {
  id: MidiaProdutoId;
  label: string;
  componentes: MidiaComponente[];
}

/** Composição de 1 unidade de cada produto (regra de negócio). */
export const MIDIA_PRODUTOS: MidiaProduto[] = [
  {
    id: 'TOKEN',
    label: 'TOKEN',
    componentes: [
      { nome: 'Token', cProd: 5010231, qCom: 1 },
      { nome: 'Middleware Token', cProd: 5010302, qCom: 1 },
    ],
  },
  {
    id: 'CARTAO',
    label: 'CARTÃO',
    componentes: [
      { nome: 'Cartão', cProd: 3689, qCom: 1 },
      { nome: 'Middleware Cartão', cProd: 5010301, qCom: 1 },
    ],
  },
  {
    id: 'LEITORA',
    label: 'LEITORA',
    componentes: [{ nome: 'Leitora', cProd: CPROD_LEITORA, qCom: 1, precoFixo: PRECO_FIXO_LEITORA }],
  },
];

/**
 * Objetivo do pedido no Compy:
 * - qualquer pedido com Leitora (produto, tipo 00) usa Venda E-commerce (01), sozinha ou misturada;
 *   o Compy recusa a Leitora no objetivo 02 ("só serviços, tipo 09") e manda usar o objetivo para
 *   produtos quando o pedido tem produto + serviço (teste real de 10/12);
 * - Token/Cartão sem Leitora: valor configurado na tela (padrão 02, Prestação de Serviço).
 * Pedido misto em 01 depende do cadastro do objetivo 01 no Compy aceitar os serviços (a confirmar).
 */
export const OBJETIVO_COM_LEITORA = '01';

export function objetivoDoPedido(itens: Array<{ cProd: number }>, params: { codigoObjetivo: string }): string {
  if (itens.some((i) => i.cProd === CPROD_LEITORA)) return OBJETIVO_COM_LEITORA;
  return params.codigoObjetivo.trim() || '02';
}

export function getMidiaProduto(id: MidiaProdutoId | ''): MidiaProduto | null {
  return MIDIA_PRODUTOS.find((p) => p.id === id) ?? null;
}

// -------------------------------------------------------------------------
// Seleção de vários produtos no mesmo pedido/boleto
// Ex.: CARTÃO + LEITORA, CARTÃO + TOKEN, 2× TOKEN.
// -------------------------------------------------------------------------
export const MIDIA_QTD_MAX = 20;

/** Quantidade de cada produto escolhido (0 ou ausente = não incluído). */
export type MidiaSelecao = Partial<Record<MidiaProdutoId, number>>;

export function produtosSelecionados(selecao: MidiaSelecao): Array<{ produto: MidiaProduto; qtd: number }> {
  return MIDIA_PRODUTOS.map((produto) => ({ produto, qtd: Math.floor(Number(selecao[produto.id]) || 0) })).filter(
    (x) => x.qtd > 0
  );
}

/**
 * Itens do pedido: componentes de cada produto multiplicados pela quantidade.
 * O mesmo código (cProd) aparece uma vez só, com as quantidades somadas.
 */
export function montarComponentes(selecao: MidiaSelecao): MidiaComponente[] {
  const porCodigo = new Map<number, MidiaComponente>();
  for (const { produto, qtd } of produtosSelecionados(selecao)) {
    for (const c of produto.componentes) {
      const atual = porCodigo.get(c.cProd);
      if (atual) atual.qCom += c.qCom * qtd;
      else porCodigo.set(c.cProd, { ...c, qCom: c.qCom * qtd });
    }
  }
  return [...porCodigo.values()];
}

/** Rótulo para histórico e acompanhamento: "CARTÃO + LEITORA", "2× TOKEN + CARTÃO". */
export function rotuloSelecao(selecao: MidiaSelecao): string {
  return produtosSelecionados(selecao)
    .map(({ produto, qtd }) => (qtd > 1 ? `${qtd}× ${produto.label}` : produto.label))
    .join(' + ');
}

// -------------------------------------------------------------------------
// Numeração MIDIAAVULSA
// -------------------------------------------------------------------------
export const MIDIA_PREFIXO = 'MIDIAAVULSA';
/** Último número conhecido no ERP quando o módulo foi criado (MIDIAAVULSA35408). */
export const MIDIA_ULTIMO_CONHECIDO = 35408;
export const MIDIA_ULTIMO_STORAGE_KEY = 'safetitulo_midia_ultimo_v1';
export const MIDIA_PRECOS_STORAGE_KEY = 'safetitulo_midia_precos_v1';
export const MIDIA_PARAMS_STORAGE_KEY = 'safetitulo_midia_params_v1';

export const SEQ_MIDIA: SequenciaDef = {
  prefixo: MIDIA_PREFIXO,
  storageKey: MIDIA_ULTIMO_STORAGE_KEY,
  ultimoConhecido: MIDIA_ULTIMO_CONHECIDO,
  digitos: 1,
};

export function formatMidiaXPed(numero: number): string {
  return formatSequencia(SEQ_MIDIA, numero);
}

export function loadUltimoMidia(): number {
  return loadUltimo(SEQ_MIDIA);
}

export function saveUltimoMidia(numero: number): void {
  saveUltimo(SEQ_MIDIA, numero);
}

/** Próximo MIDIAAVULSA livre, verificado no Compy (ver encontrarProximoLivre). */
export function encontrarProximoMidiaLivre(
  config: CompyConfig,
  signal?: AbortSignal,
  onProbe?: (xPed: string) => void
): Promise<{ numero: number; xPed: string }> {
  return encontrarProximoLivre(SEQ_MIDIA, config, signal, onProbe);
}

// -------------------------------------------------------------------------
// Preços (opcional): só usados se o Compy não precificar sozinho via API
// -------------------------------------------------------------------------
export type MidiaPrecos = Record<string, number>; // chave = cProd

export function loadMidiaPrecos(): MidiaPrecos {
  try {
    const raw = localStorage.getItem(MIDIA_PRECOS_STORAGE_KEY);
    const obj = raw ? JSON.parse(raw) : {};
    const out: MidiaPrecos = {};
    for (const [k, v] of Object.entries(obj ?? {})) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) out[k] = Number(n.toFixed(2));
    }
    return out;
  } catch {
    return {};
  }
}

export function saveMidiaPrecos(precos: MidiaPrecos): void {
  try {
    localStorage.setItem(MIDIA_PRECOS_STORAGE_KEY, JSON.stringify(precos));
  } catch {
    // ignore
  }
}

export interface MidiaParams {
  codigoObjetivo: string;
  codigoCobranca: string;
}

/**
 * Padrões da venda avulsa de mídias. Via API o Compy não aplica objetivo/cobrança
 * sozinho (erro "O objetivo para serviço não foi encontrado").
 * - Objetivo: 02.
 * - Cobrança: 1 (boleto Safe2Pay, o mesmo da emissão de títulos).
 */
export const MIDIA_PARAMS_PADRAO: MidiaParams = {
  codigoObjetivo: '02',
  codigoCobranca: '1',
};

export function loadMidiaParams(): MidiaParams {
  try {
    const raw = localStorage.getItem(MIDIA_PARAMS_STORAGE_KEY);
    const obj = raw ? JSON.parse(raw) : {};
    const pick = (v: unknown, padrao: string) =>
      typeof v === 'string' && v.trim() !== '' ? v.trim() : padrao;
    return {
      codigoObjetivo: pick(obj?.codigoObjetivo, MIDIA_PARAMS_PADRAO.codigoObjetivo),
      codigoCobranca: pick(obj?.codigoCobranca, MIDIA_PARAMS_PADRAO.codigoCobranca),
    };
  } catch {
    return { ...MIDIA_PARAMS_PADRAO };
  }
}

export function saveMidiaParams(params: MidiaParams): void {
  try {
    localStorage.setItem(MIDIA_PARAMS_STORAGE_KEY, JSON.stringify(params));
  } catch {
    // ignore
  }
}

export interface MidiaItemCalculado extends MidiaComponente {
  vUnCom: number | null;
  vProd: number | null;
}

export interface MidiaComposicao {
  itens: MidiaItemCalculado[];
  /** Total só é conhecido se todos os itens tiverem preço configurado. */
  total: number | null;
  precoPeloErp: boolean;
}

export function calcularComposicao(componentes: MidiaComponente[], precos: MidiaPrecos): MidiaComposicao {
  const itens = componentes.map((c) => {
    const p = c.precoFixo ?? precos[String(c.cProd)];
    const vUnCom = typeof p === 'number' && Number.isFinite(p) ? Number(p.toFixed(2)) : null;
    return {
      ...c,
      vUnCom,
      vProd: vUnCom === null ? null : Number((vUnCom * c.qCom).toFixed(2)),
    };
  });
  const todosComPreco = itens.every((i) => i.vProd !== null);
  const total = todosComPreco
    ? Number(itens.reduce((acc, i) => acc + (i.vProd as number), 0).toFixed(2))
    : null;
  return { itens, total, precoPeloErp: !todosComPreco };
}

// -------------------------------------------------------------------------
// Payload ws.SavePedido
// -------------------------------------------------------------------------
export interface MidiaPedidoInput {
  xPed: string;
  docInfo: DocValidationResult;
  composicao: MidiaComposicao;
  vencYmd: string;
  params: MidiaParams;
}

export function buildMidiaSavePedidoPayload(inp: MidiaPedidoInput) {
  const pedido: Record<string, unknown> = {};
  if (inp.docInfo.type === 'cnpj') {
    pedido.cnpj = inp.docInfo.digits;
    pedido.cnpjFaturamento = inp.docInfo.digits;
  } else {
    pedido.cpf = inp.docInfo.digits;
    pedido.cpfFaturamento = inp.docInfo.digits;
  }
  pedido.xPed = inp.xPed;
  pedido.codigoObjetivo = objetivoDoPedido(inp.composicao.itens, inp.params);
  pedido.faturar = false;

  // Sem preço configurado, vai só código + quantidade: o Compy aplica a tabela de preços dele.
  // Com preço configurado em todos os itens, envia vUnCom/vProd. Itens com preço fixo (Leitora)
  // sempre enviam o preço, mesmo que os demais fiquem com o preço do Compy.
  pedido.prodList = inp.composicao.itens.map((i) => {
    const item: Record<string, unknown> = { cProd: i.cProd, qCom: i.qCom };
    const enviaPreco = !inp.composicao.precoPeloErp || i.precoFixo !== undefined;
    if (enviaPreco && i.vUnCom !== null && i.vProd !== null) {
      item.vUnCom = i.vUnCom;
      item.vProd = i.vProd;
    }
    return item;
  });

  const dup: Record<string, unknown> = {
    dVenc: formatDateBR(inp.vencYmd),
    podeEnviarImediatamente: true,
  };
  dup.codigoCobranca = inp.params.codigoCobranca.trim() || MIDIA_PARAMS_PADRAO.codigoCobranca;
  pedido.dupList = [dup];

  return { pedidoList: [pedido], sincrono: true };
}

// -------------------------------------------------------------------------
// Validação (mesmas regras de vencimento da emissão de títulos)
// -------------------------------------------------------------------------
export function validateMidiaPedido(inp: {
  xPed: string;
  docInfo: DocValidationResult;
  componentes: MidiaComponente[];
  composicao: MidiaComposicao | null;
  vencYmd: string;
}): { ok: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!/^MIDIAAVULSA\d+$/.test(inp.xPed)) {
    errors.push('Número do pedido não gerado. Clique em "Gerar número".');
  }
  if (!inp.docInfo.valid) {
    errors.push(inp.docInfo.error || 'CPF/CNPJ do cliente inválido.');
  }
  if (inp.componentes.length === 0) {
    errors.push('Selecione ao menos um produto (TOKEN, CARTÃO ou LEITORA).');
  } else if (!inp.composicao || inp.composicao.itens.length !== inp.componentes.length) {
    errors.push('Composição do pedido não carregada.');
  } else {
    for (const i of inp.composicao.itens) {
      if (!Number.isInteger(i.cProd) || i.cProd <= 0) errors.push(`Código de produto inválido: ${i.cProd}.`);
      if (!Number.isInteger(i.qCom) || i.qCom < 1) errors.push(`Quantidade inválida para ${i.nome}.`);
    }
  }

  const venc = parseYMDLocal(inp.vencYmd);
  if (!venc) {
    errors.push('Informe uma data de vencimento válida.');
  } else {
    const diff = Math.round((venc.getTime() - getTodayLocalMidnight().getTime()) / 86400000);
    if (diff < 0 || diff > 10) {
      errors.push(`Vencimento deve estar entre hoje e +10 dias (atual: ${diff >= 0 ? `+${diff}` : diff} dias).`);
    }
  }

  return { ok: errors.length === 0, errors };
}
