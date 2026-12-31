'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { lib, fragmentPage, makeCourse, problemsOf } = require('./helpers');

const fields =
  'data-transfer="b.html#next" data-revisit="a.html#part" data-decision="Choose   a side" data-contrast="Reverse the inequality."';
const quiz = (id, attrs = '') => `<div class="quiz" id="${id}" data-answer="3" ${attrs}><p>Count?</p></div>`;
const source = quiz('first', fields);
const target = quiz('next');
const pages = (one, two) => ({ 'a.html': fragmentPage(one), 'b.html': fragmentPage(two) });

test('The index and private audit agree on transfer pairs without giving away the contrast or changing grades', () => {
  const run = (first) => lib('build').generate(makeCourse(pages(first, target)));
  const built = run(source);
  assert.deepEqual(built.result.problems, []);
  const read = (result) => JSON.parse(result.outputs.get('course/data.js').slice('window.ZHIXU_DATA = '.length, -2));
  const { lessons, search } = read(built);
  const pair = {
    from: 'first',
    toFile: 'b.html',
    to: 'next',
    viaFile: 'a.html',
    via: 'part',
    decision: 'Choose a side',
    contrast: 'Reverse the inequality.',
    questions: [
      { prompt: 'Count?', choices: [] },
      { prompt: 'Count?', choices: [] }
    ]
  };
  assert.deepEqual(lessons['a.html'].transfers, [pair]);
  assert.equal(lessons['b.html'].transfers, undefined);
  assert.deepEqual(lib('audit').audit(built).lessons[0].transfers, [pair]);
  assert.deepEqual(lessons['a.html'].quizVersions, read(run(quiz('first'))).lessons['a.html'].quizVersions);
  const review = lib('review').reviewPacket(built.lessons);
  assert.equal(review.questions.length, 2);
  assert.doesNotMatch(JSON.stringify([review, search]), /Choose|Reverse/);
});

test('Pair validation requires complete, reachable, non-overlapping tasks in course order', () => {
  const same = source.replace('b.html', 'a.html');
  assert.deepEqual(problemsOf(pages(same + target, '')), []);
  for (const [one, two = target] of [
    [source.replace(fields, 'data-transfer="#next"')],
    [`<p ${fields}>Misplaced</p>`],
    [source.replace('id="first"', '')],
    [source.replace('Choose   a side', 'x'.repeat(65))],
    [source.replace('Reverse the inequality.', ' ')],
    [source.replace('b.html#next', 'b.html#next#extra')],
    [source.replace('a.html#part', 'b.html#part')],
    [source.replace('a.html#part', 'a.html#first')],
    [target + same],
    [source + quiz('other', fields)],
    [source, quiz('next', fields.replace('#next', '#last')) + quiz('last')],
    [source, target.replace('class="quiz"', 'class="quiz&#160;on"')],
    [source, target.replace('<p>', '<p popover>')],
    [source, target.replace('</div>', '<ol inert><li>1</li><li>3</li></ol></div>').replace('answer="3"', 'answer="b"')],
    [source, target.replace('</div>', '<ol><li>1</li><li inert>3</li></ol></div>').replace('answer="3"', 'answer="b"')],
    [source, target.replace('id="next"', 'id="next" hidden')],
    [source, target.replace('data-answer="3"', '').replace('</div>', '<p class="explain">Three</p></div>')],
    [source, `<div class="tabs"><div data-tab="A">A</div><div data-tab="B">${target}</div></div>`]
  ]) {
    assert.ok(
      problemsOf(pages(one, two)).some((p) => p.rule === 'quiz/transfer' && p.level === 'error'),
      one + two
    );
  }
});

test('Broken links fail the build and export without publishing a dead route', () => {
  const root = makeCourse(pages(source, '<p>No target</p>'));
  const result = lib('build').generate(root);
  assert.equal(result.result.ok, false);
  assert.doesNotMatch(result.outputs.get('course/data.js'), /"transfers"/);
  assert.equal(lib('pack').pack(root).file, null);
});
