import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { declaracoes, classifica, semDefiner, analisa, executa } from '../src/services/restoreSql.js';

const lista = async (txt, tam = 7) => { // entrega em pedacinhos para provar que a divisão não depende do tamanho do bloco
  const out = []; const b = Buffer.from(txt, 'utf8');
  async function* ch() { for (let i = 0; i < b.length; i += tam) yield b.subarray(i, i + tam); }
  for await (const s of declaracoes(ch())) out.push(s);
  return out;
};

test('divide por ; respeitando textos, escapes, comentários e acentos partidos entre blocos', async () => {
  const sql = `-- cabeçalho; com ponto e vírgula
/* bloco; comum */
INSERT INTO t VALUES ('a;b', "c;d", 'it''s; ok', 'barra\\\\', 'aspa\\'; ainda texto');
# outro comentário; aqui
UPDATE t SET x = 'ação — çã' WHERE id = 1; /*!40101 SET NAMES utf8mb4 */;
SELECT 1-- fim
FROM dual;`;
  for (const tam of [1, 3, 7, 64, 100000]) {
    const r = await lista(sql, tam);
    assert.equal(r.length, 4, `tam ${tam}: ${JSON.stringify(r)}`);
    assert.match(r[0], /^INSERT INTO t VALUES \('a;b', "c;d", 'it''s; ok'/);
    assert.match(r[0], /'aspa\\'; ainda texto'\)$/);
    assert.match(r[1], /'ação — çã'/);
    assert.match(r[2], /^\/\*!40101 SET NAMES utf8mb4 \*\/$/);
    assert.match(r[3], /^SELECT 1\s+FROM dual$/);
  }
});
test('DELIMITER (triggers e rotinas) vira um único comando', async () => {
  const r = await lista(`DELIMITER ;;
CREATE TRIGGER tg BEFORE INSERT ON t FOR EACH ROW BEGIN SET NEW.a = 1; SET NEW.b = 2; END;;
DELIMITER ;
INSERT INTO t VALUES (1);
`, 11);
  assert.equal(r.length, 2);
  assert.match(r[0], /BEGIN SET NEW\.a = 1; SET NEW\.b = 2; END$/);
  assert.equal(r[1], 'INSERT INTO t VALUES (1)');
});
test('classifica: aceita restauração normal e recusa o que foge dela', () => {
  const b = 'levpao_new';
  assert.equal(classifica('INSERT INTO `tb_x` VALUES (1)', b).tabela, 'tb_x');
  assert.equal(classifica('CREATE TABLE `tb_y` (id int)', b).tabela, 'tb_y');
  assert.ok(classifica('/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */', b).ok);
  assert.ok(classifica('/*!40000 ALTER TABLE `t` DISABLE KEYS */', b).ok);
  assert.ok(classifica('LOCK TABLES `t` WRITE', b).ok);
  assert.ok(classifica('USE `levpao_new`', b).ok);
  assert.ok(classifica('CREATE DATABASE /*!32312 IF NOT EXISTS*/ `levpao_new`', b).ok);
  for (const ruim of ['USE outro', 'CREATE DATABASE `outro`', 'DROP DATABASE levpao_new', 'GRANT ALL ON *.* TO x', 'CREATE USER x', 'SET GLOBAL max_connections=1', 'SET PASSWORD = 1',
    "LOAD DATA INFILE '/etc/passwd' INTO TABLE t", "SELECT 1 INTO OUTFILE '/tmp/x'", 'SHUTDOWN', 'FLUSH PRIVILEGES', 'CALL algo()', 'DROP USER x', 'INSTALL PLUGIN x SONAME "y"']) {
    assert.equal(classifica(ruim, b).ok, false, ruim);
  }
  // texto dentro de um INSERT não é confundido com comando perigoso
  assert.ok(classifica("INSERT INTO t VALUES ('use outro; into outfile; load data')", b).ok);
});
test('semDefiner tira o DEFINER do dump (view/trigger/rotina)', () => {
  assert.equal(semDefiner('CREATE DEFINER=`root`@`localhost` TRIGGER tg BEFORE INSERT ON t FOR EACH ROW SET NEW.a=1').replace(/\s+/g, ' '), 'CREATE TRIGGER tg BEFORE INSERT ON t FOR EACH ROW SET NEW.a=1');
  assert.equal(semDefiner('INSERT INTO t VALUES (1)'), 'INSERT INTO t VALUES (1)');
});
const dump = `-- dump
/*!40101 SET NAMES utf8mb4 */;
DROP TABLE IF EXISTS \`a\`;
CREATE TABLE \`a\` (id int);
INSERT INTO \`a\` VALUES (1),(2);
CREATE TABLE \`b\` (id int);
INSERT INTO \`b\` VALUES (3);
`;
const arquivo = (txt, gz = false) => { const d = mkdtempSync(path.join(tmpdir(), 'rs-')); const f = path.join(d, gz ? 'x.sql.gz' : 'x.sql'); writeFileSync(f, gz ? gzipSync(txt) : txt); return f; };
test('analisa: conta, lista as tabelas e lê .gz sem tocar no banco', async () => {
  for (const gz of [false, true]) {
    const r = await analisa(arquivo(dump, gz), 'levpao_new');
    assert.deepEqual(r.tabelas, ['a', 'b']); assert.equal(r.inserts, 2); assert.equal(r.proibidos.length, 0); assert.equal(r.semDados, false);
  }
  const ruim = await analisa(arquivo(`${dump}GRANT ALL ON *.* TO x;\nUSE outro;`), 'levpao_new');
  assert.equal(ruim.proibidos.length, 2); assert.match(ruim.proibidos[0].motivo, /não permitido/);
  assert.equal((await analisa(arquivo('-- só comentário\n'), 'levpao_new')).semDados, true);
});
const poolFalso = (falhaEm = null) => { const log = []; let destruida = false;
  const c = { query: async (q) => { if (falhaEm && q.includes(falhaEm)) throw Object.assign(new Error('x'), { sqlMessage: 'Duplicate entry' }); log.push(q); }, destroy: () => { destruida = true; } };
  return { log, get destruida() { return destruida; }, pool: { getConnection: async () => c } }; };
test('executa: roda comando a comando numa conexão própria e a descarta no fim', async () => {
  const p = poolFalso();
  const r = await executa({ pool: p.pool, caminho: arquivo(dump), banco: 'levpao_new' });
  assert.equal(r.erro, null); assert.equal(r.tabelas, 2); assert.equal(r.inserts, 2);
  assert.ok(p.log.includes('DROP TABLE IF EXISTS `a`')); assert.ok(p.log.includes('SET FOREIGN_KEY_CHECKS=1')); assert.equal(p.destruida, true);
});
test('executa: para no primeiro erro e diz qual comando falhou; recusa comando proibido antes de executar', async () => {
  const p = poolFalso('VALUES (3)');
  const r = await executa({ pool: p.pool, caminho: arquivo(dump), banco: 'levpao_new' });
  assert.equal(r.erro.n, 6); assert.match(r.erro.mensagem, /Duplicate/); assert.equal(p.destruida, true);
  const q = poolFalso();
  const r2 = await executa({ pool: q.pool, caminho: arquivo(`${dump}DROP DATABASE levpao_new;`), banco: 'levpao_new' });
  assert.match(r2.erro.mensagem, /DROP DATABASE/); assert.ok(!q.log.some((x) => /DROP DATABASE/.test(x)));
});
test('executa: cancelado() interrompe entre os comandos', async () => {
  const p = poolFalso(); let n = 0;
  const r = await executa({ pool: p.pool, caminho: arquivo(dump), banco: 'levpao_new', cancelado: () => ++n > 3 });
  assert.equal(r.cancelado, true); assert.ok(p.log.length < 6);
});
