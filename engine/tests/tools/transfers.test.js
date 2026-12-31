'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { lib, fragmentPage, makeCourse, problemsOf, runCli } = require('./helpers');

const fields =
  'data-transfer="b.html#next" data-revisit="a.html#part" data-decision="Choose   a side" data-contrast="Reverse the inequality."';
const quiz = (id, attrs = '') => `<div class="quiz" id="${id}" data-answer="3" ${attrs}><p>Count?</p></div>`;
const source = quiz('first', fields);
const target = quiz('next');
const pages = (one, two) => ({ 'a.html': fragmentPage(one), 'b.html': fragmentPage(two) });

test('The index and private audit agree on transfer pairs without giving away the contrast or changing grades', () => {
  const run = (first) => lib('build').generate(makeCourse(pages(first, target)));
  const built = run(source);
  assert.deepEqual(built.result.problems, []);
  const read = (result) => JSON.parse(result.outputs.get('course/data.js').slice('window.ZHIXU_DATA = '.length, -2));
  const { lessons, search } = read(built);
  const pair = {
    from: 'first',
    toFile: 'b.html',
    to: 'next',
    viaFile: 'a.html',
    via: 'part',
    decision: 'Choose a side',
    contrast: 'Reverse the inequality.',
    questions: [
      { prompt: 'Count?', choices: [] },
      { prompt: 'Count?', choices: [] }
    ]
  };
  assert.deepEqual(lessons['a.html'].transfers, [pair]);
  assert.equal(lessons['b.html'].transfers, undefined);
  assert.deepEqual(lib('audit').audit(built).lessons[0].transfers, [pair]);
  assert.deepEqual(lessons['a.html'].quizVersions, read(run(quiz('first'))).lessons['a.html'].quizVersions);
  const review = lib('review').reviewPacket(built.lessons);
  assert.equal(review.questions.length, 2);
  assert.doesNotMatch(JSON.stringify([review, search]), /Choose|Reverse/);
});

test('Pair validation requires complete, reachable, non-overlapping tasks in course order', () => {
  const same = source.replace('b.html', 'a.html');
  assert.deepEqual(problemsOf(pages(same + target, '')), []);
  for (const [one, two = target] of [
    [source.replace(fields, 'data-transfer="#next"')],
    [`<p ${fields}>Misplaced</p>`],
    [source.replace('id="first"', '')],
    [source.replace('Choose   a side', 'x'.repeat(65))],
    [source.replace('Reverse the inequality.', ' ')],
    [source.replace('b.html#next', 'b.html#next#extra')],
    [source.replace('a.html#part', 'b.html#part')],
    [source.replace('a.html#part', 'a.html#first')],
    [target + same],
    [source + quiz('other', fields)],
    [source, quiz('next', fields.replace('#next', '#last')) + quiz('last')],
    [source, target.replace('class="quiz"', 'class="quiz&#160;on"')],
    [source, target.replace('<p>', '<p popover>')],
    [source, target.replace('</div>', '<ol inert><li>1</li><li>3</li></ol></div>').replace('answer="3"', 'answer="b"')],
    [source, target.replace('</div>', '<ol><li>1</li><li inert>3</li></ol></div>').replace('answer="3"', 'answer="b"')],
    [source, target.replace('id="next"', 'id="next" hidden')],
    [source, target.replace('data-answer="3"', '').replace('</div>', '<p class="explain">Three</p></div>')],
    [source, `<div class="tabs"><div data-tab="A">A</div><div data-tab="B">${target}</div></div>`]
  ]) {
    assert.ok(
      problemsOf(pages(one, two)).some((p) => p.rule === 'quiz/transfer' && p.level === 'error'),
      one + two
    );
  }
});

test('Broken links fail the build and export without publishing a dead route', () => {
  const root = makeCourse(pages(source, '<p>No target</p>'));
  const result = lib('build').generate(root);
  assert.equal(result.result.ok, false);
  assert.doesNotMatch(result.outputs.get('course/data.js'), /"transfers"/);
  assert.equal(lib('pack').pack(root).file, null);
});

const recall = `<div class="recall" hidden data-for="first" data-answer="b" data-reason="a">
  <p>How many edges join a chain of four nodes?</p>
  <ol><li>Four</li><li>Three</li></ol>
  <ol><li>Count the gaps</li><li>Count the nodes</li></ol>
  <p class="explain">Each node except the first has one incoming edge.</p>
</div>`;

test('The reader and blind solver receive the same two lists. The hidden exercise never enters lesson search.', () => {
  const build = (extra) => lib('build').generate(makeCourse(pages(extra + source, target)));
  const course = build(recall);
  assert.deepEqual(course.result.problems, []);
  const data = (result) => JSON.parse(result.outputs.get('course/data.js').slice('window.ZHIXU_DATA = '.length, -2));
  const { lessons, search } = data(course);
  const plain = data(build(''));
  assert.deepEqual(search, plain.search);
  assert.equal(lessons['a.html'].sourceVersion, plain.lessons['a.html'].sourceVersion);
  assert.deepEqual(lessons['a.html'].quizVersions, plain.lessons['a.html'].quizVersions);
  const { prompt, choices, reasons, answer, reason, explanation, grade } = lessons['a.html'].transfers[0].recall;
  assert.match(grade, /^g1-[0-9a-f]{16}$/);
  const packet = (key) => lib('review').reviewPacket(course.lessons, key, true);
  const blind = packet(false);
  const keyed = packet(true);
  assert.equal(blind.edition, keyed.edition);
  const question = { number: 1, kind: 'recall', prompt, choices, reasons, needsContext: [] };
  assert.deepEqual(blind.questions[0], question);
  assert.deepEqual(lib('review').reviewPacket(course.lessons).questions[0], question);
  assert.doesNotMatch(JSON.stringify(blind), /incoming|first|Reverse|"answer"|"reason"|a\.html/);
  assert.deepEqual([answer, reason], ['b', 'a']);
  assert.deepEqual(keyed.questions[0].key, {
    location: 'a.html#part',
    line: course.lessons[0].ids.get('part').line + 2,
    id: 'first',
    answer,
    reason,
    hint: '',
    explanation
  });
  const points = lib('audit').audit(course).lessons[0].sections[1].points;
  assert.deepEqual(
    points.filter((p) => ['quiz', 'recall'].includes(p.kind)).map((p) => p.note),
    ['Q1 for #first', 'Q2']
  );
});

const evidence = '<p class="evidence">Adjacent cafés</p>';
const checks = '<ul class="checks"><li>Trace each link.</li><li>The last café has no successor.</li></ul>';
const guided = (tail) => recall.replace('</div>', tail + '</div>');

test('Derivation withholds all choices. Only keyed review cites the checked passage, even across lessons.', () => {
  const prepare = (prose, item = guided(evidence + checks)) =>
    makeCourse({
      'a.html': fragmentPage(`<p>Adjacent   <strong>cafe&#x301;s</strong> ${prose}</p>`),
      'b.html': fragmentPage(source.replace('b.html#next', 'c.html#next') + item),
      'c.html': fragmentPage(target)
    });
  const root = prepare('share a link.');
  const packet = (dir, key) => lib('review').reviewPacket(lib('check').checkCourse(dir).lessons.slice(1), key, true);
  const keyed = packet(root, true);
  const { key, number, kind, prompt, needsContext } = keyed.questions[1];
  assert.deepEqual(key.checks, ['Trace each link.', 'The last café has no successor.']);
  assert.equal(key.evidence, 'Adjacent cafés');
  assert.equal(key.evidenceSource, 'a.html#part');
  assert.notEqual(keyed.edition, packet(prepare('share a road.'), true).edition);
  const blind = packet(root, false);
  assert.equal(blind.edition, keyed.edition);
  assert.doesNotMatch(JSON.stringify(blind), /café|Trace|a\.html|evidence|checks/);
  const derived = JSON.parse(runCli(root, 'review', 'b', 'c', '--examples', '--derive').stdout);
  assert.equal(derived.mode, 'derive');
  assert.equal(derived.edition, keyed.edition);
  assert.deepEqual(derived.questions, [{ number, kind, prompt, needsContext }]);
  assert.equal(runCli(root, 'review', '--derive', '--key').status, 2);
  const read = (dir) => lib('lesson').lessonEntry(lib('check').checkCourse(dir).lessons[1]);
  const current = read(root);
  const previous = read(prepare('share a link.', recall));
  assert.equal(current.sourceVersion, previous.sourceVersion);
  assert.deepEqual(current.transfers[0].recall, {
    ...previous.transfers[0].recall,
    evidence: key.evidence,
    checks: key.checks
  });
});

test('Recall guidance rejects missing, ambiguous or concealed evidence and mismatched checks', () => {
  const quote = '<p>Adjacent cafés</p>';
  for (const [prose, tail = evidence + checks] of [
    [quote + quote],
    ['<p hidden>Adjacent cafés</p>'],
    ['<div>' + quote + '</div>'],
    ['<p>Adjacent <em aria-hidden="true">cafés</em></p>'],
    ['<p>Adjacent <span class="math">x</span> cafés</p>'],
    [quote, checks],
    [quote, evidence],
    [quote, evidence + checks.replace('<li>', '<li hidden>')],
    [quote, evidence + checks.replace('<li>Trace each link.</li>', '')],
    [quote, evidence + checks.replace('Trace each link.', 'The last café has no successor.')]
  ]) {
    assert.ok(problemsOf(pages(prose + source + guided(tail), target)).some((p) => p.rule === 'quiz/recall'));
  }
});

test('Recall follows both grading versions and the new decision and reason, independently of feedback', () => {
  const { audit } = lib('audit');
  const root = makeCourse(pages(source + recall, target));
  const file = require('node:path').join(root, 'baseline.json');
  require('node:fs').writeFileSync(file, JSON.stringify(audit(lib('check').checkCourse(root))));
  const changes = (extra, one = source, two = target) =>
    audit(lib('check').checkCourse(makeCourse(pages(one + extra, two))), file).changes;
  const key = 'a.html recall first';
  assert.deepEqual(changes('').lost, [key]);
  assert.deepEqual(changes(recall.replace('Each node', 'Every node')).regrade, []);
  for (const value of ['answer="b"', 'reason="a"', 'Four', 'gaps', 'four']) {
    const replacement = { 'answer="b"': 'answer="a"', 'reason="a"': 'reason="b"' }[value] || 'edited';
    assert.deepEqual(changes(recall.replace(value, replacement)).regrade, [key]);
  }
  assert.deepEqual(changes(recall, source.replace('3', '4')).regrade, ['a.html quiz first', key]);
  assert.deepEqual(changes(recall, source, target.replace('3', '4')).regrade, [key, 'b.html quiz next']);
});

test('Recall is hidden, uniquely paired and restricted to plain text with two valid keys', () => {
  for (const item of [
    '<p data-reason="a">A</p>',
    '<p data-for="first">A</p>',
    recall + recall,
    `<aside>${recall}</aside>`,
    recall.replace('first', 'next'),
    recall.replace(' hidden', '\u00a0hidden'),
    recall.replace(' hidden', ''),
    recall.replace('hidden', 'hidden="until-found"'),
    recall.replace('class="recall"', 'class="recall quiz"'),
    recall.replace('answer="b"', 'answer="a,b"'),
    recall.replace('reason="a"', 'reason="c"'),
    recall.replace('Three', ' Four '),
    recall.replace('Three', 'Four&#xfe0f;'),
    recall.replace('Three', '&#x3164;'),
    recall.replace('Three', '暂时不确定&#xfe0e;'),
    recall.replace('<p>How', '<!-- safe --!></div><!-- end --><p>How'),
    recall.replace('Count the gaps', '暂时不确定'),
    recall.replace('Three', '<b>Three</b>'),
    recall.replace('Four', '\u200b'),
    recall.replace('<ol>', '<ol reversed>'),
    recall.replace(/How many.*?\?/, 'Count?')
  ]) {
    assert.ok(
      problemsOf(pages(source + item, target)).some((p) => p.rule === 'quiz/recall' && p.level === 'error'),
      item
    );
  }
});
