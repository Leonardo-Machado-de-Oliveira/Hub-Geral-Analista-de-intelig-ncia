import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CallTrace, ExecutionRecord } from '../src/types/compy';
import { formatDateYMD, getTodayLocalMidnight, validateCpfCnpj } from '../src/lib/compy';
import {
  EPJ_EPF_PRODUTOS,
  buildEpjEpfSavePedidoPayload,
  classificarExecucao,
  classificarVerificacao,
  extrairNotaFiscal,
  encontrarNfEmObjeto,
  extrairArquivoNf,
  isCampoNf,
  encontrarBloqueio,
  filtrarHistorico,
  FILTROS_VAZIOS,
  gerarIdentificacao,
  parseValorProduto,
  produtoDisponivel,
  validarPedidoEpjEpf,
  validarVencimento,
  type EpjEpfHistoricoRecord,
} from '../src/lib/epjEpf';

const CNPJ = '05054960000158';
const CPF = '86933914020';
const dias = (n: number) => {
  const d = getTodayLocalMidnight();
  d.setDate(d.getDate() + n);
  return formatDateYMD(d);
};
const base = {
  produto: 'EPJ' as const,
  protocolo: '12345678',
  docInfo: validateCpfCnpj(CNPJ),
  valorProdutoRaw: '150,00',
  codigoCobranca: '1',
  vencYmd: dias(2),
  operador: 'Analista',
};

test('seleção de produtos: e-PJ usa 2173 e e-PF usa 3103', () => {
  assert.equal(EPJ_EPF_PRODUTOS.EPJ.cProd, 2173);
  assert.equal(EPJ_EPF_PRODUTOS.EPF.cProd, 3103);
  assert.equal(EPJ_EPF_PRODUTOS.EPJ.valorSugerido, 295);
  assert.equal(EPJ_EPF_PRODUTOS.EPF.valorSugerido, 195);
  assert.equal(produtoDisponivel('EPJ'), true);
  assert.equal(produtoDisponivel('EPF'), true);
});

test('e-PF gera o pedido com o produto 3103', () => {
  const v = validarPedidoEpjEpf({ ...base, produto: 'EPF' });
  assert.equal(v.ok, true);
  const payload: any = buildEpjEpfSavePedidoPayload({
    produto: 'EPF', xPed: 'E_PF_1', docInfo: base.docInfo, valorProduto: 195, codigoCobranca: '1', vencYmd: dias(1),
  });
  assert.equal(payload.pedidoList[0].prodList[0].cProd, 3103);
});

test('sem produto selecionado é recusado', () => {
  assert.ok(validarPedidoEpjEpf({ ...base, produto: '' }).fieldErrors.produto);
});

test('identificação gerada pelo protocolo', () => {
  assert.equal(gerarIdentificacao('EPJ', '12345678'), 'E_PJ_12345678');
  assert.equal(gerarIdentificacao('EPF', ' 12 34 '), 'E_PF_1234');
  assert.equal(gerarIdentificacao('EPJ', 'ab12'), 'E_PJ_AB12');
  assert.equal(gerarIdentificacao('EPJ', ''), '');
});

test('validação do protocolo', () => {
  assert.ok(validarPedidoEpjEpf({ ...base, protocolo: '' }).fieldErrors.protocolo);
  assert.ok(validarPedidoEpjEpf({ ...base, protocolo: '123-45' }).fieldErrors.protocolo);
  assert.ok(validarPedidoEpjEpf({ ...base, protocolo: '1'.repeat(31) }).fieldErrors.protocolo);
  assert.equal(validarPedidoEpjEpf(base).ok, true);
});

test('cliente: CPF/CNPJ obrigatório e válido; payload usa campos de cada tipo', () => {
  assert.ok(validarPedidoEpjEpf({ ...base, docInfo: validateCpfCnpj('') }).fieldErrors.cliente);
  assert.ok(validarPedidoEpjEpf({ ...base, docInfo: validateCpfCnpj('11111111111') }).fieldErrors.cliente);
  const pj = buildEpjEpfSavePedidoPayload({ produto: 'EPJ', xPed: 'E_PJ_1', docInfo: validateCpfCnpj(CNPJ), valorProduto: 150, codigoCobranca: '1', vencYmd: dias(1) });
  assert.equal(pj.pedidoList[0].cnpj, CNPJ);
  assert.equal(pj.pedidoList[0].cnpjFaturamento, CNPJ);
  const pf = buildEpjEpfSavePedidoPayload({ produto: 'EPJ', xPed: 'E_PJ_1', docInfo: validateCpfCnpj(CPF), valorProduto: 150, codigoCobranca: '1', vencYmd: dias(1) });
  assert.equal(pf.pedidoList[0].cpf, CPF);
  assert.equal(pf.pedidoList[0].cpfFaturamento, CPF);
});

test('payload ws.SavePedido: código 2173, unidade 1, valor do produto, objetivo 01, faturar, cobrança e vencimento', () => {
  const p = buildEpjEpfSavePedidoPayload({ produto: 'EPJ', xPed: 'E_PJ_12345678', docInfo: base.docInfo, valorProduto: 249.9, codigoCobranca: '1', vencYmd: '2026-12-07' });
  assert.equal(p.sincrono, true);
  const ped = p.pedidoList[0] as any;
  assert.equal(ped.xPed, 'E_PJ_12345678');
  assert.equal(ped.codigoObjetivo, '01');
  assert.equal(ped.faturar, true, 'e-PJ/e-PF são faturados (emissão de NF)');
  assert.deepEqual(ped.prodList, [{ cProd: 2173, qCom: 1, vUnCom: 249.9, vProd: 249.9 }]);
  assert.deepEqual(ped.dupList, [{ dVenc: '07/12/2026', codigoCobranca: '1', podeEnviarImediatamente: true }]);
});

test('valor do produto: obrigatório e maior que zero', () => {
  assert.equal(parseValorProduto('').ok, false);
  assert.equal(parseValorProduto('0').ok, false);
  assert.equal(parseValorProduto('0,00').ok, false);
  assert.equal(parseValorProduto('10,5').valor, 10.5);
  assert.equal(parseValorProduto('1.234,56').valor, 1234.56);
  assert.equal(parseValorProduto('abc').ok, false);
  assert.equal(parseValorProduto('-5').ok, false);
  assert.equal(parseValorProduto('10,555').ok, false);
  assert.equal(validarPedidoEpjEpf({ ...base, valorProdutoRaw: '150,00' }).ok, true);
  assert.ok(validarPedidoEpjEpf({ ...base, valorProdutoRaw: '' }).fieldErrors.valorProduto);
  assert.ok(validarPedidoEpjEpf({ ...base, valorProdutoRaw: '0,00' }).fieldErrors.valorProduto);
  assert.ok(validarPedidoEpjEpf({ ...base, valorProdutoRaw: 'x' }).fieldErrors.valorProduto);
  assert.throws(() =>
    buildEpjEpfSavePedidoPayload({
      produto: 'EPJ', xPed: 'E_PJ_1', docInfo: base.docInfo, valorProduto: 0, codigoCobranca: '1', vencYmd: dias(1),
    })
  );
});

test('condição de pagamento obrigatória', () => {
  assert.ok(validarPedidoEpjEpf({ ...base, codigoCobranca: ' ' }).fieldErrors.cobranca);
});

test('vencimento: de hoje até +5 dias', () => {
  assert.equal(validarVencimento(dias(0)), null);
  assert.equal(validarVencimento(dias(5)), null);
  assert.match(validarVencimento(dias(6))!, /até 5 dias/);
  assert.match(validarVencimento(dias(-1))!, /anterior/);
  assert.ok(validarVencimento(''));
});

test('usuário responsável obrigatório', () => {
  assert.ok(validarPedidoEpjEpf({ ...base, operador: '' }).fieldErrors.operador);
});

// ---------------- Classificação do status ----------------
function trace(neuron: string, etapa: string, interp: Partial<CallTrace['interpretacao']>, extra: Partial<CallTrace> = {}): CallTrace {
  return {
    index: 0, timestampIso: '', neuron, etapa, url: '', requestHeaders: {}, requestBodyRaw: '', httpStatus: 200,
    statusText: '', responseHeaders: {}, responseBodyRaw: '', durationMs: 1, timeoutSec: 30, fetchError: null,
    isTimeout: false, isAborted: false,
    interpretacao: { tipo: 'ok', msg: 'OK', parsed: null, ...interp },
    ...extra,
  };
}
function exec(calls: CallTrace[]): ExecutionRecord {
  return {
    id: 'X', mode: 'epj_epf', startedAt: '', finishedAt: '', xPed: 'E_PJ_1', valorEnviado: NaN, steps: [], calls,
    result: { status: 'erro', title: 't', message: 'm', xPed: 'E_PJ_1', cliente: '', vTotDisplay: '', pedidoConfirmado: false },
  };
}
const pre = trace('ws.Pedido', 'Pré-checagem', { tipo: 'negocio', msg: 'Nenhum pedido encontrado' });

test('sucesso só com confirmação na conferência', () => {
  const c = classificarExecucao(exec([
    pre,
    trace('ws.SavePedido', 'Criação do pedido', { msg: 'Gravado' }),
    trace('ws.Pedido', 'Conferência 1/3', { parsed: { success: true, dataObj: { numero: 98765 } } }),
  ]));
  assert.equal(c.status, 'sucesso');
  assert.equal(c.pedidoCompy, '98765');
  assert.equal(c.notaFiscal, null);
  assert.ok(c.avisos.some((a) => /número da NF não veio/.test(a)), 'sem NF no retorno gera aviso');
});

test('NF devolvida pelo COMPY é registrada', () => {
  const c = classificarExecucao(exec([
    pre,
    trace('ws.SavePedido', 'Criação do pedido', { msg: 'Gravado' }),
    trace('ws.Pedido', 'Conferência 1/3', { parsed: { success: true, dataObj: { numero: 1, nNF: 4321 } } }),
  ]));
  assert.equal(c.notaFiscal, '4321');
  assert.ok(!c.avisos.some((x) => /número da NF/.test(x)), 'número encontrado: sem aviso de número');
  assert.equal(extrairNotaFiscal({ calls: [trace('ws.Titulo', 't', { parsed: { success: true, dataObj: { numeroNF: '77' } } })] }), '77');
  assert.equal(extrairNotaFiscal({ calls: [trace('ws.Titulo', 't', { tipo: 'negocio', parsed: { success: false, dataObj: { nNF: 5 } } })] }), null);
});

test('envio aceito mas sem confirmação = pendente (não sucesso)', () => {
  const c = classificarExecucao(exec([
    pre,
    trace('ws.SavePedido', 'Criação do pedido', {}),
    trace('ws.Pedido', 'Conferência 1/3', { tipo: 'negocio', msg: 'Nenhum pedido encontrado' }),
  ]));
  assert.equal(c.status, 'pendente');
});

test('timeout / 5xx no SavePedido = pendente (não falha definitiva)', () => {
  const t = classificarExecucao(exec([pre, trace('ws.SavePedido', 'Criação do pedido', { tipo: 'transporte', msg: 'timeout' }, { isTimeout: true, httpStatus: null, fetchError: 'aborted' })]));
  assert.equal(t.status, 'pendente');
  const s = classificarExecucao(exec([pre, trace('ws.SavePedido', 'Criação do pedido', { tipo: 'http', msg: 'HTTP 502' }, { httpStatus: 502 })]));
  assert.equal(s.status, 'pendente');
});

test('recusa de negócio no SavePedido, pedido já existente e validação = falha', () => {
  assert.equal(classificarExecucao(exec([pre, trace('ws.SavePedido', 'Criação do pedido', { tipo: 'negocio', msg: 'Cliente inválido' }, { httpStatus: 400 })])).status, 'falha');
  assert.equal(classificarExecucao(exec([trace('ws.Pedido', 'Pré-checagem', { tipo: 'ok' })])).status, 'falha');
  assert.equal(classificarExecucao(exec([])).status, 'falha');
});

test('verificação de pendência no COMPY', () => {
  assert.equal(classificarVerificacao(trace('ws.Pedido', 'v', { tipo: 'ok' })).status, 'sucesso');
  assert.equal(classificarVerificacao(trace('ws.Pedido', 'v', { tipo: 'negocio', msg: 'Nenhum pedido encontrado' })).status, 'falha');
  assert.equal(classificarVerificacao(trace('ws.Pedido', 'v', { tipo: 'transporte', msg: 'CORS' })).status, 'pendente');
});

// ---------------- Histórico: filtros e duplicidade ----------------
const rec = (o: Partial<EpjEpfHistoricoRecord>): EpjEpfHistoricoRecord => ({
  id: Math.random().toString(36), criadoEm: '2026-12-01T12:00:00.000Z', atualizadoEm: '', usuario: 'a', produto: 'EPJ',
  codigoProduto: 2173, protocolo: '1', identificacao: 'E_PJ_1', clienteDoc: CNPJ, clienteTipo: 'cnpj', valorProduto: 150,
  condicaoPagamento: '1', vencimento: '2026-12-03', pedidoCompy: null, status: 'falha', mensagemCompy: null, erro: null, ...o,
});

test('filtros do histórico e ordem cronológica decrescente', () => {
  const list = [
    rec({ protocolo: '111', criadoEm: '2026-11-01T12:00:00.000Z', status: 'sucesso' }),
    rec({ protocolo: '222', produto: 'EPF', criadoEm: '2026-12-02T12:00:00.000Z' }),
    rec({ protocolo: '333', criadoEm: '2026-12-03T12:00:00.000Z', clienteDoc: CPF, status: 'pendente' }),
  ];
  assert.deepEqual(filtrarHistorico(list, FILTROS_VAZIOS).map((r) => r.protocolo), ['333', '222', '111']);
  assert.equal(filtrarHistorico(list, { ...FILTROS_VAZIOS, produto: 'EPF' }).length, 1);
  assert.equal(filtrarHistorico(list, { ...FILTROS_VAZIOS, status: 'sucesso' })[0].protocolo, '111');
  assert.equal(filtrarHistorico(list, { ...FILTROS_VAZIOS, protocolo: '33' }).length, 1);
  assert.equal(filtrarHistorico(list, { ...FILTROS_VAZIOS, cliente: '869.339' })[0].protocolo, '333');
  assert.deepEqual(filtrarHistorico(list, { ...FILTROS_VAZIOS, de: '2026-12-01', ate: '2026-12-02' }).map((r) => r.protocolo), ['222']);
});

test('duplicidade considera produto + protocolo', () => {
  const list = [rec({ protocolo: '1', status: 'sucesso' }), rec({ protocolo: '2', status: 'falha' })];
  assert.ok(encontrarBloqueio(list, 'EPJ', '1'));
  assert.equal(encontrarBloqueio(list, 'EPF', '1'), null);
  assert.equal(encontrarBloqueio(list, 'EPJ', '2'), null);
});

// ---------------- Arquivo da NF ----------------
const PDF_B64 = 'JVBERi0xLjQK' + 'A'.repeat(300);
const XML = '<?xml version="1.0"?><nfeProc><NFe><infNFe Id="NFe1"/></NFe></nfeProc>';

test('detecta campos de NF pelo nome', () => {
  for (const k of ['linkDanfe', 'urlNF', 'nfe', 'notaFiscal', 'pdfNf', 'NF', 'xmlNFe']) assert.ok(isCampoNf(k), k);
  for (const k of ['boleto', 'url', 'cnpjFaturamento', 'infCpl', 'link']) assert.equal(isCampoNf(k), false, k);
});

test('encontra a NF como link, PDF base64 ou XML (inclusive aninhada)', () => {
  assert.deepEqual(encontrarNfEmObjeto({ boleto: 'https://x/b.pdf', linkDanfe: 'https://x/nf.pdf' }), {
    campo: 'linkDanfe', tipo: 'url', valor: 'https://x/nf.pdf',
  });
  assert.equal(encontrarNfEmObjeto({ notaFiscal: { pdf: 'x', danfe: PDF_B64 } })?.tipo, 'pdf_base64');
  assert.equal(encontrarNfEmObjeto({ notaFiscal: { danfe: PDF_B64 } })?.campo, 'notaFiscal.danfe');
  assert.equal(encontrarNfEmObjeto({ xmlNFe: XML })?.tipo, 'xml');
  assert.equal(encontrarNfEmObjeto({ nfe: Buffer.from(XML + ' '.repeat(200)).toString('base64') })?.tipo, 'xml');
  assert.equal(encontrarNfEmObjeto({ nNF: 123, boleto: 'https://x/b.pdf' }), null, 'número sem arquivo não é download');
  assert.equal(encontrarNfEmObjeto({ urlNF: 'texto qualquer' }), null);
});

test('arquivo da NF só vem de ws.Titulo / ws.Pedido com resposta OK', () => {
  const ok = trace('ws.Titulo', 'Consulta título 1/3', { parsed: { success: true, dataObj: { linkNF: 'https://x/nf.pdf' } } });
  const recusada = trace('ws.Titulo', 't', { tipo: 'negocio', parsed: { success: false, dataObj: { linkNF: 'https://x/nf.pdf' } } });
  const save = trace('ws.SavePedido', 's', { parsed: { success: true, dataObj: { linkNF: 'https://x/nf.pdf' } } });
  assert.equal(extrairArquivoNf([ok])?.valor, 'https://x/nf.pdf');
  assert.equal(extrairArquivoNf([recusada, save]), null);
});

test('sucesso sem arquivo da NF gera aviso; com arquivo, sem aviso', () => {
  const base = [pre, trace('ws.SavePedido', 'Criação do pedido', {}), trace('ws.Pedido', 'Conferência 1/3', {})];
  const sem = classificarExecucao(exec(base));
  assert.equal(sem.nfArquivo, null);
  assert.ok(sem.avisos.some((a) => /arquivo da NF/.test(a)));
  const com = classificarExecucao(exec([...base, trace('ws.Titulo', 'Consulta título 1/3', { parsed: { success: true, dataObj: { nNF: 9, linkDanfe: 'https://x/nf.pdf' } } })]));
  assert.equal(com.nfArquivo?.campo, 'linkDanfe');
  assert.equal(com.notaFiscal, '9');
  assert.deepEqual(com.avisos, []);
});
