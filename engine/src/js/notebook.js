/* Reader notes. The active composer is reused for every target in the notebook. */
import { $, download, h, root, wideScreen, icon } from './dom.js';
import { course, lessonByFile, page } from './course.js';
import { guardPanel, panel, show } from './dialogs.js';
import { onClear, pageSignal } from './boot.js';
import { onRemoteChange, record, saveLectureNote, setPref } from './store.js';
import { createNoteComposer, noteButton, noteTheme } from './note-composer.js';
import { dropNoteDraft, keepNoteDraft, recoverNote, recoveredNotes, sameNoteTarget } from './note-drafts.js';
import { createNoteSave } from './note-save.js';
import { createAnnotationReader, startAnnotationReader } from './annotation-reader.js';
import { createAnnotationTransfer } from './annotation-transfer.js';
import { annotationId, deleteAnnotation, readAnnotation, saveAnnotation } from './annotation-store.js';
import { annotationLesson, matchAnnotationTarget, revealAnnotationTarget } from './annotation-targets.js';
import { createAnnotationControls } from './annotation-controls.js';
import { installParagraphActions } from './paragraph-actions.js';
import { createRevisionLayer } from './reader-revisions.js';
import { exportNoteCollection } from './note-collection.js';

let notebook;
let noteLesson;

export function prepareNoteLesson(file, groups) {
  noteLesson = startAnnotationReader(file, groups, pageSignal(), (target) => {
    openFromParagraph(target, 'annotation', $('.zx-note-marker', target.element));
  });
  noteLesson.revisions = createRevisionLayer(file, groups, pageSignal(), () => {
    noteLesson?.onRevisionsChanged?.();
  });
  onClear(() => {
    noteLesson = undefined;
  });
}

export function notesReady() {
  if (!noteLesson) return;
  installParagraphActions($('main'), noteLesson.groups, openFromParagraph);
  void noteLesson.refresh();
  void noteLesson.revisions.refresh();
}

export function waitRevisionsSettled() {
  return noteLesson?.revisions ? noteLesson.revisions.settled() : Promise.resolve();
}

export function revealRevisionOriginal(element) {
  return noteLesson?.revisions?.showOriginalForElement(element);
}

export function notebookEditing() {
  return Boolean(notebook?.editing());
}

function openFromParagraph(target, mode, opener) {
  notebook ??= buildNotebook();
  notebook.openDirect(target, mode, opener);
}

export function noteReadingSection(section) {
  noteLesson?.reading(section);
}

export function toggleNotes() {
  if (page.home) return;
  notebook ??= buildNotebook();
  notebook.toggle();
}

/** System history has already changed the URL. Retain the last editor draft under its old target. */
export function rememberNotebook() {
  notebook?.remember();
}

export function beforeNoteRecordChange() {
  return notebook?.settle('replace') ?? true;
}

export function setupNoteNavigation() {
  ZHIXU.beforeNavigate = (next) => {
    if (notebook?.open()) void continueFromNotes(next);
    else next();
  };

  document.addEventListener(
    'click',
    (event) => {
      if (
        !notebook?.open() ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link = event.target.closest('a[href]');
      if (!link || link.target || link.hasAttribute('download')) return;
      const url = new URL(link.href);
      if (url.origin !== location.origin || url.protocol !== location.protocol) return;
      const folder = location.pathname.slice(0, location.pathname.lastIndexOf('/') + 1);
      const file = ZHIXU.packed
        ? url.pathname === location.pathname && url.hash.slice(1).split('/')[0]
        : url.pathname.startsWith(folder) && url.pathname.slice(folder.length);
      if (!file || file === page.file || (file !== 'index.html' && !lessonByFile(file))) return;
      event.preventDefault();
      void continueFromNotes(() => {
        location.href = link.href;
      });
    },
    true
  );
}

async function continueFromNotes(next) {
  const from = notebook;
  if ((await from.settle('navigate')) && from === notebook) next();
}

function singleExportSlug(note, mode) {
  const base = note.target.file.replace(/\.html$/, '');
  if (mode === 'lecture') return `${course.id}-${base}-整讲笔记.md`;
  const anchor = note.target.anchor;
  const loc = anchor
    ? anchor.kind === 'section'
      ? `${anchor.section}-节`
      : `${anchor.section}-p${anchor.index + 1}`
    : '';
  const suffix = mode === 'revision' ? '个人改写' : '段落批注';
  return `${course.id}-${base}${loc ? `-${loc}` : ''}-${suffix}.md`;
}

function buildNotebook() {
  const file = page.file;
  const lectureTarget = { type: 'lecture', file };
  const ctx = noteLesson;
  const signal = pageSignal();
  const status = h('span.zx-note-status', { role: 'status' });
  const adopt = noteButton('载入最新内容', { hidden: true });
  const fork = noteButton('另存新批注', { hidden: true });
  const confirmDraft = noteButton('确认保存草稿', { hidden: true });
  const discard = noteButton('放弃草稿', { hidden: true });
  const copy = noteButton('复制 Markdown');
  const currentExport = noteButton('导出本条');
  const lessonExport = noteButton('导出本讲笔记');
  const allExport = noteButton('导出全部笔记');
  const applyRevision = noteButton('应用改写', { hidden: true, class: 'zx-btn zx-btn--primary' });
  const resetRevision = noteButton('撤销改写', { hidden: true });
  const readOriginal = noteButton('查看原文', { hidden: true });
  const contextLine = h('p.zx-direct-context', { hidden: true });
  const listShortcut = noteButton('查看批注列表', { hidden: true });

  // Direct multi-annotation switcher + delete bar (R-04)
  const prevNote = noteButton('上一条', { 'aria-label': '上一条批注' });
  const pagerCount = h('span', null, '');
  const nextNote = noteButton('下一条', { 'aria-label': '下一条批注' });
  const addNoteBtn = noteButton('+ 新建');
  const deleteDirectBtn = noteButton('删除这条');
  const directPager = h(
    'div.zx-direct-pager',
    { hidden: true },
    prevNote,
    pagerCount,
    nextNote,
    addNoteBtn,
    deleteDirectBtn
  );

  // Stale / unverified revision migration banner (R-02b / C4)
  const revBannerText = h('span', null, '');
  const loadAuthorBtn = noteButton('载入作者原文');
  const revBanner = h('div.zx-revision-banner', { hidden: true, role: 'status' }, revBannerText, loadAuthorBtn);

  const footer = h(
    'div.zx-dialog-foot',
    null,
    status,
    h(
      'div',
      null,
      adopt,
      fork,
      confirmDraft,
      discard,
      listShortcut,
      readOriginal,
      resetRevision,
      copy,
      currentExport,
      lessonExport,
      allExport,
      applyRevision
    )
  );
  const lectureTab = noteButton('整讲', { 'aria-pressed': 'true' });
  const nodesTab = noteButton('段落批注', { 'aria-pressed': 'false' });
  const pref = ZHIXU.prefs().noteTheme;
  const syncEditorTheme = () => {
    ZHIXU.noteEditor?.retheme(el);
    composer.retheme();
  };
  const selectTheme = noteTheme(pref, (value) => {
    el.dataset.noteTheme = value;
    setPref('noteTheme', value);
    syncEditorTheme();
  });

  // Auto-retheme Mermaid & CM6 when page theme flips and notebook follows book theme (M-02).
  const pageThemeObserver = new MutationObserver(() => {
    if (el.dataset.noteTheme === 'book') syncEditorTheme();
  });
  pageThemeObserver.observe(root, { attributeFilter: ['data-theme'] });
  signal.addEventListener('abort', () => pageThemeObserver.disconnect(), { once: true });

  const readBoolPref = (key) => ZHIXU.prefs()[key] !== false;
  const syncEditorPrefs = () => {
    el.dataset.codeWrap = String(readBoolPref('noteCodeWrap'));
    el.dataset.codeNumbers = String(readBoolPref('noteCodeNumbers'));
    composer.syncPrefs();
  };
  const editorPrefs = {
    get: readBoolPref,
    set(key, value) {
      setPref(key, Boolean(value));
      syncEditorPrefs();
    }
  };

  const composer = createNoteComposer({
    change: (text) => saves.edit(text, composer.isComposing()),
    mismatch: (text) => saves.hold(text),
    flush: () => (view === 'revision' ? saves.remember() : saves.save()),
    save: () => {
      if (changing) return false;
      if (saves.get()?.blocked) {
        if (composer.mode() !== 'source') {
          composer.openSource();
          info('请先在 Markdown 源码中核对现稿，再按 Ctrl+S 或点击确认按钮。');
          return false;
        }
        composer.clearMismatch();
        saves.confirm();
        syncRevisionBanner();
        if (!saves.dirty() && (view !== 'revision' || !revisionNeedsConfirm())) {
          info('已确认，与已保存内容一致');
          return true;
        }
      }
      return view === 'revision' ? applyRevision.click() : saves.save();
    },
    message: info,
    editorPrefs,
    composition(active) {
      if (active) saves.pause();
      else {
        saves.schedule();
        fitNotebook();
      }
      syncUnloadGuard();
    }
  });
  function info(text) {
    status.textContent = text;
  }

  let clearedAnnotation = false;
  let revisionApplying = 0;

  async function commitAnnotation(target, base, markdown) {
    if (markdown.trim() === '') {
      if (base === null) return { status: 'saved', base: null };
      const removed = await deleteAnnotation(target.id, base);
      if (!removed) return { status: 'conflict' };
      clearedAnnotation = true;
      return { status: 'saved', base: null };
    }
    clearedAnnotation = false;
    return saveAnnotation(target, base, markdown);
  }

  function revisionNeedsConfirm() {
    if (view !== 'revision' || !targetAt) return false;
    const state = ctx.revisions.stateAt(targetAt, revisionId);
    return state === 'stale' || state === 'unverified' || state === 'conflict';
  }

  const saves = createNoteSave(
    (state) => {
      if (state === 'saved' && clearedAnnotation && view === 'annotation') {
        clearedAnnotation = false;
        status.textContent = '内容已清空，已移除该批注';
      } else if (!(state === 'saved' && view === 'revision' && revisionApplying)) {
        status.textContent =
          {
            saved: view === 'revision' ? '已应用改写' : '已保存',
            draft: view === 'revision' ? '改写待应用' : '尚未保存',
            paused:
              '检测到特殊转义位置失配，已暂停自动保存以保护已存内容；可继续编辑，请在 Markdown 源码中核对并确认后保存。',
            invalid: '请输入至少一段受支持的 Markdown 内容（不支持原始 HTML 或远程图片）。',
            conflict: '笔记在别处改过，这里的内容还没保存。可复制草稿或载入最新内容。',
            unavailable: '没有保存。可复制或导出草稿。'
          }[state] ?? '';
      }
      adopt.hidden = state !== 'conflict';
      fork.hidden = state !== 'conflict' || saves.get()?.target.type !== 'annotation';
      confirmDraft.hidden = state !== 'paused';
      confirmDraft.textContent = view === 'revision' ? '确认现稿' : '确认保存草稿';
      discard.hidden = state !== 'unavailable' && state !== 'invalid' && state !== 'paused';
      const revState = view === 'revision' && targetAt ? ctx.revisions.stateAt(targetAt, revisionId) : null;
      const needsConfirm = revisionNeedsConfirm();
      applyRevision.textContent = revState === 'conflict' ? '以此稿替换' : needsConfirm ? '确认并应用' : '应用改写';
      applyRevision.disabled =
        (!saves.dirty() && !needsConfirm) ||
        state === 'conflict' ||
        state === 'paused' ||
        revisionApplying > 0 ||
        Boolean(saves.get()?.targetChanged);
      syncDirectPager();
      syncUnloadGuard();
    },
    (saved, outcome, note) => {
      if (saved.type === 'annotation') void ctx.refresh().then(syncDirectPager);
      if (saved.type === 'revision') {
        for (const id of outcome?.removedIds ?? []) {
          dropNoteDraft(`revision:${file}:${id}`);
        }
        const idKey = `revision:${file}:${saved.id}`;
        if (note?.base && note.key !== idKey) {
          const oldKey = note.key;
          note.key = idKey;
          const hadDraft = Boolean(recoverNote(oldKey));
          dropNoteDraft(oldKey);
          if (hadDraft || saves.dirty(note)) keepNoteDraft(note);
        }
        if (saves.get() === note && note?.base) revisionId = saved.id;
        if (!revisionApplying) void ctx.revisions.refresh().then(syncRevisionBanner);
      }
    }
  );
  const reader = createAnnotationReader(ctx, {
    newNote(target) {
      showAnnotation({ id: annotationId(), file, anchor: target.anchor, markdown: '', rev: null }, target);
    },
    edit: showAnnotation,
    editRevision(target, row) {
      compact(target, $('.zx-paragraph-action', target.element));
      showRevision(target, false, row);
    },
    async rebindRevision(row, match) {
      if (!(await settle('replace')) || signal.aborted) return;
      try {
        const res = await ctx.revisions.rebind(row, row.rev, match);
        if (res.status !== 'saved') {
          info('目标段落已有改写或原改写已变动，未能重新定位');
          return;
        }
        await ctx.revisions.refresh();
        info('已重新定位个人改写');
      } catch {
        info('浏览器无法重新定位改写');
      }
    },
    async deleteRevision(row) {
      if (!confirm('删除这条个人改写？')) return;
      if (!(await settle('replace')) || signal.aborted) return;
      try {
        if (!(await ctx.revisions.reset(row, row.rev))) {
          info('改写在别处变动，请刷新后再删除');
          return;
        }
        dropNoteDraft(`revision:${annotationLesson(row.file)}:${row.id}`);
        await ctx.revisions.refresh();
        info('已删除个人改写');
      } catch {
        info('浏览器无法删除改写');
      }
    },
    jump,
    message: info
  });
  ctx.attach(reader);
  ctx.onRevisionsChanged = () => {
    reader.refresh();
    if (active && view === 'revision') syncRevisionBanner();
  };
  const isOrphanEntry = (row) => {
    const destination = annotationLesson(row.file);
    if (!lessonByFile(destination)) return true;
    return destination === file && !matchAnnotationTarget(ctx.groups, row.anchor);
  };
  const transfer = createAnnotationTransfer({
    message: info,
    ready: () => settle('replace'),
    exportCollection,
    countOrphans: (parsed) => ({
      annotations: parsed.annotations.filter(isOrphanEntry).length,
      revisions: parsed.revisions.filter(isOrphanEntry).length
    }),
    async refresh() {
      await Promise.all([ctx.refresh(), ctx.revisions.refresh(), reader.refreshArchived()]);
    },
    signal
  });
  const controls = createAnnotationControls(ctx, {
    current: saves.get,
    open: showAnnotation,
    jump,
    replace: (action) => switchView(action, 'replace'),
    back(target, settled = false) {
      if (settled) browse(target);
      else void switchView(() => browse(target));
    },
    info
  });
  const tabBar = h('div.zx-note-tabs', null, lectureTab, nodesTab, selectTheme);
  const el = panel(
    'zx-dialog.zx-dialog--sheet.zx-notebook',
    '本讲笔记',
    tabBar,
    contextLine,
    directPager,
    revBanner,
    controls.el,
    composer.el,
    reader.el,
    transfer.el,
    footer
  );
  const headerBar = $('.zx-dialog-head', el);
  const title = $('h2', headerBar);
  const expand = h(
    'button.zx-tool.zx-note-expand',
    { type: 'button', 'aria-label': '扩展编辑区', 'aria-pressed': 'false', title: '扩展编辑区' },
    icon('expand')
  );
  headerBar.lastElementChild.before(expand);
  function resizeNote(expanded) {
    el.classList.toggle('zx-note-expanded', expanded);
    expand.title = expanded ? '还原编辑区' : '扩展编辑区';
    expand.setAttribute('aria-pressed', String(expanded));
    if (el.open && wideScreen.matches && expanded !== el.matches(':modal')) {
      const focused = document.activeElement;
      el.close();
      showNotebook();
      if (el.contains(focused)) focused.focus({ preventScroll: true });
    }
    composer.retheme();
  }
  expand.addEventListener('click', () => resizeNote(!el.classList.contains('zx-note-expanded')));
  title.id = 'zx-notebook-title';
  el.setAttribute('aria-labelledby', title.id);
  el.dataset.noteTheme = selectTheme.value;
  el.dataset.codeWrap = String(readBoolPref('noteCodeWrap'));
  el.dataset.codeNumbers = String(readBoolPref('noteCodeNumbers'));
  addEventListener(
    'storage',
    (event) => {
      if (event.key === 'zhixu:prefs') syncEditorPrefs();
    },
    { signal }
  );
  $('main').append(h('div.zx-dock', null, el));

  let view = 'lecture';
  let targetAt;
  let revisionId = null;
  let active = false;
  let closing = false;
  let changing = false;
  let resizing = false;
  let direct;
  let directRequest = 0;
  let closedDirectly = false;

  function rowsForCurrentTarget() {
    if (!targetAt) return [];
    return ctx
      .entries()
      .filter((entry) => entry.target === targetAt)
      .map((entry) => entry.row);
  }

  function syncDirectPager() {
    const showBar = Boolean(direct && view === 'annotation' && targetAt);
    directPager.hidden = !showBar;
    if (!showBar) return;
    const rows = rowsForCurrentTarget();
    const note = saves.get();
    const idx = note ? rows.findIndex((row) => row.id === note.target.id) : -1;
    const total = rows.length;
    const multi = total > 1;
    prevNote.hidden = nextNote.hidden = !multi;
    if (idx >= 0) {
      pagerCount.textContent = `${idx + 1} / ${total}`;
      pagerCount.hidden = false;
    } else if (total > 0) {
      pagerCount.textContent = `已有 ${total} 条`;
      pagerCount.hidden = false;
    } else {
      pagerCount.hidden = true;
    }
    deleteDirectBtn.hidden = !note?.base;
  }

  function syncRevisionBanner() {
    if (view !== 'revision' || !targetAt) {
      revBanner.hidden = true;
      return;
    }
    const row = ctx.revisions.at(targetAt, revisionId);
    const state = row ? ctx.revisions.stateAt(targetAt, row.id) : null;
    if (state === 'stale') {
      revBannerText.textContent = '作者已更新此段（链接、公式或旁注等变化），当前默认显示作者原文。核对后可重新应用。';
      revBanner.dataset.state = 'stale';
      revBanner.hidden = false;
    } else if (state === 'unverified') {
      revBannerText.textContent = '旧版个人改写缺少语义指纹（待核对），当前默认显示作者原文。核对无误后可确认应用。';
      revBanner.dataset.state = 'unverified';
      revBanner.hidden = false;
    } else if (state === 'conflict') {
      revBannerText.textContent =
        '此段存在多条个人改写（同段冲突），当前打开的是备用稿。可核对、导出或删除，确认应用将替换当前生效稿。';
      revBanner.dataset.state = 'conflict';
      revBanner.hidden = false;
    } else {
      revBanner.hidden = true;
    }
    const needsConfirm = state === 'stale' || state === 'unverified' || state === 'conflict';
    applyRevision.textContent = state === 'conflict' ? '以此稿替换' : needsConfirm ? '确认并应用' : '应用改写';
    applyRevision.disabled =
      (!saves.dirty() && !needsConfirm) ||
      !adopt.hidden ||
      revisionApplying > 0 ||
      Boolean(saves.get()?.targetChanged) ||
      Boolean(saves.get()?.blocked);
    resetRevision.hidden = !row;
    readOriginal.hidden = !row || state === 'conflict';
    if (row && state !== 'conflict') {
      readOriginal.textContent = ctx.revisions.originalVisible(targetAt)
        ? needsConfirm
          ? '预览旧改写'
          : '查看改写'
        : '查看原文';
    }
  }

  function compact(target, opener) {
    direct?.target?.element?.classList.remove('zx-paragraph-active');
    if (target) {
      if (!direct) {
        direct = { returnFocus: opener, previousScroll: scrollY, target };
      } else {
        direct.target = target;
        if (opener) direct.returnFocus = opener;
      }
      target.element.classList.add('zx-paragraph-active');
      el.classList.add('zx-note-direct');
      if (selectTheme.parentElement !== headerBar) title.after(selectTheme);
      const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h'));
      const box = target.element.getBoundingClientRect();
      el.style.setProperty('--note-direct-top', `${box.top}px`);
      if (!el.open && !wideScreen.matches && box.top > innerHeight * 0.35) {
        scrollBy(0, box.top - header - 16);
      }
      contextLine.textContent = target.anchor.quote;
    } else {
      directRequest += 1;
      el.classList.remove('zx-note-direct');
      el.style.removeProperty('--note-direct-top');
      if (selectTheme.parentElement !== tabBar) tabBar.append(selectTheme);
      direct = undefined;
    }
    contextLine.hidden = !target;
    listShortcut.hidden = !target;
  }

  function showView(next) {
    view = next;
    const editing = next === 'annotation' || next === 'revision';
    if (!editing) compact();
    title.textContent = direct
      ? next === 'revision'
        ? '编辑段落'
        : targetAt?.anchor.kind === 'section'
          ? '小节批注'
          : '段落批注'
      : '本讲笔记';
    lectureTab.setAttribute('aria-pressed', String(next === 'lecture'));
    nodesTab.setAttribute('aria-pressed', String(next !== 'lecture'));
    controls.el.hidden = next !== 'annotation';
    directPager.hidden = true;
    revBanner.hidden = true;
    transfer.el.hidden = next !== 'reader';
    copy.hidden = currentExport.hidden = next === 'reader';
    allExport.hidden = lessonExport.hidden = Boolean(direct) || next !== 'lecture';
    applyRevision.hidden = next !== 'revision';
    resetRevision.hidden = readOriginal.hidden = true;
    if (next !== 'reader') {
      reader.hide();
      transfer.cancelPreview();
    }
  }

  function showLecture({ discard = false, focus = true, fresh = false } = {}) {
    showView('lecture');
    const markdown = record().notes[file] ?? '';
    const text = saves.select(
      `lecture:${file}`,
      lectureTarget,
      { base: markdown, markdown },
      (target, base, draft) => ({
        status: saveLectureNote(target.file, base, draft),
        base: draft
      }),
      discard
    );
    composer.start(text, fresh ? 'rich' : composer.mode(), focus, false, { blocked: Boolean(saves.get()?.blocked) });
  }

  function showAnnotation(row, match, { discard = false, fresh = true, draft } = {}) {
    reader.pause();
    targetAt = match;
    showView('annotation');
    const target = { type: 'annotation', id: row.id, file: row.file, anchor: row.anchor };
    const text = saves.select(
      `annotation:${row.id}`,
      target,
      { base: row.rev, markdown: row.markdown },
      commitAnnotation,
      discard
    );
    const editingTarget = saves.get().target;
    targetAt = editingTarget === target ? match : localTarget(editingTarget);
    controls.target(editingTarget, targetAt);
    if (draft !== undefined) saves.edit(draft, false);
    syncDirectPager();
    composer.start(draft ?? text, fresh ? 'rich' : composer.mode(), true, false, {
      blocked: Boolean(saves.get()?.blocked)
    });
  }

  function showRevision(match, discard = false, specificRow = null) {
    reader.pause();
    targetAt = match;
    const row = specificRow ?? ctx.revisions.at(match);
    revisionId = row?.id ?? null;
    showView('revision');
    const target = { type: 'revision', id: row?.id ?? annotationId(), file, anchor: match.anchor };
    const identity =
      row?.id ?? (match.anchor.block || `${match.anchor.section}:${match.anchor.index}:${match.anchor.quote}`);
    const draft = saves.select(
      `revision:${file}:${identity}`,
      target,
      { base: row?.rev ?? null, markdown: row?.markdown ?? match.source },
      (where, base, markdown) => ctx.revisions.commit(where, match, base, markdown),
      discard
    );
    if (saves.get().targetChanged) contextLine.textContent = saves.get().target.anchor.quote;
    syncRevisionBanner();
    composer.start(draft, 'rich', true, false, { blocked: Boolean(saves.get()?.blocked) });
  }

  function browse(target) {
    const id = view === 'annotation' ? saves.get()?.target.id : undefined;
    composer.stop();
    saves.reset();
    showView('reader');
    reader.activate(target, id);
    void Promise.all([ctx.refresh(), ctx.revisions.refresh(), reader.refreshArchived()]);
  }

  async function switchView(next, reason = 'close') {
    if (changing) return;
    changing = true;
    try {
      if (!(await settle(reason)) || !active || signal.aborted) return;
      composer.el.inert = true;
      await next();
    } finally {
      composer.el.inert = false;
      changing = false;
    }
  }

  async function settle(reason) {
    if (composer.isComposing()) {
      status.textContent = '请先完成当前输入';
      return false;
    }
    const save = view === 'revision' ? (saves.get()?.pending ?? true) : saves.save();
    const saved = typeof save === 'boolean' ? save : await save;
    if (composer.isComposing()) {
      info('请先完成当前输入');
      return false;
    }
    if (view === 'revision') {
      if (saves.remember() || reason === 'layout') return true;
      info('浏览器无法暂存改写。可先导出本条。');
      return false;
    }
    if (saved) {
      // A transaction can finish while a later edit is still waiting to be saved.
      if (saves.dirty()) return settle(reason);
      return true;
    }
    const held = saves.remember();
    if (reason === 'layout') return true;
    if (reason === 'close') return held;
    if (reason === 'navigate' && held) return confirm('笔记尚未保存，已在本标签页暂存。继续离开吗？');
    return false;
  }

  function remember() {
    if (!composer.isComposing() && view !== 'revision') saves.save();
    saves.remember();
  }

  const onBeforeUnload = (event) => {
    if (!composer.isComposing() && view !== 'revision' && saves.save() === true) return;
    const held = !composer.isComposing() && saves.remember();
    if (held && !saves.get()?.pending) return;
    event.preventDefault();
    event.returnValue = true;
  };
  function syncUnloadGuard() {
    if (active && (composer.isComposing() || saves.dirty() || Boolean(saves.get()?.pending))) {
      addEventListener('beforeunload', onBeforeUnload);
    } else {
      removeEventListener('beforeunload', onBeforeUnload);
    }
  }

  function close(afterClose) {
    if (closing || changing) return;
    closing = true;
    void settle('close').then((ok) => {
      closing = false;
      if (ok && el.isConnected) afterClose();
    });
  }

  function canDock() {
    return wideScreen.matches && !el.classList.contains('zx-note-expanded');
  }

  function showNotebook() {
    if (canDock()) el.show();
    else show(el);
  }

  function toggle() {
    if (el.open) {
      close(() => el.close());
      return;
    }
    showNotebook();
    if (!el.open) return;
    active = true;
    if (closedDirectly) {
      closedDirectly = false;
      showLecture({ fresh: true });
    } else if (view === 'reader') browse();
    else if (view === 'annotation') void resumeAnnotation();
    else if (view === 'revision' && targetAt) {
      compact(targetAt);
      showRevision(targetAt, false, revisionId ? ctx.revisions.at(targetAt, revisionId) : null);
    } else showLecture();
  }

  const localTarget = (row) =>
    annotationLesson(row.file) === file ? matchAnnotationTarget(ctx.groups, row.anchor) : undefined;

  async function resumeAnnotation() {
    const note = saves.get();
    if (!note) {
      browse();
      return;
    }
    try {
      const row = await readAnnotation(note.target.id);
      if (!active || signal.aborted || view !== 'annotation' || saves.get() !== note) return;
      if (row) showAnnotation(row, localTarget(row), { fresh: false });
      else if (note.markdown) showAnnotation({ ...note.target, markdown: '', rev: null }, targetAt, { fresh: false });
      else browse();
    } catch {
      if (active && !signal.aborted && view === 'annotation' && saves.get() === note) {
        showAnnotation({ ...note.target, markdown: note.baseline, rev: note.base }, targetAt, { fresh: false });
      }
    }
  }

  function stop() {
    if (!active) return;
    active = false;
    closedDirectly = Boolean(direct);
    saves.pause();
    reader.hide();
    composer.stop();
    resizeNote(false);
    if (direct && !signal.aborted) {
      if (direct.scrolled) scrollTo(0, direct.previousScroll);
      direct.returnFocus?.focus({ preventScroll: true });
    }
    compact();
    removeEventListener('beforeunload', onBeforeUnload);
  }

  guardPanel(el, close);
  el.addEventListener('close', () => {
    if (!el.open) stop();
  });
  // Layered Escape: dismiss only the innermost open popup/popover before closing the notebook (R-05).
  el.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || !el.open || event.isComposing || event.keyCode === 229 || composer.isComposing())
        return;
      if (event.defaultPrevented) {
        event.stopPropagation();
        if (!el.contains(document.activeElement)) composer.focus();
        queueMicrotask(() => {
          if (el.open && !el.contains(document.activeElement)) composer.focus();
        });
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (composer.dismissLayer()) return;
      if (transfer.el.open && !transfer.el.hidden) {
        transfer.el.open = false;
        $('summary', transfer.el).focus({ preventScroll: true });
        return;
      }
      const openLocate = el.querySelector('.zx-note-locate[open]');
      if (openLocate) {
        openLocate.open = false;
        openLocate.querySelector('summary')?.focus({ preventScroll: true });
        return;
      }
      if (reader.clearFilter()) return;
      if (el.classList.contains('zx-note-expanded')) {
        resizeNote(false);
        composer.focus();
        return;
      }
      close(() => el.close());
    },
    true
  );
  function fitNotebook() {
    if (!el.open || el.matches(':modal') !== canDock() || resizing || closing || composer.isComposing()) return;
    if (!canDock() && $('dialog:modal')) return;
    resizing = true;
    void settle('layout').then((ok) => {
      resizing = false;
      if (!ok || !el.open || !el.isConnected || closing || el.matches(':modal') !== canDock()) return;
      if (!canDock() && $('dialog:modal')) return;
      const focused = document.activeElement;
      el.close();
      showNotebook();
      if (el.contains(focused)) focused.focus({ preventScroll: true });
    });
  }
  wideScreen.addEventListener('change', fitNotebook, { signal });
  document.addEventListener('close', fitNotebook, { signal, capture: true });
  const viewport = window.visualViewport;
  if (viewport) {
    const fit = () => {
      if (!el.open && viewport.height === innerHeight) return;
      el.style.setProperty('--note-viewport', `${viewport.height}px`);
      el.style.setProperty('--note-keyboard', `${Math.max(0, innerHeight - viewport.height - viewport.offsetTop)}px`);
    };
    viewport.addEventListener('resize', fit, { signal });
    viewport.addEventListener('scroll', fit, { signal });
  }
  onClear(() => {
    stop();
    notebook = undefined;
  });

  // Direct switcher buttons (R-04)
  function stepDirectAnnotation(delta) {
    const rows = rowsForCurrentTarget();
    if (rows.length < 2 || !targetAt) return;
    const note = saves.get();
    const cur = rows.findIndex((row) => row.id === note?.target.id);
    const next = rows[(cur < 0 ? 0 : cur + delta + rows.length) % rows.length];
    void switchView(() => showAnnotation(next, targetAt));
  }
  prevNote.addEventListener('click', () => stepDirectAnnotation(-1));
  nextNote.addEventListener('click', () => stepDirectAnnotation(1));
  addNoteBtn.addEventListener('click', () => {
    if (!targetAt) return;
    void switchView(() =>
      showAnnotation({ id: annotationId(), file, anchor: targetAt.anchor, markdown: '', rev: null }, targetAt)
    );
  });
  deleteDirectBtn.addEventListener('click', () => {
    const note = saves.get();
    if (changing || closing || !note?.base || !confirm('删除这条批注？')) return;
    void switchView(async () => {
      try {
        if (note.base && !(await deleteAnnotation(note.target.id, note.base))) {
          info('批注已在别处变动，请重新打开后再删除');
          return;
        }
        dropNoteDraft(note.key);
        await ctx.refresh();
        if (!active || signal.aborted) return;
        const remaining = rowsForCurrentTarget();
        if (remaining.length) {
          showAnnotation(remaining[0], targetAt);
          info(
            saves.get()?.blocked
              ? '已删除批注；当前批注仍处于已暂停自动保存状态，请在 Markdown 源码中核对并确认后保存。'
              : '已删除批注'
          );
        } else {
          el.close();
        }
      } catch {
        info('浏览器无法删除批注');
      }
    }, 'replace');
  });

  loadAuthorBtn.addEventListener('click', () => {
    if (!targetAt || view !== 'revision' || changing || revisionApplying > 0 || saves.get()?.pending) return;
    if (saves.dirty() && !confirm('用作者最新原文覆盖编辑器里的当前文字？')) return;
    saves.confirm();
    saves.edit(targetAt.source, false);
    composer.start(targetAt.source, composer.mode(), true, false);
    syncRevisionBanner();
    info('已载入作者最新原文，修改后点击确认并应用');
  });

  adopt.addEventListener('click', async () => {
    if (composer.isComposing() || changing || closing || revisionApplying > 0 || saves.get()?.pending) {
      if (composer.isComposing()) info('请先完成当前输入');
      return;
    }
    if (view === 'lecture') {
      showLecture({ discard: true });
      return;
    }
    const note = saves.get();
    const initialMarkdown = note?.markdown;
    if (view === 'revision') {
      const match = targetAt;
      const curId = revisionId;
      await ctx.revisions.refresh();
      if (
        active &&
        match === targetAt &&
        view === 'revision' &&
        saves.get() === note &&
        note?.markdown === initialMarkdown &&
        !composer.isComposing()
      ) {
        dropNoteDraft(note.key);
        const row = curId ? ctx.revisions.at(match, curId) : null;
        showRevision(match, false, row);
      }
      return;
    }
    try {
      const row = await readAnnotation(note.target.id);
      if (
        !active ||
        signal.aborted ||
        saves.get() !== note ||
        note.markdown !== initialMarkdown ||
        composer.isComposing()
      ) {
        return;
      }
      dropNoteDraft(note.key);
      if (row) showAnnotation(row, localTarget(row), { discard: true });
      else browse();
    } catch {
      info('浏览器无法载入已保存的批注');
    }
  });
  fork.addEventListener('click', () => {
    const note = saves.get();
    if (composer.isComposing() || changing || !note) return;
    if (note.blocked) return info('请先在 Markdown 源码中核对并确认当前草稿');
    const row = { ...note.target, id: annotationId(), markdown: '', rev: null };
    showAnnotation(row, targetAt, { draft: note.markdown });
    saves.remember();
    dropNoteDraft(note.key);
  });
  confirmDraft.addEventListener('click', () => {
    if (composer.isComposing() || changing || !saves.get()?.blocked) return;
    if (composer.mode() !== 'source') {
      composer.openSource();
      info('请在 Markdown 源码中核对转义无误后，再次点击确认或按 Ctrl+S。');
      return;
    }
    composer.clearMismatch();
    saves.confirm();
    if (view === 'revision') {
      syncRevisionBanner();
      info(saves.dirty() || revisionNeedsConfirm() ? '已确认现稿，可点击应用改写生效。' : '已确认，与已保存内容一致');
    } else if (saves.dirty()) {
      void saves.save();
    } else {
      info('已确认，与已保存内容一致');
    }
  });
  discard.addEventListener('click', () => {
    if (
      composer.isComposing() ||
      changing ||
      closing ||
      revisionApplying > 0 ||
      saves.get()?.pending ||
      !confirm('放弃这条未保存的草稿？')
    ) {
      return;
    }
    if (view === 'lecture') showLecture({ discard: true });
    else if (view === 'revision') {
      const curKey = saves.get()?.key;
      const curRow = revisionId ? ctx.revisions.at(targetAt, revisionId) : null;
      if (curKey) dropNoteDraft(curKey);
      showRevision(targetAt, false, curRow);
    } else {
      dropNoteDraft(saves.get().key);
      browse(targetAt);
    }
  });
  lectureTab.addEventListener('click', () => {
    if (view !== 'lecture') void switchView(() => showLecture({ fresh: true }));
  });
  nodesTab.addEventListener('click', () => {
    if (view !== 'reader') void switchView(() => browse());
  });
  listShortcut.addEventListener('click', () => void switchView(() => browse(targetAt)));
  applyRevision.addEventListener('click', async () => {
    if (composer.isComposing()) return info('请先完成当前输入');
    const match = targetAt;
    const note = saves.get();
    if (!note || !match || changing || closing || revisionApplying > 0 || note.pending) return;
    if (note.blocked) {
      if (composer.mode() !== 'source') composer.openSource();
      return info('转义位置核对未通过，请先在 Markdown 源码中核对并确认现稿后再应用。');
    }
    const revState = ctx.revisions.stateAt(match, revisionId);
    const replacing = revState === 'conflict';
    const needsConfirm = replacing || revState === 'stale' || revState === 'unverified';
    if (!needsConfirm && !saves.dirty()) return;
    if (replacing) {
      if (!confirm('此段已有另一条个人改写，应用本稿会替换它（建议先导出备份）。继续？')) return;
      if (
        !active ||
        view !== 'revision' ||
        targetAt !== match ||
        changing ||
        closing ||
        revisionApplying > 0 ||
        saves.get() !== note ||
        note.pending ||
        note.blocked
      ) {
        return;
      }
    }
    revisionApplying += 1;
    let applied = false;
    applyRevision.disabled = true;
    try {
      const pending = saves.save(
        replacing
          ? {
              force: true,
              commit: (where, base, markdown) =>
                ctx.revisions.commit(where, match, base, markdown, { replaceSameTarget: true })
            }
          : needsConfirm
            ? { force: true }
            : undefined
      );
      syncUnloadGuard();
      applied = await pending;
      if (applied) await ctx.revisions.refresh();
    } finally {
      revisionApplying -= 1;
      if (active && view === 'revision' && targetAt === match) {
        syncRevisionBanner();
        if (applied && saves.get() === note) {
          const doneLabel = replacing ? '已替换当前个人改写' : '已应用改写';
          if (note.blocked) {
            info(
              `${doneLabel}；检测到特殊转义位置失配，已暂停自动保存以保护已存内容；可继续编辑，请在 Markdown 源码中核对并确认后保存。`
            );
          } else if (saves.dirty()) {
            info(`${doneLabel}；后续编辑尚未应用`);
          } else {
            info(doneLabel);
          }
          if (
            applyRevision.disabled &&
            (!el.contains(document.activeElement) || document.activeElement === applyRevision)
          ) {
            readOriginal.focus({ preventScroll: true });
          }
        }
      }
      syncUnloadGuard();
    }
  });
  readOriginal.addEventListener('click', () => {
    ctx.revisions.toggleOriginal(targetAt);
    syncRevisionBanner();
  });
  resetRevision.addEventListener('click', () => {
    if (composer.isComposing() || changing || closing || revisionApplying > 0 || !confirm('撤销这段个人改写？')) return;
    void switchView(async () => {
      const note = saves.get();
      try {
        if (!(await ctx.revisions.reset(note.target, note.base))) return info('改写在别处变动，请重新打开后再撤销。');
        dropNoteDraft(note.key);
        await ctx.revisions.refresh();
        if (!signal.aborted) showRevision(targetAt, false);
      } catch {
        info('浏览器无法撤销改写');
      }
    });
  });

  function jump(target) {
    if (!target) return;
    function revealOriginal() {
      ctx.revisions.showOriginalForElement(target.element);
      revealAnnotationTarget(target);
    }
    if (canDock()) revealOriginal();
    else
      close(() => {
        if (direct) direct.scrolled = false;
        el.close();
        revealOriginal();
      });
  }

  onRemoteChange(() => {
    const next = record().notes[file] ?? '';
    const note = saves.get();
    if (el.open && view === 'lecture' && note && !composer.isComposing() && !saves.dirty() && note.baseline !== next) {
      showLecture({ focus: false });
    }
  }, signal);

  function withMarkdown(action) {
    if (composer.isComposing()) {
      status.textContent = '请先完成当前输入';
      return;
    }
    action(saves.get()?.markdown ?? '');
  }

  copy.addEventListener('click', () =>
    withMarkdown(async (markdown) => {
      try {
        await navigator.clipboard.writeText(markdown);
        status.textContent = '已复制 Markdown';
      } catch {
        status.textContent = '浏览器无法复制。可导出本条 Markdown。';
      }
    })
  );
  currentExport.addEventListener('click', () =>
    withMarkdown((markdown) => {
      const note = saves.get();
      download(singleExportSlug(note, view), markdown, 'text/markdown');
    })
  );
  function exportCollection(scope) {
    withMarkdown(() => {
      saves.remember();
      void exportNoteCollection(scope, ctx, info);
    });
  }
  lessonExport.addEventListener('click', () => exportCollection(file));
  allExport.addEventListener('click', () => exportCollection());

  return {
    toggle,
    settle,
    remember,
    editing: () => el.open && composer.editing(),
    open: () => el.open,
    openDirect(target, mode, opener) {
      if (changing || closing) return;
      const request = ++directRequest;
      const select = async () => {
        if (mode === 'revision') await ctx.revisions.refresh();
        else await ctx.refresh();
        if (!active || signal.aborted || !el.open || request !== directRequest) return;
        if (mode === 'revision') {
          showRevision(target);
          return;
        }
        const rows = ctx.entries().filter((entry) => entry.target === target);
        const held = recoveredNotes().find(
          ({ target: draft }) => draft.type === 'annotation' && sameNoteTarget(draft, { file, anchor: target.anchor })
        );
        const row = rows.find((entry) => entry.row.id === held?.target.id)?.row ?? rows[0]?.row;
        showAnnotation(
          row ?? { id: held?.target.id ?? annotationId(), file, anchor: target.anchor, markdown: '', rev: null },
          target
        );
      };
      if (el.open) {
        void switchView(() => {
          compact(target, opener);
          return select();
        });
      } else {
        compact(target, opener);
        direct.scrolled = scrollY !== direct.previousScroll;
        showNotebook();
        if (!el.open) return;
        active = true;
        void select();
      }
    }
  };
}
