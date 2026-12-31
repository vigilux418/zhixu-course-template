'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { lib, problemsIn } = require('./tools/helpers');
const { svg, figure } = lib('drawing');

const plot = { kind: 'lines', alt: 'Measurements', x: [0, 10], y: [0, 10] };
const vectors = { kind: 'projection', alt: 'Projection onto u', vector: [3, 4], onto: [2, 1], radius: 6 };
const pathOf = (image, role) => image.match(new RegExp(`<path d="([^"]+)" data-line="${role}"`))?.[1];
const vectorOf = (image, name) => {
  const tag = image.match(new RegExp(`<g data-vector="${name}"[^>]+>`))[0];
  return Object.fromEntries(
    [...tag.matchAll(/data-([a-z-]+)="([^"]+)"/g)].map(([, key, n]) => [key, key === 'zero' ? n === 'true' : Number(n)])
  );
};
const near = (actual, expected, tolerance = 0.015) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected}`);
const curve = (series, domain = {}) => pathOf(svg({ ...plot, ...domain, series: [{ name: 'f', ...series }] }), 'curve');

test('Segment clipping preserves crossings, gaps and reversed order, even at extreme magnitudes', () => {
  const extent = Number.MAX_VALUE;
  assert.equal(
    curve({
      points: [
        [-extent, -extent],
        [extent, extent]
      ]
    }),
    curve({ fn: 'linear' })
  );
  const reverse = curve({
    points: [
      [12, 12],
      [-2, -2]
    ]
  });
  assert.match(reverse, /^M[0-9.]+ 42L35 300$/);
  const cut = curve({ points: [[0, 1], [1, 12], [2, 12], [3, 1], null, [7, 5], [9, 5]] });
  assert.equal(cut.match(/M/g).length, 3);
  assert.doesNotMatch(cut, /42L[0-9.]+ 42/);
  assert.throws(
    () =>
      curve({
        points: [
          [1, 11],
          [3, 20]
        ]
      }),
    /does not intersect/
  );
});

test('Built-in branches retain vertical tangents, clipped logarithms and narrow visible bands', () => {
  const log = curve({ fn: 'log2' }, { x: [0, 8], y: [-20, 3] });
  assert.match(log, /^M[0-9.]+ 300L/);
  assert.match(log, / 42$/);
  assert.match(curve({ fn: 'sqrt' }, { x: [-3, 17], y: [0, 4] }), /^M[0-9.]+ 300L/);
  const square = curve({ fn: 'square' }, { x: [-20, 20], y: [1, 4] });
  assert.equal(square.match(/M/g).length, 2);
  const peak = curve({ fn: 'sin' }, { x: [0, Math.PI], y: [0.999999, 1] });
  assert.match(peak, / 42/);
  assert.throws(() => curve({ fn: 'cos' }, { x: [0, 1e6] }), /trigonometric/);
});

test('Ticks preserve differences at large offsets and share exponents at tiny scales', () => {
  for (const domain of [
    [1e12, 1e12 + 5],
    [0.001, 0.0011],
    [1e-200, 1.5e-200],
    [-1e308, 1e308],
    [1, 1 + Number.EPSILON]
  ]) {
    const image = svg({ ...plot, x: domain, y: domain, series: [{ name: 'x', fn: 'linear' }] }, 230);
    assert.doesNotMatch(image, /NaN|Infinity|undefined/);
    const labels = [...image.matchAll(/text-anchor="end" data-type="axis">([^<]+)</g)].map((m) => m[1]);
    assert.ok(labels.length >= 2);
    assert.ok(image.match(/text-anchor="middle" data-type="axis"/g).length >= 2);
    assert.equal(new Set(labels).size, labels.length);
    assert.match(image, /data-type="title"/);
  }
});

test('Compact plots reflow long multilingual names and keep a key for tied endpoints', () => {
  const names = ['这是一个超过窄屏宽度的中文系列名称', 'WWW WWW WWW WWW WWW', 'f < g', '测量值 & 近似值', 'v'];
  const image = svg(
    {
      ...plot,
      series: names.map((name) => ({ name, fn: 'linear' })),
      xTitle: 'Horizontal measurement in milliseconds'
    },
    230
  );
  assert.equal(image.match(/data-key=/g).length, 5);
  assert.match(image, /f &lt; g/);
  assert.match(image, /测量值 &amp; 近似值/);
  const labels = svg({ ...plot, series: ['a', 'b', 'c', 'd', 'e'].map((name) => ({ name, fn: 'linear' })) });
  const ys = [...labels.matchAll(/ y="([\d.]+)" text-anchor="start" data-type="label"/g)]
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b);
  assert.equal(ys.length, 5);
  ys.slice(1).forEach((y, i) => assert.ok(y - ys[i] >= 22));
});

test('Machine retains all directions and accepting states in dense narrow layouts', () => {
  const states = ['开始状态', '第二状态', '第三状态', '第四状态', '第五状态', '终止状态'];
  const edges = states.flatMap((from) => states.map((to) => ({ from, to, label: '读取 & 转移' }))).slice(0, 24);
  const spec = { kind: 'machine', alt: 'Transition relation', states, edges, accept: [states[0]], active: [states[0]] };
  for (const width of [230, 316, 632, 1600]) {
    const image = svg(spec, width);
    assert.equal(image.match(/data-state=/g).length, 6);
    assert.equal(image.match(/data-line="edge"/g).length, 25);
    assert.equal(image.match(/data-ring="accept"/g).length, 1);
    for (const { from, to } of edges) assert.ok(image.includes(`data-from="${from}" data-to="${to}"`));
  }
  assert.throws(() => svg({ ...spec, edges: [edges[0], edges[0]] }), /parallel/);
  assert.throws(() => svg({ ...spec, states: ['q', ' q '] }), /unique/);
});

test('Projection is orthogonal with one Cartesian scale, including negative and oblique vectors', () => {
  for (const width of [230, 316, 632]) {
    const image = svg(vectors, width);
    const p = vectorOf(image, 'projection');
    near(p.x, 4);
    near(p.y, 2);
    const [ox, oy] = pathOf(image, 'vector').slice(1).split('L')[0].split(' ').map(Number);
    near((p['end-x'] - ox) / 4, (oy - p['end-y']) / 2);
    near(p['origin-x'], ox);
    near(p['origin-y'], oy);
    near(p.scale, (p['end-x'] - ox) / 4);
    assert.ok(pathOf(image, 'right-angle'));
    assert.ok(pathOf(image, 'perpendicular'));
    const negative = vectorOf(svg({ ...vectors, vector: [-3, -4] }, width), 'projection');
    near(negative.x, -4);
    near(negative.y, -2);
  }
  const both = figure({ ...vectors, id: 'fig-u', caption: 'Compare v and p.' });
  assert.equal(both.match(/data-vector="projection"/g).length, 2);
});

test('Zero, parallel and ill-scaled vectors have distinct, finite constructions', () => {
  const perpendicular = svg({ ...vectors, vector: [1, -2] });
  assert.equal(vectorOf(perpendicular, 'projection').zero, true);
  assert.equal(vectorOf(perpendicular, 'vector').zero, false);
  for (const vector of [
    [0, 0],
    [4, 2],
    [-2, -1]
  ]) {
    const image = svg({ ...vectors, vector });
    assert.equal(pathOf(image, 'perpendicular'), undefined);
    assert.equal(pathOf(image, 'right-angle'), undefined);
    assert.equal(vectorOf(image, 'vector').zero, vector[0] === 0);
  }
  for (const k of [1e-200, 1e200]) {
    const image = svg({ ...vectors, vector: [3 * k, 4 * k], onto: [2 * k, k], radius: 6 * k });
    near(vectorOf(image, 'projection').x / k, 4);
    assert.doesNotMatch(image, /NaN|Infinity/);
  }
  assert.throws(() => svg({ ...vectors, onto: [0, 0] }), /nonzero/);
  assert.throws(() => svg({ ...vectors, radius: 2 }), /radius/);
  assert.throws(() => svg({ ...vectors, labels: ['u', 'u', 'p'] }), /distinct/);
});

test('A bypass cannot cross the label of a bidirectional pair', () => {
  const spec = {
    kind: 'machine',
    alt: 'Retry or bypass',
    states: ['A', 'B', 'C'],
    edges: [
      { from: 'A', to: 'B', label: 'go' },
      { from: 'B', to: 'A', label: 'retry' },
      { from: 'A', to: 'C', label: '0' }
    ]
  };
  for (const w of [230, 316, 632]) {
    const img = svg(spec, w);
    assert.equal(img.match(/data-from=/g).length, 3);
    assert.doesNotMatch(img, /d="M[^"]+C[^"]+" data-line="edge"/);
  }
});

test('Responsive drawings retain declared labels and directed relationships', () => {
  const frame = (
    layout,
    arrow = 'a b',
    value = '7'
  ) => `<svg data-drawing="${layout}" viewBox="0 0 160 40" role="img" aria-label="Transfer">
    <defs><marker id="tip-${layout}" orient="auto"><path d="M0 0L3 2L0 4Z"/></marker></defs>
    <g data-node="a"><rect width="30" height="30"/><text x="5" y="20">A</text></g>
    <g data-node="b"><rect x="130" width="30" height="30"/><text x="135" y="20" data-fact="value">${value}</text></g>
    <line x1="30" y1="15" x2="130" y2="15" marker-end="url(#tip-${layout})" data-arrow="${arrow}"/>
  </svg>`;
  const rules = (second) =>
    problemsIn(`<figure data-drawing>${frame('wide')}${second}<figcaption>Transfer</figcaption></figure>`).map(
      (p) => p.rule
    );
  assert.deepEqual(rules(frame('compact')), []);
  assert.ok(rules('').includes('svg/pair'));
  assert.ok(rules(frame('compact', 'b a')).includes('svg/mismatch'));
  assert.ok(rules(frame('compact', 'a b', '8')).includes('svg/mismatch'));
  assert.ok(rules(frame('compact', 'a c')).includes('svg/arrow'));
  assert.ok(rules(frame('compact').replace('#tip-compact', '#gone')).includes('svg/reference'));
});
