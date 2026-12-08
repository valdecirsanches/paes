import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { URL } from 'node:url';
import FormData from 'form-data';

/**
 * Envio do backup para o upload.sky9.com.br — mesmo protocolo do serviço sky9-backup (mysql-backup-service):
 * POST multipart/form-data em /upload/ com os campos "file" e "destino" (pasta no servidor, ex.: levpao/db/2026-12-08), sem autenticação.
 * Dump maior que `partesMB` é dividido em .part-001, .part-002… e enviado com um .manifest.txt de recomposição.
 */
export const URL_PADRAO = 'https://upload.sky9.com.br/upload/';
export const DESTINO_PADRAO = 'levpao/db';
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

/** form.submit (http/https nativo) calcula o Content-Length e funciona com o FastAPI do servidor; fetch/undici já deu erro de parsing nele. */
export function enviaUmaVez(url, caminho, destino, { campo = 'file', campoDestino = 'destino', timeoutMs = 600000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const form = new FormData();
    form.append(campo, fs.createReadStream(caminho), { filename: path.basename(caminho), knownLength: fs.statSync(caminho).size });
    form.append(campoDestino, destino);
    const req = form.submit({ protocol: u.protocol, host: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80), path: u.pathname + u.search, method: 'POST' }, (err, res) => {
      if (err) return reject(err);
      let corpo = '';
      res.on('data', (c) => { corpo += c.toString(); });
      res.on('end', () => (res.statusCode >= 200 && res.statusCode < 300 ? resolve({ status: res.statusCode, corpo }) : reject(new Error(`HTTP ${res.statusCode} ${res.statusMessage || ''} - ${corpo.slice(0, 300)}`))));
      res.on('error', reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`tempo esgotado (${Math.round(timeoutMs / 1000)} s)`)));
    req.on('error', reject);
  });
}

export async function enviaArquivo(url, caminho, destino, op = {}) {
  const { tentativas = 3, esperaMs = 5000 } = op; let ultimo;
  for (let i = 1; i <= tentativas; i++) {
    try { return await enviaUmaVez(url, caminho, destino, op); } catch (e) { ultimo = e; if (i < tentativas) await dorme(esperaMs); }
  }
  throw new Error(`${path.basename(caminho)}: ${ultimo?.message}`);
}

/** Divide em partes de até `bytes` (lê em blocos de 4 MB, sem carregar o arquivo na memória). */
export function divideArquivo(caminho, bytes, pasta) {
  const nome = path.basename(caminho); const total = fs.statSync(caminho).size;
  const n = Math.max(1, Math.ceil(total / bytes)); const larg = Math.max(3, String(n).length);
  const partes = []; const fd = fs.openSync(caminho, 'r'); const buf = Buffer.alloc(4 * 1024 * 1024);
  try {
    for (let i = 0; i < n; i++) {
      const p = path.join(pasta, `${nome}.part-${String(i + 1).padStart(larg, '0')}`); const out = fs.openSync(p, 'w'); let escrito = 0;
      try { while (escrito < bytes) { const l = fs.readSync(fd, buf, 0, Math.min(buf.length, bytes - escrito), null); if (l === 0) break; fs.writeSync(out, buf, 0, l); escrito += l; } } finally { fs.closeSync(out); }
      partes.push(p);
    }
  } finally { fs.closeSync(fd); }
  const manifesto = path.join(pasta, `${nome}.manifest.txt`);
  fs.writeFileSync(manifesto, [`# Backup dividido em ${n} parte(s)`, `# Arquivo original: ${nome}`, '', '# Para recompor (Linux/macOS):', `cat ${nome}.part-* > ${nome}`, `gunzip ${nome}`, '', '# Para recompor (Windows PowerShell):', `cmd /c "copy /b ${nome}.part-* ${nome}"`, '', `# As partes devem estar todas na mesma pasta. Ordem: .part-${'0'.repeat(larg - 1)}1 em diante.`, ''].join('\n'), 'utf8');
  return { partes, manifesto, total: n };
}

/**
 * Envia o backup para `${destinoBase}/${pastaData}`. Devolve { destino, arquivos }.
 * Lança erro se QUALQUER parte falhar (o chamador guarda como pendente e tenta de novo).
 */
export const MAX_PARTE_MB = 90;
export async function enviaBackup(caminho, { url = URL_PADRAO, destinoBase = DESTINO_PADRAO, pastaData, partesMB = 50, ...op }) {
  const destino = `${String(destinoBase).replace(/\/+$/, '')}/${pastaData}`;
  // o Cloudflare à frente do upload recusa requisição > 100 MB (HTTP 413): parte nunca passa de 90 MB, nem com 0/valor alto salvo
  const limite = Math.min(partesMB > 0 ? partesMB : MAX_PARTE_MB, MAX_PARTE_MB) * 1024 * 1024;
  if (!limite || fs.statSync(caminho).size <= limite) { await enviaArquivo(url, caminho, destino, op); return { destino, arquivos: 1 }; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'paes-envio-'));
  try {
    const { partes, manifesto } = divideArquivo(caminho, limite, tmp);
    for (const p of [...partes, manifesto]) await enviaArquivo(url, p, destino, op);
    return { destino, arquivos: partes.length + 1 };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
