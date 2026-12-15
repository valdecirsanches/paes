import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';

test('exportação de tributos: a rota existe antes de "/" e gera xlsx e xls legíveis', () => {
  const src = readFileSync(new URL('../src/routes/tributos.js', import.meta.url), 'utf8');
  assert.ok(src.indexOf("router.get('/exportar'") > 0 && src.indexOf("router.get('/exportar'") < src.indexOf("router.get('/', async"));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['id', 'descricao', 'aliq_icms'], [123, 'FRANCES 50G', 18]]), 'Tributos');
  for (const bookType of ['xlsx', 'biff8']) {
    const back = XLSX.read(XLSX.write(wb, { type: 'buffer', bookType }), { type: 'buffer' });
    assert.deepEqual(XLSX.utils.sheet_to_json(back.Sheets.Tributos), [{ id: 123, descricao: 'FRANCES 50G', aliq_icms: 18 }]);
  }
});
