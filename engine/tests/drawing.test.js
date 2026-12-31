'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { lib, makeCourse } = require('./tools/helpers');
const { svg, figure } = lib('drawing');
const { drawFigure, readVisual, decodeVisualPayload } = lib('visual');
const root = path.resolve(__dirname, '../..');
const growth = require('../../visuals/growth.json');

test('Series share a scale and retain clipping and discontinuities', () => {
  const image = svg(growth);
  const endPoints = [...image.matchAll(/<circle cx="([^"]+)" cy="([^"]+)"/g)].map((m) => m.slice(1).map(Number));
  const [[u, v], [squareX, squareY], [x, y]] = endPoints;
  assert.equal(x, u);
  assert.equal(y, squareY);
  assert.ok(Math.abs(((300 - v) / (300 - y)) * 20 - Math.log2(20)) < 0.002);
  assert.ok(Math.abs(((squareX - 35) / (x - 35)) * 20 - Math.sqrt(20)) < 0.01);
  const broken = svg({ ...growth, series: [{ name: '样本', points: [[0, 0], [1, 1], null, [2, 2], [3, 3]] }] });
  assert.match(broken, /d="M[^"]+L[^"]+M[^"]+L[^"]+" data-line="curve"/);
  assert.throws(() => svg({ ...growth, x: [2, 2] }), /ascending order/);
  assert.throws(() => svg({ ...growth, series: [{ name: 'x', fn: 'unknown' }] }), /built-in function/);
});

test('State diagrams distinguish acceptance from activity and escape labels', () => {
  const spec = {
    kind: 'machine',
    id: 'dfa',
    states: ['甲', '乙'],
    active: ['乙'],
    accept: ['甲'],
    alt: '示意',
    caption: '两个状态',
    edges: [{ from: '甲', to: '乙', label: '<a>' }]
  };
  const result = figure(spec);
  assert.equal(result.match(/data-ring="active"/g).length, 2);
  assert.equal(result.match(/data-ring="accept"/g).length, 2);
  assert.ok(result.includes('&lt;a&gt;'));
  assert.throws(() => svg({ ...spec, start: '丙' }), /Unknown state/);
});

test('Drawing replaces only the requested figure and matches the example sources', () => {
  const expected = figure(growth);
  const dir = makeCourse({
    'plot.json': JSON.stringify(growth),
    'a.html': '<main><figure id="fig-growth"></figure></main>'
  });
  drawFigure(dir, 'plot.json', { into: 'a.html' });
  assert.equal(fs.readFileSync(path.join(dir, 'a.html'), 'utf8'), `<main>${expected}</main>`);
  assert.throws(() => drawFigure(dir, 'plot.json', { out: '../plot.html' }), /inside the course/);
  assert.ok(
    fs
      .readFileSync(path.join(root, '03-time-complexity.html'), 'utf8')
      .replace(/\r\n/g, '\n')
      .includes(expected.replace('<figure ', '<figure data-source="visuals/growth.json" '))
  );
  const lesson = fs.readFileSync(path.join(root, '02-binary-search.html'), 'utf8');
  const html = decodeVisualPayload(lesson.match(/data-zx-visual="([^"]+)"/)[1]).html;
  assert.ok(
    html.replace(/\r\n/g, '\n') === readVisual(root, 'visuals/binary.json').html.replace(/\r\n/g, '\n'),
    'Regenerate the binary search visual'
  );
  assert.deepEqual(readVisual(root, 'visuals/parity.json').libs, ['ui', 'draw']);
});

test('The current rejecting state remains a single circle', () => {
  const spec = {
    kind: 'machine',
    alt: 'Parity',
    states: ['even', 'odd'],
    edges: [],
    accept: ['even'],
    active: ['odd']
  };
  const image = svg(spec, 316);
  const state = (id) => image.split(`data-state="${id}"`)[1].split('</g>')[0];
  assert.equal(state('odd').match(/<circle /g).length, 1);
  assert.equal(state('even').match(/<circle /g).length, 2);
  assert.match(state('odd'), /data-ring="active"/);
});

test('Refuse ambiguous or unclosed figure replacements without changing the lesson', () => {
  for (const original of [
    '<main><figure id="fig-growth">missing end</main>',
    '<main><figure id="fig-growth"></figure><div id="fig-growth"></div></main>'
  ]) {
    const dir = makeCourse({ 'plot.json': JSON.stringify(growth), 'a.html': original });
    assert.throws(() => drawFigure(dir, 'plot.json', { into: 'a.html' }), /one complete/);
    assert.throws(() => drawFigure(dir, 'plot.json', { out: 'a.html' }), /overwrite/);
    assert.equal(fs.readFileSync(path.join(dir, 'a.html'), 'utf8'), original);
  }
});
