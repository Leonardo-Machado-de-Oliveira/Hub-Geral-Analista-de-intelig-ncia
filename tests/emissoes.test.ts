import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// --- ambiente de navegador simulado ---------------------------------------
const store = new Map<string, string>();
let cota = Infinity;
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (v.length > cota) throw new Error('QuotaExceededError');
    store.set(k, v);
  },
  removeItem: (k: string) => void store.delete(k),
};

const existentes = new Set<string>();
let chamadas = 0;
(globalThis as any).fetch = async (_url: string, init: { body: string }) => {
  chamadas++;
  const { xPed } = JSON.parse(init.body);
  const existe = existentes.has(xPed);
  const corpo = existe
    ? JSON.stringify({ xPed, vTot: 10 })
    : JSON.stringify({ success: false, mensagem: 'Nenhum pedido encontrado' });
  return { status: existe ? 200 : 400, statusText: '', headers: { forEach() {} }, text: async () => corpo };
};

const compy = await import('../src/lib/compy.ts');
const pdf = await import('../src/lib/pdf.ts');
const seq = await import('../src/lib/sequencia.ts');
const midia = await import('../src/lib/midiaAvulsa.ts');

beforeEach(() => {
  store.clear();
  existentes.clear();
  chamadas = 0;
  cota = Infinity;
});

const PDF_B64 = 'JVBERi0xLjcK' + 'QUJD'.repeat(120); // começa com %PDF-1.7
const PNG_B64 = 'iVBORw0KGgo' + 'QUJD'.repeat(120);

// --- B5: PDF/Base64 --------------------------------------------------------
test('B5: acha o PDF em Base64 mesmo em campo com nome qualquer', () => {
  for (const campo of ['boleto', 'pdf', 'arquivo', 'conteudo', 'xyz']) {
    const achado = pdf.escolherPdf({ numero: '1', [campo]: PDF_B64 });
    assert.equal(achado?.kind, 'base64', campo);
    assert.equal(achado?.path, `$.${campo}`);
  }
});

test('B5: acha o PDF dentro do array ["{json}", "{ok}"] do Compy', () => {
  const achado = pdf.escolherPdf([JSON.stringify({ titulo: { boleto: PDF_B64 } }), '{"success":true}']);
  assert.equal(achado?.kind, 'base64');
  assert.match(achado!.path, /boleto$/);
});

test('B5: aceita Base64 URL-safe e com quebras de linha', () => {
  const urlSafe = PDF_B64.replace(/\+/g, '-').replace(/\//g, '_');
  assert.ok(pdf.base64ParaPdf(urlSafe).size > 100);
  assert.ok(pdf.base64ParaPdf(PDF_B64.replace(/(.{76})/g, '$1\r\n')).size > 100);
  assert.ok(pdf.base64ParaPdf(`data:application/pdf;base64,${PDF_B64}`).size > 100);
});

test('B5: Base64 que não é PDF não vira PDF', () => {
  assert.equal(pdf.escolherPdf({ boleto: PNG_B64 }), null);
  assert.throws(() => pdf.base64ParaPdf(PNG_B64), (e: any) => e.codigo === 'nao_e_pdf');
  assert.throws(() => pdf.base64ParaPdf('@@@não é base64@@@'), (e: any) => e.codigo === 'base64_invalido');
});

test('B5: URL só vale em campo de documento; boleto vence outros campos', () => {
  assert.equal(pdf.escolherPdf({ callback: 'https://x.com/cb' }), null);
  assert.equal(pdf.escolherPdf({ link: 'https://x.com/b.pdf' })?.valor, 'https://x.com/b.pdf');
  assert.equal(pdf.escolherPdf({ link: 'https://x.com/a', boleto: PDF_B64 })?.kind, 'base64');
});

test('B5: findBoletoLink mantém o comportamento antigo quando não há PDF reconhecível', () => {
  assert.equal(compy.findBoletoLink({ boleto: '/relativo/123' }), '/relativo/123');
  assert.equal(compy.findBoletoLink({ nada: 1 }), null);
});

// --- B2: histórico ---------------------------------------------------------
test('B2: histórico nunca lança e não guarda Base64', () => {
  cota = 5_000_000;
  const grande = 'JVBERi0xLjQK' + 'A'.repeat(1_200_000);
  for (let i = 1; i <= 8; i++) {
    const lista = compy.saveHistoryEntry({
      id: 'E' + i, when: new Date().toISOString(), xPed: 'BOLETOEXTERNA0' + i, valorDisplay: 'R$ 1,00',
      status: 'sucesso', boletoLink: grande,
      execution: { calls: [{ responseBodyRaw: JSON.stringify({ boleto: grande }) }], result: { boletoLink: grande, tituloData: { boleto: grande } } } as any,
    });
    assert.ok(lista.length > 0);
  }
  const salvo = store.get(compy.HISTORY_STORAGE_KEY)!;
  assert.ok(salvo.length < 200_000, `histórico ficou com ${salvo.length} caracteres`);
  assert.ok(!salvo.includes('AAAAAAAAAAAAAAAA'));
  assert.equal(JSON.parse(salvo)[0].pdfNaoSalvo, true);
});

test('B2: mesmo com a cota zerada, saveHistoryEntry não lança', () => {
  cota = 0;
  assert.doesNotThrow(() =>
    compy.saveHistoryEntry({ when: 'x', xPed: 'A', valorDisplay: '--', status: 'sucesso', boletoLink: null })
  );
});

test('B2: link http curto continua sendo guardado', () => {
  const l = compy.saveHistoryEntry({ when: 'x', xPed: 'A', valorDisplay: '--', status: 'sucesso', boletoLink: 'https://x.com/b' });
  assert.equal(l[0].boletoLink, 'https://x.com/b');
});

// --- B3: numeração ---------------------------------------------------------
test('B3: navegador novo com 40 números usados acha o 41 em poucas chamadas', async () => {
  for (let i = 1; i <= 40; i++) existentes.add(`BOLETOEXTERNA${String(i).padStart(2, '0')}`);
  const r = await seq.encontrarProximoLivre(seq.SEQ_BOLETO_EXTERNA, compy.DEFAULT_CONFIG);
  assert.equal(r.xPed, 'BOLETOEXTERNA41');
  assert.ok(chamadas <= 14, `foram ${chamadas} chamadas`);
});

test('B3: sequência vazia devolve o 01 com 1 chamada', async () => {
  const r = await seq.encontrarProximoLivre(seq.SEQ_BOLETO_EXTERNA, compy.DEFAULT_CONFIG);
  assert.equal(r.xPed, 'BOLETOEXTERNA01');
  assert.equal(chamadas, 1);
});

test('B3: mídias parte de 35408 e pula os já usados por outras pessoas', async () => {
  for (let n = 35409; n <= 35500; n++) existentes.add(`MIDIAAVULSA${n}`);
  const r = await seq.encontrarProximoLivre(midia.SEQ_MIDIA, compy.DEFAULT_CONFIG);
  assert.equal(r.xPed, 'MIDIAAVULSA35501');
  assert.ok(chamadas <= 16, `foram ${chamadas} chamadas`);
});


// --- Mídia avulsa: Leitora (objetivo 01 sozinha ou misturada; preço fixo 150) ----------
const cliente = compy.validateCpfCnpj('11144477735');

function payloadDe(selecao: Record<string, number>, precos: Record<string, number> = {}): any {
  const composicao = midia.calcularComposicao(midia.montarComponentes(selecao as any), precos);
  return midia.buildMidiaSavePedidoPayload({
    xPed: 'MIDIAAVULSA1',
    docInfo: cliente,
    composicao,
    vencYmd: '2026-12-12',
    params: midia.MIDIA_PARAMS_PADRAO,
  }).pedidoList[0];
}

test('Leitora sozinha: objetivo 01, preço fixo 150, cobrança 1, sem nota', () => {
  const p = payloadDe({ LEITORA: 1 });
  assert.equal(p.codigoObjetivo, '01');
  assert.equal(p.faturar, false);
  assert.deepEqual(p.prodList, [{ cProd: 5010221, qCom: 1, vUnCom: 150, vProd: 150 }]);
  assert.equal(p.dupList[0].codigoCobranca, '1');
});

test('Leitora sozinha, 3 unidades: 3 x 150', () => {
  const p = payloadDe({ LEITORA: 3 });
  assert.equal(p.codigoObjetivo, '01');
  assert.deepEqual(p.prodList, [{ cProd: 5010221, qCom: 3, vUnCom: 150, vProd: 450 }]);
});

test('Leitora com preço salvo na tela: o preço fixo de 150 prevalece', () => {
  const p = payloadDe({ LEITORA: 1 }, { '5010221': 999 });
  assert.equal(p.prodList[0].vUnCom, 150);
});

test('Leitora misturada com Cartão/Token: objetivo 01 (Compy recusa 02), e só a Leitora leva preço', () => {
  for (const outro of ['CARTAO', 'TOKEN']) {
    const p = payloadDe({ LEITORA: 1, [outro]: 1 });
    assert.equal(p.codigoObjetivo, '01', outro);
    const leitora = p.prodList.find((i: any) => i.cProd === 5010221);
    assert.equal(leitora.vUnCom, 150);
    for (const i of p.prodList.filter((i: any) => i.cProd !== 5010221)) assert.equal(i.vUnCom, undefined);
  }
});

test('Token e Cartão sem Leitora: objetivo 02 e sem preço (tabela do Compy)', () => {
  for (const id of ['TOKEN', 'CARTAO']) {
    const p = payloadDe({ [id]: 1 });
    assert.equal(p.codigoObjetivo, '02', id);
    assert.ok(p.prodList.every((i: any) => i.vUnCom === undefined));
  }
});

test('objetivoDoPedido: fixo por produto (Leitora 01; Token/Cartão 02), ignora valor da tela', () => {
  const itens = (...c: number[]) => c.map((cProd) => ({ cProd }));
  assert.equal(midia.objetivoDoPedido(itens(5010221), { codigoObjetivo: 'C18' }), '01');
  assert.equal(midia.objetivoDoPedido(itens(5010221, 3689), { codigoObjetivo: 'C18' }), '01');
  assert.equal(midia.objetivoDoPedido(itens(3689), { codigoObjetivo: 'C18' }), '02');
});

test('Objetivo e cobrança antigos salvos no navegador são ignorados (cobrança sempre 1)', () => {
  store.set(midia.MIDIA_PARAMS_STORAGE_KEY, JSON.stringify({ codigoObjetivo: 'C18', codigoCobranca: '99' }));
  const p: any = midia.loadMidiaParams();
  assert.equal(p.codigoCobranca, '1');
  const ped = payloadDe({ TOKEN: 1 });
  assert.equal(ped.codigoObjetivo, '02');
  assert.equal(ped.dupList[0].codigoCobranca, '1');
});
