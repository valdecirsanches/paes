import test from 'node:test';
import assert from 'node:assert/strict';
import { calculaVenda, fechaPagamentos } from '../src/services/pdv.js';

test('PDV: venda sem desconto fecha com vProd = qtde × unitário de 3 casas', () => {
  const r = calculaVenda([{ codigo: '1', qtde: 3, preco: 2.5 }, { codigo: '2', qtde: 0.5, preco: 10 }]);
  assert.equal(r.subtotal, 12.5); assert.equal(r.total, 12.5); assert.equal(r.desconto, 0);
  for (const i of r.itens) assert.equal(i.valor, Math.round(i.qtde * i.preco * 100) / 100);
});
test('PDV: desconto do item e da venda (rateado) entram no unitário líquido e o total confere com os itens', () => {
  const r = calculaVenda([{ codigo: '1', qtde: 3, preco: 3.333 , desconto: 1 }, { codigo: '2', qtde: 2, preco: 7 }], 2.5);
  assert.equal(r.total, r.itens.reduce((s, i) => Math.round((s + i.valor) * 100) / 100, 0));
  assert.ok(r.total <= 9.999 + 14 - 3.5 + 0.02 && r.total >= 9.999 + 14 - 3.5 - 0.05, `total ${r.total}`);
  for (const i of r.itens) { assert.ok(Number.isInteger(Math.round(i.preco * 1000)) && Math.abs(i.preco * 1000 - Math.round(i.preco * 1000)) < 1e-9); }
});
test('PDV: desconto maior que o item/venda e quantidade inválida são recusados', () => {
  assert.throws(() => calculaVenda([{ codigo: '1', qtde: 1, preco: 5, desconto: 6 }]), /maior que o valor/);
  assert.throws(() => calculaVenda([{ codigo: '1', qtde: 1, preco: 5 }], 6), /maior que o total/);
  assert.throws(() => calculaVenda([{ codigo: '1', qtde: 0, preco: 5 }]), /Quantidade/);
  assert.throws(() => calculaVenda([]), /ao menos um item/);
});
test('PDV: pagamentos — troco só sai do dinheiro e o NFC-e recebe valores que fecham o total', () => {
  const a = fechaPagamentos([{ meio: '01', valor: 50 }], 37.9);
  assert.equal(a.troco, 12.1); assert.equal(a.pagamentos[0].valor, 37.9);
  const b = fechaPagamentos([{ meio: '04', valor: 20 }, { meio: '01', valor: 30 }], 40);
  assert.equal(b.troco, 10); assert.deepEqual(b.pagamentos.map((p) => [p.meio, p.valor]), [['04', 20], ['01', 20]]);
  assert.throws(() => fechaPagamentos([{ meio: '04', valor: 50 }], 40), /troco/);
  assert.throws(() => fechaPagamentos([{ meio: '01', valor: 10 }], 40), /Falta receber R\$ 30.00/);
});

test('PDV: venda no balcão com NFC-e desativada grava itens/pagamentos e conclui sem nota; sem caixa aberto é recusada', async () => {
  const { pool } = await import('../src/db.js');
  const { finalizaVenda } = await import('../src/services/pdv.js');
  const orig = pool.query; const gravados = []; let caixa = null;
  pool.query = async (sql, args) => {
    const s = String(sql);
    if (/^\s*(create|alter)|show columns/i.test(s)) return [[]];
    if (/from tb_pdv_caixa where operador/.test(s)) return [caixa ? [caixa] : []];
    if (/from tb_config_app/.test(s)) return [[]];
    if (/from tb_produtos p where p.id in/.test(s)) return [[{ id: 7, codigo: '7.1', descricao: 'PAO', preco: 12, divisor_basico: 4, ncm: '19052090', id_tributos: null }]];
    if (/insert into tb_pdv_venda/.test(s)) { gravados.push(args); return [{ insertId: 55 }]; }
    if (/update tb_pdv_venda/.test(s)) { gravados.push(['upd', s]); return [{}]; }
    return [[]];
  };
  try {
    await assert.rejects(finalizaVenda('ana', { itens: [{ id_produto: 7, qtde: 2 }], pagamentos: [{ meio: '01', valor: 10 }] }), /Abra o caixa/);
    caixa = { id: 3, operador: 'ana' };
    const r = await finalizaVenda('ana', { itens: [{ id_produto: 7, qtde: 2 }], pagamentos: [{ meio: '01', valor: 10 }] });
    assert.equal(r.total, 6); assert.equal(r.troco, 4); assert.equal(r.status, 'CONCLUIDA'); assert.equal(r.id, 55);
    assert.equal(gravados[0][5], 6); // total
  } finally { pool.query = orig; }
});

test('WhatsApp: número normalizado, requisições WAHA e Evolution e texto do recibo', async () => {
  const w = await import('../src/services/whatsapp.js');
  assert.equal(w.normalizaNumero('(11) 91234-5678'), '5511912345678'); assert.equal(w.normalizaNumero('+55 11 3333-4444'), '551133334444');
  assert.throws(() => w.normalizaNumero('123'), /inválido/);
  const { pool } = await import('../src/db.js'); const orig = pool.query; const f = globalThis.fetch; const chamadas = [];
  let cfg = { ativo: true, provedor: 'waha', url: 'http://wa:3000', apikey: 'k', sessao: 'Levpao' };
  pool.query = async (s) => (/from tb_config_app/.test(String(s)) ? [[{ valor: JSON.stringify(cfg) }]] : [[]]);
  globalThis.fetch = async (u, o) => { chamadas.push([u, o.method, o.headers, JSON.parse(o.body ?? 'null')]); return { status: 200, text: async () => '{"status":"WORKING"}' }; };
  try {
    await w.enviarTexto('11912345678', 'oi');
    assert.equal(chamadas[0][0], 'http://wa:3000/api/sendText'); assert.equal(chamadas[0][2]['X-Api-Key'], 'k'); assert.deepEqual(chamadas[0][3], { session: 'Levpao', chatId: '5511912345678@c.us', text: 'oi' });
    await w.enviarPdf('11912345678', Buffer.from('x'), 'a.pdf', 'cap'); assert.equal(chamadas[1][3].file.data, 'eA=='); assert.equal(chamadas[1][0], 'http://wa:3000/api/sendFile');
    assert.equal((await w.status()).estado, 'conectado');
    cfg = { ...cfg, provedor: 'evolution' };
    await w.enviarTexto('11912345678', 'oi'); assert.equal(chamadas.at(-1)[0], 'http://wa:3000/message/sendText/Levpao'); assert.equal(chamadas.at(-1)[2].apikey, 'k'); assert.deepEqual(chamadas.at(-1)[3], { number: '5511912345678', text: 'oi' });
    await w.enviarPdf('11912345678', Buffer.from('x'), 'a.pdf', 'c'); assert.equal(chamadas.at(-1)[3].mediatype, 'document');
    cfg = { ...cfg, ativo: false }; await assert.rejects(w.enviarTexto('11912345678', 'x'), /desativado/);
  } finally { pool.query = orig; globalThis.fetch = f; }
  const t = w.textoRecibo({ venda: { id: 9, total: 6, itens: [{ descricao: 'PAO', qtde: 2, valor: 6 }] }, cupom: null, final: 'Obrigado!' });
  assert.match(t, /2 × PAO — R\$ 6,00/); assert.match(t, /Total: R\$ 6,00/); assert.match(t, /Obrigado!/);
});

test('WhatsApp: reiniciar e trocar número chamam as rotas de cada provedor', async () => {
  const w = await import('../src/services/whatsapp.js');
  const { pool } = await import('../src/db.js'); const orig = pool.query; const f = globalThis.fetch; const ch = [];
  let cfg = { ativo: true, provedor: 'waha', url: 'http://wa:3000', apikey: 'k', sessao: 'Levpao' };
  pool.query = async (s) => (/from tb_config_app/.test(String(s)) ? [[{ valor: JSON.stringify(cfg) }]] : [[]]);
  globalThis.fetch = async (u, o) => { ch.push(`${o.method} ${u.replace('http://wa:3000', '')}`); return { status: 200, text: async () => (/auth\/qr|instance\/connect/.test(u) ? '{"mimetype":"image/png","data":"QQ==","base64":"QQ=="}' : '{"status":"SCAN_QR_CODE"}') }; };
  try {
    await w.reiniciar(); assert.ok(ch.includes('POST /api/sessions/Levpao/restart'));
    ch.length = 0; const tr = await w.trocarNumero(); assert.deepEqual(ch.slice(0, 2), ['POST /api/sessions/Levpao/logout', 'POST /api/sessions/Levpao/start']); assert.ok(tr.qr?.startsWith('data:image/png;base64,')); assert.equal(tr.estado, 'aguardando_qr');
    cfg = { ...cfg, provedor: 'evolution' }; ch.length = 0; await w.reiniciar(); assert.ok(ch.includes('PUT /instance/restart/Levpao'));
    ch.length = 0; const te = await w.trocarNumero(); assert.equal(ch[0], 'DELETE /instance/logout/Levpao'); assert.ok(ch.includes('GET /instance/connect/Levpao')); assert.ok(te.qr);
  } finally { pool.query = orig; globalThis.fetch = f; }
});

test('WhatsApp: cupom da NFC-e vai como imagem (WAHA sendImage; Evolution sendMedia image)', async () => {
  const w = await import('../src/services/whatsapp.js');
  const { pool } = await import('../src/db.js'); const orig = pool.query; const f = globalThis.fetch; const ch = [];
  let cfg = { ativo: true, provedor: 'waha', url: 'http://wa:3000', apikey: 'k', sessao: 'Levpao' };
  pool.query = async (s) => (/from tb_config_app/.test(String(s)) ? [[{ valor: JSON.stringify(cfg) }]] : [[]]);
  globalThis.fetch = async (u, o) => { ch.push([u, JSON.parse(o.body)]); return { status: 201, text: async () => '{}' }; };
  try {
    await w.enviarImagem('11912345678', Buffer.from('png'), 'c.png', 'legenda');
    assert.equal(ch[0][0], 'http://wa:3000/api/sendImage'); assert.equal(ch[0][1].file.mimetype, 'image/png'); assert.equal(ch[0][1].caption, 'legenda');
    cfg = { ...cfg, provedor: 'evolution' }; await w.enviarImagem('11912345678', Buffer.from('png'), 'c.png', 'l');
    assert.equal(ch[1][1].mediatype, 'image');
  } finally { pool.query = orig; globalThis.fetch = f; }
});

test('Consumidor: nome de venda anterior tem prioridade, CNPJ usa as bases públicas em paralelo e falhas explicam o motivo; CPF desconhecido não quebra', async () => {
  const { nomeDoDocumento } = await import('../src/services/consumidor.js');
  const { pool } = await import('../src/db.js'); const orig = pool.query; let achado = null;
  pool.query = async (s) => (/tb_pdv_venda/.test(String(s)) ? [[achado ? { consumidor: achado } : undefined]] : [[undefined]]);
  try {
    assert.equal((await nomeDoDocumento('123', async () => { throw new Error('x'); })).valido, false);
    const vistos = [];
    const f = async (u, o) => { vistos.push([u, o.headers['User-Agent']]); if (/brasilapi/.test(u)) return { ok: false, status: 429 }; if (/cnpj\.ws/.test(u)) return { ok: true, status: 200, json: async () => ({ razao_social: 'EMPRESA X LTDA', estabelecimento: { nome_fantasia: 'X', situacao_cadastral: 'Ativa' } }) }; return { ok: false, status: 500 }; };
    const r = await nomeDoDocumento('11222333000181', f);
    assert.equal(r.nome, 'EMPRESA X LTDA'); assert.equal(r.fonte, 'CNPJ.ws'); assert.equal(vistos.length, 6); assert.ok(vistos.every((v) => v[1]));
    achado = 'JOAO DA SILVA'; assert.equal((await nomeDoDocumento('11222333000181', f)).fonte, 'vendas anteriores'); achado = null;
    const off = await nomeDoDocumento('00000000000191', async () => { throw Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } }); });
    assert.equal(off.nome, ''); assert.equal(off.valido, true); assert.match(off.aviso, /sem acesso à internet\/DNS/); assert.equal(off.falhas.length, 6);
    const cpf = await nomeDoDocumento('52998224725', async () => { throw new Error('não deve chamar'); }); assert.equal(cpf.nome, ''); assert.match(cpf.aviso, /CPF/);
  } finally { pool.query = orig; }
});

test('NFC-e da programação: documento e nome vêm da unidade (ou do cliente) e só se o CPF/CNPJ for válido', async () => {
  const { consumidorDoStatus } = await import('../src/services/nfce.js');
  const { pool } = await import('../src/db.js'); const orig = pool.query; let linha;
  pool.query = async (s) => (/from tb_status s left join tb_unidades/.test(String(s)) ? [[linha]] : [[]]);
  try {
    linha = { u_cnpj: '11.222.333/0001-81', u_razao: 'ESCOLA A LTDA', u_nome: 'Escola A', c_cnpj: '', c_razao: '' };
    assert.deepEqual(await consumidorDoStatus(1), { documento: '11222333000181', nome: 'ESCOLA A LTDA', origem: 'unidade' });
    linha = { u_cnpj: '123', u_razao: 'X', u_nome: 'X', c_cnpj: '52998224725', c_razao: 'CLIENTE B' };
    assert.deepEqual(await consumidorDoStatus(1), { documento: '52998224725', nome: 'CLIENTE B', origem: 'cliente' });
    linha = { u_cnpj: '', u_razao: '', u_nome: 'Y', c_cnpj: '99999999999999', c_razao: 'Z' };
    const x = await consumidorDoStatus(1); assert.equal(x.documento, ''); assert.match(x.aviso, /inválido/);
    linha = { u_cnpj: '', u_razao: '', u_nome: 'Y', c_cnpj: '', c_razao: 'Z' }; assert.match((await consumidorDoStatus(1)).aviso, /não tem CPF\/CNPJ/);
  } finally { pool.query = orig; }
});

test('Relatório de NFC-e: consulta por período, CSV, PDF e ZIP de XMLs válido', async () => {
  const { relatorioNfce, csvRelatorio, pdfRelatorio, zipArquivos, crc32 } = await import('../src/services/nfceRelatorio.js');
  const { inflateRawSync } = await import('node:zlib');
  const { pool } = await import('../src/db.js'); const orig = pool.query; let sqlVisto = '';
  pool.query = async (s, a) => {
    if (/from tb_nfce n left join/.test(String(s))) { sqlVisto = `${s} ${a}`; return [[
      { id: 1, criado_em: '2026-12-01 10:00:00', serie: 1, numero: 5, ambiente: 'producao', status: 'AUTORIZADA', chave: '3512'.padEnd(44, '1'), protocolo: '1', cpf: '', total: '12.50', id_venda: 9, unidade: null },
      { id: 2, criado_em: '2026-12-01 11:00:00', serie: 1, numero: 6, ambiente: 'producao', status: 'CANCELADA', chave: '3512'.padEnd(44, '2'), protocolo: '2', cpf: '11222333000181', total: '7.50', id_status: 3, unidade: 'ESCOLA A', cancelamento_justificativa: 'erro de digitacao "x"' }]]; }
    return [[]];
  };
  try {
    await assert.rejects(relatorioNfce({ de: '2026-12-02', ate: '2026-12-01' }), /maior que a final/);
    const r = await relatorioNfce({ de: '2026-12-01', ate: '2026-12-31', ambiente: 'producao' });
    assert.match(sqlVisto, /n\.ambiente = \?/); assert.equal(r.resumo.autorizadas.qtd, 1); assert.equal(r.resumo.autorizadas.valor, 12.5); assert.equal(r.resumo.canceladas.valor, 7.5); assert.equal(r.resumo.liquido, 12.5);
    assert.equal(r.notas[0].origem, 'PDV — venda 9'); assert.equal(r.notas[1].origem, 'Programação — ESCOLA A');
    const csv = csvRelatorio(r).toString('utf8'); assert.match(csv, /^﻿"Data\/hora";/); assert.match(csv, /"12,50"/); assert.match(csv, /""x""/);
    const pdf = await pdfRelatorio(r, 'LEVPAO'); assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  } finally { pool.query = orig; }
  const xml = Buffer.from('<nfe>ação</nfe>'.repeat(50)); const zip = zipArquivos([{ nome: 'a-nfce.xml', conteudo: xml }, { nome: 'b-nfce.xml', conteudo: Buffer.from('x') }]);
  const eocd = zip.length - 22; assert.equal(zip.readUInt32LE(eocd), 0x06054b50); assert.equal(zip.readUInt16LE(eocd + 10), 2);
  const cd = zip.readUInt32LE(eocd + 16); assert.equal(zip.readUInt32LE(cd), 0x02014b50);
  const lo = zip.readUInt32LE(cd + 42); const csz = zip.readUInt32LE(cd + 20); const nl = zip.readUInt16LE(lo + 26);
  const dados = inflateRawSync(zip.subarray(lo + 30 + nl, lo + 30 + nl + csz)); assert.ok(dados.equals(xml)); assert.equal(zip.readUInt32LE(cd + 16), crc32(xml));
  assert.equal(crc32(Buffer.from('123456789')), 0xCBF43926);
});

test('WhatsApp: a imagem de abertura vai junto do texto (legenda) ou antes dele; sem imagem só o texto; arquivos não repetem a abertura', async () => {
  const w = await import('../src/services/whatsapp.js');
  const { pool } = await import('../src/db.js'); const orig = pool.query; const f = globalThis.fetch; const ch = []; let temImg = true;
  const cfg = { ativo: true, provedor: 'waha', url: 'http://wa:3000', apikey: 'k', sessao: 'Levpao' };
  pool.query = async (s) => { const t = String(s); if (/from tb_config_app/.test(t)) return [[{ valor: JSON.stringify(cfg) }]]; if (/from tb_whatsapp_imagem/.test(t)) return [[temImg ? { nome: 'logo.png', tipo: 'image/png', dados: Buffer.from('PNG'), bytes: 3 } : undefined]]; return [[]]; };
  globalThis.fetch = async (u) => { ch.push(u.replace('http://wa:3000', '')); return { status: 201, text: async () => '{}' }; };
  try {
    await w.enviarTexto('11912345678', 'oi'); assert.deepEqual(ch, ['/api/sendImage']); // imagem + texto grudado (legenda): 1 mensagem
    ch.length = 0; await w.enviarTexto('11912345678', 'x'.repeat(1200)); assert.deepEqual(ch, ['/api/sendImage', '/api/sendText']); // texto longo demais para legenda
    ch.length = 0; await w.enviarArquivo('11912345678', Buffer.from('x'), 'a.pdf', 'application/pdf', 'c'); assert.deepEqual(ch, ['/api/sendFile']);
    ch.length = 0; await w.enviarImagem('11912345678', Buffer.from('png'), 'c.png', 'leg'); assert.deepEqual(ch, ['/api/sendImage', '/api/sendImage']);
    ch.length = 0; await w.enviarImagem('11912345678', Buffer.from('png'), 'c.png', 'leg', { abertura: false }); assert.deepEqual(ch, ['/api/sendImage']);
    ch.length = 0; temImg = false; await w.enviarTexto('11912345678', 'oi'); assert.deepEqual(ch, ['/api/sendText']);
    await assert.rejects(w.gravaImagem(Buffer.from('nao e imagem'), 'x.png', 'image/png'), /não parece/);
    await assert.rejects(w.gravaImagem(Buffer.from([1, 2, 3]), 'x.gif', 'image/gif'), /PNG ou JPEG/);
  } finally { pool.query = orig; globalThis.fetch = f; }
});

test('acesso remoto: validação, senha e link', async () => {
  const a = await import('../src/services/acessoRemoto.js');
  assert.deepEqual(a.validaEntrada({}), { servidor: '', relay: '', chave: '' });
  assert.equal(a.validaEntrada({ servidor: 'https://rd.exemplo.com.br/', chave: 'A'.repeat(43) + '=' }).servidor, 'rd.exemplo.com.br');
  assert.throws(() => a.validaEntrada({ servidor: 'rd exemplo' }), /Servidor inválido/);
  assert.throws(() => a.validaEntrada({ servidor: 'rd.exemplo.com' }), /chave pública/);
  assert.throws(() => a.validaEntrada({ chave: 'curta' }), /Chave pública inválida/);
  assert.ok(a.geraSenha().length >= 16);
  assert.equal(a.link({ id: '123456789', senha: 'a b' }), 'rustdesk://connection/new/123456789?password=a%20b');
  assert.equal(a.link({ id: '', senha: 'x' }), '');
  assert.equal(JSON.stringify(a.publica({ senha: 'x', id: '1' })).includes('"senha"'), false);
});

test('item convertido já faturado: cobra só o pendente convertido pelo preço', async () => {
  const { qtdeCobrarComoPendente: q } = await import('../src/services/convertido.js');
  const l = { produto_preco: 13.57, produto_preco_cada: 33, conversao_produto_preco: 0.69, conversao_produto_preco_cada: 1 };
  assert.equal(q({ pendente: 65, ...l }), 39); // caso WEENER: 390 − 55 + 39 = 374 pães de leite na NFe
  assert.equal(q({ pendente: 0, ...l }), 0);
  assert.equal(q({ pendente: 10, ...l, conversao_produto_preco: 0 }), 0);
  assert.equal(q({ pendente: 10, ...l, produto_preco: 0 }), 0);
});

test('envio ao contador: agrupa em partes, zip e job com falha parcial', async () => {
  const ec = await import('../src/services/emailContador.js');
  const nota = (n, kb) => ({ id: n, info: { id: n, numero: n, serie: 1, chave: `C${n}`, emissao: '2026-11-03', cliente: 'A "B"', valor: 10.5, status: 'AUTORIZADA' }, arquivos: [{ nome: `XML/C${n}.xml`, conteudo: Buffer.alloc(kb * 1024, 'x') }] });
  const notas = [1, 2, 3, 4, 5].map((n) => nota(n, 400));
  const partes = ec.agrupaPartes(notas, 1000 * 1024); // 2 notas por parte (800 KB)
  assert.deepEqual(partes.map((p) => p.length), [2, 2, 1]);
  const m = ec.montaPartes(notas, { empresa: 'Padaria', periodo: '01/11/2026 a 30/11/2026', limite: 1000 * 1024 });
  assert.equal(m.length, 3); assert.match(m[0].assunto, /parte 1\/3/); assert.match(m[2].nome, /parte-03-de-03\.zip$/);
  assert.equal(m[0].zip.readUInt32LE(0), 0x04034b50); assert.ok(m[0].zip.includes(Buffer.from('relacao-notas.csv')));
  assert.match(m[0].mensagem, /NF-e 1 a 2/);
  assert.match(ec.csvRelacao([notas[0].info]), /"A ""B"""/);
  const enviadas = [];
  const job = ec.iniciaJob({ ids: [1, 2, 3, 4, 5, 6], limite: 1000 * 1024, concorrencia: 3,
    notaDe: async (id) => { if (id === 6) return { ignorar: 'NFe 6: PENDENTE' }; if (id === 5) throw new Error('API fora'); return nota(id, 400); },
    envia: async (p) => { if (p.indice === 2) throw new Error('SMTP recusou'); enviadas.push(p.indice); } });
  for (let i = 0; i < 100 && !job.concluido; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(job.concluido, true);
  assert.deepEqual(enviadas, [1]); assert.equal(job.enviadas, 1); assert.equal(job.partes, 2);
  assert.equal(job.ignoradas.length, 1); assert.equal(job.falhas.length, 2); // nota 5 + parte 2
  assert.equal(job.fase, 'concluido'); assert.equal(ec.estadoJob(job.id).id, job.id);
});

test('envio ao contador: cancelar antes de enviar não manda nada', async () => {
  const ec = await import('../src/services/emailContador.js');
  const enviadas = []; let job;
  job = ec.iniciaJob({ ids: [1, 2, 3], concorrencia: 1,
    notaDe: async (id) => { await new Promise((r) => setTimeout(r, 5)); if (id === 1) ec.cancelaJob(job.id); return { info: { id, numero: id }, arquivos: [{ nome: `XML/${id}.xml`, conteudo: Buffer.from('x') }] }; },
    envia: async (p) => { enviadas.push(p.indice); } });
  for (let i = 0; i < 100 && !job.concluido; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(job.fase, 'cancelado'); assert.deepEqual(enviadas, []); assert.equal(job.concluido, true);
  assert.equal(ec.cancelaJob('nao-existe'), null);
});
