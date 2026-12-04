import test from 'node:test';
import assert from 'node:assert/strict';
import { filtroDiaria, filtroFixa, REGIOES, SQL_DIARIA } from '../src/services/cargas.js';
import { SET_TOTAL_IMPRESSO } from '../src/services/etiquetaImpressa.js';

test('diária: padrão ("Tudo") só filtra data/status/ativo', () => {
  const f = filtroDiaria({ data: '2026-10-26' });
  assert.deepEqual(f.params, ['2026-10-26']);
  assert.match(f.where, /ps\.status in \(1, 2\)/);
  assert.doesNotMatch(f.where, /especial/);
});
test('diária: região, carga e tipo viram parâmetros/condições fechadas', () => {
  const f = filtroDiaria({ data: '2026-10-26', regiao: '1', carga: '2', tipo: '0', modal: '2' });
  assert.deepEqual(f.params, ['2026-10-26', 3, 'RAPOSO TAVARES']);
  assert.match(f.where, /produto_especial = 'True'/);
  assert.match(f.where, /p\.cancelado = 'True'/);
});
test('diária: data e índices inválidos → 422', () => {
  assert.throws(() => filtroDiaria({ data: 'x' }), { status: 422 });
  assert.throws(() => filtroDiaria({ data: '2026-10-26', regiao: '99' }), { status: 422 });
  assert.throws(() => filtroDiaria({ data: '2026-10-26', extra: "1;drop" }), { status: 422 });
});
test('diária: extras usam coluna da lista fixa', () => {
  assert.match(filtroDiaria({ data: '2026-10-26', extra: '4' }).where, /p\.extra_plastico = 'True'/);
});
test('fixa: caixas desmarcadas excluem o grupo (com parâmetros)', () => {
  const f = filtroFixa({ dia: '2', desmarcados: 'osasco,h2,carga3,coco,sacaria' });
  assert.deepEqual(f.params, [2, '2', 'OSASCO', 3]);
  assert.match(f.where, /f\.extra_coco/);
  assert.match(f.where, /acomodacao_carga, ''\) <> 'SACARIA'/);
});
test('fixa: dia e chaves inválidos → 422', () => {
  assert.throws(() => filtroFixa({ dia: '0' }), { status: 422 });
  assert.throws(() => filtroFixa({ dia: '3', desmarcados: "osasco,x'--" }), { status: 422 });
});
test('regiões do rgRegiao são 12', () => assert.equal(REGIOES.length, 12));

test('diária: filtro Etiquetas (não impressas / impressas / alteradas após a impressão)', () => {
  assert.doesNotMatch(filtroDiaria({ data: '2026-10-26' }).where, /etiqueta_adesiva/);
  assert.match(filtroDiaria({ data: '2026-10-26', etiquetas: '0' }).where, /coalesce\(p\.etiqueta_adesiva, 0\) = 0/);
  const alt = filtroDiaria({ data: '2026-10-26', etiquetas: '2' }).where;
  assert.match(alt, /etiq_qtde_total <> /);
  assert.match(alt, /\) = 2/);
  assert.match(filtroDiaria({ data: '2026-10-26', etiquetas: '1' }).where, /\) = 1/);
  assert.throws(() => filtroDiaria({ data: '2026-10-26', etiquetas: '9' }), { status: 422 });
});
test('diária: sem a coluna etiq_qtde_total o filtro cai para registro_alterado (não quebra o SQL)', () => {
  const f = filtroDiaria({ data: '2026-10-26', etiquetas: '2' }, false);
  assert.doesNotMatch(f.where, /etiq_qtde_total/);
  assert.match(f.where, /registro_alterado/);
  assert.doesNotMatch(SQL_DIARIA(f.where, false), /p\.etiq_qtde_total/);
  assert.match(SQL_DIARIA('1=1'), /etiq_situacao/);
});
test('etiqueta impressa: o UPDATE grava o total só se a coluna existe', () => {
  assert.match(SET_TOTAL_IMPRESSO(true), /etiq_qtde_total = coalesce\(qtde_original, 0\) \+ coalesce\(qtde_alterada, 0\)/);
  assert.equal(SET_TOTAL_IMPRESSO(false), '');
});
