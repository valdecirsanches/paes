import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fator, indiceValido, reajustado } from '../src/services/reajuste.js';

test('indiceValido: aceita número e texto com vírgula; recusa zero, vazio e fora da faixa', () => {
  assert.equal(indiceValido(5), 5);
  assert.equal(indiceValido('5,5'), 5.5);
  assert.equal(indiceValido(' 10 '), 10);
  assert.equal(indiceValido('-3,25'), -3.25);
  assert.equal(indiceValido(2.12349), 2.123); // 3 casas
  for (const ruim of [0, '0', '', null, undefined, 'abc', NaN, 501, -91]) assert.throws(() => indiceValido(ruim), (e) => e.status === 422, String(ruim));
});

test('reajuste: preço × (1 + índice/100), como o u_reajuste do sistema antigo', () => {
  assert.equal(fator(10), 1.1);
  assert.ok(Math.abs(reajustado(2.08, 11) - 2.3088) < 1e-9); // exemplo do preço do print (BAGUETE 30 CM SIMPLES)
  assert.ok(Math.abs(reajustado(33.33, 5) - 34.9965) < 1e-9);
  assert.equal(reajustado(null, 10), 0);
  assert.ok(Math.abs(reajustado(reajustado(100, 7), -100 * (1 - 1 / 1.07)) - 100) < 1e-9); // desfazer devolve o valor
});
