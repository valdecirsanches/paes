/** Abre a tela NFe já com a nota informada em foco (usado após gerar NFe pelo Faturamento ou pelo Controle de comandas). */
export const CHAVE_NFE_FOCO = 'nfe_foco_pendente';
export function abrirNfe(abrirTela, id) {
  try { sessionStorage.setItem(CHAVE_NFE_FOCO, String(id)); } catch { /* sem storage: só abre a tela */ }
  abrirTela?.('nfe');
  window.dispatchEvent(new CustomEvent('nfe-focar', { detail: { id: Number(id) } }));
}

/** Nova aba do navegador com a tela NFe já pesquisando pelo número (como se o usuário tivesse digitado em "NFe nº"). */
export const CHAVE_NFE_BUSCA = 'nfe_busca_pendente';
export const urlNfePorNumero = (numero) => `${window.location.origin}${window.location.pathname}?nfe=${encodeURIComponent(String(numero))}`;
export const abrirNfeEmNovaAba = (numero) => window.open(urlNfePorNumero(numero), '_blank');
/** Número pedido na URL (?nfe=123), já tirado do endereço para não repetir ao recarregar. */
export function numeroNfeDaUrl() {
  try {
    const q = new URLSearchParams(window.location.search); const n = (q.get('nfe') || '').replace(/\D/g, '');
    if (!n) return '';
    q.delete('nfe'); const resto = q.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${resto ? `?${resto}` : ''}${window.location.hash}`);
    return n;
  } catch { return ''; }
}
