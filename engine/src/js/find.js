/* Carry search terms across lesson navigation and highlight the first visible match. */

import { $, h, reveal } from './dom.js';
import { page } from './course.js';
import { onClear, pageSignal } from './boot.js';
import { revealRevisionOriginal, waitRevisionsSettled } from './notebook.js';

import { FIND_KEY } from './search-state.js';

const UNSEARCHED =
  '.zx-kicker, .zx-meta, .zx-resume, .zx-pair, .zx-back-to-task, .katex, svg, .hint, .explain, details.answer, .zx-answers, .zx-ref, .zx-quiz-bar, .zx-stepper-bar, .zx-tablist, .zx-code-bar, .zx-revision-original[hidden], .zx-revision-content, button';
const HIDDEN_ORIGINAL_SKIP = '.katex, svg, .zx-ref, button';

// Directory navigation applies native scroll restoration after pageshow. Let it finish first.
export async function navigationReady() {
  if (!ZHIXU.packed) {
    if (document.readyState !== 'complete')
      await new Promise((resolve) => addEventListener('pageshow', resolve, { once: true }));
    await new Promise(requestAnimationFrame);
  }
  await document.fonts.ready;
}

/* History restoration takes precedence over search hits and anchors. */
export function arrive() {
  const top = ZHIXU.takeHistoryScroll();
  const anchor = ZHIXU.anchor();
  const carried = ZHIXU.read(FIND_KEY, 'sessionStorage');

  if (carried) ZHIXU.write(FIND_KEY, null, 'sessionStorage');
  if (top === undefined && carried?.file === page.file && (carried.id || '') === anchor) {
    const signal = pageSignal();
    const land = () => {
      if (landOnFind(carried)) return;
      const target = document.getElementById(anchor);
      if (!target) return;
      reveal(target);
      target.scrollIntoView();
      focusHit($(':scope > h2', target) || target);
    };
    land();
    const destination = document.activeElement;
    void Promise.all([waitRevisionsSettled(), navigationReady()]).then(() => {
      const nativeReset = !ZHIXU.packed && document.activeElement === document.body;
      if (!signal.aborted && (nativeReset || document.activeElement === destination) && ZHIXU.anchor() === anchor)
        land();
    });
    return;
  }
  // A rewritten question can pin its former generated key as an explicit ID.
  const legacy = anchor.startsWith('zx-quiz-') && document.getElementById(anchor.slice('zx-quiz-'.length));
  const target = document.getElementById(anchor) || (legacy && legacy.matches('.quiz') ? legacy : null);
  if (target) reveal(target);
  if (top !== undefined) scrollTo(0, top);
  else if (target) {
    target.scrollIntoView();
    // Packed fragments do not use the browser's native focus navigation.
    const destination = target.matches('.quiz,.zx-part,.zx-recall-shelf')
      ? target
      : ZHIXU.packed && target.matches('main > section') && $(':scope > h2', target);
    if (destination) {
      destination.tabIndex = -1;
      destination.focus({ preventScroll: true });
    }
  }
}

function paintHighlights(ranges) {
  if (!CSS.highlights.has('zx-find')) {
    const unmark = () => CSS.highlights.delete('zx-find');
    addEventListener('pointerdown', unmark, { once: true, signal: pageSignal() });
    pageSignal().addEventListener('abort', unmark, { once: true });
  }
  CSS.highlights.set('zx-find', new Highlight(...ranges));
}

function showHiddenHitBanner(paragraph, words) {
  document.querySelector('.zx-find-banner')?.remove();
  const viewBtn = h('button.zx-btn', { type: 'button' }, '查看原文');
  const closeBtn = h('button.zx-btn', { type: 'button', 'aria-label': '关闭提示' }, '知道了');
  const banner = h(
    'p.zx-find-banner',
    { role: 'status' },
    h('span', null, '搜索命中了此段的作者原文（当前显示个人改写）。'),
    viewBtn,
    closeBtn
  );
  viewBtn.addEventListener('click', () => {
    revealRevisionOriginal(paragraph);
    banner.remove();
    const ranges = rangesOf(paragraph, words, UNSEARCHED);
    if (ranges.length) paintHighlights(ranges);
  });
  closeBtn.addEventListener('click', () => banner.remove());
  if (paragraph.localName === 'li') {
    paragraph.append(banner);
  } else if (
    paragraph.hasAttribute('data-zx-revised-blocks') &&
    paragraph.nextElementSibling?.classList.contains('zx-revision-blocks')
  ) {
    paragraph.nextElementSibling.after(banner);
  } else {
    paragraph.after(banner);
  }
  onClear(() => banner.remove());
}

function focusHit(block) {
  if (!block.hasAttribute('tabindex') && block.tabIndex < 0) block.tabIndex = -1;
  block.focus({ preventScroll: true });
}

function landOnFind({ id, words }) {
  // The index stores the short lesson title and introduction separately from its sections.
  const scope = id ? document.getElementById(id) : $('main > .zx-head');
  if (!scope) return false;
  const ranges = rangesOf(scope, words, UNSEARCHED);
  if (ranges.length) {
    document.querySelector('.zx-find-banner')?.remove();
    const first = ranges[0].startContainer.parentElement;
    paintHighlights(ranges);
    reveal(first);
    first.scrollIntoView({ block: 'center' });
    const block = first.closest('p,li,h1,h2,h3,h4,summary,dt,dd,pre,figcaption') || first;
    focusHit(block);
    return true;
  }
  if (!id) {
    CSS.highlights.delete('zx-find');
    const title = $('h1', scope);
    if (title) focusHit(title);
    scrollTo({ top: 0, behavior: 'instant' });
    return true;
  }
  for (const hidden of scope.querySelectorAll('.zx-revision-original[hidden]')) {
    if (!rangesOf(hidden, words, HIDDEN_ORIGINAL_SKIP).length) continue;
    CSS.highlights.delete('zx-find');
    const paragraph = hidden.closest('[data-zx-revised]') ?? hidden.parentElement;
    reveal(paragraph);
    paragraph.scrollIntoView({ block: 'center' });
    focusHit(paragraph);
    showHiddenHitBanner(paragraph, words);
    return true;
  }
  return false;
}

function rangesOf(scope, words, skipSelector) {
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest(skipSelector) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  });
  const pieces = [];
  let text = '';
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    pieces.push({ node, start: text.length });
    text += node.data.toLowerCase();
  }
  if (!pieces.length) return [];

  const locate = (index) => {
    const piece = pieces.findLast((item) => item.start <= index);
    return [piece.node, index - piece.start];
  };

  const ranges = [];
  for (const word of words) {
    if (!word) continue;
    for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) {
      const [endNode, endOffset] = locate(at + word.length - 1);
      const range = new Range();
      range.setStart(...locate(at));
      range.setEnd(endNode, endOffset + 1);
      ranges.push(range);
    }
  }
  return ranges.sort((a, b) => a.compareBoundaryPoints(Range.START_TO_START, b));
}
