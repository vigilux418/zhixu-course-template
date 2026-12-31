'use strict';
/* Check glossary definitions, duplicate quiz prompts and unregistered files. */
const { attrText, getAttr } = require('./dom');
const { glossary, termOf } = require('./anatomy');
const { quizKey } = require('./lesson');
const { FILE_START } = require('./report');

function checkTerm(dfn, terms, report) {
  const term = termOf(dfn);
  const entry = terms.get(term);
  const def = attrText(dfn, 'data-def');
  if (entry && def !== '' && entry.element !== dfn) {
    const where = `${entry.file}, line ${entry.element.line}`;
    report.warn(
      dfn,
      'term/duplicate',
      `"${term}" is already defined at ${where}. Remove data-def and use <dfn>${term}</dfn>.`
    );
  }

  if (!entry && term !== '' && getAttr(dfn, 'data-def') === undefined) {
    report.error(
      dfn,
      'term/undefined',
      `Undefined term "${term}". Use <dfn data-def="…">${term}</dfn> on first occurrence.`
    );
  }
}

function checkTerms(lessons, reportFor) {
  const terms = glossary(lessons);
  for (const lesson of lessons) {
    const report = reportFor(lesson.file);
    for (const element of lesson.elements) {
      if (element.name === 'dfn') checkTerm(element, terms, report);
    }
  }
}

function checkQuizDuplicates(lessons, reportFor) {
  for (const lesson of lessons) {
    const seen = new Map();
    for (const quiz of lesson.quizzes) {
      const key = quizKey(quiz);
      const first = seen.get(key);
      if (first) {
        reportFor(lesson.file).error(
          quiz,
          'quiz/duplicate',
          `Quiz key ${key} also occurs on line ${first}. Assign unique IDs to avoid sharing progress between questions.`
        );
      } else {
        seen.set(key, quiz.line);
      }
    }
  }
}

function checkUnlisted(unlisted, reportFor) {
  for (const { file } of unlisted) {
    reportFor(file).error(
      FILE_START,
      'course/unlisted',
      `Unregistered lesson ${file}. Add it to course/course.js or move it outside the root directory.`
    );
  }
}

module.exports = { checkTerms, checkQuizDuplicates, checkUnlisted };
