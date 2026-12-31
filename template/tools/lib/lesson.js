'use strict';
/* Extract metadata and validation targets from a single lesson. */
const path = require('path');
const { parse } = require('./html');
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
    quizzes: elements.filter((element) => is(element, 'div', 'quiz'))
  };
}

function numberedSections(lesson) {
  return lesson.sections.filter((section) => !isRecap(section) && attr(section, 'id'));
}

function countMatches(text, pattern) {
  return [...text.matchAll(pattern)].length;
}

function readingMinutes(lesson) {
  if (!lesson.main) return 1;
  const prose = textExcept(lesson.main, (element) => element.name === 'pre');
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
  const prose = textExcept(lesson.main, (element) => element.name === 'pre' || hasClass(element, 'math'));
  return countMatches(prose, /\p{Script=Han}/gu) + countMatches(prose, /[A-Za-z0-9]+/g);
}

function sectionTitle(section) {
  const heading = sectionHeading(section);
  return heading ? collapse(textOf(heading)) : '';
}

const quizKey = (quiz) => attr(quiz, 'id') || `q${hash(quizParts(quiz).stemText)}`;

function lessonEntry(lesson) {
  return {
    title: lesson.title,
    description: lesson.description,
    minutes: readingMinutes(lesson),
    sections: numberedSections(lesson).map((section) => ({ id: attr(section, 'id'), title: sectionTitle(section) })),
    labels: Object.fromEntries(lesson.labels),
    quizzes: lesson.quizzes.length,
    quizKeys: lesson.quizzes.map(quizKey),
    code: lesson.elements.some((element) => element.name === 'pre'),
    math: lesson.elements.some((element) => hasClass(element, 'math'))
  };
}

function isUnindexed(element) {
  return (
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

function indexText(node) {
  if (isText(node)) return node.value;
  if (!node.children) return '';
  if (hasClass(node, 'math')) return ` ${FORMULA} `;
  if (isUnindexed(node)) return '';
  const text = node.children.map(indexText).join('');
  return startsNewBlock(node) ? ` ${text} ` : text;
}

function searchText(nodes) {
  const text = nodes.map(indexText).join('');
  return collapse(text.replaceAll(/ ?￼ ?/gu, FORMULA));
}

function searchEntries(lesson) {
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

module.exports = { quizKey, loadLesson, numberedSections, lessonEntry, wordCount, searchEntries };
