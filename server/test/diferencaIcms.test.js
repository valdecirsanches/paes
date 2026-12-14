import test from 'node:test';
import assert from 'node:assert/strict';
import { diferencasDoXml, devidoDoItem } from '../src/services/diferencaIcms.js';

const xml = (vBC, vICMS, fin = '1') => `<NFe><infNFe><ide><finNFe>${fin}</finNFe><tpNF>1</tpNF></ide>
<det nItem="1"><prod><cProd>PF</cProd><xProd>PAO FRANCES</xProd><vProd>100.00</vProd></prod><imposto><ICMS><ICMS20><CST>20</CST><pRedBC>99.00</pRedBC><vBC>${vBC}</vBC><pICMS>18.00</pICMS><vICMS>${vICMS}</vICMS></ICMS20></ICMS></imposto></det>
<det nItem="2"><prod><cProd>XX</cProd><xProd>OUTRO</xProd><vProd>50.00</vProd></prod><imposto><ICMS><ICMS00><CST>00</CST><vBC>50.00</vBC><pICMS>18.00</pICMS><vICMS>9.00</vICMS></ICMS></imposto></det></infNFe></NFe>`;
const trib = new Map([['PF', { sit_trib: '20', aliq_icms: 18, red_b_c_icms: 61.11, red_aliq: 100 }], ['XX', { sit_trib: '00', aliq_icms: 18 }]]);

test('devidoDoItem usa a redução de cálculo (61,11%) e ignora item fora do CST 20', () => {
  assert.deepEqual(devidoDoItem({ vProd: 100, vDesc: 0 }, trib.get('PF')), { red: 61.11, aliq: 18, base: 38.89, icms: 7 });
  assert.equal(devidoDoItem({ vProd: 50, vDesc: 0 }, trib.get('XX')), null);
});
test('diferencasDoXml: destacado a menos entra; correto não; finalidade diferente de 1 é ignorada', () => {
  const a = diferencasDoXml(xml('1.00', '0.18'), trib);
  assert.equal(a.itens.length, 1); assert.equal(a.itens[0].difIcms, 6.82); assert.equal(a.itens[0].difBase, 37.89);
  assert.equal(diferencasDoXml(xml('38.89', '7.00'), trib).itens.length, 0);
  assert.equal(diferencasDoXml(xml('1.00', '0.18', '2'), trib).itens.length, 0);
  assert.equal(diferencasDoXml(xml('1.00', '0.18'), trib, { codigos: ['ZZ'] }).itens.length, 0);
});
