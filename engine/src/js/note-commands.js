import { h } from './dom.js';

/* Heading promotion and demotion follow the desktop Typora shortcuts. */
function nextHeadingLevel(current, direction) {
  if (direction === 'heading-up') return current === 0 ? 6 : Math.max(1, current - 1);
  return current === 0 || current === 6 ? 0 : current + 1;
}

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
  const physical = event.code?.replace(/^(?:Key|Digit)/, '').toLowerCase();
  const mod = event.ctrlKey || event.metaKey;
  if (event.altKey && event.shiftKey && !mod) {
    if (key === 't' || event.code === 'KeyT') return 'table';
    if (key === '5' || event.code === 'Digit5') return 'strike';
    if (key === 'm' || event.code === 'KeyM') return 'inline-math';
    return undefined;
  }
  if (mod && event.altKey && !event.shiftKey && !event.getModifierState?.('AltGraph')) {
    if (physical === 'p') return 'preview';
    if (/^[0-6]$/.test(physical)) return `heading-${physical}`;
  }
  if (!mod || event.altKey) return undefined;
  if (!event.shiftKey) {
    if (event.code === 'Slash') return 'mode';
    if (/^[0-6]$/.test(key)) return `heading-${key}`;
    if (event.code === 'Backslash' || key === '\\') return 'clear-format';
    return (
      {
        '/': 'mode',
        k: 'link',
        t: 'table',
        b: 'bold',
        i: 'italic',
        s: 'save',
        '=': 'heading-up',
        '-': 'heading-down'
      }[key] ?? { b: 'bold', i: 'italic', k: 'link', s: 'save' }[physical]
    );
  }
  const shifted = { k: 'code', m: 'math', q: 'quote', h: 'hr' };
  return (
    shifted[key] ??
    shifted[physical] ??
    { BracketLeft: 'ordered', BracketRight: 'unordered', Backquote: 'inline-code' }[event.code]
  );
}

const insertionCommands = [
  ['bold', '加粗', 'Ctrl+B', true],
  ['italic', '斜体', 'Ctrl+I', true],
  ['inline-code', '行内代码', 'Ctrl+Shift+`', true],
  ['link', '链接', 'Ctrl+K', true],
  ['inline-math', '行内公式', 'Alt+Shift+M', true],
  ['strike', '删除线', 'Alt+Shift+5', true],
  ['clear-format', '清除格式', 'Ctrl+\\', true],
  ['heading-0', '正文', 'Ctrl+Alt+0', false],
  ...[1, 2, 3, 4, 5, 6].map((level) => [`heading-${level}`, `标题 ${level}`, `Ctrl+Alt+${level}`, false]),
  ['quote', '引用', 'Ctrl+Shift+Q', false],
  ['ordered', '有序列表', 'Ctrl+Shift+[', false],
  ['unordered', '无序列表', 'Ctrl+Shift+]', false],
  ['table', '表格', 'Alt+Shift+T', false],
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
  const summary = h('summary', { title: '格式、插入与快捷键' }, '插入');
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
            'aria-label': label,
            title: hint ? `${label}  ${hint}` : label
          },
          label,
          hint && h('kbd', { 'aria-hidden': 'true' }, hint)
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
  let menuEvents;
  choices.addEventListener('toggle', () => {
    menuEvents?.abort();
    if (!choices.open) return;
    menuEvents = new AbortController();
    const closeOutside = (e) => {
      if (!choices.contains(e.target)) closeChoices();
    };
    for (const type of ['pointerdown', 'focusin']) {
      document.addEventListener(type, closeOutside, { capture: true, signal: menuEvents.signal });
    }
  });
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
  return text
    .replace(/(?<!\\)\[([^\]]+)\]\((?:<[^>]+>|[^)]+)\)/g, '$1')
    .replace(/(?<!\\)(\*{1,3}|~~|==|`+)(?=\S)(.+?)(?<!\s)\1/g, '$2')
    .replace(/(?<![\\\p{L}\p{N}])(_{1,2})(?=\S)(.+?)(?<!\s)\1(?![\p{L}\p{N}])/gu, '$2');
}

function formatLines(value, start, end, command) {
  const from = value.slice(0, start).lastIndexOf('\n') + 1;
  const until = value.indexOf('\n', end > start && value[end - 1] === '\n' ? end - 1 : end);
  const to = until < 0 ? value.length : until;
  const lines = value.slice(from, to).split('\n');
  const prefixes = { quote: /^> ?/, ordered: /^\d+[.)] +/, unordered: /^[-*+] +/ };
  const prefix = prefixes[command];
  const toggleOff = prefix && lines.every((line) => !line.trim() || prefix.test(line.trimStart()));
  let number = 0;
  const replacement = lines
    .map((line) => {
      if (!line.trim() && lines.length > 1) return line;
      const indent = line.match(/^\s*/)[0];
      const body = line.slice(indent.length);
      if (command === 'clear-format') return indent + stripInlineFormatting(body.replace(/^#{1,6} /, ''));
      if (prefix) {
        if (toggleOff && body) return indent + body.replace(prefix, '');
        if (command === 'quote') return indent + '> ' + body;
        return indent + (command === 'ordered' ? `${++number}. ` : '- ') + body.replace(/^(?:\d+[.)]|[-*+]) +/, '');
      }
      const current = body.match(/^(#{1,6}) /)?.[1].length ?? 0;
      const level = /^heading-(up|down)$/.test(command) ? nextHeadingLevel(current, command) : Number(command.slice(8));
      return indent + (level ? '#'.repeat(level) + ' ' : '') + body.replace(/^#{1,6} /, '');
    })
    .join('\n');
  const caret = Math.max(0, replacement.length - (to - end));
  return { from, to, replacement, anchor: start === end ? caret : 0, head: start === end ? caret : replacement.length };
}

export function computeSourceEdit(value, start, end, command, address) {
  const selected = value.slice(start, end);
  if (
    command.startsWith('heading-') ||
    ['ordered', 'unordered', 'quote'].includes(command) ||
    (command === 'clear-format' && !selected)
  )
    return formatLines(value, start, end, command);
  const edit = (from, to, replacement, anchor = 0, head = replacement.length) => ({
    from,
    to,
    replacement,
    anchor,
    head
  });
  const marks = { bold: '**', italic: '*', strike: '~~', 'inline-code': '`', 'inline-math': '$' };
  if (Object.hasOwn(marks, command)) {
    if (selected.includes('\n')) return null;
    let mark = marks[command];
    if (command === 'inline-code') {
      const longest = selected.match(/`+/g)?.reduce((n, run) => Math.max(n, run.length), 0) ?? 0;
      mark = '`'.repeat(longest + 1);
    }
    const len = mark.length;
    if (
      start >= len &&
      value.slice(start - len, start) === mark &&
      value.slice(end, end + len) === mark &&
      !(command === 'italic' && value[start - 2] === '*' && value[end + 1] === '*')
    ) {
      return edit(start - len, end + len, selected);
    }
    if (
      selected.length > 2 * len &&
      selected.startsWith(mark) &&
      selected.endsWith(mark) &&
      !(command === 'italic' && selected.startsWith('**'))
    )
      return edit(start, end, selected.slice(len, -len));
    const pad = command === 'inline-code' && /^`|`$/.test(selected) ? ' ' : '';
    const content = selected.trim() || selected;
    const left = selected.slice(0, selected.indexOf(content)) + mark + pad;
    const right = pad + mark + selected.slice(selected.indexOf(content) + content.length);
    return edit(start, end, left + content + right, left.length, left.length + content.length);
  }
  if (command === 'clear-format') return edit(start, end, stripInlineFormatting(selected));
  if (command === 'link') {
    const label = (selected || address || '').replace(/[\\[\]]/g, '\\$&');
    return edit(start, end, `[${label}](<${address}>)`, 1, 1 + label.length);
  }
  const fence = '~'.repeat((selected.match(/~+/g) ?? []).reduce((length, run) => Math.max(length, run.length + 1), 3));
  const before = value.slice(0, start);
  const after = value.slice(end);
  const pad = before ? '\n'.repeat(2 - Math.min(2, before.match(/\n*$/)[0].length)) : '';
  const tail = after ? '\n'.repeat(2 - Math.min(2, after.match(/^\n*/)[0].length)) : '';
  const blocks = {
    code: [fence + '\n', selected, '\n' + fence],
    math: ['$$\n', selected, '\n$$'],
    mermaid: [fence + 'mermaid\n', selected || 'flowchart LR\n  A[开始] --> B[完成]', '\n' + fence],
    table: ['| ', '列 1', ' | 列 2 |\n| --- | --- |\n|  |  |'],
    hr: ['---\n\n', '', '']
  };
  if (!Object.hasOwn(blocks, command)) return null;
  const [prefix, body, suffix] = blocks[command];
  const left = pad + prefix;

  if (selected && ['hr', 'table'].includes(command)) return computeSourceEdit(value, end, end, command, address);
  return edit(start, end, left + body + suffix + tail, left.length, left.length + body.length);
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
  area.setSelectionRange(edit.from + edit.anchor, edit.from + edit.head);
  return true;
}
