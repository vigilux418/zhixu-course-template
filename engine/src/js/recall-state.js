/* Two selections share a reserved journal key. An outcome is committed before reasons are visible.
   The prefix in given records practice (p) or a later local date (d). A dash means undecided. */
import { appendAttempt, historyFor, helpOf, verdictOf, MAX_EVENTS } from './attempts.js';

const recallOptions = 'abcdef';
function validDay(at) {
  const time = Date.parse(at + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === at;
}

function validPick(value, list) {
  return value === '-' || (value?.length === 1 && recallOptions.slice(0, list.length).includes(value));
}

function parseRecall(last, item) {
  if (!last?.given || !/^[dp]:[a-f-]{1,2}$/.test(last.given) || !validDay(last.at)) return;
  const [mode, , answer, reason] = last.given;
  if (!item) return { answer, reason, delayed: mode === 'd' };
  if (!validPick(answer, item.choices) || (reason && !validPick(reason, item.reasons))) return;
  const right = answer === item.answer && (!reason || reason === item.reason);
  if (right ? !['correct', 'redo-correct'].includes(last.type) : last.type !== 'wrong') return;
  return { answer, reason, delayed: mode === 'd', at: last.at, right };
}

function followsLock(result, lock) {
  return lock && !lock.reason && lock.answer === result.answer && (!result.delayed || lock.delayed);
}

/* Called only after validating the general attempt schema. Check known editions against their actual
   options and keys. A bounded history may start with a result whose lock has already been evicted. */
export function validRecallBackup(history, pairs) {
  const definitions = new Map();
  for (const pair of pairs) {
    if (!pair.recall) continue;
    const [source] = pair.tasks;
    definitions.set(source.file + '#@recall:' + source.quiz, pair.recall);
  }
  for (const [file, entries] of Object.entries(history)) {
    for (const [key, events] of Object.entries(entries)) {
      if (!key.startsWith('@recall:')) continue;
      const item = definitions.get(file + '#' + key);
      const previous = new Map();
      for (const event of events) {
        if (event.id !== key.slice(8) || !['correct', 'redo-correct', 'wrong'].includes(event.type)) return false;
        const current = item?.grade === event.version;
        const result = parseRecall(event, current ? item : null);
        if (!result) return false;
        const lock = previous.get(event.version);
        if (result.reason) {
          if (lock ? !followsLock(result, lock) : events.filter((e) => e.version === event.version).length < MAX_EVENTS)
            return false;
        } else if (lock && !lock.reason) return false;
        previous.set(event.version, result);
      }
    }
  }
  return true;
}

export function recallState(pair, history, day) {
  const item = pair.recall;
  if (!item) return;
  const dates = [];
  for (const task of pair.tasks) {
    const events = historyFor(history, task.file, task.quiz).filter((e) => e.version === task.grade);
    const attempt = verdictOf(events);
    if (!attempt?.given?.trim() || !validDay(attempt.at)) return;
    dates.push(attempt.at);
    const help = helpOf(events);
    if (help && !validDay(help.at)) return;
    if (help) dates.push(help.at);
  }
  const [source] = pair.tasks;
  const target = {
    file: source.file,
    key: '@recall:' + source.quiz,
    version: item.grade,
    id: source.quiz,
    // The author limit counts code points. The existing journal limit counts UTF-16 units.
    stem: pair.decision.slice(0, 80).replace(/[\uD800-\uDBFF]$/, '')
  };
  const events = historyFor(history, target.file, target.key).filter((e) => e.version === item.grade);
  const last = parseRecall(events.at(-1), item);
  if (events.length && !last) return;
  if (last?.reason) {
    const lock = parseRecall(events.at(-2), item);
    if (!followsLock(last, lock)) return;
  }
  const exposure = dates.sort().at(-1);
  const pending = last && !last.reason;
  const done = last?.delayed && last.reason && last.right;
  const waiting = last?.reason && last.at >= day;
  const delayed = pending ? last.delayed && exposure < last.at && last.at <= day : exposure < day;
  const step = pending ? 'reason' : done || waiting ? 'report' : 'answer';
  const mode = step === 'report' ? last.delayed : delayed;
  const stamp = JSON.stringify([day, step, mode, exposure, events.at(-1)]);
  return {
    target,
    step,
    mode,
    last,
    writtenOn: step === 'report' ? events.at(-2).at : pending ? last.at : day,
    previousDay: step === 'report' ? events.at(-4)?.at : undefined,
    previous: step === 'report' ? parseRecall(events.at(-3), item) : undefined,
    done: Boolean(done),
    stamp
  };
}

/* Check against the latest local record under the reader's lock. Never advance from stale UI. */
export function chooseRecall(pair, history, day, stamp, pick) {
  const state = recallState(pair, history, day);
  if (!state || state.stamp !== stamp || state.step === 'report') return false;
  const item = pair.recall;
  const second = state.step === 'reason';
  if (!validPick(pick, second ? item.reasons : item.choices)) return false;
  const answer = second ? state.last.answer : pick;
  const right = answer === item.answer && (!second || pick === item.reason);
  const given = (state.mode ? 'd:' : 'p:') + answer + (second ? pick : '');
  appendAttempt(history, state.target, day, right ? 'correct' : 'wrong', given);
  return true;
}
