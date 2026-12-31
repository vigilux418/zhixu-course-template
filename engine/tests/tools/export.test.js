'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { TEMPLATE, lib, fragmentPage, courseSource, makeCourse, tempDir, runCli } = require('./helpers');

const command = ['export', '--format', 'zip'];
const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8');

test('The public template inventory covers the distributed files', () => {
  const bundled = fs
    .readdirSync(TEMPLATE, { recursive: true })
    .filter((file) => fs.lstatSync(path.join(TEMPLATE, file)).isFile())
    .map((file) => 'template/' + file.split(path.sep).join('/'));
  assert.deepEqual([...lib('release').templateFiles().keys()].sort(), bundled.sort());
});

test('An independently extracted ZIP preserves public sources, media, tools and licenses', () => {
  const sample = path.dirname(TEMPLATE);
  const { drawFigure, readVisual, visualFigure } = lib('visual');
  const drawing = drawFigure(sample, 'visuals/growth.json').figure;
  const visual = visualFigure(readVisual(sample, 'visuals/binary.json'));
  const lesson = fragmentPage(
    [
      '<a href="files/表%20格.csv">表格</a>',
      '<figure><video controls poster="images/图片/封面.png" src="media/片段.mp4"></video></figure>',
      drawing.replace('<figure ', '<figure data-source="visuals/growth.json" '),
      visual.replace('<figure ', '<figure data-source="visuals/binary.json" ')
    ].join('\n')
  );
  const video = Buffer.alloc(200000, 33);
  const root = makeCourse({
    'lesson.html': lesson,
    'course/course.js': courseSource({
      id: 'test',
      title: '测试',
      author: '作者',
      private: 'secret',
      units: [{ description: '简介', lessons: ['lesson.html'] }]
    }),
    'files/表 格.csv': '1,2',
    'media/片段.mp4': video,
    'images/图片/封面.png': 'poster',
    'visuals/binary.json': read(sample, 'visuals/binary.json'),
    'visuals/binary.html': read(sample, 'visuals/binary.html'),
    'visuals/growth.json': read(sample, 'visuals/growth.json'),
    LICENSE: 'Course license',
    'index.html': 'stale',
    'course/data.js': 'stale',
    'AGENTS.md': 'secret',
    'export/old.zip': 'secret',
    'visuals/review.json': 'secret',
    'visuals/visual-binary.json': 'secret',
    'files/notes.json': 'secret',
    'images/draft.png': 'secret',
    'course/answers.json': 'secret',
    '.env': 'secret'
  });
  const result = runCli(root, ...command);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.equal(read(root, 'index.html'), 'stale');
  assert.equal(read(root, 'course/data.js'), 'stale');

  // Use the same Python 3 dependency as the sample syntax tests, never the ZIP writer itself.
  const out = tempDir();
  execFileSync('python', [
    '-I',
    '-c',
    [
      'import sys, zipfile',
      'with zipfile.ZipFile(sys.argv[1]) as z:',
      '    names = z.namelist()',
      '    assert len(names) == len(set(names))',
      '    assert all(not p.startswith("/") and ":" not in p and chr(92) not in p and ".." not in p.split("/") for p in names)',
      '    z.extractall(sys.argv[2])'
    ].join('\n'),
    path.join(root, 'export/测试.zip'),
    out
  ]);
  const names = fs.readdirSync(out, { recursive: true }).map((name) => name.split(path.sep).join('/'));
  assert.deepEqual(names.filter((name) => name.startsWith('visuals/')).sort(), [
    'visuals/binary.html',
    'visuals/binary.json',
    'visuals/growth.json'
  ]);
  for (const file of ['.env', 'files/notes.json', 'images/draft.png', 'course/answers.json', 'export'])
    assert.ok(!names.includes(file), file);
  for (const file of [
    'template/VERSION',
    'template/vendor/VERSIONS.txt',
    'template/vendor/notes/LICENSES.txt',
    'template/fonts/OFL-KaTeX.txt',
    'template/fonts/OFL-Inter.txt',
    'template/fonts/OFL-NotoSansSC.txt',
    'template/LICENSE',
    'template/LICENSE-MDI.txt'
  ])
    assert.equal(read(out, file), read(sample, file));
  assert.equal(read(out, 'LICENSE'), 'Course license');
  assert.match(read(out, 'README.md'), /node template\/tools\/zx\.js build/);
  assert.doesNotMatch(read(out, 'AGENTS.md') + read(out, 'course/course.js'), /secret/);
  assert.match(read(out, 'course/course.js'), /作者[\s\S]+简介/);
  assert.match(read(out, 'index.html'), /lesson\.html/);
  assert.equal(read(out, 'files/表 格.csv'), '1,2');
  assert.equal(read(out, 'images/图片/封面.png'), 'poster');
  assert.ok(fs.readFileSync(path.join(out, 'media/片段.mp4')).equals(video));
  const before = read(out, 'course/data.js');
  execFileSync(process.execPath, ['template/tools/zx.js', 'build'], { cwd: out });
  assert.equal(read(out, 'course/data.js'), before);
});

test('Unsafe sources, missing assets and failed writes preserve the last archive', async () => {
  const root = makeCourse({ 'export/测试课程.zip': 'previous', 'lesson.html': '', 'private.txt': 'secret' });
  const target = path.join(root, 'export/测试课程.zip');
  const outside = tempDir();
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret');
  fs.symlinkSync(outside, path.join(root, 'files'), 'junction');
  fs.mkdirSync(path.join(root, 'images'));
  fs.linkSync(path.join(root, 'private.txt'), path.join(root, 'images/alias.txt'));
  for (const file of [
    'files/secret.txt',
    'images/alias.txt',
    'images/%2e%2e/private.txt',
    'private.txt',
    'images/gone.png'
  ]) {
    fs.writeFileSync(path.join(root, 'lesson.html'), fragmentPage(`<a href="${file}">文件</a>`));
    const result = runCli(root, ...command);
    assert.equal(result.status, 1, file);
    assert.match(result.stdout + result.stderr, /previous export is unchanged/);
    assert.equal(read(root, 'export/测试课程.zip'), 'previous');
  }
  const entries = new Map([
    ['a', Buffer.from('partial')],
    ['b', path.join(root, 'missing')]
  ]);
  await assert.rejects(lib('zip').writeZip(target, entries), { code: 'ENOENT' });
  assert.deepEqual(fs.readdirSync(path.join(root, 'export')), ['测试课程.zip']);
  assert.equal(read(root, 'export/测试课程.zip'), 'previous');
});

test('The companion selects one configured protocol without placing credentials in the prompt', () => {
  const { configure, requestFor, answerOf } = require('../../../template/tools/tutor');
  const env = {
    ZX_PROTOCOL: 'chat',
    ZX_API_URL: 'http://127.0.0.1:1234/demo',
    ZX_API_KEY: 'private-fixture',
    ZX_MODEL: 'local'
  };
  assert.throws(() => configure({ ...env, ZX_API_URL: 'http://example.org/demo' }), /HTTPS/);
  const sample = {
    chat: { choices: [{ message: { content: 'OK' } }] },
    ollama: { message: { content: 'OK' } },
    anthropic: { content: [{ type: 'text', text: 'OK' }] },
    gemini: { candidates: [{ content: { parts: [{ thought: true, text: 'skip' }, { text: 'OK' }] } }] }
  };
  for (const [protocol, response] of Object.entries(sample)) {
    const config = configure({
      ...env,
      ZX_PROTOCOL: protocol,
      ZX_API_URL: env.ZX_API_URL + '/models/local:generateContent'
    });
    const { headers, body } = requestFor(config, 'visible question');
    assert.ok(Object.values(headers).some((s) => s.includes(env.ZX_API_KEY)));
    assert.doesNotMatch(JSON.stringify(body), /private-fixture/);
    assert.match(JSON.stringify(body), /visible question/);
    assert.equal(answerOf(protocol, response), 'OK');
  }
});
