import type { CompyConfig } from '@/src/types/compy';
import { callCompy, isNenhumPedidoEncontrado } from '@/src/lib/compy';

// =========================================================================
// NUMERAÇÃO SEQUENCIAL DE PEDIDOS (prefixo + número), verificada no Compy
// Usada por: BOLETOEXTERNA01, 02, ... e MIDIAAVULSA35409, ...
// =========================================================================

export interface SequenciaDef {
  /** Texto fixo antes do número (ex.: "BOLETOEXTERNA"). */
  prefixo: string;
  /** Chave do localStorage com o último número usado neste navegador. */
  storageKey: string;
  /** Último número já usado conhecido (a busca começa em ultimoConhecido + 1). */
  ultimoConhecido: number;
  /** Quantidade mínima de dígitos (2 → 01, 02, ... 99, 100). */
  digitos: number;
}

/** Teto de segurança da busca exponencial (2^20 números à frente do último conhecido). */
const MAX_DOBRAS = 20;

export function formatSequencia(def: SequenciaDef, numero: number): string {
  return `${def.prefixo}${String(numero).padStart(def.digitos, '0')}`;
}

/** Extrai o número de um xPed desta sequência (null se não pertencer a ela). */
export function parseSequencia(def: SequenciaDef, xPed: string): number | null {
  if (!xPed.toUpperCase().startsWith(def.prefixo.toUpperCase())) return null;
  const resto = xPed.slice(def.prefixo.length);
  return /^\d+$/.test(resto) ? Number(resto) : null;
}

export function loadUltimo(def: SequenciaDef): number {
  try {
    const n = Number(localStorage.getItem(def.storageKey));
    return Number.isInteger(n) && n > def.ultimoConhecido ? n : def.ultimoConhecido;
  } catch {
    return def.ultimoConhecido;
  }
}

export function saveUltimo(def: SequenciaDef, numero: number): void {
  try {
    if (numero > loadUltimo(def)) localStorage.setItem(def.storageKey, String(numero));
  } catch {
    // sem persistência local: a sondagem no ERP continua garantindo o próximo número livre
  }
}

async function numeroExiste(
  def: SequenciaDef,
  numero: number,
  config: CompyConfig,
  signal?: AbortSignal,
  onProbe?: (xPed: string) => void
): Promise<boolean> {
  const xPed = formatSequencia(def, numero);
  onProbe?.(xPed);
  const trace = await callCompy(config, 'ws.Pedido', 'Sondagem numeração', { xPed }, signal);
  if (trace.isAborted) throw new Error('USER_ABORT');
  if (isNenhumPedidoEncontrado(trace.interpretacao)) return false;
  if (trace.interpretacao.tipo === 'ok') return true;
  throw new Error(`Não foi possível consultar o Compy: ${trace.interpretacao.msg}`);
}

/**
 * Procura um número livre consultando o ERP (ws.Pedido) a partir do último número conhecido.
 * Busca exponencial + binária: com N números já usados por outras pessoas custa ~2·log2(N)
 * chamadas (antes eram até 30 em série, e falhava depois disso em navegador novo).
 * Se houver "buracos" na numeração (pedido excluído), pode devolver um número livre mais baixo,
 * o que continua válido. Não impede que dois usuários peguem o mesmo número ao mesmo tempo;
 * por isso o fluxo de criação refaz a checagem imediatamente antes do ws.SavePedido.
 */
export async function encontrarProximoLivre(
  def: SequenciaDef,
  config: CompyConfig,
  signal?: AbortSignal,
  onProbe?: (xPed: string) => void
): Promise<{ numero: number; xPed: string }> {
  let lo = loadUltimo(def); // último número conhecido (existe, ou 0 se a sequência está vazia)
  let passo = 1;
  let hi = lo + 1;

  let dobras = 0;
  while (await numeroExiste(def, hi, config, signal, onProbe)) {
    if (++dobras > MAX_DOBRAS) {
      throw new Error(`Não foi possível achar um número livre a partir de ${formatSequencia(def, lo + 1)}.`);
    }
    lo = hi;
    passo *= 2;
    hi = lo + passo;
  }
  // Aqui: lo existe (ou é o ponto de partida) e hi está livre.
  while (hi - lo > 1) {
    const meio = Math.floor((lo + hi) / 2);
    if (await numeroExiste(def, meio, config, signal, onProbe)) lo = meio;
    else hi = meio;
  }
  if (lo > 0) saveUltimo(def, lo);
  return { numero: hi, xPed: formatSequencia(def, hi) };
}

/**
 * Sequência dos pedidos da emissão de boleto externa: BOLETOEXTERNA01, 02, ...
 * Em MAIÚSCULAS porque o Compy grava o xPed assim e o ws.Pedido diferencia caixa
 * (buscar "BOLETOEXTERNA01" não encontra o pedido gravado como "BOLETOEXTERNA01").
 */
export const SEQ_BOLETO_EXTERNA: SequenciaDef = {
  prefixo: 'BOLETOEXTERNA',
  storageKey: 'safetitulo_externa_ultimo_v1',
  ultimoConhecido: 0,
  digitos: 2,
};
