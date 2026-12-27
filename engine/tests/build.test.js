'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const TEMPLATE = path.join(ROOT, 'template');
test('Distribution matches source without mutating the checkout', () => {
  execFileSync(process.execPath, [path.join(ROOT, 'engine', 'build.js'), '--check']);
  const zlib = require('node:zlib');
  for (const [key, paths] of Object.entries({
    draw: ['template/tools/lib/drawing.js'],
    trace: ['template/tools/lib/trace.js'],
    ui: ['engine/src/visual/ui.css', 'engine/src/visual/drawing.css', 'engine/src/visual/trace.css']
  })) {
    const bundle = fs.readFileSync(path.join(TEMPLATE, 'vendor/visual', key + '.js'), 'utf8');
    const binary = Buffer.from(bundle.match(/"([A-Za-z0-9+/=]+)"/)[1], 'base64');
    const actual = zlib.gunzipSync(binary).toString().replace(/\r\n/g, '\n');
    const expected = paths
      .map((file) => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n'))
      .join('');
    assert.equal(actual, expected, `${key} run npm run build:notes`);
  }
});

test('The runtime is a classic script', () => {
  const app = fs.readFileSync(path.join(TEMPLATE, 'app.js'), 'utf8');
  assert.doesNotMatch(app, /^(import|export)\b/m);
});

test('Runtime contains no empty catch blocks or debugging statements', () => {
  const app = fs.readFileSync(path.join(TEMPLATE, 'app.js'), 'utf8');
  assert.doesNotMatch(app, /catch\s*(\([^)]*\))?\s*\{\s*\}/);
  assert.doesNotMatch(app, /console\.(log|debug)|debugger/);
});

test('All stylesheet fonts resolve', () => {
  const css = fs.readFileSync(path.join(TEMPLATE, 'zhixu.css'), 'utf8');
  const fonts = [...css.matchAll(/url\(["']?(fonts\/[\w.-]+)["']?\)/g)].map((match) => match[1]);
  assert.ok(fonts.length >= 3);
  for (const font of fonts) assert.ok(fs.existsSync(path.join(TEMPLATE, font)), `Missing ${font}`);
});

test('Required vendor files are present', () => {
  for (const file of ['vendor/katex/katex.min.js', 'vendor/katex/katex.min.css', 'vendor/highlight/highlight.min.js']) {
    assert.ok(fs.existsSync(path.join(TEMPLATE, file)), `Missing ${file}`);
  }
});

test('Engine and template versions match', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'engine', 'package.json'), 'utf8'));
  const version = fs.readFileSync(path.join(TEMPLATE, 'VERSION'), 'utf8').trim();
  assert.ok(/^\d+\.\d+\.\d+/.test(version), `Invalid version: ${version}`);
  assert.strictEqual(version, pkg.version);
});

test('Distributed MIT license matches the repository', () => {
  const license = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');
  assert.strictEqual(fs.readFileSync(path.join(TEMPLATE, 'LICENSE'), 'utf8'), license);
});
