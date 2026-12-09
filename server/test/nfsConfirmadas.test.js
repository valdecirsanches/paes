import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { enriquece, filtroNfe, lerPlanilha, lerTexto, nfDe, numeroBr } from '../src/services/nfsConfirmadas.js';

test('numeroBr: número puro, texto BR e sinal descartado', () => {
  assert.equal(numeroBr(12.5), 12.5);
  assert.equal(numeroBr('1.234,56'), 1234.56);
  assert.equal(numeroBr('1.234'), 1234);
  assert.equal(numeroBr('-87,10'), 87.1);
  assert.equal(numeroBr('R$ 90,00'), 90);
  assert.equal(numeroBr(''), null);
  assert.equal(numeroBr('abc'), null);
});
test('nfDe: com traço perde os 4 últimos caracteres', () => {
  assert.equal(nfDe('167778-001'), '167778');
  assert.equal(nfDe(167778), '167778');
  assert.equal(nfDe(' 4321 '), '4321');
});
const planilha = (linhas) => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhas), 'P1'); return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }); };
test('planilha: NF | bruto | líquido ignora cabeçalho e calcula desconto', () => {
  const buf = planilha([['NF', 'Bruto', 'Líquido'], ['167778-001', '1.000,00', 880], [167779, 500, 440.5], ['x', 1, 2]]);
  assert.deepEqual(lerPlanilha(buf, 'planilha'), [
    { nf: '167778', bruto: 1000, liquido: 880, desconto: 120 },
    { nf: '167779', bruto: 500, liquido: 440.5, desconto: 59.5 },
  ]);
});
test('planilha2: cabeçalho na linha 1, NF na 3ª coluna, bruto 6ª, líquido 7ª', () => {
  const buf = planilha([['a', 'b', 'NF', 'd', 'e', 'bruto', 'liq'], [1, 2, '123456-9', 4, 5, 100, 88]]);
  assert.deepEqual(lerPlanilha(buf, 'planilha2'), [{ nf: '123456', bruto: 100, liquido: 88, desconto: 12 }]);
});
test('txt: colunas fixas, só linhas iniciadas por dígito', () => {
  const l = (s, n) => s.padEnd(n);
  const linha = l('1234567', 36) + l('1.000,00', 14) + l('120,00', 10) + l('880,00', 13);
  assert.deepEqual(lerTexto(`CABEC\n${linha}\n`, 'txt'), [{ nf: '1234567', bruto: 1000, liquido: 880, desconto: 120 }]);
});

test('planilha de duplicatas do banco: NF | venc | valor | taxa | juros | líquido (também reconhecida no formato "planilha")', () => {
  const cab = ['Duplicata/Título', 'Vencimento da Duplicata', 'Valor da Duplicata', 'Taxa de Juros (% a.m.)', 'Valor dos Juros', 'Valor Líquido'];
  const buf = planilha([cab, [70156, new Date(2027, 0, 4), 1477.8, '1.1203', 17.11, 1460.69], [71856, new Date(2027, 2, 2), 135.71, '1.1808', 4.7, 131.01], ['Osasco - SP, 04 de dezembro de 2026.'], ['BANCO: BRADESCO']]);
  const esperado = [{ nf: '70156', bruto: 1477.8, liquido: 1460.69, desconto: 17.11 }, { nf: '71856', bruto: 135.71, liquido: 131.01, desconto: 4.7 }];
  assert.deepEqual(lerPlanilha(buf, 'duplicatas'), esperado);
  assert.deepEqual(lerPlanilha(buf, 'planilha'), esperado);
});

test('planilha de duplicatas: NF em texto com zeros à esquerda e valores em texto BR', () => {
  const cab = ['Duplicata/Título', 'Vencimento da Duplicata', 'Valor da Duplicata', 'Taxa de Juros (% a.m.)', 'Valor dos Juros', 'Valor Líquido'];
  const buf = planilha([cab, ['000070156', '04-01-2027', '1.477,80', '1.1203', '17,11', '1.460,69']]);
  assert.deepEqual(lerPlanilha(buf, 'planilha'), [{ nf: '70156', bruto: 1477.8, liquido: 1460.69, desconto: 17.11 }]);
});

test('planilha de crédito (Tipo do Crédito | Número | Valor de Face): face = líquido, bruto vem da nota', async () => {
  const buf = planilha([['Tipo do Crédito', 'Número', 'Valor de Face (em Reais)', 'Vencimento Crédito'], ['Duplicata', '000071145', '182,16', '02-02-2027'], ['Duplicata', 71316, 971.52, '02-02-2027'], ['risco-sacado@itau-unibanco.com.br-54.232.45.144-2026-11-13 15:21']]);
  const linhas = lerPlanilha(buf, 'planilha');
  assert.deepEqual(linhas, [{ nf: '71145', bruto: 0, liquido: 182.16, desconto: null }, { nf: '71316', bruto: 0, liquido: 971.52, desconto: null }]);
  const pool = { query: async (sql) => (/tb_notas_fiscais/.test(sql) ? [[{ nf: '71145', v: 207 }, { nf: '71316', v: 1104 }]] : [[]]) };
  const r = await enriquece(pool, linhas);
  assert.deepEqual(r.map((x) => [x.bruto, x.liquido, x.desconto]), [[207, 182.16, 24.84], [1104, 971.52, 132.48]]);
});

test('filtro por Nº da NF-e: número, faixa, lista; vazio = sem filtro; lixo não casa nada', () => {
  assert.equal(filtroNfe(''), null); assert.equal(filtroNfe('   '), null);
  const f = filtroNfe('70731, 70735 70740-70742');
  assert.deepEqual([70731, 70732, 70735, 70739, 70740, 70741, 70742, 70743].filter(f), [70731, 70735, 70740, 70741, 70742]);
  assert.equal(filtroNfe('70750-70745')(70747), true); // faixa invertida
  assert.equal(filtroNfe('abc')(70731), false);
  assert.equal(filtroNfe('000070731')('70731'), true);
});
