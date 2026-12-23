import test from 'node:test';
import assert from 'node:assert/strict';
import { criaMonitor, LENTO_MS, passageiro } from './conexao.js';

test('sem pedidos lentos o estado é ok', () => {
  const m = criaMonitor();
  const id = m.inicio(0);
  assert.equal(m.estado(1000), 'ok');
  m.fim(id, true);
  assert.equal(m.estado(99999), 'ok');
});

test('pedido pendente há mais de LENTO_MS vira lento e volta a ok ao responder', () => {
  const m = criaMonitor();
  const id = m.inicio(0);
  assert.equal(m.estado(LENTO_MS - 1), 'ok');
  assert.equal(m.estado(LENTO_MS), 'lento');
  m.fim(id, true);
  assert.equal(m.estado(LENTO_MS + 10), 'ok');
});

test('falha mantém o aviso até uma resposta boa e então sinaliza a restauração', () => {
  const m = criaMonitor();
  const a = m.inicio(0);
  assert.equal(m.fim(a, false), null);
  assert.equal(m.estado(10), 'falha');
  const b = m.inicio(20);
  assert.equal(m.estado(30), 'falha'); // ainda avisando enquanto tenta de novo
  assert.equal(m.fim(b, true), 'restaurada');
  assert.equal(m.estado(40), 'ok');
  const c = m.inicio(50);
  assert.equal(m.fim(c, true), null); // resposta boa comum não dispara restauração
});

test('marcaOk (checagem de saúde) limpa a falha uma só vez', () => {
  const m = criaMonitor();
  m.fim(m.inicio(0), false);
  assert.equal(m.marcaOk(), true);
  assert.equal(m.marcaOk(), false);
  assert.equal(m.estado(1), 'ok');
});

test('passageiro: rede e 502/503/504 valem repetir; 400/401/404/500 não', () => {
  assert.equal(passageiro({ rede: true }), true);
  for (const s of [502, 503, 504]) assert.equal(passageiro({ status: s }), true);
  for (const s of [400, 401, 403, 404, 500]) assert.equal(passageiro({ status: s }), false);
  assert.equal(passageiro(null), false);
});
