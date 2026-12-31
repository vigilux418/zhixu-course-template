'use strict';
/* Tokenize HTML while retaining offsets for actionable diagnostics. */
const { decodeCharRefs } = require('./charref');

// In HTML a non-breaking space belongs to the name or value. It cannot separate a hidden attribute.
const TAG_OPEN = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)(?=[\t\n\f\r />]|$)/y;
const DOCTYPE_OPEN = /<!doctype(?=[\t\n\f\r >]|$)/iy;
const WHITESPACE = /[\t\n\f\r ]*/y;
const ATTR_NAME = /=?[^\t\n\f\r />=]*/y;
const UNQUOTED_VALUE = /[^\t\n\f\r >]*/y;

class Tokenizer {
  constructor(source, report) {
    this.source = source;
    this.report = report;
    this.pos = 0;
  }

  next() {
    if (this.pos >= this.source.length) return null;
    if (this.source.startsWith('<!--', this.pos)) return this.readComment();
    if (this.at(DOCTYPE_OPEN, this.pos)) return this.readDoctype();
    if (this.at(TAG_OPEN, this.pos)) return this.readTag();
    return this.readText();
  }

  readRawText(name) {
    const closing = new RegExp(`</${name}(?=[\\t\\n\\f\\r />]|$)`, 'ig');
    closing.lastIndex = this.pos;
    const found = closing.exec(this.source);
    const token = { type: 'text', offset: this.pos, end: found ? found.index : this.source.length };
    this.pos = token.end;
    return token;
  }

  decode(offset, raw) {
    return decodeCharRefs(raw, (index) => {
      this.report(
        offset + index,
        'html/amp',
        'Invalid character reference. Escape & as &amp; or use a literal character or hexadecimal reference (&#x…;).'
      );
    });
  }

  at(pattern, index) {
    pattern.lastIndex = index;
    return pattern.test(this.source);
  }

  take(pattern) {
    pattern.lastIndex = this.pos;
    const match = pattern.exec(this.source);
    this.pos = pattern.lastIndex;
    return match;
  }

  startsMarkup(index) {
    return this.source.startsWith('<!--', index) || this.at(DOCTYPE_OPEN, index) || this.at(TAG_OPEN, index);
  }

  skipPast(marker, from, offset, what) {
    const found = this.source.indexOf(marker, from);
    if (found === -1) this.report(offset, 'html/unclosed', `Unterminated ${what}. Expected ${marker}.`);
    this.pos = found === -1 ? this.source.length : found + marker.length;
    return found === -1 ? this.source.length : found;
  }

  readText() {
    const offset = this.pos;
    let end = this.source.indexOf('<', offset);
    while (end !== -1 && !this.startsMarkup(end)) {
      this.report(end, 'html/lt', 'Invalid tag opener. Escape literal < as &lt;.');
      end = this.source.indexOf('<', end + 1);
    }
    this.pos = end === -1 ? this.source.length : end;
    return { type: 'text', offset, end: this.pos };
  }

  readComment() {
    const offset = this.pos;
    this.skipPast('-->', offset + 2, offset, 'comment');
    if (this.source.slice(offset + 4, this.pos).includes('--!>'))
      this.report(offset, 'html/comment', 'Close the comment with -->.');
    return { type: 'comment', offset, end: this.pos };
  }

  readDoctype() {
    const offset = this.pos;
    const close = this.skipPast('>', offset, offset, '<!doctype ');
    const value = this.source.slice(offset + '<!doctype'.length, close).trim();
    return { type: 'doctype', value, offset, end: this.pos };
  }

  readTag() {
    const offset = this.pos;
    const [, slash, name] = this.take(TAG_OPEN);
    const attrs = [];
    const closer = this.readAttributes(attrs);
    if (closer === undefined) {
      this.report(offset, 'html/unclosed', 'Unterminated tag. Check for a missing > or closing attribute quote.');
      return null;
    }
    if (slash) {
      if (!/^[\t\n\f\r ]*>$/.test(this.source.slice(offset + name.length + 2, this.pos)))
        this.report(offset, 'html/end-tag', 'Remove attributes and trailing slashes from the closing tag.');
      return { type: 'end', name, offset, end: this.pos };
    }
    return { type: 'start', name, attrs, selfClosing: closer === '/>', offset, end: this.pos };
  }

  readAttributes(attrs) {
    for (;;) {
      this.take(WHITESPACE);
      if (this.pos >= this.source.length) return undefined;
      const closer = ['/>', '>'].find((mark) => this.source.startsWith(mark, this.pos));
      if (closer) {
        this.pos += closer.length;
        return closer;
      }
      if (this.source[this.pos] === '/') {
        this.pos += 1;
      } else {
        this.readAttribute(attrs);
      }
    }
  }

  readAttribute(attrs) {
    const offset = this.pos;
    const [name] = this.take(ATTR_NAME);
    if (name.includes('<')) {
      this.report(offset + name.indexOf('<'), 'html/lt', 'Unexpected < inside a tag. Check the preceding tag.');
    }
    const value = this.readAttributeValue();
    if (attrs.some((attr) => attr.name.toLowerCase() === name.toLowerCase())) {
      this.report(offset, 'html/dup-attr', `Duplicate attribute: ${name}`);
    } else {
      attrs.push({ name, value, offset, end: this.pos });
    }
  }

  readAttributeValue() {
    this.take(WHITESPACE);
    if (this.source[this.pos] !== '=') return '';
    this.pos += 1;
    this.take(WHITESPACE);
    const start = this.pos;
    const quote = this.source[start];
    if (quote !== '"' && quote !== "'") return this.decode(start, this.take(UNQUOTED_VALUE)[0]);
    const close = this.source.indexOf(quote, start + 1);
    if (close === -1) {
      this.pos = this.source.length;
      return '';
    }
    this.pos = close + 1;
    return this.decode(start + 1, this.source.slice(start + 1, close));
  }
}

module.exports = { Tokenizer };
