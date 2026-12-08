import test from 'node:test';
import assert from 'node:assert/strict';
import { criaUltimaResposta } from './ultimaResposta.js';

test('a resposta atrasada de uma consulta antiga é descartada', () => {
  const u = criaUltimaResposta();
  const carbon = u.nova(); const casa = u.nova();
  assert.equal(u.vale(casa), true);
  assert.equal(u.vale(carbon), false); // chegou depois, mas é de outra unidade
});
test('invalida() descarta o que está no ar (troca de unidade) e a nova consulta volta a valer', () => {
  const u = criaUltimaResposta();
  const a = u.nova(); u.invalida();
  assert.equal(u.vale(a), false);
  assert.equal(u.vale(u.nova()), true);
});
