'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { fragmentPage, problemsOf } = require('./tools/helpers');

const ROOT = path.join(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
const charsOf = (text) => [...text].filter((char) => !/\s/.test(char));

function fromRanges(text) {
  const found = new Set();
  for (const part of text.trim().split(',')) {
    const [first, last = first] = part.split('-').map((hex) => parseInt(hex, 16));
    for (let codePoint = first; codePoint <= last; codePoint += 1) found.add(codePoint);
  }
  return found;
}

const table = charsOf(read('engine', 'fonts', 'hanzi-8105.txt'));
const kept = charsOf(read('engine', 'fonts', 'hanzi-kept.txt'));
const covered = fromRanges(read('template', 'fonts', 'serif.ranges.txt'));

test('The standard Han inventory contains 8,105 distinct characters', () => {
  assert.equal(table.length, 8105);
  assert.equal(new Set(table).size, 8105);
  assert.equal(table[0], '一');
  assert.ok(table.every((char) => /\p{Script=Han}/u.test(char)));
  assert.equal(table.filter((char) => char.codePointAt(0) > 0xffff).length, 196);
});

test('The supplemental 125 characters do not duplicate standard entries', () => {
  assert.equal(kept.length, 125);
  assert.ok(kept.every((char) => /\p{Script=Han}/u.test(char) && !table.includes(char)));
});

test('The body font covers all required characters', () => {
  const missing = [...table, ...kept].filter((char) => !covered.has(char.codePointAt(0)));
  assert.deepEqual(missing, []);
});

test('Supported personal names produce no missing-glyph warnings', () => {
  const problems = problemsOf({
    'lesson.html': fragmentPage('<p>啰嗦、瞭望、蹚水、欸乃；人名里的喆、堃、祎、玥、珺、璟。</p>')
  });
  assert.deepEqual(problems, []);
});

test('Missing glyphs produce warnings', () => {
  const [problem] = problemsOf({ 'lesson.html': fragmentPage('<p>一个生僻字：𰻝。</p>') });
  assert.equal(problem.rule, 'font/coverage');
});
