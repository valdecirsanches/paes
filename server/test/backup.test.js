import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { enviaBackup, divideArquivo } from '../src/services/uploadSky9.js';
import { validaConfig, ultimoHorarioDevido, nomeArquivo, PADRAO, maquinaPermitida, ipPermitido, executarRotina, enviarArquivo } from '../src/services/backup.js';

const servidor = async (status = 200) => {
  const recebidos = [];
  const s = http.createServer((req, res) => { const c = []; req.on('data', (x) => c.push(x)); req.on('end', () => { recebidos.push({ url: req.url, tipo: req.headers['content-type'], corpo: Buffer.concat(c).toString('latin1') }); res.statusCode = status; res.end('{"ok":true}'); }); });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${s.address().port}/upload/`, recebidos, fecha: () => new Promise((r) => s.close(r)) };
};
const arq = (n, tam) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-')); const f = path.join(d, n); fs.writeFileSync(f, Buffer.alloc(tam, 65)); return f; };

test('envio: multipart com os campos file e destino (levpao/db/AAAA-MM-DD), como o sky9-backup', async () => {
  const s = await servidor();
  try {
    const r = await enviaBackup(arq('levpao_new-20261208-020000.sql.gz', 1000), { url: s.url, pastaData: '2026-12-08', partesMB: 100, tentativas: 1 });
    assert.equal(r.destino, 'levpao/db/2026-12-08'); assert.equal(r.arquivos, 1);
    assert.equal(s.recebidos.length, 1); assert.match(s.recebidos[0].tipo, /^multipart\/form-data; boundary=/);
    assert.match(s.recebidos[0].corpo, /name="file"; filename="levpao_new-20261208-020000\.sql\.gz"/);
    assert.match(s.recebidos[0].corpo, /name="destino"\r\n\r\nlevpao\/db\/2026-12-08\r\n/);
  } finally { await s.fecha(); }
});
test('envio: arquivo maior que o limite vai em partes .part-NNN + manifesto, todas na mesma pasta de data', async () => {
  const s = await servidor();
  try {
    const f = arq('b-20261208-020000.sql.gz', 2.5 * 1024 * 1024);
    const r = await enviaBackup(f, { url: s.url, pastaData: '2026-12-08', partesMB: 1, tentativas: 1 });
    assert.equal(r.arquivos, 4); // 3 partes + manifesto
    const nomes = s.recebidos.map((x) => /filename="([^"]+)"/.exec(x.corpo)[1]);
    assert.deepEqual(nomes, ['b-20261208-020000.sql.gz.part-001', 'b-20261208-020000.sql.gz.part-002', 'b-20261208-020000.sql.gz.part-003', 'b-20261208-020000.sql.gz.manifest.txt']);
    assert.ok(s.recebidos.every((x) => x.corpo.includes('levpao/db/2026-12-08')));
  } finally { await s.fecha(); }
});
test('envio: HTTP de erro vira falha (o backup fica pendente) e tenta o número de vezes configurado', async () => {
  const s = await servidor(500);
  try {
    await assert.rejects(enviaBackup(arq('x-20261208-020000.sql.gz', 10), { url: s.url, pastaData: '2026-12-08', tentativas: 2, esperaMs: 1 }), /HTTP 500/);
    assert.equal(s.recebidos.length, 2);
  } finally { await s.fecha(); }
});
test('partes: juntar as partes devolve o arquivo original byte a byte', () => {
  const f = arq('z.sql.gz', 3 * 1024 * 1024 + 123); const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-'));
  const { partes } = divideArquivo(f, 1024 * 1024, d);
  assert.equal(partes.length, 4);
  assert.ok(Buffer.concat(partes.map((p) => fs.readFileSync(p))).equals(fs.readFileSync(f)));
});
test('config: valida dias, horários, manter, destino e endereço do upload', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'bkp-'));
  const ok = validaConfig({ ativo: true, pasta, dias: [1, 3, 3, 9], horas: ['14:00', '02:00'], manter: 5 });
  assert.deepEqual(ok.dias, [1, 3]); assert.deepEqual(ok.horas, ['02:00', '14:00']); assert.equal(ok.enviar, true); assert.equal(ok.uploadDestino, 'levpao/db'); assert.equal(ok.partesMB, 50);
  assert.equal(validaConfig({ ativo: true, pasta, dias: [1], horas: ['02:00'], manter: 7, partesMB: 100 }).partesMB, 90); // 100 salvo antes é reduzido (Cloudflare 413)
  for (const ruim of [{ horas: ['25:00'] }, { manter: 0 }, { dias: [] }, { uploadUrl: 'ftp://x' }, { uploadDestino: '../x' }, { partesMB: -3 }]) {
    assert.throws(() => validaConfig({ ativo: true, pasta, dias: [1], horas: ['02:00'], manter: 7, ...ruim }), { status: 422 }, JSON.stringify(ruim));
  }
  assert.throws(() => validaConfig({ ativo: true, pasta: 'relativa', dias: [1], horas: ['02:00'], manter: 7 }), /caminho completo/);
});
test('agendador: horário devido mais recente (dia da semana, vários horários, servidor parado)', () => {
  const cfg = { ...PADRAO, dias: [1, 2, 3, 4, 5], horas: ['02:00', '14:00'] };
  // terça 2026-12-08 15:30 em Brasília (18:30Z) → devido 14:00 de hoje
  assert.equal(ultimoHorarioDevido(cfg, new Date('2026-12-08T18:30:00Z')), '2026-12-08 14:00');
  // terça 01:00 → ainda não deu 02:00 de hoje: vale o 14:00 de segunda
  assert.equal(ultimoHorarioDevido(cfg, new Date('2026-12-08T04:00:00Z')), '2026-12-07 14:00');
  // sábado 10:00 → último útil: sexta 14:00
  assert.equal(ultimoHorarioDevido(cfg, new Date('2026-12-05T13:00:00Z')), '2026-12-04 14:00');
});
test('nome do arquivo segue o sky9-backup: {banco}-{AAAAMMDD-HHmmss}.sql.gz', () => {
  assert.match(nomeArquivo(), /^[\w]+-\d{8}-\d{6}\.sql\.gz$/);
});

test('só roda no 192.168.10.50: em outra máquina a rotina manual e o envio são recusados', async () => {
  const antes = { ip: process.env.BACKUP_IP_PERMITIDO, host: process.env.BACKUP_IP_HOST };
  try {
    delete process.env.BACKUP_IP_HOST;
    assert.equal(ipPermitido(), '192.168.10.50');
    process.env.BACKUP_IP_PERMITIDO = '10.255.255.254'; // IP que esta máquina não tem
    assert.equal(maquinaPermitida(), false);
    await assert.rejects(executarRotina('manual'), { status: 403, message: /só funciona no servidor 10\.255\.255\.254/ });
    await assert.rejects(enviarArquivo('x-20261208-020000.sql.gz'), { status: 403 });
    process.env.BACKUP_IP_HOST = '10.255.255.254'; // Docker: IP do servidor declarado no .env
    assert.equal(maquinaPermitida(), true);
  } finally { for (const [k, v] of [['BACKUP_IP_PERMITIDO', antes.ip], ['BACKUP_IP_HOST', antes.host]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
});
