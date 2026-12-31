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

// Exercise the paired-practice attributes from the guide with the optional sibling in its example.
const transfer = agents.match(/^data-transfer="02-search\.html#first-copy"[\s\S]*?^data-contrast=.*$/m)[0];
const pairedQuiz = `<div class="quiz" id="any-match" data-answer="yes" ${transfer}><p>May a search for any 4 stop on a match?</p></div>`;
const files = Object.fromEntries([
  [
    '01-order.html',
    lessonPage(
      section('<p>In nondecreasing order the next value never falls. Consecutive values can be equal.</p>', 'discard')
    )
  ],
  ...examples.map(({ html }, index) => [
    exampleFile(index),
    html.startsWith('<!doctype')
      ? `${html}\n`
      : fragmentPage(html.includes('data-for="any-match"') ? pairedQuiz + html : html)
  ]),
  [
    '02-search.html',
    fragmentPage(
      '<div class="quiz" id="first-copy" data-answer="no"><p>May a search for the first 4 always stop on a match?</p></div>'
    )
  ]
]);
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
