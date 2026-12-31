/* Derive every comparison from the existing versioned journal. No parallel score or due-date store. */
import { h, today } from './dom.js';
import { course, lessons, lessonName, page } from './course.js';
import { pageSignal } from './boot.js';
import { attempts, markStudyHelp, record } from './store.js';
import { progressLabel, quizProgress } from './attempts.js';

const returnKey = 'zhixu:revisit:' + course.id;
const books = new Map(lessons.map((lesson) => [lesson.file, lesson]));
export const practicePairs = lessons.flatMap((source) =>
  (source.transfers || []).flatMap(({ from, to, toFile, viaFile, via, decision, contrast, questions, recall }) => {
    const target = books.get(toFile);
    const section = books.get(viaFile)?.sections.find((item) => item.id === via);
    if (!source.quizVersions?.[from] || !target?.quizVersions?.[to] || !section) return [];
    const task = (lesson, quiz, label) => ({
      file: lesson.file,
      quiz,
      label,
      version: lesson.sourceVersion,
      grade: lesson.quizVersions[quiz]
    });
    return [
      {
        tasks: [task(source, from, '原题'), task(target, to, '变式')],
        viaFile,
        via,
        title: section.title,
        decision,
        contrast,
        questions,
        recall
      }
    ];
  })
);
const taskUrl = (item) => ZHIXU.url(item.file, item.quiz);
function resultsFor(pair, state, history) {
  return pair.tasks.map((item) => ({ ...item, ...quizProgress(state, history, item.file, item.quiz, item.grade) }));
}

/* A task with an old grading version, a hint alone or a self-report cannot unlock a comparison. */
const tried = (item) => Boolean(item.verdict?.given);
function nextPractice(items) {
  const next = items.find((item) => !tried(item));
  if (next) return [next, next.state === 'new' ? '试试' + next.label : '重做' + next.label];
  const todo = items.filter((item) => !item.independent);
  if (!todo.length) return [items[1], '两题上次均独立答对'];
  const ready = todo.find((item) => item.help?.at !== today());
  return ready ? [ready, '可独立重做' + ready.label] : [todo[0], '明天再试' + todo[0].label];
}

export function practiceList(state, history) {
  if (!practicePairs.length) return null;
  const section = h('section.zx-part.zx-practice');
  const pending = [],
    complete = [];
  for (const pair of practicePairs) {
    const items = resultsFor(pair, state, history);
    if (!items.some(tried)) continue;
    const [next, action] = nextPractice(items);
    const list = items.every((item) => item.independent) ? complete : pending;
    list.push(
      h(
        'li',
        null,
        h(
          'a',
          { href: taskUrl(next) },
          pair.decision,
          h('span', null, lessonName(books.get(next.file)) + ' · ' + action)
        )
      )
    );
  }
  if (!pending.length && !complete.length) return null;
  section.replaceChildren(h('h2', null, '换个条件再试'));
  if (pending.length) section.append(h('ul.zx-review', null, pending));
  if (complete.length)
    section.append(
      h(
        'details',
        null,
        h('summary', null, '查看已独立答对的两题对照（' + complete.length + ' 组）'),
        h('ul.zx-review', null, complete)
      )
    );
  return section;
}

/* A one-hop return link works across files and within a packed course. Accept only compiled routes. */
export function recallSource(pair, result) {
  const link = h('a', { href: ZHIXU.url(pair.viaFile, pair.via) }, '回看「' + pair.title + '」');
  link.onclick = (event) => {
    if (event.ctrlKey || event.shiftKey || event.metaKey || event.altKey) return;
    ZHIXU.write(returnKey, { recall: pair.recall.grade, at: result.at }, 'sessionStorage');
  };
  return link;
}

export function takeReportReturn() {
  const back = ZHIXU.read(returnKey, 'sessionStorage');
  if (!back) return;
  ZHIXU.write(returnKey, null, 'sessionStorage');
  if (ZHIXU.anchor() === 'zx-recall' && back.report) return back;
}

function showReturn() {
  document.querySelector('.zx-back-to-task')?.remove();
  const hop = ZHIXU.read(returnKey, 'sessionStorage');
  if (!hop) return;
  ZHIXU.write(returnKey, null, 'sessionStorage');
  for (const pair of practicePairs) {
    if (pair.viaFile !== page.file || pair.via !== ZHIXU.anchor()) continue;
    if (hop.recall && hop.recall === pair.recall?.grade) {
      const back = h(
        'a.zx-back-to-task',
        { href: ZHIXU.url('index.html', 'zx-recall') },
        '返回隔日练习 · ' + pair.decision
      );
      back.onclick = (event) => {
        if (event.ctrlKey || event.shiftKey || event.metaKey || event.altKey) return;
        ZHIXU.write(returnKey, { report: hop.recall, at: hop.at }, 'sessionStorage');
      };
      document.getElementById(pair.via)?.querySelector('h2')?.after(back);
      return;
    }
    const item = pair.tasks.find(
      (task) => task.file === hop.file && task.quiz === hop.quiz && task.version === hop.version
    );
    if (!item) continue;
    const back = h('a.zx-back-to-task', { href: taskUrl(item) }, '返回' + item.label + ' · ' + pair.decision);
    document.getElementById(pair.via)?.querySelector('h2')?.after(back);
    return;
  }
}

function response(item, question) {
  const { verdict } = item;
  const selected = question.choices.length
    ? verdict.given
        .split(',')
        .map((letter) => question.choices[letter.charCodeAt(0) - 97])
        .filter(Boolean)
    : [];
  return h(
    'div',
    null,
    h('strong', null, item.label + ' · ' + progressLabel(item)),
    h('div', null, question.prompt, question.hasContext && '（图表或上下文见题面）'),
    h(
      'span',
      null,
      selected.length ? '上次选了「' : '上次填写「',
      h('bdi', null, verdict.given),
      '」',
      selected.join('、'),
      verdict.given.length >= 256 ? '（最多展示 256 个字符）' : ''
    )
  );
}

function pairBody(pair, items) {
  return h(
    'div.zx-comparison',
    null,
    h('div.zx-contrast', null, pair.contrast),
    h(
      'div.zx-responses',
      null,
      items.map((item, i) => response(item, pair.questions[i]))
    )
  );
}

export function comparingNow(key) {
  const pair = practicePairs.find(({ tasks }) => tasks.some((t) => t.file === page.file && t.quiz === key));
  return pair?.tasks.some(
    (t) => t.file === page.file && document.getElementById(t.quiz)?.querySelector('.zx-comparison')
  );
}

function practicePanel(pair, index, items) {
  const here = items[index],
    other = items[1 - index];
  const revisit = h('a', { href: ZHIXU.url(pair.viaFile, pair.via) }, '回看「' + pair.title + '」');
  revisit.onclick = (event) => {
    if (event.ctrlKey || event.shiftKey || event.metaKey || event.altKey) return;
    ZHIXU.write(returnKey, pair.tasks[index], 'sessionStorage');
    // A directory link to the current fragment scrolls without a hashchange event.
    if (!ZHIXU.packed && page.file === pair.viaFile && ZHIXU.anchor() === pair.via) showReturn();
  };
  const ready = items.every(tried);
  const jump = h(
    'a',
    { href: taskUrl(other) },
    (tried(other) ? '回到' : '试试') + other.label + ' · ' + lessonName(books.get(other.file))
  );
  const panel = h(
    'div.zx-pair',
    { role: 'group', 'aria-label': '两题对照' },
    h(
      'div.zx-decision',
      null,
      h('strong', null, pair.decision),
      h('div.zx-pair-links', null, here.independent ? [jump, revisit] : [revisit, jump])
    )
  );
  if (!ready) return panel;
  const id = 'zx-compare-' + here.quiz;
  const note = h('span', { role: 'status' }, '展开后，两题今天的重做都计为获得帮助。');
  const toggle = h('button.zx-btn', { type: 'button', 'aria-expanded': 'false', 'aria-controls': id }, '展开对照');
  const slot = h('div', { id, hidden: true });
  toggle.onclick = () => {
    if (slot.hidden) {
      const latest = resultsFor(pair, record(), attempts());
      if (!latest.every(tried) || !markStudyHelp(pair.tasks, 'reference')) {
        note.textContent = '记录已变化或无法保存，请核对两题记录后再试。';
        return;
      }
      slot.replaceChildren(pairBody(pair, latest));
      note.textContent = '今天已看对照，明天可独立重做。';
    } else slot.replaceChildren();
    slot.hidden = !slot.hidden;
    toggle.setAttribute('aria-expanded', String(!slot.hidden));
    toggle.textContent = slot.hidden ? '展开对照' : '收起对照';
  };
  panel.append(
    h('div.zx-reflect', null, '两题都要先判断什么？哪条条件变了？'),
    h('div.zx-compare-action', null, toggle, note),
    slot,
    pair.recall && h('a.zx-recall-link', { href: ZHIXU.url('index.html', 'zx-recall') }, '去目录查看隔日练习')
  );
  return panel;
}

export function attachPractice(quizzes) {
  const local = new Map(quizzes.map(({ key, el }) => [key, el]));
  const pairs = practicePairs.filter((pair) => pair.tasks.some((task) => task.file === page.file));
  function refresh(state, history, key) {
    for (const pair of pairs) {
      if (key && !pair.tasks.some((task) => task.file === page.file && task.quiz === key)) continue;
      const items = resultsFor(pair, state, history);
      items.forEach((item, index) => {
        const el = item.file === page.file && local.get(item.quiz);
        if (!el) return;
        el.querySelector(':scope > .zx-pair')?.remove();
        if (tried(item)) el.append(practicePanel(pair, index, items));
      });
    }
  }
  if (practicePairs.length) {
    showReturn();
    addEventListener('hashchange', showReturn, { signal: pageSignal() });
  }
  return refresh;
}
