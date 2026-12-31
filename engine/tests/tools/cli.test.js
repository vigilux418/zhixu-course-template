'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');
const { lib, pad, fragmentPage, lessonPage, section, courseSource, tempDir, makeCourse, runCli } = require('./helpers');
const { lines, code } = require('./rule-cases');

const { TEMPLATE_DIR, readText } = lib('files');
const GOOD = fragmentPage('<p>正文。</p>');
const BAD = fragmentPage(lines('<p>当 a < b 时，研发 R&D。</p>', '<p class="unknown-class">文字</p>'));
const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8');

function runCourse(source) {
  const window = Object.create(null);
  vm.runInNewContext(source, { window });
  return JSON.parse(JSON.stringify(window.ZHIXU_COURSE));
}

function fingerprint(root, skip = []) {
  const found = {};
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      const relative = path.relative(root, file).split(path.sep).join('/');
      if (skip.includes(relative)) continue;
      if (entry.isDirectory()) walk(file);
      else found[relative] = crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
    }
  };
  walk(root);
  return found;
}

test('Successful checks never change files', () => {
  const root = makeCourse({ 'lesson.html': GOOD });
  const { status, stdout } = runCli(root, 'check');
  assert.equal(status, 0);
  assert.equal(stdout, '✓ Validation passed (1 lesson, 0 warnings)\n');
  assert.deepEqual(fs.readdirSync(root).sort(), ['course', 'lesson.html']);
  assert.deepEqual(fs.readdirSync(path.join(root, 'course')), ['course.js']);
});

test('The JSON report is a single object', () => {
  const root = makeCourse({ 'lesson.html': BAD });
  const { status, stdout } = runCli(root, 'check', '--json');
  const result = JSON.parse(stdout);
  assert.equal(status, 1);
  assert.deepEqual(Object.keys(result), ['ok', 'errors', 'warnings', 'lessons', 'problems', 'notes']);
  assert.deepEqual([result.ok, result.errors, result.warnings, result.lessons], [false, 2, 1, 1]);
  assert.deepEqual(result.problems[0], {
    file: 'lesson.html',
    line: 16,
    col: 8,
    level: 'error',
    rule: 'html/lt',
    message: 'Invalid tag opener. Escape literal < as &lt;.'
  });
  const passing = runCli(makeCourse({ 'lesson.html': GOOD }), 'check', '--json');
  assert.equal(passing.status, 0);
  assert.deepEqual(JSON.parse(passing.stdout), {
    ok: true,
    errors: 0,
    warnings: 0,
    lessons: 1,
    problems: [],
    notes: []
  });
});

test('Build escapes only raw code and math delimiters', () => {
  const page = fragmentPage(lines('<div>', `${pad(5)}${code('cpp', ['std::vector<int> v;'])}`, '</div>'));
  const root = makeCourse({ 'lesson.html': page });
  const built = runCli(root, 'build');
  assert.equal(built.status, 0);
  assert.equal(
    built.stdout,
    'Escaped raw < and & in code and math: lesson.html: 1\nGenerated index.html, course/data.js\n\n✓ Validation passed (1 lesson, 0 warnings)\n'
  );
  assert.equal(read(root, 'lesson.html'), page.replace('vector<int>', 'vector&lt;int>'), 'Only the delimiter changes');
  const again = runCli(root, 'build');
  assert.equal(again.stdout, 'Generated index.html, course/data.js\n\n✓ Validation passed (1 lesson, 0 warnings)\n');

  const unfixable = runCli(makeCourse({ 'lesson.html': fragmentPage('<p>没有闭合') }), 'build');
  assert.equal(unfixable.status, 1);
  assert.match(unfixable.stdout, /html\/unclosed/);
});

const RICH_COURSE = {
  id: 'test',
  title: '测试课程',
  subtitle: '副标题',
  description: '课程简介：见 https://example.com/a',
  author: '作者',
  units: [
    { title: '第一单元', description: '单元简介', lessons: ['lesson.html'] },
    { title: '第二单元', lessons: ['other.html'] }
  ]
};

test('New lessons preserve manifest metadata and default to the last unit', () => {
  const root = makeCourse({ 'course/course.js': courseSource(RICH_COURSE), 'lesson.html': GOOD, 'other.html': GOOD });
  const { status, stdout } = runCli(root, 'new', '05-sorting', '排序 & <比较>');
  assert.equal(status, 0);
  assert.match(stdout, /Created 05-sorting\.html and registered it in course\/course\.js \(unit "第二单元"\)/);
  const created = read(root, '05-sorting.html');
  assert.ok(created.includes('<title>排序 &amp; &lt;比较></title>'));
  assert.ok(created.includes('<h1>排序 &amp; &lt;比较></h1>'));
  assert.ok(!created.includes('\r'));

  const expected = structuredClone(RICH_COURSE);
  expected.units[1].lessons.push('05-sorting.html');
  const rewritten = read(root, 'course/course.js');
  assert.deepEqual(runCourse(rewritten), expected);
  assert.match(
    rewritten,
    /^window\.ZHIXU_COURSE = \{\n {2}id: "test",\n {2}title: "测试课程",/,
    'Serialize manifest keys without quotes'
  );
  assert.equal(runCli(root, 'check').stdout, '✓ Validation passed (3 lessons, 0 warnings)\n');

  assert.equal(runCli(root, 'new', '00-intro', '引子', '--unit', '1').status, 0);
  const second = runCourse(read(root, 'course/course.js'));
  assert.deepEqual(second.units[0].lessons, ['lesson.html', '00-intro.html']);
});

test('Failed registration rolls back the new lesson and permits a retry', () => {
  const root = makeCourse({ 'lesson.html': GOOD });
  const listFile = path.join(root, 'course', 'course.js');
  const before = fingerprint(root);

  const real = fs.statSync(listFile).mode;
  try {
    fs.chmodSync(listFile, 0o444);
    const failed = runCli(root, 'new', '02-new', '新的一讲');
    assert.equal(failed.status, 2, 'Write errors use exit code 2');
    assert.match(failed.stderr, /Failed to register 02-new\.html/);
    assert.match(failed.stderr, /course\/course\.js/);
    assert.match(failed.stderr, /retry/, 'Explain that a retry is sufficient');
    assert.equal(fs.existsSync(path.join(root, '02-new.html')), false, 'Remove the partial lesson');
    assert.deepEqual(fingerprint(root), before, 'Preserve all existing files');
  } finally {
    fs.chmodSync(listFile, real);
  }

  const again = runCli(root, 'new', '02-new', '新的一讲');
  assert.equal(again.status, 0, 'Retry after restoring write access');
  const rewritten = runCourse(read(root, 'course/course.js'));
  assert.deepEqual(rewritten.units[0].lessons, ['lesson.html', '02-new.html']);
  assert.equal(runCli(root, 'check').status, 0);
});

test('Packing writes only the exported HTML', () => {
  const page = fragmentPage(
    lines(
      '<p>正文，带一张图和一个可以下载的文件：<a href="files/data.csv">数据</a>。</p>',
      '<figure><img src="images/dot.png" alt="一个点"></figure>'
    )
  );
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64'
  );
  const root = makeCourse({
    'course/course.js': courseSource({ id: 'test', title: '测试: 课程/一', units: [{ lessons: ['lesson.html'] }] }),
    'lesson.html': page
  });
  fs.mkdirSync(path.join(root, 'images'));
  fs.mkdirSync(path.join(root, 'files'));
  fs.writeFileSync(path.join(root, 'images', 'dot.png'), png);
  fs.writeFileSync(path.join(root, 'files', 'data.csv'), 'a,b\n1,2\n');
  const before = fingerprint(root);

  const { status, stdout } = runCli(root, 'pack');
  assert.equal(status, 0, stdout);
  assert.match(stdout, /^Exported export\/测试- 课程-一\.html \(/, 'Replace invalid filename characters with hyphens');
  assert.deepEqual(
    fingerprint(root, ['export']),
    before,
    'Pack must not change lesson files or generate an index on disk'
  );
  assert.deepEqual(fs.readdirSync(path.join(root, 'export')), ['测试- 课程-一.html']);

  const html = read(root, 'export/测试- 课程-一.html');
  const packed = JSON.parse(/<script type="application\/json" id="zx-pack">(.*)<\/script>/.exec(html)[1]);
  assert.deepEqual(Object.keys(packed.pages), ['index.html', 'lesson.html']);
  assert.equal(packed.pages['lesson.html'].title, '测试讲');
  assert.ok(
    packed.pages['lesson.html'].body.startsWith('<main>') && packed.pages['lesson.html'].body.endsWith('</main>')
  );
  assert.ok(packed.pages['lesson.html'].body.includes(`src="data:image/png;base64,${png.toString('base64')}"`));
  assert.match(
    packed.pages['lesson.html'].body,
    /href="data:text\/csv; charset=utf-8;base64,[A-Za-z0-9+/=]+" download="data\.csv"/
  );
  assert.deepEqual(Object.keys(packed.files).sort(), [
    '../course/course.js',
    '../course/data.js',
    'app.js',
    'vendor/katex/katex.min.css',
    'vendor/katex/katex.min.js',
    'vendor/notes/editor.css',
    'vendor/notes/editor.js',
    'vendor/notes/mermaid.js'
  ]);
  assert.match(html, /\[template\/vendor\/notes\/LICENSES\.txt\]/);
  assert.match(html, /<script data-packed>/);
  assert.doesNotMatch(html, /url\(['"]?fonts\//, 'Embed all fonts');
  const notices = /<!-- zx-licenses\n([\s\S]+?)\n-->/.exec(html)[1];
  for (const name of [
    'LICENSE',
    'LICENSE-MDI.txt',
    'fonts/OFL-Inter.txt',
    'fonts/OFL-NotoSansSC.txt',
    'fonts/OFL-NotoSerifSC.txt',
    'fonts/OFL-LXGWWenKai.txt',
    'fonts/OFL-JetBrainsMono.txt'
  ]) {
    assert.ok(notices.includes(readText(path.join(TEMPLATE_DIR, name)).trimEnd()), name);
  }
  assert.match(notices, /\[template\/vendor\/notes\/LICENSES\.txt\]/);
  assert.match(notices, /\[template\/vendor\/notes\/MERMAID-LICENSES\.txt\]/);
  assert.match(notices, /\[template\/vendor\/katex\/LICENSE\]/);
  assert.doesNotMatch(notices, /\[template\/vendor\/highlight\//);
});

test('Packed code and math include license notices', () => {
  const lesson = fragmentPage(lines('<p>公式 <span class="math">a+b</span>。</p>', code('python', ['print(1)'])));
  const root = makeCourse({ 'lesson.html': lesson });
  const { status, stdout } = runCli(root, 'pack');
  assert.equal(status, 0, stdout);
  const html = read(root, 'export/测试课程.html');
  const notices = /<!-- zx-licenses\n([\s\S]+?)\n-->/.exec(html)[1];
  for (const name of ['vendor/katex/LICENSE', 'fonts/OFL-KaTeX.txt', 'vendor/highlight/LICENSE']) {
    assert.ok(notices.includes(readText(path.join(TEMPLATE_DIR, name)).trimEnd()), name);
  }
});

test('A failed export preserves the previous file', () => {
  const root = makeCourse({ 'lesson.html': GOOD });
  assert.equal(runCli(root, 'pack').status, 0);
  const exported = fingerprint(root);

  fs.writeFileSync(path.join(root, 'lesson.html'), BAD);
  const before = fingerprint(root);
  const failed = runCli(root, 'pack');
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /html\/lt/);
  assert.match(failed.stdout, /Export failed validation. The previous export is unchanged/);
  assert.deepEqual(fingerprint(root), before);
  assert.equal(before['export/测试课程.html'], exported['export/测试课程.html']);
});

test('Scaffolded courses validate with their own tools', () => {
  const target = path.join(tempDir(), 'My New Course');
  const { status, stdout } = runCli(tempDir(), 'init', target, '新的"课程"');
  assert.equal(status, 0);
  assert.match(stdout, /✓ Validation passed \(1 lesson, 0 warnings\)/);
  assert.match(stdout, /Created course/);
  assert.match(stdout, /node template\/tools\/zx\.js preview/);
  const [, id] = /^Course ID: (my-new-course-[a-z0-9]{6}) \(/m.exec(stdout);
  assert.equal(
    read(target, 'course/course.js'),
    [
      'window.ZHIXU_COURSE = {',
      `${pad(2)}id: "${id}",`,
      `${pad(2)}title: "新的\\"课程\\"",`,
      `${pad(2)}units: [`,
      `${pad(4)}{`,
      `${pad(6)}lessons: [`,
      `${pad(8)}"01-first-lesson.html"`,
      `${pad(6)}]`,
      `${pad(4)}}`,
      `${pad(2)}]`,
      '};',
      ''
    ].join('\n')
  );
  for (const file of [
    '01-first-lesson.html',
    'index.html',
    'course/data.js',
    'AGENTS.md',
    'template/AGENTS.md',
    'template/teaching.md',
    'template/vendor/visual/trace.js',
    'template/LICENSE',
    'template/LICENSE-MDI.txt',
    'template/lesson.html',
    'template/tools/lib/html.js',
    'template/vendor/katex/katex.min.js',
    'template/fonts/OFL-KaTeX.txt',
    'template/fonts/ui.woff2',
    'template/fonts/ui-sc.woff2',
    'template/fonts/OFL-Inter.txt',
    'template/fonts/OFL-NotoSansSC.txt',
    'template/fonts/serif.ranges.txt'
  ]) {
    assert.ok(fs.existsSync(path.join(target, file)), file);
  }
  assert.match(read(target, '01-first-lesson.html'), /<h1>第一讲<\/h1>/);

  assert.equal(read(target, 'AGENTS.md'), readText(path.join(TEMPLATE_DIR, 'course-guide.md')));
  const own = spawnSync(process.execPath, [path.join(target, 'template', 'tools', 'zx.js'), 'check', '--json'], {
    cwd: target,
    encoding: 'utf8'
  });
  assert.equal(own.status, 0);
  assert.deepEqual(JSON.parse(own.stdout), { ok: true, errors: 0, warnings: 0, lessons: 1, problems: [], notes: [] });
});

test('Initialization refuses nonempty destinations', () => {
  const occupied = makeCourse({ 'lesson.html': GOOD });
  const refused = runCli(tempDir(), 'init', occupied, '课程');
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /not an empty directory/);
  assert.equal(fs.existsSync(path.join(occupied, 'template')), false);

  const empty = path.join(tempDir(), '课程');
  fs.mkdirSync(empty);
  assert.equal(runCli(tempDir(), 'init', empty, '课程').status, 0);
});
