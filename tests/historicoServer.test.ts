import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from '../server';

async function start(file: string) {
  const server = createApp({ historicoFile: file }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/epj-epf/historico`;
  return { url, close: () => new Promise((r) => server.close(r)) };
}
const novo = (o: Record<string, unknown> = {}) => ({
  usuario: 'Analista', produto: 'EPJ', codigoProduto: 2173, protocolo: '12345678', identificacao: 'E_PJ_12345678',
  clienteDoc: '05054960000158', clienteTipo: 'cnpj', desconto: 0, condicaoPagamento: '1', vencimento: '2026-12-06',
  pedidoCompy: null, status: 'pendente', mensagemCompy: null, erro: null, ...o,
});
const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('histórico persiste, bloqueia duplicidade e sobrevive ao reinício do servidor', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'epj-'));
  const file = path.join(dir, 'h.jsonl');

  let s = await start(file);
  let r = await post(s.url, novo());
  assert.equal(r.status, 201);
  const criado = (await r.json()).record;
  assert.ok(criado.id);

  // Pendente para o mesmo produto + protocolo: bloqueado
  r = await post(s.url, novo());
  assert.equal(r.status, 409);
  assert.equal((await r.json()).existente.id, criado.id);

  // Mesmo protocolo em outro produto: permitido
  r = await post(s.url, novo({ produto: 'EPF', identificacao: 'E_PF_12345678', codigoProduto: null, status: 'falha' }));
  assert.equal(r.status, 201);

  // Registro de falha (tentativa bloqueada) sempre aceito
  assert.equal((await post(s.url, novo({ status: 'falha' }))).status, 201);

  // Atualiza para sucesso; nova tentativa continua bloqueada
  r = await fetch(`${s.url}/${criado.id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'sucesso', pedidoCompy: '98765', notaFiscal: '4321', protocolo: 'HACK' }),
  });
  assert.equal(r.status, 200);
  const atualizado = (await r.json()).record;
  assert.equal(atualizado.status, 'sucesso');
  assert.equal(atualizado.protocolo, '12345678', 'campos de identificação não podem ser alterados');
  assert.equal((await post(s.url, novo())).status, 409);

  // Validações
  assert.equal((await post(s.url, novo({ produto: 'X' }))).status, 400);
  assert.equal((await post(s.url, novo({ usuario: '' }))).status, 400);
  assert.equal((await post(s.url, novo({ protocolo: '12-3' }))).status, 400);
  assert.equal((await fetch(`${s.url}/nao-existe`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"status":"falha"}' })).status, 404);
  assert.equal((await fetch(`${s.url}/${criado.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"status":"ok"}' })).status, 400);

  await s.close();

  // "Reinício": novo processo de app lendo o mesmo arquivo
  s = await start(file);
  const lista = (await (await fetch(s.url)).json()).records;
  assert.equal(lista.length, 3);
  const mesmo = lista.find((x: any) => x.id === criado.id);
  assert.equal(mesmo.status, 'sucesso');
  assert.equal(mesmo.pedidoCompy, '98765');
  assert.equal(mesmo.notaFiscal, '4321');
  assert.ok(lista[0].criadoEm >= lista[lista.length - 1].criadoEm, 'mais recentes primeiro');
  await s.close();

  // Arquivo é somente de acréscimo (trilha de auditoria)
  const linhas = fs.readFileSync(file, 'utf-8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(linhas.map((l) => l.type), ['create', 'create', 'create', 'update']);
});

test('linha corrompida no arquivo não derruba a leitura', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'epj-'));
  const file = path.join(dir, 'h.jsonl');
  fs.writeFileSync(file, `${JSON.stringify({ type: 'create', at: 'x', record: { ...novo(), id: 'a', criadoEm: '2026-01-01', atualizadoEm: '' } })}\n{quebrad`);
  const s = await start(file);
  const lista = (await (await fetch(s.url)).json()).records;
  assert.equal(lista.length, 1);
  await s.close();
});
