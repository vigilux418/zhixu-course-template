/* Persistent header, lesson navigation, section tracking and scroll progress. */

import { $, $$, h, icon, root, tool, wideScreen } from './dom.js';
import { course, lessons, page, terms } from './course.js';
import { panel, show } from './dialogs.js';
import { onClear, pageSignal } from './boot.js';
import { record, setPref } from './store.js';

export function buildHeader(actions) {
  const labeled = (symbol, name, caption, action, extra) => {
    const item = tool(symbol, name, action, extra);
    item.append(h('span', null, caption));
    return item;
  };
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

  const focus = labeled('focus', '专注阅读', '专注', toggleFocus, '.zx-focus-tool');
  focus.setAttribute('aria-pressed', 'false');
  const header = h(
    'header.zx-header',
    { 'data-home': page.home ? 'true' : null },
    h(
      'a.zx-brand',
      { href: ZHIXU.url('index.html'), 'aria-label': '首页 · 知序 ' + (page.home ? '' : course.title) },
      icon('folio'),
      h('strong', null, '知序'),
      !page.home && h('span', null, course.title),
      h('small', null, '首页')
    ),
    labeled(
      'menu',
      '目录',
      '目录',
      page.home
        ? () => {
            const outline = $('#zx-outline');
            outline.tabIndex = -1;
            outline.scrollIntoView();
            outline.focus({ preventScroll: true });
          }
        : toggleNav,
      '.zx-menu'
    ),
    !page.home && running,
    h(
      'div.zx-tools',
      null,
      find,
      actions.study.button,
      actions.notes && labeled('note', '本讲笔记', '笔记', actions.notes),
      !page.home && focus,
      labeled('type', '外观与设置', '外观', () => actions.settings()),
      labeled('tools', '阅读工具', '工具', actions.tools, '.zx-all-tools')
    )
  );
  onClear(() => root.classList.remove('zx-focus'));
  function toggleFocus() {
    const restore = ZHIXU.keepPlace?.();
    const active = root.classList.toggle('zx-focus');
    focus.setAttribute('aria-pressed', String(active));
    focus.setAttribute('aria-label', active ? '退出专注' : '专注阅读');
    focus.title = active ? '退出专注' : '专注阅读';
    $('span', focus).textContent = active ? '退出专注' : '专注';
    restore?.();
    if (!active && wideScreen.matches) revealCurrent($('.zx-side'));
    if (active) focus.focus({ preventScroll: true });
    else if (!focus.checkVisibility()) $('.zx-all-tools').focus({ preventScroll: true });
  }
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

export function readingLinks() {
  return h(
    'nav.zx-reading-links',
    { 'aria-label': '全书索引' },
    terms.length > 0 && h('a', { href: ZHIXU.url('index.html', 'zx-glossary') }, '术语表', icon('next')),
    lessons.some((item) => item.quizzes > 0) &&
      h('a', { href: ZHIXU.url('index.html', 'zx-exercises') }, '练习与回顾', icon('next'))
  );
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
          h('span', null, lesson.title),
          h('span.zx-read-check', { role: 'img', 'aria-label': '已读', title: '已读' }, icon('check'))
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
                section.number && h('span.zx-toc-n', null, section.number),
                h('span', null, section.title)
              )
            )
          );
        return h('li', null, link, current && h('ol.zx-toc', null, toc));
      });
    return [unit.title && h('p.zx-nav-unit', null, unit.title), h('ol', null, items)];
  });
  return h(
    'div.zx-nav',
    null,
    h(
      'a.zx-nav-home',
      { href: ZHIXU.url('index.html', 'zx-outline') },
      icon('book'),
      '全书目录',
      h('span', null, lessons.length + ' 讲')
    ),
    groups,
    readingLinks()
  );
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
    const restore = ZHIXU.keepPlace?.();
    root.dataset.side = on ? 'on' : 'off';
    setPref('side', on);
    restore?.();
    if (on) revealCurrent($('.zx-side'));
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
  paintActive();
  revealCurrent($('.zx-dialog-body', drawer));
}

function revealCurrent(scroller) {
  const current = $('[aria-current="location"]', scroller) || $('[aria-current="page"]', scroller);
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
  const bar = $('.zx-header');
  const head = $('.zx-head');
  const progress = $('.zx-progress');
  const marks = sections.map((section) => document.getElementById(section.id));

  const signal = pageSignal();
  let width = innerWidth;
  let reference;
  let pinnedEnd = false;
  let active = -2;
  let queued = false;

  const measure = () => {
    queued = false;
    if (signal.aborted) return;
    const headerHeight = bar.offsetHeight;
    const y = scrollY;
    const span = root.scrollHeight - innerHeight;

    progress.style.scale = `${span > 0 ? Math.min(1, y / span) : 0} 1`;
    root.classList.toggle('zx-past', head.getBoundingClientRect().bottom < headerHeight);

    pinnedEnd = span > 0 && y >= span - 1;
    const index = pinnedEnd
      ? marks.length - 1
      : marks.findLastIndex((mark) => mark.getBoundingClientRect().top < headerHeight + 96);
    // A change of viewport width can reflow every earlier section. Retain the point under the header.
    const box = marks[index]?.getBoundingClientRect();
    reference =
      box?.height && y > 0 && !pinnedEnd
        ? {
            mark: marks[index],
            offset: Math.max(0, box.top - headerHeight),
            ratio: Math.max(0, (headerHeight - box.top) / box.height)
          }
        : null;
    if (index === active) return;
    active = index;
    activeId = sections[index]?.id;
    paintActive();
    // Follow the text when it crosses a boundary, without moving a reader's keyboard target.
    const side = $('.zx-side');
    const link = $('.is-active', side);
    if (link && side.clientHeight && !side.matches(':focus-within,:hover')) {
      const row = link.getBoundingClientRect();
      const bounds = side.getBoundingClientRect();
      if (row.top < bounds.top || row.bottom > bounds.bottom) revealCurrent(side);
    }
    onSection(sections[index]);
  };

  addEventListener(
    'resize',
    () => {
      if (width !== innerWidth && pinnedEnd) scrollTo({ top: root.scrollHeight, behavior: 'instant' });
      else if (width !== innerWidth && reference) {
        const box = reference.mark.getBoundingClientRect();
        scrollBy({
          top: box.top + reference.ratio * box.height - bar.offsetHeight - reference.offset,
          behavior: 'instant'
        });
      }
      width = innerWidth;
      measure();
      if (wideScreen.matches) revealCurrent($('.zx-side'));
    },
    { signal }
  );
  addEventListener(
    'scroll',
    () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(measure);
    },
    { passive: true, signal }
  );
  onClear(() => root.classList.remove('zx-past'));
  measure();
}

export function setRunningHead(text) {
  $('.zx-running').textContent = text;
}
