import test from 'node:test';
import assert from 'node:assert/strict';
import { ufIbge, trunc3, num, limpaMask, fone, cfopDoCliente, impostos, reducaoIcmsNfe } from '../src/services/geraFatura.js';

test('cfop por UF do cliente', () => {
  assert.equal(cfopDoCliente('SP').codigo, '5102');
  assert.equal(cfopDoCliente('RJ').codigo, '6102');
});
test('códigos IBGE e máscaras', () => {
  assert.equal(ufIbge('sp'), '35'); assert.equal(ufIbge('XX'), '0');
  assert.equal(limpaMask('12.345.678/0001-90'), '12345678000190'); assert.equal(limpaMask(''), '0');
  assert.equal(fone('(11) 3333-4444'), '1133334444');
});
test('num não repete o bug do ".0" ("10.05" ≠ 105)', () => {
  assert.equal(num('10.05'), 10.05); assert.equal(num('18,5'), 18.5); assert.equal(num(''), 0);
});
test('trunc3 trunca (não arredonda)', () => { assert.equal(trunc3(1.23999), 1.239); assert.equal(trunc3(0.9), 0.9); });
test('impostos: redução de base de ICMS e alíquotas em %', () => {
  const t = impostos(100, { red_b_c_icms: '20', aliq_icms: '18', aliq_ipi: '0', aliq_pis: '1.65', aliq_cofins: '7.6' });
  assert.equal(t.bIcms, 80);
  assert.ok(Math.abs(t.icms - 14.4) < 1e-9);
  assert.ok(Math.abs(t.pis - 1.65) < 1e-9); assert.ok(Math.abs(t.cofins - 7.6) < 1e-9); assert.equal(t.ipi, 0);
});

import { codigoMunicipio, normaliza } from '../src/services/municipios.js';
test('município: sem acento/caixa, 7 dígitos; inexistente → null', () => {
  assert.equal(codigoMunicipio('SP', 'SÃO PAULO'), '3550308');
  assert.equal(codigoMunicipio('sp', 'sao paulo'), '3550308');
  assert.equal(codigoMunicipio('MS', "Paraíso das Águas"), '5006275');
  assert.equal(codigoMunicipio('SP', 'Cidade Que Não Existe'), null);
  assert.equal(codigoMunicipio('XX', 'São Paulo'), null);
  assert.equal(normaliza("Sant'Ana do Livramento"), 'SANTANADOLIVRAMENTO');
});

import { desfazNfe } from '../src/services/geraFatura.js';
import { listaIncompletas, limpaIncompletas } from '../src/services/nfeResiduos.js';

test('desfazNfe: apaga a nota e devolve as comandas ao estado anterior, sem esconder erro de limpeza', async () => {
  const sqls = [];
  const c = { query: async (sql, a) => { sqls.push([sql, a]); if (/tb_nfe_itens/.test(sql)) throw new Error('falha qualquer'); return [[]]; } };
  await desfazNfe(c, 77, [{ id: 5, status: 'PROCESSADO', id_nfe: 0, id_nota_fiscal: 0 }]);
  const txt = sqls.map((x) => x[0]).join('\n');
  for (const t of ['tb_receita', 'tb_nfe_itens', 'tb_nfe_detalhes', 'delete from tb_nfe where id', 'update tb_comandas']) assert.match(txt, new RegExp(t));
  assert.deepEqual(sqls.at(-1)[1], ['PROCESSADO', 0, 0, 5]);
  await desfazNfe(c, 0, []); // sem id: não faz nada
});

test('notas incompletas: só as sem status/número/chave e recentes entram; limpeza solta as comandas e registra', async () => {
  const sqls = [];
  const db = {
    query: async (sql, a) => { sqls.push(sql); if (/from tb_nfe n where/.test(sql)) return [[{ id: 9, data_geracao: '2026-11-27 14:00:00' }]]; return [[]]; },
    getConnection: async () => ({ query: async (sql) => { sqls.push(sql); return /from tb_comandas/.test(sql) ? [[{ id: 3 }, { id: 4 }]] : [[]]; }, release() {} }),
  };
  await listaIncompletas(db);
  assert.match(sqls[0], /status_e is null or n\.status_e = ''/); assert.match(sqls[0], /nfe_numero, 0\) = 0/); assert.match(sqls[0], /nfe_chave, ''\) = ''/); assert.match(sqls[0], /interval 30 day/);
  const feitas = await limpaIncompletas({ minutos: 0, db });
  assert.deepEqual(feitas, [{ id: 9, comandas: [3, 4] }]);
  assert.ok(sqls.some((q) => /update tb_comandas set status = \?/.test(q)));
});

import { consultaCep, soDigitosCep } from '../src/services/cep.js';
const resp = (status, corpo) => ({ status, ok: status >= 200 && status < 300, json: async () => corpo });
test('consultaCep: ViaCEP traz o IBGE; cai na BrasilAPI e completa o IBGE pela tabela; CEP inexistente e falha de rede têm mensagens diferentes', async () => {
  assert.equal(soDigitosCep('06226-000'), '06226000'); assert.equal(soDigitosCep('123'), null);
  const via = await consultaCep('06226000', async () => resp(200, { logradouro: 'Av Cruzeiro do Sul', bairro: 'Rochdalle', localidade: 'Osasco', uf: 'SP', ibge: '3534401' }));
  assert.deepEqual(via, { cep: '06226-000', endereco: 'Av Cruzeiro do Sul', bairro: 'Rochdalle', cidade: 'Osasco', uf: 'SP', ibge: '3534401', fonte: 'ViaCEP' });
  const brasil = await consultaCep('06226000', async (u) => (/viacep/.test(u) ? resp(500, {}) : resp(200, { street: 'AV X', neighborhood: 'Y', city: 'Osasco', state: 'SP' })));
  assert.equal(brasil.fonte, 'BrasilAPI'); assert.equal(brasil.ibge, '3534401');
  await assert.rejects(() => consultaCep('99999999', async () => resp(404, {})), /CEP não encontrado/);
  await assert.rejects(() => consultaCep('99999999', async () => { throw new Error('rede'); }), /Não consegui consultar o CEP/);
  await assert.rejects(() => consultaCep('12'), /8 dígitos/);
});

import { ncmDoItem } from '../src/services/ncm.js';
test('ncmDoItem: NCM digitado no item vale; igual ao do tributo volta a seguir o tributo; trocar o tributo zera', () => {
  const doTrib = '19059090';
  assert.deepEqual(ncmDoItem({ digitado: '1905.90.10', doTrib }), { ncm: undefined, manual: true });
  assert.deepEqual(ncmDoItem({ digitado: '19059090', doTrib }), { ncm: '19059090', manual: false });
  assert.deepEqual(ncmDoItem({ digitado: '', doTrib }), { ncm: '19059090', manual: false });
  assert.deepEqual(ncmDoItem({ manualAtual: true, doTrib }), { ncm: undefined, manual: true }); // salvou outro campo: mantém o digitado
  assert.deepEqual(ncmDoItem({ manualAtual: true, trocouTributo: true, doTrib }), { ncm: '19059090', manual: false });
  assert.deepEqual(ncmDoItem({ doTrib }), { ncm: '19059090', manual: false });
});

import { _umaVez } from '../src/routes/diaria.js';
test('inclusão repetida em até 15 s não grava de novo (anti-duplicidade da diária)', async () => {
  let gravacoes = 0;
  const grava = () => new Promise((ok) => setTimeout(() => { gravacoes += 1; ok(100 + gravacoes); }, 30));
  const [a, b, c] = await Promise.all([_umaVez('k1', grava), _umaVez('k1', grava), _umaVez('k1', grava)]);
  assert.equal(gravacoes, 1);
  assert.deepEqual([a, b, c].map((x) => x.id), [101, 101, 101]);
  assert.deepEqual([a, b, c].map((x) => x.repetido), [false, true, true]);
  const d = await _umaVez('k2', grava); // outra chave: grava normalmente
  assert.equal(d.id, 102); assert.equal(gravacoes, 2);
  await assert.rejects(() => _umaVez('k3', () => Promise.reject(new Error('x'))), /x/);
  const e = await _umaVez('k3', grava); // falhou antes: pode tentar de novo
  assert.equal(e.repetido, false);
});

test('nfce: documento, pagamentos e JSON da NFC-e', async () => {
  const { cpfCnpjValido, normalizaPagamentos, montaJsonNfce } = await import('../src/services/nfce.js');
  assert.equal(cpfCnpjValido(''), true); assert.equal(cpfCnpjValido('529.982.247-25'), true);
  assert.equal(cpfCnpjValido('111.111.111-11'), false); assert.equal(cpfCnpjValido('11.222.333/0001-81'), true); assert.equal(cpfCnpjValido('123'), false);
  const cfg = { ambiente: 'homologacao', serie: 1, cfop: '5102', natureza: 'VENDA AO CONSUMIDOR', csc_homologacao: 'ABC', id_csc_homologacao: '000001', maquininhas: [{ id: 'm1', nome: 'Stone', cnpj: '16501555000157' }], exigir_dados_cartao: false, mensagem_cupom: 'Volte sempre' };
  const pags = normalizaPagamentos([{ meio: '03', valor: 7.6, maquininha_id: 'm1', bandeira: '02', autorizacao: 'A1' }], 7.6, cfg);
  assert.equal(pags[0].cnpjCredenciadora, '16501555000157'); assert.equal(pags[0].tipoIntegracao, 2);
  assert.throws(() => normalizaPagamentos([{ meio: '03', valor: 1 }], 7.6, cfg), /não fecham/);
  assert.throws(() => normalizaPagamentos([{ meio: '03', valor: 7.6 }], 7.6, { ...cfg, exigir_dados_cartao: true }), /maquininha/);
  const emi = { cnpj: '11222333000181', razao: 'PADARIA', ie: '123456789', uf: 'SP', cidade: 'SAO PAULO', cep: '01001000', endereco: 'RUA A', bairro: 'CENTRO', nfe_crt: '1', csosn: '102' };
  const j = montaJsonNfce({ emi, cfg, numero: 7, cpf: '', nome: '', pagamentos: pags, usuario: 'ANA', data: '2026-12-01',
    itens: [{ produto_codigo: '10.04', descricao: 'PAO', ncm_final: '19059090', qtde: 10, preco: 0.76, cada: 1, valor: 7.6, trib: null }] });
  assert.equal(j.modelo, 65); assert.equal(j.numero, 7); assert.equal(j.destinatario, undefined); assert.equal(j.modalidadeFrete, 9);
  assert.equal(j.configuracao.ambiente, 2); assert.equal(j.configuracao.csc, 'ABC'); assert.equal(j.idCsc, '000001');
  assert.match(j.itens[0].descricao, /HOMOLOGACAO/); assert.match(j.informacoesComplementares, /Volte sempre/);
});

test('nfce: completa colunas que faltam em tb_nfce já existente', async () => {
  const { pool } = await import('../src/db.js');
  const orig = pool.query; const alters = [];
  pool.query = async (sql) => {
    const q = String(sql);
    if (q.startsWith('show columns')) return [[{ Field: 'id' }, { Field: 'id_status' }, { Field: 'numero' }]];
    if (q.startsWith('alter table')) { alters.push(q); return [{}]; }
    if (q.includes('select valor from tb_config_app')) return [[]];
    return [[], []];
  };
  try {
    const m = await import('../src/services/nfce.js');
    await m.getConfig();
    assert.ok(alters.some((a) => a.includes('add column pagamentos')));
    assert.ok(!alters.some((a) => a.includes('add column numero')));
  } finally { pool.query = orig; }
});

test('nfce: CST 20 envia percentual de redução e base do ICMS', async () => {
  const { montaJsonNfce } = await import('../src/services/nfce.js');
  const cfg = { ambiente: 'homologacao', serie: 1, cfop: '5102', natureza: 'V', csc_homologacao: 'A', id_csc_homologacao: '1' };
  const emi = { cnpj: '11222333000181', razao: 'P', ie: '123456789', uf: 'SP', cidade: 'SAO PAULO', cep: '01001000', endereco: 'R', bairro: 'C', nfe_crt: '3' };
  const trib = { sit_trib: '20', red_b_c_icms: 33.33, aliq_icms: 18, aliq_pis: 1.65, aliq_cofins: 7.6 };
  const j = montaJsonNfce({ emi, cfg, numero: 1, cpf: '', nome: '', pagamentos: [{ meio: '01', valor: 169.79 }], usuario: 'X', data: '2026-12-01',
    itens: [{ produto_codigo: '343.01', descricao: 'PAO FRANCES KG', ncm_final: '19052090', qtde: 235, preco: 0.72, cada: 1, valor: 169.79, trib }] });
  const it = j.itens[0];
  assert.equal(it.cstIcms, '20'); assert.equal(it.percentualReducaoBcIcms, 33.33);
  assert.ok(it.baseCalculoIcms > 0 && it.baseCalculoIcms < 169.79); assert.equal(it.aliquotaIcms, 18);
});

test('nfce: unitário de 3 casas e item = arred(qtd × unitário, 2) (SEFAZ 629; a API grava vUnCom com 3 casas)', async () => {
  const { montaJsonNfce, unit3 } = await import('../src/services/nfce.js');
  const cfg = { ambiente: 'homologacao', serie: 1, cfop: '5102', natureza: 'V', csc_homologacao: 'A', id_csc_homologacao: '1' };
  const emi = { cnpj: '11222333000181', razao: 'P', ie: '123456789', uf: 'SP', cidade: 'SAO PAULO', cep: '01001000', endereco: 'R', bairro: 'C', nfe_crt: '3' };
  assert.equal(unit3(0.6775, 1), 0.678); assert.equal(unit3(0.5421, 1), 0.542); assert.equal(unit3(5.6, 8), 0.7); assert.equal(unit3(1, 0), 1);
  // itens reais da rejeição: preços de 4 casas; o valor do item sai da MESMA conta usada na nota
  const casos = [[220, 0.6775], [220, 0.71], [110, 1.138], [80, 0.5421], [235, 0.7225106]];
  const itens = casos.map(([qtde, preco], i) => ({ produto_codigo: `464.0${i}`, descricao: 'PAO', ncm_final: '19052090', qtde, preco, cada: 1, valor: Math.round(qtde * unit3(preco, 1) * 100) / 100, trib: null }));
  const total = Math.round(itens.reduce((t, i) => t + i.valor, 0) * 100) / 100;
  const j = montaJsonNfce({ emi, cfg, numero: 1, cpf: '', nome: '', pagamentos: [{ meio: '01', valor: total }], usuario: 'X', data: '2026-12-01', itens });
  j.itens.forEach((it, n) => {
    assert.ok((String(it.valorUnitario).split('.')[1]?.length ?? 0) <= 3, `${it.valorUnitario}`);
    assert.equal(Math.round(it.quantidade * it.valorUnitario * 100) / 100, it.valorBruto);
    assert.equal(it.valorBruto, itens[n].valor); // fecha com o total que vai nos pagamentos
  });
  assert.equal(j.itens[0].valorUnitario, 0.678); assert.equal(j.itens[0].valorBruto, 149.16);
});

test('nfce: IBS/CBS com redução (CST 200, class. 200003) envia o grupo de redução (SEFAZ 1033)', async () => {
  const { montaJsonNfce } = await import('../src/services/nfce.js');
  const cfg = { ambiente: 'homologacao', serie: 1, cfop: '5102', natureza: 'V', csc_homologacao: 'A', id_csc_homologacao: '1' };
  const emi = { cnpj: '11222333000181', razao: 'P', ie: '123456789', uf: 'SP', cidade: 'SAO PAULO', cep: '01001000', endereco: 'R', bairro: 'C', nfe_crt: '3' };
  const trib = { sit_trib: '20', red_b_c_icms: 33.33, aliq_icms: 18, cst: '200', cClassTrib: '200003', pIBS: 0.1, pCBS: 0.9 };
  const j = montaJsonNfce({ emi, cfg, numero: 1, cpf: '', nome: '', pagamentos: [{ meio: '01', valor: 10 }], usuario: 'X', data: '2026-12-01',
    itens: [{ produto_codigo: '1', descricao: 'PAO', ncm_final: '19052090', qtde: 10, preco: 1, cada: 1, valor: 10, trib }] });
  const g = j.itens[0].ibsCbs;
  assert.equal(g.reducaoAliquotaIbsUf, 100); assert.equal(g.reducaoAliquotaCbs, 100);
  assert.equal(g.aliquotaEfetivaIbsUf, 0); assert.equal(g.aliquotaEfetivaCbs, 0);
});

test('nfce: cupomPdf só para nota autorizada e usa o documento da API', async () => {
  const { pool } = await import('../src/db.js');
  const api = await import('../src/services/nfeApi.js');
  const m = await import('../src/services/nfce.js');
  const orig = pool.query; let linha = { status: 'ERRO', documento_id: null };
  pool.query = async () => [[linha]];
  try {
    await assert.rejects(m.cupomPdf(1), /autorizada/);
    linha = { status: 'AUTORIZADA', documento_id: 'doc-1' };
    const origFetch = globalThis.fetch; let url = '';
    process.env.NFE_API_URL ??= 'http://api.local'; process.env.NFE_API_TOKEN ??= 'x';
    globalThis.fetch = async (u) => { url = String(u); return new Response(Buffer.from('%PDF-1.4'), { status: 200, headers: { 'content-type': 'application/pdf' } }); };
    try { const b = await m.cupomPdf(1); assert.match(url, /\/api\/nfe\/doc-1\/danfe\.pdf/); assert.equal(b.toString(), '%PDF-1.4'); } finally { globalThis.fetch = origFetch; }
  } finally { pool.query = orig; }
});

test('nfce: itens já em NFC-e autorizada não são emitidos de novo (409)', async () => {
  const { pool } = await import('../src/db.js');
  const m = await import('../src/services/nfce.js');
  const orig = pool.query;
  pool.query = async (sql) => {
    const q = String(sql);
    if (q.includes("from tb_nfce where id_status = ? and status = 'AUTORIZADA'")) return [[{ id: 9, numero: 5, serie: 1, itens: '[11,12]' }]];
    if (q.includes('from tb_status where id = ?')) return [[{ id: 1, id_unidade: 1, data: '2026-12-01' }]];
    if (q.includes('from tb_diaria d')) return [[{ id: 11, produto_codigo: '10.04', descricao: 'PAO', hora: '05:00', qtde: 10, preco: 1, cada: 1 }, { id: 13, produto_codigo: '10.05', descricao: 'X', hora: '05:00', qtde: 1, preco: 1, cada: 1 }]];
    if (q.includes('select valor from tb_config_app')) return [[{ valor: JSON.stringify({ ativo: true, csc_homologacao: 'A', id_csc_homologacao: '1' }) }]];
    if (q.startsWith('show columns')) return [[]];
    if (q.includes('tb_nfe_config')) return [[{ cnpj: '11222333000181', ie: '1', uf: 'SP' }]];
    return [[]];
  };
  try {
    const e = await m.itensEmitidos(1); assert.equal(e.get(11).numero, 5); assert.equal(e.has(13), false);
    process.env.NFE_API_URL ??= 'http://api.local'; process.env.NFE_API_TOKEN ??= 'x';
    await assert.rejects(m.emitirNfce({ idStatus: 1, ids: [11], pagamentos: [{ meio: '01', valor: 10 }] }), (err) => err.status === 409 && /AUTORIZADA/.test(err.message));
  } finally { pool.query = orig; }
});

test('nfce: dados do cupom lidos do XML autorizado', async () => {
  const { cupomDoXml } = await import('../src/services/nfce.js');
  const xml = `<?xml version="1.0"?><nfeProc><NFe><infNFe Id="NFe35261103707154000106650010000000011140569245" versao="4.00"><ide><serie>1</serie><nNF>1</nNF><dhEmi>2026-11-30T22:10:00-03:00</dhEmi><tpAmb>2</tpAmb></ide>
<emit><CNPJ>03707154000106</CNPJ><xNome>LEVPAO &amp; CIA</xNome><enderEmit><xLgr>AV CRUZEIRO</xLgr><nro>219</nro><xBairro>JD ROCHDALE</xBairro><xMun>OSASCO</xMun><UF>SP</UF></enderEmit><IE>123</IE></emit>
<dest><CPF>52998224725</CPF><xNome>NEIDE</xNome></dest>
<det nItem="1"><prod><cProd>10.04</cProd><xProd>PAO FRANCES</xProd><uCom>UN</uCom><qCom>235.0000</qCom><vUnCom>0.7225110000</vUnCom><vProd>169.79</vProd></prod></det>
<total><ICMSTot><vNF>169.79</vNF></ICMSTot></total><pag><detPag><tPag>01</tPag><vPag>169.79</vPag></detPag></pag><infAdic><infCpl>Volte sempre</infCpl></infAdic></infNFe>
<infNFeSupl><qrCode><![CDATA[https://www.homologacao.nfce.fazenda.sp.gov.br/qrcode?p=3526|2|2|1|ABC]]></qrCode><urlChave>https://www.nfce.fazenda.sp.gov.br/consulta</urlChave></infNFeSupl></NFe>
<protNFe><infProt><nProt>135260000000001</nProt><dhRecbto>2026-11-30T22:10:05-03:00</dhRecbto></infProt></protNFe></nfeProc>`;
  const d = cupomDoXml(xml);
  assert.equal(d.chave, '35261103707154000106650010000000011140569245'); assert.equal(d.emitente.nome, 'LEVPAO & CIA');
  assert.equal(d.emitente.endereco, 'AV CRUZEIRO, 219, JD ROCHDALE, OSASCO/SP'); assert.equal(d.numero, '1'); assert.equal(d.ambiente, 'homologacao');
  assert.deepEqual(d.itens[0], { codigo: '10.04', descricao: 'PAO FRANCES', qtde: 235, un: 'UN', unitario: 0.722511, total: 169.79 });
  assert.equal(d.total, 169.79); assert.equal(d.pagamentos[0].rotulo, 'Dinheiro'); assert.equal(d.consumidor.documento, '52998224725');
  assert.match(d.qrCode, /^https:\/\/www\.homologacao/); assert.equal(d.protocolo, '135260000000001'); assert.equal(d.informacoes, 'Volte sempre');
});

test('nfce: TRAVA TOTAL — programação com NFC-e autorizada bloqueia tudo; erro de leitura não bloqueia', async () => {
  const { pool } = await import('../src/db.js');
  const { exigeProgramacaoLivre, statusComNfce, nfcePorStatus } = await import('../src/services/nfceTrava.js');
  const orig = pool.query; let falha = false;
  pool.query = async (sql, p) => {
    const q = String(sql);
    if (q.includes("select id, serie, numero from tb_nfce where id_status = ? and status = 'AUTORIZADA'")) { if (falha) throw new Error('tabela inexistente'); return [p[0] === 3 ? [{ id: 9, numero: 5, serie: 1 }] : []]; }
    if (q.includes('select distinct id_status from tb_nfce')) return [[{ id_status: 3 }, { id_status: 8 }]];
    if (q.includes("select id_status, serie, numero from tb_nfce")) return [[{ id_status: 3, serie: 1, numero: 5 }, { id_status: 3, serie: 1, numero: 6 }]];
    return [[]];
  };
  try {
    await assert.rejects(exigeProgramacaoLivre(pool, 3, 'alterada'), (e) => e.status === 409 && /BLOQUEADA/.test(e.message) && /1\/5/.test(e.message));
    await exigeProgramacaoLivre(pool, 4, 'alterada'); // outra programação: livre
    falha = true; await exigeProgramacaoLivre(pool, 3, 'alterada'); // sem como confirmar: não bloqueia
    assert.deepEqual([...await statusComNfce({ data: '2026-12-01' })].sort(), [3, 8]);
    assert.deepEqual((await nfcePorStatus('2026-12-01')).get(3), ['1/5', '1/6']);
  } finally { pool.query = orig; }
});

test('nfce: cancelamento — só autorizada, justificativa 15–255, grava CANCELADA e libera a programação', async () => {
  const { pool } = await import('../src/db.js');
  const m = await import('../src/services/nfce.js');
  const orig = pool.query; const orig2 = globalThis.fetch; let linha = { id: 9, status: 'AUTORIZADA', documento_id: 'doc-1', serie: 1, numero: 5 }; const upd = []; let corpo = { homologado: true, protocoloEvento: '135260000000099' };
  process.env.NFE_API_URL ??= 'http://api.local'; process.env.NFE_API_TOKEN ??= 'x';
  pool.query = async (sql, p) => { const q = String(sql); if (q.startsWith('show columns')) return [[]]; if (q.includes('from tb_nfce where id = ?')) return [[linha]]; if (q.startsWith('update tb_nfce')) { upd.push([q, p]); return [{}]; } return [[]]; };
  let visto = '';
  globalThis.fetch = async (u, o) => { visto = `${o?.method} ${u} ${o?.body}`; return new Response(JSON.stringify(corpo), { status: 200, headers: { 'content-type': 'application/json' } }); };
  try {
    await assert.rejects(m.cancelarNfce(9, 'curta', 'ANA'), /15 a 255/);
    linha = { ...linha, status: 'ERRO' }; await assert.rejects(m.cancelarNfce(9, 'justificativa com mais de quinze', 'ANA'), /AUTORIZADA/);
    linha = { ...linha, status: 'AUTORIZADA' };
    const r = await m.cancelarNfce(9, 'Erro de digitação na quantidade', 'ANA');
    assert.equal(r.status, 'CANCELADA'); assert.match(visto, /POST .*\/api\/nfe\/doc-1\/cancelar/); assert.match(visto, /Erro de digitação/);
    assert.ok(upd.some(([q, p]) => /status = 'CANCELADA'/.test(q) && p.includes('Erro de digitação na quantidade')));
    corpo = { homologado: false, motivoRetorno: 'Rejeição 501: Pedido de Cancelamento intempestivo' };
    await assert.rejects(m.cancelarNfce(9, 'Erro de digitação na quantidade', 'ANA'), (e) => e.status === 422 && /intempestivo/.test(e.message));
  } finally { pool.query = orig; globalThis.fetch = orig2; }
});

test('redução de base do ICMS na NF-e: a de cálculo (61,11) vale; "Red. ICMS NF-e" só quando a de cálculo está vazia (pão francês = carga efetiva 7%)', () => {
  assert.equal(reducaoIcmsNfe({ red_b_c_icms: '61.11', red_aliq: '100' }), 61.11);
  assert.equal(reducaoIcmsNfe({ red_b_c_icms: 0, red_aliq: 100 }), 100);
  assert.equal(reducaoIcmsNfe({}), 0);
  const t = impostos(1044.42, { red_b_c_icms: '61.11', aliq_icms: '18' });
  assert.equal(Math.round(t.bIcms * 100) / 100, 406.17);
  assert.equal(Math.round(t.icms * 100) / 100, 73.11); // 7,0% de 1.044,42
});

test('fixa de produto especial: 1 dia antes; domingo/segunda 2º turno, terça a sábado 3º turno', async () => {
  const { producaoEspecialFixa } = await import('../src/rules.js');
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((d) => producaoEspecialFixa(d)), [
    { producao_dias: 1, producao_turno: 2 }, { producao_dias: 1, producao_turno: 2 },
    { producao_dias: 1, producao_turno: 3 }, { producao_dias: 1, producao_turno: 3 }, { producao_dias: 1, producao_turno: 3 }, { producao_dias: 1, producao_turno: 3 }, { producao_dias: 1, producao_turno: 3 }]);
});
