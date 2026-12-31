/* Store one reading record per course ID. */

import { course, lessonByFile, page } from './course.js';
import { h, today } from './dom.js';
import { dict, own } from './plain.js';
import { filled, isAttempts, isRecord } from './record-shape.js';
import { appendAttempt, isAttemptList } from './attempts.js';

const KEY = `zhixu:course:${course.id}`;
// Older readers write a closed set of fields to KEY. Never put versioned history there.
const ATTEMPTS_KEY = `zhixu:attempts:1:${course.id}`;

export function record() {
  return filled(ZHIXU.read(KEY));
}

export function readCourseRecord() {
  const data = JSON.parse(localStorage.getItem(KEY));
  if (data !== null && !isRecord(data)) throw new Error('Invalid reading record');
  return filled(data);
}

let warned = false;

function persist(data, key = KEY) {
  const saved = ZHIXU.write(key, data);
  if (!saved && !warned) {
    warned = true;
    const text = '学习记录无法保存：浏览器不允许这个页面存储数据。阅读不受影响，但进度、小测和笔记不会留下来。';
    document.body.prepend(h('p.zx-alert', { role: 'alert' }, text));
  }
  return saved;
}

export function update(change) {
  let data;
  try {
    data = readCourseRecord();
  } catch {
    return false;
  }
  change(data);
  return persist(data);
}

export const saveRecord = (data) => persist(data);

export function attempts() {
  const history = ZHIXU.read(ATTEMPTS_KEY);
  return isAttempts(history) ? history : dict();
}

/* A backup or destructive operation must distinguish an empty journal from an unreadable one. */
export function readAttempts() {
  const history = JSON.parse(localStorage.getItem(ATTEMPTS_KEY)) ?? dict();
  if (!isAttempts(history)) throw new Error('Invalid quiz history');
  return history;
}

export function saveAttempts(history) {
  return (history === null || isAttempts(history)) && persist(history, ATTEMPTS_KEY);
}

export function recordAttempt(target, type, given, followup, unsavedHelp) {
  if (!target.version) return null;
  let history;
  try {
    history = readAttempts();
  } catch {
    return null;
  }
  const date = today();
  if (unsavedHelp && unsavedHelp.at === date) appendAttempt(history, target, date, unsavedHelp.type);
  const event = appendAttempt(history, target, date, type, given);
  if (followup) appendAttempt(history, target, date, followup);
  return isAttemptList(history[target.file][target.key]) && persist(history, ATTEMPTS_KEY) ? event : null;
}

/* Validate all references first, then account for one question with one history write. */
export function markStudyHelp(refs) {
  if (!refs.some((r) => r.quiz)) return true;
  const notified = new Set();
  const marked = new Set();
  let history;
  try {
    history = readAttempts();
  } catch {
    return false;
  }
  const at = today();
  for (const { file, quiz: key, version: edition } of refs) {
    if (!key) continue;
    const lesson = lessonByFile(file);
    const version = own(lesson?.quizVersions ?? dict(), key);
    if (!version || !edition || edition !== lesson.sourceVersion) return false;
    const identity = file + '#' + key;
    if (marked.has(identity)) continue;
    marked.add(identity);
    const fallback = 'zx-quiz-' + key;
    const el =
      page.file === file
        ? [document.getElementById(key), document.getElementById(fallback)].find((node) => node?.dataset.key === key)
        : null;
    appendAttempt(
      history,
      { file, key, version, id: el?.id ?? fallback, stem: el?.dataset.stem || '回到原题' },
      at,
      'ai'
    );
    if (el) notified.add(el);
  }
  if (!saveAttempts(history)) return false;
  for (const el of notified) el.dispatchEvent(new CustomEvent('zx-quiz-help', { detail: at }));
  return true;
}

export function saveLectureNote(file, baseline, markdown) {
  let data;
  try {
    data = readCourseRecord();
  } catch {
    return 'unavailable';
  }
  if ((data.notes[file] ?? '') !== baseline) return 'conflict';
  if (markdown) data.notes[file] = markdown;
  else delete data.notes[file];
  return persist(data) ? 'saved' : 'unavailable';
}

export function onRemoteChange(listener, signal) {
  addEventListener(
    'storage',
    (event) => {
      if (event.key === KEY) listener();
    },
    { signal }
  );
}

export function setPref(name, value) {
  ZHIXU.write('zhixu:prefs', { ...ZHIXU.prefs(), [name]: value });
  ZHIXU.applyPrefs();
}
