import { Router } from 'express';
import { pool, tx } from '../db.js';
import { AppError, invalid } from '../errors.js';
import { STATUS, isIsoDate } from '../rules.js';
import { atualizaStatus, getStatus } from '../services/status.js';
import { ativarFixaDaUnidade } from '../services/diaria.js';
import { logDiaria } from '../services/log.js';
import { idsComNfce, nfcePorStatus } from '../services/nfceTrava.js';

const router = Router();

// Filtro "Apresentação" da tela. Lista fechada: nunca concatenar texto do cliente no SQL.
const FILTROS = {
  normal: 'ps.status = 1',
  alt_canc: 'ps.status in (2, 3)',
  normal_alt: 'ps.status in (1, 2)',
  canc: 'ps.status = 3',
  nada: 'ps.status = 0',
  todas: '1 = 1',
};
const exigeData = (data) => {
  if (!isIsoDate(data)) throw invalid('Informe a data no formato AAAA-MM-DD.');
};

// Lista de clientes/unidades do dia (tbprs)
router.get('/', async (req, res) => {
  const { data, filtro = 'todas', ordem = 'nome' } = req.query;
  exigeData(data);
  if (!FILTROS[filtro]) throw invalid('Filtro inválido.');
  if (!['nome', 'entrega'].includes(ordem)) throw invalid('Ordem inválida (nome ou entrega).');
  const [rows] = await pool.query(
    `select distinct ps.id, ps.data, ps.id_cliente, ps.id_unidade, ps.status, ps.id_comanda,
            u.nome, u.verificar_pasta, u.imprimir_toda_programacao,
            u.endereco, u.numero as endereco_numero, u.complemento, u.bairro, u.cidade, u.uf, u.cep,
            c.razao_social as cliente_nome,
            (select min(d.hora) from tb_diaria d where d.id_status = ps.id and coalesce(d.cancelado, 'False') <> 'True' and d.hora is not null) as primeira_entrega,
            concat(u.nome, ' ', c.id, '/', u.id,
                   if(u.telefone is null, '', concat('    ***     ', u.telefone)),
                   if(u.contato is null, '', concat('  ** ', u.contato))) as unidade_nome
       from tb_status ps
       left join tb_unidades u on u.id = ps.id_unidade
       left join tb_clientes c on c.id = ps.id_cliente
      where ps.data = ? and u.id is not null and ${FILTROS[filtro]}
      order by ${ordem === 'entrega' ? 'primeira_entrega is null, primeira_entrega, u.nome' : 'u.nome'}`, [data]);
  const nf = await nfcePorStatus(data);
  res.json(rows.map((r) => ({ ...r, status_descricao: STATUS[r.status] ?? 'NADA', ...(nf.has(Number(r.id)) ? { nfce_emitidas: nf.get(Number(r.id)) } : {}) })));
});

// Empresas que NÃO aparecem na lista do dia e o motivo (a lista só mostra quem tem registro de status na data e unidade ativa)
router.get('/ausentes', async (req, res) => {
  const { data } = req.query;
  exigeData(data);
  const [rows] = await pool.query(
    `select u.id as id_unidade, u.nome as unidade_nome, u.id_cliente, c.razao_social as cliente_nome, c.ativo as cliente_ativo, c.programacao_ativo,
            u.ativo as unidade_ativa, (select count(*) from tb_status s where s.data = ? and s.id_unidade = u.id) as tem_status
       from tb_unidades u left join tb_clientes c on c.id = u.id_cliente
      where u.ativo = 'True' and not exists (select 1 from tb_status s where s.data = ? and s.id_unidade = u.id)
      order by c.razao_social, u.nome`, [data, data]);
  const motivo = (r) => (r.cliente_nome == null ? 'Unidade sem cliente válido'
    : String(r.programacao_ativo) !== 'True' ? 'Cliente com "programação ativa" desligada (Cadastro de Clientes › Dados do cliente)'
      : r.cliente_ativo !== 'ATIVO' ? 'Cliente INATIVO'
        : 'Movimento do dia ainda não ativado para esta unidade');
  // Registros que EXISTEM na data mas a lista do dia esconde (unidade inativa/inexistente): é o que faz uma empresa "sumir" mesmo com movimento ativado
  const [ocultos] = await pool.query(
    `select ps.id, ps.id_unidade, ps.id_cliente, ps.status, u.nome as unidade_nome, u.ativo as unidade_ativa, c.razao_social as cliente_nome
       from tb_status ps left join tb_unidades u on u.id = ps.id_unidade left join tb_clientes c on c.id = ps.id_cliente
      where ps.data = ? and (u.id is null or u.ativo is null or u.ativo <> 'True') order by c.razao_social, u.nome`, [data]);
  const [[tot]] = await pool.query('select count(*) as n from tb_status where data = ?', [data]);
  res.json({
    total_status: tot.n,
    ausentes: rows.map((r) => ({ ...r, motivo: motivo(r), cliente_desligado: r.cliente_nome != null && String(r.programacao_ativo) !== 'True' })),
    ocultos: ocultos.map((r) => ({ ...r, motivo: r.unidade_nome == null ? 'Registro aponta para uma unidade que não existe mais' : `Unidade INATIVA no cadastro (ativo = ${r.unidade_ativa ?? 'vazio'}) — a lista só mostra unidades ativas` })),
  });
});

// Inclui na lista do dia as unidades escolhidas (cria o registro de status); com ativar_cliente liga também a programação do cliente
router.post('/incluir', async (req, res) => {
  const { data, unidades, ativar_cliente: ativar } = req.body;
  exigeData(data);
  if (!Array.isArray(unidades) || !unidades.length) throw invalid('Escolha ao menos uma empresa.');
  const ids = unidades.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) throw invalid('Empresas inválidas.');
  let criados = 0;
  await tx(async (c) => {
    if (ativar) await c.query("update tb_clientes set programacao_ativo = 'True' where id in (select id_cliente from tb_unidades where id in (?))", [ids]);
    const [r] = await c.query(
      `insert into tb_status (id_cliente, id_unidade, data, status, status_fixa)
       select u.id_cliente, u.id, ?, 0, 'NADA' from tb_unidades u join tb_clientes c on c.id = u.id_cliente
        where u.id in (?) and u.ativo = 'True' and not exists (select 1 from tb_status s where s.data = ? and s.id_unidade = u.id)`, [data, ids, data]);
    criados = r.affectedRows;
  });
  res.json({ criados });
});

// "Ativar movimento do dia": cria o tb_status de quem ainda não tem, em uma única consulta.
router.post('/movimento-dia', async (req, res) => {
  const { data } = req.body;
  exigeData(data);
  const [r] = await pool.query(
    `insert into tb_status (id_cliente, id_unidade, data, status, status_fixa)
     select u.id_cliente, u.id, ?, 0, 'NADA'
       from tb_unidades u left join tb_clientes c on c.id = u.id_cliente
      where c.razao_social is not null and u.ativo = 'True' and c.programacao_ativo = 'True'
        and not exists (select 1 from tb_status s where s.data = ? and s.id_unidade = u.id)`,
    [data, data]);
  res.json({ criados: r.affectedRows });
});

// "Ativar programação FIXA para todas as empresas"
router.post('/fixa-todas', async (req, res) => {
  const { data } = req.body;
  exigeData(data);
  const [[{ hoje }]] = await pool.query("select date_format(curdate(), '%Y-%m-%d') as hoje");
  if (data < hoje) throw new AppError(422, 'Não é permitido gerar programação com data retroativa!');

  const [lista] = await pool.query('select * from tb_status where data = ? and status <> 3', [data]);
  let criados = 0;
  const falhas = [];
  for (const st of lista) {
    try {
      const r = await tx(async (c) => {
        const out = await ativarFixaDaUnidade(c, st, { userId: req.userId, manual: false });
        await atualizaStatus(c, st.id);
        return out;
      });
      criados += r.criados;
    } catch (e) {
      falhas.push({ id_unidade: st.id_unidade, erro: e.message }); // uma empresa com erro não trava as demais
    }
  }
  res.json({ unidades: lista.length, criados, falhas });
});

// "Verificar integridade de Status"
router.post('/recalcular', async (req, res) => {
  const { data } = req.body;
  exigeData(data);
  const [lista] = await pool.query('select id from tb_status where data = ?', [data]);
  await tx(async (c) => { for (const s of lista) await atualizaStatus(c, s.id); });
  res.json({ verificados: lista.length });
});

router.get('/:id', async (req, res) => {
  const [[row]] = await pool.query(
    `select ps.id, ps.data, ps.status, ps.id_cliente, ps.id_unidade,
            u.nome, u.telefone, u.contato, u.verificar_pasta, u.imprimir_toda_programacao
       from tb_status ps left join tb_unidades u on u.id = ps.id_unidade where ps.id = ?`, [req.params.id]);
  if (!row) throw new AppError(404, 'Movimento do dia não encontrado.');
  res.json({ ...row, status_descricao: STATUS[row.status] ?? 'NADA' });
});

// Botões Nada / Normal / Alterado / Cancelado
router.patch('/:id', async (req, res) => {
  const status = Number(req.body.status);
  if (![0, 1, 2, 3].includes(status)) throw invalid('Status inválido.');
  await tx(async (c) => {
    const st = await getStatus(c, req.params.id);
    const eraCancelada = Number(st.status) === 3;
    if (status === 3 && (await idsComNfce({ idStatus: st.id }, c)).size) throw new AppError(409, '🔒 Esta programação já tem NFC-e AUTORIZADA e não pode ser cancelada: a nota fiscal já foi emitida.', { code: 'NFCE_EMITIDA' });
    if (status === 3) { // CANCELADA: cancela todos os itens do dia desta unidade (as cores da grade passam a cinza)
      await c.query("update tb_diaria set cancelado = 'True', registro_alterado = 1 where id_status = ?", [st.id]);
      await c.query('update tb_status set status = 3 where id = ?', [st.id]);
    } else if (eraCancelada) { // desfez o cancelamento: devolve os itens ao normal e recalcula o status pelos itens
      await c.query("update tb_diaria set cancelado = 'False', registro_alterado = 1 where id_status = ?", [st.id]);
      await c.query('update tb_status set status = 0 where id = ?', [st.id]);
      await atualizaStatus(c, st.id);
    } else {
      await c.query('update tb_status set status = ? where id = ?', [status, st.id]);
    }
    const [[item]] = await c.query('select min(id) as id from tb_diaria where id_status = ?', [st.id]);
    if (item.id) {
      await logDiaria(c, item.id, req.userId,
        status === 3 ? 'Cancelou toda a programação diária (todos os itens)'
          : eraCancelada ? `Desfez o cancelamento de toda a programação diária (itens restaurados; status "${STATUS[status]}" recalculado)`
            : `Mudou o status de toda a programação diária para "${STATUS[status]}"`);
    }
  });
  res.json({ ok: true });
});

router.post('/:id/recalcular', async (req, res) => {
  const status = await tx((c) => atualizaStatus(c, req.params.id));
  res.json({ status });
});

export default router;
