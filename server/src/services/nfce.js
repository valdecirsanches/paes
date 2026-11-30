import { pool } from '../db.js';
import { AppError, invalid } from '../errors.js';
import { ncmDoTributo } from './ncm.js';
import * as api from './nfeApi.js';

/**
 * NFC-e (modelo 65) a partir da Programação diária.
 * ATENÇÃO: a montagem do JSON e o caminho da API são PROVISÓRIOS até a documentação da API autorizadora de NFC-e ser conferida.
 * O caminho pode ser ajustado em NFCE_API_PATH (use {empresaId}); o corpo está isolado em montaJsonNfce().
 */
const CHAVE = 'nfce_config';
export const PADRAO = { ativo: false, ambiente: 2, serie: 1, proximo_numero: 1, id_token: '', csc: '', cfop: '5102', forma_pagamento: '01', pedir_cpf: true, imprimir: true, observacao: '' };
export const FORMAS = { '01': 'Dinheiro', '02': 'Cheque', '03': 'Cartão de crédito', '04': 'Cartão de débito', '05': 'Crédito loja', '15': 'Boleto', '17': 'PIX', '99': 'Outros' };

let pronta = null;
const garante = () => (pronta ??= (async () => {
  await pool.query('create table if not exists tb_config_app (chave varchar(60) primary key, valor text null, atualizado_em datetime null)');
  await pool.query(`create table if not exists tb_nfce (
    id int auto_increment primary key, id_status int null, id_unidade int null, data date null, numero int null, serie int null, ambiente tinyint null,
    status varchar(20) null, chave varchar(60) null, protocolo varchar(40) null, cpf varchar(14) null, forma_pagamento varchar(3) null,
    total decimal(12,2) null, itens text null, resposta text null, erro text null, usuario varchar(60) null, criado_em datetime null, key (id_status)) engine=InnoDB`);
})().catch((e) => { pronta = null; throw e; }));

export async function getConfig() {
  await garante();
  const [[r]] = await pool.query('select valor from tb_config_app where chave = ?', [CHAVE]);
  let v = {}; try { v = r?.valor ? JSON.parse(r.valor) : {}; } catch { v = {}; }
  return { ...PADRAO, ...v };
}
/** O CSC é um segredo: a tela só recebe se ele existe, nunca o valor. */
export const publica = ({ csc, ...resto }) => ({ ...resto, tem_csc: Boolean(csc) });

export async function salvaConfig(b) {
  const atual = await getConfig();
  const n = { ...atual };
  if (b.ativo !== undefined) n.ativo = Boolean(b.ativo);
  if (b.ambiente !== undefined) { n.ambiente = Number(b.ambiente) === 1 ? 1 : 2; }
  if (b.serie !== undefined) { n.serie = Number(b.serie); if (!Number.isInteger(n.serie) || n.serie < 1 || n.serie > 999) throw invalid('Série inválida (1 a 999).'); }
  if (b.proximo_numero !== undefined) { n.proximo_numero = Number(b.proximo_numero); if (!Number.isInteger(n.proximo_numero) || n.proximo_numero < 1) throw invalid('Próximo número inválido.'); }
  if (b.id_token !== undefined) n.id_token = String(b.id_token).replace(/\D/g, '').slice(0, 6);
  if (b.csc !== undefined && String(b.csc).trim() !== '') n.csc = String(b.csc).trim();
  if (b.cfop !== undefined) { n.cfop = String(b.cfop).replace(/\D/g, '').slice(0, 4); if (n.cfop.length !== 4) throw invalid('CFOP inválido (4 dígitos).'); }
  if (b.forma_pagamento !== undefined) { if (!FORMAS[b.forma_pagamento]) throw invalid('Forma de pagamento inválida.'); n.forma_pagamento = b.forma_pagamento; }
  if (b.pedir_cpf !== undefined) n.pedir_cpf = Boolean(b.pedir_cpf);
  if (b.imprimir !== undefined) n.imprimir = Boolean(b.imprimir);
  if (b.observacao !== undefined) n.observacao = String(b.observacao).slice(0, 200);
  await pool.query('insert into tb_config_app (chave, valor, atualizado_em) values (?, ?, now()) on duplicate key update valor = values(valor), atualizado_em = now()', [CHAVE, JSON.stringify(n)]);
  return n;
}

export const cpfValido = (v) => {
  const d = String(v ?? '').replace(/\D/g, '');
  if (!d) return true; // consumidor não identificado
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const dv = (n) => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
};

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
/** Itens vendáveis da diária do cliente/dia: não cancelados, com quantidade e preço. */
export async function itensDaDiaria(idStatus, c = pool) {
  const [rows] = await c.query(
    `select d.id, d.id_produto, d.produto_codigo, d.produto_descricao_expedicao as descricao, d.hora,
            (d.qtde_original + d.qtde_alterada) as qtde, d.produto_preco as preco, if(d.produto_preco_cada > 0, d.produto_preco_cada, 1) as cada,
            p.ncm, p.id_tributos
       from tb_diaria d left join tb_produtos p on p.id = d.id_produto
      where d.id_status = ? and coalesce(d.cancelado, 'False') <> 'True' order by d.hora, d.id`, [idStatus]);
  return rows.map((x) => ({ ...x, qtde: Number(x.qtde), preco: Number(x.preco), valor: r2(x.qtde * (x.preco / x.cada)) })).filter((x) => x.qtde > 0 && x.preco > 0);
}

/** Corpo enviado à API (provisório — ver aviso no topo). */
export function montaJsonNfce({ cfg, numero, itens, cpf, forma, agora = new Date() }) {
  const total = r2(itens.reduce((s, i) => s + i.valor, 0));
  return {
    modelo: 65, serie: cfg.serie, numero, ambiente: cfg.ambiente, dataEmissao: agora.toISOString(), finalidade: 1, presenca: 1, naturezaOperacao: 'VENDA',
    csc: { id: cfg.id_token, codigo: cfg.csc },
    consumidor: cpf ? { cpf: String(cpf).replace(/\D/g, '') } : null,
    itens: itens.map((i, n) => ({ numero: n + 1, codigo: String(i.produto_codigo), descricao: i.descricao, ncm: i.ncm_final, cfop: cfg.cfop, unidade: 'UN', quantidade: i.qtde, valorUnitario: r2(i.preco / i.cada), valorTotal: i.valor })),
    pagamentos: [{ forma: forma || cfg.forma_pagamento, valor: total }],
    totais: { valorProdutos: total, valorNota: total },
    informacoesAdicionais: cfg.observacao || undefined,
  };
}

let fila = Promise.resolve(); // numeração sequencial: uma emissão por vez
const emFila = (fn) => { const p = fila.then(fn, fn); fila = p.catch(() => {}); return p; };

export function emitirNfce({ idStatus, ids, cpf, forma, usuario }) {
  return emFila(async () => {
    const cfg = await getConfig();
    if (!cfg.ativo) throw new AppError(422, 'A emissão de NFC-e está desativada. Ative em ⚙ Configurar NFC-e.');
    if (!cfg.id_token || !cfg.csc) throw new AppError(422, 'Informe o ID do token e o CSC em ⚙ Configurar NFC-e.');
    if (!cpfValido(cpf)) throw invalid('CPF do consumidor inválido.');
    const [[st]] = await pool.query('select id, id_unidade, data from tb_status where id = ?', [idStatus]);
    if (!st) throw new AppError(404, 'Programação não encontrada.');
    const todos = await itensDaDiaria(idStatus);
    const lista = ids?.length ? todos.filter((i) => ids.includes(i.id)) : todos;
    if (!lista.length) throw invalid('Não há itens com quantidade e preço para emitir a NFC-e.');
    for (const i of lista) {
      const [[t]] = i.id_tributos ? await pool.query('select * from tb_tributos where id = ?', [i.id_tributos]) : [[null]];
      i.ncm_final = ncmDoTributo(t) || String(i.ncm ?? '').replace(/\D/g, '');
      if (i.ncm_final.length !== 8) throw invalid(`O produto ${i.produto_codigo} está sem NCM válido (cadastro do produto/tributo).`);
    }
    const numero = cfg.proximo_numero;
    const json = montaJsonNfce({ cfg, numero, itens: lista, cpf, forma });
    const [cab] = await pool.query(
      `insert into tb_nfce (id_status, id_unidade, data, numero, serie, ambiente, status, cpf, forma_pagamento, total, itens, usuario, criado_em) values (?,?,?,?,?,?,?,?,?,?,?,?,now())`,
      [idStatus, st.id_unidade, st.data, numero, cfg.serie, cfg.ambiente, 'ENVIANDO', String(cpf ?? '').replace(/\D/g, '') || null, forma || cfg.forma_pagamento, json.totais.valorNota, JSON.stringify(lista.map((i) => i.id)), usuario ?? null]);
    try {
      const [[emit]] = await pool.query('select cnpj from tb_nfe_config limit 1');
      const empId = await api.empresaId(emit?.cnpj);
      const caminho = (process.env.NFCE_API_PATH || '/api/empresas/{empresaId}/nfce').replace('{empresaId}', empId);
      const r = await api.chamar('POST', caminho, { json, idempotencyKey: `nfce-${cfg.serie}-${numero}` });
      if (r.status === 404) throw new AppError(502, `A API não reconheceu o endereço de NFC-e (${caminho}). Ajuste NFCE_API_PATH no server/.env conforme a documentação da API.`);
      if (r.status >= 400) throw new AppError(502, `A API recusou a NFC-e (HTTP ${r.status}): ${r.body?.erro ?? r.body?.message ?? r.body?.mensagem ?? JSON.stringify(r.body).slice(0, 300)}`);
      const b = r.body ?? {};
      await pool.query('update tb_nfce set status = ?, chave = ?, protocolo = ?, resposta = ? where id = ?', [String(b.status ?? 'AUTORIZADA').toUpperCase().slice(0, 20), b.chave ?? b.chaveAcesso ?? null, b.protocolo ?? null, JSON.stringify(b).slice(0, 60000), cab.insertId]);
      await salvaConfig({ proximo_numero: numero + 1 });
      return { id: cab.insertId, numero, serie: cfg.serie, total: json.totais.valorNota, chave: b.chave ?? b.chaveAcesso ?? null, status: String(b.status ?? 'AUTORIZADA').toUpperCase(), resposta: b };
    } catch (e) {
      await pool.query('update tb_nfce set status = ?, erro = ? where id = ?', ['ERRO', String(e.message).slice(0, 500), cab.insertId]);
      throw e;
    }
  });
}

export async function listaNfce(idStatus) {
  await garante();
  const [rows] = await pool.query('select id, numero, serie, ambiente, status, chave, total, erro, criado_em from tb_nfce where id_status = ? order by id desc limit 50', [idStatus]);
  return rows;
}
