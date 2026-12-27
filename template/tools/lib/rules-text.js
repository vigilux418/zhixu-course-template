'use strict';
/* Detect accidental Markdown and unsupported body glyphs. */
const fs = require('fs');
const path = require('path');
const { TEMPLATE_DIR } = require('./files');
const { sourceOffset } = require('./html');
const { hasClass, isText } = require('./dom');

const MARKDOWN = [
  [/\*\*[^\s*][^*]*\*\*/, 'Use <strong> instead of Markdown emphasis (**…**) in HTML'],
  [/`[^`\n]+`/, 'Use <code> instead of Markdown backticks for inline code in HTML'],
  [/\$[^$\n]*[\\^_][^$\n]*\$/, 'Use <span class="math"> instead of $…$ in HTML']
];

const NOT_PROSE = new Set(['pre', 'code', 'script', 'style', 'svg']);
const MAX_LISTED = 20;

const REPO_COVERAGE_PATH = path.join(TEMPLATE_DIR, 'fonts', 'serif.ranges.txt');
const REPO_COVERAGE_BYTES = fs.readFileSync(REPO_COVERAGE_PATH);

function parseCoverage(text) {
  const covered = new Set();
  for (const range of text
    .replace(/^\uFEFF/, '')
    .trim()
    .split(',')) {
    const [first, last = first] = range.split('-').map((hex) => parseInt(hex, 16));
    for (let codePoint = first; codePoint <= last; codePoint += 1) covered.add(codePoint);
  }
  return covered;
}

const COVERED = parseCoverage(REPO_COVERAGE_BYTES.toString('utf8'));

function loadCoverage(templateDir = TEMPLATE_DIR) {
  const bytes = fs.readFileSync(path.join(templateDir, 'fonts', 'serif.ranges.txt'));
  if (bytes.equals(REPO_COVERAGE_BYTES)) return COVERED;
  return parseCoverage(bytes.toString('utf8'));
}

function isExempt(char) {
  const codePoint = char.codePointAt(0);
  return (
    /[\s\p{Cc}]/u.test(char) ||
    (codePoint >= 0xfe00 && codePoint <= 0xfe0f) ||
    codePoint === 0x200d ||
    (codePoint >= 0x1f000 && codePoint <= 0x1faff)
  );
}

function* proseTexts(node) {
  for (const child of node.children) {
    if (isText(child)) {
      yield child;
    } else if (child.children && !NOT_PROSE.has(child.name) && !hasClass(child, 'math')) {
      yield* proseTexts(child);
    }
  }
}

function* uncovered(text, covered = COVERED) {
  let index = 0;
  for (const char of text.value) {
    if (!covered.has(char.codePointAt(0)) && !isExempt(char)) yield { char, index };
    index += char.length;
  }
}

function checkText(lesson, report, site) {
  const templateDir = site?.templateDir;
  const covered =
    !templateDir || path.resolve(templateDir) === TEMPLATE_DIR ? COVERED : (site.covered ??= loadCoverage(templateDir));
  const locate = (text, index) => lesson.doc.locate(sourceOffset(text, index));
  const missing = new Set();
  let firstMissing;
  for (const text of proseTexts(lesson.doc.root)) {
    for (const [pattern, message] of MARKDOWN) {
      const found = pattern.exec(text.value);
      if (found) report.warn(locate(text, found.index), 'text/markdown', message);
    }
    for (const { char, index } of uncovered(text, covered)) {
      firstMissing = firstMissing || locate(text, index);
      missing.add(char);
    }
  }
  if (missing.size > 0) {
    const listed = [...missing].slice(0, MAX_LISTED).join(' ');
    const total = missing.size > MAX_LISTED ? ` (showing the first ${MAX_LISTED} of ${missing.size})` : '';
    report.warn(
      firstMissing,
      'font/coverage',
      `The bundled body font lacks these characters. System fonts will be used: ${listed}${total}`
    );
  }
}

module.exports = { checkText };
