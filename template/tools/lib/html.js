'use strict';
/* Strict HTML parser with locations for each token and decoded character. */
const { Tokenizer } = require('./tokenizer');
const { matchCharRef } = require('./charref');

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr'
]);
const RAW_TEXT_ELEMENTS = new Set(['script', 'style']);
const TEXT_ONLY_ELEMENTS = new Set(['title', 'textarea']);
const FOREIGN_ROOTS = new Set(['svg', 'math']);

function createLocator(source) {
  const lineStarts = [0];
  for (let index = source.indexOf('\n'); index !== -1; index = source.indexOf('\n', index + 1)) {
    lineStarts.push(index + 1);
  }
  return (offset) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (lineStarts[middle] <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return { line: low + 1, col: offset - lineStarts[low] + 1 };
  };
}

class TreeBuilder {
  constructor(source, isVerbatim) {
    this.source = source;
    this.isVerbatim = isVerbatim;
    this.locate = createLocator(source);
    this.problems = [];
    this.tokenizer = new Tokenizer(source, (offset, rule, message) => this.report(offset, rule, message));
    this.root = { type: 'document', children: [] };
    this.open = [this.root];
  }

  build() {
    for (let token = this.tokenizer.next(); token; token = this.tokenizer.next()) {
      this[token.type](token);
    }
    this.reportUnclosed(1, 'before the end of the file');
    return { root: this.root, problems: this.problems, locate: this.locate };
  }

  report(offset, rule, message) {
    this.problems.push({ ...this.locate(offset), rule, message });
  }

  append(node, token) {
    const parent = this.open[this.open.length - 1];
    Object.assign(node, this.locate(token.offset), { offset: token.offset, parent });
    parent.children.push(node);
  }

  doctype(token) {
    this.append({ type: 'doctype', value: token.value }, token);
  }

  comment(token) {
    this.append({ type: 'comment' }, token);
  }

  text(token, verbatim = false) {
    const raw = this.source.slice(token.offset, token.end);
    const value = verbatim ? raw : this.tokenizer.decode(token.offset, raw);
    this.append({ type: 'text', value, raw, end: token.end }, token);
  }

  start(token) {
    const parent = this.open[this.open.length - 1];
    const lower = token.name.toLowerCase();
    const foreign =
      FOREIGN_ROOTS.has(lower) || Boolean(parent.foreign && parent.name.toLowerCase() !== 'foreignobject');
    const name = foreign ? token.name : lower;
    const attrs = token.attrs.map((attr) => ({
      ...attr,
      ...this.locate(attr.offset),
      name: foreign ? attr.name : attr.name.toLowerCase()
    }));
    const element = { type: 'element', name, attrs, children: [], foreign, contentStart: token.end, contentEnd: null };
    element.content = this.contentMode(element);
    this.append(element, token);
    const isVoid = !foreign && VOID_ELEMENTS.has(name);
    if (token.selfClosing && !foreign && !isVoid) {
      this.report(token.offset, 'html/self-closing', `Invalid self-closing tag <${name}/>. Use <${name}></${name}>.`);
    }
    if (token.selfClosing || isVoid) return;
    this.open.push(element);
    if (element.content !== 'markup') this.readOpaqueContent(element);
  }

  contentMode(element) {
    if (this.isVerbatim(element)) return 'verbatim';
    if (element.foreign) return 'markup';
    if (RAW_TEXT_ELEMENTS.has(element.name)) return 'verbatim';
    return TEXT_ONLY_ELEMENTS.has(element.name) ? 'text' : 'markup';
  }

  readOpaqueContent(element) {
    const token = this.tokenizer.readRawText(element.name);
    if (token.end > token.offset) this.text(token, element.content === 'verbatim');
  }

  end(token) {
    const lower = token.name.toLowerCase();
    const index = this.open.findLastIndex((node) => node.type === 'element' && node.name.toLowerCase() === lower);
    if (index === -1) {
      this.report(
        token.offset,
        'html/stray-end',
        `Unexpected </${token.name}> without a matching open <${token.name}>`
      );
      return;
    }
    const { line, col } = this.locate(token.offset);
    this.reportUnclosed(index + 1, `before </${token.name}> at ${line}:${col}`);
    this.open[index].contentEnd = token.offset;
    this.open.length = index;
  }

  reportUnclosed(from, where) {
    for (const element of this.open.slice(from)) {
      this.report(element.offset, 'html/unclosed', `Unclosed <${element.name}>. Expected </${element.name}> ${where}.`);
    }
  }
}

function parse(source, isVerbatim = () => false) {
  return new TreeBuilder(source, isVerbatim).build();
}

function sourceOffset(text, index) {
  let decoded = 0;
  let raw = 0;
  while (decoded < index) {
    const ref = text.raw[raw] === '&' ? matchCharRef(text.raw, raw) : null;
    decoded += ref ? ref.value.length : 1;
    raw += ref ? ref.length : 1;
  }
  return text.offset + raw;
}

function applyEdits(source, edits) {
  let result = '';
  let done = 0;
  for (const edit of [...edits].sort((a, b) => a.start - b.start)) {
    result += source.slice(done, edit.start) + edit.text;
    done = edit.end;
  }
  return result + source.slice(done);
}

function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

module.exports = { parse, sourceOffset, applyEdits, escapeHtml };
