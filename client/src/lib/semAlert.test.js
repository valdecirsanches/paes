import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const varre = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? varre(p) : /\.(jsx?|tsx?)$/.test(n) && !/\.test\./.test(n) ? [p] : []; });

test('nunca usar alert/confirm/prompt do navegador: sempre toastr (components/toast.jsx)', () => {
  const ruins = [];
  for (const f of varre(new URL('..', import.meta.url).pathname)) {
    readFileSync(f, 'utf8').split('\n').forEach((l, i) => { if (/(^|[^.\w])(window\.)?(alert|confirm|prompt)\(/.test(l.replace(/\/\/.*$/, '')) && !/^\s*(\*|\/\/)/.test(l)) ruins.push(`${f}:${i + 1}`); });
  }
  assert.deepEqual(ruins, []);
});
