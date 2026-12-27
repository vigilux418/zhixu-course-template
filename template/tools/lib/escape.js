'use strict';
/* Escape literal delimiters in code and math without double-encoding valid entities. */
const fs = require('fs');
const path = require('path');
const { parse, applyEdits } = require('./html');
const { matchCharRef } = require('./charref');
const { hasClass, descendants } = require('./dom');
const { rootHtmlFiles } = require('./files');

function holdsLiteralText(element) {
  return element.name === 'code' || (['span', 'div'].includes(element.name) && hasClass(element, 'math'));
}

function escapeLiteral(raw) {
  const marks = [];
  const text = raw.replace(/[<&]/g, (char, index) => {
    if (char === '&' && matchCharRef(raw, index)) return char;
    const replacement = char === '<' ? '&lt;' : '&amp;';
    marks.push({ index, extra: replacement.length - 1 });
    return replacement;
  });
  return { text, marks };
}

function escapeContent(element, source) {
  const untouched = { edit: null, marks: [] };
  if (element.contentEnd === null) return untouched;
  const raw = source.slice(element.contentStart, element.contentEnd);
  if (new RegExp(`<${element.name}[\\s/>]`, 'i').test(raw)) return untouched;
  const { text, marks } = escapeLiteral(raw);
  return {
    edit: { start: element.contentStart, end: element.contentEnd, text },
    marks: marks.map(({ index, extra }) => ({ offset: element.contentStart + index, extra }))
  };
}

/* Preserve a mapping to the original file so diagnostics can report the original columns. */
function escapeSource(source) {
  const doc = parse(source, holdsLiteralText);
  const edits = [];
  const marks = [];
  for (const element of descendants(doc.root)) {
    if (!holdsLiteralText(element)) continue;
    const content = escapeContent(element, source);
    if (content.marks.length === 0) continue;
    edits.push(content.edit);
    marks.push(...content.marks);
  }
  return { text: applyEdits(source, edits), marks };
}

function escapeCourse(root) {
  const changes = [];
  for (const file of rootHtmlFiles(root)) {
    const target = path.join(root, file);
    const { text, marks } = escapeSource(fs.readFileSync(target, 'utf8'));
    if (marks.length === 0) continue;
    fs.writeFileSync(target, text);
    changes.push({ file, escaped: marks.length });
  }
  return changes;
}

module.exports = { escapeSource, escapeCourse };
