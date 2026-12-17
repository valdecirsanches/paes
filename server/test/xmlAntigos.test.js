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
