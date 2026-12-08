/**
 * Só a ÚLTIMA consulta vale. Cada consulta pega um número com `nova()`; ao responder, `vale(n)` diz se ainda é a mais recente.
 * `invalida()` cancela as que estão no ar (ex.: o usuário trocou de unidade): a resposta atrasada de outra unidade é descartada
 * em vez de sobrescrever a grade (a grade mostrava Carbon com a Casa Suíça selecionada).
 */
export function criaUltimaResposta() {
  let n = 0;
  return { nova: () => ++n, vale: (x) => x === n, invalida: () => { n += 1; } };
}
