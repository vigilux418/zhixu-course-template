/* Validate imported records before replacing browser storage. */

import { dict, own } from './plain.js';
import { isAttemptList, quizProgress } from './attempts.js';

const isText = (value) => typeof value === 'string';
const isList = (isItem) => (value) => Array.isArray(value) && value.every(isItem);
const isMap = (isItem) => (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every(isItem);
const isAnswer = (value) =>
  isMap(() => true)(value) && typeof value.ok === 'boolean' && [value.at, value.stem, value.id].every(isText);

const FIELDS = {
  done: [dict, isMap(isText)],
  place: [dict, isMap(isText)],
  quiz: [dict, isMap(isMap(isAnswer))],
  tasks: [dict, isMap(isList(isText))],
  notes: [dict, isMap(isText)],
  tabs: [() => [], isList(isText)],
  last: [() => null, (value) => value === null || isText(value)]
};

const LEGACY = { quizKeys: [dict, isMap(isList(isText))] };

export const isAttempts = isMap(isMap(isAttemptList));

export const filled = (data) => {
  const source = data ?? dict();
  return Object.fromEntries(
    Object.entries(FIELDS).map(([field, [empty, fits]]) => {
      const value = own(source, field);
      return [field, fits(value) ? value : empty()];
    })
  );
};

export const isRecord = (data) => {
  if (!isMap(() => true)(data)) return false;
  return Object.entries(data).every(([field, value]) => {
    const known = own(FIELDS, field) ?? own(LEGACY, field);
    return Boolean(known) && known[1](value);
  });
};

export function answersOf(data, file, keys, history = dict(), versions = dict()) {
  const current = keys ?? Object.keys(own(data.quiz, file) ?? dict());
  return current
    .map((key) => quizProgress(data, history, file, key, own(versions, key)))
    .filter((progress) => progress.entry);
}
