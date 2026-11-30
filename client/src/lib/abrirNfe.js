/** Abre a tela NFe já com a nota informada em foco (usado após gerar NFe pelo Faturamento ou pelo Controle de comandas). */
export const CHAVE_NFE_FOCO = 'nfe_foco_pendente';
export function abrirNfe(abrirTela, id) {
  try { sessionStorage.setItem(CHAVE_NFE_FOCO, String(id)); } catch { /* sem storage: só abre a tela */ }
  abrirTela?.('nfe');
  window.dispatchEvent(new CustomEvent('nfe-focar', { detail: { id: Number(id) } }));
}
