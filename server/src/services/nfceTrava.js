import { pool } from '../db.js';
import { AppError } from '../errors.js';

/**
 * TRAVA TOTAL: programação (cliente + dia) com NFC-e AUTORIZADA não aceita mais NENHUMA mudança — nem incluir item, nem alterar, cancelar,
 * excluir ou reajustar preço. A nota fiscal já saiu com aquelas quantidades. Para liberar, CANCELE a NFC-e (cancelamento fiscal na SEFAZ).
 * Falha de leitura da tabela de NFC-e NÃO bloqueia a edição (a trava só vale quando conseguimos confirmar a nota).
 */
export async function exigeProgramacaoLivre(c, idStatus, acao = 'alterada') {
  if (!idStatus) return;
  let notas;
  try { [notas] = await c.query("select id, serie, numero from tb_nfce where id_status = ? and status = 'AUTORIZADA' order by id", [Number(idStatus)]); } catch (err) { console.warn('trava NFC-e: não consegui consultar tb_nfce:', err.message); return; }
  if (notas?.length) {
    const n = notas.map((x) => `${x.serie}/${x.numero}`).join(', ');
    throw new AppError(409, `🔒 Programação BLOQUEADA: já existe NFC-e AUTORIZADA (${n}) e ela não pode ser ${acao}. Para mexer, cancele a NFC-e antes (Programação diária ▸ 🧾 NFC-e ▸ Cancelar).`, { code: 'NFCE_EMITIDA', id_nfce: notas[0].id });
  }
}

/** Ids das programações (tb_status) com NFC-e autorizada: { data } ou { idUnidades, desde } ou { idStatus }. */
export async function statusComNfce(onde, c = pool) {
  try {
    const cond = onde.idStatus ? ['id_status = ?', [onde.idStatus]] : onde.data ? ['data = ?', [onde.data]] : ['id_unidade in (?) and data >= ?', [onde.idUnidades, onde.desde]];
    const [rows] = await c.query(`select distinct id_status from tb_nfce where status = 'AUTORIZADA' and ${cond[0]}`, cond[1]);
    return new Set((rows ?? []).map((r) => Number(r.id_status)));
  } catch { return new Set(); }
}

/** Por programação do dia: { id_status → [“1/5”, …] } das NFC-e autorizadas da data (para o aviso na lista de clientes). */
export async function nfcePorStatus(data, c = pool, idStatus = null) {
  const m = new Map();
  try {
    const [rows] = idStatus
      ? await c.query("select id_status, serie, numero from tb_nfce where status = 'AUTORIZADA' and id_status = ? order by id", [idStatus])
      : await c.query("select id_status, serie, numero from tb_nfce where status = 'AUTORIZADA' and data = ? order by id", [data]);
    for (const r of rows ?? []) { const l = m.get(Number(r.id_status)) ?? []; l.push(`${r.serie}/${r.numero}`); m.set(Number(r.id_status), l); }
  } catch { /* sem tabela: sem aviso */ }
  return m;
}
