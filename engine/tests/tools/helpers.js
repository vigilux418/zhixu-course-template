'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..', '..');
const TEMPLATE = path.join(REPO, 'template');
const ZX = path.join(TEMPLATE, 'tools', 'zx.js');

const lib = (name) => require(path.join(TEMPLATE, 'tools', 'lib', name));

const pad = (n) => ' '.repeat(n);

const HEAD = [
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1">',
  '<title>测试讲</title>',
  '<meta name="description" content="用于测试的一讲。">',
  '<link rel="stylesheet" href="template/zhixu.css">',
  '<script src="template/zhixu.js"></script>'
].join('\n');

function htmlPage(head, body) {
  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    head,
    '</head>',
    '<body>',
    body,
    '</body>',
    '</html>',
    ''
  ].join('\n');
}

function lessonPage(content) {
  return htmlPage(HEAD, ['<main>', '<h1>测试讲</h1>', content, '</main>'].join('\n'));
}

function section(content, id = 'part') {
  return [`<section id="${id}">`, '<h2>小节</h2>', content, '</section>'].join('\n');
}

function fragmentPage(fragment) {
  return lessonPage(section(fragment));
}

function courseSource(course) {
  return `window.ZHIXU_COURSE = ${JSON.stringify(course, null, 2)};\n`;
}

const tempRoots = [];
process.on('exit', () => {
  for (const root of tempRoots) fs.rmSync(root, { recursive: true, force: true });
});

function tempDir() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zx-test-'));
  tempRoots.push(root);
  return root;
}

/* Build each temporary course from an explicit map of relative paths. */
function makeCourse(files) {
  const root = tempDir();
  const lessons = Object.keys(files).filter((name) => /^[^/]+\.html$/.test(name) && name !== 'index.html');
  const all = { 'course/course.js': courseSource({ id: 'test', title: '测试课程', units: [{ lessons }] }), ...files };
  for (const [name, content] of Object.entries(all)) {
    const target = path.join(root, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return root;
}

function problemsOf(files) {
  return lib('check').checkCourse(makeCourse(files)).result.problems;
}

function problemsIn(fragment) {
  return problemsOf({ 'lesson.html': fragmentPage(fragment) });
}

function rulesOf(problems) {
  return problems.map((problem) => problem.rule);
}

function runCli(cwd, ...args) {
  return spawnSync(process.execPath, [ZX, ...args], { cwd, encoding: 'utf8' });
}

module.exports = {
  TEMPLATE,
  lib,
  pad,
  HEAD,
  htmlPage,
  lessonPage,
  section,
  fragmentPage,
  courseSource,
  tempDir,
  makeCourse,
  problemsOf,
  problemsIn,
  rulesOf,
  runCli
};
