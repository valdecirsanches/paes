// Reajuste da tabela de preços de um cliente (u_reajuste do sistema antigo): preco = preco × (1 + índice/100) em todos os produtos do cliente.
// Diferença para o antigo: cada aplicação fica registrada (tb_reajuste_precos) e o cancelamento devolve o preço ANTERIOR exato
// (o antigo dividia pelo índice digitado, que errava com índices de um dígito e deixava centavos de diferença).
import { invalid } from '../errors.js';

/** Índice em %: número entre -90 e 500, diferente de zero. Aceita "5,5". */
export function indiceValido(v) {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').trim().replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n === 0) throw invalid('Informe o índice de reajuste (em %), diferente de zero.');
  if (n < -90 || n > 500) throw invalid('Índice de reajuste fora do permitido (de -90% a 500%).');
  return Math.round(n * 1000) / 1000; // 3 casas, como o campo do sistema antigo
}
export const fator = (indice) => 1 + indice / 100;
/** Preço depois do reajuste (para a prévia/impressão: sem arredondar, como o antigo; a tela mostra 4 casas). */
export const reajustado = (preco, indice) => Number(preco ?? 0) * fator(indice);

let pronta;
/** Cria a tabela de registro na primeira vez. */
export function garanteTabela(pool) {
  pronta ??= pool.query(`create table if not exists tb_reajuste_precos (
    id int unsigned not null auto_increment primary key,
    lote char(36) not null,
    id_cliente int not null,
    id_produto int not null,
    indice decimal(8,3) not null,
    preco_antes decimal(14,4) not null,
    preco_depois decimal(14,4) not null,
    usuario varchar(60) not null default '',
    criado_em datetime not null default current_timestamp,
    desfeito_em datetime null,
    key ix_cliente (id_cliente, desfeito_em),
    key ix_lote (lote)
  ) engine=InnoDB default charset=utf8mb4`).catch((e) => { pronta = undefined; throw e; });
  return pronta;
}
