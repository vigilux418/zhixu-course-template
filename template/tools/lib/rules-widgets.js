'use strict';
/* Check interactive components, sidenotes and glossary references. */
const {
  attrText,
  getAttr,
  hasClass,
  is,
  isText,
  childElements,
  descendants,
  textOf,
  firstBlockInside,
  closest
} = require('./dom');
const { quizParts, termOf } = require('./anatomy');

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

function checkChoices(quiz, options, report) {
  const items = childElements(options);
  if (items.length < 2 || items.some((item) => item.name !== 'li')) {
    report.error(options, 'quiz/options', 'Use an <ol> with at least two <li> options');
    return;
  }

  const wrap = 'Wrap the <ol> in a <div> if it belongs to the question text.';
  const answer = getAttr(quiz, 'data-answer');
  if (!answer) {
    report.error(
      quiz,
      'quiz/answer',
      `A direct <ol> defines options. Specify the correct answer with data-answer, e.g. data-answer="b". ${wrap}`
    );
    return;
  }
  const letters = answer.value.split(',');
  const valid = letters.every((letter, index) => {
    const position = letter.length === 1 ? LETTERS.indexOf(letter) : -1;
    return position !== -1 && position < items.length && (index === 0 || letters[index - 1] < letter);
  });
  if (!valid) {
    const last = LETTERS[items.length - 1];
    report.error(
      answer,
      'quiz/answer',
      `A direct <ol> defines options. Use sorted, comma-separated option letters from a to ${last} in data-answer. ${wrap}`
    );
  }
}

function checkAnswerKind(quiz, parts, report) {
  const answer = getAttr(quiz, 'data-answer');
  if (parts.options) {
    checkChoices(quiz, parts.options, report);
  } else if (answer && answer.value !== '') {
    if (answer.value.split('|').some((alternative) => alternative.trim() === '')) {
      report.error(answer, 'quiz/answer', 'Do not leave empty alternatives between | delimiters in data-answer');
    }
  } else if (parts.explains.length === 0) {
    report.error(quiz, 'quiz/explain', 'A self-assessment without options or data-answer requires an .explain block');
  }
}

function checkQuiz(quiz, report) {
  if (quiz.name !== 'div') {
    report.error(quiz, 'quiz/markup', 'Use <div class="quiz"> for a quiz');
    return;
  }
  const parts = quizParts(quiz);
  const children = childElements(quiz);
  if (parts.stem.length === 0 || children[0] !== parts.stem[0]) {
    report.error(
      quiz,
      'quiz/stem',
      'Start with a question in a <p> or similar block before options, hints and explanations'
    );
  }
  for (const extra of [...parts.hints.slice(1), ...parts.explains.slice(1)]) {
    report.error(extra, 'quiz/parts', 'Each quiz allows at most one .hint and one .explain');
  }
  for (const part of [...parts.hints, ...parts.explains]) {
    if (parts.options && children.indexOf(part) < children.indexOf(parts.options)) {
      report.error(part, 'quiz/parts', 'Place hints and explanations after the options');
    }
  }
  checkAnswerKind(quiz, parts, report);
}

function checkStepper(stepper, report) {
  const frames = childElements(stepper);
  if (stepper.name !== 'div' || frames.length < 2 || frames.some((frame) => frame.name !== 'figure')) {
    report.error(
      stepper,
      'stepper/frames',
      'Use <div class="stepper"> with at least two direct <figure> children, one per step'
    );
    return;
  }
  for (const frame of frames) {
    if (!childElements(frame).some((child) => child.name === 'figcaption')) {
      report.warn(frame, 'stepper/frames', 'Add a <figcaption> to explain this step');
    }
  }
}

function checkTabs(tabs, report) {
  const panels = childElements(tabs);
  const labels = panels.map((panel) => attrText(panel, 'data-tab'));
  const valid =
    tabs.name === 'div' &&
    panels.length >= 2 &&
    panels.every((panel) => panel.name === 'div') &&
    labels.every((label) => label !== '') &&
    new Set(labels).size === labels.length;
  if (!valid) {
    report.error(
      tabs,
      'tabs/panels',
      'Use <div class="tabs"> with at least two direct <div data-tab="name"> children. Names must be unique and nonempty.'
    );
  }
}

function checkTree(tree, report) {
  const ordered = [...descendants(tree)].find((element) => element.name === 'ol');
  if (tree.name !== 'ul' || ordered) {
    report.error(ordered ?? tree, 'tree/markup', 'Use <ul class="tree"> with nested <ul> elements for child nodes');
  }
}

function checkTasks(lesson, report) {
  const seen = new Set();
  for (const element of lesson.elements) {
    if (!is(element.parent, 'ul', 'tasks')) continue;
    const text = textOf(element).trim();
    if (seen.has(text)) report.error(element, 'tasks/duplicate', 'Duplicate task text in the same lesson');
    seen.add(text);
  }
}

function checkInline(element, report) {
  if (is(element, 'span', 'note')) {
    const block = firstBlockInside(element);
    if (block) report.error(block, 'note/inline', `Sidenotes accept only inline content. Remove <${block.name}>.`);

    const siblings = element.parent.children;
    const before = siblings[siblings.indexOf(element) - 1];
    if (!before || (isText(before) && /\s$/.test(before.value))) {
      report.error(
        element,
        'note/attach',
        'Place the sidenote immediately after the annotated text with no intervening spaces or line breaks.'
      );
    }

    const heading = closest(element, (node) => node.name === 'h1' || node.name === 'h2');
    if (heading) {
      report.error(
        element,
        'note/heading',
        `Move the sidenote out of <${heading.name}> into the following paragraph. Headings are reused in navigation.`
      );
    }
  }
  if (element.name === 'dfn') {
    const def = getAttr(element, 'data-def');
    if (termOf(element) === '' || (def && def.value.trim() === '')) {
      report.error(element, 'term/empty', 'Both the term and its definition (data-def) must be nonempty');
    }
  }
}

function checkWidgets(lesson, report) {
  checkTasks(lesson, report);
  for (const element of lesson.elements) {
    if (hasClass(element, 'quiz')) checkQuiz(element, report);
    if (hasClass(element, 'stepper')) checkStepper(element, report);
    if (hasClass(element, 'tabs')) checkTabs(element, report);
    if (hasClass(element, 'tree')) checkTree(element, report);
    checkInline(element, report);
  }
}

module.exports = { checkWidgets };
