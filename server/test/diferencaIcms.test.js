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

import { montaJsonNfe, validaParaAutorizar, ehComplementar } from '../src/services/nfeJson.js';
test('complementar: finalidade 2, item zerado com base/ICMS da diferença e referência da original', () => {
  const nfe = { nfe_finalidade: 2, cfop_codigo: '5102', cliente_cnpj: '12345678000190', cliente_razao_social: 'X', cliente_uf: 'SP', forma_pagamento: '90', data_emissao: '2026-12-14', movimento_es: '1' };
  const it = { produto_codigo: 'PF', produto_descricao: 'PAO', produto_ncm: '19059090', un: 'KG', qtde: 0, preco: 0, preco_total: 0, cfop_cst_icms: '20', icms_aliquota: 18, icms_base_calculo: 37.89, icms_valor: 6.82, red_aliq: 61.11, cfop_cst_pis: '07', cfop_cst_cofins: '07' };
  const cfg = { nfe_crt: '3', cnpj: '11222333000181', uf: 'SP', razao: 'E', nfe_configuracoes_webservice_ambiente: 2 };
  const j = montaJsonNfe(nfe, [it], cfg, { numero: 1, ibsCbs: false, referencias: [{ refNFe: '3'.repeat(44) }] });
  assert.equal(ehComplementar(nfe), true);
  assert.equal(j.finalidade, 2);
  assert.deepEqual(j.documentosReferenciados, [{ chaveNfe: '3'.repeat(44) }]);
  const i = j.itens[0];
  assert.equal(i.valorBruto, 0.01); assert.equal(i.quantidade, 1); assert.equal(i.valorUnitario, 0.01); assert.equal(i.baseCalculoIcms, 37.89); assert.equal(i.valorIcms, 6.82); assert.equal(i.percentualReducaoBcIcms, 61.11);
  const erros = validaParaAutorizar(nfe, [it], cfg, { referencias: [] });
  assert.ok(erros.some((e) => /complementar exige a chave/i.test(e)));
  assert.ok(!erros.some((e) => /quantidade\/preço zerado|Valor total da nota zerado/.test(e)));
});

import { readFileSync } from 'node:fs';
test('autorização e gravaItem não recalculam itens de complementar (finalidade 2)', () => {
  const src = readFileSync(new URL('../src/routes/nfe.js', import.meta.url), 'utf8');
  assert.match(src, /ehComplementar\(nfe\) \? \[\[\]\] : await pool\.query\('select id from tb_nfe_itens where id_nfe = \? and id_tributo > 0'/);
  assert.match(src, /Number\(it\.nota_finalidade\) !== 2/);
});

import { ambienteDoDocumento } from '../src/routes/nfe.js';
test('ambienteDoDocumento entende os formatos comuns e devolve 0 quando não informa', () => {
  assert.equal(ambienteDoDocumento({ documento: { ambiente: 2 } }), 2);
  assert.equal(ambienteDoDocumento({ documento: { ambiente: 'Homologacao' } }), 2);
  assert.equal(ambienteDoDocumento({ documento: { tpAmb: '1' } }), 1);
  assert.equal(ambienteDoDocumento({ ambiente: 'Producao' }), 1);
  assert.equal(ambienteDoDocumento({ existe: true, status: 'Autorizado' }), 0);
});

import { detalhesApi, detalheDoErro } from '../src/routes/nfe.js';
test('detalhesApi lista os campos apontados pela API em formatos comuns', () => {
  assert.equal(detalhesApi({ erros: [{ campo: 'itens[0].quantidade', mensagem: 'deve ser maior que zero' }, 'serie inválida'] }), 'itens[0].quantidade: deve ser maior que zero | serie inválida');
  assert.equal(detalhesApi({ errors: { 'itens[0].valorBruto': ['inválido'] } }), 'itens[0].valorBruto: inválido');
  assert.match(detalhesApi({ mensagem: 'x' }), /"mensagem":"x"/);
});

import { saidaNaoAnteriorEmissao, agoraBrasilia } from '../src/services/nfeJson.js';
test('saída anterior à emissão (rejeição 506) é trazida para a emissão; saída posterior fica como está', () => {
  assert.equal(saidaNaoAnteriorEmissao('2026-12-14T13:47:55-03:00', '2026-12-14T19:05:00-03:00'), '2026-12-14T19:05:00-03:00');
  assert.equal(saidaNaoAnteriorEmissao('2026-12-13T23:00:00-03:00', '2026-12-14T08:00:00-03:00'), '2026-12-14T08:00:00-03:00');
  assert.equal(saidaNaoAnteriorEmissao('2026-12-14T20:00:00-03:00', '2026-12-14T19:05:00-03:00'), '2026-12-14T20:00:00-03:00');
  assert.equal(saidaNaoAnteriorEmissao(undefined, '2026-12-14T19:05:00-03:00'), undefined);
});
test('montaJsonNfe: dhSaiEnt nunca fica antes de dhEmi', () => {
  const nfe = { cfop_codigo: '5102', cliente_cnpj: '12345678000190', cliente_razao_social: 'X', cliente_uf: 'SP', forma_pagamento: '90', data_emissao: '2026-12-14', data_saida: '2026-12-14', hora_saida: '13:47:55', movimento_es: '1' };
  const it = { produto_codigo: 'A', produto_descricao: 'A', produto_ncm: '19059090', un: 'UN', qtde: 1, preco: 1, preco_total: 1, cfop_cst_icms: '00', cfop_cst_pis: '07', cfop_cst_cofins: '07' };
  const cfg = { nfe_crt: '3', cnpj: '11222333000181', uf: 'SP', razao: 'E', nfe_configuracoes_webservice_ambiente: 2 };
  const j = montaJsonNfe(nfe, [it], cfg, { numero: 1, ibsCbs: false, agora: new Date('2026-12-14T22:05:00Z') }); // 19:05 em Brasília
  assert.ok(Date.parse(j.dataSaidaEntrada) >= Date.parse(j.dataEmissao));
});

import { umDiaDepois } from '../src/services/nfeJson.js';
test('complementar: dhSaiEnt = emissão + 1 dia (mesma hora)', () => {
  assert.equal(umDiaDepois('2026-12-14T19:05:00-03:00'), '2026-12-15T19:05:00-03:00');
  const nfe = { nfe_finalidade: 2, cfop_codigo: '5102', cliente_cnpj: '12345678000190', cliente_razao_social: 'X', cliente_uf: 'SP', forma_pagamento: '90', data_emissao: '2026-12-14', data_saida: '2026-12-14', hora_saida: '13:47:55', movimento_es: '1' };
  const it = { produto_codigo: 'A', produto_descricao: 'A', produto_ncm: '19059090', un: 'UN', qtde: 0, preco: 0, preco_total: 0, cfop_cst_icms: '00', cfop_cst_pis: '07', cfop_cst_cofins: '07', icms_aliquota: 0 };
  const cfg = { nfe_crt: '3', cnpj: '11222333000181', uf: 'SP', razao: 'E', nfe_configuracoes_webservice_ambiente: 2 };
  const j = montaJsonNfe(nfe, [it], cfg, { numero: 1, ibsCbs: false, agora: new Date('2026-12-14T22:05:00Z') });
  assert.equal(j.dataEmissao, '2026-12-14T19:05:00-03:00');
  assert.equal(j.dataSaidaEntrada, '2026-12-15T19:05:00-03:00');
});

import { errosAmbienteDaReferencia } from '../src/routes/nfe.js';
test('errosAmbienteDaReferencia barra chave de produção em homologação (e o inverso), sem barrar chave desconhecida', async () => {
  const K1 = '1'.repeat(44); const K2 = '2'.repeat(44);
  const db = { async query() { return [[{ nfe_chave: K1, nfe_numero: 71591, amb: 1 }, { nfe_chave: K2, nfe_numero: 5, amb: 2 }]]; } };
  const hom = await errosAmbienteDaReferencia([{ refNFe: K1 }, { refNFe: K2 }, { refNFe: '3'.repeat(44) }], 2, db);
  assert.equal(hom.length, 1); assert.match(hom[0], /PRODUÇÃO.*HOMOLOGAÇÃO.*267/s);
  const prod = await errosAmbienteDaReferencia([{ refNFe: K1 }, { refNFe: K2 }], 1, db);
  assert.equal(prod.length, 1); assert.match(prod[0], /HOMOLOGAÇÃO e a emissão está em PRODUÇÃO|HOMOLOGAÇÃO e a emissão/);
  assert.deepEqual(await errosAmbienteDaReferencia([], 2, db), []);
});

test('gerador da complementar usa a data de Brasília (não UTC) para emissão e saída', () => {
  const src = readFileSync(new URL('../src/routes/nfe.js', import.meta.url), 'utf8');
  assert.match(src, /const hojeIso = agoraBrasilia\(\)\.slice\(0, 10\)/);
  assert.match(src, /const amanha = umDiaDepois\(agoraBrasilia\(\)\)\.slice\(0, 10\)/);
  // às 21:30 em Brasília (00:30 UTC do dia seguinte) o dia ainda é o de Brasília
  assert.equal(agoraBrasilia(new Date('2026-12-15T00:30:00Z')).slice(0, 10), '2026-12-14');
  assert.equal(umDiaDepois(agoraBrasilia(new Date('2026-12-15T00:30:00Z'))).slice(0, 10), '2026-12-15');
});

import { analiseDoXml, acaoDaNota } from '../src/services/diferencaIcms.js';
const xmlA = (cst, vBC, vICMS, cfop = '5102') => `<NFe><infNFe><ide><finNFe>1</finNFe><tpNF>1</tpNF></ide>
<det nItem="1"><prod><cProd>PF</cProd><xProd>PAO</xProd><CFOP>${cfop}</CFOP><vProd>100.00</vProd></prod><imposto><ICMS><ICMS20><CST>${cst}</CST><vBC>${vBC}</vBC><pICMS>18.00</pICMS><vICMS>${vICMS}</vICMS></ICMS20></ICMS></imposto></det></infNFe></NFe>`;
const tribA = new Map([['PF', { sit_trib: '20', aliq_icms: 18, red_b_c_icms: 61.11, red_aliq: 100, cfop: '5102' }]]);
const acaoDe = (x) => analiseDoXml(x, tribA).itens[0]?.acao ?? null;
test('análise: complementar, ICMS a mais, CST errado, CFOP errado e nota correta', () => {
  assert.equal(acaoDe(xmlA('20', '1.00', '0.18')), 'COMPLEMENTAR');
  assert.equal(acaoDe(xmlA('20', '100.00', '18.00')), 'A_MAIS');
  assert.equal(acaoDe(xmlA('00', '38.89', '7.00')), 'CONFERIR_CST');
  assert.equal(acaoDe(xmlA('00', '1.00', '0.18')), 'COMPLEMENTAR_CST');
  assert.equal(acaoDe(xmlA('20', '38.89', '7.00', '5101')), null); // CFOP é da nota, não decide
  assert.equal(acaoDe(xmlA('20', '1.00', '0.18', '6102')), 'COMPLEMENTAR'); // CFOP diferente não vira "devolver"
  assert.equal(acaoDe(xmlA('20', '38.89', '7.00')), null);
});
test('acaoDaNota: pega a pior ação e respeita nota já devolvida', () => {
  assert.equal(acaoDaNota([{ acao: 'COMPLEMENTAR' }, { acao: 'A_MAIS' }], 'AUTORIZADA'), 'A_MAIS');
  assert.equal(acaoDaNota([{ acao: 'COMPLEMENTAR' }], 'DEVOLVIDA'), 'JA_DEVOLVIDA');
});

test('cadastro CST 20 sem red_b_c_icms (cai na red_aliq=100) não gera "ICMS a mais": vira CADASTRO', () => {
  const t = new Map([['PF', { sit_trib: '20', aliq_icms: 12, red_b_c_icms: null, red_aliq: 100, cfop: '5101' }]]);
  assert.equal(analiseDoXml(xmlA('20', '100.00', '12.00'), t).itens[0].acao, 'CADASTRO');
});

test('análise informa o id e a descrição da tributação usada', () => {
  const t = new Map([['PF', { id: 205, descricao: 'PÃO DE LEITE', sit_trib: '20', aliq_icms: 12, red_b_c_icms: null, red_aliq: 100 }]]);
  const i = analiseDoXml(xmlA('20', '100.00', '12.00'), t).itens[0];
  assert.equal(i.idTributo, 205); assert.equal(i.tributoDescricao, 'PÃO DE LEITE');
});

import { relatorioDiferencaIcms } from '../src/services/diferencaIcms.js';
test('análise: Dif. da nota = só itens com ICMS a menos (o que a complementar leva); o ICMS a mais vai à parte e não abate', async () => {
  const xml = `<NFe><infNFe><ide><finNFe>1</finNFe><tpNF>1</tpNF></ide>
<det nItem="1"><prod><cProd>PF</cProd><xProd>A</xProd><CFOP>5102</CFOP><vProd>100.00</vProd></prod><imposto><ICMS><ICMS20><CST>20</CST><vBC>1.00</vBC><pICMS>18.00</pICMS><vICMS>0.18</vICMS></ICMS></imposto></det>
<det nItem="2"><prod><cProd>PG</cProd><xProd>B</xProd><CFOP>5102</CFOP><vProd>100.00</vProd></prod><imposto><ICMS><ICMS20><CST>20</CST><vBC>100.00</vBC><pICMS>18.00</pICMS><vICMS>18.00</vICMS></ICMS></imposto></det></infNFe></NFe>`;
  const t = { sit_trib: '20', aliq_icms: 18, red_b_c_icms: 61.11, red_aliq: 100, cfop: '5101' };
  const db = { async query(sql) {
    if (/from tb_nfe\b[\s\S]*status_e in/.test(sql)) return [[{ id: 1, nfe_numero: 10, nfe_serie: 1, nfe_chave: 'K', data_emissao: '2026-11-11', cliente_razao_social: 'X', status_e: 'AUTORIZADA' }]];
    if (/from tb_produtos/.test(sql)) return [[{ codigo: 'PF', id: 1, descricao: 'A', ...t }, { codigo: 'PG', id: 1, descricao: 'A', ...t }]];
    return [[]];
  } };
  const r = await relatorioDiferencaIcms(db, { inicio: '2026-11-01', fim: '2026-11-30', analise: true, obterXml: async () => Buffer.from(xml) });
  const n = r.notas[0];
  assert.equal(n.difIcms, 6.82); // item 1: 7,00 - 0,18 ; (item 2: 18,00 destacado x 7,00 devido = a mais 11,00)
  assert.equal(n.aMais, 11);
  assert.equal(r.totais.difIcms, 6.82); assert.equal(r.totais.aMais, 11);
});

test('detalheDoErro mostra o motivo real do 500/422 da API (detalhe e erros do XSD)', () => {
  assert.equal(detalheDoErro({ erro: 'Erro interno ao emitir a NF-e.', detalhe: 'Object reference not set to an instance of an object.' }), 'Object reference not set to an instance of an object.');
  assert.equal(detalheDoErro({ erro: 'XML gerado nao passou', detalhe: 'XSD', erros: ['cvc-pattern-valid: vBC', 'cvc-minLength: xProd'] }), 'XSD | cvc-pattern-valid: vBC | cvc-minLength: xProd');
  assert.equal(detalheDoErro({ erro: 'x' }), ''); assert.equal(detalheDoErro(null), '');
});
