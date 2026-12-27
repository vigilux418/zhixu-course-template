'use strict';
/* The solver and answer key must describe the same revision. Never export HTML attributes as prompt text. */
const { createHash } = require('node:crypto');
const { attr, childElements, hasClass, isElement, isText, isBlock } = require('./dom');
const { quizParts, anchorOf } = require('./anatomy');

function extract(nodes, context, key = false) {
  function visit(node) {
    if (isText(node)) return node.value;
    if (!isElement(node)) return '';
    if (['style', 'script', 'template'].includes(node.name) || attr(node, 'hidden') !== undefined) return '';
    if (!key && ['explain', 'hint', 'answer'].some((c) => hasClass(node, c))) return '';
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
    if (node.name === 'details') {
      context.add('disclosure');
      return visit(childElements(node).find((el) => el.name === 'summary') || {});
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

function reviewPacket(lessons, withKey = false) {
  const hash = createHash('sha256');
  const questions = [];
  for (const lesson of lessons) {
    hash.update(JSON.stringify([lesson.file, lesson.source]));
    for (const quiz of lesson.quizzes) {
      const { stem, options, explains, hints } = quizParts(quiz);
      const context = new Set();
      const question = {
        number: questions.length + 1,
        prompt: extract(stem, context),
        choices: options ? childElements(options).map((li) => extract([li], context)) : [],
        needsContext: [...context]
      };
      hash.update(JSON.stringify(question));
      if (withKey) {
        const location = [lesson.file, anchorOf(quiz)].filter(Boolean).join('#');
        question.key = {
          location,
          line: quiz.line,
          id: attr(quiz, 'id') || null,
          answer: attr(quiz, 'data-answer') ?? null,
          hint: extract(hints, new Set(), true),
          explanation: extract(explains, new Set(), true)
        };
      }
      questions.push(question);
    }
  }
  return { schema: 'zhixu-review/v1', edition: hash.digest('hex'), mode: withKey ? 'key' : 'questions', questions };
}
module.exports = { reviewPacket };
