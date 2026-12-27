'use strict';
/* Share the same semantic model between authoring checks, numbering and search indexing. */
const {
  attr,
  attrText,
  getAttr,
  hasClass,
  is,
  childElements,
  descendants,
  textOf,
  collapse,
  closest
} = require('./dom');

const RECAP_ID = 'zx-recap';

function isEngineId(id) {
  return id.startsWith('zx-');
}

function topSections(main) {
  return childElements(main).filter((element) => element.name === 'section');
}

function isRecap(section) {
  return hasClass(section, 'recap');
}

function sectionAnchor(section) {
  return attr(section, 'id') || (isRecap(section) ? RECAP_ID : '');
}

function anchorOf(element) {
  const section = closest(element, (node) => node.name === 'section' && node.parent.name === 'main');
  return section ? sectionAnchor(section) : '';
}

function sectionHeading(section) {
  const [first] = childElements(section);
  return first && first.name === 'h2' ? first : undefined;
}

function hasChild(element, name) {
  return childElements(element).some((child) => child.name === name);
}

function insideStepper(element) {
  return closest(element.parent, (node) => hasClass(node, 'stepper')) !== null;
}

const NUMBERED_KINDS = [
  ['图', (element) => element.name === 'figure' && hasChild(element, 'figcaption') && !insideStepper(element)],
  ['表', (element) => element.name === 'table' && hasChild(element, 'caption')],
  ['例', (element) => is(element, 'div', 'example')],
  ['式', (element) => is(element, 'div', 'math') && getAttr(element, 'id') !== undefined]
];

/* Number figures, tables, examples and equations in document order. */
function numberElements(main, lessonNumber) {
  const prefix = lessonNumber === undefined ? '' : `${lessonNumber}-`;
  const counts = new Map();
  const numbered = [];
  for (const element of descendants(main)) {
    const kind = NUMBERED_KINDS.find(([, matches]) => matches(element));
    if (kind) {
      const [word] = kind;
      counts.set(word, (counts.get(word) || 0) + 1);
      numbered.push({ element, label: `${word} ${prefix}${counts.get(word)}` });
    }
  }
  return numbered;
}

/* Only direct children count as choices, hints and explanations. */
function quizParts(quiz) {
  const children = childElements(quiz);
  const options = children.filter((element) => element.name === 'ol').pop();
  const hints = children.filter((element) => hasClass(element, 'hint'));
  const explains = children.filter((element) => hasClass(element, 'explain'));
  const extras = new Set([options, ...hints, ...explains]);
  const stem = children.filter((element) => !extras.has(element));
  return { options, hints, explains, stem, stemText: collapse(stem.map(textOf).join(' ')) };
}

function codeLineCount(pre) {
  return textOf(pre).replace(/\n$/, '').split('\n').length;
}

function codeLineRange(pre) {
  const first = Number(attr(pre, 'data-lines')) || 1;
  return { first, last: first + (codeLineCount(pre) - 1) };
}

function termOf(dfn) {
  return textOf(dfn).trim();
}

function glossary(lessons) {
  const terms = new Map();
  for (const lesson of lessons) {
    for (const element of lesson.elements) {
      const def = element.name === 'dfn' ? attrText(element, 'data-def') : '';
      const term = def === '' ? '' : termOf(element);
      if (term !== '' && !terms.has(term)) terms.set(term, { def, file: lesson.file, element });
    }
  }
  return terms;
}

module.exports = {
  isEngineId,
  topSections,
  isRecap,
  sectionAnchor,
  anchorOf,
  sectionHeading,
  numberElements,
  quizParts,
  codeLineCount,
  codeLineRange,
  termOf,
  glossary
};
