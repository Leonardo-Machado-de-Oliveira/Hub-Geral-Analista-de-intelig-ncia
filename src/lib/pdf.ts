// =========================================================================
// LOCALIZAÇÃO E CONVERSÃO DE PDF (boleto) vindo do Compy
// O PDF é identificado pelo CONTEÚDO, não pelo nome do campo:
//   - Base64 de PDF sempre começa com "JVBERi0" (= "%PDF-").
//   - URL só é aceita em campo com nome de documento (boleto, pdf, url, link...).
// Este módulo não depende de compy.ts (evita importação circular).
// =========================================================================

export interface PdfEncontrado {
  /** Caminho do campo na resposta, ex.: $[1].boleto */
  path: string;
  kind: 'url' | 'base64';
  valor: string;
}

export type PdfErroCodigo = 'base64_invalido' | 'nao_e_pdf';

export class PdfError extends Error {
  constructor(
    public codigo: PdfErroCodigo,
    mensagem: string
  ) {
    super(mensagem);
    this.name = 'PdfError';
  }
}

const NOME_CAMPO_DOCUMENTO = /(boleto|pdf|url|link|arquivo|documento)/i;

function parseSeJson(val: unknown): unknown {
  if (typeof val !== 'string') return val;
  const t = val.trim();
  if (t.startsWith('{') || t.startsWith('[')) {
    try {
      return JSON.parse(t);
    } catch {
      return val;
    }
  }
  return val;
}

/** Remove prefixo data:, espaços e quebras; aceita Base64 "URL-safe" (- e _). */
export function normalizarBase64(s: string): string {
  return s
    .replace(/^\s*data:[^,]*,/i, '')
    .replace(/\s+/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
}

export function pareceBase64Pdf(s: string): boolean {
  return normalizarBase64(s).startsWith('JVBERi0');
}

/** Percorre a resposta (inclusive JSON dentro de string) e lista tudo que parece PDF. */
export function localizarPdfs(resposta: unknown): PdfEncontrado[] {
  const achados: PdfEncontrado[] = [];
  const vistos = new Set<object>();

  const visitar = (no: unknown, path: string, nivel: number) => {
    if (nivel > 8) return;
    const v = parseSeJson(no);
    if (typeof v === 'string') {
      const t = v.trim();
      if (/^https?:\/\//i.test(t)) {
        const campo = path.split('.').pop() ?? path;
        if (NOME_CAMPO_DOCUMENTO.test(campo)) achados.push({ path, kind: 'url', valor: t });
      } else if (pareceBase64Pdf(t)) {
        achados.push({ path, kind: 'base64', valor: t });
      }
      return;
    }
    if (v && typeof v === 'object') {
      if (vistos.has(v as object)) return;
      vistos.add(v as object);
      if (Array.isArray(v)) {
        v.forEach((filho, i) => visitar(filho, `${path}[${i}]`, nivel + 1));
      } else {
        for (const [k, filho] of Object.entries(v as Record<string, unknown>)) {
          visitar(filho, `${path}.${k}`, nivel + 1);
        }
      }
    }
  };

  visitar(resposta, '$', 0);
  return achados;
}

/** Escolhe o melhor candidato: campo "boleto" > Base64 de PDF > URL. */
export function escolherPdf(resposta: unknown): PdfEncontrado | null {
  const achados = localizarPdfs(resposta);
  if (achados.length === 0) return null;
  const nota = (a: PdfEncontrado) => {
    const campo = a.path.split('.').pop() ?? '';
    return (/boleto/i.test(campo) ? 0 : 10) + (a.kind === 'base64' ? 0 : 1);
  };
  return [...achados].sort((a, b) => nota(a) - nota(b))[0];
}

/** Decodifica Base64 e confere que o conteúdo é um PDF. Lança PdfError. */
export function base64ParaPdf(b64: string): Blob {
  let s = normalizarBase64(b64);
  while (s.length % 4) s += '=';
  let bin: string;
  try {
    bin = atob(s);
  } catch {
    throw new PdfError('base64_invalido', 'O conteúdo do boleto veio corrompido (Base64 inválido).');
  }
  if (!bin.slice(0, 1024).includes('%PDF-')) {
    throw new PdfError('nao_e_pdf', 'O arquivo recebido do Compy não é um PDF.');
  }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: 'application/pdf' });
}
