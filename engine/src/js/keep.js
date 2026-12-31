/* Treat punctuation, inline equations and sidenote markers as line-breaking clusters. */

import { $$, h } from './dom.js';

const CLOSERS = /^[，。、；：？！）》」』”’〉】〕］｝,.;:?!)\]%]+/;

const QUOTES = '“”‘’「」『』"\'`';

const OPENERS = `（《〈【〔［｛([{${QUOTES}`;

const OPENERS_ONLY = /^[（《〈【〔［｛“‘「『([{]$/;

const LONG_RUN = /[!-~]{20,}/;

/* Keep short Han words together in display copy. Do not add break characters
   or modify markup in the source, search index, or selectable paragraphs. */
export function groupShortWords() {
  const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
  for (const el of $$('.zx-title h1,.zx-head h1,.zx-deck,.zx-unit-intro p,.zx-cover-sub')) {
    const text = el.textContent;
    if (el.childElementCount || text.length > 160 || !/\p{Script=Han}/u.test(text)) continue;
    el.replaceChildren(
      ...Array.from(segmenter.segment(text), ({ segment }) =>
        /^\p{Script=Han}{2,4}$/u.test(segment) ? h('span.zx-word', null, segment) : segment
      )
    );
  }
}

export function tuneBreaks(main) {
  for (const el of $$(':not(pre) > code, a', main)) {
    const only = el.childNodes.length === 1 && el.firstChild;
    if (only?.nodeType !== Node.TEXT_NODE || !LONG_RUN.test(only.data)) continue;
    const parts = clusters(only.data);
    el.replaceChildren(...parts.flatMap((part, index) => (index ? [h('wbr'), part] : [part])));
  }

  for (const atom of $$('span.zx-math, sup.zx-ref', main)) {
    if (atom.parentElement.classList.contains('zx-keep')) continue;
    const run = [atom];
    const before = atom.previousSibling;
    if (atom.matches('span.zx-math') && before?.nodeType === Node.TEXT_NODE && OPENERS_ONLY.test(before.data.at(-1))) {
      run.unshift(before.splitText(before.length - 1));
    }
    for (let next = atom.nextSibling; next; next = run.at(-1).nextSibling) {
      if (next.nodeType === Node.ELEMENT_NODE && next.matches('sup.zx-ref, span.zx-note')) {
        run.push(next);
        continue;
      }
      const tail = next.nodeType === Node.TEXT_NODE && next.data.match(CLOSERS)?.[0];
      if (tail) {
        next.splitText(tail.length);
        run.push(next);
      }
      break;
    }
    if (run.length === 1) continue;
    const keep = h('span.zx-keep');
    run[0].before(keep);
    keep.append(...run);
    if (atom.matches('span.zx-math')) letFormulaBreak(atom);
  }
}

function clusters(text) {
  const parts = [];
  let open = false;
  for (const char of text) {
    const sticks = open || (parts.length > 0 && CLOSERS.test(char));
    if (sticks) parts[parts.length - 1] += char;
    else parts.push(char);
    open = OPENERS.includes(char);
  }
  return parts.map((part) => h('span.zx-long', null, part));
}

function letFormulaBreak(formula) {
  const pieces = $$('.katex-html > .katex-base', formula);
  if (pieces.length < 2) return;
  const head = pieces[0].parentElement;
  const tail = head.cloneNode(false);
  head.classList.add('zx-wrap');
  head.after(tail);
  tail.append(pieces.at(-1));
}
