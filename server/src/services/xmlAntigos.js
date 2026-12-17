// XMLs do sistema antigo que estão numa pasta do SERVIDOR (ex.: /home/sanches/levpao/Arqs/NFe/202007/NFe/<chave>-nfe.xml).
// Dentro do Docker a pasta precisa estar montada (docker-compose.yml: XML_ANTIGOS_DIR). Só se lê dentro das pastas liberadas.
import path from 'node:path';
import { readFile, writeFile, stat, mkdir } from 'node:fs/promises';
import { baseGravacao } from './caminhosNfe.js';
import { baseArquivos } from './arquivosApi.js';

export const PASTA_XML_PADRAO = '/home/sanches/levpao'; // a mesma que o docker-compose.yml monta quando XML_ANTIGOS_DIR não é definido
export const xmlAntigosDir = () => String(process.env.XML_ANTIGOS_DIR || PASTA_XML_PADRAO).trim().replace(/[\\/]+$/, '');

// Pasta principal configurada na tela (vale para sempre; guardada junto dos XMLs do app, no volume do Docker). Tem prioridade sobre XML_ANTIGOS_DIR.
const arqPasta = () => path.join(baseGravacao(), '.pasta-xml-antigos.json');
export async function lerPastaXml() {
  try { return String(JSON.parse(await readFile(arqPasta(), 'utf8')).pasta ?? '').trim(); } catch { return ''; }
}
/** Grava (ou limpa, se vazio) a pasta principal. Precisa ser uma pasta absoluta existente no servidor. */
export async function gravarPastaXml(valor) {
  const v = String(valor ?? '').trim().replace(/^["']|["']$/g, '').replace(/[\\/]+$/, '');
  const erro = (m) => Object.assign(new Error(m), { status: 422 });
  if (v) {
    if (!path.isAbsolute(v)) throw erro('Informe o caminho completo da pasta no servidor (começa com /).');
    let ok = false; try { ok = (await stat(v)).isDirectory(); } catch { /* não existe */ }
    if (!ok) throw erro(`A pasta ${v} não existe no servidor. Se ele roda em Docker, a pasta precisa estar montada (XML_ANTIGOS_DIR no docker-compose).`);
  }
  await mkdir(path.dirname(arqPasta()), { recursive: true });
  await writeFile(arqPasta(), JSON.stringify({ pasta: v }, null, 2));
  return v;
}
/** Pastas onde o app procura/lê XML: a configurada na tela, XML_ANTIGOS_DIR, a da API e a de gravação do app. */
export async function raizesXml() {
  return [await lerPastaXml(), xmlAntigosDir(), baseArquivos(), baseGravacao()].filter(Boolean).map((r) => path.resolve(r));
}

/** Lê um XML por caminho completo, só se estiver dentro de uma pasta liberada. Erros com status e texto claros. */
export async function lerXmlPorCaminho(caminho, raizes) {
  raizes ??= await raizesXml();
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
