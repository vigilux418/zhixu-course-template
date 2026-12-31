/* One interpretation of versioned evidence for the lesson, score and review list. */
import { dict, own } from './plain.js';

const VERDICTS = ['correct', 'redo-correct', 'assisted', 'wrong', 'self-right', 'self-wrong'];
const HELP = ['hint', 'solution', 'reference', 'ai'];
const MAX_EDITIONS = 4;
export const MAX_EVENTS = 8;
const MAX_GIVEN = 256;
export const verdictOf = (events) => events.findLast((event) => VERDICTS.includes(event.type));
export const helpOf = (events) => events.findLast((event) => HELP.includes(event.type));

export function isAttemptList(events) {
  if (!Array.isArray(events) || !events.length || events.length > MAX_EDITIONS * MAX_EVENTS) return false;
  const counts = new Map();
  return events.every((event) => {
    if (!event || typeof event !== 'object' || Array.isArray(event)) return false;
    const { version, at, type, id, stem, given, via } = event;
    counts.set(version, (counts.get(version) ?? 0) + 1);
    const answer = ['correct', 'redo-correct', 'assisted', 'wrong'].includes(type);
    return (
      counts.size <= MAX_EDITIONS &&
      counts.get(version) <= MAX_EVENTS &&
      typeof version === 'string' &&
      /^g1-[a-f0-9]{16}$/.test(version) &&
      typeof at === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(at) &&
      typeof id === 'string' &&
      id !== '' &&
      typeof stem === 'string' &&
      stem.length <= 80 &&
      (VERDICTS.includes(type) || HELP.includes(type) || type === 'restart') &&
      (answer ? typeof given === 'string' && given.length <= MAX_GIVEN : given === undefined) &&
      (type === 'assisted' ? HELP.includes(via) : via === undefined) &&
      Object.keys(event).every((key) => ['version', 'at', 'type', 'id', 'stem', 'given', 'via'].includes(key))
    );
  });
}

export function historyFor(history, file, key) {
  return own(own(history, file) ?? dict(), key) ?? [];
}

/* Keep the last verdict and last help even after repeated restarts. Revisiting an older edition
   must not replace the result for the current one. Keep the four most recently used editions. */
export function appendAttempt(history, { file, key, version, id, stem }, at, type, given) {
  const prior = historyFor(history, file, key);
  const current = prior.filter((item) => item.version === version);
  const help = helpOf(current);
  if (type === 'correct') {
    if (help?.at === at) type = 'assisted';
    else if (verdictOf(current)) type = 'redo-correct';
  }
  const event = { version, at, type, id, stem };
  if (type === 'assisted') event.via = help.type;
  if (given !== undefined) event.given = given.slice(0, MAX_GIVEN);
  current.push(event);
  const keep = new Set([verdictOf(current), helpOf(current)].filter(Boolean));
  const versions = [...new Set([...prior, event].reverse().map((item) => item.version))].slice(0, MAX_EDITIONS);
  for (let i = current.length - 1; i >= 0 && keep.size < MAX_EVENTS; i--) keep.add(current[i]);
  const retained = [...prior, event].filter((item) =>
    item.version === version ? keep.has(item) : versions.includes(item.version)
  );
  const lesson = own(history, file) ?? dict();
  Object.defineProperty(lesson, key, { value: retained, enumerable: true, configurable: true });
  Object.defineProperty(history, file, { value: lesson, enumerable: true, configurable: true });
  return event;
}

export function quizProgress(data, history, file, key, version) {
  const events = historyFor(history, file, key);
  const current = events.filter((item) => version && item.version === version);
  const entry = current.at(-1) ?? events.at(-1) ?? own(own(data.quiz, file) ?? dict(), key);
  const verdict = verdictOf(current);
  const help = helpOf(current);
  const independent = verdict?.type === 'correct' || verdict?.type === 'redo-correct';
  const state = !entry
    ? 'new'
    : !current.length
      ? events.length
        ? 'changed'
        : 'legacy'
      : (verdict?.type ?? help?.type ?? 'new');
  return {
    state,
    entry,
    verdict,
    help,
    independent,
    completed: Boolean(verdict),
    review: Boolean(entry) && !independent && state !== 'self-right'
  };
}

export function assistedLabel(via) {
  return { hint: '提示后答对', solution: '看解后答对', ai: '求助后答对', reference: '对照后答对' }[via];
}

export function progressLabel(progress) {
  if (progress.state === 'legacy') {
    const { at, ok } = progress.entry;
    return `${at} 的历史记录为${ok ? '答对' : '答错'}，待核验`;
  }
  if (progress.state === 'assisted') return `上次${assistedLabel(progress.verdict.via)}，待独立重做`;
  const labels = {
    new: '',
    changed: '题目已更新，请重新作答',
    correct: '上次独立答对',
    'redo-correct': '上次独立重做答对',
    wrong: '上次答错，待回顾',
    'self-right': '上次自评答对',
    'self-wrong': '上次自评未答对',
    reference: '已看参考答案，待自评',
    hint: '已看提示，待练习',
    solution: '已看答案，待练习',
    ai: '已求助，待练习'
  };
  return labels[progress.state];
}
