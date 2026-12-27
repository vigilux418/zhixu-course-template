/* Course metadata shared by the reader and navigation. */

import { dict } from './plain.js';

const source = window.ZHIXU_COURSE;
const data = window.ZHIXU_DATA;

export const course = source;
export const terms = data.terms;
export const searchIndex = data.search;

export const lessons = source.units
  .flatMap((unit) => unit.lessons.map((file) => ({ file, unit })))
  .map((entry, index) => ({
    title: entry.file,
    description: '',
    minutes: 0,
    sections: [],
    labels: dict(),
    quizzes: 0,
    ...data.lessons[entry.file],
    ...entry,
    number: index + 1,
    stale: !data.lessons[entry.file]
  }));

function viewOf(file) {
  return {
    file,
    home: file === 'index.html',
    lesson: lessons.find((lesson) => lesson.file === file)
  };
}

export const page = viewOf(ZHIXU.file);

export function showPage(file) {
  Object.assign(page, viewOf(file));
  ZHIXU.file = file;
}

export const lessonByFile = (name) => lessons.find((lesson) => lesson.file === name);

export const lessonName = (lesson) => `第 ${lesson.number} 讲`;

export function minutesText(minutes) {
  if (minutes < 60) return `约 ${minutes} 分钟`;
  const rest = minutes % 60;
  return `约 ${Math.floor(minutes / 60)} 小时${rest ? ` ${rest} 分钟` : ''}`;
}
