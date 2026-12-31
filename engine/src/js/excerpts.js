/* Map a visible selection to private, versioned evidence. Never serialize surrounding HTML. */
import { $, h, reveal } from './dom.js';
import { hash } from './plain.js';
import { page } from './course.js';
import { onClear, pageSignal } from './boot.js';

const EXCERPT_UI =
  '.zx-dock,.zx-pair,.zx-back-to-task,.zx-resume,.zx-finish,.zx-foot,.zx-stepper-bar,.zx-visual-notice,.zx-revision-content,.zx-answers,.zx-find-banner,.zx-note-marker';
const OMIT_EXCERPT =
  EXCERPT_UI +
  ',button, input, textarea, select, script, style, [hidden], [aria-hidden="true"]:not(.katex-html), .zx-answers, .zx-quiz-bar, .zx-revision-content, .zx-revision-tools, .zx-find-banner, .zx-note-marker, .zx-hint, .hint, .explain, .answer, .zx-study-figure, .katex-mathml, svg, .zx-meta, .zx-kicker';
const EXCERPT_BLOCK = 'p,li,td,th,pre,figcaption,h1,h2,h3,h4,summary,.quiz,div.math,.cells,section';
function excerptBlocks() {
  return Array.from(document.querySelectorAll('main :is(' + EXCERPT_BLOCK + ')')).filter(
    (el) => !el.closest(EXCERPT_UI)
  );
}

const EXCERPT_ROOT = 'section[id], .zx-head';
const EXCERPT_FLASH = 'zx-origin';

function excerptAnchor(el) {
  const root = el.closest(EXCERPT_ROOT);
  const target = el.closest('[id]');
  return target && root?.contains(target) && /^[a-z][a-z0-9-]*$/.test(target.id) ? target.id : root?.id || '';
}

export function excerptAt(el, text, figure = false) {
  return {
    file: page.file,
    anchor: excerptAnchor(el),
    version: page.lesson?.sourceVersion || '',
    text,
    figure,
    quiz: el.closest('.quiz')?.dataset.key || ''
  };
}

function excerptPieces(scope, selection) {
  const doc = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  const pieces = [];
  const mathSeen = new Set();
  let priorLine, priorCell;
  for (let node = doc.nextNode(); node; node = doc.nextNode()) {
    if (selection && !selection.intersectsNode(node)) continue;
    const el = node.parentElement;
    if (!el || el.closest(OMIT_EXCERPT) || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      continue;
    const start = selection?.startContainer === node ? selection.startOffset : 0;
    const end = selection?.endContainer === node ? selection.endOffset : node.length;
    if (end <= start) continue;
    const formula = el.closest('.zx-math');
    if (formula) {
      if (mathSeen.has(formula)) continue;
      mathSeen.add(formula);
      const tex = $('annotation[encoding="application/x-tex"]', formula)?.textContent;
      if (tex) pieces.push({ el: formula, text: '$' + tex + '$', node: formula });
      continue;
    }
    const range = new Range();
    range.setStart(node, start);
    range.setEnd(node, end);
    if (!range.getClientRects().length) continue;
    const cell = el.closest('.cells > span');
    if (cell && cell !== priorCell && cell.parentElement === priorCell?.parentElement) {
      pieces.push({ el, text: ' · ', node: cell });
    }
    priorCell = cell;
    const line = el.closest('.zx-line');
    if (line && priorLine && line !== priorLine && line.parentElement === priorLine.parentElement) {
      const distance = Number(line.dataset.line) - Number(priorLine.dataset.line);
      pieces.push({ el, text: '\n'.repeat(Math.max(1, Math.min(2001, distance))), node: line });
    }
    priorLine = line;
    pieces.push({ el, text: node.data.slice(start, end), node });
  }
  return pieces;
}

// The desktop notebook shares the lesson grid. Its contents must never become a course citation.
function courseSelection(range) {
  const main = $('main');
  if (!main || range.collapsed || !main.contains(range.commonAncestorContainer)) return false;
  return [range.startContainer, range.endContainer].every((node) => {
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    return !el?.closest(OMIT_EXCERPT);
  });
}

export function readExcerpts(range) {
  if (!courseSelection(range)) return [];
  const main = $('main');
  const records = [];
  const blocks = excerptBlocks();
  let last;
  for (const { el, text } of excerptPieces(main, range)) {
    const block = el.closest(EXCERPT_BLOCK) || main;
    if (last !== block) {
      const fingerprint = hash(
        excerptPieces(block)
          .map((piece) => piece.text)
          .join('')
      );
      records.push({
        ...excerptAt(block, ''),
        code: block.matches('pre'),
        position: blocks.indexOf(block),
        fingerprint
      });
      last = block;
    }
    records.at(-1).text += text;
  }
  return records.map(({ code, ...r }) => ({ ...r, text: code ? r.text : r.text.trim() })).filter((r) => r.text.trim());
}

/* Exact, unique evidence only. A missing or repeated quote is never silently assigned to another sentence. */
export function locateExcerpt(ref, notify) {
  CSS.highlights.delete(EXCERPT_FLASH);
  const scope = ref.anchor ? document.getElementById(ref.anchor) : $('main');
  if (!scope || !$('main')?.contains(scope)) return notify('原位置已变化，摘录仍保留在研读卡中。');
  reveal(scope);
  scope.scrollIntoView({ block: 'center' });
  if (!ref.version || ref.version !== page.lesson?.sourceVersion) return notify('讲义已更新，请对照旧摘录重新核对。');
  if (ref.figure) return notify('已回到原图。研读卡保留了摘录时的画面数据。');
  const block = excerptBlocks()[ref.position];
  if (!block || !scope.contains(block)) return notify('摘录所在的段落已变化，请核对原文。');
  reveal(block);
  const pieces = excerptPieces(block);
  const text = pieces.map((p) => p.text).join('');
  const at = text.indexOf(ref.text);
  if (ref.fingerprint !== hash(text) || at < 0 || at !== text.lastIndexOf(ref.text))
    return notify('未能唯一定位原句，请在本节核对摘录。');
  const range = new Range();
  let pos = 0;
  for (const { node, text: part } of pieces) {
    const end = pos + part.length;
    if (pos <= at && at < end) {
      if (node.nodeType === Node.TEXT_NODE) range.setStart(node, at - pos);
      else range.setStartBefore(node);
    }
    const until = at + ref.text.length;
    if (pos < until && until <= end) {
      if (node.nodeType === Node.TEXT_NODE) range.setEnd(node, until - pos);
      else range.setEndAfter(node);
      break;
    }
    pos = end;
  }
  CSS.highlights.set(EXCERPT_FLASH, new Highlight(range));
  scrollBy({ top: range.getBoundingClientRect().top - innerHeight / 3 });
  addEventListener('pointerdown', () => CSS.highlights.delete(EXCERPT_FLASH), { once: true, signal: pageSignal() });
}

export function selectionToolbar(add) {
  const signal = pageSignal();
  const bar = h('div.zx-quote-bar', { hidden: true, role: 'group', 'aria-label': '摘录操作' });
  const hide = () => {
    bar.hidden = true;
  };
  const take = (ask) => {
    const sel = getSelection();
    if (!sel?.rangeCount || sel.isCollapsed) return;
    const refs = readExcerpts(sel.getRangeAt(0));
    hide();
    sel.removeAllRanges();
    add(refs, ask);
  };
  for (const [label, ask] of [
    ['＋ 摘录', false],
    ['提问', true]
  ]) {
    const btn = h('button', { type: 'button' }, label);
    btn.onpointerdown = (e) => e.preventDefault();
    btn.onclick = () => take(ask);
    bar.append(btn);
  }
  document.body.append(bar);
  let render = 0;
  document.addEventListener(
    'selectionchange',
    () => {
      hide();
      cancelAnimationFrame(render);
      render = requestAnimationFrame(() => {
        const sel = getSelection();
        if (!sel?.rangeCount || sel.isCollapsed || $('dialog:modal')) return;
        const range = sel.getRangeAt(0);
        if (!courseSelection(range)) return;
        const rect = range.getBoundingClientRect();
        if (!rect.width || rect.bottom <= 0 || rect.top >= innerHeight) return;
        bar.hidden = false;
        bar.style.left =
          Math.max(
            6,
            Math.min(
              document.documentElement.clientWidth - bar.offsetWidth - 6,
              rect.x + (rect.width - bar.offsetWidth) / 2
            )
          ) + 'px';
        bar.style.top =
          Math.max(
            6,
            Math.min(
              innerHeight - bar.offsetHeight - 6,
              rect.top > bar.offsetHeight + 62 ? rect.top - bar.offsetHeight - 6 : rect.bottom + 6
            )
          ) + 'px';
      });
    },
    { signal }
  );
  addEventListener('scroll', hide, { passive: true, signal });
  addEventListener('resize', hide, { signal });
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && !bar.hidden) {
        e.preventDefault();
        hide();
      }
    },
    { signal }
  );
  onClear(() => {
    cancelAnimationFrame(render);
    bar.remove();
    CSS.highlights.delete(EXCERPT_FLASH);
  });
}

export function enableFigureQuotes(add) {
  const main = $('main');
  main.addEventListener(
    'zx-evidence',
    (e) => {
      const figure = e.target;
      if (!figure.matches('figure[data-zx-visual]') || !figure.id) return;
      let btn = $('.zx-study-figure', figure);
      if (!e.detail) {
        btn?.remove();
        return;
      }
      if (!btn) {
        btn = h('button.zx-study-figure', { type: 'button' }, '＋ 摘录这一步');
        figure.append(btn);
      }
      btn.onclick = () => add([excerptAt(figure, e.detail, true)], true);
    },
    { signal: pageSignal() }
  );
}
