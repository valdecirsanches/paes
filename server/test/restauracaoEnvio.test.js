import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import zlib from 'node:zlib';
import restauracao from '../src/routes/restauracao.js';

// envio em pedaços (limite de 100 MB por pedido do Cloudflare): só a etapa de envio + análise, sem tocar no banco
const sobe = async () => {
  const app = express();
  app.use((req, _res, next) => { req.user = { usuario: 'SANCHES', id: 1 }; next(); });
  app.use('/r', restauracao);
  app.use((e, _req, res, _next) => res.status(e.status ?? 500).json({ message: e.message }));
  const srv = await new Promise((ok) => { const s = app.listen(0, () => ok(s)); });
  const base = `http://127.0.0.1:${srv.address().port}/r`;
  return { base, fim: () => srv.close() };
};
const post = (u, corpo) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: corpo });
const espera = async (base) => { for (let i = 0; i < 50; i++) { const s = await (await fetch(`${base}/status`)).json(); if (!['analisando', 'enviando'].includes(s.fase)) return s; await new Promise((r) => setTimeout(r, 50)); } throw new Error('analise travou'); };

test('envio em partes: junta na ordem e analisa como um arquivo só', async () => {
  const { base, fim } = await sobe();
  try {
    const sql = 'CREATE TABLE `a` (id int);\nINSERT INTO `a` VALUES (1),(2);\nCREATE TABLE `b` (id int);\nINSERT INTO `b` VALUES (3);\n';
    const gz = zlib.gzipSync(Buffer.from(sql)); const meio = Math.floor(gz.length / 2);
    const nome = 'x.sql.gz'; const q = (i, n) => `${base}/enviar?nome=${nome}&seq=${i}&total=${n}`;
    let r = await post(q(0, 3), gz.subarray(0, 5)); assert.equal(r.status, 200);
    r = await post(q(2, 3), gz.subarray(meio)); assert.equal(r.status, 409); // fora de ordem
    r = await post(q(0, 3), gz.subarray(0, 5)); assert.equal(r.status, 200); // recomeça
    r = await post(q(1, 3), gz.subarray(5, meio)); assert.equal(r.status, 200);
    r = await post(q(2, 3), gz.subarray(meio)); assert.equal(r.status, 200);
    const s = await espera(base);
    assert.equal(s.fase, 'pronto'); assert.equal(s.analise.totalTabelas, 2); assert.equal(s.analise.inserts, 2);
    assert.equal((await fetch(`${base}/cancelar`, { method: 'POST' })).status, 200);
  } finally { fim(); }
});

test('envio único (total=1) e parâmetros inválidos', async () => {
  const { base, fim } = await sobe();
  try {
    assert.equal((await post(`${base}/enviar?nome=y.sql&seq=1&total=1`, 'x')).status, 422);
    assert.equal((await post(`${base}/enviar?nome=y.txt&seq=0&total=1`, 'x')).status, 422);
    const r = await post(`${base}/enviar?nome=y.sql`, 'CREATE TABLE t (id int);\nINSERT INTO t VALUES (1);\n'); assert.equal(r.status, 200);
    assert.equal((await espera(base)).fase, 'pronto');
    await fetch(`${base}/cancelar`, { method: 'POST' });
  } finally { fim(); }
});
