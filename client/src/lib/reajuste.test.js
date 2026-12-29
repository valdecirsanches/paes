import test from 'node:test';
import assert from 'node:assert/strict';
import { lerIndice } from './reajuste.js';

test('lerIndice: vírgula ou ponto, 3 casas; vazio, zero e fora da faixa viram null', () => {
  assert.equal(lerIndice('5'), 5);
  assert.equal(lerIndice('5,5'), 5.5);
  assert.equal(lerIndice('5.5'), 5.5);
  assert.equal(lerIndice('-3,25'), -3.25);
  assert.equal(lerIndice('1.234,5'), null); // acima de 500%
  assert.equal(lerIndice('2,12349'), 2.123);
  for (const ruim of ['', '  ', '0', '0,0', '-', 'abc', '501', '-91', null, undefined]) assert.equal(lerIndice(ruim), null, String(ruim));
});
