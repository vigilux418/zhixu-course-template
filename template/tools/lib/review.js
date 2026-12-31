'use strict';
/* The solver and answer key must describe the same revision. Never export HTML attributes as prompt text. */
const { createHash } = require('node:crypto');
const {
  attr,
  childElements,
  hasClass,
  isElement,
  isText,
  isBlock,
  is,
  closest,
  significantChildren
} = require('./dom');
const { quizParts, anchorOf } = require('./anatomy');

const feedback = (node) => ['explain', 'hint', 'answer'].some((c) => hasClass(node, c));
const task = (node) => is(node, 'div', 'example') || is(node, 'div', 'quiz');
const hidden = (node) =>
  ['style', 'script', 'template', 'dialog'].includes(node.name) ||
  attr(node, 'hidden') !== undefined ||
  attr(node, 'popover') !== undefined;

function extract(nodes, context, key = false) {
  function visit(node) {
    if (isText(node)) return node.value;
    if (!isElement(node)) return '';
    if (hidden(node)) return '';
    if (!key && node.name === 'details' && !feedback(node)) {
      context.add('disclosure');
      return '';
    }
    if (!key && task(node)) {
      context.add('nested task');
      return '';
    }
    if (!key && feedback(node)) return '';
    if (!key && node.name === 'span' && hasClass(node, 'note')) {
      context.add('sidenote');
      return '';
    }
    for (const kind of ['tabs', 'stepper', 'steps', 'tree', 'flow', 'cells']) {
      if (!hasClass(node, kind)) continue;
      context.add(kind);
      if (kind === 'cells') return '\n[' + childElements(node).map(visit).join(' | ') + ']\n';
    }
    if (['svg', 'img', 'audio', 'video'].includes(node.name) || attr(node, 'data-zx-visual') !== undefined) {
      context.add('media');
      return ' [media] ';
    }
    if (node.name === 'a' && (node.children.length === 0 || attr(node, 'href'))) context.add('reference');
    if (node.name === 'br') return '\n';
    if (node.name === 'table') context.add('table');
    if (node.name === 'pre') return '\n' + node.children.map(visit).join('') + '\n';
    if (node.name === 'tr') return childElements(node).map(visit).join('\t') + '\n';
    const text = node.children.map(visit).join('');
    if (hasClass(node, 'math')) return '$' + text + '$';
    if (node.name === 'sup') return '^{' + text + '}';
    if (node.name === 'sub') return '_{' + text + '}';
    return isBlock(node) ? '\n' + text + '\n' : text;
  }
  return nodes.map(visit).join('\n').trim();
}

/* Never promote a task from within feedback to a separate blind question. */
function problem(node, kind) {
  if (
    hidden(node) ||
    feedback(node) ||
    closest(
      node.parent,
      (ancestor) =>
        hidden(ancestor) ||
        feedback(ancestor) ||
        task(ancestor) ||
        is(ancestor, 'span', 'note') ||
        ancestor.name === 'details' ||
        ancestor.name === 'svg'
    )
  )
    return null;
  const children = significantChildren(node);
  const context = new Set();
  let prompt, options, hints, solution;
  if (kind === 'quiz') {
    const parts = quizParts(node);
    options = parts.options;
    if (options && (hidden(options) || feedback(options))) return null;
    hints = parts.hints;
    solution = parts.explains;
    const boundary = children.findIndex((el) => isElement(el) && (el === options || feedback(el)));
    const stem = boundary < 0 ? children : children.slice(0, boundary);
    prompt = extract(stem, context);
    if (children.slice(stem.length).some((el) => el !== options && !hints.includes(el) && !solution.includes(el)))
      context.add('trailing content');
  } else {
    const answers = childElements(node).filter((el) => is(el, 'details', 'answer'));
    if (answers.length !== 1) return null;
    const boundary = children.indexOf(answers[0]);
    const stem = node.children.slice(0, node.children.indexOf(answers[0]));
    context.add('section');
    prompt = extract(stem, context);
    if (children.length > boundary + 1) context.add('trailing content');
    hints = stem.filter((el) => isElement(el) && (el.name === 'details' || hasClass(el, 'hint')));
    solution = answers[0].children.filter((el) => el.name !== 'summary');
  }
  const choices = options ? childElements(options).map((li) => extract([li], context)) : [];
  if (!prompt || choices.some((choice) => !choice)) return null;
  return { prompt, choices, needsContext: [...context], hints, solution };
}

/* The private editor's map and the solver's anonymous questions must share the same order. */
function* reviewItems(lesson, examples) {
  for (const node of lesson.elements) {
    const recall = lesson.recalls?.get(node);
    if (recall) {
      yield { node, kind: 'recall', parts: { ...recall, needsContext: [] } };
      continue;
    }
    if (!task(node)) continue;
    const kind = is(node, 'div', 'quiz') ? 'quiz' : 'example';
    if (kind === 'quiz' || examples) yield { node, kind, parts: problem(node, kind) };
  }
}

function reviewPacket(lessons, withKey = false, examples = false) {
  const hash = createHash('sha256');
  const questions = [];
  const manual = [];
  if (examples) hash.update('zhixu-practice/v1');
  for (const lesson of lessons) {
    hash.update(JSON.stringify([lesson.file, lesson.source]));
    for (const { node, kind, parts } of reviewItems(lesson, examples)) {
      if (!parts) {
        manual.push({ kind, file: lesson.file, line: node.line });
        continue;
      }
      const { prompt, choices, needsContext, hints, solution, reasons } = parts;
      const question = {
        number: questions.length + 1,
        ...((examples || reasons) && { kind }),
        prompt,
        choices,
        ...(reasons && { reasons }),
        needsContext
      };
      if (reasons) hash.update(parts.grade);
      const { evidence, checks, evidenceSource, evidenceContext } = parts;
      if (evidence) hash.update(JSON.stringify([evidenceSource, evidenceContext]));
      hash.update(JSON.stringify(question));
      if (withKey) {
        const location = [lesson.file, anchorOf(node)].filter(Boolean).join('#');
        question.key = {
          location,
          line: node.line,
          id: reasons ? attr(node, 'data-for') : attr(node, 'id') || null,
          answer: kind === 'example' ? null : (attr(node, 'data-answer') ?? null),
          ...(reasons && { reason: parts.reason }),
          ...(evidence && { evidence, checks, evidenceSource }),
          hint: reasons ? '' : extract(hints, new Set(), true),
          explanation: reasons ? parts.explanation : extract(solution, new Set(), true)
        };
      }
      questions.push(question);
    }
  }
  const manualQuizzes = manual.filter((item) => item.kind === 'quiz').length;
  return {
    schema: examples ? 'zhixu-practice/v1' : 'zhixu-review/v1',
    edition: hash.digest('hex'),
    mode: withKey ? 'key' : 'questions',
    ...(examples && { manualExamples: manual.length - manualQuizzes }),
    ...(manualQuizzes && { manualQuizzes }),
    ...(withKey && (examples || manual.length) && { manual }),
    questions
  };
}
module.exports = { reviewPacket, reviewItems, problem };
