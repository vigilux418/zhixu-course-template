/* Only drafts that need recovery live here. Learning-record and annotation backups contain saved records. */
import { course } from './course.js';

const draftKey = `zhixu:drafts:${course.id}`;
const sessionDrafts = new Map(ZHIXU.read(draftKey, 'sessionStorage') ?? []);

export const recoverNote = (key) => sessionDrafts.get(key);
export const recoveredNotes = () => [...sessionDrafts.values()];
export const sameNoteTarget = (one, other) =>
  one.file === other.file && JSON.stringify(one.anchor) === JSON.stringify(other.anchor);

export function keepNoteDraft(state) {
  const { key, target, base, markdown, blocked } = state;
  const entry = blocked ? { key, target, base, markdown, blocked: true } : { key, target, base, markdown };
  sessionDrafts.set(key, entry);
  return ZHIXU.write(draftKey, [...sessionDrafts], 'sessionStorage');
}

export function dropNoteDraft(key) {
  if (sessionDrafts.delete(key)) ZHIXU.write(draftKey, [...sessionDrafts], 'sessionStorage');
}

const FENCE_RE = /^ {0,3}(`{3,}|~{3,}|\${2,})(.*)$/;
const ATX_RE = /^( {0,3})(#{1,6})(?:([ \t]+)(.*)|[ \t]*)$/;
const SETEXT_RE = /^ {0,3}(=+|-+)[ \t]*$/;
const NON_SETEXT_LEADER =
  /^(?:[ \t]*$| {4,}|\t| {0,3}(?:#{1,6}(?![^ \t])|>|[-+*][ \t]|\d{1,9}[.)][ \t]|`{3,}|~{3,}|\${2,}|\[(?:\\.|[^\]\\])+\]:))/;
const DEF_FOOTNOTE_RE = /^( {0,3})\[\^([^\]\s]+)\]:(.*)$/;
const DEF_REF_RE = /^( {0,3})\[((?!\^)(?:\\.|[^\]\\])+)\]:([ \t]*\S.*)$/;
const DEF_REF_HEAD_RE = /^( {0,3})\[((?!\^)(?:\\.|[^\]\\])+)\]:([ \t]*)$/;
/** CommonMark 0.31.2 §4.6 第 1–5 类可跨空行 HTML 块起止规则。 */
const HTML_BLOCK_RULES = [
  { open: /^ {0,3}<(?:pre|script|style|textarea)(?:$|[\t >])/i, close: /<\/(?:pre|script|style|textarea)>/i },
  { open: /^ {0,3}<!--/, close: /-->/ },
  { open: /^ {0,3}<\?/, close: /\?>/ },
  { open: /^ {0,3}<![A-Za-z]/, close: />/ },
  { open: /^ {0,3}<!\[CDATA\[/, close: /\]\]>/ }
];
const normRef = (label) =>
  label
    .replace(/[\t\n\r ]+/g, ' ')
    .replace(/^ | $/g, '')
    .toLowerCase()
    .toUpperCase();
const isEscapedAt = (text, index) => {
  let slashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i -= 1) slashes += 1;
  return slashes % 2 === 1;
};

function findUnescapedDollarRun(text, minLen) {
  for (let i = 0; i < text.length;) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] === '$') {
      let end = i;
      while (end < text.length && text[end] === '$') end += 1;
      if (end - i >= minLen) return end;
      i = end;
      continue;
    }
    i += 1;
  }
  return -1;
}

function replaceOutsideInlineCode(line, transform) {
  let out = '';
  let i = 0;
  let plainStart = 0;
  while (i < line.length) {
    if (line[i] === '`') {
      let tickEnd = i;
      while (tickEnd < line.length && line[tickEnd] === '`') tickEnd += 1;
      const run = line.slice(i, tickEnd);
      const close = line.indexOf(run, tickEnd);
      if (close !== -1) {
        out += transform(line.slice(plainStart, i));
        out += line.slice(i, close + run.length);
        i = close + run.length;
        plainStart = i;
        continue;
      }
      i = tickEnd;
      continue;
    }
    i += 1;
  }
  return out + transform(line.slice(plainStart));
}

/**
 * 隔离单条 Markdown 正文（C5）：
 * 1. 未闭合围栏用更长 ~~~markdown 整条包裹，避免吞掉后续条目；
 * 2. 将正文中的 ATX / Setext 标题整体下移到 baseDepth 之下（封顶 H6）；
 * 3. 当提供 scopeId 时，对条目内定义的引用链接 [id]: 与脚注 [^id]: 做命名空间消歧。
 */
export function isolateMarkdownBody(raw, baseDepth = 2, scopeId = '') {
  const astIsolate = globalThis.ZHIXU?.noteEditor?.isolateMarkdown;
  if (typeof astIsolate === 'function') return astIsolate(raw, baseDepth, scopeId);
  const markdown = String(raw ?? '').replace(/\r\n?/g, '\n');
  const lines = markdown.split('\n');
  let open;
  let htmlClose;
  const fencedFlags = [];
  for (const line of lines) {
    if (!open && htmlClose) {
      fencedFlags.push(true);
      if (htmlClose.test(line)) htmlClose = undefined;
      continue;
    }
    if (!open) {
      const rule = HTML_BLOCK_RULES.find((item) => item.open.test(line));
      if (rule) {
        fencedFlags.push(true);
        if (!rule.close.test(line)) htmlClose = rule.close;
        continue;
      }
    }
    const match = line.match(FENCE_RE);
    if (match) {
      if (open) {
        fencedFlags.push(true);
        if (match[1][0] === open[0] && match[1].length >= open.length && !match[2].trim()) open = undefined;
        continue;
      }
      if (match[1][0] === '$') {
        const tail = match[2];
        if (!tail.trim()) {
          open = match[1];
          fencedFlags.push(true);
          continue;
        }
        const closeEnd = findUnescapedDollarRun(tail, match[1].length);
        if (closeEnd !== -1) {
          // Pair any additional unescaped $$ runs on the same line (e.g. "$$x^2$$ and $$y^2" leaves an open fence).
          let pos = closeEnd;
          let unclosedRun;
          while (pos < tail.length) {
            const nextOpen = findUnescapedDollarRun(tail.slice(pos), 2);
            if (nextOpen === -1) break;
            let runStart = pos + nextOpen - 1;
            while (runStart > pos && tail[runStart - 1] === '$') runStart -= 1;
            const run = tail.slice(runStart, pos + nextOpen);
            const afterOpen = pos + nextOpen;
            const nextClose = findUnescapedDollarRun(tail.slice(afterOpen), run.length);
            if (nextClose === -1) {
              if (!/^\d/.test(tail.slice(afterOpen).trim())) unclosedRun = run;
              break;
            }
            pos = afterOpen + nextClose;
          }
          if (unclosedRun) {
            open = unclosedRun;
            fencedFlags.push(true);
            continue;
          }
          const after = tail.slice(closeEnd).trim();
          fencedFlags.push(after.length === 0);
          continue;
        }
        if (/^\d/.test(tail.trim())) {
          fencedFlags.push(false);
          continue;
        }
        open = match[1];
        fencedFlags.push(true);
        continue;
      }
      if (match[1][0] === '~' || !match[2].includes(match[1][0])) {
        open = match[1];
        fencedFlags.push(true);
        continue;
      }
    }
    fencedFlags.push(Boolean(open));
  }
  if (open || htmlClose) {
    let longest = 2;
    for (const match of markdown.matchAll(/~+/g)) longest = Math.max(longest, match[0].length);
    const wrapper = '~'.repeat(longest + 1);
    return `${wrapper}markdown\n${markdown}\n${wrapper}`;
  }

  const shifted = [];
  let afterRefHead = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (fencedFlags[i]) {
      shifted.push({ text: line, code: true, fenced: true });
      afterRefHead = false;
      continue;
    }
    if (afterRefHead && /^\s*\S/.test(line)) {
      // Destination continuation line of a multi-line reference link definition ([id]:\n  https://...).
      shifted.push({ text: line, code: false, fenced: false, refDest: true });
      afterRefHead = false;
      continue;
    }
    afterRefHead = false;
    if (/^(?: {4}|\t)/.test(line)) {
      shifted.push({ text: line, code: true, fenced: false });
      continue;
    }
    if (SETEXT_RE.test(line) && shifted.length > 0) {
      let startIdx = shifted.length;
      while (startIdx > 0) {
        const prev = shifted[startIdx - 1];
        if (prev.code || prev.refDest || prev.heading || prev.setextBreak || NON_SETEXT_LEADER.test(prev.text)) break;
        startIdx -= 1;
      }
      if (startIdx < shifted.length) {
        const level = line.trim().startsWith('=') ? 1 : 2;
        const next = Math.min(6, baseDepth + level);
        const parts = shifted.splice(startIdx).map((item) => item.text.trim());
        const joined = parts.join(' ').replace(/(^|[ \t])(#+)$/, (_, space, hashes) => `${space}\\${hashes}`);
        shifted.push({ text: `${'#'.repeat(next)} ${joined}`, code: false, fenced: false, heading: true });
        continue;
      }
    }
    const atx = line.match(ATX_RE);
    if (atx) {
      const next = Math.min(6, baseDepth + atx[2].length);
      shifted.push({
        text: `${atx[1]}${'#'.repeat(next)}${atx[3] ?? ''}${atx[4] ?? ''}`,
        code: false,
        fenced: false,
        heading: true
      });
      continue;
    }
    if (DEF_REF_HEAD_RE.test(line)) afterRefHead = true;
    const isBreak = NON_SETEXT_LEADER.test(line) || DEF_REF_RE.test(line) || DEF_FOOTNOTE_RE.test(line);
    shifted.push({ text: line, code: false, fenced: false, setextBreak: isBreak });
  }

  if (!scopeId) return shifted.map(({ text }) => text).join('\n');

  const footnotes = new Set();
  const refs = new Map();
  for (let i = 0; i < shifted.length; i += 1) {
    const item = shifted[i];
    if (item.code) continue;
    const fn = item.text.match(DEF_FOOTNOTE_RE);
    if (fn) {
      footnotes.add(normRef(fn[2]));
      continue;
    }
    const rf = item.text.match(DEF_REF_RE);
    if (rf) {
      refs.set(normRef(rf[2]), rf[2].trim());
      continue;
    }
    const rfh = item.text.match(DEF_REF_HEAD_RE);
    if (rfh && i + 1 < shifted.length && !shifted[i + 1].code && /^\s*\S+/.test(shifted[i + 1].text)) {
      refs.set(normRef(rfh[2]), rfh[2].trim());
    }
  }
  if (!footnotes.size && !refs.size) return shifted.map(({ text }) => text).join('\n');

  const rewriteInline = (segment) => {
    let out = segment;
    if (footnotes.size) {
      out = out.replace(/\[\^([^\]\s]+)\]/g, (m, id) => (footnotes.has(normRef(id)) ? `[^${id}-${scopeId}]` : m));
    }
    if (refs.size) {
      out = out.replace(/\[((?:\\.|[^\]\\])+)\]\[((?:\\.|[^\]\\])*)\]/g, (m, text, label, offset, src) => {
        if (isEscapedAt(src, offset)) return m;
        const key = normRef(label || text);
        const rawDef = refs.get(key);
        if (!rawDef) return m;
        return label ? `[${text}][${label.trim()}-${scopeId}]` : `[${text}][${rawDef}-${scopeId}]`;
      });
      out = out.replace(/(?<!\])\[((?!\^)(?:\\.|[^\]\\\n])+)\](?![[(])/g, (m, label, offset, src) => {
        if (isEscapedAt(src, offset)) return m;
        const rawDef = refs.get(normRef(label));
        return rawDef ? `[${label}][${rawDef}-${scopeId}]` : m;
      });
    }
    return out;
  };

  return shifted
    .map((item) => {
      if (item.code || item.refDest) return item.text;
      const fn = item.text.match(DEF_FOOTNOTE_RE);
      if (fn) return `${fn[1]}[^${fn[2]}-${scopeId}]:${replaceOutsideInlineCode(fn[3], rewriteInline)}`;
      const rf = item.text.match(DEF_REF_RE);
      if (rf) return `${rf[1]}[${rf[2].trim()}-${scopeId}]:${rf[3]}`;
      const rfh = item.text.match(DEF_REF_HEAD_RE);
      if (rfh && refs.has(normRef(rfh[2]))) return `${rfh[1]}[${rfh[2].trim()}-${scopeId}]:${rfh[3]}`;
      return replaceOutsideInlineCode(item.text, rewriteInline);
    })
    .join('\n');
}

export function noteMarkdownDocument(title, entries) {
  const heading = (text) => text.replace(/[\r\n]+/g, ' ').replace(/[\\*_`[\]<>]/g, '\\$&');
  const sections = entries.map(({ label, markdown }, index) => {
    const body = isolateMarkdownBody(markdown, 2, `e${index + 1}`);
    return `## ${heading(label)}\n\n${body}\n`;
  });
  return `# ${heading(title)}\n\n${sections.join('\n')}`;
}
