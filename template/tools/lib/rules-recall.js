'use strict';
/* A delayed question has two independent lists. Compile the exact text once for the reader and blind review. */
const { attr, childElements, collapse, hasClass, isText, significantChildren, textOf } = require('./dom');
const { gradingVersion, quizVersion } = require('./lesson');

// Preserve glyph variants for display. They cannot distinguish alternatives or make a blank label usable.
function visibleText(value) {
  return collapse(value.replace(/[\p{Default_Ignorable_Code_Point}\u2800]/gu, '')).normalize('NFC');
}

function plain(node, limit) {
  if (!node.children.every(isText)) return;
  const value = collapse(textOf(node)).normalize('NFC');
  if (!/[^\p{C}\p{M}\s]/u.test(visibleText(value)) || /[\p{Cc}\p{Cf}]/u.test(value) || [...value].length > limit)
    return;
  return value;
}

function options(list) {
  const items = significantChildren(list);
  if (items.length < 2 || items.length > 6 || items.some((item) => item.name !== 'li' || item.attrs.length)) return;
  const labels = items.map((item) => plain(item, 240));
  if (labels.every(Boolean) && new Set(labels.map(visibleText)).size === labels.length) return labels;
}

// The separator cannot occur in plain(). A quote may span emphasis but cannot join
// words separated by a formula, link, hidden span, paragraph boundary or widget.
function quoteText(node) {
  if (isText(node)) return node.value;
  if (!['p', 'strong', 'em', 'mark', 'code', 'kbd', 'dfn'].includes(node.name)) return '\0';
  if (node.attrs.some(({ name }) => !['id', 'lang', 'data-def'].includes(name))) return '\0';
  return node.children.map(quoteText).join('');
}

function uniqueEvidence(section, excerpt) {
  const paragraphs = childElements(section).filter((child) => child.name === 'p');
  const prose = collapse(paragraphs.map(quoteText).join('\0')).normalize('NFC');
  const first = prose.indexOf(excerpt);
  return first !== -1 && first === prose.lastIndexOf(excerpt);
}

const onlyClass = (node, name, role) => node.name === name && node.attrs.length === 1 && attr(node, 'class') === role;

function compile(node, lesson, lessons, routes, report) {
  const error = (message) => report.error(node, 'quiz/recall', message);
  if (
    node.name !== 'div' ||
    attr(node, 'class') !== 'recall' ||
    !['', 'hidden'].includes(attr(node, 'hidden')) ||
    (node.parent !== lesson.main && !lesson.sections.includes(node.parent))
  )
    return error('Put a hidden div.recall directly under main or a top-level section.');
  const pair = routes.get(attr(node, 'data-for'));
  if (!pair) return error('Set data-for to the first quiz ID of a valid pair in this lesson.');
  if (pair.recall) return error('Each pair can have only one recall exercise.');

  if (node.children.some((part) => part.type === 'comment' || part.children?.some((child) => child.type === 'comment')))
    return error('Keep comments outside the recall declaration.');
  const parts = significantChildren(node);
  const [stem, first, second, feedback, quote, list] = parts;
  if (
    ![4, 6].includes(parts.length) ||
    stem.name !== 'p' ||
    first.name !== 'ol' ||
    second.name !== 'ol' ||
    stem.attrs.length ||
    first.attrs.length ||
    second.attrs.length ||
    !onlyClass(feedback, 'p', 'explain') ||
    (quote && (!onlyClass(quote, 'p', 'evidence') || !onlyClass(list, 'ul', 'checks')))
  )
    return error(
      'Use p, ol, ol and p.explain, optionally followed by p.evidence and ul.checks. Omit other attributes.'
    );
  const prompt = plain(stem, 480);
  const explanation = plain(feedback, 720);
  if (!prompt || !explanation)
    return error('Write a plain-text question (1–480 characters) and explanation (1–720 characters).');
  if (pair.questions.some((item) => visibleText(item.prompt) === visibleText(prompt)))
    return error('Give the recall question a new prompt distinct from both paired questions.');

  const choices = options(first);
  const reasons = options(second);
  if (!choices || !reasons) return error('Each ol needs 2–6 distinct plain-text li options of 1–240 characters each.');
  if ([...choices, ...reasons].some((text) => visibleText(text) === '暂时不确定'))
    return error('Remove the undecided option. The reader appends it to both lists.');
  const answer = attr(node, 'data-answer');
  const reason = attr(node, 'data-reason');
  const inRange = (key, list) => key?.length === 1 && 'abcdef'.slice(0, list.length).includes(key);
  if (!inRange(answer, choices) || !inRange(reason, reasons))
    return error('Set data-answer and data-reason to one lowercase letter each within the respective list.');
  if (node.attrs.length !== 5)
    return error('Only class, hidden, data-for, data-answer and data-reason are allowed on div.recall.');

  let guidance, context;
  if (quote) {
    const evidence = plain(quote, 240);
    const checks = options(list);
    const prior = lessons.get(pair.viaFile);
    const section = prior.ids.get(pair.via);
    if (!evidence || !uniqueEvidence(section, evidence))
      return error('Quote 1–240 characters found exactly once in the direct paragraphs of the data-revisit section.');
    if (checks?.length !== reasons.length)
      return error('Give each reason a distinct plain-text li check of 1–240 characters in the same order.');
    guidance = { evidence, checks };
    // Keep source context private. It affects filtered review editions, never the learner's grade.
    context = {
      evidenceSource: pair.viaFile + '#' + pair.via,
      evidenceContext: prior.source.slice(section.offset, section.contentEnd)
    };
  }

  const endpoint = (file, id) => [file, id, quizVersion(lessons.get(file).ids.get(id))];
  const task = { prompt, choices, reasons, answer, reason };
  const grade = gradingVersion(['recall', endpoint(lesson.file, pair.from), endpoint(pair.toFile, pair.to), task]);
  pair.recall = { ...task, explanation, grade, ...guidance };
  (lesson.recalls ??= new Map()).set(node, { ...pair.recall, ...context });
}

function checkRecalls(lesson, lessons, report) {
  const routes = new Map(lesson.transfers?.map((pair) => [pair.from, pair]));
  for (const node of lesson.elements) {
    if (hasClass(node, 'recall') || attr(node, 'data-for') !== undefined || attr(node, 'data-reason') !== undefined)
      compile(node, lesson, lessons, routes, report);
  }
}

module.exports = { checkRecalls };
