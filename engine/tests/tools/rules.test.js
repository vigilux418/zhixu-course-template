'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { lib, pad, fragmentPage, courseSource, makeCourse, problemsOf, rulesOf } = require('./helpers');
const { CASES, LESSON, F, lines, code } = require('./rule-cases');

test('All validation rules distinguish valid and invalid fixtures', () => {
  for (const { rule, level = 'error', bad, good } of CASES) {
    bad.forEach((files, i) =>
      assert.ok(
        problemsOf(files).some((p) => p.rule === rule && p.level === level),
        `${rule} missed invalid fixture ${i + 1}`
      )
    );
    good.forEach((files, i) => assert.deepEqual(problemsOf(files), [], `${rule} rejected valid fixture ${i + 1}`));
  }
});

test('Diagnostics include source position, severity, rule and message', () => {
  const [problem] = problemsOf(F('<p>当 a < b 时</p>'));
  assert.deepEqual(Object.keys(problem), ['file', 'line', 'col', 'level', 'rule', 'message']);
  assert.deepEqual(
    [problem.file, problem.line, problem.col, problem.level, problem.rule],
    [LESSON, 16, 8, 'error', 'html/lt']
  );
});

test('Unclosed div errors point to the opening line', () => {
  const problems = problemsOf(F(lines('<div class="callout note">', '<p>提示。</p>')));
  assert.deepEqual(
    problems.map((problem) => [problem.rule, problem.line, problem.col]),
    [['html/unclosed', 16, 1]]
  );
});

test('Code text is not interpreted as HTML or external assets', () => {
  const fragment = lines(
    code('python', [
      'one = 1',
      'style = "bold"',
      'onclick = handler',
      `${pad(4)}if a &lt; b &amp;&amp; c:`,
      `${pad(8)}pass`
    ]),
    code('css', ['.logo { background: url(logo@2x.png); }', '@import url("https://example.com/font.css");']),
    code('html', [
      '&lt;img src="https://example.com/a.png" onload="go()" style="x"&gt;',
      '&lt;script&gt;alert(1)&lt;/script&gt;'
    ]),
    '<p>行内：<code>one = 1</code>、<code>style = "bold"</code>、<code>a &lt; b &amp;&amp; c</code>、<code>url(logo@2x.png)</code>。</p>'
  );
  assert.deepEqual(problemsOf(F(fragment)), []);
});

test('Report only the first unescaped code or math delimiter', () => {
  const page = F(
    lines(
      code('cpp', ['std::vector<int> v;', 'if (a < b && c) x = &y;']),
      '<p>行内 <code>vector<int></code> 与公式 <span class="math">x<y</span>。</p>',
      '<p class="unknown-class">后面的问题照样能查出来，位置也是对的。</p>'
    )
  );
  const problems = problemsOf(page);
  assert.deepEqual(
    problems.map((problem) => [problem.rule, problem.line, problem.col]),
    [
      ['code/unescaped', 16, 39],
      ['class/unknown', 19, 4]
    ]
  );
  assert.match(problems[0].message, /Found 7 unescaped/);
});

test('Escaped source columns map to the on-disk text', () => {
  const line = '<p>行内 <code>a<b</code> 与 <code>c&d</code>，然后 <span class="unknown-class">这里</span>。</p>';
  const problems = problemsOf(F(line));
  assert.deepEqual(
    problems.map((problem) => [problem.rule, problem.line, problem.col]),
    [
      ['code/unescaped', 16, line.indexOf('a<b') + 2],
      ['class/unknown', 16, line.indexOf('class=') + 1]
    ]
  );
});

test('Math syntax diagnostics locate the exact character', () => {
  const problems = problemsOf(F(lines('<div class="math">', 'a &lt; b \\\\', 'c = \\frac{1}{', '</div>')));
  assert.deepEqual(
    problems.map((problem) => [problem.rule, problem.line, problem.col]),
    [['math/syntax', 19, 1]]
  );
  const inline = problemsOf(F('<p>公式 <span class="math">a &lt; b \\oops</span></p>'));
  assert.deepEqual(
    inline.map((problem) => [problem.rule, problem.line, problem.col]),
    [['math/syntax', 16, 35]]
  );
  assert.match(inline[0].message, /\\oops/);
});

test('Report every incorrectly indented line', () => {
  const block = code('python', [
    'def f():',
    `${pad(4)}a = 1`,
    `${pad(4)}b = 2`,
    `${pad(4)}c = 3`,
    `${pad(4)}d = 4`,
    `${pad(3)}return a`,
    `${pad(1)}# 结束`
  ]);
  const problems = problemsOf(F(block));
  assert.deepEqual(
    problems.map((problem) => [problem.rule, problem.level, problem.line, problem.col]),
    [
      ['code/indent', 'warning', 21, 1],
      ['code/indent', 'warning', 22, 1]
    ]
  );
});

test('Unknown classes suggest the closest match', () => {
  const [problem] = problemsOf(F('<div class="callot note"><p>文字</p></div>'));
  assert.match(problem.message, /callout/);
  const [unrelated] = problemsOf(F('<p class="completely-unknown">文字</p>'));
  assert.doesNotMatch(unrelated.message, /Did you mean/);
});

test('Missing glyphs are grouped by file with a 20-character limit', () => {
  const rare = Array.from({ length: 25 }, (_, index) => String.fromCodePoint(0x20000 + index));
  const problems = problemsOf(F(lines(`<p>${rare.join('')}</p>`, `<p>${rare[0]}</p>`)));
  assert.deepEqual(rulesOf(problems), ['font/coverage']);
  assert.deepEqual([problems[0].line, problems[0].col], [16, 4]);
  assert.ok(problems[0].message.includes(rare[19]) && !problems[0].message.includes(rare[20]));
  assert.match(problems[0].message, /25/);
});

test('Sort by manifest order and source position', () => {
  const courseJs =
    'window.ZHIXU_COURSE = { id: "test", title: "测试", units: [{ lessons: ["b.html", "a.html", "ghost.html"] }] };\n';
  const problems = problemsOf({
    'course/course.js': courseJs,
    'a.html': F('<p>x < y</p>\n<p>R&D</p>')[LESSON],
    'b.html': F('<p>R&D 与 a < b</p>')[LESSON],
    'c.html': F('<p>没登记</p>')[LESSON]
  });
  assert.deepEqual(
    problems.map((problem) => [problem.file, problem.rule]),
    [
      ['course/course.js', 'course/missing-file'],
      ['b.html', 'html/amp'],
      ['b.html', 'html/lt'],
      ['a.html', 'html/lt'],
      ['a.html', 'html/amp'],
      ['c.html', 'course/unlisted']
    ]
  );
  assert.deepEqual([problems[0].line, problems[0].col], [1, courseJs.indexOf('ghost.html') + 1]);
});

test('Exclude the index from validation and allow links to it', () => {
  const problems = problemsOf({
    [LESSON]: F('<p><a href="index.html">回到首页</a></p>')[LESSON],
    'index.html': '<p>不合规 <b>'
  });
  assert.deepEqual(problems, []);
});

test('Keep local image and link targets inside the course', () => {
  const outer = makeCourse({
    'outside.png': 'png',
    'inner/course/course.js': courseSource({ id: 'inner', title: '里面的课', units: [{ lessons: [LESSON] }] }),
    [`inner/${LESSON}`]: fragmentPage(
      '<p><a href="../outside.png">外面的文件</a></p><figure><img src="../outside.png" alt="外面的图"></figure>'
    )
  });
  const { problems } = lib('check').checkCourse(path.join(outer, 'inner')).result;
  assert.deepEqual(rulesOf(problems), ['link/target', 'img/src']);
});

const ONE_LISTED = courseSource({ id: 'test', title: '测试课程', units: [{ lessons: [LESSON] }] });
const summarized = (problems) => problems.map((problem) => [problem.file, problem.level, problem.rule]);

test('Validate unregistered pages without counting them', () => {
  const { result } = lib('check').checkCourse(
    makeCourse({
      'course/course.js': ONE_LISTED,
      [LESSON]: fragmentPage('<p>正文。</p>'),
      'draft.html': fragmentPage('<pre data-lang="cpp"><code>std::vector<int> v;</code></pre>')
    })
  );
  assert.deepEqual(summarized(result.problems), [
    ['draft.html', 'error', 'course/unlisted'],
    ['draft.html', 'error', 'code/unescaped']
  ]);
  assert.deepEqual([result.ok, result.errors, result.warnings, result.lessons], [false, 2, 0, 1]);
});

test('Valid unregistered pages produce a single registration error', () => {
  const draft = fragmentPage(
    lines(
      '<figure id="fig-draft">',
      '<svg viewBox="0 0 1 1" role="img" aria-label="图"></svg>',
      '<figcaption>草稿里的图</figcaption>',
      '</figure>',
      `<p>见<a href="#fig-draft"></a>、<a href="#part"></a>与<a href="${LESSON}"></a>。</p>`
    )
  );
  const problems = problemsOf({
    'course/course.js': ONE_LISTED,
    [LESSON]: fragmentPage('<p>正文。</p>'),
    'draft.html': draft
  });
  assert.deepEqual(summarized(problems), [['draft.html', 'error', 'course/unlisted']]);
});

test('Validate lesson files even if the manifest is invalid', () => {
  const problems = problemsOf({
    'course/course.js': 'window.ZHIXU_COURSE = ;\n',
    'draft.html': fragmentPage('<p>a < b</p>')
  });
  assert.deepEqual(summarized(problems), [
    ['course/course.js', 'error', 'course/shape'],
    ['draft.html', 'error', 'course/unlisted'],
    ['draft.html', 'error', 'html/lt']
  ]);
});

test('Registered lessons cannot link to unregistered pages', () => {
  const problems = problemsOf({
    'course/course.js': ONE_LISTED,
    [LESSON]: fragmentPage('<p><a href="draft.html"></a> 与 <a href="draft.html#part">草稿的小节</a></p>'),
    'draft.html': fragmentPage('<p>草稿。</p>')
  });
  assert.deepEqual(summarized(problems), [
    [LESSON, 'error', 'link/empty'],
    [LESSON, 'error', 'link/target'],
    ['draft.html', 'error', 'course/unlisted']
  ]);
});
