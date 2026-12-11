import { pool } from '../db.js';

// Segurança da NF-e de devolução: a nota precisa apontar para a NF-e ORIGINAL certa. Este serviço confere cada chave referenciada
// (dígito verificador, se existe na base, se é do mesmo destinatário, se não está cancelada, se já foi devolvida, quantidades).
const dig = (v) => String(v ?? '').replace(/\D/g, '');
const num = (v) => Number(v ?? 0) || 0;

/** Chave de acesso: 44 dígitos e dígito verificador (módulo 11, pesos 2..9) correto. */
export function chaveValida(chave) {
  const c = dig(chave);
  if (c.length !== 44) return false;
  let soma = 0; let peso = 2;
  for (let i = 42; i >= 0; i -= 1) { soma += Number(c[i]) * peso; peso = peso === 9 ? 2 : peso + 1; }
  const r = soma % 11;
  const dv = r === 0 || r === 1 ? 0 : 11 - r;
  return dv === Number(c[43]);
}

const dataBr = (d) => (d instanceof Date ? d.toLocaleDateString('pt-BR') : String(d ?? '').slice(0, 10).split('-').reverse().join('/'));
const resumo = (o) => ({ id: o.id, numero: o.nfe_numero, serie: o.nfe_serie, emissao: dataBr(o.data_emissao), cliente: o.cliente_razao_social, cnpj: dig(o.cliente_cnpj), valor: num(o.nf_valor_total), status: o.status_e });

/** Analisa as chaves referenciadas por uma nota de devolução. `itens` = itens da nota de devolução. Devolve { chave, valida, encontrada, original, erros[], avisos[] } por chave. */
export async function analisaReferencias(nfe, referencias, itens = [], db = pool) {
  const chaves = [...new Set((referencias ?? []).map((r) => dig(r.refNFe ?? r.refNFE)).filter(Boolean))];
  const out = [];
  for (const chave of chaves) {
    const a = { chave, valida: chaveValida(chave), encontrada: false, original: null, erros: [], avisos: [] };
    if (!a.valida) { a.erros.push(chave.length !== 44 ? 'A chave deve ter 44 dígitos.' : 'Chave de acesso inválida (dígito verificador não confere) — confira a digitação.'); out.push(a); continue; }
    const [[o]] = await db.query('select id, nfe_numero, nfe_serie, data_emissao, cliente_razao_social, cliente_cnpj, nf_valor_total, status_e from tb_nfe where nfe_chave = ? limit 1', [chave]);
    if (!o) { a.avisos.push('Esta NF-e não foi emitida por este sistema (ou não está na base): não dá para conferir cliente, valores e itens. Confirme a chave com a nota original.'); out.push(a); continue; }
    a.encontrada = true; a.original = resumo(o);
    if (dig(o.cliente_cnpj) && dig(nfe?.cliente_cnpj) && dig(o.cliente_cnpj) !== dig(nfe.cliente_cnpj)) a.erros.push(`O destinatário da nota original (${dig(o.cliente_cnpj)}) é diferente do desta devolução (${dig(nfe.cliente_cnpj)}).`);
    if (o.status_e === 'CANCELADA') a.erros.push('A nota original está CANCELADA: não se devolve nota cancelada.');
    else if (!['AUTORIZADA', 'DEVOLVIDA', 'DEVOLVIDO'].includes(o.status_e)) a.erros.push(`A nota original não está autorizada (situação: ${o.status_e}).`);
    if (nfe?.id) {
      const [outras] = await db.query('select n.id, n.nfe_numero, n.status_e from tb_nfe_referencia r join tb_nfe n on n.id = r.id_nfe where r.refNFe = ? and n.id <> ? and n.status_e in (?, ?) ', [chave, nfe.id, 'AUTORIZADA', 'PENDENTE']);
      for (const x of outras) a.avisos.push(`Já existe outra devolução referenciando esta nota (${x.status_e === 'PENDENTE' ? 'pendente' : 'autorizada'}, nº ${x.nfe_numero || `interno ${x.id}`}): confira para não devolver duas vezes.`);
    }
    const [orig] = await db.query('select produto_codigo, qtde from tb_nfe_itens where id_nfe = ?', [o.id]);
    const porProd = new Map();
    for (const i of orig) porProd.set(String(i.produto_codigo), (porProd.get(String(i.produto_codigo)) ?? 0) + num(i.qtde));
    const dev = new Map();
    for (const i of itens) dev.set(String(i.produto_codigo), (dev.get(String(i.produto_codigo)) ?? 0) + num(i.qtde));
    for (const [cod, q] of dev) {
      if (!porProd.has(cod)) a.avisos.push(`Produto ${cod} não consta na nota original.`);
      else if (q > porProd.get(cod) + 0.0005) a.avisos.push(`Produto ${cod}: devolvendo ${q} e a original teve ${porProd.get(cod)}.`);
    }
    out.push(a);
  }
  return out;
}

/** Notas do mesmo destinatário que podem ser a original (autorizadas/devolvidas, mais recentes primeiro). */
export async function candidatasOriginal(nfe, db = pool, limite = 15) {
  const cnpj = dig(nfe?.cliente_cnpj);
  if (!cnpj) return [];
  const [rows] = await db.query(
    `select id, nfe_numero, nfe_serie, data_emissao, cliente_razao_social, cliente_cnpj, nf_valor_total, status_e, nfe_chave from tb_nfe
      where replace(replace(replace(cliente_cnpj, '.', ''), '/', ''), '-', '') = ? and status_e in ('AUTORIZADA', 'DEVOLVIDA', 'DEVOLVIDO') and nfe_chave is not null and nfe_chave <> '' and id <> ?
      order by data_emissao desc, id desc limit ${Number(limite) || 15}`, [cnpj, nfe?.id ?? 0]);
  return rows.map((o) => ({ ...resumo(o), chave: o.nfe_chave }));
}

/** Erros que BLOQUEIAM a autorização da devolução (os avisos só informam). */
export const errosDaAnalise = (analises) => analises.flatMap((a) => a.erros.map((e) => `NFe referenciada …${a.chave.slice(-9)}: ${e}`));

/** Devoluções (notas que referenciam a chave desta nota), mais recentes primeiro — para ir da original à devolução gerada. */
export async function devolucoesDe(nfe, db = pool) {
  const chave = dig(nfe?.nfe_chave);
  if (chave.length !== 44) return [];
  const [rows] = await db.query('select distinct n.id, n.nfe_numero, n.nfe_serie, n.data_emissao, n.nf_valor_total, n.status_e from tb_nfe_referencia r join tb_nfe n on n.id = r.id_nfe where r.refNFe = ? and n.id <> ? order by n.id desc limit 20', [chave, nfe.id]);
  return rows.map(resumo);
}

// ------------------------------------------------------------------ conferência original ↔ devolução (fase 493)
const ATIVAS = ['AUTORIZADA', 'PENDENTE'];
const EH_DEVOLVIDA = ['DEVOLVIDA', 'DEVOLVIDO'];

/** Situação de uma nota devolvida, dadas as notas que a referenciam (cada uma com status_e e nf_valor_total). */
export function situacaoDevolucao(original, devolucoes) {
  const aut = devolucoes.filter((d) => d.status_e === 'AUTORIZADA');
  if (aut.length > 1) return 'DUPLICADA';
  if (aut.length === 1) return Math.abs(num(aut[0].nf_valor_total) - num(original.nf_valor_total)) > 0.005 ? 'VALOR_DIFERENTE' : 'OK';
  if (devolucoes.some((d) => d.status_e === 'PENDENTE')) return 'PENDENTE';
  if (devolucoes.length) return 'NAO_AUTORIZADA';
  return 'SEM_DEVOLUCAO';
}

/** Notas ORIGINAIS referenciadas por uma nota de devolução (pela chave) que estão marcadas como devolvidas. */
export async function originaisDaDevolucao(idDevolucao, db = pool) {
  const [rows] = await db.query(
    `select distinct o.id, o.nfe_numero from tb_nfe_referencia r join tb_nfe o on o.nfe_chave = r.refNFe
      where r.id_nfe = ? and o.id <> ? and o.status_e in (?, ?)`, [idDevolucao, idDevolucao, ...EH_DEVOLVIDA]);
  return rows;
}

/** Notas que referenciam a chave da original (exceto ela mesma e `ignorarId`). */
async function devolucoesAtivasDe(original, ignorarId, db) {
  const [rows] = await db.query(
    'select distinct n.id, n.nfe_numero, n.status_e, n.nf_valor_total from tb_nfe_referencia r join tb_nfe n on n.id = r.id_nfe where r.refNFe = ? and n.id <> ? and n.id <> ?',
    [dig(original.nfe_chave), original.id, ignorarId ?? 0]);
  return rows;
}

/** Se a original está DEVOLVIDA mas não sobrou nenhuma devolução autorizada/pendente, volta a AUTORIZADA e registra o evento.
 *  `evento(db, id, nome, {resposta, obs})` é injetado pela rota. Devolve true se desfez. */
export async function reavaliaOriginal(idOriginal, { ignorarId = 0, motivo = '', evento = null, db = pool } = {}) {
  const [[o]] = await db.query('select id, nfe_numero, nfe_chave, status_e, nf_valor_total from tb_nfe where id = ?', [idOriginal]);
  if (!o || !EH_DEVOLVIDA.includes(o.status_e)) return false;
  const ativas = (await devolucoesAtivasDe(o, ignorarId, db)).filter((d) => ATIVAS.includes(d.status_e));
  if (ativas.length) return false;
  await db.query("update tb_nfe set status_e = 'AUTORIZADA' where id = ?", [o.id]);
  if (evento) await evento(db, o.id, 'DEVOLUCAO DESFEITA', { resposta: 'Nota voltou a AUTORIZADA: não há devolução autorizada/pendente.', obs: motivo });
  return true;
}

/** Lista para conferência: cada nota devolvida com suas devoluções e a situação. `somenteProblemas` esconde as OK. */
export async function conferenciaDevolucoes({ somenteProblemas = true, limite = 500 } = {}, db = pool) {
  const [origs] = await db.query(
    `select id, nfe_numero, nfe_serie, data_emissao, cliente_razao_social, nf_valor_total, nfe_chave, status_e from tb_nfe
      where status_e in (?, ?) order by data_emissao desc, id desc limit ${Math.min(Number(limite) || 500, 5000)}`, EH_DEVOLVIDA);
  const out = [];
  for (const o of origs) {
    const devs = dig(o.nfe_chave).length === 44 ? await devolucoesAtivasDe(o, 0, db) : [];
    const situacao = situacaoDevolucao(o, devs);
    if (somenteProblemas && situacao === 'OK') continue;
    out.push({ ...resumo(o), situacao, devolucoes: devs.map((d) => ({ id: d.id, numero: d.nfe_numero, status: d.status_e, valor: num(d.nf_valor_total) })) });
  }
  return out;
}
