'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createHash } = require('node:crypto');
const { lib, pad, lessonPage, section, fragmentPage, courseSource, makeCourse, rulesOf } = require('./helpers');
const { lines, code } = require('./rule-cases');

const { build } = lib('build');

const SVG =
  '<svg viewBox="0 0 10 10" role="img" aria-label="示意"><rect width="10" height="10"/><text x="5" y="8">坐标标签</text></svg>';
const figure = (attrs, caption) =>
  lines(`<figure${attrs}>`, SVG, caption ? `<figcaption>${caption}</figcaption>` : '', '</figure>');
const table = (attrs, caption) =>
  `<table${attrs}>${caption ? `<caption>${caption}</caption>` : ''}<tr><td>格</td></tr></table>`;
const RECAP = lines(
  '<section class="recap">',
  '<h2>本讲小结</h2>',
  '<ul>',
  '<li>算法是明确的步骤。</li>',
  '</ul>',
  '</section>'
);

const FIRST = lessonPage(
  lines(
    '<p class="lead">从菜谱说起。</p>',
    '<ul class="goals">',
    '<li>说出算法的定义</li>',
    '</ul>',
    section(
      lines(
        '<p><dfn data-def="解决一类问题的明确步骤。">算法</dfn>无处不在。</p>',
        figure('', ''),
        figure(' id="fig-flow"', '流程'),
        table('', ''),
        table(' id="tab-compare"', '比较')
      ),
      'what'
    ),
    section(
      lines(
        '<div class="example" id="ex-first">',
        '<p>例题一。</p>',
        '<details class="answer"><summary>解答</summary><p>解答的内容不进搜索。</p></details>',
        '</div>',
        '<div class="example"><p>例题二，没有 id。</p></div>',
        '<div class="stepper">',
        figure(' id="frame-one"', '第一帧'),
        figure('', '第二帧'),
        '</div>',
        figure(' id="fig-after"', '演示之后的图')
      ),
      'steps'
    ),
    RECAP
  )
);

const SECOND = lessonPage(
  lines(
    section(
      lines(
        '<p>回顾<dfn>算法</dfn>，再看<dfn data-def="每次排除一半的查找方法。">二分查找</dfn>与<a href="01-first.html#fig-flow"></a>。</p>',
        '<div class="math" id="eq-mid">m = \\lfloor (l + r) / 2 \\rfloor</div>',
        '<div class="math">a \\lt b</div>',
        '<p>行内公式 <span class="math" id="inline-math">O(\\log n)</span> 不编号。</p>',
        '<div class="math" id="eq-cost">T(n) = T(n / 2) + 1</div>',
        figure(' id="fig-halving"', '区间减半'),
        code('python', ['def search(items, target):', `${pad(4)}return -1`, '']),
        '<div class="quiz" data-answer="b">',
        '<p>每次排除多少？</p>',
        '<ol><li>一个</li><li>一半</li></ol>',
        '<p class="hint">提示不进搜索。</p>',
        '<div class="explain"><p>解析不进搜索。</p></div>',
        '</div>',
        '<div class="quiz"><p>为什么要求有序？</p><div class="explain"><p>参考答案。</p></div></div>'
      ),
      'idea'
    )
  )
);

const han = (count) => '字'.repeat(count);
const THIRD = fragmentPage(
  lines(
    `<p>${han(600)}</p>`,
    `<p>${'word '.repeat(220)}</p>`,
    code(
      'text',
      Array.from({ length: 20 }, (_, index) => `line ${index + 1}`)
    ),
    '<div class="quiz"><p>自评题。</p><div class="explain"><p>参考答案。</p></div></div>'
  )
);

const COURSE = {
  id: 'algorithms',
  title: '算法 & 问题求解',
  subtitle: '从零开始 <学>',
  description: '三讲建立"直觉"。',
  author: '示例',
  units: [
    { title: '建立直觉', description: '先看例子。', lessons: ['01-first.html', '02-second.html'] },
    { title: '度量', lessons: ['03-third.html'] }
  ]
};

function makeSample() {
  return makeCourse({
    'course/course.js': courseSource(COURSE),
    '01-first.html': FIRST,
    '02-second.html': SECOND,
    '03-third.html': THIRD
  });
}

function makeSampleBuilt() {
  const root = makeSample();
  build(root);
  return root;
}

function readData(root) {
  const source = fs.readFileSync(path.join(root, 'course', 'data.js'), 'utf8');
  const prefix = 'window.ZHIXU_DATA = ';
  assert.ok(source.startsWith(prefix) && source.endsWith(';\n'));
  const json = source.slice(prefix.length, -2);
  const data = JSON.parse(json);
  assert.equal(json, JSON.stringify(data, null, 2));
  return data;
}

test('The sample course generates both files without diagnostics', () => {
  const root = makeSample();
  const { result, generated, escaped } = build(root);
  assert.deepEqual(result, { ok: true, errors: 0, warnings: 0, lessons: 3, problems: [], notes: [] });
  assert.deepEqual(generated, ['index.html', 'course/data.js']);
  assert.deepEqual(escaped, []);
});

test('Lesson metadata contains titles, sections, labels and quiz totals', () => {
  const { lessons } = readData(makeSampleBuilt());
  assert.deepEqual(Object.keys(lessons), ['01-first.html', '02-second.html', '03-third.html']);
  assert.deepEqual(lessons['01-first.html'], {
    title: '测试讲',
    description: '用于测试的一讲。',
    sourceVersion: createHash('sha256').update(FIRST).digest('hex').slice(0, 16),
    minutes: 1,
    sections: [
      { id: 'what', title: '小节' },
      { id: 'steps', title: '小节' }
    ],
    labels: { 'fig-flow': '图 1-1', 'tab-compare': '表 1-1', 'ex-first': '例 1-1', 'fig-after': '图 1-2' },
    quizzes: 0,
    quizKeys: [],
    quizVersions: {},
    code: false,
    math: false
  });
  assert.deepEqual(lessons['02-second.html'].labels, {
    'eq-mid': '式 2-1',
    'eq-cost': '式 2-2',
    'fig-halving': '图 2-1'
  });
  assert.deepEqual(lessons['02-second.html'].sections, [{ id: 'idea', title: '小节' }]);
  assert.equal(lessons['02-second.html'].quizzes, 2);

  assert.deepEqual(lessons['02-second.html'].quizKeys, ['q1e8cmln', 'qz9bzf3']);
});

test('A grading revision follows the task, not the stable anchor or cosmetic changes', () => {
  const text = '<div class="quiz" id="stable" data-answer="a"><p>1+1？</p><ol><li>3</li><li>2</li></ol></div>';
  const root = makeCourse({ 'lesson.html': fragmentPage(text) });
  function publish(markup) {
    fs.writeFileSync(path.join(root, 'lesson.html'), fragmentPage(markup));
    assert.equal(build(root).result.ok, true);
    const lesson = readData(root).lessons['lesson.html'];
    assert.deepEqual(lesson.quizKeys, ['stable']);
    const version = lesson.quizVersions.stable;
    assert.match(version, /^g1-[a-f0-9]{16}$/);
    const map = lib('audit').audit(lib('check').checkCourse(root));
    assert.equal(map.lessons[0].questions[0].grading, version);
    return version;
  }
  const initial = publish(text);
  const cells = text.replace('<p>1+1？</p>', '<div class="cells"><span class="hit">1</span><span>2</span></div>');
  assert.notEqual(publish(cells), publish(cells.replace('hit', 'off')));
  const lines = text.replace('1+1', 'a<br>bc');
  assert.notEqual(publish(lines), publish(lines.replace('a<br>bc', 'ab<br>c')));
  assert.equal(publish(text.replace('1+1？', '<strong>1+1</strong>。')), initial);
  assert.equal(publish(text.replace('</div>', '<p class="hint">Count.</p></div>')), initial);
  for (const edited of [
    text.replace('data-answer="a"', 'data-answer="b"'),
    text.replace('1+1', '1+2'),
    text.replace('3</li><li>2', '2</li><li>3'),
    text.replace('data-answer', 'data-grade-version="2" data-answer')
  ])
    assert.notEqual(publish(edited), initial);
  const self = '<div class="quiz" id="stable"><p>1+1？</p><p class="explain">3</p></div>';
  assert.notEqual(publish(self), publish(self.replace('>3<', '>2<')));
  assert.equal(publish(text), initial);
});

test('Existing audit baselines retain their original comparison semantics', () => {
  const root = makeCourse({ 'a.html': fragmentPage('<div class="quiz" id="x" data-answer="2"><p>1+1?</p></div>') });
  const course = lib('check').checkCourse(root);
  const { audit } = lib('audit');
  const base = audit(course);
  const pathToBaseline = path.join(root, 'audit.json');
  for (const answer of ['2', '3']) {
    const digest = createHash('sha256')
      .update(JSON.stringify([answer, []]))
      .digest('hex');
    base.lessons[0].questions[0].grading = digest;
    fs.writeFileSync(pathToBaseline, JSON.stringify(base));
    assert.deepEqual(audit(course, pathToBaseline).changes.regrade, answer === '2' ? [] : ['a.html quiz x']);
  }
});

test('Reading time accounts for prose, code and quizzes', () => {
  const { lessons } = readData(makeSampleBuilt());

  assert.equal(lessons['03-third.html'].minutes, 5);
  assert.equal(lessons['01-first.html'].minutes, 1);
});

test('The glossary preserves the first definition in course order', () => {
  const { terms } = readData(makeSampleBuilt());
  assert.deepEqual(terms, [
    { term: '算法', def: '解决一类问题的明确步骤。', file: '01-first.html', id: 'what' },
    { term: '二分查找', def: '每次排除一半的查找方法。', file: '02-second.html', id: 'idea' }
  ]);
});

test('Search indexing separates blocks and omits solutions and math source', () => {
  const { search } = readData(makeSampleBuilt());
  assert.deepEqual(
    search.map((entry) => [entry.file, entry.id, entry.title]),
    [
      ['01-first.html', '', '测试讲'],
      ['01-first.html', 'what', '小节'],
      ['01-first.html', 'steps', '小节'],
      ['01-first.html', 'zx-recap', '本讲小结'],
      ['02-second.html', '', '测试讲'],
      ['02-second.html', 'idea', '小节'],
      ['03-third.html', '', '测试讲'],
      ['03-third.html', 'part', '小节']
    ]
  );
  assert.equal(search[0].text, '从菜谱说起。 说出算法的定义');
  assert.equal(search[1].text, '算法无处不在。 流程 格 比较 格');
  assert.equal(search[2].text, '例题一。 例题二，没有 id。 第一帧 第二帧 演示之后的图');
  assert.equal(search[3].text, '算法是明确的步骤。');
  assert.equal(search[4].text, '');

  assert.match(search[5].text, /^回顾算法，再看二分查找与图 1-1。 ￼ ￼ 行内公式 ￼ 不编号。 ￼ 区间减半 def search/);
  assert.match(search[5].text, /每次排除多少？ 一个 一半 为什么要求有序？$/);
  assert.doesNotMatch(search[5].text, /提示|解析|参考答案|lfloor|log|坐标标签/);
});

test('The index works without JavaScript', () => {
  const root = makeSampleBuilt();
  const expected = [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>算法 &amp; 问题求解</title>',
    '<meta name="description" content="三讲建立&quot;直觉&quot;。">',
    '<link rel="stylesheet" href="template/zhixu.css">',
    '<script src="template/zhixu.js"></script>',
    '</head>',
    '<body>',
    '<main>',
    '<h1>算法 &amp; 问题求解</h1>',
    '<p class="lead">从零开始 &lt;学></p>',
    '<p>三讲建立&quot;直觉&quot;。</p>',
    '<h2>建立直觉</h2>',
    '<ol>',
    `${pad(2)}<li><a href="01-first.html">测试讲</a>：用于测试的一讲。</li>`,
    `${pad(2)}<li><a href="02-second.html">测试讲</a>：用于测试的一讲。</li>`,
    '</ol>',
    '<h2>度量</h2>',
    '<ol start="3">',
    `${pad(2)}<li><a href="03-third.html">测试讲</a>：用于测试的一讲。</li>`,
    '</ol>',
    '</main>',
    '</body>',
    '</html>',
    ''
  ].join('\n');
  assert.equal(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), expected);
  assert.deepEqual(lib('html').parse(expected).problems, []);
});

test('A single unnamed unit needs no extra headings', () => {
  const root = makeCourse({ 'only.html': fragmentPage('<p>正文。</p>') });
  build(root);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(index.includes('<meta name="description" content="测试课程">'));
  assert.ok(
    index.includes(
      lines('<h1>测试课程</h1>', '<ol>', `${pad(2)}<li><a href="only.html">测试讲</a>：用于测试的一讲。</li>`, '</ol>')
    )
  );
  assert.doesNotMatch(index, /<h2>|class="lead"/);
});

test('Build output is byte-stable with LF line endings', () => {
  const root = makeSample();
  const read = () => ['index.html', 'course/data.js'].map((file) => fs.readFileSync(path.join(root, file), 'utf8'));
  build(root);
  const first = read();
  build(root);
  assert.deepEqual(read(), first);
  assert.ok(first.every((text) => !text.includes('\r') && text.endsWith('\n')));
  const again = makeSample();
  build(again);
  assert.deepEqual(
    ['index.html', 'course/data.js'].map((file) => fs.readFileSync(path.join(again, file), 'utf8')),
    first
  );
});

test('Missing lessons preserve numbering', () => {
  const root = makeCourse({
    'course/course.js': courseSource({
      id: 'broken',
      title: '有问题的课',
      units: [{ lessons: ['ghost.html', 'real.html'] }]
    }),
    'real.html': fragmentPage(lines('<p>当 a < b 时见<a href="#fig-x"></a>。</p>', figure(' id="fig-x"', '图')))
  });
  const { result, generated } = build(root);
  assert.deepEqual(rulesOf(result.problems), ['course/missing-file', 'html/lt']);
  assert.equal(result.ok, false);
  assert.equal(generated.length, 2);
  const data = readData(root);
  assert.deepEqual(Object.keys(data.lessons), ['real.html']);
  assert.deepEqual(data.lessons['real.html'].labels, { 'fig-x': '图 2-1' });
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(index.includes('<li><a href="ghost.html">ghost.html</a></li>'));
});

test('Invalid manifests generate no files', () => {
  const root = makeCourse({
    'course/course.js': 'window.ZHIXU_COURSE = ;\n',
    'real.html': fragmentPage('<p>正文。</p>')
  });
  const { result, generated } = build(root);
  assert.deepEqual(rulesOf(result.problems), ['course/shape', 'course/unlisted']);
  assert.deepEqual(generated, []);
  assert.equal(fs.existsSync(path.join(root, 'index.html')), false);
  assert.equal(fs.existsSync(path.join(root, 'course', 'data.js')), false);
});

test('Unregistered lessons stay out of the index', () => {
  const root = makeCourse({
    'course/course.js': courseSource({ id: 'test', title: '测试课程', units: [{ lessons: ['listed.html'] }] }),
    'listed.html': fragmentPage('<p>正文。</p>'),
    'draft.html': fragmentPage('<p><dfn data-def="草稿里的定义。">草稿术语</dfn></p>')
  });
  const { result } = build(root);
  assert.deepEqual(rulesOf(result.problems), ['course/unlisted']);
  assert.equal(result.lessons, 1);
  const data = readData(root);
  assert.deepEqual(Object.keys(data.lessons), ['listed.html']);
  assert.deepEqual(data.terms, []);
  assert.ok(data.search.every((entry) => entry.file === 'listed.html'));
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /draft/);
});

test('Word counts exclude code, math source and attributes', () => {
  const { loadLesson, wordCount } = lib('lesson');
  const count = (fragment) =>
    wordCount(loadLesson(makeCourse({ 'lesson.html': fragmentPage(fragment) }), 'lesson.html', 1));
  const base = count('<p>正文。</p>');
  assert.equal(base, 7);
  assert.equal(
    count('<p>正文，用 binary search 找 13。</p>') - base,
    5,
    'Count two Han characters and three Latin or numeric tokens'
  );
  assert.equal(count('<p>正文。</p>\n<pre data-lang="python"><code>print("代码不算")</code></pre>'), base);
  assert.equal(count('<p>正文。<span class="math">x^2 + y^2</span></p>\n<div class="math">E = mc^2</div>'), base);
  assert.equal(count('<p>正文。<dfn data-def="定义写在属性里，不算">词</dfn></p>') - base, 1);
});
