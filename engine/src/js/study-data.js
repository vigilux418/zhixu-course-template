/* The course travels without this private notebook. Review cards and attempts have independent version keys. */
import { course } from './course.js';
import { annotationId } from './annotation-store.js';
import { validWorkings } from './reasoning.js';
import { today } from './dom.js';

export const STUDY_KEY = 'zhixu:study:1:' + course.id;
export const studyModes = {
  hint: '只提示下一步',
  check: '检查我的推理',
  explain: '解释这处疑问',
  vary: '换条件出一道题'
};
export const emptyQuestion = () => ({ refs: [], question: '', mode: 'hint', reply: '' });

const within = (v, limit) => typeof v === 'string' && v.length <= limit;
const validExcerpt = (r) =>
  r &&
  typeof r.file === 'string' &&
  /^[a-z0-9][a-z0-9-]*\.html$/.test(r.file) &&
  within(r.anchor, 250) &&
  /^(?:[a-z][a-z0-9-]*)?$/.test(r.anchor) &&
  within(r.version, 16) &&
  /^(?:[a-f0-9]{16})?$/.test(r.version) &&
  within(r.text, 2000) &&
  !!r.text.trim() &&
  typeof r.figure === 'boolean' &&
  (r.figure || (Number.isInteger(r.position) && r.position >= -1 && within(r.fingerprint, 12))) &&
  within(r.quiz, 250) &&
  /^[a-z0-9-]*$/.test(r.quiz);

function isQuestion(q) {
  return (
    q &&
    Array.isArray(q.refs) &&
    q.refs.length <= 8 &&
    q.refs.every(validExcerpt) &&
    within(q.question, 2000) &&
    within(q.reply, 8000) &&
    typeof q.mode === 'string' &&
    Object.hasOwn(studyModes, q.mode)
  );
}

export function isStudy(data) {
  return (
    !!data &&
    validWorkings(data.workings) &&
    isQuestion(data.draft) &&
    Array.isArray(data.cards) &&
    new Set(data.cards.map((c) => c?.id)).size === data.cards.length &&
    data.cards.every(
      (c) =>
        isQuestion(c) &&
        c.refs.length &&
        within(c.id, 32) &&
        /^[a-f0-9]{32}$/.test(c.id) &&
        within(c.day, 10) &&
        /^\d{4}-\d\d-\d\d$/.test(c.day) &&
        within(c.retry, 2000)
    )
  );
}

export function readStudy() {
  const data = JSON.parse(localStorage.getItem(STUDY_KEY));
  if (data === null || data === undefined) return { draft: emptyQuestion(), cards: [] };
  if (!isStudy(data)) throw new Error('Invalid study record');
  return data;
}

export const saveStudy = (data) => ZHIXU.write(STUDY_KEY, data);

export function questionCard(draft) {
  return { ...draft, id: annotationId(), day: today(), retry: '' };
}

/* This allowlist is also the preview. No neighboring text, private revisions, local keys or earlier replies. */
export function studyPrompt(draft) {
  const parts = draft.refs.map(({ text }, index) => '[' + (index + 1) + '] ' + text);
  return [studyModes[draft.mode], ...parts, draft.question.trim()].filter(Boolean).join('\n\n');
}

export function studyMarkdown(card) {
  const block = (text) =>
    text
      .split(/\r\n?|\n/)
      .map((line) => '    ' + line)
      .join('\n');
  const header = [
    '---',
    'zhixu_course: ' + JSON.stringify(course.id),
    'zhixu_card: ' + JSON.stringify(card.id),
    'date: ' + card.day,
    '---'
  ].join('\n');
  const body = [header, '# ' + studyModes[card.mode], block(card.question)];
  for (const [i, r] of card.refs.entries()) {
    body.push(
      '## ' +
        (i + 1) +
        ' · [' +
        r.file +
        '](./' +
        r.file +
        (r.anchor ? '#' + r.anchor : '') +
        ') · ' +
        (r.version || '旧版'),
      block(r.text)
    );
  }
  if (card.reply) body.push('## 参考回复', block(card.reply));
  if (card.retry) body.push('## 我的重做', block(card.retry));
  return body.join('\n\n') + '\n';
}
