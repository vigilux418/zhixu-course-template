'use strict';
/* Resolve paired questions once across registered lessons. Only validated routes enter the index. */
const { attr, attrText, closest, collapse, hasClass, is, textOf, childElements } = require('./dom');
const { isRecap, sectionHeading } = require('./anatomy');
const { problem } = require('./review');
const { checkRecalls } = require('./rules-recall');

const FIELDS = new Set(['data-transfer', 'data-revisit', 'data-decision', 'data-contrast']);

function concealed(node) {
  return (
    ['dialog', 'template', 'script', 'style'].includes(node.name) ||
    ['hidden', 'inert', 'popover'].some((name) => attr(node, name) !== undefined) ||
    attrText(node, 'aria-hidden').toLowerCase() === 'true'
  );
}

function unavailable(node) {
  return (
    concealed(node) || ['answer', 'hint', 'explain', 'tabs', 'stepper', 'math'].some((name) => hasClass(node, name))
  );
}

// Feedback can start hidden. Every part of the actual task must work before a reveal.
function obstructed(node) {
  if (concealed(node) || node.name === 'details') return true;
  if (node.name === 'svg') return false;
  return childElements(node).some(obstructed);
}

function questionText({ prompt, choices, needsContext }) {
  return { prompt, choices, ...(needsContext.length && { hasContext: true }) };
}

/* Use standalone tasks that a reader can reach directly and a blind reviewer can solve. */
function eligible(quiz, lesson) {
  return (
    quiz &&
    is(quiz, 'div', 'quiz') &&
    attr(quiz, 'id') &&
    attrText(quiz, 'data-answer') &&
    (quiz.parent === lesson.main || lesson.sections.includes(quiz.parent)) &&
    !closest(quiz, unavailable) &&
    !childElements(quiz).some(
      (child) => !hasClass(child, 'hint') && !hasClass(child, 'explain') && obstructed(child)
    ) &&
    problem(quiz, 'quiz')
  );
}

function resolve(lessons, reference) {
  const [file, id, extra] = reference.split('#');
  const lesson = lessons.get(file);
  return { lesson, node: id && extra === undefined && lesson?.ids.get(id) };
}

function pair(lessons, used, lesson, source, report) {
  const error = (message) => report.error(source, 'quiz/transfer', message);
  const first = eligible(source, lesson);
  if (!first)
    return error('Put transfer attributes on a visible objective div.quiz with an ID directly under main or section.');
  const decision = collapse(attr(source, 'data-decision') || '');
  const contrast = collapse(attr(source, 'data-contrast') || '');
  if (!/[^\p{C}\s]/u.test(decision) || [...decision].length > 64)
    return error('Supply a decision label of 1–64 characters in data-decision.');
  if (!/[^\p{C}\s]/u.test(contrast) || [...contrast].length > 360)
    return error('Explain the changed condition in 1–360 characters in data-contrast.');

  const { lesson: next, node: target } = resolve(lessons, attr(source, 'data-transfer') || '');
  const second = eligible(target, next);
  if (!second)
    return error('Set data-transfer to file.html#id of a visible objective quiz directly under main or section.');
  if (next.number < lesson.number || (next === lesson && target.offset <= source.offset))
    return error('The transfer quiz must follow its source in course order.');
  if (used.has(source) || used.has(target))
    return error('Each quiz can belong to only one transfer pair. Do not chain pairs or reuse a target.');

  const { lesson: prior, node: section } = resolve(lessons, attr(source, 'data-revisit') || '');
  const heading = section && sectionHeading(section);
  if (
    !heading ||
    prior.number > lesson.number ||
    !prior.sections.includes(section) ||
    isRecap(section) ||
    !/[^\p{C}\s]/u.test(textOf(heading)) ||
    closest(heading, unavailable) ||
    obstructed(heading)
  )
    return error(
      'Set data-revisit to file.html#id of a numbered section with a visible title in this or an earlier lesson.'
    );

  used.add(source);
  used.add(target);
  return {
    from: attr(source, 'id'),
    toFile: next.file,
    to: attr(target, 'id'),
    viaFile: prior.file,
    via: attr(section, 'id'),
    decision,
    contrast,
    questions: [questionText(first), questionText(second)]
  };
}

function checkTransfers(lessons, reportFor) {
  const used = new Set();
  for (const lesson of lessons.values()) {
    for (const element of lesson.elements) {
      if (!element.attrs.some(({ name }) => FIELDS.has(name))) continue;
      const route = pair(lessons, used, lesson, element, reportFor(lesson.file));
      if (route) (lesson.transfers ??= []).push(route);
    }
    checkRecalls(lesson, lessons, reportFor(lesson.file));
  }
}

module.exports = { checkTransfers };
