import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lerXmlPorCaminho } from '../src/services/xmlAntigos.js';

test('lerXmlPorCaminho: lê só .xml dentro das pastas liberadas', async () => {
  const raiz = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), 'xa-')));
  const f = path.join(raiz, 'Arqs/NFe/202007/NFe/35200703707154000106550010000179131037229390-nfe.xml');
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '<nfeProc/>');
  assert.equal((await lerXmlPorCaminho(f, [raiz])).toString(), '<nfeProc/>');
  assert.equal((await lerXmlPorCaminho(`"${f}"`, [raiz])).toString(), '<nfeProc/>'); // aspas coladas do Explorer
  await assert.rejects(lerXmlPorCaminho('/etc/passwd.xml', [raiz]), (e) => e.status === 403);
  await assert.rejects(lerXmlPorCaminho(`${raiz}/../fora.xml`, [raiz]), (e) => e.status === 403);
  await assert.rejects(lerXmlPorCaminho(`${raiz}/x.txt`, [raiz]), (e) => e.status === 422);
  await assert.rejects(lerXmlPorCaminho(`${raiz}/nao-existe.xml`, [raiz]), (e) => e.status === 404);
  await assert.rejects(lerXmlPorCaminho('N:/EDSMonitorPLUS/Arqs/x-nfe.xml', [raiz]), (e) => e.status === 422 && /Windows/.test(e.message));
  await assert.rejects(lerXmlPorCaminho('', [raiz]), (e) => e.status === 422);
  await assert.rejects(lerXmlPorCaminho(f, []), (e) => e.status === 403); // nenhuma pasta liberada
});

test('pasta configurada vale para sempre e a busca varre as subpastas', async () => {
  const { gravarPastaXml, lerPastaXml, raizesXml } = await import('../src/services/xmlAntigos.js');
  const { achaXmlLocal } = await import('../src/services/danfeLocal.js');
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'app-')); const velho = fs.mkdtempSync(path.join(os.tmpdir(), 'velho-'));
  const antes = process.env.NFE_XML_DIR; process.env.NFE_XML_DIR = app;
  try {
    assert.equal(await lerPastaXml(), '');
    await assert.rejects(gravarPastaXml('relativa/x'), (e) => e.status === 422);
    await assert.rejects(gravarPastaXml(path.join(velho, 'nao-existe')), (e) => e.status === 422);
    assert.equal(await gravarPastaXml(`${velho}/`), velho);
    assert.equal(await lerPastaXml(), velho);
    assert.ok((await raizesXml()).includes(path.resolve(velho)));
    const K = '35200703707154000106550010000179131037229390';
    const d = path.join(velho, 'Arqs/NFe/202007/NFe'); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, `${K}-cce.xml`), '<evento/>'); fs.writeFileSync(path.join(d, `${K}-nfe.xml`), '<nfeProc/>');
    assert.equal((await achaXmlLocal({ chave: K, bases: [velho] })).toString(), '<nfeProc/>'); // prefere o -nfe.xml ao evento
    assert.equal(await gravarPastaXml(''), ''); assert.equal(await lerPastaXml(), '');
  } finally { if (antes === undefined) delete process.env.NFE_XML_DIR; else process.env.NFE_XML_DIR = antes; }
});
