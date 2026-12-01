import test from 'node:test';
import assert from 'node:assert/strict';
import { DOCS } from './impressora.js';
import { escposImagem } from './rasterizar.js';

test('cupom da NFC-e sempre corta (destino de etiqueta tem "cortar" desmarcado)', () => {
  assert.equal(DOCS.nfce.cortar, true); assert.ok(DOCS.nfce.avanco >= 3);
  const im = { bits: new Uint8Array(8 * 10), altura: 10, bytesPorLinha: 8 };
  const comCorte = escposImagem(im, { cortar: true, avanco: DOCS.nfce.avanco });
  const fim = Array.from(comCorte.slice(-4)); assert.deepEqual(fim, [0x1d, 0x56, 0x42, 0x00]); // GS V 66 0 = avança e corta
  assert.notDeepEqual(Array.from(escposImagem(im, { cortar: false }).slice(-4)), [0x1d, 0x56, 0x42, 0x00]);
});
