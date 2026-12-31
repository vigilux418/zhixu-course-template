'use strict';
/* Validate the manifest and all lessons without changing the files. */
const path = require('path');
const { TEMPLATE_DIR, COURSE_FILE, isFile, isInside, rootHtmlFiles } = require('./files');
const { loadCourse } = require('./course');
const { loadLesson } = require('./lesson');
const { localPath } = require('./refs');
const { reporterFor, summarize } = require('./report');
const { checkDocument } = require('./rules-document');
const { checkStructure } = require('./rules-structure');
const { checkMarkup } = require('./rules-markup');
const { checkCode } = require('./rules-code');
const { checkMedia } = require('./rules-media');
const { checkWidgets } = require('./rules-widgets');
const { checkText } = require('./rules-text');
const { checkLinks } = require('./rules-links');
const { checkTerms, checkQuizDuplicates, checkUnlisted } = require('./rules-course');
const { checkExamples } = require('./rules-examples');
const { checkTransfers } = require('./rules-transfers');

const LESSON_RULES = [
  checkDocument,
  checkStructure,
  checkMarkup,
  checkCode,
  checkMedia,
  checkWidgets,
  checkText,
  checkLinks
];

function compare(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

const STRUCTURE_RULES = new Set([
  'main/one',
  'main/h1',
  'lead/position',
  'goals/position',
  'section/id',
  'section/h2',
  'section/nested',
  'recap/position'
]);

/* Report the first unclosed tag and collapse subsequent structural errors that it likely caused. */
function foldCascades(problems) {
  const kept = [];
  const roots = new Map();
  for (const problem of problems) {
    const root = roots.get(problem.file);
    if (root && STRUCTURE_RULES.has(problem.rule)) {
      root.folded += 1;
      continue;
    }
    if (!root && problem.rule === 'html/unclosed') roots.set(problem.file, { problem, folded: 0 });
    kept.push(problem);
  }
  for (const { problem, folded } of roots.values()) {
    if (folded > 0) problem.message += `. Fix this first. Suppressed ${folded} likely related structure errors.`;
  }
  return kept;
}

function sortProblems(problems, files) {
  const order = [COURSE_FILE, ...files];
  const rank = (file) => (order.includes(file) ? order.indexOf(file) : order.length);
  return problems.sort(
    (a, b) =>
      rank(a.file) - rank(b.file) ||
      compare(a.file, b.file) ||
      a.line - b.line ||
      a.col - b.col ||
      compare(a.rule, b.rule)
  );
}

function createSite(root, lessons, templateDir = TEMPLATE_DIR) {
  return {
    lessons: new Map(lessons.map((lesson) => [lesson.file, lesson])),
    templateDir,
    hasFile(reference) {
      const relative = localPath(reference);
      if (!relative) return false;
      const file = path.resolve(root, relative);
      return isInside(root, file) && isFile(file);
    }
  };
}

function checkCourse(root, { templateDir = TEMPLATE_DIR, beforeLesson } = {}) {
  const { course, files, missing, problems } = loadCourse(root);
  if (beforeLesson) for (const file of files) if (!missing.includes(file)) beforeLesson(file);
  const lessons = files
    .map((file, index) => (missing.includes(file) ? null : loadLesson(root, file, index + 1)))
    .filter(Boolean);
  const unlisted = rootHtmlFiles(root)
    .filter((file) => !files.includes(file))
    .map((file) => loadLesson(root, file));
  const site = createSite(root, lessons, templateDir);
  const pages = [...lessons, ...unlisted];
  const places = new Map(pages.map((page) => [page.file, page.toOriginal]));
  const reportFor = (file) => reporterFor(file, problems, places.get(file));
  for (const page of pages) {
    const report = reportFor(page.file);
    if (page.unescaped > 0) {
      report.error(
        page.firstUnescaped,
        'code/unescaped',
        `Found ${page.unescaped} unescaped < or & characters in code or math. This is the first occurrence. Run build to escape them.`
      );
    }
    for (const problem of page.doc.problems) report.error(problem, problem.rule, problem.message);
    for (const rule of LESSON_RULES) rule(page, report, site);
  }
  checkTerms(lessons, reportFor);
  checkQuizDuplicates(lessons, reportFor);
  checkTransfers(site.lessons, reportFor);
  checkUnlisted(unlisted, reportFor);
  const notes = checkExamples(pages, reportFor);
  return { course, lessons, result: summarize(foldCascades(sortProblems(problems, files)), files.length, notes) };
}

module.exports = { checkCourse };
