// Procura o XML de uma NF-e pela chave numa pasta escolhida no navegador (<input webkitdirectory>).
// O navegador só entrega a lista; lemos apenas os arquivos necessários (nome com a chave; senão, o conteúdo dos .xml pequenos).
const MAX_LER = 3000; const MAX_BYTES = 400 * 1024;

/** arquivos: File[] (name, size, webkitRelativePath, text()). Devolve { arquivo, como, vistos, xmls } — arquivo null se não achou. */
export async function achaXmlNaPasta(arquivos, chave) {
  const k = String(chave ?? '').replace(/\D/g, '');
  const lista = Array.from(arquivos ?? []);
  const xmls = lista.filter((f) => /\.xml$/i.test(f.name));
  const res = { arquivo: null, como: '', vistos: lista.length, xmls: xmls.length, lidos: 0 };
  if (k.length !== 44) return { ...res, erro: 'A nota não tem chave de acesso de 44 dígitos.' };
  const porNome = xmls.filter((f) => f.name.includes(k));
  if (porNome.length) {
    // prefere o XML autorizado (…-nfe.xml / procNFe) a outros arquivos com a chave (ex.: eventos, -nfe sem protocolo)
    const rank = (f) => (/-nfe\.xml$/i.test(f.name) ? 0 : /procnfe/i.test(f.name) ? 1 : 2);
    res.arquivo = [...porNome].sort((a, b) => rank(a) - rank(b))[0]; res.como = 'pelo nome do arquivo';
    return res;
  }
  for (const f of xmls.filter((x) => x.size <= MAX_BYTES).slice(0, MAX_LER)) {
    res.lidos += 1;
    try { if ((await f.text()).includes(k)) { res.arquivo = f; res.como = 'pelo conteúdo do XML'; return res; } } catch { /* segue */ }
  }
  return res;
}
