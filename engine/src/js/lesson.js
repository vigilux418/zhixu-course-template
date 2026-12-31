/* Read semantic targets before augmenting the DOM. Defer all measurements until the lesson is visible. */

import { $, $$, h, icon, keyboardScrollable, today } from './dom.js';
import { course, lessonByFile, lessonName, lessons, minutesText, page } from './course.js';
import { attempts, record, update, onAttemptChange } from './store.js';
import { numberLesson } from './numbering.js';
import { enhanceCode } from './code.js';
import { enhanceMath } from './math.js';
import { tuneBreaks } from './keep.js';
import { enhanceNotes, enhanceTerms } from './margin.js';
import { enhanceQuizzes, quizScore, readQuizzes } from './quiz.js';
import { enhanceSteppers, enhanceTabs, enhanceTasks, readTasks } from './widgets.js';
import { enhanceFigures, refitOnResize } from './figures.js';
import { buildSidebar, markDone, setRunningHead, trackReading } from './shell.js';
import { openQuizIndex } from './reader-tools.js';
import { seal } from './seal.js';
import { arrive } from './find.js';
import { attachPractice } from './practice.js';
import { pageSignal } from './boot.js';
import { noteReadingSection, prepareNoteLesson } from './notebook.js';
import { refreshRevisionSources, snapshotAnnotationTargets } from './annotation-targets.js';
import { enhanceVisualArtifacts } from './visual-artifacts.js';

export async function renderLesson() {
  const main = $('main');
  const lesson = page.lesson;
  const file = page.file;
  const title = document.title;

  // Author declarations belong only to the compiled return exercise, never to reading targets.
  $$('div.recall[hidden]', main).forEach((el) => el.remove());
  const quizzes = readQuizzes(main);
  const tasks = readTasks(main);
  const targetGroups = snapshotAnnotationTargets(main);
  prepareNoteLesson(file, targetGroups);

  const { sections } = numberLesson(main, lesson);
  refreshRevisionSources(targetGroups);
  const recap = $(':scope > section.recap', main);
  if (recap) recap.id ||= 'zx-recap';
  const outline = recap
    ? [...sections, { id: recap.id, number: '', title: $('h2', recap).textContent.trim() }]
    : sections;

  enhanceNotes(main);
  enhanceTerms(main);
  enhanceSteppers(main);
  const placeTabs = enhanceTabs(main);
  enhanceTasks(main, tasks);
  enhanceFigures(main);
  enhanceVisualArtifacts(main);
  $$('.cells', main).forEach(keyboardScrollable);
  routeLinks(main);
  linkHeadings(outline);
  const state = record();
  const history = attempts();
  const repaintFoot = buildFoot(main, lesson, quizzes);
  const practice = attachPractice(quizzes);
  function refresh(key, data = record(), journal = attempts()) {
    repaintFoot(false, data, journal);
    practice(data, journal, key);
  }
  const syncQuizzes = enhanceQuizzes(main, quizzes, refresh, state, history);
  refresh(null, state, history);
  if (quizzes.length)
    onAttemptChange((newDay) => {
      const data = record(),
        journal = attempts();
      syncQuizzes(data, journal, newDay);
      refresh(null, data, journal);
    }, pageSignal());
  buildHead(main, lesson, outline, { sections: sections.length, quizzes: quizzes.length }, state.place[file]);

  await Promise.all([enhanceCode(main), enhanceMath(main)]);
  tuneBreaks(main);

  document.title = `${title} - ${course.title}`;
  update((data) => (data.last = file));

  const name = lesson ? `${lessonName(lesson)}　${title}` : title;
  return () => {
    buildSidebar(main, outline);
    trackReading(outline, (section) => {
      noteReadingSection(section);
      setRunningHead(section ? `${name}　${`${section.number} ${section.title}`.trim()}` : name);
      if (section) update((data) => (data.place[file] = section.id));
    });
    placeTabs();
    refitOnResize($('.zx-head', main));
    arrive();
    addEventListener('hashchange', arrive, { signal: pageSignal() });
  };
}

function routeLinks(main) {
  for (const link of $$('a[href]', main)) {
    const href = link.getAttribute('href');
    const [file, id] = href.split('#');
    if (/^https?:\/\//.test(href)) {
      link.target = '_blank';
      link.rel = 'noopener';
    } else if (!file || file === 'index.html' || lessonByFile(file)) {
      link.href = ZHIXU.url(file || page.file, id);
    }
  }
}

function linkHeadings(outline) {
  for (const section of outline) {
    const label = `${section.number ? `${section.number} 节` : section.title}的链接`;
    const link = h('a.zx-anchor', { href: ZHIXU.url(page.file, section.id), 'aria-label': label }, icon('link'));
    $(':scope > h2', document.getElementById(section.id)).append(link);
  }
}

function buildHead(main, lesson, outline, counts, savedPlace) {
  const kicker =
    lesson &&
    h(
      'p.zx-kicker',
      null,
      h('span.zx-kicker-n', null, lessonName(lesson)),
      lesson.unit.title && h('span', null, lesson.unit.title)
    );
  const jump = h(
    'button.zx-quiz-jump',
    { type: 'button', 'aria-haspopup': 'dialog' },
    `${counts.quizzes} 道小测`,
    icon('next')
  );
  jump.onclick = openQuizIndex;
  const meta = h(
    'p.zx-meta',
    null,
    lesson && !lesson.stale && h('span', null, minutesText(lesson.minutes)),
    h('span.zx-section-count', null, `${counts.sections} 个小节`),
    counts.quizzes > 0 && jump
  );

  const place = outline.findIndex((section) => section.id === savedPlace);
  const resume =
    place > 0 &&
    !ZHIXU.anchor() &&
    h(
      'p.zx-resume',
      null,
      '上次读到 ',
      h(
        'a',
        { href: ZHIXU.url(page.file, outline[place].id) },
        `${outline[place].number} ${outline[place].title}`.trim()
      )
    );

  const head = h(
    'header.zx-head',
    null,
    kicker,
    $(':scope > h1', main),
    $(':scope > .lead', main),
    meta,
    resume,
    $(':scope > .goals', main)
  );
  main.prepend(head);
}

function buildFoot(main, lesson, quizzes) {
  const slot = h('button.zx-seal-slot', { type: 'button' });
  const heading = h('p.zx-finish-title');
  const detail = h('p.zx-finish-note');

  const paint = (fresh = false, state = record(), history = attempts()) => {
    const date = state.done[page.file];
    const score = quizScore(quizzes, state, history);
    slot.setAttribute('aria-pressed', String(Boolean(date)));
    slot.title = date ? '取消盖章' : '盖章，标记这一讲已读完';
    slot.setAttribute('aria-label', slot.title);
    slot.replaceChildren(date ? seal('知序读毕', fresh) : '盖章');
    heading.textContent = date ? '这一讲读完了' : '读完了？盖个章';
    const jump = h(
      'button.zx-quiz-review',
      { type: 'button', 'aria-haspopup': 'dialog' },
      `练习完成 ${score.completed} / ${score.total}`,
      icon('next')
    );
    jump.onclick = openQuizIndex;
    const details = [
      date ? `${date} 读毕` : '在目录中标为已读',
      score.objective && `独立答对 ${score.right} / ${score.objective}`,
      score.pending && `${score.pending} 题待核验或重做`
    ];
    detail.replaceChildren(
      h('span', null, details[0]),
      ...(score.total ? [jump] : []),
      ...details
        .slice(1)
        .filter(Boolean)
        .map((text) => h('span', null, text))
    );
    markDone(page.file, Boolean(date));
  };

  slot.addEventListener('click', () => {
    const saved = update((data) => {
      if (data.done[page.file]) delete data.done[page.file];
      else data.done[page.file] = today();
    });
    paint(true);
    if (!saved) detail.textContent = '没有记下来：浏览器不允许这个页面存储数据';
  });

  const link = (target, rel, label) =>
    target &&
    h(
      'a',
      { href: ZHIXU.url(target.file), rel },
      h('span', null, rel === 'prev' && icon('prev'), label, rel === 'next' && icon('next')),
      target.title
    );
  const pager =
    lesson &&
    h(
      'nav.zx-pager',
      { 'aria-label': '上一讲与下一讲' },
      link(lessons[lesson.number - 2], 'prev', '上一讲'),
      link(lessons[lesson.number], 'next', '下一讲') ??
        link({ file: 'index.html', title: '回到目录' }, 'next', '最后一讲')
    );

  main.append(h('footer.zx-foot', null, h('div.zx-finish', null, slot, h('div', null, heading, detail)), pager));
  return paint;
}
