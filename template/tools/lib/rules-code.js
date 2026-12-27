'use strict';
/* Validate code blocks, highlighter names, line ranges and attached notes. */
const fs = require('fs');
const path = require('path');
const { TEMPLATE_DIR, loadCjsModule } = require('./files');
const { sourceOffset } = require('./html');
const { attr, getAttr, hasClass, firstNonText, childElements, previousElement } = require('./dom');
const { codeLineRange } = require('./anatomy');

const REPO_HLJS_PATH = path.join(TEMPLATE_DIR, 'vendor', 'highlight', 'highlight.min.js');
const REPO_HLJS_BYTES = fs.readFileSync(REPO_HLJS_PATH);
const hljs = require(REPO_HLJS_PATH);

function loadHighlighter(templateDir) {
  const file = path.join(templateDir, 'vendor', 'highlight', 'highlight.min.js');
  const bytes = fs.readFileSync(file);
  if (bytes.equals(REPO_HLJS_BYTES)) return hljs;
  return loadCjsModule(file, bytes.toString('utf8'));
}

function loadExtraLanguages(templateDir) {
  return new Set(
    fs
      .readdirSync(path.join(templateDir, 'vendor', 'highlight', 'languages'))
      .filter((file) => file.endsWith('.min.js'))
      .map((file) => file.replace(/\.min\.js$/, ''))
  );
}

const EXTRA_LANGUAGES = loadExtraLanguages(TEMPLATE_DIR);

function checkTextOnly(code, report) {
  const intruder = firstNonText(code);
  if (intruder) {
    report.error(intruder, 'code/markup', 'Only text is allowed in <code>. Check for a missing </code> tag.');
  }
}

function checkLanguage(pre, report, highlighter = hljs, extraLanguages = EXTRA_LANGUAGES) {
  const lang = getAttr(pre, 'data-lang');
  if (!lang) {
    report.warn(pre, 'code/lang', 'Missing data-lang on <pre>. Use data-lang="text" for plain text.');
  } else if (lang.value !== 'text' && !highlighter.getLanguage(lang.value) && !extraLanguages.has(lang.value)) {
    report.error(lang, 'code/lang', `Unknown language: data-lang="${lang.value}"`);
  }
}

function isSafeRange(range) {
  return (
    Number.isSafeInteger(range.first) &&
    Number.isSafeInteger(range.last) &&
    range.first >= 1 &&
    range.first <= range.last
  );
}

function isValidMark(value, range) {
  if (!isSafeRange(range)) return false;
  return value.split(',').every((part) => {
    const found = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!found) return false;
    const from = Number(found[1]);
    const to = Number(found[2] ?? found[1]);
    return (
      Number.isSafeInteger(from) && Number.isSafeInteger(to) && range.first <= from && from <= to && to <= range.last
    );
  });
}

function checkLineAttributes(pre, report) {
  const lines = getAttr(pre, 'data-lines');
  const range = codeLineRange(pre);
  const safeRange = isSafeRange(range);
  if (lines && (!/^([1-9]\d*)?$/.test(lines.value) || !safeRange)) {
    report.error(
      lines,
      'code/mark',
      'Leave data-lines empty or specify a positive starting line. The last line must be a safe integer.'
    );
  }
  const mark = getAttr(pre, 'data-mark');
  if (mark && (!safeRange || !isValidMark(mark.value, range))) {
    report.error(
      mark,
      'code/mark',
      safeRange
        ? `Use a line range such as "3,5-7" for data-mark. Valid range: ${range.first}–${range.last}.`
        : 'Cannot validate data-mark because the first line number exceeds the safe integer range'
    );
  }
}

function checkIndent(code, lesson, report) {
  const [text] = code.children;
  if (!text) return;
  const indented = [...text.value.matchAll(/^( +)\S/gm)];
  const onFour = indented.filter((line) => line[1].length % 4 === 0);
  const unit = onFour.length >= indented.length * 0.8 ? 4 : 2;
  for (const line of indented) {
    const width = line[1].length;
    if (width % unit !== 0) {
      const position = lesson.doc.locate(sourceOffset(text, line.index));
      report.warn(
        position,
        'code/indent',
        `Indentation is ${width} spaces, not a multiple of ${unit}. Check the original code.`
      );
    }
  }
}

function checkBlock(pre, lesson, report, highlighter, extraLanguages) {
  const content = pre.children.filter((node) => node.type !== 'comment');
  const code = content.length === 1 && content[0].name === 'code' ? content[0] : null;
  if (code) {
    checkTextOnly(code, report);
  } else {
    report.error(pre, 'code/markup', 'Use exactly one <code> inside <pre> with no surrounding whitespace or content.');
  }
  checkLanguage(pre, report, highlighter, extraLanguages);
  checkLineAttributes(pre, report);
  if (code && !firstNonText(code)) checkIndent(code, lesson, report);
}

function checkNotes(notes, report) {
  const pre = previousElement(notes);
  if (notes.name !== 'ol' || !pre || pre.name !== 'pre') {
    report.error(notes, 'code/notes', 'Place <ol class="code-notes"> immediately after <pre>.');
    return;
  }
  const range = codeLineRange(pre);
  const safeRange = isSafeRange(range);
  for (const item of childElements(notes)) {
    const line = attr(item, 'data-line') || '';
    const found = /^(\d+)(?:-(\d+))?$/.exec(line);
    const from = found ? Number(found[1]) : NaN;
    const to = found ? Number(found[2] ?? found[1]) : NaN;
    const valid =
      item.name === 'li' &&
      Boolean(found) &&
      safeRange &&
      Number.isSafeInteger(from) &&
      Number.isSafeInteger(to) &&
      range.first <= from &&
      from <= to &&
      to <= range.last;
    if (!valid) {
      report.error(
        item,
        'code/notes',
        safeRange
          ? `Each note requires an <li> with data-line set to a line or contiguous range (e.g. "3" or "6-8") within ${range.first}–${range.last}.`
          : 'Cannot match code notes because the first line number exceeds the safe integer range'
      );
    }
  }
}

function checkCode(lesson, report, site) {
  const templateDir = site?.templateDir;
  const isCustom = Boolean(templateDir && path.resolve(templateDir) !== TEMPLATE_DIR);
  const highlighter = isCustom ? (site.hljs ??= loadHighlighter(templateDir)) : hljs;
  const extraLanguages = isCustom ? (site.extraLanguages ??= loadExtraLanguages(templateDir)) : EXTRA_LANGUAGES;
  for (const element of lesson.elements) {
    if (element.name === 'pre') checkBlock(element, lesson, report, highlighter, extraLanguages);
    if (element.name === 'code' && element.parent.name !== 'pre') checkTextOnly(element, report);
    if (hasClass(element, 'code-notes')) checkNotes(element, report);
  }
}

module.exports = { checkCode };
