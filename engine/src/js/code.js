/* 代码块：语法着色、文件名、行号、标亮行、逐行讲解、复制。 */

import { $$, h, icon, keyboardScrollable } from './dom.js';

export async function enhanceCode(main) {
  const blocks = $$('pre', main).filter((pre) => pre.firstElementChild?.matches('code'));
  if (!blocks.length) return;

  await ZHIXU.need('code');
  const extra = new Set(blocks.map(languageOf).filter((name) => name && !hljs.getLanguage(name)));
  await Promise.all([...extra].map((name) => ZHIXU.load(`vendor/highlight/languages/${name}.min.js`)));
  blocks.forEach(decorate);
}

const languageOf = (pre) => (pre.dataset.lang === 'text' ? null : pre.dataset.lang);

function decorate(pre) {
  const code = pre.firstElementChild;
  const source = code.textContent.replace(/\n$/, '');
  const language = languageOf(pre);
  const notes = pre.nextElementSibling?.matches('.code-notes') ? pre.nextElementSibling : null;
  const marked = parseMarks(pre.dataset.mark);
  const numbered = 'lines' in pre.dataset || Boolean(notes);
  const lineCount = source.split('\n').length;
  const rawStart = pre.dataset.lines ? Number(pre.dataset.lines) : 1;
  const start =
    Number.isSafeInteger(rawStart) && rawStart >= 1 && Number.isSafeInteger(rawStart + (lineCount - 1)) ? rawStart : 1;

  code.textContent = source;
  if (language) code.innerHTML = hljs.highlight(source, { language }).value;
  if (numbered || marked.length) layLines(code, start, marked, numbered);

  const box = h('div.zx-code');
  pre.replaceWith(box);
  if (pre.dataset.file) {
    box.append(
      h(
        'div.zx-code-bar',
        null,
        h('span.zx-code-file', null, pre.dataset.file),
        language && h('span', null, hljs.getLanguage(language).name)
      )
    );
  }
  box.append(pre);
  keyboardScrollable(pre);
  if (navigator.clipboard) box.append(copyButton(source));
  if (notes) linkNotes(code, notes);
}

/** "3,5-7" → [[3, 3], [5, 7]]；按区间保存，不在用户输入上展开循环。 */
function parseMarks(spec = '') {
  const ranges = [];
  for (const part of spec.split(',').filter(Boolean)) {
    const found = /^(\d+)(?:-(\d+))?$/.exec(part.trim());
    if (!found) continue;
    const from = Number(found[1]);
    const to = found[2] === undefined ? from : Number(found[2]);
    if (Number.isSafeInteger(from) && Number.isSafeInteger(to) && from <= to) ranges.push([from, to]);
  }
  return ranges;
}

/** 把着色后的 HTML 按行拆开，每行一个 span；跨行的着色标签在新行里重新打开。 */
function layLines(code, start, marked, numbered) {
  const open = [];
  const lines = [''];
  for (const [token] of code.innerHTML.matchAll(/<span[^>]*>|<\/span>|\n|[^<\n]+/g)) {
    if (token === '\n') {
      lines[lines.length - 1] += '</span>'.repeat(open.length);
      lines.push(open.join(''));
      continue;
    }
    if (token === '</span>') open.pop();
    else if (token.startsWith('<span')) open.push(token);
    lines[lines.length - 1] += token;
  }
  code.classList.add('zx-lines');
  code.innerHTML = lines
    .map((html, index) => {
      const number = start + index;
      const isMarked = marked.some(([from, to]) => from <= number && number <= to);
      const state = isMarked ? ' is-marked' : '';
      const label = numbered ? ` data-n="${number}"` : '';
      return `<span class="zx-line${state}" data-line="${number}"${label}>${html}</span>`;
    })
    .join('');
}

function copyButton(source) {
  const button = h(
    'button.zx-tool.zx-copy',
    { type: 'button', 'aria-label': '复制代码', title: '复制代码' },
    icon('copy')
  );
  button.addEventListener('click', async () => {
    await navigator.clipboard.writeText(source);
    button.replaceChildren(icon('check'));
    button.classList.add('is-done');
    setTimeout(() => {
      button.replaceChildren(icon('copy'));
      button.classList.remove('is-done');
    }, 1600);
  });
  return button;
}

/** "6-8" → { from: 6, to: 8 }，"011" / "7-7" → 单行对象；不合法或超出安全整数返回 null。 */
function parseNoteRange(spec = '') {
  const found = /^(\d+)(?:-(\d+))?$/.exec(spec.trim());
  if (!found) return null;
  const from = Number(found[1]);
  const to = found[2] === undefined ? from : Number(found[2]);
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from > to) return null;
  return { from, to };
}

/** 讲解与代码行互相点亮：只在实际渲染的代码行里匹配范围；键盘聚焦或按钮激活可接管旧悬停。 */
function linkNotes(code, notes) {
  notes.classList.add('zx-code-notes');
  const renderedLines = $$('.zx-line', code).map((el) => ({ el, number: Number(el.dataset.line) }));
  const notesByLine = new Map();
  const entries = [];

  for (const note of notes.children) {
    const range = parseNoteRange(note.dataset.line);
    const lines = range
      ? renderedLines.filter(({ number }) => number >= range.from && number <= range.to).map(({ el }) => el)
      : [];
    const label = range
      ? range.from === range.to
        ? `第 ${range.from} 行`
        : `第 ${range.from}–${range.to} 行`
      : `第 ${note.dataset.line ?? ''} 行`;
    const button = h('button.zx-code-ref', { type: 'button', 'aria-pressed': 'false' }, label);
    const body = h('div.zx-code-note-body', null, ...note.childNodes);
    note.append(button, body);

    const entry = { note, button, lines };
    entries.push(entry);
    for (const line of lines) {
      let covered = notesByLine.get(line);
      if (!covered) {
        covered = [];
        notesByLine.set(line, covered);
      }
      covered.push(entry);
    }
  }

  let hoveredNote = null;
  let hoveredLine = null;
  let focusedNote = null;
  let pinnedNote = null;

  const sync = () => {
    const litNotes = new Set();
    const litLines = new Set();
    if (hoveredNote) {
      litNotes.add(hoveredNote.note);
      for (const line of hoveredNote.lines) litLines.add(line);
    } else if (hoveredLine) {
      const covered = notesByLine.get(hoveredLine);
      if (covered?.length) {
        litLines.add(hoveredLine);
        for (const entry of covered) litNotes.add(entry.note);
      }
    } else {
      const active = focusedNote ?? pinnedNote;
      if (active) {
        litNotes.add(active.note);
        for (const line of active.lines) litLines.add(line);
      }
    }
    for (const entry of entries) {
      entry.note.classList.toggle('is-lit', litNotes.has(entry.note));
      entry.button.setAttribute('aria-pressed', String(pinnedNote === entry));
    }
    for (const { el } of renderedLines) {
      el.classList.toggle('is-lit', litLines.has(el));
    }
  };

  const revealLine = (target) => {
    if (!target) return;
    const header = document.querySelector('.zx-header');
    const topEdge = header ? header.getBoundingClientRect().bottom : 0;
    const box = target.getBoundingClientRect();
    if (box.top < topEdge || box.bottom > innerHeight) {
      target.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
  };

  const isMouseHover = (event) => event.pointerType === 'mouse' && !matchMedia('(hover: none)').matches;

  for (const entry of entries) {
    entry.note.addEventListener('pointerenter', (event) => {
      if (!isMouseHover(event)) return;
      hoveredNote = entry;
      hoveredLine = null;
      sync();
    });
    entry.note.addEventListener('pointerleave', (event) => {
      if (!isMouseHover(event)) return;
      if (hoveredNote === entry) hoveredNote = null;
      sync();
    });
    entry.button.addEventListener('focus', () => {
      focusedNote = entry;
      hoveredNote = null;
      hoveredLine = null;
      sync();
    });
    entry.button.addEventListener('blur', () => {
      if (focusedNote === entry) focusedNote = null;
      sync();
    });
    entry.button.addEventListener('click', () => {
      hoveredNote = null;
      hoveredLine = null;
      if (pinnedNote === entry) {
        pinnedNote = null;
        if (focusedNote === entry) focusedNote = null;
        sync();
      } else {
        pinnedNote = entry;
        sync();
        revealLine(entry.lines[0]);
      }
    });
  }

  for (const line of notesByLine.keys()) {
    line.addEventListener('pointerenter', (event) => {
      if (!isMouseHover(event)) return;
      hoveredLine = line;
      hoveredNote = null;
      sync();
    });
    line.addEventListener('pointerleave', (event) => {
      if (!isMouseHover(event)) return;
      if (hoveredLine === line) hoveredLine = null;
      sync();
    });
  }
}
