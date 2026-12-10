import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// dataPlausivel mora num .jsx: extrai a função para testar sem o React
const src = readFileSync(new URL('../components/CampoData.jsx', import.meta.url), 'utf8');
const dataPlausivel = new Function(`${/export const dataPlausivel = [^\n]+/.exec(src)[0].replace('export const', 'const')}; return dataPlausivel;`)();
test('CampoData: só aceita data completa com ano plausível (digitar o ano não dispara consulta)', () => {
  for (const v of ['0002-11-26', '0020-11-26', '0202-11-26', '', '2024-1-1', '21000-01-01']) assert.equal(dataPlausivel(v), false, v);
  for (const v of ['2024-11-26', '2026-12-09', '1990-01-01']) assert.equal(dataPlausivel(v), true, v);
});

import { aplicaRegraFixa } from './rules.js';
test('fixa: regra do especial em qualquer edição; select de turno mexido à mão fica; produto novo volta ao automático', () => {
  const esp = { produto_producao: 'True', produto_especial: 'True', semana_dia: 1, producao_dias: 1, producao_turno: 1 }; // domingo
  assert.equal(aplicaRegraFixa({ ...esp, produto_qtde: 5 }, { produto_qtde: 5 }, 1).producao_turno, 2);
  assert.equal(aplicaRegraFixa({ ...esp, semana_dia: 4 }, { hora: '05:00' }, 4).producao_turno, 3);
  const manual = aplicaRegraFixa({ ...esp, producao_turno: '1' }, { producao_turno: '1' }, 1);
  assert.equal(manual.producao_turno, '1'); assert.equal(manual.turnoManual, true);
  assert.equal(aplicaRegraFixa(manual, { produto_qtde: 9 }, 1).producao_turno, '1'); // não sobrescreve
  assert.equal(aplicaRegraFixa(manual, { id_produto: 7, producao_dias: 1 }, 1).producao_turno, 2); // outro produto: automático
  const comum = { produto_producao: 'True', produto_especial: 'False', semana_dia: 1, producao_dias: 0, producao_turno: 1 };
  assert.deepEqual(aplicaRegraFixa(comum, { produto_qtde: 3 }, 1), comum); // não especial: intacto
});
