import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import * as XLSX from 'xlsx';
import { pool, tx } from '../db.js';
import { AppError, invalid, notFound } from '../errors.js';
import { idValido } from '../services/campos.js';
import { fator, garanteTabela, indiceValido, reajustado } from '../services/reajuste.js';

// Outros › Reajuste tabela de preços (u_reajuste): preços por cliente (tb_produtos.id_cliente), reajuste em % com registro.
const router = Router();
const quem = (req) => String(req.user?.usuario ?? '').slice(0, 60);
const SQL_TAB = 'select id, codigo, descricao, preco, divisor_basico, un from tb_produtos where id_cliente = ? order by descricao';

// Clientes INATIVOS não aparecem e não podem ter a tabela reajustada/cancelada (tb_clientes.ativo = 'INATIVO')
const SQL_CLI_ATIVO = "coalesce(ativo, 'ATIVO') <> 'INATIVO'";
router.get('/clientes', async (_req, res) => {
  const [rows] = await pool.query(`select id, codigo, razao_social from tb_clientes where ${SQL_CLI_ATIVO} order by razao_social`);
  res.json(rows);
});

async function tabela(id, indice) {
  const [[cli]] = await pool.query('select id, codigo, razao_social from tb_clientes where id = ?', [id]);
  if (!cli) throw notFound('Cliente');
  const [produtos] = await pool.query(SQL_TAB, [id]);
  return { cliente: cli, produtos: produtos.map((p) => ({ ...p, preco_reajustado: indice ? reajustado(p.preco, indice) : undefined })) };
}

// ?indice= (opcional): devolve também preco_reajustado (prévia, sem gravar) e o último reajuste ainda não desfeito
router.get('/clientes/:id/tabela', async (req, res) => {
  const id = idValido(req.params.id, 'Cliente');
  const indice = req.query.indice !== undefined && req.query.indice !== '' ? indiceValido(req.query.indice) : null;
  const t = await tabela(id, indice);
  let ultimo = null;
  try {
    await garanteTabela(pool);
    const [[u]] = await pool.query('select lote, indice, usuario, criado_em, count(*) itens from tb_reajuste_precos where id_cliente = ? and desfeito_em is null group by lote, indice, usuario, criado_em order by criado_em desc limit 1', [id]);
    ultimo = u ?? null;
  } catch { /* sem a tabela de registro (banco só leitura): a tela segue sem o aviso */ }
  res.json({ ...t, ultimo });
});

// Excel da tabela mostrada (como o Exportar do sistema antigo); ?indice= inclui a coluna de preço reajustado
router.get('/clientes/:id/exportar', async (req, res) => {
  const id = idValido(req.params.id, 'Cliente');
  const indice = req.query.indice ? indiceValido(req.query.indice) : null;
  const { cliente, produtos } = await tabela(id, indice);
  const cab = ['Código', 'Descrição do produto', 'Preço', ...(indice ? [`Preço reajustado (${indice}%)`] : []), 'Cada', 'UN'];
  const dados = produtos.map((p) => [p.codigo, p.descricao, Number(p.preco ?? 0), ...(indice ? [Math.round(p.preco_reajustado * 10000) / 10000] : []), p.divisor_basico, p.un]);
  const ws = XLSX.utils.aoa_to_sheet([cab, ...dados]);
  ws['!cols'] = [{ wch: 10 }, { wch: 52 }, { wch: 12 }, ...(indice ? [{ wch: 20 }] : []), { wch: 8 }, { wch: 6 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Tabela de preços');
  const nome = `${String(cliente.razao_social).replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'cliente'}_${new Date().toISOString().slice(0, 10).replace(/-/g, '_')}.xlsx`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
  res.send(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
});

// Aplica o índice a TODOS os produtos do cliente (irreversível no antigo; aqui fica registrado e pode ser cancelado)
router.post('/clientes/:id/aplicar', async (req, res) => {
  const id = idValido(req.params.id, 'Cliente');
  const indice = indiceValido(req.body?.indice);
  await garanteTabela(pool);
  const r = await tx(async (c) => {
    const [[cli]] = await c.query(`select id from tb_clientes where id = ? and ${SQL_CLI_ATIVO}`, [id]);
    if (!cli) throw invalid('Cliente inexistente ou inativo: o reajuste só vale para clientes ativos.');
    const [antes] = await c.query('select id, preco from tb_produtos where id_cliente = ? for update', [id]);
    if (!antes.length) throw invalid('Este cliente não tem produtos na tabela de preços.');
    await c.query('update tb_produtos set preco = preco * (1 + cast(? as decimal(12,6)) / 100) where id_cliente = ?', [String(indice), id]);
    const [depois] = await c.query('select id, preco from tb_produtos where id_cliente = ?', [id]);
    const novo = new Map(depois.map((d) => [d.id, d.preco]));
    const lote = randomUUID(); const usu = quem(req);
    await c.query('insert into tb_reajuste_precos (lote, id_cliente, id_produto, indice, preco_antes, preco_depois, usuario) values ?',
      [antes.map((a) => [lote, id, a.id, indice, Number(a.preco ?? 0), Number(novo.get(a.id) ?? 0), usu])]);
    return { lote, itens: antes.length };
  });
  res.json({ ok: true, indice, fator: fator(indice), ...r });
});

// Cancela o último reajuste ainda não desfeito do cliente: devolve o preço anterior exato (só dos produtos cujo preço não mudou depois).
// Sem registro (reajuste feito no sistema antigo): { indice, forcar: true } divide os preços por (1 + índice/100).
router.post('/clientes/:id/cancelar', async (req, res) => {
  const id = idValido(req.params.id, 'Cliente');
  await garanteTabela(pool);
  const out = await tx(async (c) => {
    const [[cli]] = await c.query(`select id from tb_clientes where id = ? and ${SQL_CLI_ATIVO}`, [id]);
    if (!cli) throw invalid('Cliente inexistente ou inativo: o cancelamento só vale para clientes ativos.');
    const [[ult]] = await c.query('select lote, indice from tb_reajuste_precos where id_cliente = ? and desfeito_em is null order by id desc limit 1', [id]);
    if (ult) {
      const [[tot]] = await c.query('select count(*) n from tb_reajuste_precos where lote = ?', [ult.lote]);
      const [r] = await c.query('update tb_produtos p join tb_reajuste_precos l on l.id_produto = p.id and l.lote = ? set p.preco = l.preco_antes where p.id_cliente = ? and p.preco = l.preco_depois', [ult.lote, id]);
      await c.query('update tb_reajuste_precos set desfeito_em = now() where lote = ?', [ult.lote]);
      return { modo: 'registro', indice: Number(ult.indice), restaurados: r.affectedRows, ignorados: tot.n - r.affectedRows };
    }
    if (req.body?.forcar !== true) throw new AppError(409, 'Não há reajuste registrado por este sistema para este cliente (pode ter sido feito no sistema antigo). Para desfazer, informe o índice que foi aplicado: os preços serão divididos por ele.', { code: 'SEM_REGISTRO' });
    const indice = indiceValido(req.body?.indice);
    const [r] = await c.query('update tb_produtos set preco = preco / (1 + cast(? as decimal(12,6)) / 100) where id_cliente = ?', [String(indice), id]);
    return { modo: 'indice', indice, restaurados: r.affectedRows, ignorados: 0 };
  });
  res.json({ ok: true, ...out });
});

export default router;
