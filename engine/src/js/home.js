/* Assemble the cover, course outline, review list and glossary. */

import { $, h, icon } from './dom.js';
import { course, lessonByFile, lessonName, lessons, minutesText, page, searchIndex, terms } from './course.js';
import { answersOf } from './record-shape.js';
import { progressLabel } from './attempts.js';
import { attempts, record, onAttemptChange } from './store.js';
import { seal } from './seal.js';
import { arrive } from './find.js';
import { carryFind } from './search-state.js';
import { recallShelf } from './recall.js';
import { practiceList, practicePairs } from './practice.js';
import { readingLinks } from './shell.js';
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

  const resume =
    !allDone &&
    last === target &&
    searchIndex.find(
      (section) => section.file === target.file && section.id && section.id === state.place[target.file]
    );
  const goLabel = allDone ? '从头重温' : started ? '继续阅读' : '开始阅读';
  const length = lessons.reduce((sum, lesson) => sum + lesson.minutes, 0);
  const exercises = h('details.zx-index-fold.zx-part', { id: 'zx-exercises' });
  const overview = h('div.zx-overview');
  const summary = h('a.zx-cover-review', { href: ZHIXU.url(page.file, REVIEW_ID) });
  const shelf = recallShelf();
  const revisit = h('a.zx-cover-review', { href: ZHIXU.url(page.file, 'zx-recall') });
  function refresh(data = record()) {
    const history = attempts();
    shelf.refresh(history);
    revisit.hidden = shelf.el.hidden;
    revisit.textContent = '查看隔日练习 →';
    const wrong = wrongAnswers(data, history);
    summary.hidden = !wrong.length;
    summary.textContent = wrong.length ? `${wrong.length} 道小测待回顾` : '';
    overview.replaceChildren(...[practiceList(data, history), review(wrong)].filter(Boolean));
    if (!exercises.isConnected) exercises.open = !shelf.el.hidden || !!overview.childElementCount;
  }
  refresh(state);
  onAttemptChange(() => refresh(), pageSignal());

  const jacket = h(
    'header.zx-jacket',
    null,
    h(
      'div.zx-title',
      null,
      h('h1', null, course.title),
      course.subtitle && h('p.zx-cover-sub', null, course.subtitle),
      h(
        'p.zx-imprint',
        null,
        [course.author, lessons.length + ' 讲', length && minutesText(length), doneCount && '已读 ' + doneCount + ' 讲']
          .filter(Boolean)
          .map((label) => h('span', null, label))
      )
    ),
    h(
      'div.zx-introduction',
      null,
      course.description && h('p.zx-deck', null, course.description),
      h(
        'div.zx-start',
        null,
        resume && h('span.zx-place', null, lessonName(target) + ' · ' + resume.title),
        h('a.zx-btn.zx-btn--primary.zx-cover-go', { href: ZHIXU.url(target.file, resume?.id) }, goLabel, icon('arrow')),
        summary,
        revisit,
        allDone && h('div.zx-cover-seal', null, seal('全书读毕'))
      )
    )
  );

  // A Back traversal should restore the reader's expanded outlines for this entry.
  const restored = history.state?.zhixuExpanded;
  const expanded = new Set(Array.isArray(restored) ? restored : []);
  const row = (lesson) => {
    const chapters = lesson.sections;
    const name = 'zx-sections-' + lesson.number;
    const button = h(
      'button.zx-reveal-sections',
      { type: 'button', 'aria-expanded': 'false', 'aria-controls': name, 'aria-label': lesson.title + '的小节' },
      icon('next')
    );
    const sections = h('ol.zx-section-links', { id: name, hidden: true });
    function toggle() {
      const open = sections.hidden;
      if (open && !sections.childElementCount)
        sections.append(
          ...chapters.map((section, i) =>
            h(
              'li',
              null,
              h(
                'a',
                { href: ZHIXU.url(lesson.file, section.id) },
                h('span', null, lesson.number + '.' + (i + 1)),
                section.title
              )
            )
          )
        );
      sections.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
    }
    if (expanded.has(lesson.file)) toggle();
    button.onclick = () => {
      toggle();
      if (sections.hidden) expanded.delete(lesson.file);
      else expanded.add(lesson.file);
      try {
        history.replaceState({ ...history.state, zhixuExpanded: [...expanded] }, '');
      } catch {
        /* Sandboxed files or rate limits can disable history writes. Keep the outline usable. */
      }
    };
    return h(
      'li.zx-entry',
      null,
      h(
        'a.zx-row' + (isDone(lesson) ? '.is-done' : ''),
        { href: ZHIXU.url(lesson.file) },
        h('span.zx-row-n', null, String(lesson.number).padStart(2, '0')),
        h('span.zx-row-t', null, lesson.title),
        h('span.zx-row-m', null, isDone(lesson) ? '已读' : lesson.minutes > 0 && lesson.minutes + ' 分钟'),
        lesson.description && h('span.zx-row-d', null, lesson.description)
      ),
      chapters.length > 0 && [button, sections]
    );
  };
  const units = course.units.map((unit) =>
    h(
      'section.zx-unit',
      null,
      (unit.title || unit.description) &&
        h(
          'div.zx-unit-intro',
          null,
          unit.title && h('h3', null, unit.title),
          unit.description && h('p', null, unit.description)
        ),
      h('ol', null, lessons.filter((lesson) => lesson.unit === unit).map(row))
    )
  );
  const contents = h(
    'section.zx-part',
    { id: 'zx-outline' },
    h('div.zx-index-head', null, h('h2', null, '课程目录'), readingLinks()),
    units
  );
  exercises.append(
    h('summary', null, '练习与回顾', icon('next')),
    shelf.el,
    overview,
    h(
      'p.zx-review-empty',
      null,
      '完成小测后，可在这里回顾错题。',
      practicePairs.some((pair) => pair.recall) && '提交原题与变式后，可进行隔日练习。'
    )
  );
  const glossarySection = glossary();

  const stale = lessons.some((lesson) => lesson.stale);
  const home = h(
    'div.zx-home',
    { id: 'zx-main', role: 'main' },
    stale &&
      h('p.zx-alert', { role: 'alert' }, '目录数据不是最新的：请在课程根目录运行 node template/tools/zx.js build'),
    jacket,
    contents,
    h('div.zx-index-end', null, lessons.some((item) => item.quizzes > 0) && exercises, glossarySection),
    h('p.zx-colophon', null, '学习记录保存在本机浏览器，可在「外观」中备份。')
  );
  home.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a');
    if (link && link.hash && link.href === location.href) arrive();
  });
  $('main').replaceWith(home);

  return () => {
    arrive();
    shelf.resume();
    addEventListener('hashchange', arrive, { signal: pageSignal() });
  };
}

const part = (title, ...children) => h('section.zx-part', null, h('h2', null, title), children);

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
  return (
    entries.length > 0 &&
    h(
      'details.zx-index-fold.zx-part',
      { id: 'zx-glossary' },
      h('summary', null, '术语表', icon('next')),
      h('dl.zx-glossary', null, entries)
    )
  );
}
