/* Sidenotes use the page margin when available and a popover otherwise. */

import { $$, h, revealable } from './dom.js';
import { lessonByFile, lessonName, page, terms } from './course.js';
import { carryFind } from './search-state.js';
import { onClear } from './boot.js';

const PLAIN = 'p, li, ul:not([class]), ol:not([class])';

function inPlainText(note) {
  let el = note.closest('p, li');
  while (el?.matches(PLAIN)) el = el.parentElement;
  return Boolean(el?.matches('main > section:not(.recap)'));
}

export function enhanceNotes(main) {
  $$('span.note', main).forEach((note, index) => {
    const number = index + 1;
    note.id ||= `zx-note-${number}`;
    const button = h(
      'button',
      { type: 'button', 'aria-label': `旁注 ${number}`, 'aria-controls': note.id, 'aria-expanded': 'false' },
      String(number)
    );
    note.className = inPlainText(note) ? 'zx-note zx-note--margin' : 'zx-note';
    note.dataset.n = number;
    note.popover = 'auto';
    note.setAttribute('role', 'note');
    note.before(h('sup.zx-ref', null, button));

    note.addEventListener('beforetoggle', (event) => {
      button.setAttribute('aria-expanded', String(event.newState === 'open'));
    });
    button.addEventListener('click', (event) => {
      const inMargin = !note.matches(':popover-open') && note.checkVisibility();
      if (!inMargin) togglePop(button, note, event);
    });
    revealable(note, () => {
      if (!note.checkVisibility()) showPop(button, note);
    });

    note.addEventListener('click', (event) => {
      if (!event.target.closest('a')) event.preventDefault();
    });
  });
}

let termPop;
let termGlossary;

export function bindTerm(dfn) {
  if (!termPop || !termGlossary || dfn.dataset.zxTermBound) return;
  const term = dfn.textContent.trim();
  const entry = dfn.dataset.def ? { def: dfn.dataset.def, file: page.file } : termGlossary.get(term);
  if (!entry) return;
  const toggle = (event) => {
    const origin = entry.file === page.file ? null : lessonByFile(entry.file);
    const source =
      origin && h('a', { href: ZHIXU.url(origin.file, entry.id) }, `出自${lessonName(origin)}《${origin.title}》`);
    source?.addEventListener('click', () => carryFind([term.toLowerCase()], origin.file, entry.id));
    termPop.replaceChildren(...[h('b', null, term), entry.def, source].filter(Boolean));
    togglePop(dfn, termPop, event);
  };
  dfn.dataset.zxTermBound = '1';
  dfn.tabIndex = 0;
  dfn.setAttribute('role', 'button');
  dfn.addEventListener('click', toggle);
  dfn.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    toggle(event);
  });
}

export function enhanceTerms(main) {
  termGlossary = new Map(terms.map((entry) => [entry.term, entry]));
  termPop = h('div.zx-pop', { popover: 'auto' });
  document.body.append(termPop);

  onClear(() => {
    termPop?.remove();
    termPop = undefined;
    termGlossary = undefined;
    shown = null;
  });

  for (const dfn of $$('dfn', main)) bindTerm(dfn);
}

let shown = null;
let pressed = null;

addEventListener(
  'pointerdown',
  (event) => {
    pressed = shown?.pop.matches(':popover-open') && shown.anchor.contains(event.target) ? shown.anchor : null;
  },
  true
);

addEventListener('resize', () => {
  if (shown && innerWidth !== shown.width) shown.pop.togglePopover(false);
});

function togglePop(anchor, pop, event) {
  const wasOpen = event.detail ? pressed === anchor : shown?.anchor === anchor && pop.matches(':popover-open');
  pop.togglePopover(false);
  if (!wasOpen) showPop(anchor, pop);
}

function showPop(anchor, pop) {
  const at = anchor.getBoundingClientRect();
  const column = anchor.closest('main > *').getBoundingClientRect();
  pop.togglePopover(true);
  place(pop, at, column);
  shown = { anchor, pop, width: innerWidth };
}

/* Prefer placement below the anchor. Flip above if there is insufficient space. */
function place(pop, at, column) {
  const gap = 8;
  const size = pop.getBoundingClientRect();
  const above = at.bottom + gap + size.height > innerHeight && at.top - gap - size.height >= 0;
  const right = Math.max(column.right, at.right);
  const left = Math.max(column.left, Math.min(at.left, right - size.width));
  pop.style.top = `${scrollY + (above ? at.top - gap - size.height : at.bottom + gap)}px`;
  pop.style.left = `${scrollX + left}px`;
}
