'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fragmentPage, lessonPage, problemsOf } = require('./helpers');
const { lines, F } = require('./rule-cases');

const brief = (problems) => problems.map((problem) => [problem.rule, problem.line]);

test('Suppress cascading diagnostics after a missing closing tag', () => {
  const page = lessonPage(
    lines(
      '<section id="a">',
      '<h2>第一节</h2>',
      '<p>正文。</p>',
      '<section id="b">',
      '<h2>第二节</h2>',
      '<p class="unknown-class">结构之外的问题照样报告。</p>',
      '</section>',
      '<section class="recap">',
      '<h2>本讲小结</h2>',
      '<ul><li>结论。</li></ul>',
      '</section>'
    )
  );
  const problems = problemsOf({ 'lesson.html': page });
  assert.deepEqual(brief(problems), [
    ['html/unclosed', 14],
    ['class/unknown', 19]
  ]);
  assert.match(problems[0].message, /Unclosed <section>.*Fix this first.*Suppressed 5/);
});

test('Report independent structural errors', () => {
  const page = lessonPage(
    lines('<section id="a">', '<h2>第一节</h2>', '<section id="b">', '<h2>嵌套</h2>', '</section>', '</section>')
  );
  assert.deepEqual(brief(problemsOf({ 'lesson.html': page })), [
    ['section/nested', 16],
    ['section/h2', 17]
  ]);
});

test('Map common callout aliases to supported types', () => {
  const problems = problemsOf(
    F(
      lines(
        '<div class="callout tip"><p>提示。</p></div>',
        '<div class="callout warning"><p>提示。</p></div>',
        '<div class="callout fancy"><p>不认识的类型。</p></div>'
      )
    )
  );
  assert.deepEqual(brief(problems), [
    ['callout/type', 16],
    ['callout/type', 17],
    ['callout/type', 18]
  ]);
  assert.match(problems[0].message, /^Replace tip with insight\./);
  assert.match(problems[1].message, /^Replace warning with pitfall\./);
  assert.match(problems[2].message, /^Use a <div>/);
  assert.ok(problems.every((problem) => !/Did you mean/.test(problem.message)));
});

test('Explain ordered lists used in question prompts', () => {
  const steps = '<ol><li>x = 1</li><li>x = x + 1</li></ol>';
  const fill = (list) =>
    lines('<div class="quiz" data-answer="2|二">', '<p>下面两步之后，x 等于几？</p>', list, '</div>');
  const self = (list) =>
    lines(
      '<div class="quiz">',
      '<p>按顺序说出两步：</p>',
      list,
      '<div class="explain"><p>参考答案。</p></div>',
      '</div>'
    );

  for (const quiz of [fill(steps), self(steps)]) {
    const [problem, ...rest] = problemsOf(F(quiz));
    assert.equal(problem.rule, 'quiz/answer');
    assert.match(problem.message, /direct <ol> defines options/);
    assert.match(problem.message, /Wrap the <ol> in a <div>/);
    assert.deepEqual(rest, []);
  }
  assert.deepEqual(problemsOf(F(lines(fill(`<div>${steps}</div>`), self(`<div>${steps}</div>`)))), []);
});

test('Identify unsupported KaTeX glyphs by code point', () => {
  const hidden = problemsOf({
    'lesson.html': fragmentPage(`<p><span class="math">a ${String.fromCharCode(12)} b</span></p>`)
  });
  assert.equal(hidden.length, 1);
  assert.match(hidden[0].message, /Unsupported KaTeX character U\+000C \(invisible\)/);
});
