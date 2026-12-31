/* Grade single-choice, multiple-choice, free-text and self-assessment items. */

import { $, $$, composing, h, today } from './dom.js';
import { dict, hash, own } from './plain.js';
import { page } from './course.js';
import { attempts, record, recordAttempt } from './store.js';
import { assistedLabel, progressLabel, quizProgress } from './attempts.js';
import { comparingNow } from './practice.js';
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
    const key = el.id || `q${hash(stem)}`;
    const version = own(page.lesson?.quizVersions ?? dict(), key);
    return { el, stem: reviewLabel(el, list), key, version };
  });
}

export function enhanceQuizzes(main, quizzes, onChange, state, history) {
  const sync = quizzes.map((quiz, index) =>
    setup(quiz, index + 1, onChange, quizProgress(state, history, page.file, quiz.key, quiz.version))
  );
  if (quizzes.length) main.append(answerSheet(quizzes));
  return (data, journal, newDay) =>
    quizzes.forEach(({ key, version }, i) => sync[i](quizProgress(data, journal, page.file, key, version), newDay));
}

export function quizScore(quizzes, state = record(), history = attempts()) {
  const results = quizzes.map(({ key, version }) => quizProgress(state, history, page.file, key, version));
  return {
    total: quizzes.length,
    objective: quizzes.filter(({ el }) => el.dataset.kind !== 'self').length,
    right: results.filter((result) => result.independent).length,
    completed: results.filter((result) => result.completed).length,
    pending: results.filter((result) => ['legacy', 'changed'].includes(result.state)).length
  };
}

function setup({ el, key, stem, version }, number, onChange, progress) {
  const list = optionList(el);
  const answer = el.dataset.answer ?? '';
  const kind = kindOf(Boolean(list), answer);
  const hint = $(':scope > .hint', el);
  const explain = $(':scope > .explain', el);
  const question = { kind, answer, hasHint: Boolean(hint) };

  el.id ||= `zx-quiz-${key}`;
  el.dataset.key = key;
  el.dataset.stem = stem;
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
  const saved = progress.completed;
  const target = { file: page.file, key, version, id: el.id, stem };
  const solution = kind !== 'self' ? h('button.zx-btn', { type: 'button' }, '查看答案') : null;
  const bar = h('div.zx-quiz-bar', null, field, action, solution, verdicts, status);
  if (explain) explain.before(bar);
  else el.append(bar);

  let lastEntry = progress.entry;
  let phase = saved ? 'review' : 'idle';
  let helpedOn = progress.help?.at;
  let hintShown = helpedOn === today() && progress.help?.type === 'hint';
  let failed = false;
  // If storage is full, an already visible hint still counts on the next successful write.
  let unsavedHelp;
  const helpNotice = () => (kind !== 'self' && helpedOn === today() ? '今天已获帮助，明天可独立重做' : '');

  function remember(type, given, followup) {
    if (followup || type === 'solution') helpedOn = today();
    const event = recordAttempt(target, type, given, followup, unsavedHelp);
    if (event) unsavedHelp = undefined;
    else if (followup || type === 'solution') unsavedHelp = { at: helpedOn, type: followup || type };
    failed = !event;
    if (event) lastEntry = event;
    onChange(key);
    return event;
  }

  const isRevealed = () => ['right', 'wrong', 'solution'].includes(phase);
  function paint(message) {
    const revealed = isRevealed();
    if (solution) solution.hidden = phase !== 'review';
    el.dataset.state = phase;
    status.textContent = [message, !version ? '缺少评分版本，请重新构建课程' : failed && '本次操作未保存']
      .filter(Boolean)
      .join(' · ');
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
    indicateChoice();
    action.textContent = revealed ? '重做' : kind === 'self' ? '看参考答案' : '检查答案';
  }

  function indicateChoice() {
    const ready = field ? !!field.value.trim() : options.some((option) => option.input.checked);
    action.classList.toggle('zx-btn--primary', !isRevealed() && ready);
  }
  el.addEventListener('input', indicateChoice);

  function clearAnswer() {
    for (const { input } of options) input.checked = false;
    if (field) field.value = '';
  }

  function restart() {
    clearAnswer();
    phase = 'idle';
    remember('restart');
    paint(helpNotice());
    (field ?? options[0]?.input ?? action).focus({ preventScroll: true });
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
    // A suspended page can miss midnight. Never score a retry as unaided with help still in view.
    if (helpedOn && helpedOn !== today()) {
      const visible = comparingNow(key);
      if (visible || phase === 'retry') unsavedHelp = { at: today(), type: visible ? 'reference' : 'hint' };
    }
    phase = phaseAfter(question, hintShown ? 2 : 1, given);
    if (phase === 'right') {
      const event = remember('correct', given);
      if (event?.type === 'assisted') {
        helpedOn = event.at;
        paint(`${assistedLabel(event.via)}，明天可独立重做`);
      } else if (!event && helpedOn === today()) paint('帮助后答对，不计入独立答对');
      else paint(event?.type === 'redo-correct' ? '独立重做答对' : '回答正确');
    } else {
      if (phase === 'retry') hintShown = true;
      remember('wrong', given, phase === 'retry' ? 'hint' : 'solution');
      paint(phase === 'retry' ? '不对，参考提示再想想' : `正确答案：${answerText(kind, answer)}`);
    }
  }

  action.addEventListener('click', () => {
    if (isRevealed()) {
      restart();
    } else if (kind === 'self') {
      phase = 'reference';
      remember('reference');
      paint('对照参考答案，自己判断');
    } else {
      check();
    }
  });
  verdicts.forEach((button, index) => {
    button.addEventListener('click', () => {
      phase = index === 0 ? 'right' : 'wrong';
      remember(index === 0 ? 'self-right' : 'self-wrong');
      paint(index === 0 ? '自评答对，不计入独立答对' : '自评未答对');
    });
  });
  field?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !composing(event)) check();
  });

  solution?.addEventListener('click', () => {
    phase = 'solution';
    remember('solution');
    paint(`正确答案：${answerText(kind, answer)}`);
    action.focus({ preventScroll: true });
  });
  el.addEventListener('zx-quiz-help', (event) => {
    helpedOn = event.detail;
    if (kind !== 'self' && !status.textContent.includes(helpNotice()))
      paint([isRevealed() && status.textContent, helpNotice()].filter(Boolean).join(' · '));
  });
  paint([progressLabel(progress), helpNotice()].filter(Boolean).join(' · '));
  // A different tab can submit the same task. Preserve in-progress inputs, hide superseded feedback.
  return (latest, newDay) => {
    if (!newDay && JSON.stringify(lastEntry) === JSON.stringify(latest.entry) && helpedOn === latest.help?.at) return;
    // A submitted value must never become a pre-filled independent answer on the next day.
    if (isRevealed()) clearAnswer();
    lastEntry = latest.entry;
    helpedOn = unsavedHelp?.at ?? latest.help?.at;
    hintShown = helpedOn === today() && latest.help?.type === 'hint';
    phase = latest.completed ? 'review' : 'idle';
    paint([progressLabel(latest), helpNotice()].filter(Boolean).join(' · '));
  };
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
