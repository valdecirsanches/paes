import { pool } from '../db.js';
import { AppError, invalid } from '../errors.js';
import { SQL_ATIVO } from './produtosAtivo.js';
import * as nf from './nfce.js';

/**
 * PDV "Cupom Fiscal" — venda de balcão no modelo do app Facil (loja física): caixa (abrir/sangria/suprimento/fechar),
 * venda com desconto, vendedor, CPF/CNPJ, vários pagamentos e NFC-e pelo mesmo motor da Programação diária.
 */
const r2 = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;
const q3 = (v) => Math.round((Number(v) + Number.EPSILON) * 1000) / 1000;
const dig = (v) => String(v ?? '').replace(/\D/g, '');

let pronta = null;
export const garante = () => (pronta ??= (async () => {
  await pool.query(`create table if not exists tb_pdv_caixa (id int auto_increment primary key, operador varchar(60) null, aberto_em datetime null, valor_abertura decimal(12,2) null,
    fechado_em datetime null, contado decimal(12,2) null, esperado decimal(12,2) null, diferenca decimal(12,2) null, observacao varchar(255) null, key (operador, fechado_em)) engine=InnoDB`);
  await pool.query(`create table if not exists tb_pdv_mov (id int auto_increment primary key, id_caixa int not null, tipo varchar(12) null, valor decimal(12,2) null, motivo varchar(255) null,
    usuario varchar(60) null, criado_em datetime null, key (id_caixa)) engine=InnoDB`);
  await pool.query(`create table if not exists tb_pdv_venda (id int auto_increment primary key, id_caixa int not null, status varchar(20) null, itens text null, subtotal decimal(12,2) null,
    desconto decimal(12,2) null, total decimal(12,2) null, recebido decimal(12,2) null, troco decimal(12,2) null, cpf varchar(14) null, consumidor varchar(120) null, id_vendedor int null,
    vendedor varchar(80) null, pagamentos text null, id_nfce int null, nfce_erro text null, usuario varchar(60) null, criado_em datetime null, cancelada_em datetime null,
    cancelada_por varchar(60) null, cancelamento_motivo varchar(255) null, key (id_caixa), key (criado_em)) engine=InnoDB`);
})().catch((e) => { pronta = null; throw e; }));

/**
 * Totais da venda como a NFC-e vai registrar: vProd = arred(qCom × vUnCom) com vUnCom de 3 casas (SEFAZ 629).
 * O desconto do item e o da venda (rateado proporcionalmente) entram no unitário líquido, como no Facil.
 * itens: [{ qtde, preco (unitário), desconto (R$ do item) }]; descontoVenda em R$.
 */
export function calculaVenda(itens, descontoVenda = 0) {
  if (!itens?.length) throw invalid('Adicione ao menos um item.');
  const base = itens.map((i) => {
    const qtde = q3(i.qtde); const u0 = nf.unit3(i.preco, 1);
    if (!(qtde > 0)) throw invalid(`Quantidade inválida no item ${i.codigo ?? ''}.`);
    if (!(u0 > 0)) throw invalid(`O produto ${i.codigo ?? ''} está sem preço.`);
    const bruto = r2(qtde * u0); const d = r2(Math.max(0, Number(i.desconto) || 0));
    if (d > bruto) throw invalid(`O desconto do item ${i.codigo ?? ''} (R$ ${d.toFixed(2)}) é maior que o valor dele (R$ ${bruto.toFixed(2)}).`);
    return { ...i, qtde, preco_tabela: u0, bruto, desconto_item: d, liq: r2(bruto - d) };
  });
  const somaLiq = r2(base.reduce((s, i) => s + i.liq, 0));
  const dv = r2(Math.max(0, Number(descontoVenda) || 0));
  if (dv > somaLiq) throw invalid(`O desconto da venda (R$ ${dv.toFixed(2)}) é maior que o total (R$ ${somaLiq.toFixed(2)}).`);
  let resta = dv;
  const itensCalc = base.map((i, k) => {
    const rat = k === base.length - 1 ? resta : Math.min(resta, r2(dv * i.liq / (somaLiq || 1)));
    resta = r2(resta - rat);
    const liquido = r2(i.liq - rat);
    if (!(liquido > 0)) throw invalid(`Com os descontos o item ${i.codigo ?? ''} ficaria sem valor.`);
    const unit = nf.unit3(liquido / i.qtde, 1);
    return { ...i, desconto_venda: rat, preco: unit, cada: 1, valor: r2(i.qtde * unit) };
  });
  const subtotal = r2(base.reduce((s, i) => s + i.bruto, 0));
  const total = r2(itensCalc.reduce((s, i) => s + i.valor, 0));
  return { itens: itensCalc, subtotal, desconto: r2(subtotal - total), total };
}

/** Confere o recebido: o excesso só pode estar no dinheiro (vira troco). Devolve pagamentos que fecham o total e o troco. */
export function fechaPagamentos(lista, total) {
  const pg = (Array.isArray(lista) ? lista : []).map((p) => ({ ...p, meio: String(p.meio || '01').padStart(2, '0'), valor: r2(p.valor) })).filter((p) => p.valor > 0);
  if (!pg.length) throw invalid('Informe a forma de pagamento.');
  const recebido = r2(pg.reduce((s, p) => s + p.valor, 0));
  if (recebido < total) throw invalid(`Falta receber R$ ${r2(total - recebido).toFixed(2)}.`);
  let troco = r2(recebido - total);
  if (troco > 0) {
    const din = pg.filter((p) => p.meio === '01');
    if (r2(din.reduce((s, p) => s + p.valor, 0)) < troco) throw invalid('Só é possível dar troco quando há pagamento em dinheiro suficiente.');
    for (const p of din.reverse()) { const t = Math.min(troco, p.valor); p.valor = r2(p.valor - t); troco = r2(troco - t); if (!troco) break; }
  }
  return { pagamentos: pg.filter((p) => p.valor > 0), recebido, troco: r2(recebido - total) };
}

export async function caixaAberto(operador) {
  await garante();
  const [[c]] = await pool.query('select * from tb_pdv_caixa where operador = ? and fechado_em is null order by id desc limit 1', [operador]);
  return c ?? null;
}

/** Resumo do caixa: dinheiro esperado = abertura + vendas em dinheiro (líquidas de troco) + suprimentos − sangrias. */
export async function resumoCaixa(id) {
  await garante();
  const [[c]] = await pool.query('select * from tb_pdv_caixa where id = ?', [id]);
  if (!c) throw new AppError(404, 'Caixa não encontrado.');
  const [vendas] = await pool.query("select id, status, total, pagamentos, id_nfce from tb_pdv_venda where id_caixa = ?", [id]);
  const [movs] = await pool.query('select * from tb_pdv_mov where id_caixa = ? order by id', [id]);
  const porForma = {}; let totalVendas = 0; let qtd = 0; let canceladas = 0; let semNfce = 0;
  for (const v of vendas) {
    if (v.status === 'CANCELADA') { canceladas += 1; continue; }
    qtd += 1; totalVendas = r2(totalVendas + Number(v.total));
    if (v.status === 'SEM_NFCE') semNfce += 1;
    let pg = []; try { pg = JSON.parse(v.pagamentos || '[]'); } catch { pg = []; }
    for (const p of pg) porForma[p.meio] = r2((porForma[p.meio] ?? 0) + Number(p.valor));
  }
  const sum = (t) => r2(movs.filter((m) => m.tipo === t).reduce((s, m) => s + Number(m.valor), 0));
  const suprimentos = sum('suprimento'); const sangrias = sum('sangria');
  const esperado = r2(Number(c.valor_abertura) + (porForma['01'] ?? 0) + suprimentos - sangrias);
  return { caixa: c, movimentos: movs, vendas: qtd, canceladas, sem_nfce: semNfce, total_vendas: totalVendas, por_forma: porForma, suprimentos, sangrias, esperado_dinheiro: esperado };
}

export async function abrirCaixa(operador, valor) {
  if (await caixaAberto(operador)) throw new AppError(409, 'Você já tem um caixa aberto.');
  const v = r2(valor); if (!(v >= 0)) throw invalid('Valor de abertura inválido.');
  const [r] = await pool.query('insert into tb_pdv_caixa (operador, aberto_em, valor_abertura) values (?, now(), ?)', [operador, v]);
  return r.insertId;
}

export async function movimento(operador, tipo, valor, motivo) {
  const c = await caixaAberto(operador); if (!c) throw new AppError(409, 'Abra o caixa primeiro.');
  if (!['sangria', 'suprimento'].includes(tipo)) throw invalid('Tipo de movimento inválido.');
  const v = r2(valor); if (!(v > 0)) throw invalid('Informe um valor maior que zero.');
  if (tipo === 'sangria') { const r = await resumoCaixa(c.id); if (v > r.esperado_dinheiro) throw invalid(`Sangria maior que o dinheiro no caixa (R$ ${r.esperado_dinheiro.toFixed(2)}).`); }
  await pool.query('insert into tb_pdv_mov (id_caixa, tipo, valor, motivo, usuario, criado_em) values (?,?,?,?,?, now())', [c.id, tipo, v, String(motivo ?? '').slice(0, 255), operador]);
  return resumoCaixa(c.id);
}

export async function fecharCaixa(operador, contado, observacao) {
  const c = await caixaAberto(operador); if (!c) throw new AppError(409, 'Não há caixa aberto.');
  const [[pend]] = await pool.query("select count(*) as n from tb_pdv_venda where id_caixa = ? and status = 'SEM_NFCE'", [c.id]);
  if (Number(pend.n)) throw new AppError(409, `Há ${pend.n} venda(s) sem NFC-e neste caixa. Emita ou cancele antes de fechar.`);
  const r = await resumoCaixa(c.id); const cont = r2(contado);
  if (!(cont >= 0)) throw invalid('Informe o dinheiro contado na gaveta.');
  await pool.query('update tb_pdv_caixa set fechado_em = now(), contado = ?, esperado = ?, diferenca = ?, observacao = ? where id = ?', [cont, r.esperado_dinheiro, r2(cont - r.esperado_dinheiro), String(observacao ?? '').slice(0, 255), c.id]);
  return resumoCaixa(c.id);
}

/** Produtos para o balcão: código exato (ou leitura de código) vem primeiro; senão palavras da descrição. */
export async function buscaProdutos(q) {
  const t = String(q ?? '').trim();
  if (!t) return [];
  const palavras = t.split(/\s+/).filter(Boolean).slice(0, 5);
  const [rows] = await pool.query(
    `select p.id, p.codigo, p.descricao, p.un, p.preco, p.divisor_basico, p.ncm, p.id_tributos, (p.codigo = ?) as exato
       from tb_produtos p where ${SQL_ATIVO} and p.preco > 0 and (p.codigo = ? or ${palavras.map(() => 'p.descricao like ?').join(' and ')})
      order by exato desc, p.descricao limit 40`, [t, t, ...palavras.map((w) => `%${w}%`)]);
  return rows.map((p) => ({ id: p.id, codigo: p.codigo, descricao: p.descricao, un: p.un || 'UN', preco: nf.unit3(p.preco, p.divisor_basico), exato: !!p.exato, sem_ncm: !(dig(p.ncm).length === 8 || p.id_tributos) }));
}

const publicaVenda = (v) => ({ ...v, itens: JSON.parse(v.itens || '[]'), pagamentos: JSON.parse(v.pagamentos || '[]') });

/** Itens para a NFC-e: produtos do cadastro; o preço é o do cadastro, salvo preço unitário alterado pelo operador (tecla F5), que vale como informado. */
async function itensDoCadastro(itensReq) {
  if (!Array.isArray(itensReq) || !itensReq.length) throw invalid('Adicione ao menos um item.');
  const ids = [...new Set(itensReq.map((i) => Number(i.id_produto)))].filter(Boolean);
  const [prods] = ids.length ? await pool.query(`select p.id, p.codigo, p.descricao, p.preco, p.divisor_basico, p.ncm, p.id_tributos from tb_produtos p where p.id in (?)`, [ids]) : [[]];
  const m = new Map(prods.map((p) => [p.id, p]));
  return itensReq.map((i) => {
    const p = m.get(Number(i.id_produto)); if (!p) throw invalid('Produto não encontrado no cadastro.');
    return { id: p.id, id_produto: p.id, produto_codigo: p.codigo, codigo: p.codigo, descricao: p.descricao, ncm: p.ncm, id_tributos: p.id_tributos, qtde: i.qtde, preco: Number(i.preco) > 0 ? nf.unit3(i.preco, 1) : nf.unit3(p.preco, p.divisor_basico), desconto: i.desconto };
  });
}

async function emiteDaVenda(id, v, cfgAtivo, usuario) {
  if (!cfgAtivo) { await pool.query("update tb_pdv_venda set status = 'CONCLUIDA' where id = ?", [id]); return { status: 'CONCLUIDA', nfce: null }; }
  try {
    const r = await nf.emitirNfceVenda({ idVenda: id, lista: v.itens, cpf: v.cpf, nome: v.consumidor, pagamentos: v.pagamentos, usuario });
    await pool.query("update tb_pdv_venda set status = 'CONCLUIDA', id_nfce = ?, nfce_erro = null where id = ?", [r.id, id]);
    return { status: 'CONCLUIDA', nfce: r };
  } catch (e) {
    await pool.query("update tb_pdv_venda set status = 'SEM_NFCE', nfce_erro = ? where id = ?", [String(e.message).slice(0, 1500), id]);
    return { status: 'SEM_NFCE', erro: e.message };
  }
}

export async function finalizaVenda(operador, b) {
  const c = await caixaAberto(operador); if (!c) throw new AppError(409, 'Abra o caixa antes de vender.');
  const cfg = await nf.getConfig();
  const calc = calculaVenda(await itensDoCadastro(b.itens), b.desconto_venda);
  const { pagamentos, recebido, troco } = fechaPagamentos(b.pagamentos, calc.total);
  const cpf = dig(b.cpf);
  if (cpf && !nf.cpfCnpjValido(cpf)) throw invalid('CPF/CNPJ do consumidor inválido.');
  if (cfg.valor_exige_documento > 0 && calc.total >= cfg.valor_exige_documento && !cpf) throw invalid(`Venda a partir de R$ ${Number(cfg.valor_exige_documento).toFixed(2)} exige CPF/CNPJ do consumidor.`);
  let vend = null;
  if (b.id_vendedor) { const [[f]] = await pool.query('select id, nome, apelido from tb_funcionarios where id = ?', [Number(b.id_vendedor)]); vend = f ?? null; }
  const [r] = await pool.query(
    `insert into tb_pdv_venda (id_caixa, status, itens, subtotal, desconto, total, recebido, troco, cpf, consumidor, id_vendedor, vendedor, pagamentos, usuario, criado_em) values (?,?,?,?,?,?,?,?,?,?,?,?,?,?, now())`,
    [c.id, 'PENDENTE', JSON.stringify(calc.itens), calc.subtotal, calc.desconto, calc.total, recebido, troco, cpf || null, String(b.consumidor ?? '').slice(0, 120) || null, vend?.id ?? null, vend ? (vend.apelido || vend.nome) : null, JSON.stringify(pagamentos), operador]);
  const id = r.insertId;
  const res = await emiteDaVenda(id, { itens: calc.itens, cpf, consumidor: b.consumidor, pagamentos }, cfg.ativo, operador);
  return { id, total: calc.total, troco, recebido, ...res };
}

export async function reemiteVenda(operador, id) {
  const [[v]] = await pool.query('select * from tb_pdv_venda where id = ?', [id]);
  if (!v) throw new AppError(404, 'Venda não encontrada.');
  if (v.status !== 'SEM_NFCE') throw invalid('Esta venda não está aguardando NFC-e.');
  const x = publicaVenda(v);
  const res = await emiteDaVenda(id, { itens: x.itens, cpf: v.cpf, consumidor: v.consumidor, pagamentos: x.pagamentos }, true, operador);
  return { id, ...res };
}

export async function cancelaVenda(operador, id, motivo) {
  const [[v]] = await pool.query('select * from tb_pdv_venda where id = ?', [id]);
  if (!v) throw new AppError(404, 'Venda não encontrada.');
  if (v.status === 'CANCELADA') throw invalid('Venda já cancelada.');
  const m = String(motivo ?? '').trim();
  if (v.id_nfce) await nf.cancelarNfce(v.id_nfce, m, operador); // exige 15–255 caracteres e a SEFAZ aceitar
  else if (m.length < 5) throw invalid('Informe o motivo do cancelamento.');
  await pool.query("update tb_pdv_venda set status = 'CANCELADA', cancelada_em = now(), cancelada_por = ?, cancelamento_motivo = ? where id = ?", [operador, m.slice(0, 255), id]);
  return { id, status: 'CANCELADA' };
}

export async function listaVendas({ de, ate, caixa }) {
  await garante();
  const onde = []; const a = [];
  if (/^\d{4}-\d{2}-\d{2}$/.test(de ?? '')) { onde.push('date(v.criado_em) >= ?'); a.push(de); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(ate ?? '')) { onde.push('date(v.criado_em) <= ?'); a.push(ate); }
  if (Number(caixa)) { onde.push('v.id_caixa = ?'); a.push(Number(caixa)); }
  const [rows] = await pool.query(
    `select v.id, v.id_caixa, v.status, v.subtotal, v.desconto, v.total, v.troco, v.cpf, v.vendedor, v.pagamentos, v.id_nfce, v.nfce_erro, v.usuario, v.criado_em, n.numero as nfce_numero, n.serie as nfce_serie, n.status as nfce_status
       from tb_pdv_venda v left join tb_nfce n on n.id = v.id_nfce ${onde.length ? `where ${onde.join(' and ')}` : ''} order by v.id desc limit 500`, a);
  return rows.map((v) => ({ ...v, pagamentos: JSON.parse(v.pagamentos || '[]') }));
}

export async function detalheVenda(id) {
  await garante();
  const [[v]] = await pool.query('select * from tb_pdv_venda where id = ?', [id]);
  if (!v) throw new AppError(404, 'Venda não encontrada.');
  return publicaVenda(v);
}

export async function listaCaixas({ de, ate }) {
  await garante();
  const onde = []; const a = [];
  if (/^\d{4}-\d{2}-\d{2}$/.test(de ?? '')) { onde.push('date(aberto_em) >= ?'); a.push(de); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(ate ?? '')) { onde.push('date(aberto_em) <= ?'); a.push(ate); }
  const [rows] = await pool.query(`select * from tb_pdv_caixa ${onde.length ? `where ${onde.join(' and ')}` : ''} order by id desc limit 200`, a);
  return rows;
}

export async function relatorio({ de, ate }) {
  const vendas = (await listaVendas({ de, ate })).filter((v) => v.status !== 'CANCELADA');
  const porForma = {}; const porVendedor = {}; let total = 0; let desconto = 0;
  for (const v of vendas) {
    total = r2(total + Number(v.total)); desconto = r2(desconto + Number(v.desconto));
    for (const p of v.pagamentos) porForma[p.meio] = r2((porForma[p.meio] ?? 0) + Number(p.valor));
    const k = v.vendedor || '(sem vendedor)'; porVendedor[k] = r2((porVendedor[k] ?? 0) + Number(v.total));
  }
  return { vendas: vendas.length, total, desconto, ticket_medio: vendas.length ? r2(total / vendas.length) : 0, por_forma: porForma, por_vendedor: porVendedor };
}
