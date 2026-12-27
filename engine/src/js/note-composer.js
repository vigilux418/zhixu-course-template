import { h } from './dom.js';
import {
  computeSourceEdit,
  insertSourceCommand,
  insertionToolbar,
  isAllowedNoteLink,
  noteShortcut
} from './note-commands.js';

const INLINE_SAFE_COMMANDS = new Set([
  'bold',
  'italic',
  'strike',
  'inline-code',
  'inline-math',
  'link',
  'clear-format'
]);

export function noteButton(label, attrs = {}) {
  return h('button.zx-btn', { type: 'button', ...attrs }, label);
}

export function noteTheme(value, changed) {
  const select = h('select.zx-note-theme', { 'aria-label': '笔记主题' }, [
    h('option', { value: 'book' }, '跟随正文主题'),
    h('option', { value: 'latex' }, 'LaTeX 浅色'),
    h('option', { value: 'latex-dark' }, 'LaTeX Dark')
  ]);
  select.value = value || 'book';
  select.addEventListener('change', () => changed(select.value));
  return select;
}

export function createNoteComposer({ change, mismatch, message, composition, flush, save, editorPrefs }) {
  const richButton = noteButton('即时排版', { 'aria-pressed': 'true' });
  const sourceButton = noteButton('Markdown', { 'aria-pressed': 'false', title: '源码 · Ctrl+/' });
  const previewButton = noteButton('预览', { 'aria-pressed': 'false', title: '只读预览 · Ctrl+Alt+P' });
  const area = h('textarea.zx-notes', {
    'aria-label': '笔记 Markdown 源码',
    placeholder: '写下要点、疑问或推导。'
  });
  const cmHost = h('div.zx-note-cm', { hidden: true });
  const preview = h('div.zx-note-preview', { hidden: true, tabindex: '0', 'aria-label': '笔记预览' });
  const pending = h('p.zx-note-loading', { role: 'status', hidden: true }, '正在打开笔记…');
  const rich = h('div.zx-note-rich', { hidden: true });

  let source = '';
  let mode = 'rich';
  let editingMode = 'rich';
  const scrollPositions = { rich: 0, preview: 0 };
  const surface = h('div.zx-note-surface', null, area, cmHost, rich, preview, pending);
  const tabs = h(
    'div.zx-note-modes',
    { role: 'group', 'aria-label': '笔记显示模式' },
    richButton,
    sourceButton,
    previewButton
  );
  let active = false;
  let composingInput = false;
  let currentEditor;
  let currentSourceEditor;
  let editorWork = Promise.resolve();
  let renderSerial = 0;
  let needsFocus = false;
  let sourceCaret;
  let inlineOnly = false;
  let mismatchPaused = false;

  function focusActiveEditor() {
    if (mode === 'rich') currentEditor?.focus();
    else if (mode === 'source') {
      if (currentSourceEditor) currentSourceEditor.focus();
      else area.focus({ preventScroll: true });
    } else preview.focus({ preventScroll: true });
  }

  const inserts = insertionToolbar(
    runCommand,
    (address) => {
      if (!isAllowedNoteLink(address)) {
        message('请输入完整的网页、邮箱或课程内链接（如 #锚点、02-xxx.html#锚点）');
        return false;
      }
      return applyCommand('link', address);
    },
    focusActiveEditor,
    editorPrefs
  );
  const el = h(
    'div.zx-note-composer',
    null,
    h('div.zx-note-tools', null, tabs, inserts.choices),
    inserts.linkForm,
    h('div.zx-note-frame', null, surface)
  );

  let splitTimer;
  const splitObserver = new ResizeObserver(syncSplit);
  function followSource() {
    if (!surface.hasAttribute('data-split')) return;
    const code = cmHost.querySelector('.cm-scroller');
    if (!code) return;
    const extent = code.scrollHeight - code.clientHeight;
    if (extent > 0) preview.scrollTop = (code.scrollTop / extent) * (preview.scrollHeight - preview.clientHeight);
  }
  cmHost.addEventListener('scroll', followSource, true);

  // The same composer serves lesson notes, annotations and private revisions.
  function syncSplit() {
    const enabled = active && mode === 'source' && Boolean(currentSourceEditor) && surface.clientWidth >= 720;
    if (surface.hasAttribute('data-split') === enabled) return;
    surface.toggleAttribute('data-split', enabled);
    clearTimeout(splitTimer);
    if (enabled) refreshSplit();
    else if (mode !== 'preview') preview.hidden = true;
  }
  function refreshSplit() {
    if (!surface.hasAttribute('data-split') || composingInput) return;
    try {
      renderPreview();
      followSource();
    } catch {
      preview.replaceChildren(h('p.zx-preview-empty', null, '暂时无法预览，仍可继续编辑。'));
    }
  }
  function queueSplit() {
    if (!surface.hasAttribute('data-split') || composingInput) return;
    clearTimeout(splitTimer);
    splitTimer = setTimeout(refreshSplit, 140);
  }

  function controls() {
    richButton.setAttribute('aria-pressed', String(mode === 'rich'));
    sourceButton.setAttribute('aria-pressed', String(mode === 'source'));
    surface.dataset.mode = mode;
    inserts.choices.hidden = mode === 'preview';
    previewButton.setAttribute('aria-pressed', String(mode === 'preview'));
    syncSplit();
  }

  function paintTextareaFallback() {
    cmHost.hidden = true;
    area.value = source;
    area.hidden = false;
    if (sourceCaret !== undefined) {
      const position = source.slice(0, sourceCaret).replace(/\r\n?/g, '\n').length;
      area.setSelectionRange(position, position);
      sourceCaret = undefined;
    }
    if (needsFocus) area.focus({ preventScroll: true });
  }

  function paintSource(current) {
    if (ZHIXU.noteEditor?.mountSource) {
      area.hidden = true;
      cmHost.hidden = false;
      try {
        const cm = ZHIXU.noteEditor.mountSource(cmHost, source, {
          caret: sourceCaret,
          codeWrap: editorPrefs ? editorPrefs.get('noteCodeWrap') : true,
          codeNumbers: editorPrefs ? editorPrefs.get('noteCodeNumbers') : true,
          changed(next) {
            if (current() && currentSourceEditor === cm) changeText(next);
          }
        });
        sourceCaret = undefined;
        currentSourceEditor = cm;
        syncSplit();
        if (needsFocus) cm.focus();
        return;
      } catch {
        currentSourceEditor = undefined;
      }
    }
    paintTextareaFallback();
  }

  function paint() {
    const serial = ++renderSerial;
    const current = () => active && serial === renderSerial;
    clearTimeout(splitTimer);
    surface.removeAttribute('data-split');
    area.hidden = cmHost.hidden = rich.hidden = preview.hidden = pending.hidden = true;
    surface.scrollTop = 0;
    const oldEditor = currentEditor;
    const oldSource = currentSourceEditor;
    currentEditor = undefined;
    currentSourceEditor = undefined;
    controls();
    editorWork = editorWork
      .then(() => {
        oldSource?.destroy();
        return oldEditor?.destroy();
      })
      .then(async () => {
        if (!current()) return;
        if (mode === 'source') {
          if (!ZHIXU.noteEditor?.mountSource) {
            try {
              await ZHIXU.need('noteEditor');
            } catch {
              // Fall back cleanly to plain <textarea> when editor bundle fails to load.
            }
            if (!current()) return;
          }
          paintSource(current);
          return;
        }
        pending.hidden = false;
        await ZHIXU.need('noteEditor');
        if (!current()) return;
        pending.hidden = true;
        if (mode === 'preview') {
          renderPreview();
          if (needsFocus) preview.focus({ preventScroll: true });
          return;
        }

        rich.hidden = false;
        const editor = await ZHIXU.noteEditor.mount(rich, source, {
          inlineOnly,
          codeWrap: editorPrefs ? editorPrefs.get('noteCodeWrap') : true,
          openLink: () => inserts.openLink(),
          changed() {
            if (!current() || !currentEditor) return;
            const res = currentEditor.readSafe
              ? currentEditor.readSafe()
              : { ok: true, markdown: currentEditor.read() };
            if (!res.ok || mismatchPaused) {
              mismatchPaused = true;
              source = res.markdown;
              mismatch?.(res.markdown, res.ok ? 'awaiting-source-review' : res.reason);
              return;
            }
            changeText(res.markdown);
          },
          source(next, caret, holdAutosave = false) {
            if (!current()) return;
            sourceCaret = caret;
            if (holdAutosave || mismatchPaused) {
              mismatchPaused = true;
              source = next;
              mismatch?.(next, 'source-handoff');
              selectMode('source');
              return;
            }
            changeText(next);
            selectMode('source');
            message('已在 Markdown 源码中保留原文');
          },
          message
        });
        if (!current()) {
          await editor?.destroy();
          return;
        }
        if (!editor) {
          mode = 'source';
          controls();
          rich.hidden = true;
          paintSource(current);
          message(
            mismatchPaused
              ? '已保留当前草稿并暂停自动保存，请在 Markdown 源码中核对并确认后保存。'
              : '该笔记含有需在 Markdown 源码中编辑的内容'
          );
          return;
        }
        currentEditor = editor;
        if (needsFocus) editor.focus();
        surface.scrollTop = scrollPositions.rich;
      })
      .catch(() => {
        if (!current()) return;
        mode = 'source';
        controls();
        pending.hidden = rich.hidden = true;
        paintTextareaFallback();
        message(
          mismatchPaused
            ? '已保留当前草稿并暂停自动保存，请在 Markdown 源码中核对并确认后保存。'
            : '即时排版无法打开，仍可编辑 Markdown'
        );
      });
  }

  function changeText(text) {
    if (source === text) return;
    source = text;
    queueSplit();
    if (mismatchPaused) {
      mismatch?.(text, 'source-edit-pending-confirm');
      return;
    }
    change(text);
  }

  function renderPreview() {
    if (!source.trim()) preview.replaceChildren(h('p.zx-preview-empty', null, '写下内容后，就能在这里看到排版。'));
    else ZHIXU.noteEditor.preview(preview, source);
    preview.hidden = false;
    surface.scrollTop = scrollPositions.preview;
  }

  function switchPreview(next) {
    if (next === 'preview' && (currentEditor || currentSourceEditor)) {
      try {
        renderPreview();
      } catch {
        preview.hidden = true;
        message('预览失败，原文已保留。');
        return true;
      }
      rich.hidden = cmHost.hidden = true;
      mode = next;
      controls();
      surface.scrollTop = scrollPositions.preview;
      focusActiveEditor();
      return true;
    }
    if (mode === 'preview' && next === editingMode && (currentEditor || currentSourceEditor)) {
      mode = next;
      preview.hidden = true;
      rich.hidden = mode !== 'rich';
      cmHost.hidden = mode !== 'source';
      controls();
      currentSourceEditor?.retheme();
      focusActiveEditor();
      surface.scrollTop = mode === 'rich' ? scrollPositions.rich : 0;
      return true;
    }
    return false;
  }

  function selectMode(next) {
    if (composingInput) {
      message('请先完成当前输入');
      return;
    }
    if (mode === next) {
      focusActiveEditor();
      return;
    }
    inserts.clear();
    if (!mismatchPaused) flush();
    if (mode !== 'source') scrollPositions[mode] = surface.scrollTop;
    if (mode !== 'preview') editingMode = mode;
    if (switchPreview(next)) return;
    mode = next;
    needsFocus = true;
    paint();
    if (mismatchPaused && next === 'source') {
      message('已保留当前草稿并暂停自动保存，核对并点击确认或按 Ctrl+S 后保存。');
    }
  }

  function start(text, preferredMode = mode, focus = false, singleParagraph = false, { blocked = false } = {}) {
    source = text;
    sourceCaret = undefined;
    mismatchPaused = Boolean(blocked);
    active = true;
    mode = preferredMode;
    editingMode = mode === 'preview' ? 'source' : mode;
    scrollPositions.rich = scrollPositions.preview = 0;
    needsFocus = focus;
    inlineOnly = singleParagraph;
    inserts.inlineOnly(singleParagraph);
    inserts.clear();
    el.hidden = false;
    splitObserver.observe(surface);
    paint();
  }

  function stop() {
    active = false;
    splitObserver.disconnect();
    el.hidden = true;
    composingInput = false;
    inserts.clear();
    paint();
  }

  function applyCommand(command, address) {
    if (mode === 'rich') return currentEditor?.act(command, address) ?? false;
    if (mode === 'source') {
      if (currentSourceEditor) {
        const { value, from, to } = currentSourceEditor.selection();
        const edit = computeSourceEdit(value, from, to, command, address);
        if (!edit) return false;
        currentSourceEditor.replace(edit);
        return true;
      }
      return insertSourceCommand(area, command, address);
    }
    return false;
  }

  function runCommand(command) {
    if (composingInput) return message('请先完成当前输入');
    if (command === 'preview') return selectMode(mode === 'preview' ? editingMode : 'preview');
    if (command === 'mode') return selectMode(mode === 'rich' ? 'source' : mode === 'preview' ? editingMode : 'rich');
    if (command === 'save') return save();
    if (mode === 'preview') return;
    if (command === 'link') return inserts.openLink();
    if (inlineOnly && !INLINE_SAFE_COMMANDS.has(command)) return message('段落改写支持行内格式');
    if (!applyCommand(command)) message('此处无法插入，请把光标移到正文');
  }

  function dismissLayer() {
    if (inserts.closeLink(true)) return true;
    if (inserts.closeChoices(true)) return true;
    if (mode === 'rich') {
      const visible = (node) =>
        node && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden';
      const slash = rich.querySelector('.milkdown-slash-menu[data-show="true"]');
      if (visible(slash)) {
        if (!currentEditor?.dismiss?.('slash')) slash.setAttribute('data-show', 'false');
        currentEditor?.focus();
        return true;
      }
      const list = rich.querySelector(
        '.milkdown-code-block .language-picker.show, .milkdown-code-block [role="listbox"]'
      );
      if (visible(list)) {
        const trigger = list.closest('.milkdown-code-block')?.querySelector('.language-button');
        if (trigger) {
          trigger.click();
          trigger.focus({ preventScroll: true });
        } else {
          list.classList.remove('show');
          currentEditor?.focus();
        }
        queueMicrotask(() => {
          if (!rich.contains(document.activeElement)) {
            if (trigger?.isConnected) trigger.focus({ preventScroll: true });
            else currentEditor?.focus();
          }
        });
        return true;
      }
      const latexEdit = rich.querySelector(
        '.milkdown-latex-inline-edit[data-show="true"], .milkdown-latex-inline-edit'
      );
      if (visible(latexEdit) && (latexEdit.dataset.show === 'true' || latexEdit.contains(document.activeElement))) {
        const cancelBtn = latexEdit.querySelector('.cancel-button, [data-action="cancel"]');
        if (cancelBtn) cancelBtn.click();
        else latexEdit.setAttribute('data-show', 'false');
        currentEditor?.focus();
        return true;
      }
      const linkEdit = rich.querySelector(
        '.milkdown-link-edit[data-show="true"], .milkdown-link-preview[data-show="true"]'
      );
      if (visible(linkEdit)) {
        linkEdit.setAttribute('data-show', 'false');
        currentEditor?.focus();
        return true;
      }
    }
    return false;
  }

  el.addEventListener(
    'keydown',
    (event) => {
      if (composingInput) return;
      const inLinkForm = inserts.linkForm.contains(event.target);
      if (inLinkForm || event.target.closest('.zx-note-rich input, .zx-note-rich textarea')) return;
      const inToolbar = Boolean(event.target.closest('.zx-note-tools'));
      const fromEditor =
        event.target === area ||
        cmHost.contains(event.target) ||
        rich.contains(event.target) ||
        preview.contains(event.target);
      if (!fromEditor && !inToolbar) return;
      const command = noteShortcut(event);
      if (preview.contains(event.target) && !['preview', 'mode', 'save'].includes(command)) return;
      if (!command) return;
      if (mode === 'preview' && !['mode', 'save', 'preview'].includes(command)) return;
      if (inToolbar && !['link', 'mode', 'save', 'preview'].includes(command)) return;
      // Rich mode's nested CodeMirror owns ordinary edits inside a fenced code block.
      if (
        mode === 'rich' &&
        event.target.closest('.zx-note-rich') &&
        event.target.closest('.cm-editor') &&
        !['mode', 'save', 'preview'].includes(command)
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      runCommand(command);
    },
    true
  );

  area.addEventListener('input', () => changeText(area.value));
  el.addEventListener(
    'compositionstart',
    () => {
      composingInput = true;
      composition(true);
    },
    true
  );
  el.addEventListener(
    'compositionend',
    () => {
      // The editor gets the final input event before the next task.
      const serial = renderSerial;
      setTimeout(() => {
        if (serial !== renderSerial) return;
        composingInput = false;
        composition(false);
        queueSplit();
      }, 0);
    },
    true
  );
  richButton.addEventListener('click', () => selectMode('rich'));
  sourceButton.addEventListener('click', () => selectMode('source'));
  previewButton.addEventListener('click', () => runCommand('preview'));

  return {
    el,
    start,
    stop,
    focus: focusActiveEditor,
    dismissLayer,
    openSource: () => selectMode('source'),
    clearMismatch() {
      mismatchPaused = false;
    },
    retheme: () => currentSourceEditor?.retheme?.(),
    syncPrefs() {
      inserts.syncPrefs();
      const next = {
        codeWrap: editorPrefs ? editorPrefs.get('noteCodeWrap') : true,
        codeNumbers: editorPrefs ? editorPrefs.get('noteCodeNumbers') : true
      };
      currentSourceEditor?.setPrefs?.(next);
      currentEditor?.setPrefs?.(next);
    },
    editing: () => active && mode !== 'preview',
    mode: () => mode,
    isComposing: () => composingInput
  };
}
