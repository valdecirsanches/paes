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
