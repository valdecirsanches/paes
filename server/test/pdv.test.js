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
