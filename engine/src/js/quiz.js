/* Grade single-choice, multiple-choice, free-text and self-assessment items. */

import { $, $$, composing, h, today } from './dom.js';
import { dict, hash, own } from './plain.js';
import { page } from './course.js';
import { record, update } from './store.js';
import { answerText, kindOf, phaseAfter } from './grading.js';

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const KIND_NAMES = { choice: '单选', multi: '多选', fill: '填空', self: '自评' };
const optionList = (el) => $$(':scope > ol', el).pop();

/* Keep the original stem for storage identity and show only the question on the review list. */
function reviewLabel(el, list) {
  const omit = '.hint, .explain, .answer, .quiz, .example, details, [hidden], .note, svg, template, script, style';
  const chunks = [];
  for (const node of el.childNodes) {
    if (node === list || node.matches?.('.hint,.explain,.answer')) break;
    if (node.nodeType === Node.TEXT_NODE) chunks.push(node.data);
    else if (node.nodeType === Node.ELEMENT_NODE && !node.matches(omit)) {
      const copy = node.cloneNode(true);
      copy.querySelectorAll(omit).forEach((child) => child.remove());
      chunks.push(copy.textContent);
    }
  }
  return chunks.join(' ').replace(/\s+/g, ' ').trim().slice(0, 80) || '回到原题';
}

export function readQuizzes(main) {
  return $$('div.quiz', main).map((el) => {
    const list = optionList(el);
    const stem = [...el.children]
      .filter((child) => child !== list && !child.matches('.hint, .explain'))
      .map((child) => child.textContent)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { el, stem: reviewLabel(el, list), key: el.id || `q${hash(stem)}` };
  });
}

export function enhanceQuizzes(main, quizzes, onChange) {
  quizzes.forEach((quiz, index) => setup(quiz, index + 1, onChange));
  if (quizzes.length) main.append(answerSheet(quizzes));
}

export function quizScore(quizzes) {
  const saved = record().quiz[page.file] ?? dict();
  return { total: quizzes.length, right: quizzes.filter((quiz) => own(saved, quiz.key)?.ok).length };
}

function setup({ el, key, stem }, number, onChange) {
  const list = optionList(el);
  const answer = el.dataset.answer ?? '';
  const kind = kindOf(Boolean(list), answer);
  const hint = $(':scope > .hint', el);
  const explain = $(':scope > .explain', el);
  const question = { kind, answer, hasHint: Boolean(hint) };

  el.id ||= `zx-quiz-${key}`;
  el.dataset.key = key;
  el.dataset.kind = kind;
  el.dataset.label = `小测 ${number} · ${KIND_NAMES[kind]}`;
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', el.dataset.label);

  const options = [...(list?.children ?? [])].map((item, index) => {
    const input = h('input', {
      type: kind === 'multi' ? 'checkbox' : 'radio',
      name: el.id,
      autocomplete: 'off',
      value: LETTERS[index]
    });
    item.append(h('label.zx-opt', null, input, h('span', null, ...item.childNodes)));
    return { item, input };
  });
  const field =
    kind === 'fill' ? h('input.zx-fill', { type: 'text', autocomplete: 'off', 'aria-label': '你的答案' }) : null;
  const action = h('button.zx-btn', { type: 'button' });
  const verdicts =
    kind === 'self'
      ? [h('button.zx-btn', { type: 'button' }, '我答对了'), h('button.zx-btn', { type: 'button' }, '没答对')]
      : [];
  const status = h('span.zx-quiz-status', { role: 'status' });
  // Retain progress across visits without revealing the solution before a fresh attempt.
  const saved = own(record().quiz[page.file] ?? dict(), key);
  const solution = saved && kind !== 'self' ? h('button.zx-btn', { type: 'button' }, '查看答案') : null;
  const bar = h('div.zx-quiz-bar', null, field, action, solution, verdicts, status);
  if (explain) explain.before(bar);
  else el.append(bar);

  let phase = saved ? 'review' : 'idle';
  let tries = 0;

  const isRevealed = () => ['right', 'wrong', 'solution'].includes(phase);
  function paint(message) {
    const revealed = isRevealed();
    if (solution) solution.hidden = phase !== 'review';
    el.dataset.state = phase;
    status.textContent = message;
    for (const { item, input } of options) {
      input.disabled = revealed;
      if (!revealed) delete item.dataset.mark;
      else if (answer.split(',').includes(input.value)) item.dataset.mark = 'right';
      else if (input.checked) item.dataset.mark = 'wrong';
    }
    if (field) field.disabled = revealed;
    if (hint) hint.hidden = phase !== 'retry';
    if (explain) explain.hidden = !revealed && phase !== 'reference';
    for (const button of verdicts) button.hidden = phase !== 'reference';
    action.hidden = phase === 'reference';
    action.textContent = revealed ? '重做' : kind === 'self' ? '看参考答案' : '检查答案';
  }

  function restart() {
    for (const { input } of options) input.checked = false;
    if (field) field.value = '';
    phase = 'idle';
    tries = 0;
    paint('');
    (field ?? options[0]?.input ?? action).focus({ preventScroll: true });
  }

  function remember(ok) {
    update((data) => {
      data.quiz[page.file] ??= dict();
      data.quiz[page.file][key] = { ok, at: today(), stem, id: el.id };
    });
    onChange();
  }

  function settle(right, message) {
    phase = right ? 'right' : 'wrong';
    remember(right && tries === 1);
    paint(message);
  }

  function check() {
    const given = field
      ? field.value
      : options
          .filter(({ input }) => input.checked)
          .map(({ input }) => input.value)
          .join(',');
    if (!given.trim()) {
      paint(field ? '先填写答案' : '先选一个选项');
      return;
    }
    tries += 1;
    const next = phaseAfter(question, tries, given);
    if (next === 'retry') {
      phase = next;
      remember(false);
      paint('不对，再想想');
    } else if (next === 'right') {
      settle(true, tries === 1 ? '回答正确' : '提示后答对，可独立重做');
    } else {
      settle(false, `正确答案：${answerText(kind, answer)}`);
    }
  }

  action.addEventListener('click', () => {
    if (isRevealed()) {
      restart();
    } else if (kind === 'self') {
      phase = 'reference';
      paint('对照参考答案，自己判断');
    } else {
      check();
    }
  });
  verdicts.forEach((button, index) => {
    button.addEventListener('click', () => {
      tries = 1;
      settle(index === 0, index === 0 ? '记为答对' : '记为没答对');
    });
  });
  field?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !composing(event)) check();
  });

  solution?.addEventListener('click', () => {
    phase = 'solution';
    paint(`正确答案：${answerText(kind, answer)}`);
    action.focus({ preventScroll: true });
  });
  paint(!saved ? '' : saved.ok ? '上次独立答对' : '待回顾');
}

function answerSheet(quizzes) {
  const items = quizzes.map(({ el }) => {
    const answer = el.dataset.answer;
    const explain = $(':scope > .explain', el);
    const item = h('li', null, answer && h('strong', null, answerText(el.dataset.kind, answer)));
    if (explain) item.append(...[...explain.cloneNode(true).childNodes]);
    return item;
  });
  return h('section.zx-answers', null, h('h2', null, '参考答案'), h('ol', null, items));
}
