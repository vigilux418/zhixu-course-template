'use strict';
/* Validate HTML nesting and documented class names. */
const { getAttr, classesOf, hasClass, childElements, significantChildren, firstBlockInside } = require('./dom');
const { CALLOUTS, SVG_COLORS } = require('./contract');

const CALLOUT_TYPES = Object.keys(CALLOUTS);

const CALLOUT_SYNONYMS = {
  tip: 'insight',
  hint: 'insight',
  info: 'note',
  warning: 'pitfall',
  caution: 'pitfall',
  error: 'danger',
  important: 'memory'
};
const CLASSES = new Set([
  ...CALLOUT_TYPES,
  'lead',
  'goals',
  'recap',
  'callout',
  'answer',
  'math',
  'code-notes',
  'num',
  'figures',
  'steps',
  'flow',
  'timeline',
  'tree',
  'cards',
  'example',
  'quiz',
  'recall',
  'evidence',
  'checks',
  'hint',
  'explain',
  'stepper',
  'cells',
  'on',
  'hit',
  'off',
  'tabs',
  'tasks',
  't-title',
  't-small',
  't-mono',
  'w1',
  'w2',
  'dash',
  ...SVG_COLORS.flatMap((color) => [`f-${color}`, `s-${color}`])
]);

const TABLE_CHILDREN = new Map([
  ['table', ['caption', 'colgroup', 'thead', 'tbody', 'tfoot', 'tr']],
  ['thead', ['tr']],
  ['tbody', ['tr']],
  ['tfoot', ['tr']],
  ['tr', ['th', 'td']]
]);

function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const substitution = row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      next.push(Math.min(row[j] + 1, next[j - 1] + 1, substitution));
    }
    row = next;
  }
  return row[b.length];
}

function closestClass(name) {
  let best;
  let bestDistance = 3;
  for (const candidate of CLASSES) {
    const distance = editDistance(name, candidate);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

function checkClasses(element, report) {
  const callout = hasClass(element, 'callout');
  for (const name of classesOf(element)) {
    if (
      ['evidence', 'checks'].includes(name) &&
      (element.parent.name !== 'div' || !hasClass(element.parent, 'recall'))
    ) {
      report.error(element, 'quiz/recall', 'Keep p.evidence and ul.checks together inside a hidden div.recall.');
    }
    if (!CLASSES.has(name) && !callout) {
      const hint = closestClass(name);
      const advice = hint ? `. Did you mean ${hint}?` : '. Use a documented class.';
      report.warn(getAttr(element, 'class'), 'class/unknown', `Unknown class ${name}${advice}`);
    }
  }
  if (!callout) return;
  const types = classesOf(element).filter((name) => CALLOUT_TYPES.includes(name));
  if (!['div', 'details'].includes(element.name) || types.length !== 1) {
    const written = classesOf(element).find((name) => CALLOUT_SYNONYMS[name]);
    const advice = written ? `Replace ${written} with ${CALLOUT_SYNONYMS[written]}. ` : '';
    report.error(
      element,
      'callout/type',
      `${advice}Use a <div> or <details> with exactly one callout type: ${CALLOUT_TYPES.join(', ')}`
    );
  }
}

function checkTableChildren(element, report) {
  const allowed = TABLE_CHILDREN.get(element.name);
  if (!allowed) return;
  for (const child of significantChildren(element)) {
    if (!allowed.includes(child.name)) {
      const list = allowed.map((name) => `<${name}>`).join(', ');
      report.error(child, 'table/structure', `Only ${list} may appear directly inside <${element.name}>`);
    }
  }
}

function checkNesting(element, report) {
  if (element.name === 'p') {
    const block = firstBlockInside(element);
    if (block)
      report.error(block, 'html/p-block', `Close the paragraph with </p> before the block element <${block.name}>`);
  }
  if (element.name === 'details') {
    const [first] = childElements(element);
    if (!first || first.name !== 'summary') {
      report.error(element, 'details/summary', 'The first child of <details> must be <summary>');
    }
  }
  checkTableChildren(element, report);
}

function checkMarkup(lesson, report) {
  for (const element of lesson.elements) {
    checkNesting(element, report);
    checkClasses(element, report);
  }
}

module.exports = { checkMarkup };
