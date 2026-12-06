import { h } from './dom.js';

/** 按本机 Typora 1.14.18 方向计算升降级后的标题级别（0 表示正文段落）。 */
function nextHeadingLevel(current, direction) {
  if (direction === 'heading-up') return current === 0 ? 6 : Math.max(1, current - 1);
  return current === 0 || current === 6 ? 0 : current + 1;
}

/** 允许网页、邮箱与课程内相对/锚点链接（与 noteEditor.linkAllowed 对齐）。 */
export function isAllowedNoteLink(address) {
  const raw = String(address ?? '').trim();
  if (!raw || /[\u0000-\u0020\u007f<>]/.test(raw)) return false;
  return (
    /^(?:https?:\/\/|mailto:)/i.test(raw) ||
    /^(?:[a-z0-9][a-z0-9-]*\.html(?:#[a-z][a-z0-9-]*)?|#[a-z][a-z0-9-]*)$/.test(raw)
  );
}

export function noteShortcut(event) {
  if (event.isComposing || event.keyCode === 229) return undefined;
  const key = event.key.toLowerCase();
  const mod = event.ctrlKey || event.metaKey;
  if (event.altKey && event.shiftKey && !mod) {
    if (key === 't' || event.code === 'KeyT') return 'table';
    if (key === '5' || event.code === 'Digit5') return 'strike';
    if (key === 'm' || event.code === 'KeyM') return 'inline-math';
    return undefined;
  }
  if (!mod || event.altKey) return undefined;
  if (!event.shiftKey) {
    if (/^[0-6]$/.test(key)) return `heading-${key}`;
    if (event.code === 'Backslash' || key === '\\') return 'clear-format';
    return {
      '/': 'mode',
      k: 'link',
      t: 'table',
      b: 'bold',
      i: 'italic',
      s: 'save',
      '=': 'heading-up',
      '-': 'heading-down'
    }[key];
  }
  return (
    { k: 'code', m: 'math', q: 'quote', h: 'hr' }[key] ??
    { BracketLeft: 'ordered', BracketRight: 'unordered', Backquote: 'inline-code' }[event.code]
  );
}

const insertionCommands = [
  ['link', '链接', 'Ctrl+K', true],
  ['inline-math', '行内公式', 'Alt+Shift+M', true],
  ['strike', '删除线', 'Alt+Shift+5', true],
  ['clear-format', '清除格式', 'Ctrl+\\', true],
  ['table', '表格', 'Alt+Shift+T / Ctrl+T', false],
  ['code', '代码块', 'Ctrl+Shift+K', false],
  ['math', '公式块', 'Ctrl+Shift+M', false],
  ['hr', '分隔线', 'Ctrl+Shift+H', false],
  ['mermaid', 'Mermaid 图', '', false]
];

const prefToggles = [
  ['noteCodeWrap', '代码折行', '代码块与源码自动折行'],
  ['noteCodeNumbers', '代码行号', '显示代码与源码行号']
];

export function insertionToolbar(apply, insertLink, restoreFocus, editorPrefs = null) {
  const url = h('input', {
    'aria-label': '链接地址',
    type: 'text',
    required: true,
    placeholder: 'https://…、#锚点 或 02-xxx.html#锚点'
  });
  const cancel = h('button.zx-btn', { type: 'button' }, '取消');
  const linkForm = h(
    'form.zx-note-link-form',
    { hidden: true },
    url,
    h('button.zx-btn', { type: 'submit' }, '插入链接'),
    cancel
  );
  const prefButtons = editorPrefs
    ? prefToggles.map(([key, label, hint]) => {
        const button = h(
          'button.zx-btn',
          {
            type: 'button',
            'data-note-pref': key,
            'aria-pressed': String(editorPrefs.get(key)),
            title: hint
          },
          label
        );
        button.addEventListener('click', () => {
          const next = !editorPrefs.get(key);
          editorPrefs.set(key, next);
          button.setAttribute('aria-pressed', String(next));
        });
        return button;
      })
    : [];
  const summary = h('summary', null, '插入');
  const choices = h(
    'details.zx-note-insert',
    null,
    summary,
    h(
      'div',
      null,
      insertionCommands.map(([command, label, hint, inline]) => {
        const button = h(
          'button.zx-btn',
          {
            type: 'button',
            'data-note-command': command,
            'data-inline-safe': inline ? '1' : '0',
            title: hint || label
          },
          label
        );
        button.addEventListener('click', () => {
          choices.open = false;
          apply(command);
        });
        return button;
      }),
      prefButtons
    )
  );
  function closeLink(refocus = false) {
    if (linkForm.hidden) return false;
    linkForm.hidden = true;
    if (refocus) restoreFocus?.();
    return true;
  }
  cancel.addEventListener('click', () => closeLink(true));
  linkForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (insertLink(url.value.trim())) closeLink(true);
  });
  function openLink() {
    choices.open = false;
    linkForm.hidden = false;
    url.value = '';
    url.focus({ preventScroll: true });
  }
  function inlineOnly(value) {
    for (const button of choices.querySelectorAll('[data-note-command]')) {
      button.hidden = value && button.dataset.inlineSafe !== '1';
    }
  }
  function closeChoices(refocus = false) {
    if (!choices.open) return false;
    choices.open = false;
    if (refocus) summary.focus({ preventScroll: true });
    return true;
  }
  function syncPrefs() {
    if (!editorPrefs) return;
    for (const button of prefButtons) {
      button.setAttribute('aria-pressed', String(editorPrefs.get(button.dataset.notePref)));
    }
  }
  return {
    choices,
    linkForm,
    openLink,
    closeLink,
    closeChoices,
    inlineOnly,
    syncPrefs,
    clear: () => {
      choices.open = false;
      linkForm.hidden = true;
    }
  };
}

function stripInlineFormatting(text) {
  return text.replace(/\[([^\]]+)\]\((?:<[^>]+>|[^)]+)\)/g, '$1').replace(/(\*\*|__|~~|\*|_|`)/g, '');
}

/** 计算源码模式下的替换区间与文本（供 textarea 回退与 CodeMirror 6 源码编辑器共用）。 */
export function computeSourceEdit(value, start, end, command, address) {
  const selected = value.slice(start, end);
  const fence = (language, body) => {
    let length = 3;
    for (const [run] of selected.matchAll(/~+/g)) length = Math.max(length, run.length + 1);
    const delimiter = '~'.repeat(length);
    return `\n\n${delimiter}${language}\n${body}\n${delimiter}\n\n`;
  };
  const inline = {
    bold: `**${selected || '文字'}**`,
    italic: `*${selected || '文字'}*`,
    strike: `~~${selected || '文字'}~~`,
    'inline-code': '\x60' + (selected || 'code') + '\x60',
    'inline-math': '$' + (selected || 'x') + '$',
    'clear-format': selected ? stripInlineFormatting(selected) : undefined,
    link: `[${(selected || address || '').replace(/[\\[\]]/g, '\\$&')}](<${address}>)`
  };
  const block = {
    table: '\n\n| 列 1 | 列 2 |\n| --- | --- |\n|  |  |\n\n',
    code: fence('', selected),
    math: `\n\n$$\n${selected}\n$$\n\n`,
    hr: '\n\n---\n\n',
    mermaid: fence('mermaid', 'flowchart LR\n  A[开始] --> B[完成]'),
    quote: selected
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n'),
    ordered: selected
      .split('\n')
      .map((line, index) => `${index + 1}. ${line}`)
      .join('\n'),
    unordered: selected
      .split('\n')
      .map((line) => `- ${line}`)
      .join('\n')
  };
  let from = start;
  let to = end;
  let replacement = inline[command] ?? block[command];
  if (command === 'clear-format' && !selected) {
    from = value.lastIndexOf('\n', start - 1) + 1;
    const lineEnd = value.indexOf('\n', end);
    to = lineEnd < 0 ? value.length : lineEnd;
    replacement = stripInlineFormatting(value.slice(from, to).replace(/^#{1,6} /, ''));
  }
  if (command.startsWith('heading-')) {
    from = value.lastIndexOf('\n', start - 1) + 1;
    const lineEnd = value.indexOf('\n', end);
    to = lineEnd < 0 ? value.length : lineEnd;
    const line = value.slice(from, to);
    const match = line.match(/^(#{1,6}) /);
    const current = match ? match[1].length : 0;
    const level =
      command === 'heading-up' || command === 'heading-down'
        ? nextHeadingLevel(current, command)
        : Number(command.slice(8));
    replacement = (level ? '#'.repeat(level) + ' ' : '') + line.replace(/^#{1,6} /, '');
  }
  return replacement === undefined ? null : { from, to, replacement };
}

export function insertSourceCommand(area, command, address) {
  const edit = computeSourceEdit(area.value, area.selectionStart, area.selectionEnd, command, address);
  if (!edit) return false;
  area.focus({ preventScroll: true });
  area.setSelectionRange(edit.from, edit.to);
  if (!document.execCommand('insertText', false, edit.replacement)) {
    area.setRangeText(edit.replacement, edit.from, edit.to, 'end');
    area.dispatchEvent(new Event('input', { bubbles: true }));
  }
  return true;
}
