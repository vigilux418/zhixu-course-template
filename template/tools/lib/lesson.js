'use strict';
/* Extract metadata and validation targets from a single lesson. */
const path = require('path');
const { createHash } = require('node:crypto');
const { parse, applyEdits } = require('./html');
const fs = require('node:fs');
const { localPath } = require('./refs');
const { localFile } = require('./release');
const { readText } = require('./files');
const { escapeSource } = require('./escape');
const {
  attr,
  hasClass,
  is,
  isBlock,
  isText,
  childElements,
  descendants,
  textExcept,
  textOf,
  collapse
} = require('./dom');
const {
  topSections,
  isRecap,
  sectionAnchor,
  sectionHeading,
  numberElements,
  codeLineCount,
  quizParts
} = require('./anatomy');
const { hash } = require('./plain');

function textOfFirst(elements, matches) {
  const found = elements.find(matches);
  return found ? collapse(textOf(found)) : '';
}

function positionOf(text, offset) {
  const before = text.slice(0, offset).split('\n');
  return { line: before.length, col: before[before.length - 1].length + 1 };
}

function originalPositions(original, marks) {
  const byLine = new Map();
  for (const { offset, extra } of marks) {
    const { line, col } = positionOf(original, offset);
    byLine.set(line, [...(byLine.get(line) ?? []), { col, extra }]);
  }
  return ({ line, col }) => {
    let shift = 0;
    for (const mark of byLine.get(line) ?? []) if (mark.col + shift < col) shift += mark.extra;
    return { line, col: col - shift };
  };
}

// Resolve only ordinary lesson assets. Cache the result for each parsed node for both build and audit.
const quizMedia = new WeakMap();
function evidenceDigest(root, node, cache) {
  const name = localPath((attr(node, 'src') || '').split('#')[0])?.replace(/^(\.\/)+/, '');
  if (!name || !/^(?:images|media|files)\//.test(name)) return;
  if (!cache.has(name)) {
    let file;
    try {
      file = localFile(root, name, true);
    } catch {
      return;
    }
    if (!file) return;
    const stream = fs.openSync(file, 'r');
    try {
      const h = createHash('sha256'),
        buffer = Buffer.allocUnsafe(65536);
      for (let n; (n = fs.readSync(stream, buffer));) h.update(buffer.subarray(0, n));
      cache.set(name, h.digest('hex').slice(0, 16));
    } finally {
      fs.closeSync(stream);
    }
  }
  quizMedia.set(node, cache.get(name));
}

function loadLesson(root, file, number) {
  const original = readText(path.join(root, file));
  const { text: source, marks } = escapeSource(original);
  const doc = parse(source);
  const elements = [...descendants(doc.root)];
  const html = childElements(doc.root).find((element) => element.name === 'html');
  const head = html && childElements(html).find((element) => element.name === 'head');
  const body = html && childElements(html).find((element) => element.name === 'body');
  const main = elements.find((element) => element.name === 'main');
  const headElements = head ? childElements(head) : [];
  const description = headElements.find(
    (element) => element.name === 'meta' && attr(element, 'name') === 'description'
  );
  const quizzes = elements.filter((element) => is(element, 'div', 'quiz'));
  const mediaCache = new Map();
  for (const quiz of quizzes)
    for (const item of descendants(quiz)) {
      if (['img', 'audio', 'video', 'source'].includes(item.name)) evidenceDigest(root, item, mediaCache);
    }
  const numbered = main ? numberElements(main, number) : [];
  const ids = new Map();
  for (const element of elements) {
    const id = attr(element, 'id');
    if (id !== undefined && !ids.has(id)) ids.set(id, element);
  }
  return {
    file,
    number,
    source,
    unescaped: marks.length,
    firstUnescaped: marks.length > 0 ? positionOf(original, marks[0].offset) : null,
    toOriginal: originalPositions(original, marks),
    doc,
    elements,
    html,
    head,
    body,
    main,
    ids,
    title: textOfFirst(headElements, (element) => element.name === 'title'),
    description: collapse((description && attr(description, 'content')) || ''),
    sections: main ? topSections(main) : [],
    labels: new Map(numbered.map(({ element, label }) => [attr(element, 'id'), label]).filter(([id]) => id)),
    quizzes
  };
}

function numberedSections(lesson) {
  return lesson.sections.filter((section) => !isRecap(section) && attr(section, 'id'));
}

function countMatches(text, pattern) {
  return [...text.matchAll(pattern)].length;
}

const isRecall = (node) => is(node, 'div', 'recall');

function readingMinutes(lesson) {
  if (!lesson.main) return 1;
  const prose = textExcept(lesson.main, (element) => element.name === 'pre' || isRecall(element));
  const codeLines = [...descendants(lesson.main)]
    .filter((element) => element.name === 'pre')
    .reduce((sum, pre) => sum + codeLineCount(pre), 0);
  const minutes =
    countMatches(prose, /\p{Script=Han}/gu) / 400 +
    countMatches(prose, /[A-Za-z0-9]+/g) / 220 +
    codeLines / 20 +
    lesson.quizzes.length * 0.5;
  return Math.max(1, Math.ceil(minutes));
}

function wordCount(lesson) {
  if (!lesson.main) return 0;
  const prose = textExcept(
    lesson.main,
    (element) => element.name === 'pre' || hasClass(element, 'math') || isRecall(element)
  );
  return countMatches(prose, /\p{Script=Han}/gu) + countMatches(prose, /[A-Za-z0-9]+/g);
}

function sectionTitle(section) {
  const heading = sectionHeading(section);
  return heading ? collapse(textOf(heading)) : '';
}

const quizKey = (quiz) => attr(quiz, 'id') || `q${hash(quizParts(quiz).stemText)}`;

const shortDigest = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);
const gradingVersion = (grading) => 'g1-' + shortDigest(JSON.stringify(grading));

/* Keep typography out of prose identity. Preserve punctuation in code, formulas and numeric expressions. */
function gradingText(node) {
  if (isText(node)) return node.value.normalize('NFC');
  if (!node.children) return '';
  if (['pre', 'code'].includes(node.name) || hasClass(node, 'math')) return shortDigest(textOf(node));
  if (['img', 'audio', 'video', 'source'].includes(node.name))
    return JSON.stringify([node.name, attr(node, 'src'), attr(node, 'alt'), quizMedia.get(node)]);
  if (node.name === 'svg') {
    const shapes = [node, ...descendants(node)].map((el) => [
      el.name,
      el.attrs.map(({ name, value }) => [name, value])
    ]);
    return shortDigest(JSON.stringify([shapes, textOf(node)]));
  }
  if (node.name === 'br') return '<br>';
  const text = node.children.map(gradingText).join('');
  const semantics = node.attrs.filter(({ name }) =>
    [
      'class',
      'data-label',
      'data-tab',
      'data-def',
      'data-zx-visual',
      'data-mark',
      'data-line',
      'colspan',
      'rowspan',
      'start',
      'aria-label'
    ].includes(name)
  );
  if (semantics.length)
    return shortDigest(JSON.stringify([node.name, semantics.map(({ name, value }) => [name, value]), text]));
  if (['sup', 'sub', 'td', 'th'].includes(node.name)) return `<${node.name}>${text}</${node.name}>`;
  if (node.name === 'a') return `${text}[${attr(node, 'href') ?? ''}]`;
  return startsNewBlock(node) ? ` ${text} ` : text;
}

function gradingProse(node) {
  return collapse(gradingText(node))
    .replace(/[。！？?]+$/u, '')
    .trimEnd();
}

/* Bump the rule tag when the runtime changes its grading semantics. The author tag can force a new edition. */
function quizVersion(quiz) {
  const { options, hints, explains } = quizParts(quiz);
  const extras = new Set([options, ...hints, ...explains]);
  const stem = quiz.children
    .filter((node) => !extras.has(node))
    .map(gradingProse)
    .filter(Boolean);
  const answer = attr(quiz, 'data-answer') ?? '';
  const choices = options ? childElements(options).map(gradingProse) : null;
  const rule = options ? 'exact-set' : answer ? 'nfkc-fill' : 'self';
  const expected = options
    ? answer
    : answer
      ? [...new Set(answer.split('|').map((item) => item.normalize('NFKC').trim().toLowerCase()))].sort()
      : explains.map(gradingProse);
  const grading = [rule, attr(quiz, 'data-grade-version')?.trim() || '', stem, choices, expected];
  return gradingVersion(grading);
}

/* Standalone bodies and passage identities share the same reading source. Remove a declaration's
   own line ending only when it occupies complete lines. Keep the full source for audit and review. */
function readingSource({ source, recalls }) {
  if (!recalls) return source;
  const closing = /<\/div[\t\n\f\r ]*>/iy;
  const edits = [];
  for (const node of recalls.keys()) {
    closing.lastIndex = node.contentEnd;
    if (!closing.test(source)) continue;
    let start = node.offset,
      end = closing.lastIndex;
    const line = source.lastIndexOf('\n', start - 1) + 1;
    const newline = /^[ \t]*\r?\n/.exec(source.slice(end));
    if (newline && /^[ \t]*$/.test(source.slice(line, start))) {
      start = line;
      end += newline[0].length;
    }
    edits.push({ start, end, text: '' });
  }
  return applyEdits(source, edits);
}

function lessonEntry(lesson) {
  return {
    title: lesson.title,
    description: lesson.description,
    sourceVersion: shortDigest(readingSource(lesson)),
    minutes: readingMinutes(lesson),
    sections: numberedSections(lesson).map((section) => ({ id: attr(section, 'id'), title: sectionTitle(section) })),
    labels: Object.fromEntries(lesson.labels),
    quizzes: lesson.quizzes.length,
    quizKeys: lesson.quizzes.map(quizKey),
    quizVersions: Object.fromEntries(lesson.quizzes.map((quiz) => [quizKey(quiz), quizVersion(quiz)])),
    ...(lesson.transfers && { transfers: lesson.transfers }),
    code: lesson.elements.some((element) => element.name === 'pre'),
    math: lesson.elements.some((element) => hasClass(element, 'math'))
  };
}

function isUnindexed(element) {
  return (
    isRecall(element) ||
    hasClass(element, 'hint') ||
    hasClass(element, 'explain') ||
    is(element, 'details', 'answer') ||
    element.name === 'svg'
  );
}

const FORMULA = '￼';

function startsNewBlock(element) {
  return isBlock(element) || ['td', 'th', 'caption', 'br'].includes(element.name);
}

// Empty references acquire a visible label in the reader. Do not merge the words on their two sides.
function indexReference(node, source, byFile) {
  const [file, id] = attr(node, 'href').split('#');
  const target = file ? byFile.get(file) : source;
  if (!target) return ' ';
  if (!id) return file ? `第 ${target.number} 讲《${target.title}》` : ' ';
  const index = numberedSections(target).findIndex((section) => attr(section, 'id') === id);
  return index < 0 ? target.labels.get(id) || ' ' : `${target.number}.${index + 1} 节`;
}

function indexText(node, source, byFile) {
  if (isText(node)) return node.value;
  if (!node.children) return '';
  if (hasClass(node, 'math')) return ` ${FORMULA} `;
  if (isUnindexed(node)) return '';
  if (node.name === 'a' && attr(node, 'href') && !textOf(node).trim() && !childElements(node).length)
    return indexReference(node, source, byFile);
  const text = node.children.map((child) => indexText(child, source, byFile)).join('');
  return startsNewBlock(node) ? ` ${text} ` : text;
}

function searchEntries(lesson, byFile) {
  const searchText = (nodes) => {
    const text = nodes.map((node) => indexText(node, lesson, byFile)).join('');
    return collapse(text.replaceAll(/ ?￼ ?/gu, FORMULA));
  };
  const { file, main, sections } = lesson;
  if (!main) return [];
  const introEnd = sections.length ? main.children.indexOf(sections[0]) : main.children.length;
  const intro = main.children.slice(0, introEnd).filter((node) => node.name !== 'h1');
  const entries = [{ file, id: '', title: lesson.title, text: searchText(intro) }];
  for (const section of sections) {
    const heading = sectionHeading(section);
    entries.push({
      file,
      id: sectionAnchor(section),
      title: sectionTitle(section),
      text: searchText(section.children.filter((node) => node !== heading))
    });
  }
  return entries;
}

module.exports = {
  quizKey,
  quizVersion,
  gradingVersion,
  loadLesson,
  numberedSections,
  readingSource,
  lessonEntry,
  wordCount,
  searchEntries
};
