'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const load = (name) => import(pathToFileURL(path.join(__dirname, '..', 'src', 'js', `${name}.js`)));

test('Question structure determines the grading strategy', async () => {
  const { kindOf } = await load('grading');
  assert.equal(kindOf(true, 'b'), 'choice');
  assert.equal(kindOf(true, 'a,c'), 'multi');
  assert.equal(kindOf(false, '3.14|π'), 'fill');
  assert.equal(kindOf(false, ''), 'self');
});

async function judge(kind, answer, given) {
  const { phaseAfter } = await load('grading');
  return phaseAfter({ kind, answer, hasHint: false }, 1, given);
}

test('Multiple choice requires an exact answer set', async () => {
  assert.equal(await judge('choice', 'b', 'b'), 'right');
  assert.equal(await judge('choice', 'b', 'a'), 'wrong');
  assert.equal(await judge('multi', 'a,c', 'a,c'), 'right');
  assert.equal(await judge('multi', 'a,c', 'a'), 'wrong', 'Reject incomplete selections');
  assert.equal(await judge('multi', 'a,c', 'a,b,c'), 'wrong', 'Reject extra selections');
});

test('Fill-in answers normalize case, width and whitespace', async () => {
  const answer = '3.14|π|Pi';
  for (const given of ['3.14', ' 3.14 ', '３．１４', 'π', 'pi', 'PI', '　Pi　']) {
    assert.equal(await judge('fill', answer, given), 'right', given);
  }
  for (const given of ['3.15', '3.1 4', 'p', '']) assert.equal(await judge('fill', answer, given), 'wrong', given);
});

test('An incorrect first attempt reveals a hint before the solution', async () => {
  const { phaseAfter } = await load('grading');
  const withHint = { kind: 'choice', answer: 'b', hasHint: true };
  const plain = { kind: 'choice', answer: 'b', hasHint: false };
  assert.equal(phaseAfter(withHint, 1, 'a'), 'retry');
  assert.equal(phaseAfter(withHint, 2, 'a'), 'wrong');
  assert.equal(phaseAfter(withHint, 2, 'b'), 'right');
  assert.equal(phaseAfter(plain, 1, 'a'), 'wrong');
  assert.equal(phaseAfter(plain, 1, 'b'), 'right');
});

test('Correct answers are readable', async () => {
  const { answerText } = await load('grading');
  assert.equal(answerText('choice', 'b'), 'B');
  assert.equal(answerText('multi', 'a,c'), 'A、C');
  assert.equal(answerText('fill', '3.14|π'), '3.14');
});

test('Stable hashes preserve quiz and task records', async () => {
  const { hash } = await load('plain');

  assert.deepEqual(['', 'a', '二分查找每比较一次，排除多少候选？', '先读题，再动手', '😀 表情也算'].map(hash), [
    'ztntfp',
    '1r9wi7g',
    '2ywajt',
    'x7m0re',
    'mzkot1'
  ]);
  assert.notEqual(hash('先读题，再动手'), hash('先读题，再动手。'), 'Punctuation contributes to identity');
});

const INDEX = [
  { file: '01.html', id: '', title: '算法是什么', text: '算法是一组明确的步骤。Binary Search 是其中一种。' },
  { file: '02.html', id: 'idea', title: '二分查找', text: '每次比较排除一半的候选，前提是数据有序。' },
  {
    file: '02.html',
    id: 'code',
    title: '把区间写进代码',
    text: '用闭区间表示候选范围，二分查找的循环条件是 left <= right。'
  },
  { file: '03.html', id: '', title: '时间复杂度', text: '顺序查找要看 n 次，二分查找只要 log n 次。' }
];

test('Search requires every term and prioritizes title matches', async () => {
  const { searchHits, wordsOf } = await load('matching');
  const found = (query) => searchHits(INDEX, wordsOf(query)).map((entry) => entry.id || entry.file);
  assert.deepEqual(found('二分查找'), ['idea', 'code', '03.html'], 'Prioritize titles and preserve body order');
  assert.deepEqual(found('二分查找 区间'), ['code'], 'Require both terms');
  assert.deepEqual(found('区间 二分查找'), ['code'], 'Ignore term order');
  assert.deepEqual(found('binary SEARCH'), ['01.html'], 'Match case-insensitively');
  assert.deepEqual(found('没有这个词'), []);
  assert.deepEqual(found('   '), [], 'Ignore whitespace-only queries');
  assert.deepEqual(wordsOf('  二分   Left\t查找 '), ['二分', 'left', '查找']);
});

test('Search limits results to 30', async () => {
  const { searchHits } = await load('matching');
  const many = Array.from({ length: 50 }, (unused, n) => ({
    file: `${n}.html`,
    id: '',
    title: `第 ${n} 条`,
    text: '排序'
  }));
  const hits = searchHits(many, ['排序']);
  assert.equal(hits.length, 30);
  assert.equal(hits[0].file, '0.html');
});

test('Excerpts include the first match and mark truncated text', async () => {
  const { excerptOf } = await load('matching');
  const text = `${'前'.repeat(40)}命中的词${'后'.repeat(80)}`;
  assert.equal(excerptOf(text, ['命中']), `…${'前'.repeat(16)}命中的词${'后'.repeat(52)}`);
  assert.equal(
    excerptOf('开头就命中，后面还有字。', ['开头']),
    '开头就命中，后面还有字。',
    'Omit the ellipsis for early matches'
  );
  assert.equal(excerptOf('正文里没有那个词。', ['标题里的词']), '正文里没有那个词。');
  assert.equal(excerptOf('先出现乙，后出现甲。', ['甲', '乙']), '先出现乙，后出现甲。', 'Use the first occurrence');
  assert.equal(
    excerptOf('计算才开始“倒着”发生：￼，￼。这种结构', ['倒着']),
    '计算才开始“倒着”发生：[公式]，[公式]。这种结构'
  );
});

test('Joining highlight segments recovers the exact source', async () => {
  const { splitHits } = await load('matching');
  assert.deepEqual(splitHits('发生：￼。', ['发生']), [
    ['发生', true],
    ['：[公式]。', false]
  ]);
  assert.deepEqual(splitHits('用 Binary Search 做二分查找', ['binary', '二分']), [
    ['用 ', false],
    ['Binary', true],
    [' Search 做', false],
    ['二分', true],
    ['查找', false]
  ]);
  assert.deepEqual(splitHits('二分二分', ['二分']), [
    ['二分', true],
    ['二分', true]
  ]);
  assert.deepEqual(splitHits('没有命中', ['别的']), [['没有命中', false]]);
  assert.deepEqual(splitHits('', ['词']), []);
  const text = '顺序查找与二分查找';
  const joined = splitHits(text, ['查找', '二分'])
    .map(([piece]) => piece)
    .join('');
  assert.equal(joined, text);
});

test('Long courses distribute steps across balanced flights', async () => {
  const { stairPlan } = await load('stairs');
  const plan = (count) => {
    const { flights, size, rise, steps } = stairPlan(Array(count).fill('同一个单元'));
    return { flights, size, rise, levels: steps.map((step) => step.level).join(' ') };
  };
  assert.deepEqual(plan(1), { flights: 1, size: 1, rise: 24, levels: '0' });
  assert.deepEqual(plan(4), { flights: 1, size: 4, rise: 22, levels: '0 1 2 3' });
  assert.deepEqual([plan(16).flights, plan(16).size, plan(16).rise], [1, 16, 5]);
  assert.deepEqual(plan(17), { flights: 2, size: 9, rise: 9, levels: '0 1 2 3 4 5 6 7 8 0 1 2 3 4 5 6 7' });
  assert.deepEqual([plan(26).flights, plan(26).size, plan(26).rise], [2, 13, 6]);
  assert.deepEqual([plan(40).flights, plan(40).size, plan(40).rise], [3, 14, 6]);
});

test('Unit boundaries extend the corresponding steps', async () => {
  const { stairPlan } = await load('stairs');
  const landings = (units) =>
    stairPlan([...units])
      .steps.map((step, index) => (step.landing ? index + 1 : null))
      .filter(Boolean);
  assert.deepEqual(landings('甲甲乙乙'), [2], 'Only the first unit boundary has a landing');
  assert.deepEqual(landings('甲乙丙'), [1, 2]);
  assert.deepEqual(landings('甲甲甲'), []);

  const pairs = Array.from({ length: 26 }, (unused, n) => Math.floor(n / 2));
  assert.deepEqual(landings(pairs), [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24]);

  assert.deepEqual(landings([...Array(13).fill('上'), ...Array(13).fill('下')]), []);
});

test('Reading records fill missing fields and drop retired ones', async () => {
  const { filled } = await load('record-shape');
  const blank = filled(null);
  assert.deepEqual(Object.keys(blank).sort(), ['done', 'last', 'notes', 'place', 'quiz', 'tabs', 'tasks']);
  assert.deepEqual([blank.tabs, blank.last, Object.keys(blank.done)], [[], null, []]);
  const partial = filled({ done: { 'a.html': '2026-11-16' }, old: 1, quizKeys: { 'a.html': ['q1'] } });
  assert.deepEqual(
    [partial.done['a.html'], partial.old, partial.quizKeys, partial.tabs],
    ['2026-11-16', undefined, undefined, []]
  );
  assert.notEqual(filled(null).done, filled(null).done, 'Return an independent empty record');
});

test('User keys cannot resolve inherited properties', async () => {
  const { own } = await load('plain');
  const parsed = JSON.parse('{"q1": {"ok": true}}');
  assert.deepEqual(
    [own(parsed, 'q1'), own(parsed, 'constructor'), own(parsed, 'toString')],
    [{ ok: true }, undefined, undefined]
  );
  assert.equal(own(JSON.parse('{"constructor": 1}'), 'constructor'), 1, 'Preserve the explicit name');
});

test('Backup validation checks field shapes', async () => {
  const { isRecord, filled } = await load('record-shape');
  const answer = { ok: false, at: '2026-11-16', stem: '题干', id: 'q1' };
  const good = {
    done: { 'a.html': '2026-11-16' },
    place: { 'a.html': 'idea' },
    quiz: { 'a.html': { q1: answer, constructor: answer } },
    tasks: { 'a.html': ['t1'] },
    notes: { 'a.html': '笔记' },
    tabs: ['Python'],
    last: 'a.html'
  };
  assert.equal(isRecord(good), true, 'Allow an explicit quiz ID of constructor');
  assert.equal(isRecord({}), true, 'An empty backup is valid');
  assert.equal(isRecord(filled(null)), true);
  assert.equal(isRecord({ notes: { 'a.html': '只有笔记' } }), true, 'Accept partial records');
  assert.equal(
    isRecord({ quizKeys: { 'a.html': ['q1'] } }),
    true,
    'Accept legacy quizKeys and discard them on restore'
  );
  const bad = [
    null,
    [],
    '字符串',
    { done: ['a.html'] },
    { done: { 'a.html': 20261116 } },
    { tabs: 'Python' },
    { tabs: [1] },
    { last: 3 },
    { quiz: { 'a.html': { q1: { ...answer, ok: 'yes' } } } },
    { quiz: { 'a.html': { q1: { ok: true } } } },
    { quiz: { 'a.html': [answer] } },
    { notes: { 'a.html': null } }
  ];
  assert.deepEqual(
    bad.filter((data) => isRecord(data)),
    []
  );
});

test('Unknown backup keys never mutate existing records', async () => {
  const { isRecord } = await load('record-shape');
  for (const text of ['{"constructor":{}}', '{"__proto__":{}}', '{"toString":1}', '{"unknown":1}']) {
    assert.doesNotThrow(() => isRecord(JSON.parse(text)), text);
  }
});

test('Progress counts only quizzes present in the current edition', async () => {
  const { answersOf, filled } = await load('record-shape');
  const answer = (stem) => ({ ok: false, at: '2026-11-16', stem, id: 'q' });
  const data = filled({
    quiz: { 'a.html': { kept: answer('还在的题'), gone: answer('删掉的题') }, 'b.html': { any: answer('没开过的讲') } }
  });
  assert.deepEqual(
    answersOf(data, 'a.html', ['kept', 'added']).map((item) => item.entry.stem),
    ['还在的题']
  );
  assert.deepEqual(
    answersOf(data, 'b.html').map((item) => item.entry.stem),
    ['没开过的讲']
  );
  assert.deepEqual(answersOf(data, 'c.html', []), []);
});

const quizTarget = {
  file: 'a.html',
  key: 'constructor',
  version: 'g1-0123456789abcdef',
  id: 'constructor',
  stem: '1+1?'
};
const DAY = '2026-12-27';

test('Unknown grades stay unverified and reopening another edition preserves both outcomes', async () => {
  const { appendAttempt, quizProgress } = await load('attempts');
  const { filled, isAttempts, answersOf } = await load('record-shape');
  const { file, key, version, stem, id } = quizTarget;
  const legacy = filled({ quiz: { [file]: { [key]: { ok: true, at: DAY, stem, id } } } });
  const history = {};
  const progress = (v) => quizProgress(legacy, history, file, key, v);
  assert.equal(progress(version).state, 'legacy');
  assert.equal(progress(version).independent, false);
  assert.equal(progress(version).review, true);
  appendAttempt(history, quizTarget, DAY, 'correct', 'a');
  assert.equal(progress(version).independent, true);
  assert.deepEqual(answersOf(legacy, file, [], history, {}), []);
  assert.equal(answersOf(legacy, file, [key], history, { [key]: version })[0].independent, true);
  const changed = 'g1-1111111111111111';
  assert.equal(progress(changed).state, 'changed');
  assert.equal(progress(changed).completed, false);
  appendAttempt(history, { ...quizTarget, version: changed }, DAY, 'wrong', 'a');
  for (let n = 0; n < 40; n++) appendAttempt(history, quizTarget, DAY, 'restart');
  assert.equal(progress(version).independent, true);
  assert.equal(progress(changed).state, 'wrong');
  assert.equal(progress(undefined).independent, false);
  assert.equal(isAttempts(JSON.parse(JSON.stringify(history))), true);
  assert.ok(history[file][key].length <= 9);
  assert.equal(legacy.quiz[file][key].ok, true);
});

test('Same-day help survives retries and reloads, and self-assessment is never independent', async () => {
  const { appendAttempt, quizProgress } = await load('attempts');
  const { filled, isAttempts } = await load('record-shape');
  const { file, key, version } = quizTarget;
  const progress = (history) => quizProgress(filled(null), history, file, key, version);
  for (const aid of ['hint', 'solution', 'ai']) {
    let history = {};
    appendAttempt(history, quizTarget, DAY, aid);
    for (let n = 0; n < 25; n++) {
      appendAttempt(history, quizTarget, DAY, 'restart');
      history = JSON.parse(JSON.stringify(history));
      const result = appendAttempt(history, quizTarget, DAY, 'correct', 'b');
      assert.equal(result.type, 'assisted');
      assert.equal(result.via, aid);
    }
    assert.ok(progress(history).review && progress(history).completed && !progress(history).independent);
    assert.equal(appendAttempt(history, quizTarget, '2026-12-28', 'correct', 'b').type, 'redo-correct');
    assert.ok(progress(history).independent && !progress(history).review);
    assert.equal(isAttempts(history), true);
  }
  const history = {};
  appendAttempt(history, quizTarget, DAY, 'reference');
  assert.equal(progress(history).completed, false);
  appendAttempt(history, quizTarget, DAY, 'self-right');
  assert.equal(progress(history).completed, true);
  assert.equal(progress(history).independent, false);
  assert.equal(progress(history).state, 'self-right');
});

test('Versioned history is bounded and malformed event backups are rejected', async () => {
  const { appendAttempt } = await load('attempts');
  const { isAttempts } = await load('record-shape');
  const history = {};
  for (let n = 0; n < 12; n++) {
    const version = 'g1-' + String(n).padStart(16, '0');
    appendAttempt(history, { ...quizTarget, version }, DAY, 'wrong', 'x'.repeat(1000));
  }
  assert.equal(isAttempts(history), true);
  const list = history[quizTarget.file][quizTarget.key];
  assert.equal(list.length, 4);
  assert.equal(list.at(-1).given.length, 256);
  const entry = list[0];
  for (const bad of [null, {}, { ...entry, type: 'unknown' }, { ...entry, version: '' }, { ...entry, given: 42 }])
    assert.equal(isAttempts({ file: { key: [bad] } }), false);
  assert.equal(isAttempts({ file: { key: Array(9).fill(entry) } }), false);
});

test('A later decision needs both current submissions and a saved first selection before a reason', async () => {
  const { recallState, chooseRecall, validRecallBackup } = await load('recall-state');
  const { appendAttempt } = await load('attempts');
  const { isAttempts } = await load('record-shape');
  const day = '2028-02-29',
    later = '2028-03-01',
    file = 'one.html',
    grade = 'g1-1111111111111111';
  const tasks = ['a', 'b'].map((quiz) => ({ file, quiz, grade }));
  const pair = {
    tasks,
    decision: '?' + '𝒙'.repeat(63),
    recall: { grade, choices: ['1', '2'], reasons: ['x', 'y'], answer: 'a', reason: 'b' }
  };
  const journal = {};
  const task = (key) => ({ file, id: key, key, version: grade, stem: key });
  const read = (date = later) => recallState(pair, journal, date);
  appendAttempt(journal, task('a'), day, 'wrong', 'a');
  appendAttempt(journal, task('b'), day, 'hint');
  assert.equal(read(), undefined);
  appendAttempt(journal, task('b'), day, 'correct', 'b');
  assert.equal(read(day).mode, false);
  assert.equal(read().mode, true);
  const { stamp } = read();
  assert.equal(chooseRecall(pair, journal, later, stamp, 'z'), false);
  assert.ok(chooseRecall(pair, journal, later, stamp, 'a'));
  assert.equal(read().step, 'reason');
  assert.equal(chooseRecall(pair, journal, later, stamp, 'b'), false);
  const locked = read();
  appendAttempt(journal, task('b'), later, 'reference');
  assert.equal(chooseRecall(pair, journal, later, locked.stamp, 'b'), false);
  assert.equal(read().mode, false);
  assert.ok(chooseRecall(pair, journal, later, read().stamp, 'b'));
  assert.equal(read().done, false);
  assert.equal(read().step, 'report');
  const tomorrow = '2028-03-02';
  assert.equal(read(tomorrow).step, 'answer');
  assert.ok(chooseRecall(pair, journal, tomorrow, read(tomorrow).stamp, 'a'));
  assert.ok(chooseRecall(pair, journal, tomorrow, read(tomorrow).stamp, 'b'));
  assert.equal(read('2028-03-03').done, true);
  assert.ok(isAttempts(journal));
  assert.ok(validRecallBackup(journal, [pair]));
  assert.equal(journal[file]['@recall:a'][0].stem, '?' + '𝒙'.repeat(39));
  assert.equal(read(tomorrow).previous.delayed, false);
  const damaged = structuredClone(journal);
  damaged[file]['@recall:a'][0].given = 'p:z';
  assert.equal(validRecallBackup(damaged, [pair]), false);
  pair.recall.grade = 'g1-2222222222222222';
  assert.equal(read(tomorrow).step, 'answer');
  tasks[0].grade = pair.recall.grade;
  assert.equal(read(tomorrow), undefined);
});

test('Open explanations retain four dates per version and a revision cannot replace the first account', async () => {
  const { validWorkings, writeWorking, workingOn, reasonCheck } = await load('reasoning');
  const book = {};
  const grade = 'g1-0123456789abcdef';
  const earlier = 'g1-1111111111111111';
  const date = (i) => '2028-02-0' + i;
  for (let i = 1; i <= 5; i++) assert.ok(writeWorking(book, grade, date(i), undefined, 'first'));
  assert.ok(writeWorking(book, earlier, date(5), undefined, 'old'));
  assert.equal(workingOn(book, grade, date(1)), undefined);
  const note = workingOn(book, grade, date(5));
  assert.ok(writeWorking(book, grade, date(5), note, 'second', true));
  assert.ok(!writeWorking(book, grade, date(5), note, 'stale', true));
  assert.deepEqual(workingOn(book, grade, date(5)), { ...note, after: 'second' });
  assert.equal(workingOn(book, earlier, date(5)).before, 'old');
  assert.ok(validWorkings(book.workings));
  assert.ok(!validWorkings([...book.workings, note]));
  assert.ok(!validWorkings([{ ...note, day: '2027-02-29' }]));
  assert.ok(!validWorkings([{ ...note, after: '𝒙'.repeat(601) }]));
  const task = { checks: ['counterexample', 'trace'], reason: 'b' };
  assert.deepEqual(
    ['a', 'b', '-'].map((pick) => reasonCheck(task, pick)),
    ['counterexample', 'trace', 'trace']
  );
});
