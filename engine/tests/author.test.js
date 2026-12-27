'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { lib, fragmentPage, makeCourse } = require('./tools/helpers');
const { reviewPacket } = lib('review');
const { svg, figure } = lib('trace');
const model = require('../../visuals/transit-static.json');

test('The blind packet withholds structured hints and solutions and ties the key to the lesson revision', () => {
  function plan(answer) {
    const root = makeCourse({
      'lesson.html': fragmentPage(`<div id="answer-is-b" class="quiz" data-answer="${answer}">
    <p>Choose 中英 <span class="math">a+b</span></p><pre data-lang="text"><code>x
  y</code></pre><ol><li>one</li><li>two</li></ol><div class="hint"><p>hint-only</p></div>
    <div class="explain"><p>secret</p></div></div>`)
    });
    return lib('check').checkCourse(root).lessons;
  }
  const lessons = plan('b');
  const blind = reviewPacket(lessons);
  const key = reviewPacket(lessons, true);
  assert.equal(blind.edition, key.edition);
  assert.notEqual(blind.edition, reviewPacket(plan('a')).edition);
  assert.doesNotMatch(JSON.stringify(blind), /answer-is|hint-only|secret|"key"/);
  assert.match(blind.questions[0].prompt, /中英 \$a\+b\$\n+x\n  y/);
  assert.deepEqual(blind.questions[0].choices, ['one', 'two']);
  assert.equal(key.questions[0].key.answer, 'b');
  assert.equal(key.questions[0].key.explanation, 'secret');
});

test('Review identifies omitted media and does not disclose nested solutions', () => {
  const root = makeCourse({
    'lesson.html': fragmentPage(
      '<div class="quiz"><figure><svg viewBox="0 0 10 10" role="img" aria-label="secret"><text>secret</text></svg></figure><p>Why?</p><details><summary>Expand</summary>secret</details><div class="explain">secret</div></div>'
    )
  });
  const { questions } = reviewPacket(lib('check').checkCourse(root).lessons);
  assert.deepEqual(questions[0].needsContext, ['media', 'disclosure']);
  assert.doesNotMatch(questions[0].prompt, /secret/);
});
test('Timeline uses one scale across intervals and both static layouts', () => {
  for (const width of [230, 316, 632, 1100]) {
    const spans = [...svg(model, width).matchAll(/data-span="\d+"[^>]*? x="([^"]+)" y="[^"]+" width="([^"]+)"/g)].map(
      (m) => m.slice(1).map(Number)
    );
    assert.equal(spans.length, 4);
    assert.ok(Math.abs(spans[0][1] * 2 - spans[2][1]) < 0.003);
    spans.slice(1).forEach(([x], i) => assert.ok(Math.abs(x - spans[i][0] - spans[i][1]) < 0.003));
  }
  assert.equal(figure(model).match(/<svg /g).length, 2);
  assert.throws(() => svg({ ...model, domain: [0, 8] }), /Step 4/);
  assert.throws(() => svg({ ...model, domain: [0, 1e8] }), /pixel/);
  assert.ok(svg({ ...model, unit: '<&' }).includes('&lt;&amp;'));
});

test('A reviewer can distinguish exponents, indices, cells and table rows without opening the solution', () => {
  const root = makeCourse({
    'lesson.html': fragmentPage(
      '<div class="quiz" data-answer="a"><p>Read a<sub>2</sub><span class="note">hidden proof</span></p><div class="callout note"><p>Use g = 10.</p></div><div class="cells"><span>2</span><span>5</span></div><table><tr><td>X</td><td>Y</td></tr><tr><td>3</td><td>7</td></tr></table><ol><li>2<sup>3</sup></li><li>23</li></ol></div>'
    )
  });
  const [q] = reviewPacket(lib('check').checkCourse(root).lessons).questions;
  assert.deepEqual(q.choices, ['2^{3}', '23']);
  assert.match(q.prompt, /a_\{2\}[\s\S]+g = 10[\s\S]+2 \| 5[\s\S]+X\tY\n3\t7/);
  assert.doesNotMatch(q.prompt, /hidden proof/);
  assert.deepEqual(q.needsContext, ['sidenote', 'cells', 'table']);
});
