import { h, root } from './dom.js';
import { course, lessonByFile, page } from './course.js';
import { annotationId, listReaderRevisions, readerTransaction } from './annotation-store.js';
import { annotationLesson, matchAnnotationTarget, normalizeCourseHref } from './annotation-targets.js';
import { bindTerm } from './margin.js';

const revisionBucket = 'revisions';
const revisionCourse = (store) => store.index('course').getAll(course.id);
const BLOCK_MEDIA_SELECTOR = 'figure, table, .zx-table, pre, .zx-code, .callout, .code-notes, .stepper, div.zx-math';
const SKIP_INLINE_WRAP = 'code, pre, .katex, a, dfn, mark, .zx-ref, .zx-note, .zx-note-unplaced, button';
const SKIP_NOTE_ANCHOR = '.zx-ref, .zx-note, .zx-note-unplaced, button, .katex-mathml';
const UNSAFE_NOTE_HOST = 'a, code, pre, button, .katex, dfn, mark';

/** 判定改写相对当前作者正文的状态：applied / stale / unverified / orphan。 */
export function classifyRevision(row, match) {
  if (!match) return 'orphan';
  if (typeof row.baseSourceHash !== 'string' || !row.baseSourceHash) return 'unverified';
  if (row.baseSourceHash !== match.sourceHash) return 'stale';
  return 'applied';
}

function routeRevisionLinks(container) {
  for (const link of container.querySelectorAll('a[href]')) {
    const raw = link.getAttribute('href') || '';
    if (/^https?:\/\//i.test(raw)) {
      link.target = '_blank';
      link.rel = 'noopener';
      continue;
    }
    if (/^mailto:/i.test(raw)) continue;
    const href = normalizeCourseHref(raw);
    const [filePart, id] = href.split('#');
    if (!filePart || filePart === 'index.html' || lessonByFile(filePart)) {
      link.href = ZHIXU.url(filePart || page.file, id);
    }
  }
}

function wrapFirstPhrase(container, phrase, createNode) {
  if (!phrase) return;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest(SKIP_INLINE_WRAP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const index = node.data.indexOf(phrase);
    if (index < 0) continue;
    const before = node.data.slice(0, index);
    const after = node.data.slice(index + phrase.length);
    const wrapped = createNode(phrase);
    const parent = node.parentNode;
    if (before) parent.insertBefore(document.createTextNode(before), node);
    parent.insertBefore(wrapped, node);
    if (after) parent.insertBefore(document.createTextNode(after), node);
    parent.removeChild(node);
    return;
  }
}

/** 保留作者原段落里的 <dfn> 术语弹窗与 <mark> 荧光标记（仅对改写后仍出现的精确短语恢复）。 */
function restoreInlineSemantics(original, changed) {
  const seenTerms = new Set();
  for (const dfn of original.querySelectorAll('dfn')) {
    const term = dfn.textContent.trim();
    if (!term || seenTerms.has(term)) continue;
    seenTerms.add(term);
    const def = dfn.dataset.def;
    wrapFirstPhrase(changed, term, (text) => {
      const el = h('dfn', def ? { 'data-def': def } : null, text);
      bindTerm(el);
      return el;
    });
  }
  const seenMarks = new Set();
  for (const mark of original.querySelectorAll('mark')) {
    const phrase = mark.textContent.trim();
    if (!phrase || seenMarks.has(phrase)) continue;
    seenMarks.add(phrase);
    wrapFirstPhrase(changed, phrase, (text) => h('mark', null, text));
  }
}

function buildNoteTextIndex(rootEl, refTargets = null) {
  let text = '';
  const positions = [];
  const refOffsets = new Map();
  let lastSpace = true;
  let lastNode = null;
  function walk(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.data;
      for (let i = 0; i < value.length; i += 1) {
        const ch = value[i];
        if (/\s/.test(ch)) {
          if (!lastSpace) {
            text += ' ';
            positions.push({ node, offset: i });
            lastSpace = true;
          }
        } else {
          text += ch;
          positions.push({ node, offset: i });
          lastSpace = false;
        }
      }
      if (value.length) lastNode = node;
      return;
    }
    if (!(node instanceof Element)) return;
    if (refTargets?.has(node)) {
      refOffsets.set(node, text.length);
      return;
    }
    if (node.matches(SKIP_NOTE_ANCHOR)) return;
    for (const child of node.childNodes) walk(child);
  }
  walk(rootEl);
  while (text.endsWith(' ')) {
    text = text.slice(0, -1);
    positions.pop();
  }
  return { text, positions, refOffsets, lastNode };
}

function uniqueIndexOf(haystack, needle, startAt = 0) {
  if (!needle) return -1;
  const first = haystack.indexOf(needle, startAt);
  if (first < 0) return -1;
  if (haystack.indexOf(needle, first + 1) >= 0) return -1;
  return first;
}

function findNoteOffset(text, before, after, minOffset) {
  const combined = `${before}${after}`;
  if (combined) {
    const exact = uniqueIndexOf(text, combined, minOffset);
    if (exact >= 0) return exact + before.length;
    if (before.length >= 2 && after.length >= 2) {
      for (let bLen = Math.min(before.length, 16); bLen >= 2; bLen -= 1) {
        for (let aLen = Math.min(after.length, 16); aLen >= 2; aLen -= 1) {
          const hit = uniqueIndexOf(text, before.slice(-bLen) + after.slice(0, aLen), minOffset);
          if (hit >= 0) return hit + bLen;
        }
      }
    }
  }
  for (let bLen = Math.min(before.length, 28); bLen >= 4; bLen -= 1) {
    const hit = uniqueIndexOf(text, before.slice(-bLen), minOffset);
    if (hit >= 0) return hit + bLen;
  }
  for (let aLen = Math.min(after.length, 28); aLen >= 4; aLen -= 1) {
    const hit = uniqueIndexOf(text, after.slice(0, aLen), minOffset);
    if (hit >= 0) return hit;
  }
  return -1;
}

function outermostUnsafeHost(node, boundary) {
  let host = null;
  for (let cur = node.parentElement; cur && cur !== boundary; cur = cur.parentElement) {
    if (cur.matches(UNSAFE_NOTE_HOST)) host = cur;
  }
  return host;
}

function insertNodesAtOffset(target, index, normOffset, nodes) {
  if (!index.positions.length) {
    target.append(...nodes);
    return;
  }
  if (normOffset >= index.positions.length) {
    const host = index.lastNode ? outermostUnsafeHost(index.lastNode, target) : null;
    if (host) host.after(...nodes);
    else if (index.lastNode) index.lastNode.after(...nodes);
    else target.append(...nodes);
    return;
  }
  const { node, offset } = index.positions[normOffset];
  const host = outermostUnsafeHost(node, target);
  if (host) {
    if (offset === 0) host.before(...nodes);
    else host.after(...nodes);
    return;
  }
  if (offset === 0) {
    node.before(...nodes);
  } else if (offset >= node.data.length) {
    node.after(...nodes);
  } else {
    const tail = node.splitText(offset);
    tail.before(...nodes);
  }
}

/** 收集作者原段落里的行内旁注（.zx-ref 与对应 .zx-note），记住原注释槽位与前后文锚点以便无损往返迁移。 */
function collectMarginNotes(original) {
  const refs = [...original.querySelectorAll('sup.zx-ref')];
  const refSet = new Set(refs);
  const { text, refOffsets } = buildNoteTextIndex(original, refSet);
  const pairs = [];
  for (const ref of refs) {
    const pos = Math.min(refOffsets.get(ref) ?? text.length, text.length);
    const before = text.slice(Math.max(0, pos - 32), pos);
    const after = text.slice(pos, pos + 32);
    const btn = ref.querySelector('button[aria-controls]');
    const noteId = btn?.getAttribute('aria-controls');
    const note = noteId ? original.querySelector(`#${CSS.escape(noteId)}`) : ref.nextElementSibling;
    const refMarker = document.createComment('zx-ref-slot');
    ref.before(refMarker);
    let noteMarker = null;
    if (note && note.classList.contains('zx-note')) {
      noteMarker = document.createComment('zx-note-slot');
      note.before(noteMarker);
    }
    pairs.push({
      ref,
      note: noteMarker ? note : null,
      refMarker,
      noteMarker,
      before,
      after,
      badge: null
    });
  }
  return pairs;
}

function clearUnplacedBadge(pair) {
  delete pair.ref.dataset.zxUnplaced;
  if (pair.badge) {
    pair.badge.remove();
    pair.badge = null;
  }
}

function attachMarginNotes(pairs, target, isBlock = false) {
  let minOffset = 0;
  for (const pair of pairs) {
    clearUnplacedBadge(pair);
    const index = buildNoteTextIndex(target);
    const hit = findNoteOffset(index.text, pair.before, pair.after, minOffset);
    const payload = pair.note ? [pair.ref, pair.note] : [pair.ref];
    if (hit >= 0) {
      insertNodesAtOffset(target, index, hit, payload);
      minOffset = hit;
    } else {
      pair.ref.dataset.zxUnplaced = '1';
      pair.badge = h(
        'span.zx-note-unplaced',
        { title: '改写后原旁注锚点已变化，可切回作者原文核对原位置' },
        '（原位置待定位）'
      );
      let host = target;
      if (isBlock) {
        host = target.lastElementChild?.localName === 'p' ? target.lastElementChild : target.appendChild(h('p'));
      }
      host.append(pair.ref, pair.badge);
      if (pair.note) host.append(pair.note);
    }
  }
}

function returnMarginNotes(pairs) {
  for (const pair of pairs) {
    clearUnplacedBadge(pair);
    if (pair.refMarker.parentNode) pair.refMarker.after(pair.ref);
    if (pair.note && pair.noteMarker?.parentNode) pair.noteMarker.after(pair.note);
  }
}

function removeNoteMarkers(pairs) {
  for (const pair of pairs) {
    pair.refMarker.remove();
    pair.noteMarker?.remove();
  }
}

export function createRevisionLayer(file, groups, signal, onChange) {
  const displayed = new Map();
  const find = (row) => (annotationLesson(row.file) === file ? matchAnnotationTarget(groups, row.anchor) : undefined);
  let rows = [];
  let requested = 0;
  let markFirstDone;
  const firstRefresh = new Promise((resolve) => {
    markFirstDone = resolve;
  });
  signal.addEventListener('abort', () => markFirstDone(), { once: true });
  let lastRefresh = firstRefresh;

  function renderRevisionContent(markdown) {
    if (ZHIXU.noteEditor.revision) return ZHIXU.noteEditor.revision(markdown);
    const inline = ZHIXU.noteEditor.paragraph(markdown);
    return inline ? { mode: 'inline', content: inline } : null;
  }

  function showOriginalNode(target) {
    const item = displayed.get(target);
    if (!item) return;
    returnMarginNotes(item.notes);
    item.original.hidden = false;
    item.changed.hidden = true;
    if (item.blockChanged) item.blockChanged.hidden = true;
    target.element.removeAttribute('data-zx-revised-blocks');
  }

  function showChangedNode(target) {
    const item = displayed.get(target);
    if (!item || !item.hasContent) return;
    item.original.hidden = true;
    if (item.mode === 'blocks' && item.blockChanged) {
      item.changed.hidden = true;
      item.blockChanged.hidden = false;
      if (item.siblingBlock) target.element.dataset.zxRevisedBlocks = '';
      attachMarginNotes(item.notes, item.blockChanged, true);
      const currentTheme = root.dataset.theme ?? '';
      if (item.themed !== currentTheme && item.blockChanged.querySelector('.zx-note-diagram')) {
        item.themed = currentTheme;
        ZHIXU.noteEditor?.retheme(item.blockChanged);
      }
    } else {
      if (item.blockChanged) item.blockChanged.hidden = true;
      target.element.removeAttribute('data-zx-revised-blocks');
      item.changed.hidden = false;
      attachMarginNotes(item.notes, item.changed, false);
    }
  }

  function ensureBlockHost(target, item) {
    if (item.blockChanged) return item.blockChanged;
    const block = h('div.zx-revision-content.zx-revision-blocks', { hidden: true });
    // HTML5 forbids block descendants inside <p> or <span> and <div> directly inside <ul>/<ol>.
    if (item.siblingBlock) target.element.after(block);
    else if (item.host.localName === 'li') item.changed.after(block);
    else item.host.closest('.zx-task')?.after(block);
    item.blockChanged = block;
    return block;
  }

  function ensureShell(target) {
    let item = displayed.get(target);
    if (item) return item;
    const host = target.element.querySelector(':scope > .zx-task > .zx-task-text') ?? target.element;
    const tag = host.localName === 'li' ? 'div' : 'span';
    const siblingBlock = target.element.localName !== 'li';
    const original = h(`${tag}.zx-revision-original`);
    const changed = h('span.zx-revision-content', { hidden: true });
    const preserved = new Set();
    const childList = [...host.childNodes];
    for (const node of childList) {
      if (!(node instanceof Element)) continue;
      if (node.matches('.zx-paragraph-action, .zx-note-marker')) preserved.add(node);
      if (host.localName === 'li' && node.matches(BLOCK_MEDIA_SELECTOR)) preserved.add(node);
    }
    const inlineNodes = [];
    for (const node of childList) {
      if (preserved.has(node)) {
        if (node instanceof Element && node.matches(BLOCK_MEDIA_SELECTOR)) break;
        continue;
      }
      inlineNodes.push(node);
    }
    const firstBlock = childList.find(
      (node) => node instanceof Element && host.localName === 'li' && node.matches(BLOCK_MEDIA_SELECTOR)
    );
    original.append(...inlineNodes);
    const handle = [...host.children].find((node) => node.classList.contains('zx-paragraph-action'));
    if (handle) handle.after(original, changed);
    else if (firstBlock) firstBlock.before(original, changed);
    else host.prepend(original, changed);
    item = {
      host,
      original,
      changed,
      blockChanged: null,
      siblingBlock,
      mode: 'inline',
      notes: collectMarginNotes(original),
      hasContent: false,
      rev: null,
      state: null
    };
    displayed.set(target, item);
    return item;
  }

  function paint(target, row, state) {
    const existing = displayed.get(target);
    if (!existing && !row) return;
    if (!row) {
      returnMarginNotes(existing.notes);
      removeNoteMarkers(existing.notes);
      existing.original.replaceWith(...existing.original.childNodes);
      existing.changed.remove();
      existing.blockChanged?.remove();
      target.element.removeAttribute('data-zx-revised');
      target.element.removeAttribute('data-zx-revised-blocks');
      target.element.removeAttribute('data-zx-revision-state');
      displayed.delete(target);
      return;
    }
    const item = ensureShell(target);
    if (item.rev !== row.rev) {
      returnMarginNotes(item.notes);
      const rendered = renderRevisionContent(row.markdown);
      if (rendered?.mode === 'blocks') {
        const blockHost = ensureBlockHost(target, item);
        item.changed.replaceChildren();
        blockHost.replaceChildren(rendered.content);
        routeRevisionLinks(blockHost);
        restoreInlineSemantics(item.original, blockHost);
        item.mode = 'blocks';
        item.themed = root.dataset.theme ?? '';
        item.hasContent = true;
      } else if (rendered?.content) {
        item.blockChanged?.replaceChildren();
        item.changed.replaceChildren(rendered.content);
        routeRevisionLinks(item.changed);
        restoreInlineSemantics(item.original, item.changed);
        item.mode = 'inline';
        item.hasContent = true;
      } else {
        item.changed.replaceChildren();
        item.blockChanged?.replaceChildren();
        item.hasContent = false;
      }
      item.rev = row.rev;
    }
    item.state = state;
    if (state === 'applied' && item.hasContent) {
      showChangedNode(target);
      target.element.dataset.zxRevised = '';
      target.element.removeAttribute('data-zx-revision-state');
    } else {
      showOriginalNode(target);
      target.element.removeAttribute('data-zx-revised');
      if (state === 'stale' || state === 'unverified') target.element.dataset.zxRevisionState = state;
      else target.element.removeAttribute('data-zx-revision-state');
    }
  }

  async function doRefresh() {
    const turn = ++requested;
    try {
      const all = await listReaderRevisions();
      if (signal.aborted || requested !== turn) return;
      rows = all;
      const matched = new Map();
      for (const row of all) {
        const target = find(row);
        if (target && !matched.has(target)) matched.set(target, { row, state: classifyRevision(row, target) });
      }
      if (matched.size) await ZHIXU.need('noteEditor');
      if (signal.aborted || requested !== turn) return;
      for (const [target] of displayed) {
        if (!matched.has(target)) paint(target);
      }
      for (const [target, info] of matched) paint(target, info.row, info.state);
      onChange?.();
    } catch {
      // The author version stays readable when IndexedDB or the editor renderer is unavailable.
    } finally {
      if (requested === turn || signal.aborted) markFirstDone();
    }
  }

  function refresh() {
    lastRefresh = doRefresh();
    return lastRefresh;
  }

  function at(target, id) {
    if (id) return rows.find((row) => row.id === id && find(row) === target);
    return rows.find((row) => find(row) === target);
  }

  function stateAt(target, id) {
    const primary = at(target);
    const row = id ? at(target, id) : primary;
    if (!row) return null;
    if (primary && row.id !== primary.id) return 'conflict';
    return classifyRevision(row, target);
  }

  function entries() {
    const seenTargets = new Set();
    return rows
      .filter((row) => annotationLesson(row.file) === file || !lessonByFile(annotationLesson(row.file)))
      .map((row) => {
        const target = find(row);
        let state = classifyRevision(row, target);
        if (target) {
          if (seenTargets.has(target)) state = 'conflict';
          else seenTargets.add(target);
        }
        return { row, target, state };
      });
  }

  async function commit(target, match, base, markdown, { replaceSameTarget = false } = {}) {
    if (find({ ...target, file }) !== match) return { status: 'conflict' };
    await ZHIXU.need('noteEditor');
    if (!renderRevisionContent(markdown)) return { status: 'invalid' };
    return readerTransaction(revisionBucket, 'readwrite', revisionCourse, (current, store) => {
      const existing = current.find((row) => row.id === target.id);
      const others = current.filter((row) => row.id !== target.id && find(row) === match);
      if ((existing?.rev ?? null) !== base || (!replaceSameTarget && others.length)) {
        return { status: 'conflict' };
      }
      const removedIds = [];
      if (replaceSameTarget) {
        for (const other of others) {
          store.delete([course.id, other.id]);
          removedIds.push(other.id);
        }
      }
      const row = {
        course: course.id,
        id: target.id,
        file,
        anchor: match.anchor,
        markdown,
        baseSourceHash: match.sourceHash,
        hashVersion: 1,
        rev: annotationId()
      };
      store.put(row);
      return { status: 'saved', base: row.rev, removedIds };
    });
  }

  async function rebind(row, base, match) {
    await ZHIXU.need('noteEditor');
    return readerTransaction(revisionBucket, 'readwrite', revisionCourse, (current, store) => {
      const existing = current.find((item) => item.id === row.id);
      if (!existing || existing.rev !== base || current.some((item) => item.id !== row.id && find(item) === match)) {
        return { status: 'conflict' };
      }
      const updated = {
        course: course.id,
        id: row.id,
        file,
        anchor: match.anchor,
        markdown: existing.markdown,
        baseSourceHash: match.sourceHash,
        hashVersion: 1,
        rev: annotationId()
      };
      store.put(updated);
      return { status: 'saved', base: updated.rev };
    });
  }

  function reset(target, base) {
    return readerTransaction(
      revisionBucket,
      'readwrite',
      (store) => store.get([course.id, target.id]),
      (row, store) => {
        if (!row || row.rev !== base) return false;
        store.delete([course.id, target.id]);
        return true;
      }
    );
  }

  function toggleOriginal(target) {
    const item = displayed.get(target);
    if (!item || !item.hasContent) return;
    if (item.original.hidden) showOriginalNode(target);
    else showChangedNode(target);
  }

  function showOriginalForElement(element) {
    for (const [target, item] of displayed) {
      if (
        target.element === element ||
        target.element.contains(element) ||
        (item.blockChanged && (item.blockChanged === element || item.blockChanged.contains(element)))
      ) {
        if (item.original.hidden) showOriginalNode(target);
        return target;
      }
    }
    return undefined;
  }

  const themeObserver = new MutationObserver(() => {
    const currentTheme = root.dataset.theme ?? '';
    for (const item of displayed.values()) {
      if (item.blockChanged && !item.blockChanged.hidden && item.blockChanged.querySelector('.zx-note-diagram')) {
        item.themed = currentTheme;
        ZHIXU.noteEditor?.retheme(item.blockChanged);
      }
    }
  });
  themeObserver.observe(root, { attributeFilter: ['data-theme'] });
  signal.addEventListener('abort', () => themeObserver.disconnect(), { once: true });

  addEventListener('focus', refresh, { signal });
  return {
    refresh,
    settled: () => lastRefresh,
    at,
    stateAt,
    entries,
    commit,
    rebind,
    reset,
    toggleOriginal,
    showOriginalForElement,
    originalVisible: (target) => !displayed.get(target)?.original.hidden
  };
}
