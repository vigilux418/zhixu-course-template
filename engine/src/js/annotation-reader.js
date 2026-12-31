import { h, icon, root, wideScreen } from './dom.js';
import { course, lessonByFile } from './course.js';
import { lessonAnnotations, listAnnotations } from './annotation-store.js';
import { annotationLesson, matchAnnotationTarget } from './annotation-targets.js';
import { noteButton } from './note-composer.js';
import { recoveredNotes } from './note-drafts.js';
import { wordsOf } from './matching.js';

export function startAnnotationReader(file, groups, signal, openMarker) {
  let revision = 0;
  let entries = [];
  let reader;
  let place;
  let unavailable = false;
  const marks = new Map();

  function renderMarkers() {
    const counts = new Map();
    for (const { target, row } of entries) {
      if (!target || target.anchor.kind === 'section') continue;
      if (!counts.has(target)) counts.set(target, []);
      counts.get(target).push(row);
    }
    for (const [target, mark] of marks) {
      if (!counts.has(target)) {
        mark.remove();
        marks.delete(target);
      }
    }
    for (const [target, rows] of counts) {
      if (!marks.has(target)) {
        const button = noteButton('', { class: 'zx-note-marker' });
        button.append(icon('note'));
        button.addEventListener('click', () => openMarker(target));
        target.element.append(button);
        marks.set(target, button);
      }
      const mark = marks.get(target);
      mark.setAttribute('aria-label', `阅读此段的 ${rows.length} 条批注`);
      mark.title = `${rows.length} 条批注`;
    }
  }

  async function refresh() {
    const serial = ++revision;
    const aliases = Object.keys(course.annotationAliases ?? {}).filter(
      (name) => name !== file && annotationLesson(name) === file
    );
    try {
      const rows = (await Promise.all([file, ...aliases].map(lessonAnnotations))).flat();
      if (signal.aborted || serial !== revision) return;
      if (
        !unavailable &&
        rows.length === entries.length &&
        rows.every((row, index) => row.rev === entries[index].row.rev)
      )
        return;
      unavailable = false;
      entries = rows.map((row) => ({ row, target: matchAnnotationTarget(groups, row.anchor) }));
    } catch {
      if (signal.aborted || serial !== revision) return;
      unavailable = true;
    }
    renderMarkers();
    reader?.refresh();
  }

  addEventListener('focus', refresh, { signal });
  return {
    file,
    groups,
    signal,
    refresh,
    attach(view) {
      reader = view;
    },
    reading(section) {
      place = section;
      reader?.queue();
    },
    place: () => place,
    entries: () => entries,
    unavailable: () => unavailable
  };
}

const shortQuote = (quote) => (quote.length > 64 ? `${quote.slice(0, 64)}…` : quote);

const REVISION_STATE_LABEL = {
  applied: '已应用',
  stale: '原文已更新',
  unverified: '待核对',
  conflict: '同段冲突',
  orphan: '待定位'
};

export function createAnnotationReader(
  ctx,
  { newNote, edit, editRevision, rebindRevision, deleteRevision, jump, message }
) {
  const follow = noteButton('跟随正文', { 'aria-pressed': 'true' });
  const sections = h(
    'select',
    { 'aria-label': '批注小节' },
    h('option', { value: '' }, '选择小节'),
    ctx.groups.map((group) => h('option', { value: group.anchor.section }, group.title))
  );
  const sectionNote = noteButton('写本节批注');
  const blocks = h('select', { 'aria-label': '选择段落' });
  const blockNote = noteButton('写段落批注');
  const browseLocations = h(
    'details.zx-note-locate',
    null,
    h('summary', null, '按位置浏览'),
    h('div.zx-note-targets', null, sections, sectionNote, blocks, blockNote)
  );
  const input = h('input', {
    type: 'search',
    'aria-label': '搜索批注、改写和原文',
    placeholder: '搜索批注、改写和原文',
    autocomplete: 'off'
  });
  const count = h('span', { role: 'status' });
  const filter = h('div.zx-note-filter', null, icon('search'), input, count);
  const targets = h('div.zx-note-targets', null, follow, browseLocations);
  const list = h('div.zx-note-list', { role: 'region', tabindex: '0', 'aria-label': '批注列表' });
  const empty = h('p.zx-note-context', { hidden: true }, '没有匹配的内容，试试其他关键词。');
  const el = h('div.zx-annotation-reader', { hidden: true }, filter, targets, list);
  const searchable = new Map();
  const revisionsTitle = h('p.zx-note-group-title');
  const current = new Map();
  let area;
  let selected;
  let following = true;
  let watching;
  let queued = 0;
  let drawings = 0;
  let archived = [];

  function chooseGroup(id) {
    if (area && area.anchor.section === id) return;
    area = ctx.groups.find((group) => group.anchor.section === id);
    sections.value = area?.anchor.section ?? '';
    blocks.replaceChildren(
      h('option', { value: '' }, '选择段落'),
      ...(area?.items ?? []).map(({ anchor }, index) =>
        h('option', { value: index }, `${index + 1}. ${shortQuote(anchor.quote)}`)
      )
    );
    sectionNote.disabled = !area;
    blocks.disabled = !area?.items.length;
    blockNote.disabled = true;
  }

  function align(entry) {
    if (selected === entry) return;
    selected?.removeAttribute('aria-current');
    selected = entry;
    if (!entry) return;
    entry.setAttribute('aria-current', 'true');
    const top = entry.getBoundingClientRect().top - list.getBoundingClientRect().top;
    list.scrollTop += top;
  }

  function followReading() {
    queued = 0;
    if (el.hidden || !following || !wideScreen.matches) return;
    chooseGroup(ctx.place()?.id || ctx.groups[0]?.anchor.section || '');
    const line = parseFloat(getComputedStyle(root).getPropertyValue('--header-h')) + 96;
    let nearest;
    let distance = Infinity;
    for (const [target, entry] of current) {
      if (target.anchor.section !== area?.anchor.section || target === area) continue;
      const bounds = target.element.getBoundingClientRect();
      if (!bounds.height || bounds.bottom < line || bounds.top > innerHeight) continue;
      const offset = Math.max(0, bounds.top - line);
      if (offset < distance) {
        distance = offset;
        nearest = entry;
      }
    }
    align(nearest ?? current.get(area));
  }

  function queue() {
    if (!queued && watching) queued = requestAnimationFrame(followReading);
  }

  function syncFollowing() {
    follow.hidden = !wideScreen.matches;
    follow.setAttribute('aria-pressed', String(following && wideScreen.matches));
    if (!el.hidden && following && wideScreen.matches && !watching) {
      watching = new AbortController();
      for (const event of ['scroll', 'resize'])
        addEventListener(event, queue, { passive: true, signal: watching.signal });
      queue();
    } else if ((el.hidden || !following || !wideScreen.matches) && watching) {
      watching.abort();
      watching = undefined;
      cancelAnimationFrame(queued);
      queued = 0;
    }
  }

  function pauseFollowing() {
    following = false;
    syncFollowing();
  }

  // Filter the rendered list in place. Rebuilding Markdown previews on every key loses scroll and focus.
  function applyFilter() {
    const words = wordsOf(input.value);
    let matched = 0;
    let revisions = 0;
    for (const [entry, text] of searchable) {
      entry.hidden = !words.every((word) => text.includes(word));
      if (entry.hidden) continue;
      matched++;
      if (entry.hasAttribute('data-revision')) revisions++;
    }
    filter.hidden = !searchable.size && !input.value;
    count.textContent = words.length ? `${matched} / ${searchable.size} 条` : `${matched} 条`;
    revisionsTitle.hidden = !revisions;
    revisionsTitle.textContent = `个人改写（${revisions}）`;
    empty.hidden = !words.length || matched > 0;
  }

  function clearFilter() {
    if (el.hidden || !input.value) return false;
    input.value = '';
    applyFilter();
    list.scrollTop = 0;
    return true;
  }
  input.addEventListener('input', () => {
    pauseFollowing();
    applyFilter();
    list.scrollTop = 0;
  });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' || event.isComposing || event.keyCode === 229) return;
    const first = list
      .querySelector('article:not([hidden])')
      ?.querySelector(':scope > button, .zx-note-actions > button:not([hidden])');
    if (first) {
      event.preventDefault();
      first.focus();
    }
  });
  follow.addEventListener('click', () => {
    following = !following;
    if (following) {
      clearFilter();
      align(undefined);
    }
    syncFollowing();
  });
  for (const event of ['wheel', 'touchmove', 'pointerdown', 'keydown']) {
    list.addEventListener(
      event,
      (input) => {
        if ((input.type === 'pointerdown' || input.type === 'keydown') && input.target.closest('[data-note-jump]'))
          return;
        pauseFollowing();
      },
      { passive: true }
    );
  }
  wideScreen.addEventListener('change', syncFollowing, { signal: ctx.signal });
  sections.addEventListener('change', () => {
    pauseFollowing();
    clearFilter();
    chooseGroup(sections.value);
    align(current.get(area) ?? area?.items.map((item) => current.get(item)).find(Boolean));
  });
  blocks.addEventListener('change', () => {
    pauseFollowing();
    blockNote.disabled = blocks.value === '';
  });
  sectionNote.addEventListener('click', () => newNote(area));
  blockNote.addEventListener('click', () => newNote(area.items[Number(blocks.value)]));

  function refresh() {
    if (el.hidden) return;
    const draw = ++drawings;
    const rows = [...ctx.entries(), ...archived];
    const position = (target) =>
      target
        ? ctx.groups.findIndex(({ anchor }) => anchor.section === target.anchor.section) * (listBlockCount + 1) +
          (target.anchor.kind === 'section' ? 0 : target.anchor.index + 1)
        : Infinity;
    const listBlockCount = ctx.groups.reduce((max, group) => Math.max(max, group.items.length), 0);
    const ordered = [...rows].sort((a, b) => position(a.target) - position(b.target));
    current.clear();
    searchable.clear();
    const children = [];
    const previews = [];
    function add(entry, row) {
      children.push(entry);
      searchable.set(entry, `${row.anchor.quote}\n${row.markdown}`.toLowerCase());
    }
    for (const { row, target } of ordered) {
      const label =
        target?.anchor.kind === 'section'
          ? `本节 · ${target.title}`
          : target
            ? shortQuote(target.anchor.quote)
            : `待重新定位 · ${row.file === ctx.file ? '' : `${row.file} · `}${shortQuote(row.anchor.quote)}`;
      const entry = h('article.zx-note-entry', { 'data-annotation': row.id }, h('p.zx-note-context', null, label));
      const text = h('div.zx-note-preview', null, row.markdown);
      const open = noteButton('编辑批注');
      open.addEventListener('click', () => edit(row, target));
      const locate = noteButton('跳到原文', { hidden: !target, 'data-note-jump': '' });
      locate.addEventListener('click', () => jump(target));
      entry.append(text, h('div.zx-note-actions', null, open, locate));
      add(entry, row);
      previews.push({ text, markdown: row.markdown });
      if (target && !current.has(target)) current.set(target, entry);
    }
    for (const draft of recoveredNotes()) {
      const destination = annotationLesson(draft.target.file);
      if (
        draft.target.type !== 'annotation' ||
        (destination !== ctx.file && lessonByFile(destination)) ||
        rows.some(({ row }) => row.id === draft.target.id)
      )
        continue;
      const row = { ...draft.target, markdown: '', rev: null };
      const entry = h(
        'article.zx-note-entry',
        null,
        h('p.zx-note-context', null, `批注草稿 · ${shortQuote(row.anchor.quote)}`)
      );
      const resume = noteButton('继续编辑');
      resume.addEventListener('click', () =>
        edit(row, destination === ctx.file ? matchAnnotationTarget(ctx.groups, row.anchor) : undefined)
      );
      entry.append(resume);
      add(entry, { ...row, markdown: draft.markdown });
    }
    const revisionItems = ctx.revisions?.entries() ?? [];
    if (revisionItems.length) {
      const candidates = ctx.groups.flatMap((section) => section.items);
      children.push(revisionsTitle);
      for (const { row, target, state } of revisionItems) {
        const badge = REVISION_STATE_LABEL[state] ?? state;
        const prefix = target
          ? `第 ${target.anchor.index + 1} 段 · `
          : `${row.file === ctx.file ? '' : `${row.file} · `}`;
        const label = `${badge} · ${prefix}${shortQuote(target?.anchor.quote ?? row.anchor.quote)}`;
        const entry = h(
          'article.zx-note-entry',
          { 'data-revision': row.id, 'data-revision-state': state },
          h(
            'p.zx-note-context',
            null,
            h('span.zx-note-badge', { 'data-state': state }, badge),
            ` ${prefix}${shortQuote(target?.anchor.quote ?? row.anchor.quote)}`
          )
        );
        const text = h('div.zx-note-preview', null, row.markdown);
        const actions = h('div.zx-note-actions');
        if (target) {
          const openRev = noteButton(state === 'applied' ? '编辑改写' : '核对改写');
          openRev.addEventListener('click', () => editRevision(target, row));
          const locate = noteButton('跳到原文', { 'data-note-jump': '' });
          locate.addEventListener('click', () => jump(target));
          actions.append(openRev, locate);
        } else if (candidates.length && rebindRevision) {
          const choose = h(
            'select',
            { 'aria-label': `重新定位改写：${label}`, hidden: true },
            h('option', { value: '' }, '选择目标段落'),
            candidates.map((item, idx) =>
              h('option', { value: idx }, `第 ${item.anchor.index + 1} 段 · ${shortQuote(item.anchor.quote)}`)
            )
          );
          const bindBtn = noteButton('绑定改写', { hidden: true, disabled: true });
          const toggleBind = noteButton('重新定位');
          toggleBind.addEventListener('click', () => {
            const next = !choose.hidden;
            choose.hidden = bindBtn.hidden = next;
            if (!next) choose.focus();
          });
          choose.addEventListener('change', () => {
            bindBtn.disabled = choose.value === '';
          });
          bindBtn.addEventListener('click', () => {
            const picked = candidates[Number(choose.value)];
            if (picked) void rebindRevision(row, picked);
          });
          actions.append(toggleBind, choose, bindBtn);
        }
        if (deleteRevision) {
          const del = noteButton('删除改写');
          del.addEventListener('click', () => void deleteRevision(row));
          actions.append(del);
        }
        entry.append(text, actions);
        add(entry, row);
        previews.push({ text, markdown: row.markdown });
      }
    }
    if (ctx.unavailable()) {
      children.unshift(h('p.zx-note-context', null, '浏览器当前无法访问批注存储，仍可写草稿并导出 Markdown。'));
    } else if (!children.length) {
      children.push(h('p.zx-note-context', null, '按位置浏览，或在正文的段落菜单中写批注。'));
    }
    const top = list.scrollTop;
    const selectedId = selected?.dataset.annotation;
    list.replaceChildren(...children, empty);
    applyFilter();
    list.scrollTop = top;
    selected = children.find((entry) => selectedId && entry.dataset.annotation === selectedId);
    selected?.setAttribute('aria-current', 'true');
    if (previews.length) {
      ZHIXU.need('noteEditor')
        .then(() => {
          if (draw !== drawings || ctx.signal.aborted || el.hidden) return;
          for (const { text, markdown } of previews) ZHIXU.noteEditor.preview(text, markdown);
          queue();
        })
        .catch(() => message('预览加载失败，可阅读 Markdown 原文。'));
    }
    if (watching) queue();
  }

  function showReader(target, id) {
    el.hidden = false;
    browseLocations.open = false;
    const section = target?.anchor.section ?? ctx.place()?.id ?? ctx.groups[0]?.anchor.section ?? '';
    if (target) pauseFollowing();
    if (!area || target || following) chooseGroup(section);
    refresh();
    const edited = id && [...searchable.keys()].find((entry) => entry.dataset.annotation === id);
    if (edited?.hidden || (target && !edited)) clearFilter();
    if (target || edited) {
      selected?.removeAttribute('aria-current');
      selected = undefined;
      align(edited ?? current.get(target));
      list.focus({ preventScroll: true });
    }
    if (!searchable.size && !ctx.unavailable()) browseLocations.open = true;
    syncFollowing();
  }

  function hideReader() {
    el.hidden = true;
    syncFollowing();
  }

  async function refreshArchived() {
    let rows;
    try {
      rows = (await listAnnotations())
        .filter(({ file }) => !lessonByFile(annotationLesson(file)))
        .map((row) => ({ row }));
    } catch {
      rows = [];
    }
    if (
      ctx.signal.aborted ||
      (rows.length === archived.length && rows.every(({ row }, index) => row.rev === archived[index].row.rev))
    )
      return;
    archived = rows;
    refresh();
  }

  ctx.signal.addEventListener('abort', hideReader, { once: true });
  return {
    el,
    activate: showReader,
    hide: hideReader,
    refresh,
    queue,
    pause: pauseFollowing,
    clearFilter,
    refreshArchived
  };
}
