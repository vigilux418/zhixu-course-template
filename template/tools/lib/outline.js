'use strict';
/* List course metadata, reference targets and terms. */
const { glossary } = require('./anatomy');
const { lessonEntry, wordCount } = require('./lesson');

const INDENT = ' '.repeat(2);

function lessonLines(lesson, terms) {
  const { title, minutes, quizzes, sections, labels } = lessonEntry(lesson);
  const facts = [`~${minutes} min`, `${wordCount(lesson)} words`, quizzes > 0 && `${quizzes} quizzes`]
    .filter(Boolean)
    .join(', ');
  const lines = [`Lesson ${lesson.number}  ${lesson.file}  ${title} (${facts})`];
  sections.forEach((section, index) => {
    lines.push(`${INDENT}${lesson.number}.${index + 1}  #${section.id}  ${section.title}`);
  });
  const numbered = Object.entries(labels).map(([id, label]) => `${label} #${id}`);
  if (numbered.length > 0) lines.push(`${INDENT}References: ${numbered.join(' · ')}`);
  const defined = terms.filter(([, term]) => term.file === lesson.file).map(([term]) => term);
  if (defined.length > 0) lines.push(`${INDENT}Terms: ${defined.join(', ')}`);
  return lines;
}

function formatOutline(course, lessons) {
  const terms = [...glossary(lessons)];
  const byFile = new Map(lessons.map((lesson) => [lesson.file, lesson]));
  const minutes = lessons.reduce((sum, lesson) => sum + lessonEntry(lesson).minutes, 0);
  const lines = [
    `${course.title} (ID: ${course.id}) — ${lessons.length} lessons, ~${minutes} min`,
    'Use <a href="lesson.html#id"></a> to insert an automatic cross-reference. Use <dfn>term</dfn> for a previously defined term.',
    'Word counts include Chinese characters and Latin words, excluding code and equations.'
  ];
  for (const unit of course.units) {
    lines.push('', unit.title || '(Ungrouped)');
    for (const file of unit.lessons) {
      const lesson = byFile.get(file);
      const body = lesson ? lessonLines(lesson, terms) : [`${file} (missing file)`];
      lines.push(...body.map((line) => INDENT + line));
    }
  }
  return lines.join('\n');
}

module.exports = { formatOutline };
