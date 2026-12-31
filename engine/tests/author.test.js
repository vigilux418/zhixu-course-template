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

test('Worked problems hide disclosures, trailing debriefs and metadata. Unsplit examples stay on the manual list.', () => {
  const root = makeCourse({
    'lesson.html': fragmentPage(`<div id="secret" class="example" data-title="secret">
      <p>Find x<sup>2</sup>.</p>
      <details><summary>secret shortcut</summary><p>hidden hint</p></details>
      <details class="answer"><summary>secret</summary><p>four</p></details><p>secret debrief</p></div>
      <div class="example"><p>secret inline solution</p></div>
      <div class="quiz" data-answer="4"><p>2 + 2?</p><details><summary>secret</summary><p>four</p></details></div>`)
  });
  const { lessons } = lib('check').checkCourse(root);
  const quiz = reviewPacket(lessons);
  const blind = reviewPacket(lessons, false, true);
  const key = reviewPacket(lessons, true, true);
  assert.equal(quiz.questions.length, 1);
  assert.equal(blind.edition, key.edition);
  assert.notEqual(quiz.edition, key.edition);
  assert.doesNotMatch(JSON.stringify([blind, quiz]), /secret|four|hidden hint|lesson.html/);
  assert.equal(blind.manualExamples, 1);
  assert.equal(key.manual[0].file, 'lesson.html');
  assert.deepEqual(
    blind.questions,
    key.questions.map(({ key, ...q }) => q)
  );
  assert.equal(key.questions[0].key.explanation, 'four');
  assert.match(key.questions[0].key.hint, /hidden hint/);
  assert.match(blind.questions[0].prompt, /Find x\^\{2\}/);
  assert.deepEqual(blind.questions[0].needsContext, ['section', 'disclosure', 'trailing content']);
});

test('Audit locates late prerequisites, manual proofs and changes to saved quiz identities', () => {
  const { audit } = lib('audit');
  const { writeFileSync } = require('node:fs');
  const path = require('node:path');
  const root = makeCourse({
    'lesson.html': fragmentPage(`<p id="old">Use <dfn>tau</dfn>.</p>
       <details><summary>Proof</summary><p>Step</p></details>
       <div class="quiz" id="stable" data-answer="1"><p>One?</p></div>
       <div class="quiz" data-answer="2"><p>Two?</p></div>`),
    'next.html': fragmentPage('<p><dfn data-def="A unit">tau</dfn></p>')
  });
  const scope = () => lib('check').checkCourse(root);
  const baseline = audit(scope());
  const items = baseline.lessons[0].sections[1].points;
  assert.match(items.find((p) => p.kind === 'later definition').note, /next.html:/);
  assert.ok(items.some((p) => p.kind === 'manual disclosure'));
  const file = path.join(root, 'audit.json');
  writeFileSync(file, JSON.stringify(baseline));
  assert.deepEqual(audit(scope(), file).changes, { lost: [], regrade: [], reread: [], added: [] });
  writeFileSync(
    path.join(root, 'lesson.html'),
    fragmentPage('<div class="quiz" id="stable" data-answer="3"><p>One?</p></div>')
  );
  const { changes } = audit(scope(), file);
  assert.deepEqual(changes.lost, ['lesson.html#old', 'lesson.html quiz ' + baseline.lessons[0].questions[1].id]);
  assert.deepEqual(changes.regrade, ['lesson.html quiz stable']);
  assert.deepEqual(changes.reread, ['lesson.html']);
  assert.throws(() => audit(scope(), path.join(root, 'next.html')), /Cannot read baseline/);
  writeFileSync(file, JSON.stringify({ ...baseline, scope: 'selection', lessons: baseline.lessons.slice(0, 1) }));
  assert.throws(() => audit(scope(), file), /full course baseline/);
});

test('Tasks inside solutions cannot surface independently. Follow-ups remain visible to editors.', () => {
  const root = makeCourse({
    'lesson.html': fragmentPage(`<div class="quiz" data-answer="8">Given x=4.<p>Double x?</p>
    <div class="explain"><div class="example"><p>secret</p><details class="answer"><summary>Solution</summary>secret</details></div></div>
    <p>secret debrief</p></div>
    <details class="answer"><summary>Other solution</summary><div class="quiz" data-answer="5"><p>secret</p></div></details>
    <div hidden><div class="quiz" data-answer="2"><p>secret</p></div></div>
    <div class="quiz" data-answer="a"><p>One?</p><ol hidden><li>secret</li><li>Two</li></ol></div>
    <div class="quiz" data-answer="0"><details><summary>secret</summary>secret</details></div>`)
  });
  const course = lib('check').checkCourse(root);
  for (const examples of [false, true]) {
    const blind = reviewPacket(course.lessons, false, examples);
    assert.doesNotMatch(JSON.stringify(blind), /secret/);
    assert.equal(blind.manualQuizzes, 4);
    assert.equal(blind.questions.length, 1);
    assert.match(blind.questions[0].prompt, /Given x=4/);
    assert.deepEqual(blind.questions[0].needsContext, ['trailing content']);
  }
  const map = lib('audit').audit(course).lessons[0].sections[1].points;
  assert.equal(map.filter((p) => p.kind === 'manual quiz').length, 4);
  assert.ok(map.some((p) => p.kind === 'manual follow-up'));
});
