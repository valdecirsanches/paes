import { pool } from '../db.js';
import { AppError } from '../errors.js';
import { itensEmitidos } from './nfce.js';

/**
 * TRAVA: item da programação diária que já consta em NFC-e AUTORIZADA não pode ser alterado, cancelado, excluído nem reajustado —
 * o documento fiscal já saiu com aquela quantidade e preço. (Itens novos continuam podendo entrar; saem em outra NFC-e.)
 * Falha de leitura da tabela de NFC-e NÃO bloqueia a edição (a trava só vale quando conseguimos confirmar a nota).
 */
export async function exigeSemNfce(c, item, acao = 'alterado') {
  let e;
  try { e = (await itensEmitidos(item.id_status, c)).get(Number(item.id)); } catch (err) { console.warn('trava NFC-e: não consegui consultar tb_nfce:', err.message); return; }
  if (e) throw new AppError(409, `🔒 Este item já consta na NFC-e ${e.serie}/${e.numero} (AUTORIZADA) e não pode ser ${acao}. A nota fiscal já foi emitida com esta quantidade e preço.`, { code: 'NFCE_EMITIDA', id_nfce: e.id });
}

/** Ids dos itens (tb_diaria) já cobertos por NFC-e autorizada, para os filtros em lote. `onde`: { data } ou { idStatus } ou { idUnidades, desde }. */
export async function idsComNfce(onde, c = pool) {
  try {
    const cond = onde.idStatus ? ['id_status = ?', [onde.idStatus]] : onde.data ? ['data = ?', [onde.data]] : ['id_unidade in (?) and data >= ?', [onde.idUnidades, onde.desde]];
    const [rows] = await c.query(`select itens from tb_nfce where status = 'AUTORIZADA' and ${cond[0]}`, cond[1]);
    const ids = new Set();
    for (const r of rows ?? []) { let l = []; try { l = JSON.parse(r.itens || '[]'); } catch { l = []; } l.forEach((i) => ids.add(Number(i))); }
    return ids;
  } catch { return new Set(); }
}

/** Por programação do dia: { id_status → [“1/5”, …] } das NFC-e autorizadas da data (para o aviso na lista de clientes). */
export async function nfcePorStatus(data, c = pool) {
  const m = new Map();
  try {
    const [rows] = await c.query("select id_status, serie, numero from tb_nfce where status = 'AUTORIZADA' and data = ? order by id", [data]);
    for (const r of rows ?? []) { const l = m.get(Number(r.id_status)) ?? []; l.push(`${r.serie}/${r.numero}`); m.set(Number(r.id_status), l); }
  } catch { /* sem tabela: sem aviso */ }
  return m;
}
