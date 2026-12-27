'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { TEMPLATE, lessonPage, section, fragmentPage, problemsOf } = require('./helpers');

const agents = fs.readFileSync(path.join(TEMPLATE, 'AGENTS.md'), 'utf8').replace(/\r\n/g, '\n');
const examples = [...agents.matchAll(/^```html\n([\s\S]*?)\n```$/gm)].map((match) => ({
  line: agents.slice(0, match.index).split('\n').length,
  html: match[1]
}));

const stub = (...ids) => lessonPage(ids.map((id) => section('<p>占位。</p>', id)).join('\n'));

function exampleFile(index) {
  return `example-${String(index + 1).padStart(2, '0')}.html`;
}

const files = Object.fromEntries(
  examples.map(({ html }, index) => [
    exampleFile(index),
    html.startsWith('<!doctype') ? `${html}\n` : fragmentPage(html)
  ])
);
files['02-binary-search.html'] = stub('idea');
files['03-time-complexity.html'] = stub('intro', 'big-o');
const problems = problemsOf(files);

test('The authoring guide contains HTML examples', () => {
  assert.ok(examples.length >= 15, `Only ${examples.length} examples found`);
});

examples.forEach(({ line }, index) => {
  test(`Authoring example on line ${line} validates`, () => {
    assert.deepEqual(
      problems.filter((problem) => problem.file === exampleFile(index)),
      []
    );
  });
});

test('The combined documentation fixtures validate', () => {
  assert.deepEqual(problems, []);
});
