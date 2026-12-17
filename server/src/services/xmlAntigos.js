// XMLs do sistema antigo que estão numa pasta do SERVIDOR (ex.: /home/sanches/levpao/Arqs/NFe/202007/NFe/<chave>-nfe.xml).
// Dentro do Docker a pasta precisa estar montada (docker-compose.yml: XML_ANTIGOS_DIR). Só se lê dentro das pastas liberadas.
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { baseGravacao } from './caminhosNfe.js';
import { baseArquivos } from './arquivosApi.js';

export const xmlAntigosDir = () => String(process.env.XML_ANTIGOS_DIR ?? '').trim().replace(/[\\/]+$/, '');
/** Pastas onde o app pode procurar/ler XML (a de XMLs antigos, a da API e a de gravação do app). */
export const raizesXml = () => [xmlAntigosDir(), baseArquivos(), baseGravacao()].filter(Boolean).map((r) => path.resolve(r));

/** Lê um XML por caminho completo, só se estiver dentro de uma pasta liberada. Erros com status e texto claros. */
export async function lerXmlPorCaminho(caminho, raizes = raizesXml()) {
  const c = String(caminho ?? '').trim().replace(/^["']|["']$/g, '');
  const erro = (status, message) => Object.assign(new Error(message), { status });
  if (!c) throw erro(422, 'Informe o caminho do arquivo XML.');
  if (/^[A-Za-z]:[\\/]/.test(c) || c.startsWith('\\\\')) throw erro(422, `"${c}" é um caminho do Windows; o servidor só lê pastas dele. Use 📎 Anexar XML (escolher o arquivo) ou copie o XML para a pasta de XMLs antigos do servidor.`);
  if (!/\.xml$/i.test(c)) throw erro(422, 'O arquivo precisa ser .xml.');
  const p = path.resolve(c);
  if (!raizes.some((r) => p === r || p.startsWith(`${r}${path.sep}`))) {
    throw erro(403, `O servidor só lê XML dentro de: ${raizes.join(', ') || '(nenhuma pasta liberada)'}. Defina XML_ANTIGOS_DIR no .env/compose (e monte a pasta no Docker) para liberar a pasta dos XMLs antigos.`);
  }
  try { return await readFile(p); } catch (e) { throw erro(404, `Não achei o arquivo ${p} no servidor (${e.code ?? e.message}). Se o servidor roda em Docker, confira se a pasta está montada (XML_ANTIGOS_DIR).`); }
}
