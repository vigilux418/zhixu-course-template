'use strict';
/* Generate the course index and search data in memory before writing either file. */
const path = require('path');
const { DATA_FILE, INDEX_FILE, ENGINE_STYLE, ENGINE_SCRIPT, writeText } = require('./files');
const { escapeCourse } = require('./escape');
const { escapeHtml } = require('./html');
const { glossary, anchorOf } = require('./anatomy');
const { lessonEntry, searchEntries } = require('./lesson');
const { checkCourse } = require('./check');

function renderData(lessons) {
  const byFile = new Map(lessons.map((lesson) => [lesson.file, lesson]));
  const data = {
    lessons: Object.fromEntries(lessons.map((lesson) => [lesson.file, lessonEntry(lesson)])),

    terms: [...glossary(lessons)].map(([term, { def, file, element }]) => ({ term, def, file, id: anchorOf(element) })),
    search: lessons.flatMap((lesson) => searchEntries(lesson, byFile))
  };
  return `window.ZHIXU_DATA = ${JSON.stringify(data, null, 2)};\n`;
}

function lessonItem(file, lesson) {
  if (!lesson) return `<li><a href="${file}">${file}</a></li>`;
  const summary = lesson.description ? `：${escapeHtml(lesson.description)}` : '';
  return `<li><a href="${file}">${escapeHtml(lesson.title || file)}</a>${summary}</li>`;
}

function renderIndex(course, lessons) {
  const byFile = new Map(lessons.map((lesson) => [lesson.file, lesson]));
  const title = escapeHtml(course.title);
  const lines = [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${title}</title>`,
    `<meta name="description" content="${escapeHtml(course.description || course.subtitle || course.title)}">`,
    `<link rel="stylesheet" href="${ENGINE_STYLE}">`,
    `<script src="${ENGINE_SCRIPT}"></script>`,
    '</head>',
    '<body>',
    '<main>',
    `<h1>${title}</h1>`
  ];
  if (course.subtitle) lines.push(`<p class="lead">${escapeHtml(course.subtitle)}</p>`);
  if (course.description) lines.push(`<p>${escapeHtml(course.description)}</p>`);
  let number = 1;
  for (const unit of course.units) {
    if (unit.title) lines.push(`<h2>${escapeHtml(unit.title)}</h2>`);

    lines.push(number === 1 ? '<ol>' : `<ol start="${number}">`);
    lines.push(...unit.lessons.map((file) => ' '.repeat(2) + lessonItem(file, byFile.get(file))));
    lines.push('</ol>');
    number += unit.lessons.length;
  }
  lines.push('</main>', '</body>', '</html>', '');
  return lines.join('\n');
}

function generate(root, options) {
  const { course, lessons, result } = checkCourse(root, options);
  const outputs = new Map();
  if (course) {
    outputs.set(INDEX_FILE, renderIndex(course, lessons));
    outputs.set(DATA_FILE, renderData(lessons));
  }
  return { course, lessons, files: lessons.map((lesson) => lesson.file), result, outputs };
}

function regenerate(root, options) {
  const { result, outputs } = generate(root, options);
  for (const [file, text] of outputs) writeText(path.join(root, file), text);
  return { result, generated: [...outputs.keys()] };
}

/* Escape code and math before validating the complete course. */
function build(root, options) {
  const escaped = escapeCourse(root);
  return { ...regenerate(root, options), escaped };
}

module.exports = { generate, regenerate, build };
