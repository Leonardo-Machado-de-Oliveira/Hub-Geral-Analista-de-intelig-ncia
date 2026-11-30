import type { CompyConfig, OperationStatus } from '@/src/types/compy';
import {
  buildPedidoPayload,
  buildTituloPayload,
  callCompy,
  extractPedidoDoc,
  findBoletoLink,
  formatCurrencyBR,
  formatDateBR,
  formatDateYMD,
  getTodayLocalMidnight,
  isNenhumTituloEncontrado,
  onlyDigits,
  parseNumericField,
  parseValorBR,
  parseYMDLocal,
  validateCpfCnpj,
} from '@/src/lib/compy';
import { dividirValorEmPartes, runBulkCorrecao, type BulkInputItem, type BulkRunOutput } from '@/src/lib/bulkCorrecao';

// =========================================================================
// GESTÃO DE EMPENHOS
// Recebimento (texto do e-mail colado), conferência, correção dos pedidos
// (reaproveita runBulkCorrecao), vencimento, informações complementares,
// faturamento agrupado (feito no ERP pelo operador) e busca do boleto (ws.Titulo).
// Nenhuma ação no ERP acontece sem clique de confirmação do operador.
// =========================================================================

export const EMPENHOS_STORAGE_KEY = 'safetitulo_empenhos_v1';
export const OPERADOR_STORAGE_KEY = 'safetitulo_operador_v1';

/** Regras fixas dos faturamentos feitos por este módulo. */
export const TIPO_FATURAMENTO_EMPENHO = 'Empenho';
export const OBJETIVO_NF_EMPENHO = 'Prestação de Serviço e-commerce';
export const VENC_LIMITE_DIAS = 45;
export const VENC_DIAS_SUGERIDOS = [15, 20, 25];
export const ALIQUOTA_IR = 4.8;

export type EmpenhoStatus =
  | 'recebido'
  | 'aguardando_conferencia'
  | 'aguardando_correcao'
  | 'aguardando_faturamento'
  | 'aguardando_boleto'
  | 'concluido'
  | 'erro'
  | 'cancelado';

export const STATUS_LABEL: Record<EmpenhoStatus, string> = {
  recebido: 'Recebido',
  aguardando_conferencia: 'Aguardando conferência',
  aguardando_correcao: 'Aguardando correção dos pedidos',
  aguardando_faturamento: 'Aguardando faturamento',
  aguardando_boleto: 'Aguardando emissão de boleto',
  concluido: 'Concluído',
  erro: 'Erro no processamento',
  cancelado: 'Cancelado',
};

export type ModoValor = 'total' | 'unitario';

/** Dados exatamente como interpretados do e-mail. Nunca são alterados depois de criados. */
export interface EmpenhoDadosEmail {
  assunto: string;
  oc: string;
  protocolos: string[];
  modelo: string;
  formaPagamento: string;
  valorRaw: string;
  valor: number | null;
  modoValor: ModoValor;
  vencimentoRaw: string;
  /** Data absoluta pedida (AAAA-MM-DD), quando o e-mail informa uma data. */
  vencimentoYmd: string | null;
  /** "30 dias após a emissão" → 30. */
  vencimentoDiasAposEmissao: number | null;
  cnpjRaw: string;
  cnpj: string;
  razaoSocial: string;
  retencaoIR: boolean | null;
}

export interface ConsultaPedido {
  em: string;
  ok: boolean;
  msg: string;
  xNome?: string;
  doc?: string;
  vTot?: number | null;
  dEmi?: string;
  qtdItens?: number;
}

export interface CandidatoVersao {
  xPed: string;
  dEmi: string | null;
  vTot: number | null;
  ok: boolean;
  msg: string;
}

export interface EmpenhoProtocolo {
  original: string;
  /** Pedido efetivamente usado no faturamento (pode ser a versão de renovação do CD). */
  utilizado: string;
  renovacaoCD: boolean;
  candidatos: CandidatoVersao[];
  valor: number | null;
  consulta?: ConsultaPedido;
  correcao?: { em: string; status: OperationStatus | 'dispensada'; msg: string; conferido?: string };
  titulo?: { em: string; ok: boolean; msg: string; boletoLink?: string | null; valor?: number | null };
}

export interface EmpenhoAuditoria {
  em: string;
  usuario: string;
  acao: string;
  detalhe: string;
}

export interface EmpenhoEditavel {
  cnpj: string;
  razaoSocial: string;
  modelo: string;
  formaPagamento: string;
  modoValor: ModoValor;
  valorInformado: number | null;
  retencaoIR: boolean | null;
}

export interface EmpenhoRecord {
  id: string;
  criadoEm: string;
  /** Data de recebimento do e-mail (AAAA-MM-DD). */
  recebidoEm: string;
  solicitante: string;
  origemTexto: string;
  hashOrigem: string;
  original: EmpenhoDadosEmail;
  editado: EmpenhoEditavel;
  protocolos: EmpenhoProtocolo[];
  vencimentoYmd: string | null;
  infoComplementar: string;
  observacoes: string;
  anexo?: { nome: string; tipo: string; tamanho: number };
  conferidoEm?: string;
  faturamento: { confirmadoEm?: string; numeroNF?: string; obs?: string };
  boletoManual?: { em: string; obs: string };
  concluidoEm?: string;
  canceladoEm?: string;
  abertoEm?: string;
  auditoria: EmpenhoAuditoria[];
}

// =========================================================================
// PARSER DO E-MAIL
// Aceita o texto copiado do Outlook (tabela vira "rótulo<TAB>valor" ou
// "rótulo" numa linha e o valor na seguinte) ou "Rótulo: valor".
// Variações vistas nos e-mails reais: Modelo/Produto, "CNPJ para faturamento"/
// "CPF/CNPJ para faturar a Nota Fiscal", "Vencimento: 20/11", "30 dias após a
// emissão", protocolos separados por "/", "," ou espaço.
// =========================================================================

/** Minúsculas e sem acento, preservando o tamanho (um caractere por posição). */
function fold(s: string): string {
  return s
    .split('')
    .map((ch) => ch.normalize('NFD')[0])
    .join('')
    .toLowerCase();
}

interface CampoDef {
  key: keyof typeof LABELS;
}

const LABELS = {
  oc: ['ordem de compra', 'ordem de servico', 'numero do empenho', 'n. do empenho', 'empenho n', 'nota de empenho', 'empenho'],
  protocolo: ['protocolos', 'protocolo'],
  modelo: ['modelo', 'produto'],
  formaPagamento: ['forma de pagamento', 'forma pagamento'],
  valor: ['valor unitario', 'valor total', 'valor'],
  vencimento: ['data de vencimento', 'vencimento'],
  cnpj: ['cpf/cnpj para faturar a nota fiscal', 'cpf/cnpj para faturamento', 'cnpj para faturamento', 'cnpj para faturar', 'cpf/cnpj', 'cnpj'],
  razao: ['razao social', 'nome empresarial'],
  ir: ['devera ser retido ir de 4,80%', 'devera ser retido ir de 4,8%', 'retencao de ir de 4,80%', 'retencao de ir', 'retido ir', 'reter ir'],
} as const;

const TODOS_ROTULOS: string[] = Object.values(LABELS).flat();

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

function linhaEhRotulo(linhaFold: string): boolean {
  const t = linhaFold.replace(/^[\s*•\-]+/, '');
  return TODOS_ROTULOS.some((r) => new RegExp(`^${escapeRe(r)}\\s*[:?]`).test(t) || t.trim() === r);
}

/** Procura o rótulo no início de uma linha; o valor é o resto da linha ou a próxima linha não vazia. */
function extrairCampo(linhas: string[], { key }: CampoDef): { valor: string; rotulo: string } | null {
  const folded = linhas.map(fold);
  for (const rotulo of LABELS[key]) {
    const re = new RegExp(`^[\\s*•\\-]*${escapeRe(rotulo)}(?![a-z0-9])\\s*\\??\\s*:?\\s*\\??\\s*(.*)$`);
    for (let i = 0; i < folded.length; i++) {
      const m = re.exec(folded[i]);
      if (!m) continue;
      const inicio = folded[i].length - m[1].length;
      let valor = linhas[i].slice(inicio).trim();
      if (!valor) {
        for (let j = i + 1; j < linhas.length && j <= i + 3; j++) {
          if (!linhas[j].trim()) continue;
          if (!linhaEhRotulo(folded[j])) valor = linhas[j].trim();
          break;
        }
      }
      if (valor) return { valor, rotulo };
    }
  }
  return null;
}

export function extrairProtocolos(texto: string): string[] {
  const out: string[] = [];
  const re = /\b\d{8,12}(?:_[A-Za-z0-9]+)?\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto))) {
    const p = m[0].toUpperCase();
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

function extrairValor(raw: string): number | null {
  const m = /(\d{1,3}(?:\.\d{3})*,\d{1,2}|\d+(?:[.,]\d{1,2})?)/.exec(raw.replace(/\s/g, ''));
  if (!m) return null;
  const v = parseValorBR(m[1]);
  return Number.isFinite(v) && v > 0 ? Number(v.toFixed(2)) : null;
}

/** Resolve "17/12/2026", "17/12/26", "20/11" (ano inferido) ou "30 dias após a emissão". */
export function interpretarVencimento(
  raw: string,
  referencia: Date
): { ymd: string | null; dias: number | null } {
  const t = fold(raw);
  const dias = /(\d{1,3})\s*dias?/.exec(t);
  if (dias) return { ymd: null, dias: Number(dias[1]) };
  const m = /(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/.exec(t);
  if (!m) return { ymd: null, dias: null };
  const d = Number(m[1]);
  const mo = Number(m[2]) - 1;
  let y: number;
  if (m[3]) {
    y = Number(m[3]);
    if (y < 100) y += 2000;
  } else {
    y = referencia.getFullYear();
    const tentativa = new Date(y, mo, d);
    // Sem ano: se a data já passou há mais de 30 dias em relação ao e-mail, é do ano seguinte.
    if (tentativa.getTime() < referencia.getTime() - 30 * 86400000) y += 1;
  }
  const dt = new Date(y, mo, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo || dt.getDate() !== d) return { ymd: null, dias: null };
  return { ymd: formatDateYMD(dt), dias: null };
}

function interpretarSimNao(raw: string): boolean | null {
  const t = fold(raw);
  if (/\bsim\b/.test(t)) return true;
  if (/\bnao\b/.test(t)) return false;
  return null;
}

export interface ParseEmpenhoResult {
  dados: EmpenhoDadosEmail;
  avisos: string[];
  /** Campos não encontrados no texto (ficam destacados na conferência). */
  faltando: Array<keyof EmpenhoDadosEmail>;
}

export function parseEmpenhoEmail(textoBruto: string, assuntoInformado: string, referencia: Date): ParseEmpenhoResult {
  const texto = textoBruto.replace(/\r/g, '').replace(/ /g, ' ');
  const linhasBrutas = texto.split('\n');
  // Tabela copiada do Outlook vira "Rótulo:\tValor": quebra em duas colunas lógicas.
  const linhas: string[] = [];
  for (const l of linhasBrutas) {
    const partes = l.split('\t').map((p) => p.trim()).filter(Boolean);
    if (partes.length === 2 && /[:?]$/.test(partes[0])) linhas.push(`${partes[0]} ${partes[1]}`);
    else linhas.push(partes.join(' '));
  }

  let assunto = assuntoInformado.trim();
  if (!assunto) {
    const a = linhas.find((l) => /^\s*(assunto|subject)\s*:/i.test(l));
    if (a) assunto = a.replace(/^\s*(assunto|subject)\s*:\s*/i, '').trim();
  }

  const avisos: string[] = [];
  const faltando: Array<keyof EmpenhoDadosEmail> = [];

  // OC / empenho
  let oc = '';
  const ocCampo = extrairCampo(linhas, { key: 'oc' });
  if (ocCampo) {
    const m = /([A-Za-z]*\d[\w./-]*)/.exec(ocCampo.valor);
    oc = m ? m[1].replace(/\/(19|20)\d{2}$/, '').replace(/[.,;]$/, '') : '';
  }
  if (!oc && assunto) {
    const m = /empenho\s*(?:n[º°o.]*\s*)?(\d[\d.]*)/i.exec(assunto);
    if (m) oc = m[1].replace(/\.$/, '');
  }
  if (!oc) faltando.push('oc');

  // Protocolos
  const protCampo = extrairCampo(linhas, { key: 'protocolo' });
  let protocolos = protCampo ? extrairProtocolos(protCampo.valor) : [];
  if (protocolos.length === 0 && assunto) {
    const m = /protocolos?\s*(.*?)(?:\s+-\s+|$)/i.exec(assunto);
    if (m) protocolos = extrairProtocolos(m[1]);
  }
  if (protocolos.length === 0) faltando.push('protocolos');

  const modelo = extrairCampo(linhas, { key: 'modelo' })?.valor ?? '';
  if (!modelo) faltando.push('modelo');

  let formaPagamento = extrairCampo(linhas, { key: 'formaPagamento' })?.valor ?? '';
  if (!formaPagamento && linhas.some((l) => /^\s*boleto\s*$/i.test(l))) formaPagamento = 'Boleto';
  if (!formaPagamento) faltando.push('formaPagamento');

  const valorCampo = extrairCampo(linhas, { key: 'valor' });
  const valorRaw = valorCampo?.valor ?? '';
  const valor = valorRaw ? extrairValor(valorRaw) : null;
  const modoValor: ModoValor = valorCampo && /unit/.test(valorCampo.rotulo) ? 'unitario' : 'total';
  if (valor === null) faltando.push('valor');

  const vencimentoRaw = extrairCampo(linhas, { key: 'vencimento' })?.valor ?? '';
  const venc = vencimentoRaw ? interpretarVencimento(vencimentoRaw, referencia) : { ymd: null, dias: null };
  if (!vencimentoRaw) faltando.push('vencimentoRaw');
  else if (!venc.ymd && venc.dias === null) avisos.push(`Vencimento "${vencimentoRaw}" não reconhecido.`);

  const cnpjCampo = extrairCampo(linhas, { key: 'cnpj' });
  const cnpjRaw = cnpjCampo?.valor ?? '';
  let cnpj = '';
  if (cnpjRaw) {
    const d = onlyDigits(cnpjRaw);
    const doc = validateCpfCnpj(d.slice(0, d.length >= 14 ? 14 : 11));
    if (doc.valid) cnpj = doc.digits;
    else avisos.push(`CPF/CNPJ "${cnpjRaw}" com dígito verificador inválido.`);
  } else {
    faltando.push('cnpj');
  }

  const razaoSocial = extrairCampo(linhas, { key: 'razao' })?.valor ?? '';
  if (!razaoSocial) faltando.push('razaoSocial');

  const irCampo = extrairCampo(linhas, { key: 'ir' });
  const retencaoIR = irCampo ? interpretarSimNao(irCampo.valor) : null;
  if (retencaoIR === null) faltando.push('retencaoIR');

  if (protocolos.length > 1 && modoValor === 'total' && valor !== null) {
    avisos.push(
      `Valor ${formatCurrencyBR(valor)} para ${protocolos.length} protocolos: confira no documento se é o total da OC ou o valor unitário.`
    );
  }

  return {
    dados: {
      assunto,
      oc,
      protocolos,
      modelo,
      formaPagamento,
      valorRaw,
      valor,
      modoValor,
      vencimentoRaw,
      vencimentoYmd: venc.ymd,
      vencimentoDiasAposEmissao: venc.dias,
      cnpjRaw,
      cnpj,
      razaoSocial,
      retencaoIR,
    },
    avisos,
    faltando,
  };
}

// =========================================================================
// VALORES
// =========================================================================

/** Valor de cada protocolo: total dividido igualmente (centavos nos últimos) ou o mesmo valor unitário. */
export function distribuirValores(valor: number | null, qtd: number, modo: ModoValor): Array<number | null> {
  if (qtd <= 0) return [];
  if (valor === null || !Number.isFinite(valor) || valor <= 0) return Array.from({ length: qtd }, () => null);
  if (modo === 'unitario') return Array.from({ length: qtd }, () => Number(valor.toFixed(2)));
  return dividirValorEmPartes(valor, qtd);
}

export function somaValores(protocolos: EmpenhoProtocolo[]): number {
  return Math.round(protocolos.reduce((acc, p) => acc + (p.valor ?? 0) * 100, 0)) / 100;
}

/** Total esperado do empenho conforme o modo (total informado, ou unitário × quantidade). */
export function totalEsperado(ed: EmpenhoEditavel, qtd: number): number | null {
  if (ed.valorInformado === null) return null;
  return ed.modoValor === 'unitario'
    ? Math.round(ed.valorInformado * 100 * qtd) / 100
    : ed.valorInformado;
}

export function valorIR(total: number): number {
  return Math.round(total * ALIQUOTA_IR) / 100;
}

// =========================================================================
// VENCIMENTO (máx. 45 dias; sugestões nos dias 15, 20 e 25)
// =========================================================================

const FERIADOS_FIXOS = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'];

export function addDias(d: Date, dias: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + dias);
}

export function limiteVencimento(hoje: Date = getTodayLocalMidnight()): Date {
  return addDias(hoje, VENC_LIMITE_DIAS);
}

/** Aviso para fim de semana ou feriado nacional fixo (feriados móveis não são verificados). */
export function avisoDiaNaoUtil(ymd: string): string | null {
  const d = parseYMDLocal(ymd);
  if (!d) return null;
  if (d.getDay() === 0) return 'domingo';
  if (d.getDay() === 6) return 'sábado';
  if (FERIADOS_FIXOS.includes(ymd.slice(5))) return 'feriado nacional';
  return null;
}

export interface SugestaoVencimento {
  ymd: string;
  aviso: string | null;
}

/** Datas 15, 20 e 25 depois de hoje e até hoje + 45 dias (considera virada de mês e ano). */
export function sugerirVencimentos(hoje: Date = getTodayLocalMidnight()): SugestaoVencimento[] {
  const limite = limiteVencimento(hoje);
  const out: SugestaoVencimento[] = [];
  for (let m = 0; m <= 2; m++) {
    for (const dia of VENC_DIAS_SUGERIDOS) {
      const d = new Date(hoje.getFullYear(), hoje.getMonth() + m, dia);
      if (d.getTime() > hoje.getTime() && d.getTime() <= limite.getTime()) {
        const ymd = formatDateYMD(d);
        out.push({ ymd, aviso: avisoDiaNaoUtil(ymd) });
      }
    }
  }
  return out;
}

export function validarVencimento(ymd: string | null, hoje: Date = getTodayLocalMidnight()): string | null {
  if (!ymd) return 'Selecione a data de vencimento.';
  const d = parseYMDLocal(ymd);
  if (!d) return 'Data de vencimento inválida.';
  if (d.getTime() <= hoje.getTime()) return 'O vencimento deve ser posterior a hoje.';
  if (d.getTime() > limiteVencimento(hoje).getTime()) {
    return `O vencimento ultrapassa o limite de ${VENC_LIMITE_DIAS} dias (máximo ${formatDateBR(formatDateYMD(limiteVencimento(hoje)))}).`;
  }
  return null;
}

/** Data pedida no e-mail, resolvida para hoje quando for "N dias após a emissão". */
export function vencimentoSolicitado(o: EmpenhoDadosEmail, hoje: Date = getTodayLocalMidnight()): string | null {
  if (o.vencimentoYmd) return o.vencimentoYmd;
  if (o.vencimentoDiasAposEmissao !== null) return formatDateYMD(addDias(hoje, o.vencimentoDiasAposEmissao));
  return null;
}

// =========================================================================
// INFORMAÇÕES COMPLEMENTARES E E-MAIL DE RESPOSTA
// =========================================================================

/** Modelo baseado na NFS-e de referência ("Inf. Cont.: Pedido ...; Ordem de compra: ..."). */
export function infoComplementarPadrao(oc: string, protocolosUtilizados: string[]): string {
  const partes: string[] = [];
  if (protocolosUtilizados.length > 0) partes.push(`Pedido ${protocolosUtilizados.join(', ')}`);
  if (oc) partes.push(`Ordem de compra: ${oc}`);
  return partes.join('; ');
}

export function textoRespostaEmail(oc: string): string {
  return [
    'Olá,',
    '',
    `Segue a Ordem de Serviço nº${oc} para conferência e demais providências cabíveis.`,
    '',
    'Documentos anexos:',
    '',
    '  *   Nota Fiscal;',
    '  *   Boleto;',
    '  *   Arquivo XLS.',
    '',
    'Permaneço à disposição caso seja necessário qualquer ajuste ou complemento de informações.',
    '',
    'Atenciosamente,',
  ].join('\n');
}

// =========================================================================
// STATUS E ETAPAS
// =========================================================================

export const ETAPAS = [
  'Recebimento do e-mail',
  'Conferência das informações',
  'Consulta e seleção dos protocolos definitivos',
  'Correção dos pedidos',
  'Definição do vencimento',
  'Informações complementares',
  'Faturamento agrupado',
  'Emissão do boleto',
  'Finalização',
] as const;

export function correcaoResolvida(p: EmpenhoProtocolo): boolean {
  return p.correcao?.status === 'sucesso' || p.correcao?.status === 'dispensada';
}

export function etapasConcluidas(r: EmpenhoRecord): boolean[] {
  const protOk = r.protocolos.length > 0 && r.protocolos.every((p) => p.consulta?.ok && p.consulta && p.utilizado);
  return [
    true,
    Boolean(r.conferidoEm),
    protOk,
    r.protocolos.length > 0 && r.protocolos.every(correcaoResolvida),
    validarVencimento(r.vencimentoYmd) === null || Boolean(r.faturamento.confirmadoEm),
    r.infoComplementar.trim() !== '',
    Boolean(r.faturamento.confirmadoEm),
    Boolean(r.boletoManual) || (r.protocolos.length > 0 && r.protocolos.some((p) => p.titulo?.ok)),
    Boolean(r.concluidoEm),
  ];
}

export function etapaAtual(r: EmpenhoRecord): number {
  const e = etapasConcluidas(r);
  const idx = e.findIndex((ok) => !ok);
  return idx === -1 ? ETAPAS.length - 1 : idx;
}

export function calcularStatus(r: EmpenhoRecord): EmpenhoStatus {
  if (r.canceladoEm) return 'cancelado';
  if (r.concluidoEm) return 'concluido';
  if (r.protocolos.some((p) => p.correcao && (p.correcao.status === 'erro' || p.correcao.status === 'parcial'))) {
    return 'erro';
  }
  if (!r.conferidoEm) return r.abertoEm ? 'aguardando_conferencia' : 'recebido';
  const e = etapasConcluidas(r);
  if (!e[2] || !e[3]) return 'aguardando_correcao';
  if (!e[6]) return 'aguardando_faturamento';
  return 'aguardando_boleto';
}

// =========================================================================
// ARMAZENAMENTO (localStorage para registros; IndexedDB para os PDFs)
// =========================================================================

export function loadEmpenhos(): EmpenhoRecord[] {
  try {
    const raw = localStorage.getItem(EMPENHOS_STORAGE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveEmpenhos(list: EmpenhoRecord[]): void {
  localStorage.setItem(EMPENHOS_STORAGE_KEY, JSON.stringify(list));
}

export function loadOperador(): string {
  try {
    return localStorage.getItem(OPERADOR_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveOperador(nome: string): void {
  try {
    localStorage.setItem(OPERADOR_STORAGE_KEY, nome);
  } catch {
    /* ignora */
  }
}

export function hashTexto(s: string): string {
  let h = 0x811c9dc5;
  const t = s.replace(/\s+/g, ' ').trim().toLowerCase();
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Registro ativo (não cancelado) com o mesmo texto de origem ou a mesma OC + CNPJ. */
export function encontrarDuplicado(
  list: EmpenhoRecord[],
  hash: string,
  oc: string,
  cnpj: string
): EmpenhoRecord | null {
  return (
    list.find(
      (r) =>
        !r.canceladoEm &&
        (r.hashOrigem === hash ||
          (oc !== '' && r.original.oc === oc && (cnpj === '' || r.original.cnpj === cnpj || r.editado.cnpj === cnpj)))
    ) ?? null
  );
}

export function registrar(r: EmpenhoRecord, usuario: string, acao: string, detalhe = ''): EmpenhoRecord {
  return {
    ...r,
    auditoria: [...r.auditoria, { em: new Date().toISOString(), usuario: usuario || 'operador', acao, detalhe }],
  };
}

export function novoEmpenho(
  parse: ParseEmpenhoResult,
  origemTexto: string,
  recebidoEm: string,
  solicitante: string,
  usuario: string
): EmpenhoRecord {
  const o = parse.dados;
  const valores = distribuirValores(o.valor, o.protocolos.length, o.modoValor);
  const agora = new Date().toISOString();
  const rec: EmpenhoRecord = {
    id: `EMP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    criadoEm: agora,
    recebidoEm,
    solicitante,
    origemTexto,
    hashOrigem: hashTexto(origemTexto),
    original: o,
    editado: {
      cnpj: o.cnpj,
      razaoSocial: o.razaoSocial,
      modelo: o.modelo,
      formaPagamento: o.formaPagamento,
      modoValor: o.modoValor,
      valorInformado: o.valor,
      retencaoIR: o.retencaoIR,
    },
    protocolos: o.protocolos.map((p, i) => ({
      original: p,
      utilizado: p,
      renovacaoCD: false,
      candidatos: [],
      valor: valores[i] ?? null,
    })),
    vencimentoYmd: null,
    infoComplementar: infoComplementarPadrao(o.oc, o.protocolos),
    observacoes: '',
    faturamento: {},
    auditoria: [],
  };
  const vs = vencimentoSolicitado(o);
  if (vs && validarVencimento(vs) === null) rec.vencimentoYmd = vs;
  return registrar(rec, usuario, 'Empenho registrado', `OC ${o.oc || '?'} · ${o.protocolos.length} protocolo(s)`);
}

// ---- Anexos (IndexedDB) ----
const IDB_NAME = 'safetitulo_empenhos';
const IDB_STORE = 'anexos';

function abrirIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function salvarAnexo(id: string, file: Blob): Promise<void> {
  const db = await abrirIdb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(file, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function lerAnexo(id: string): Promise<Blob | null> {
  const db = await abrirIdb();
  const blob = await new Promise<Blob | null>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(id);
    req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return blob;
}

// =========================================================================
// CHAMADAS AO ERP (somente após clique do operador)
// =========================================================================

export async function consultarPedido(config: CompyConfig, xPed: string, signal?: AbortSignal): Promise<ConsultaPedido> {
  const trace = await callCompy(config, 'ws.Pedido', 'Consulta do pedido (empenho)', buildPedidoPayload(xPed), signal);
  const em = new Date().toISOString();
  if (trace.interpretacao.tipo !== 'ok') return { em, ok: false, msg: trace.interpretacao.msg };
  const p = (trace.interpretacao.parsed?.dataObj ?? null) as Record<string, unknown> | null;
  if (!p) return { em, ok: false, msg: 'Resposta sem dados do pedido.' };
  if (p.xPed !== undefined && String(p.xPed).toUpperCase() !== xPed.toUpperCase()) {
    return { em, ok: false, msg: `Resposta veio para outro pedido (${String(p.xPed)}).` };
  }
  const doc = extractPedidoDoc(p);
  const docFat = onlyDigits(p.cnpjFaturamento || p.cpfFaturamento || '');
  const vTot = parseNumericField(p.vTot);
  return {
    em,
    ok: true,
    msg: 'Pedido encontrado',
    xNome: p.xNome ? String(p.xNome) : undefined,
    doc: docFat || doc?.digits,
    vTot: Number.isFinite(vTot) ? vTot : null,
    dEmi: p.dEmi ? String(p.dEmi) : undefined,
    qtdItens: Array.isArray(p.prodList) ? p.prodList.length : undefined,
  };
}

/** Converte "dd/mm/aaaa[ hh:mm[:ss]]" ou ISO em timestamp; null se não der. */
export function dataErpParaTs(s: string | null | undefined): number | null {
  if (!s) return null;
  const br = /^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s.trim());
  if (br) {
    return new Date(+br[3], +br[2] - 1, +br[1], +(br[4] ?? 0), +(br[5] ?? 0), +(br[6] ?? 0)).getTime();
  }
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

/**
 * Renovação do período de uso do CD: entre as versões encontradas, escolhe a de
 * data de emissão (dEmi) mais recente. Não usa ordem alfabética. Retorna null
 * quando falta data ou há empate (seleção manual).
 */
export function escolherVersaoMaisRecente(cands: CandidatoVersao[]): string | null {
  const validos = cands.filter((c) => c.ok);
  if (validos.length === 0) return null;
  if (validos.length === 1) return validos[0].xPed;
  const comTs = validos.map((c) => ({ c, ts: dataErpParaTs(c.dEmi) }));
  if (comTs.some((x) => x.ts === null)) return null;
  comTs.sort((a, b) => (b.ts as number) - (a.ts as number));
  if (comTs[0].ts === comTs[1].ts) return null;
  return comTs[0].c.xPed;
}

export interface ItemCorrecao {
  xPed: string;
  valor: number | null;
  doc: string | null;
}

/** Monta os itens no formato da Correção de Pedidos em Massa e executa o mesmo runner. */
export async function executarCorrecao(
  config: CompyConfig,
  itens: ItemCorrecao[],
  signal?: AbortSignal,
  onProgress?: Parameters<typeof runBulkCorrecao>[0]['onProgress']
): Promise<BulkRunOutput> {
  const items: BulkInputItem[] = itens.map((it, i) => {
    const doc = it.doc ? validateCpfCnpj(it.doc) : null;
    return {
      line: i + 1,
      xPed: it.xPed.toUpperCase(),
      valorNum: it.valor === null ? null : Number(it.valor.toFixed(2)),
      docDigits: doc?.valid ? doc.digits : null,
      docType: doc?.valid ? doc.type : null,
    };
  });
  return runBulkCorrecao({ items, config, signal, onProgress });
}

export async function buscarTitulo(
  config: CompyConfig,
  xPed: string,
  docDigits: string,
  signal?: AbortSignal
): Promise<NonNullable<EmpenhoProtocolo['titulo']>> {
  const doc = validateCpfCnpj(docDigits);
  const trace = await callCompy(
    config,
    'ws.Titulo',
    'Consulta do título (empenho)',
    buildTituloPayload(xPed, doc.type, doc.digits),
    signal
  );
  const em = new Date().toISOString();
  if (trace.interpretacao.tipo !== 'ok') {
    return {
      em,
      ok: false,
      msg: isNenhumTituloEncontrado(trace.interpretacao) ? 'Nenhum título encontrado ainda.' : trace.interpretacao.msg,
    };
  }
  const data = trace.interpretacao.parsed?.dataObj ?? null;
  const v = data ? parseNumericField((data as Record<string, unknown>).valor ?? (data as Record<string, unknown>).Valor) : NaN;
  return {
    em,
    ok: true,
    msg: 'Título encontrado',
    boletoLink: findBoletoLink(data),
    valor: Number.isFinite(v) ? v : null,
  };
}
