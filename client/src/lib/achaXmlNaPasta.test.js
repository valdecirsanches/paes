import { test } from 'node:test';
import assert from 'node:assert/strict';
import { achaXmlNaPasta } from './achaXmlNaPasta.js';

const K = '35201803707154000106550010000179141836961684';
const f = (name, txt = '<x/>') => ({ name, size: txt.length, text: async () => txt });

test('acha pelo nome e prefere -nfe.xml', async () => {
  const r = await achaXmlNaPasta([f('a.txt'), f(`${K}-cce.xml`), f(`${K}-nfe.xml`), f('outro-nfe.xml')], K);
  assert.equal(r.arquivo.name, `${K}-nfe.xml`); assert.equal(r.como, 'pelo nome do arquivo'); assert.equal(r.xmls, 3);
});
test('sem nome igual, procura a chave no conteúdo', async () => {
  const r = await achaXmlNaPasta([f('1.xml', '<a/>'), f('2.xml', `<chNFe>${K}</chNFe>`)], K);
  assert.equal(r.arquivo.name, '2.xml'); assert.equal(r.como, 'pelo conteúdo do XML');
});
test('não acha: informa quantos viu; chave inválida dá erro', async () => {
  const r = await achaXmlNaPasta([f('1.xml'), f('x.pdf')], K);
  assert.equal(r.arquivo, null); assert.equal(r.vistos, 2); assert.equal(r.xmls, 1); assert.equal(r.lidos, 1);
  assert.match((await achaXmlNaPasta([f('1.xml')], '123')).erro, /chave/);
});
