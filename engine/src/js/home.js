/* Assemble the cover, course outline, review list and glossary. */

import { $, h } from './dom.js';
import { course, lessonByFile, lessonName, lessons, minutesText, page, terms } from './course.js';
import { answersOf } from './record-shape.js';
import { progressLabel } from './attempts.js';
import { attempts, record, onAttemptChange } from './store.js';
import { seal } from './seal.js';
import { stairPlan } from './stairs.js';
import { arrive } from './find.js';
import { carryFind } from './search-state.js';
import { recallShelf } from './recall.js';
import { practiceList } from './practice.js';
import { pageSignal } from './boot.js';

const REVIEW_ID = 'zx-review';

export function renderHome() {
  const state = record();
  const isDone = (lesson) => Boolean(state.done[lesson.file]);
  const doneCount = lessons.filter(isDone).length;
  const allDone = doneCount === lessons.length;
  const last = lessonByFile(state.last);
  const target = allDone ? lessons[0] : last && !isDone(last) ? last : lessons.find((lesson) => !isDone(lesson));
  const started = doneCount > 0 || Boolean(last);

  const goLabel = allDone
    ? ['从头重温']
    : started
      ? ['继续阅读', `${lessonName(target)} ${target.title}`]
      : ['开始阅读'];
  const overview = h('div.zx-overview');
  const summary = h('a.zx-cover-review', { href: ZHIXU.url(page.file, REVIEW_ID) });
  const shelf = recallShelf();
  function refresh(data = record()) {
    const history = attempts();
    shelf.refresh(history);
    const wrong = wrongAnswers(data, history);
    summary.hidden = !wrong.length;
    summary.textContent = wrong.length ? `${wrong.length} 道小测待回顾` : '';
    overview.replaceChildren(...[practiceList(data, history), review(wrong)].filter(Boolean));
  }
  refresh(state);
  onAttemptChange(() => refresh(), pageSignal());

  const cover = h(
    'section.zx-cover',
    null,
    h('h1', null, course.title),
    course.subtitle && h('p.zx-cover-sub', null, course.subtitle),
    course.description && h('p.zx-cover-desc', null, course.description),
    stairs(isDone, allDone ? null : target),
    h(
      'p.zx-cover-stat',
      null,
      `共 ${lessons.length} 讲，${minutesText(lessons.reduce((sum, lesson) => sum + lesson.minutes, 0))}。`,
      doneCount > 0 && `已读 ${doneCount} 讲。`
    ),
    h(
      'a.zx-btn.zx-btn--primary.zx-cover-go',
      { href: ZHIXU.url(target.file) },
      goLabel.map((part) => h('span', null, part))
    ),

    summary,
    shelf.el,
    allDone && h('div.zx-cover-seal', null, seal('全书读毕')),
    course.author && h('p.zx-cover-author', null, course.author)
  );

  const row = (lesson) =>
    h(
      `a.zx-row${isDone(lesson) ? '.is-done' : ''}${lesson === target && !allDone ? '.is-next' : ''}`,
      { href: ZHIXU.url(lesson.file) },
      h('span.zx-row-n', null, String(lesson.number).padStart(2, '0')),
      h('span.zx-row-t', null, lesson.title),
      h('span.zx-row-m', null, isDone(lesson) ? '已读' : lesson.minutes > 0 && `${lesson.minutes} 分钟`),
      lesson.description && h('span.zx-row-d', null, lesson.description)
    );
  const units = course.units.map((unit) =>
    h(
      'section.zx-unit',
      null,
      unit.title && h('h3', null, unit.title),
      unit.description && h('p', null, unit.description),
      h(
        'ol',
        null,
        lessons.filter((lesson) => lesson.unit === unit).map((lesson) => h('li', null, row(lesson)))
      )
    )
  );

  const stale = lessons.some((lesson) => lesson.stale);
  const home = h(
    'div.zx-home',
    { id: 'zx-main', role: 'main' },
    stale &&
      h('p.zx-alert', { role: 'alert' }, '目录数据不是最新的：请在课程根目录运行 node template/tools/zx.js build'),
    h('div.zx-spread', null, cover, h('div.zx-contents', null, part('目录', units), overview, glossary())),
    h('p.zx-colophon', null, '学习记录只保存在这台设备的浏览器里，可以在“外观与设置”里导出备份。')
  );
  $('main').replaceWith(home);

  return () => {
    arrive();
    shelf.resume();
    addEventListener('hashchange', arrive, { signal: pageSignal() });
  };
}

const part = (title, ...children) => h('section.zx-part', null, h('h2', null, title), children);

/* The staircase duplicates the outline links, so it should not add a second set of keyboard stops. */
function stairs(isDone, target) {
  const plan = stairPlan(lessons.map((lesson) => lesson.unit));
  const steps = lessons.map((lesson, index) => {
    const { level, landing } = plan.steps[index];
    const states = [isDone(lesson) && '.is-done', lesson === target && '.is-next', landing && '.is-landing'];
    const step = h(
      `a${states.filter(Boolean).join('')}`,
      { href: ZHIXU.url(lesson.file), tabindex: '-1' },
      h('b', null, String(lesson.number)),
      h('span', null, `${lessonName(lesson)}　${lesson.title}`)
    );
    step.style.setProperty('--n', level);
    return step;
  });
  const map = h(
    'div.zx-stairs',
    { 'aria-hidden': 'true' },
    Array.from({ length: plan.flights }, (unused, order) =>
      h('div.zx-flight', null, steps.slice(order * plan.size, (order + 1) * plan.size))
    )
  );
  map.style.setProperty('--rise', `${plan.rise}px`);
  return map;
}

function wrongAnswers(state, history) {
  return lessons.flatMap((lesson) => {
    return answersOf(state, lesson.file, lesson.quizKeys, history, lesson.quizVersions)
      .filter((item) => item.review)
      .map((item) => ({ lesson, entry: item.entry, label: progressLabel(item) }));
  });
}

function review(wrong) {
  if (wrong.length === 0) return null;
  const items = wrong.map(({ lesson, entry, label }) =>
    h(
      'li',
      null,
      h(
        'a',
        { href: ZHIXU.url(lesson.file, entry.id) },
        entry.stem,
        h('span', null, `${lessonName(lesson)}　${lesson.title}　·　${label}`)
      )
    )
  );
  const section = part('小测回顾', h('ul.zx-review', null, items));
  section.id = REVIEW_ID;
  return section;
}

function glossary() {
  const entries = [...terms]
    .sort((a, b) => a.term.localeCompare(b.term, 'zh-Hans-CN'))
    .map((entry) => {
      const link = h('a', { href: ZHIXU.url(entry.file, entry.id) }, entry.term);
      link.addEventListener('click', () => carryFind([entry.term.toLowerCase()], entry.file, entry.id));
      return h('div', null, h('dt', null, link), h('dd', null, entry.def));
    });
  return entries.length > 0 && part('术语表', h('dl.zx-glossary', null, entries));
}
