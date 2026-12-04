// Etiquetas da carga: guarda a quantidade TOTAL (original + alterada) no momento da impressão em tb_diaria.etiq_qtde_total.
// Com isso a tela de Cargas sabe quais etiquetas já saíram e quais mudaram DEPOIS de impressas (para reimprimir com o total novo).
// Só ADICIONA a coluna; nunca altera dados existentes (as já impressas antes ficam sem foto e dependem de registro_alterado).
let pronta = false; let ultimaTentativa = 0;

export async function garanteColunaEtiqueta(pool, log = console) {
  try {
    const [[r]] = await pool.query("select count(*) as n from information_schema.columns where table_schema = database() and table_name = 'tb_diaria' and column_name = 'etiq_qtde_total'");
    if (!Number(r?.n)) {
      await pool.query('alter table tb_diaria add column etiq_qtde_total decimal(12,3) null');
      log.log('✚ coluna criada: tb_diaria.etiq_qtde_total (total impresso na etiqueta)');
    }
    pronta = true;
  } catch (e) { log.warn(`[cargas] coluna etiq_qtde_total: ${e.message}`); pronta = false; }
  return pronta;
}

/** true se a coluna existe (tenta criar; se falhar, tenta de novo no máximo 1×/min e a tela segue só com registro_alterado). */
export async function colunaEtiqueta(pool, log = console) {
  if (pronta) return true;
  if (Date.now() - ultimaTentativa < 60000) return false;
  ultimaTentativa = Date.now();
  return garanteColunaEtiqueta(pool, log);
}

/** Trecho do UPDATE que grava o total impresso (vazio se a coluna não existe). */
export const SET_TOTAL_IMPRESSO = (snap) => (snap ? ', etiq_qtde_total = coalesce(qtde_original, 0) + coalesce(qtde_alterada, 0)' : '');

/** 0 = nunca impressa · 1 = impressa e igual · 2 = impressa e alterada depois (total mudou ou programação mexida). */
export const SQL_ETIQ_SITUACAO = (snap = true) => `(case when coalesce(p.etiqueta_adesiva, 0) = 0 then 0
  when coalesce(p.registro_alterado, 0) = 1${snap ? ' or (p.etiq_qtde_total is not null and p.etiq_qtde_total <> coalesce(p.qtde_original, 0) + coalesce(p.qtde_alterada, 0))' : ''} then 2
  else 1 end)`;
