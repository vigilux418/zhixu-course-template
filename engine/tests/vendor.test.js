'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const KATEX = path.join(__dirname, '..', '..', 'template', 'vendor', 'katex');

test('KaTeX references only bundled fonts', () => {
  const css = fs.readFileSync(path.join(KATEX, 'katex.min.css'), 'utf8');
  const urls = [...css.matchAll(/url\(([^)]+)\)/g)].map((match) => match[1]);
  assert.ok(urls.length > 0, 'Expected bundled fonts');
  assert.deepStrictEqual(
    urls.filter((url) => !fs.existsSync(path.join(KATEX, url))),
    []
  );
});
