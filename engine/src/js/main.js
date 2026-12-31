/* Reader entry point. The shell persists across packed navigation. */

import { $, $$, h, refreshScrollers, root } from './dom.js';
import { course, lessonName, lessons, page } from './course.js';
import { modalOpen } from './dialogs.js';
import { failed, rebuild, turn } from './boot.js';
import { buildHeader } from './shell.js';
import { renderHome } from './home.js';
import { renderLesson } from './lesson.js';
import { fitWide } from './figures.js';
import { setupSearch } from './search.js';
import { studyTool, settleStudy } from './study.js';
import { setupTools } from './reader-tools.js';
import { setupSettings } from './settings.js';
import { notebookEditing, notesReady, rememberNotebook, setupNoteNavigation, toggleNotes } from './notebook.js';

ZHIXU.started = true;
ZHIXU.onTurn = switchTo;
ZHIXU.keepPlace = keepReadingPlace;

/* Preserve a visible block across changes of print size, font or column width.
   Read before the preference changes. Refit figures first so their heights count. */
function keepReadingPlace() {
  if (!root.classList.contains('zx-ready') || !scrollY) return;
  const line = $('.zx-header').getBoundingClientRect().bottom + 18;
  const blocks = page.home
    ? $$('.zx-jacket, .zx-row, .zx-part > h2, .zx-review li, .zx-glossary > div')
    : $$('main > .zx-head, main > section > :not(.zx-dock), main > .zx-foot');
  const anchor = blocks.find((node) => {
    const rect = node.getBoundingClientRect();
    return rect.height && rect.bottom > line;
  });
  if (!anchor) return;
  const before = anchor.getBoundingClientRect();
  const portion = Math.max(0, (line - before.top) / before.height);
  return () => {
    if (!page.home) fitWide();
    const after = anchor.getBoundingClientRect();
    const delta = after.top - before.top + portion * (after.height - before.height);
    scrollBy({ top: delta, behavior: 'instant' });
  };
}

const FAVICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#075f56" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20h5v-5h5v-5h5V5h3"/></svg>';

const search = setupSearch();
const settings = setupSettings();
bindKeys();
bindPrint();
setupNoteNavigation();

function boot() {
  document.head.append(h('link', { rel: 'icon', href: `data:image/svg+xml,${encodeURIComponent(FAVICON)}` }));
  return mount(() => turnSerial === 0);
}

let switching;
let turnSerial = 0;

function switchTo(file) {
  rememberNotebook();
  const serial = ++turnSerial;
  const current = () => serial === turnSerial;
  root.classList.remove('zx-ready');
  switching = switching
    .then(() => {
      if (current()) return turn(file, () => mount(current));
    })
    .catch((error) => {
      if (!current()) return;
      failed(error);
      root.classList.add('zx-ready');
    });
}

/* Reveal the fully enhanced lesson before measuring anchors and restoring scroll position. */
async function mount(current) {
  const actions = { search, settings, study: studyTool(), notes: page.home ? null : toggleNotes };
  buildHeader({ ...actions, tools: setupTools(actions) });
  const settle = page.home ? renderHome() : await renderLesson();
  if (!current()) return;
  const goals = $('.zx-head > .goals');
  if (goals) {
    const button = h(
      'button.zx-goals-toggle',
      { type: 'button', 'aria-expanded': 'false' },
      '展开本讲目标（' + goals.children.length + '）'
    );
    button.onclick = () => {
      const open = button.getAttribute('aria-expanded') !== 'true';
      button.setAttribute('aria-expanded', String(open));
      button.textContent = open ? '收起本讲目标' : '展开本讲目标（' + goals.children.length + '）';
    };
    goals.before(button);
  }
  root.classList.remove('zx-loading');
  settle();
  await measure();
  if (current()) {
    root.classList.add('zx-ready');
    notesReady();
    settleStudy();
  }
}

async function measure() {
  void document.body.offsetHeight;
  await document.fonts.ready;
  fitWide();
  refreshScrollers();
}

function bindKeys() {
  const forward = () => (page.home ? $('.zx-cover-go').click() : go(1));
  const keys = {
    '?': () => $('.zx-all-tools').click(),
    '/': search,
    n: toggleNotes,
    q: () => $('.zx-study-tool').click(),
    '[': () => go(-1),
    ']': forward
  };

  addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      if (event.target.closest('.zx-notebook') && (notebookEditing() || event.target.closest('.zx-note-link-form')))
        return;
      event.preventDefault();
      search();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || modalOpen()) return;
    if (event.target.closest('input, textarea, select, [contenteditable]')) return;
    const action = keys[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  });
}

function go(offset) {
  const target = page.lesson && lessons[page.lesson.number - 1 + offset];
  if (target) ZHIXU.go(target.file);
}

function bindPrint() {
  let restore;
  addEventListener('beforeprint', () => {
    const lesson = page.lesson ? `${lessonName(page.lesson)}　${page.lesson.title}` : '';
    root.style.setProperty('--print-course', JSON.stringify(course.title));
    root.style.setProperty('--print-lesson', JSON.stringify(lesson));

    const theme = root.dataset.theme;
    const folds = $$('details').map((details) => ({ details, open: details.open, name: details.getAttribute('name') }));
    root.dataset.theme = 'light';
    for (const { details } of folds) {
      details.removeAttribute('name');
      details.open = true;
    }
    restore = () => {
      root.dataset.theme = theme;
      for (const { details, open, name } of folds) {
        details.open = open;
        if (name !== null) details.setAttribute('name', name);
      }
    };
  });
  addEventListener('afterprint', () => restore());
}

addEventListener('pageshow', (event) => {
  if (event.persisted) rebuild();
});

switching = boot().catch((error) => {
  if (turnSerial === 0) ZHIXU.fail(error.message);
});
