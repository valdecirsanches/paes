/**
 * Item "Cobrar como" (produto convertido) já faturado e depois com acréscimo: a comanda cobra só o PENDENTE, convertido pelo preço.
 * pendente = qtde do item ainda não coberta por comandas; qtde cobrada = pendente × (preço unitário do item ÷ preço unitário do produto cobrado).
 * Ex.: 65 pães (R$ 13,57/33) → pão de leite (R$ 0,69) = 65 × 0,41121 ÷ 0,69 = 38,7 → 39.
 */
const n = (v) => Number(v) || 0;
export function qtdeCobrarComoPendente({ pendente, produto_preco, produto_preco_cada, conversao_produto_preco, conversao_produto_preco_cada }) {
  const unItem = n(produto_preco) / (n(produto_preco_cada) || 1);
  const unConv = n(conversao_produto_preco) / (n(conversao_produto_preco_cada) || 1);
  if (!(unItem > 0) || !(unConv > 0) || !(n(pendente) > 0)) return 0;
  return Math.round((n(pendente) * unItem) / unConv);
}
