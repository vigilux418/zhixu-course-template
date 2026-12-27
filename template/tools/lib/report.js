'use strict';
/* Collect, summarize and format diagnostics. */

const FILE_START = { line: 1, col: 1 };

/* Map positions from the escaped working text to the original lesson source. */
function reporterFor(file, problems, place = (at) => at) {
  const add = (level) => (at, rule, message) => {
    const { line, col } = place(at);
    problems.push({ file, line, col, level, rule, message });
  };
  return { error: add('error'), warn: add('warning') };
}

function summarize(problems, lessonCount, notes) {
  const errors = problems.filter((problem) => problem.level === 'error').length;
  return { ok: errors === 0, errors, warnings: problems.length - errors, lessons: lessonCount, problems, notes };
}

function focusOn(result, files) {
  const mine = result.problems.filter((problem) => files.includes(problem.file));
  const others = result.problems.length - mine.length;
  const more =
    others > 0
      ? [`${others} additional issue(s) in other files. Run build without a filename to see all results.`]
      : [];
  return summarize(mine, files.length, [...result.notes, ...more]);
}

const widthOf = (text) => [...text].reduce((sum, char) => sum + (char.codePointAt(0) > 0xff ? 2 : 1), 0);

const padTo = (text, width) => text + ' '.repeat(Math.max(0, width - widthOf(text)));

function widest(texts) {
  return Math.max(...texts.map((text) => text.length));
}

function fileBlock(file, problems) {
  const gap = ' '.repeat(2);
  const places = problems.map((problem) => `${problem.line}:${problem.col}`);
  const placeWidth = widest(places);
  const ruleWidth = widest(problems.map((problem) => problem.rule));
  const rows = problems.map((problem, index) => {
    const cells = [
      places[index].padEnd(placeWidth),
      problem.level.padEnd('warning'.length),
      problem.rule.padEnd(ruleWidth),
      problem.message
    ];
    return gap + cells.join(gap);
  });
  return [file, ...rows, ''];
}

function formatReport(result) {
  const byFile = new Map();
  for (const problem of result.problems) {
    if (!byFile.has(problem.file)) byFile.set(problem.file, []);
    byFile.get(problem.file).push(problem);
  }
  const blocks = [...byFile].flatMap(([file, problems]) => fileBlock(file, problems));
  const summary = result.ok
    ? `✓ Validation passed (${result.lessons} ${result.lessons === 1 ? 'lesson' : 'lessons'}, ${result.warnings} ${result.warnings === 1 ? 'warning' : 'warnings'})`
    : `✗ Validation failed: ${result.errors} ${result.errors === 1 ? 'error' : 'errors'}, ${result.warnings} ${result.warnings === 1 ? 'warning' : 'warnings'} (${result.lessons} ${result.lessons === 1 ? 'lesson' : 'lessons'})`;
  return [...blocks, ...result.notes, summary].join('\n');
}

module.exports = { FILE_START, reporterFor, summarize, focusOn, formatReport, widthOf, padTo };
