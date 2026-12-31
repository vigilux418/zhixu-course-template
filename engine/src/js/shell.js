/* Persistent header, lesson navigation, section tracking and scroll progress. */

import { $, $$, h, icon, root, tool, wideScreen } from './dom.js';
import { course, lessons, page } from './course.js';
import { panel, show } from './dialogs.js';
import { onClear, pageSignal } from './boot.js';
import { record, setPref } from './store.js';

export function buildHeader(actions) {
  const find = h(
    'button.zx-tool.zx-find',
    { type: 'button', 'aria-label': '搜索' },
    icon('search'),
    h('span', null, '搜索'),
    h('kbd', null, '/')
  );
  find.addEventListener('click', actions.search);

  const running = h('button.zx-running', { type: 'button', title: '回到顶部' });
  running.addEventListener('click', () => scrollTo({ top: 0 }));

  const header = h(
    'header.zx-header',
    null,
    !page.home && tool('menu', '目录', toggleNav),
    h('a.zx-brand', { href: ZHIXU.url('index.html') }, icon('stairs'), h('span', null, course.title)),
    !page.home && running,
    h(
      'div.zx-tools',
      null,
      find,
      actions.study,
      actions.notes && tool('note', '本讲笔记', actions.notes),
      !page.home && tool('print', '打印本讲', () => print(), '.zx-tool--wide'),
      tool('type', '外观与设置', actions.settings)
    )
  );
  const main = $('main') ?? $('.zx-home');
  main.id ||= 'zx-main';

  const skip = h('a.zx-skip', { href: `#${main.id}` }, '跳到正文');
  skip.addEventListener('click', (event) => {
    event.preventDefault();
    const target = document.getElementById(skip.hash.slice(1));
    target.tabIndex = -1;
    target.focus();
  });

  $('.zx-skip')?.remove();
  $('.zx-header')?.remove();
  $('.zx-progress')?.remove();
  document.body.prepend(skip, header, h('div.zx-progress', { 'aria-hidden': 'true' }));
}

function navTree(sections) {
  const done = record().done;
  const groups = course.units.map((unit) => {
    const items = lessons
      .filter((lesson) => lesson.unit === unit)
      .map((lesson) => {
        const current = lesson === page.lesson;
        const link = h(
          `a.zx-nav-link${done[lesson.file] ? '.is-done' : ''}`,
          { href: ZHIXU.url(lesson.file), 'data-file': lesson.file, 'aria-current': current && 'page' },
          h('span.zx-nav-n', null, String(lesson.number)),
          h('span', null, lesson.title)
        );
        const toc =
          current &&
          sections.map((section) =>
            h(
              'li',
              null,
              h(
                'a',
                { href: ZHIXU.url(page.file, section.id), 'data-section': section.id },
                `${section.number} ${section.title}`.trim()
              )
            )
          );
        return h('li', null, link, current && h('ol.zx-toc', null, toc));
      });
    return [unit.title && h('p.zx-nav-unit', null, unit.title), h('ol', null, items)];
  });
  return h('div.zx-nav', null, groups);
}

let drawer;
let outline = [];
let activeId;

function paintActive() {
  for (const link of $$('[data-section]')) {
    const selected = link.dataset.section === activeId;
    link.classList.toggle('is-active', selected);
    if (selected) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}

function toggleNav() {
  if (wideScreen.matches) {
    const on = root.dataset.side !== 'on';
    root.dataset.side = on ? 'on' : 'off';
    setPref('side', on);
    return;
  }
  if (!drawer) {
    drawer = panel('zx-dialog.zx-dialog--drawer', '目录', h('div.zx-dialog-body', null, navTree(outline)));
    drawer.addEventListener('click', (event) => {
      if (event.target.closest('a')) drawer.close();
    });
    paintActive();

    onClear(() => {
      drawer.remove();
      drawer = undefined;
    });
  }
  show(drawer);
  revealCurrent($('.zx-dialog-body', drawer));
}

function revealCurrent(scroller) {
  const current = $('[aria-current="page"]', scroller);
  if (!current) return;
  const offset = current.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  scroller.scrollTop += offset - scroller.clientHeight / 3;
}

export function buildSidebar(main, sections) {
  outline = sections;
  const side = h('nav.zx-side', { 'aria-label': '课程目录' }, navTree(sections));
  main.before(side);
  root.dataset.side = ZHIXU.prefs().side ? 'on' : 'off';
  onClear(() => delete root.dataset.side);
  revealCurrent(side);
}

export function markDone(file, done) {
  for (const link of $$(`.zx-nav-link[data-file="${file}"]`)) link.classList.toggle('is-done', done);
}

export function trackReading(sections, onSection) {
  const headerHeight = parseFloat(getComputedStyle(root).getPropertyValue('--header-h'));
  const head = $('.zx-head');
  const progress = $('.zx-progress');
  const marks = sections.map((section) => document.getElementById(section.id));
  let lastY = scrollY;
  let active = -2;
  let queued = false;

  const measure = () => {
    queued = false;
    const y = scrollY;
    const span = root.scrollHeight - innerHeight;

    progress.style.scale = `${span > 0 ? Math.min(1, y / span) : 0} 1`;
    root.classList.toggle('zx-past', head.getBoundingClientRect().bottom < headerHeight);
    if (Math.abs(y - lastY) > 6) {
      root.classList.toggle('zx-away', y > lastY && y > 240);
      lastY = y;
    }

    const atEnd = span > 0 && y >= span - 1;
    const index = atEnd
      ? marks.length - 1
      : marks.findLastIndex((mark) => mark.getBoundingClientRect().top < headerHeight + 96);
    if (index === active) return;
    active = index;
    activeId = sections[index]?.id;
    paintActive();
    onSection(sections[index]);
  };

  addEventListener(
    'scroll',
    () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(measure);
    },
    { passive: true, signal: pageSignal() }
  );
  onClear(() => root.classList.remove('zx-past', 'zx-away'));
  measure();
}

export function setRunningHead(text) {
  $('.zx-running').textContent = text;
}
