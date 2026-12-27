import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { colorNoteCode } from './code-languages.mjs';
import { isMermaidLanguage, isSafeMermaidSource, mermaidPreview } from './diagrams.mjs';
import {
  ALERT_MARKER_RE,
  GITHUB_ALERTS,
  UNESCAPE_INLINE_RE,
  canMapBlockBackslashMath,
  canMapInlineBackslashMath,
  convertLegacyDiagram,
  findBoundaryMarkDelims,
  findInlineExtensionSpans,
  isLegacyDiagramFence,
  isMathFence,
  isSafeHtmlBreak,
  isTyporaSubscript
} from './typora-ext.mjs';

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);
export const markdownTree = (source) => parser.parse(source);

/* Normalize identifiers using the same case folding as micromark. */
function normalizeMdId(value) {
  return String(value ?? '')
    .replace(/[\t\n\r ]+/g, ' ')
    .replace(/^ | $/g, '')
    .toLowerCase()
    .toUpperCase();
}

const AST_FENCE_RE = /^ {0,3}(`{3,}|~{3,}|\${2,})(.*)$/;

function findDollarRunEnd(text, minLen) {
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

function hasUnclosedFence(markdown) {
  let open;
  for (const line of markdown.split('\n')) {
    const match = line.match(AST_FENCE_RE);
    if (!match) continue;
    if (open) {
      if (match[1][0] === open[0] && match[1].length >= open.length && !match[2].trim()) open = undefined;
      continue;
    }
    if (match[1][0] === '$') {
      const tail = match[2];
      if (!tail.trim()) {
        open = match[1];
        continue;
      }
      const closeEnd = findDollarRunEnd(tail, match[1].length);
      if (closeEnd !== -1) {
        let pos = closeEnd;
        while (pos < tail.length) {
          const nextOpen = findDollarRunEnd(tail.slice(pos), 2);
          if (nextOpen === -1) break;
          let runStart = pos + nextOpen - 1;
          while (runStart > pos && tail[runStart - 1] === '$') runStart -= 1;
          const run = tail.slice(runStart, pos + nextOpen);
          const afterOpen = pos + nextOpen;
          const nextClose = findDollarRunEnd(tail.slice(afterOpen), run.length);
          if (nextClose === -1) {
            if (!/^\d/.test(tail.slice(afterOpen).trim())) open = run;
            break;
          }
          pos = afterOpen + nextClose;
        }
        continue;
      }
      if (!/^\d/.test(tail.trim())) open = match[1];
      continue;
    }
    if (match[1][0] === '~' || !match[2].includes(match[1][0])) open = match[1];
  }
  return Boolean(open);
}

function applySourceEdits(source, edits, baseOffset = 0) {
  if (!edits.length) return source;
  const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = source;
  for (const { start, end, text } of sorted) {
    const from = start - baseOffset;
    const to = end - baseOffset;
    out = out.slice(0, from) + text + out.slice(to);
  }
  return out;
}

function findDefBracketSpan(source, from, limit) {
  const open = source.indexOf('[', from);
  if (open === -1 || open >= limit) return null;
  for (let i = open + 1; i < limit; i += 1) {
    if (source[i] === '\\') {
      i += 1;
      continue;
    }
    if (source[i] === ']' && source[i + 1] === ':') return { open, close: i };
  }
  return null;
}

function wrapAsFencedMarkdown(markdown) {
  let longest = 2;
  for (const match of markdown.matchAll(/~+/g)) longest = Math.max(longest, match[0].length);
  const wrapper = '~'.repeat(longest + 1);
  return `${wrapper}markdown\n${markdown}\n${wrapper}`;
}

/* Probe CommonMark block boundaries before appending the next note. */
function wrapsAcrossBoundary(markdown) {
  const sep = '\n\n';
  const head = '## zx-iso-sentinel-h';
  const body = 'zx-iso-sentinel-p';
  const probe = `${markdown}${sep}${head}\n\n${body}`;
  const headStart = markdown.length + sep.length;
  const bodyStart = headStart + head.length + 2;
  const pt = parser.parse(probe);
  const kids = pt.children;
  if (kids.length < 2) return true;
  const hNode = kids[kids.length - 2];
  const pNode = kids[kids.length - 1];
  return !(
    hNode.type === 'heading' &&
    hNode.depth === 2 &&
    hNode.position?.start?.offset === headStart &&
    hNode.position?.end?.offset === headStart + head.length &&
    pNode.type === 'paragraph' &&
    pNode.position?.start?.offset === bodyStart &&
    pNode.position?.end?.offset === bodyStart + body.length
  );
}

/* Count indentation in columns using four-column tab stops. */
function consumeSpaces(line, state, maxCols) {
  let { idx, col, carry } = state;
  let eaten = 0;
  while (eaten < maxCols) {
    if (carry > 0) {
      carry -= 1;
      col += 1;
      eaten += 1;
      continue;
    }
    const ch = line[idx];
    if (ch === ' ') {
      idx += 1;
      col += 1;
      eaten += 1;
    } else if (ch === '\t') {
      idx += 1;
      carry = 4 - (col % 4) - 1;
      col += 1;
      eaten += 1;
    } else {
      break;
    }
  }
  return { idx, col, carry, eaten };
}

/* Advance through list and quote prefixes in ancestor order. */
function advanceContainers(line, containers, openingLineStart = -1) {
  let state = { idx: 0, col: 0, carry: 0, matched: 0 };
  for (const c of containers) {
    if (c.type === 'blockquote') {
      const s = consumeSpaces(line, state, 3);
      if (s.carry !== 0 || line[s.idx] !== '>') break;
      const after = consumeSpaces(line, { idx: s.idx + 1, col: s.col + 1, carry: 0 }, 1);
      state = { idx: after.idx, col: after.col, carry: after.carry, matched: state.matched + 1 };
    } else if (openingLineStart >= 0 && c.lineStart === openingLineStart) {
      state = { idx: c.endIdx, col: c.endCol, carry: c.endCarry, matched: state.matched + 1 };
    } else {
      const s = consumeSpaces(line, state, c.width);
      if (s.eaten < c.width) break;
      state = { idx: s.idx, col: s.col, carry: s.carry, matched: state.matched + 1 };
    }
  }
  return state;
}

/* Normalize tabs after the colon of an inline footnote definition. */
function collectFootnoteOpeningTabEdits(markdown, lineStart, afterColon, lineEnd, bucket) {
  let col = 0;
  for (let i = lineStart; i < afterColon; i += 1) col += markdown[i] === '\t' ? 4 - (col % 4) : 1;
  let p = afterColon;
  let gapCols = 0;
  let afterMarker = false;
  while (p < lineEnd) {
    const ch = markdown[p];
    if (ch === ' ') {
      col += 1;
      gapCols += 1;
      p += 1;
      if (afterMarker && gapCols >= 5) break;
    } else if (ch === '\t') {
      if (afterMarker && gapCols >= 5) break;
      const w = 4 - (col % 4);
      if (afterMarker) bucket.push({ start: p, end: p + 1, text: ' '.repeat(w) });
      col += w;
      gapCols += w;
      p += 1;
      if (afterMarker && gapCols >= 5) break;
    } else if (ch === '>') {
      if (afterMarker && gapCols >= 5) break;
      col += 1;
      gapCols = 0;
      afterMarker = true;
      p += 1;
    } else {
      const m = markdown.slice(p, lineEnd).match(/^(?:[-+*]|\d{1,9}[.)])(?=[ \t]|$)/);
      if (!m) break;
      col += m[0].length;
      gapCols = 0;
      afterMarker = true;
      p += m[0].length;
    }
  }
}

/* Preserve hard breaks when collapsing a multiline Setext heading. */
function collectHardBreakSlashEdits(markdown, node, bucket) {
  if (node.type === 'break') {
    const bStart = node.position?.start?.offset;
    if (typeof bStart === 'number' && markdown[bStart] === '\\') {
      bucket.push({ start: bStart, end: bStart + 1, text: '' });
    }
    return;
  }
  node.children?.forEach((child) => collectHardBreakSlashEdits(markdown, child, bucket));
}

function measureContainer(markdown, node, parentContainers) {
  if (node.type === 'blockquote') return { type: 'blockquote' };
  const start = node.position?.start?.offset;
  if (typeof start !== 'number') {
    return node.type === 'footnoteDefinition' ? { type: 'indent', width: 4 } : null;
  }
  const lineStart = markdown.lastIndexOf('\n', start - 1) + 1;
  const lineEndRaw = markdown.indexOf('\n', start);
  const line = markdown.slice(lineStart, lineEndRaw === -1 ? markdown.length : lineEndRaw);
  const parentState = advanceContainers(line, parentContainers, lineStart);
  if (node.type === 'footnoteDefinition') {
    const end = node.position?.end?.offset ?? lineStart + line.length;
    const span = findDefBracketSpan(markdown, start, Math.min(end, lineStart + line.length));
    const colonIdx = span ? span.close + 1 - lineStart : start - lineStart;
    let idx = colonIdx + (line[colonIdx] === ':' ? 1 : 0);
    let col = 0;
    for (let i = 0; i < idx; i += 1) col += line[i] === '\t' ? 4 - (col % 4) : 1;
    while (idx < line.length && (line[idx] === ' ' || line[idx] === '\t')) {
      col += line[idx] === '\t' ? 4 - (col % 4) : 1;
      idx += 1;
    }
    return { type: 'indent', width: 4, lineStart, endIdx: idx, endCol: col, endCarry: 0 };
  }
  if (node.type !== 'listItem') return null;
  const lead = consumeSpaces(line, parentState, 3);
  const marker = lead.carry === 0 ? line.slice(lead.idx).match(/^(?:[-+*]|\d{1,9}[.)])/) : null;
  if (!marker) return { type: 'indent', width: 2 };
  const markerEnd = { idx: lead.idx + marker[0].length, col: lead.col + marker[0].length, carry: 0 };
  let idx = markerEnd.idx;
  let col = markerEnd.col;
  while (idx < line.length && (line[idx] === ' ' || line[idx] === '\t')) {
    col += line[idx] === '\t' ? 4 - (col % 4) : 1;
    idx += 1;
  }
  const spacesAfter = col - markerEnd.col;
  const content = idx >= line.length || spacesAfter >= 5 ? consumeSpaces(line, markerEnd, 1) : { idx, col, carry: 0 };
  const width = Math.max(1, (idx >= line.length || spacesAfter >= 5 ? markerEnd.col + 1 : col) - parentState.col);
  return { type: 'indent', width, lineStart, endIdx: content.idx, endCol: content.col, endCarry: content.carry };
}

function nextContainersFor(markdown, node, containers) {
  if (node.type !== 'blockquote' && node.type !== 'listItem' && node.type !== 'footnoteDefinition') {
    return containers;
  }
  const next = measureContainer(markdown, node, containers);
  return next ? [...containers, next] : containers;
}

/* Strip only prefixes owned by the current container stack. */
function stripContainerContinuation(line, containers) {
  const { idx } = advanceContainers(line, containers);
  return line.slice(idx).replace(/^[ \t]+/, '');
}

function collapseContainerLines(raw, containers) {
  const lines = raw.split('\n');
  for (let i = 1; i < lines.length; i += 1) {
    lines[i] = stripContainerContinuation(lines[i], containers);
  }
  return lines.join(' ');
}

/* Skip continuation prefixes before adding the scoped reference suffix. */
function findLabelInsertAt(source, minOffset, closeOffset, containers) {
  let pos = closeOffset;
  while (pos > minOffset) {
    while (pos > minOffset && (source[pos - 1] === ' ' || source[pos - 1] === '\t' || source[pos - 1] === '\r')) {
      pos -= 1;
    }
    const nl = source.lastIndexOf('\n', pos - 1);
    if (nl >= minOffset && stripContainerContinuation(source.slice(nl + 1, pos), containers) === '') {
      pos = nl;
      continue;
    }
    break;
  }
  return pos;
}

/* Scope headings and references per note without touching code spans or fences. */
export function isolateMarkdownAst(raw, baseDepth = 2, scopeId = '') {
  const markdown = String(raw ?? '').replace(/\r\n?/g, '\n');
  if (hasUnclosedFence(markdown) || wrapsAcrossBoundary(markdown)) {
    return wrapAsFencedMarkdown(markdown);
  }
  const tree = parser.parse(markdown);
  const footnoteIds = new Set();
  const defRawLabels = new Map();
  const walkDefs = (node, containers = []) => {
    const nextContainers = nextContainersFor(markdown, node, containers);
    if (node.type === 'footnoteDefinition') {
      footnoteIds.add(normalizeMdId(node.identifier ?? node.label));
    } else if (node.type === 'definition') {
      const key = normalizeMdId(node.identifier ?? node.label);
      if (!defRawLabels.has(key)) {
        const start = node.position?.start?.offset;
        const end = node.position?.end?.offset;
        const span =
          typeof start === 'number' && typeof end === 'number' ? findDefBracketSpan(markdown, start, end) : null;
        if (span) {
          const insertAt = findLabelInsertAt(markdown, span.open + 1, span.close, containers);
          let rawLabel = collapseContainerLines(markdown.slice(span.open + 1, insertAt), containers)
            .replace(/[\t ]+/g, ' ')
            .replace(/^ | $/g, '');
          if (typeof node.identifier === 'string' && normalizeMdId(rawLabel) !== key) {
            rawLabel = node.identifier;
          }
          if (rawLabel) defRawLabels.set(key, rawLabel);
        }
      }
    }
    node.children?.forEach((child) => walkDefs(child, nextContainers));
  };
  if (scopeId) walkDefs(tree);

  const edits = [];
  const collectRefEdits = (node, bucket, containers = []) => {
    const start = node.position?.start?.offset;
    const end = node.position?.end?.offset;
    if (scopeId && typeof start === 'number' && typeof end === 'number') {
      if (node.type === 'footnoteReference' && footnoteIds.has(normalizeMdId(node.identifier ?? node.label))) {
        const insertAt = findLabelInsertAt(markdown, start, end - 1, containers);
        bucket.push({ start: insertAt, end: insertAt, text: `-${scopeId}` });
      } else if (node.type === 'linkReference' || node.type === 'imageReference') {
        const rawLabel = defRawLabels.get(normalizeMdId(node.identifier ?? node.label));
        if (rawLabel) {
          if (node.referenceType === 'full') {
            const insertAt = findLabelInsertAt(markdown, start, end - 1, containers);
            bucket.push({ start: insertAt, end: insertAt, text: `-${scopeId}` });
          } else if (node.referenceType === 'collapsed') {
            bucket.push({ start: end - 2, end, text: `[${rawLabel}-${scopeId}]` });
          } else {
            bucket.push({ start: end, end, text: `[${rawLabel}-${scopeId}]` });
          }
        }
      }
    }
    node.children?.forEach((child) => collectRefEdits(child, bucket, containers));
  };

  const visit = (node, containers = []) => {
    const start = node.position?.start?.offset;
    const end = node.position?.end?.offset;
    const nextContainers = nextContainersFor(markdown, node, containers);
    if (node.type === 'heading' && typeof start === 'number' && typeof end === 'number') {
      const nextDepth = Math.min(6, baseDepth + node.depth);
      const rawHeading = markdown.slice(start, end);
      const atx = rawHeading.match(/^( {0,3})(#{1,6})(?=[ \t]|$)/);
      if (atx) {
        const hashStart = start + atx[1].length;
        edits.push({ start: hashStart, end: hashStart + atx[2].length, text: '#'.repeat(nextDepth) });
        node.children?.forEach((child) => collectRefEdits(child, edits, containers));
      } else {
        const firstChild = node.children?.[0];
        const lastChild = node.children?.[node.children.length - 1];
        const innerStart = firstChild?.position?.start?.offset ?? start;
        const innerEnd = lastChild?.position?.end?.offset ?? start;
        const innerEdits = [];
        node.children?.forEach((child) => {
          collectRefEdits(child, innerEdits, containers);
          collectHardBreakSlashEdits(markdown, child, innerEdits);
        });
        const rawInner = applySourceEdits(markdown.slice(innerStart, innerEnd), innerEdits, innerStart);
        let singleLine = collapseContainerLines(rawInner, containers).trim();
        singleLine = singleLine.replace(/(^|[ \t])(#+)$/, (_, space, hashes) => `${space}\\${hashes}`);
        // A definition directly before a Setext heading can shift the parser's reported start.
        // Recompute the start from the first child to keep the preceding definition intact.
        const hLineStart = markdown.lastIndexOf('\n', innerStart - 1) + 1;
        const hLineEndRaw = markdown.indexOf('\n', innerStart);
        const hLine = markdown.slice(hLineStart, hLineEndRaw === -1 ? markdown.length : hLineEndRaw);
        const after = advanceContainers(hLine, containers, hLineStart);
        const replaceStart = Math.max(start, hLineStart + after.idx);
        const missingPrefix = containers
          .slice(after.matched)
          .map((c) => (c.type === 'blockquote' ? '> ' : ' '.repeat(c.width)))
          .join('');
        const lead = markdown.slice(replaceStart, innerStart);
        const indent = !missingPrefix && after.carry === 0 && /^ {0,3}$/.test(lead) ? lead : '';
        edits.push({
          start: replaceStart,
          end,
          text: `${missingPrefix}${indent}${'#'.repeat(nextDepth)} ${singleLine}`
        });
      }
      return;
    }
    if (
      scopeId &&
      (node.type === 'footnoteDefinition' || node.type === 'definition') &&
      typeof start === 'number' &&
      typeof end === 'number'
    ) {
      const span = findDefBracketSpan(markdown, start, end);
      if (span) {
        const insertAt = findLabelInsertAt(markdown, span.open + 1, span.close, containers);
        edits.push({ start: insertAt, end: insertAt, text: `-${scopeId}` });
        if (node.type === 'footnoteDefinition') {
          const lineStart = markdown.lastIndexOf('\n', start - 1) + 1;
          const lineEndRaw = markdown.indexOf('\n', start);
          const lineEnd = lineEndRaw === -1 ? markdown.length : lineEndRaw;
          const afterColon = span.close + 1 + (markdown[span.close + 1] === ':' ? 1 : 0);
          collectFootnoteOpeningTabEdits(markdown, lineStart, afterColon, lineEnd, edits);
        }
      }
      if (node.type === 'definition') return;
    }
    if (node.type === 'footnoteReference' || node.type === 'linkReference' || node.type === 'imageReference') {
      collectRefEdits(node, edits, containers);
      return;
    }
    node.children?.forEach((child) => visit(child, nextContainers));
  };
  visit(tree);
  const out = applySourceEdits(markdown, edits);
  return wrapsAcrossBoundary(out) ? wrapAsFencedMarkdown(markdown) : out;
}

const elements = {
  root: null,
  paragraph: 'p',
  blockquote: 'blockquote',
  thematicBreak: 'hr',
  emphasis: 'em',
  strong: 'strong',
  delete: 'del',
  inlineCode: 'code',
  break: 'br',
  listItem: 'li',
  tableRow: 'tr',
  tableCell: 'td'
};

export const codeIsLatex = (language) => /^latex$/i.test(language ?? '');

const PACKED_COURSE_LINK = /^#([a-z0-9][a-z0-9-]*\.html)(?:\/([a-z][a-z0-9-]*))?$/;

export function courseNoteLink(url) {
  return (
    /^(?:[a-z0-9][a-z0-9-]*\.html(?:#[a-z][a-z0-9-]*)?|#[a-z][a-z0-9-]*)$/.test(url) || PACKED_COURSE_LINK.test(url)
  );
}

export function linkAllowed(url) {
  return courseNoteLink(url) || (/^(?:https?:\/\/|mailto:)/i.test(url) && !/[\u0000-\u0020\u007f<>]/.test(url));
}

/** Only constructs that round-trip through the editor and need no external resources. */
export function richTree(node) {
  if (node.type === 'html') return isSafeHtmlBreak(node.value);
  if (node.type === 'link' && !linkAllowed(node.url)) return false;
  if (node.type === 'code' && (codeIsLatex(node.lang) || node.meta)) return false;
  if (
    !Object.hasOwn(elements, node.type) &&
    !['text', 'heading', 'list', 'table', 'code', 'link', 'inlineMath', 'math'].includes(node.type)
  )
    return false;
  return !node.children || node.children.every(richTree);
}

export function equivalentMarkdown(first, second) {
  const serialize = (tree) => JSON.stringify(tree, (key, value) => (key === 'position' ? undefined : value));
  return serialize(first) === serialize(second);
}

const ASCII_PUNCT_RE = /^[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]$/;

function escapeMdLiteral(text) {
  return text.replace(/[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/g, '\\$&');
}

function countPrecedingBackslashes(text, index) {
  let count = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i -= 1) count += 1;
  return count;
}

function findUnescapedPair(source, from, limit, open, close) {
  const ranges = [];
  let i = from;
  while (i < limit) {
    if (source.startsWith(open, i) && countPrecedingBackslashes(source, i) % 2 === 0) {
      let j = i + open.length;
      let found = -1;
      while (j < limit) {
        if (source.startsWith(close, j) && countPrecedingBackslashes(source, j) % 2 === 0) {
          found = j + close.length;
          break;
        }
        j += 1;
      }
      if (found !== -1) {
        const slice = source.slice(i, found);
        if (!/\n[ \t]*\n/.test(slice) && !/\n[ \t]*>/.test(slice)) {
          ranges.push({ start: i, end: found, raw: slice });
          i = found;
          continue;
        }
      }
    }
    i += 1;
  }
  return ranges;
}

function mapTextValueOffsets(rawSlice) {
  const map = [];
  let value = '';
  for (let i = 0; i < rawSlice.length;) {
    if (rawSlice[i] === '\\' && i + 1 < rawSlice.length && ASCII_PUNCT_RE.test(rawSlice[i + 1])) {
      map.push(i);
      value += rawSlice[i + 1];
      i += 2;
      continue;
    }
    map.push(i);
    value += rawSlice[i];
    i += 1;
  }
  map.push(rawSlice.length);
  return { value, map };
}

function pushQueue(map, key, value) {
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  list.push(value);
}

function cloneQueues(map) {
  return map ? new Map([...map.entries()].map(([key, list]) => [key, [...list]])) : null;
}

function collectBackslashMathSpans(text, tree) {
  const excluded = [];
  const candidates = [];
  const walk = (node) => {
    const start = node.position?.start?.offset;
    const end = node.position?.end?.offset;
    if (
      (node.type === 'code' ||
        node.type === 'inlineCode' ||
        node.type === 'math' ||
        node.type === 'inlineMath' ||
        node.type === 'html') &&
      typeof start === 'number' &&
      typeof end === 'number'
    ) {
      excluded.push([start, end]);
      return;
    }
    if (node.type === 'blockquote' && node.children?.[0]?.type === 'paragraph') {
      const firstInline = node.children[0].children?.[0];
      const fs = firstInline?.position?.start?.offset;
      const fe = firstInline?.position?.end?.offset;
      if (firstInline?.type === 'text' && typeof fs === 'number' && typeof fe === 'number') {
        const rawHead = text.slice(fs, fe);
        const escMatch = /^\\\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\\\](?=[ \t]*(?:\r?\n|$))/i.exec(rawHead);
        if (escMatch) excluded.push([fs, fs + escMatch[0].length]);
      }
    }
    if (
      (node.type === 'paragraph' || node.type === 'heading' || node.type === 'tableCell') &&
      typeof start === 'number' &&
      typeof end === 'number'
    ) {
      candidates.push({ start, end, type: node.type });
    }
    node.children?.forEach(walk);
  };
  walk(tree);
  const overlapsExcluded = (start, end) => excluded.some(([a, b]) => start < b && end > a);
  const spans = [];
  for (const cand of candidates) {
    const found = [
      ...findUnescapedPair(text, cand.start, cand.end, '\\(', '\\)').map((s) => ({ ...s, kind: 'inline' })),
      ...findUnescapedPair(text, cand.start, cand.end, '\\[', '\\]').map((s) => ({ ...s, kind: 'block' }))
    ].sort((a, b) => a.start - b.start);
    let cursor = cand.start;
    for (const span of found) {
      if (span.start < cursor || overlapsExcluded(span.start, span.end)) continue;
      const standalone =
        cand.type === 'paragraph' &&
        text.slice(cand.start, span.start).trim() === '' &&
        text.slice(span.end, cand.end).trim() === '';
      spans.push({ ...span, standalone });
      cursor = span.end;
    }
  }
  return spans;
}

function mdastText(node) {
  if (!node) return '';
  if (typeof node.value === 'string') return node.value;
  return (node.children ?? []).map(mdastText).join('');
}

/* Expand backslash-delimited math for display without modifying source. */
function expandBackslashMathForPreview(source) {
  const text = String(source ?? '');
  if (!text.includes('\\(') && !text.includes('\\[')) return text;
  const tree = parser.parse(text);
  const spans = collectBackslashMathSpans(text, tree);
  if (!spans.length) return text;
  const edits = [];
  for (const span of spans) {
    const inner = span.raw.slice(2, -2);
    const trimmed = inner.trim();
    if (span.kind === 'inline' && canMapInlineBackslashMath(inner, text[span.end])) {
      edits.push({ start: span.start, end: span.end, text: `$${trimmed}$` });
    } else if (span.kind === 'block' && canMapBlockBackslashMath(inner, span.standalone)) {
      edits.push({ start: span.start, end: span.end, text: `$$\n${trimmed}\n$$` });
    }
  }
  return applySourceEdits(text, edits);
}

/* Preserve Typora extensions around the standard GFM parser. Do not reinterpret literal escapes as syntax. */
export function protectTyporaSource(source) {
  const text = String(source ?? '');
  const tree = parser.parse(text);
  const tildeQueues = new Map();
  const strikeEvents = [];
  const inlineMathEvents = [];
  const blockMathEvents = [];
  const breakQueue = [];
  const alertEvents = [];
  const rawSubEvents = [];
  const edits = [];
  const literalRaws = [];
  const literalMathEvents = [];
  const subEscapedCounts = new Map();
  let hasHtmlBreak = false;
  let hasSubscript = false;
  let hasAlert = false;
  const escapedAlerts = new Set();

  const collect = (node, parent = null, index = -1) => {
    const start = node.position?.start?.offset;
    const end = node.position?.end?.offset;
    if (node.type === 'code' || node.type === 'inlineCode') return;
    if (node.type === 'inlineMath' && typeof start === 'number') {
      const key = String(node.value ?? '').trim();
      if (text.slice(start, end).startsWith('$$')) {
        blockMathEvents.push({ pos: start, key, style: 'dollar', raw: null });
      } else {
        inlineMathEvents.push({ pos: start, key, style: 'dollar', raw: null });
      }
      return;
    }
    if (node.type === 'math' && typeof start === 'number') {
      blockMathEvents.push({ pos: start, key: String(node.value ?? '').trim(), style: 'dollar', raw: null });
      return;
    }
    if (node.type === 'break') {
      breakQueue.push({ kind: 'break', raw: null });
      return;
    }
    if (node.type === 'html' && typeof start === 'number' && typeof end === 'number') {
      if (isSafeHtmlBreak(node.value) && parent?.children && index >= 0 && index < parent.children.length - 1) {
        const after = text.slice(end);
        const nl = after.match(/^\r?\n/)?.[0] ?? '';
        const raw = text.slice(start, end + nl.length);
        edits.push({ start, end: end + nl.length, text: '  \n' });
        breakQueue.push({ kind: 'html', raw });
        hasHtmlBreak = true;
      }
      return;
    }
    if (node.type === 'blockquote' && node.children?.[0]?.type === 'paragraph') {
      const firstInline = node.children[0].children?.[0];
      if (firstInline?.type === 'text') {
        const fs = firstInline.position?.start?.offset;
        const fe = firstInline.position?.end?.offset;
        const match = ALERT_MARKER_RE.exec(firstInline.value);
        if (match && typeof fs === 'number' && typeof fe === 'number') {
          const rawHead = text.slice(fs, fe);
          const escaped = rawHead.startsWith('\\[!');
          alertEvents.push({ marker: match[0], escaped });
          if (escaped) escapedAlerts.add(match[0]);
          else hasAlert = true;
        }
      }
    }
    if (node.type === 'text' && typeof start === 'number' && typeof end === 'number') {
      const rawSlice = text.slice(start, end);
      if (rawSlice.includes('~')) {
        const { value, map } = mapTextValueOffsets(rawSlice);
        for (const span of findInlineExtensionSpans(value, { includeSub: true, flat: true })) {
          if (span.type !== 'sub') continue;
          const absFrom = start + map[span.from];
          const absTo = start + map[span.to];
          const orig = rawSlice.slice(map[span.from], map[span.to]);
          const plain = value.slice(span.from, span.to);
          const escaped = orig !== plain && orig.includes('\\~');
          rawSubEvents.push({ pos: absFrom, end: absTo, plain, raw: escaped ? orig : null });
          if (escaped) subEscapedCounts.set(plain, (subEscapedCounts.get(plain) ?? 0) + 1);
        }
      }
    }
    if (node.type === 'delete' && typeof start === 'number' && typeof end === 'number') {
      const raw = text.slice(start, end);
      const isDouble = raw.startsWith('~~') && raw.endsWith('~~') && raw.length >= 4;
      const isSingle = !isDouble && raw.startsWith('~') && raw.endsWith('~') && raw.length >= 2;
      if (isSingle || isDouble) {
        const delim = isSingle ? '~' : '~~';
        const inner = raw.slice(delim.length, raw.length - delim.length);
        if (isSingle && isTyporaSubscript(text, start, end, inner)) {
          edits.push({ start, end, text: `\\~${inner}\\~` });
          rawSubEvents.push({ pos: start, end, plain: mapTextValueOffsets(raw).value, raw: null });
          hasSubscript = true;
          return;
        }
        pushQueue(tildeQueues, inner, delim);
        strikeEvents.push({ text: mdastText(node), delim });
      }
    }
    node.children?.forEach((child, idx) => collect(child, node, idx));
  };
  collect(tree);

  const mathSpans = collectBackslashMathSpans(text, tree);
  let hasParenMath = false;
  let hasBracketMath = false;
  for (const span of mathSpans) {
    const inner = span.raw.slice(2, -2);
    const trimmed = inner.trim();
    if (span.kind === 'inline' && canMapInlineBackslashMath(inner, text[span.end])) {
      edits.push({ start: span.start, end: span.end, text: `$${trimmed}$` });
      inlineMathEvents.push({ pos: span.start, key: trimmed, style: 'paren', raw: span.raw });
      hasParenMath = true;
    } else if (span.kind === 'block' && canMapBlockBackslashMath(inner, span.standalone)) {
      edits.push({ start: span.start, end: span.end, text: `$$\n${trimmed}\n$$` });
      blockMathEvents.push({ pos: span.start, key: trimmed, style: 'bracket', raw: span.raw });
      hasBracketMath = true;
    } else {
      edits.push({ start: span.start, end: span.end, text: escapeMdLiteral(span.raw) });
      literalRaws.push(span.raw);
      literalMathEvents.push({ pos: span.start, end: span.end, raw: span.raw });
    }
  }

  inlineMathEvents.sort((a, b) => a.pos - b.pos);
  blockMathEvents.sort((a, b) => a.pos - b.pos);
  literalMathEvents.sort((a, b) => a.pos - b.pos);
  const subEvents = rawSubEvents
    .filter((ev) => !literalMathEvents.some((m) => ev.pos < m.end && ev.end > m.pos))
    .sort((a, b) => a.pos - b.pos);

  const inlineMathQueues = hasParenMath ? new Map() : null;
  if (inlineMathQueues) {
    for (const ev of inlineMathEvents) pushQueue(inlineMathQueues, ev.key, ev);
  }
  const blockMathQueues = hasBracketMath ? new Map() : null;
  if (blockMathQueues) {
    for (const ev of blockMathEvents) pushQueue(blockMathQueues, ev.key, ev);
  }

  const hasSingleTilde = [...tildeQueues.values()].some((queue) => queue.includes('~'));
  const hasEscapedSub = subEvents.some((ev) => ev.raw !== null);
  const hasEscapedAlert = alertEvents.some((ev) => ev.escaped);
  const protectedText = applySourceEdits(text, edits);

  return {
    text: protectedText,
    active:
      hasSingleTilde ||
      hasSubscript ||
      hasEscapedSub ||
      hasParenMath ||
      hasBracketMath ||
      hasHtmlBreak ||
      hasAlert ||
      hasEscapedAlert ||
      literalRaws.length > 0,
    needsSeeding:
      hasEscapedSub ||
      hasSingleTilde ||
      hasParenMath ||
      hasBracketMath ||
      hasHtmlBreak ||
      hasEscapedAlert ||
      literalMathEvents.length > 0,
    alwaysUnescapeNewSubs: true,
    tildeQueues: hasSingleTilde ? tildeQueues : null,
    inlineMathQueues,
    blockMathQueues,
    breakQueue: hasHtmlBreak ? breakQueue : null,
    hasAlert,
    escapedAlerts,
    subEscapedCounts,
    mathRaws: literalRaws,
    subEvents,
    strikeEvents,
    inlineMathEvents,
    blockMathEvents,
    breakEvents: breakQueue,
    alertEvents,
    literalMathEvents
  };
}

/* Find non-overlapping literal math occurrences in source order. */
export function findLiteralMathOccurrences(text, needles) {
  if (!needles.length || !text) return [];
  const hits = [];
  let cursor = 0;
  while (cursor < text.length) {
    let bestPos = Infinity;
    let bestRaw = '';
    for (const raw of needles) {
      if (!raw) continue;
      const pos = text.indexOf(raw, cursor);
      if (pos !== -1 && (pos < bestPos || (pos === bestPos && raw.length > bestRaw.length))) {
        bestPos = pos;
        bestRaw = raw;
      }
    }
    if (!bestRaw) break;
    hits.push({ from: bestPos, to: bestPos + bestRaw.length, raw: bestRaw });
    cursor = bestPos + bestRaw.length;
  }
  return hits;
}

/* Recover syntax using live per-instance provenance. Stop automatic saves on ambiguity. */
export function restoreTyporaSourceChecked(serialized, state, liveProvenance = null) {
  if (!state && !liveProvenance) return { ok: true, markdown: serialized };
  if (liveProvenance) {
    const live = liveProvenance;
    const needles = live.literalNeedles ?? [];
    const tree = parser.parse(serialized);
    const edits = [];
    let subIdx = 0;
    let strikeIdx = 0;
    let inlineMathIdx = 0;
    let blockMathIdx = 0;
    let breakIdx = 0;
    let alertIdx = 0;
    let litMathIdx = 0;
    let mismatch = null;
    const fail = (reason) => {
      if (!mismatch) mismatch = reason;
    };

    const visit = (node) => {
      if (mismatch) return;
      const start = node.position?.start?.offset;
      const end = node.position?.end?.offset;
      if (node.type === 'code' || node.type === 'inlineCode') return;
      if (node.type === 'inlineMath' && typeof start === 'number' && typeof end === 'number') {
        const key = String(node.value ?? '').trim();
        if (serialized.slice(start, end).startsWith('$$')) {
          const entry = live.blockMath[blockMathIdx++];
          if (!entry || entry.key !== key) return fail('block-math-mismatch');
          if (entry.raw) edits.push({ start, end, text: entry.raw });
        } else {
          const entry = live.inlineMath[inlineMathIdx++];
          if (!entry || entry.key !== key) return fail('inline-math-mismatch');
          if (entry.raw) edits.push({ start, end, text: entry.raw });
        }
        return;
      }
      if (node.type === 'math' && typeof start === 'number' && typeof end === 'number') {
        const key = String(node.value ?? '').trim();
        const entry = live.blockMath[blockMathIdx++];
        if (!entry || entry.key !== key) return fail('block-math-mismatch');
        if (entry.raw) edits.push({ start, end, text: entry.raw });
        return;
      }
      if (node.type === 'break' && typeof start === 'number' && typeof end === 'number') {
        const entry = live.breaks[breakIdx++];
        if (!entry) return fail('break-mismatch');
        if (entry.raw) edits.push({ start, end, text: entry.raw });
        return;
      }
      if (node.type === 'blockquote' && node.children?.[0]?.type === 'paragraph') {
        const firstInline = node.children[0].children?.[0];
        if (firstInline?.type === 'text') {
          const fs = firstInline.position?.start?.offset;
          const fe = firstInline.position?.end?.offset;
          const match = ALERT_MARKER_RE.exec(firstInline.value);
          if (match && typeof fs === 'number' && typeof fe === 'number') {
            const entry = live.alerts[alertIdx++];
            if (!entry || entry.marker !== match[0]) return fail('alert-mismatch');
            const rawSlice = serialized.slice(fs, fe);
            const { map } = mapTextValueOffsets(rawSlice);
            const rawFrom = fs + map[0];
            const rawTo = fs + map[match[0].length];
            const cur = serialized.slice(rawFrom, rawTo);
            if (!entry.escaped && cur !== match[0]) {
              edits.push({ start: rawFrom, end: rawTo, text: match[0] });
            } else if (entry.escaped && cur === match[0]) {
              edits.push({ start: rawFrom, end: rawTo, text: `\\${match[0].slice(0, -1)}\\]` });
            }
          }
        }
      }
      if (node.type === 'delete' && typeof start === 'number' && typeof end === 'number') {
        const entry = live.strikeDelims[strikeIdx++];
        const delText = mdastText(node);
        if (!entry || entry.text !== delText) return fail('strike-mismatch');
        const raw = serialized.slice(start, end);
        if (entry.delim === '~' && raw.startsWith('~~') && raw.endsWith('~~') && raw.length >= 4) {
          const inner = raw.slice(2, -2);
          if (!inner.startsWith('~') && !inner.endsWith('~') && !/(^|[^\\])(\\\\)*~/.test(inner)) {
            edits.push({ start, end: start + 2, text: '~' });
            edits.push({ start: end - 2, end, text: '~' });
          }
        }
      }
      if (node.type === 'text' && typeof start === 'number' && typeof end === 'number') {
        const rawSlice = serialized.slice(start, end);
        if (needles.length || rawSlice.includes('~')) {
          const { value, map } = mapTextValueOffsets(rawSlice);
          const claimed = [];
          if (needles.length) {
            for (const hit of findLiteralMathOccurrences(value, needles)) {
              const entry = live.literalMath[litMathIdx++];
              if (!entry || entry.raw !== hit.raw) return fail('literal-math-mismatch');
              if (entry.restore) {
                const rawFrom = start + map[hit.from];
                const rawTo = start + map[hit.to];
                claimed.push([rawFrom, rawTo]);
                if (serialized.slice(rawFrom, rawTo) !== hit.raw) {
                  edits.push({ start: rawFrom, end: rawTo, text: hit.raw });
                }
              }
            }
          }
          if (value.includes('~')) {
            for (const span of findInlineExtensionSpans(value, { includeSub: true, flat: true })) {
              if (span.type !== 'sub') continue;
              const rawFrom = start + map[span.from];
              const rawTo = start + map[span.to];
              if (claimed.some(([a, b]) => rawFrom < b && rawTo > a)) continue;
              const plain = value.slice(span.from, span.to);
              const entry = live.subTokens[subIdx++];
              if (!entry || entry.plain !== plain) return fail('sub-mismatch');
              const want = entry.raw ?? plain;
              if (serialized.slice(rawFrom, rawTo) !== want) {
                edits.push({ start: rawFrom, end: rawTo, text: want });
              }
            }
          }
        }
      }
      node.children?.forEach(visit);
    };
    visit(tree);
    if (!mismatch) {
      if (subIdx !== live.subTokens.length) fail('sub-count');
      else if (strikeIdx !== live.strikeDelims.length) fail('strike-count');
      else if (inlineMathIdx !== live.inlineMath.length) fail('inline-math-count');
      else if (blockMathIdx !== live.blockMath.length) fail('block-math-count');
      else if (breakIdx !== live.breaks.length) fail('break-count');
      else if (alertIdx !== live.alerts.length) fail('alert-count');
      else if (litMathIdx !== live.literalMath.length) fail('literal-math-count');
    }
    if (mismatch) return { ok: false, markdown: serialized, reason: mismatch };
    return { ok: true, markdown: applySourceEdits(serialized, edits) };
  }

  const mayHaveEscapedSub = serialized.includes('\\~');
  const mayHaveEscapedAlert = state.hasAlert || serialized.includes('\\[!');
  if (!state.active && !mayHaveEscapedSub && !mayHaveEscapedAlert) return { ok: true, markdown: serialized };
  const tree = parser.parse(serialized);
  const edits = [];
  const queues = cloneQueues(state.tildeQueues);
  const inlineMathQueues = cloneQueues(state.inlineMathQueues);
  const blockMathQueues = cloneQueues(state.blockMathQueues);
  const breakQueue = state.breakQueue ? [...state.breakQueue] : null;
  const remainingMath = [...(state.mathRaws ?? [])];
  const keepEscapedSubs = new Map(state.subEscapedCounts ?? []);

  const visit = (node) => {
    const start = node.position?.start?.offset;
    const end = node.position?.end?.offset;
    if (node.type === 'code' || node.type === 'inlineCode') return;
    if (node.type === 'inlineMath' && typeof start === 'number' && typeof end === 'number') {
      if (inlineMathQueues) {
        const key = String(node.value ?? '').trim();
        const entry = inlineMathQueues.get(key)?.shift();
        if (entry?.style === 'paren') {
          edits.push({ start, end, text: entry.raw });
          return;
        }
      }
      if (blockMathQueues && serialized.slice(start, end).startsWith('$$')) {
        const key = String(node.value ?? '').trim();
        const entry = blockMathQueues.get(key)?.shift();
        if (entry?.style === 'bracket') edits.push({ start, end, text: entry.raw });
      }
      return;
    }
    if (node.type === 'math' && typeof start === 'number' && typeof end === 'number') {
      if (blockMathQueues) {
        const key = String(node.value ?? '').trim();
        const entry = blockMathQueues.get(key)?.shift();
        if (entry?.style === 'bracket') edits.push({ start, end, text: entry.raw });
      }
      return;
    }
    if (breakQueue && node.type === 'break' && typeof start === 'number' && typeof end === 'number') {
      const entry = breakQueue.shift();
      if (entry?.kind === 'html') edits.push({ start, end, text: entry.raw });
      return;
    }
    if (node.type === 'blockquote' && node.children?.[0]?.type === 'paragraph') {
      const firstInline = node.children[0].children?.[0];
      if (firstInline?.type === 'text') {
        const fs = firstInline.position?.start?.offset;
        const fe = firstInline.position?.end?.offset;
        const match = ALERT_MARKER_RE.exec(firstInline.value);
        if (match && typeof fs === 'number' && typeof fe === 'number' && !state.escapedAlerts?.has(match[0])) {
          const rawSlice = serialized.slice(fs, fe);
          const { map } = mapTextValueOffsets(rawSlice);
          const rawFrom = fs + map[0];
          const rawTo = fs + map[match[0].length];
          if (serialized.slice(rawFrom, rawTo) !== match[0]) {
            edits.push({ start: rawFrom, end: rawTo, text: match[0] });
          }
        }
      }
    }
    if (queues && node.type === 'delete' && typeof start === 'number' && typeof end === 'number') {
      const raw = serialized.slice(start, end);
      if (raw.startsWith('~~') && raw.endsWith('~~') && raw.length >= 4) {
        const inner = raw.slice(2, -2);
        const queue = queues.get(inner);
        const delim = queue?.length ? queue.shift() : '~~';
        if (delim === '~' && !inner.startsWith('~') && !inner.endsWith('~') && !/(^|[^\\])(\\\\)*~/.test(inner)) {
          edits.push({ start, end: start + 2, text: '~' });
          edits.push({ start: end - 2, end, text: '~' });
        }
      }
    }
    if (node.type === 'text' && typeof start === 'number' && typeof end === 'number') {
      const rawSlice = serialized.slice(start, end);
      const { value, map } = mapTextValueOffsets(rawSlice);
      const claimed = [];
      if (remainingMath.length) {
        let cursor = 0;
        while (cursor < value.length && remainingMath.length) {
          let bestIdx = -1;
          let bestPos = Infinity;
          for (let k = 0; k < remainingMath.length; k += 1) {
            const pos = value.indexOf(remainingMath[k], cursor);
            if (pos !== -1 && pos < bestPos) {
              bestPos = pos;
              bestIdx = k;
            }
          }
          if (bestIdx === -1) break;
          const target = remainingMath.splice(bestIdx, 1)[0];
          const rawFrom = start + map[bestPos];
          const rawTo = start + map[bestPos + target.length];
          claimed.push([rawFrom, rawTo]);
          if (serialized.slice(rawFrom, rawTo) !== target) {
            edits.push({ start: rawFrom, end: rawTo, text: target });
          }
          cursor = bestPos + target.length;
        }
      }
      if (rawSlice.includes('\\~')) {
        for (const span of findInlineExtensionSpans(value, { includeSub: true, flat: true })) {
          if (span.type !== 'sub') continue;
          const rawFrom = start + map[span.from];
          const rawTo = start + map[span.to];
          if (claimed.some(([a, b]) => rawFrom < b && rawTo > a)) continue;
          const rawToken = serialized.slice(rawFrom, rawTo);
          const plain = value.slice(span.from, span.to);
          if (rawToken === plain) continue;
          const kept = keepEscapedSubs.get(plain) ?? 0;
          if (kept > 0) {
            keepEscapedSubs.set(plain, kept - 1);
            continue;
          }
          edits.push({ start: rawFrom, end: rawTo, text: plain });
        }
      }
    }
    node.children?.forEach(visit);
  };
  visit(tree);
  return { ok: true, markdown: applySourceEdits(serialized, edits) };
}

export function restoreTyporaSource(serialized, state, liveProvenance = null) {
  return restoreTyporaSourceChecked(serialized, state, liveProvenance).markdown;
}

/* Render a personal revision as inline content or a fragment of blocks. */
export function previewRevision(source) {
  const tree = markdownTree(source);
  if (!tree.children.length || !richTree(tree)) return null;
  const parent = document.createElement('div');
  previewMarkdown(parent, source);
  const content = document.createDocumentFragment();
  if (
    tree.children.length === 1 &&
    tree.children[0].type === 'paragraph' &&
    parent.children.length === 1 &&
    parent.firstElementChild?.localName === 'p'
  ) {
    content.append(...parent.firstElementChild.childNodes);
    return { mode: 'inline', content };
  }
  content.append(...parent.childNodes);
  return { mode: 'blocks', content };
}

export function previewParagraph(source) {
  const tree = markdownTree(source);
  if (tree.children.length !== 1 || tree.children[0].type !== 'paragraph' || !richTree(tree)) return null;
  const rendered = previewRevision(source);
  return rendered?.mode === 'inline' ? rendered.content : null;
}

function previewCodeBlock(value, lang) {
  const wrap = document.createElement('div');
  wrap.className = 'zx-note-codeblock';
  const bar = document.createElement('div');
  bar.className = 'zx-note-codebar';
  const badge = document.createElement('span');
  badge.textContent = (lang || 'text').toUpperCase();
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'zx-note-codecopy';
  copy.textContent = '复制';
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(value);
      copy.textContent = '已复制';
      setTimeout(() => {
        copy.textContent = '复制';
      }, 1400);
    } catch {
      copy.textContent = '复制失败';
    }
  });
  bar.append(badge, copy);
  const pre = document.createElement('pre');
  const code = document.createElement('code');
  colorNoteCode(code, value, lang);
  pre.append(code);
  wrap.append(bar, pre);
  return wrap;
}

function appendTextWithExtensions(container, text) {
  const spans = findInlineExtensionSpans(text);
  if (!spans.length) {
    container.append(text);
    return;
  }
  let cursor = 0;
  for (const span of spans) {
    if (span.from > cursor) container.append(text.slice(cursor, span.from));
    const el = document.createElement(span.type);
    if (span.type === 'mark') appendTextWithExtensions(el, span.rawValue);
    else el.textContent = span.value;
    container.append(el);
    cursor = span.to;
  }
  if (cursor < text.length) container.append(text.slice(cursor));
}

/* Pair highlight delimiters across inline nodes after rendering. */
function wrapCrossNodeMarks(container) {
  const tokens = [];
  for (const child of [...container.childNodes]) {
    if (child.nodeType !== 3 || !child.data.includes('==')) continue;
    const prevChar = child.previousSibling?.textContent?.slice(-1) ?? '';
    const nextChar = child.nextSibling?.textContent?.[0] ?? '';
    for (const d of findBoundaryMarkDelims(child.data, prevChar, nextChar)) tokens.push({ node: child, ...d });
  }
  if (tokens.length < 2) return;
  const pairs = [];
  const stack = [];
  for (const tok of tokens) {
    if (tok.canClose && stack.length) {
      const open = stack.pop();
      if (open.node !== tok.node) pairs.push([open, tok]);
      continue;
    }
    if (tok.canOpen) stack.push(tok);
  }
  for (const [open, close] of pairs.reverse()) {
    if (open.node.parentNode !== container || close.node.parentNode !== container) continue;
    const afterClose = close.node.splitText(close.pos + 2);
    close.node.data = close.node.data.slice(0, close.pos);
    const openTail = open.node.splitText(open.pos + 2);
    open.node.data = open.node.data.slice(0, open.pos);
    const mark = document.createElement('mark');
    let cur = openTail;
    while (cur && cur !== afterClose) {
      const next = cur.nextSibling;
      mark.append(cur);
      cur = next;
    }
    container.insertBefore(mark, afterClose);
  }
}

export function renderMathFencePreview(value) {
  const box = document.createElement('div');
  box.className = 'zx-note-math';
  globalThis.katex.render(value, box, {
    displayMode: true,
    trust: false,
    throwOnError: false,
    strict: 'ignore'
  });
  return box;
}

export function renderLegacyDiagramPreview(language, value, host, { debounce = 0, onConvert } = {}) {
  const converted = convertLegacyDiagram(language, value);
  if (!converted || !isSafeMermaidSource(converted)) return null;
  const wrap = document.createElement('div');
  wrap.className = 'zx-note-legacy-diagram';
  const bar = document.createElement('div');
  bar.className = 'zx-note-legacy-bar';
  const label = document.createElement('span');
  label.textContent = `Typora ${language.trim().toLowerCase()} 兼容渲染（原源文未改动）`;
  bar.append(label);
  if (onConvert) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'zx-note-codecopy';
    btn.textContent = '转为 Mermaid';
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      onConvert(converted, wrap);
    });
    bar.append(btn);
  }
  wrap.append(bar, mermaidPreview(converted, host, { debounce }));
  return wrap;
}

/** Render Markdown as DOM. Unhandled syntax stays visible, and files/images are never loaded. */
export function previewMarkdown(parent, source) {
  const expanded = expandBackslashMathForPreview(source);

  const tree = markdownTree(expanded);
  const definitions = new Map();
  const footnotes = new Map();
  const references = new Map();
  const headings = [];
  const contents = [];
  function collect(node) {
    if (node.type === 'definition' || node.type === 'footnoteDefinition') {
      const index = node.type === 'definition' ? definitions : footnotes;
      if (!index.has(node.identifier)) index.set(node.identifier, node);
    }
    node.children?.forEach(collect);
  }
  collect(tree);
  function jumpButton(text, target, description) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'zx-note-jump';
    button.textContent = text;
    if (description) button.setAttribute('aria-label', description);
    button.addEventListener('click', () => {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest' });
    });
    return button;
  }

  function append(container, node, table, colIndex = 0) {
    if (node.type === 'definition' || node.type === 'footnoteDefinition') return;
    if (node.type === 'linkReference' && definitions.has(node.identifier)) {
      const { url, title } = definitions.get(node.identifier);
      append(container, { ...node, type: 'link', url, title }, table);
      return;
    }
    if (node.type === 'footnoteReference' && footnotes.has(node.identifier)) {
      let item = references.get(node.identifier);
      if (!item) {
        item = { target: document.createElement('li'), number: references.size + 1, links: [] };
        item.target.tabIndex = -1;
        references.set(node.identifier, item);
      }
      const sup = document.createElement('sup');
      const link = jumpButton(String(item.number), item.target, `查看脚注 ${item.number}`);
      item.links.push(link);
      sup.append(link);
      container.append(sup);
      return;
    }
    if (
      node.type === 'paragraph' &&
      node.children.length === 1 &&
      node.children[0].type === 'text' &&
      /^\[toc\]$/i.test(expanded.slice(node.position.start.offset, node.position.end.offset).trim())
    ) {
      const nav = document.createElement('nav');
      nav.setAttribute('aria-label', '笔记目录');
      nav.className = 'zx-note-toc';
      contents.push(nav);
      container.append(nav);
      return;
    }
    if (node.type === 'text') {
      appendTextWithExtensions(container, node.value);
      return;
    }
    if (node.type === 'html' && isSafeHtmlBreak(node.value)) {
      container.append(document.createElement('br'));
      return;
    }
    if (node.type === 'root') {
      node.children.forEach((child) => append(container, child));
      return;
    }
    let tag = elements[node.type];
    if (node.type === 'delete') {
      const start = node.position?.start?.offset;
      const end = node.position?.end?.offset;
      if (typeof start === 'number' && typeof end === 'number') {
        const raw = expanded.slice(start, end);
        const isDouble = raw.startsWith('~~') && raw.endsWith('~~') && raw.length >= 4;
        const isSingle = !isDouble && raw.startsWith('~') && raw.endsWith('~') && raw.length >= 2;
        if (isSingle && isTyporaSubscript(expanded, start, end, raw.slice(1, -1))) tag = 'sub';
      }
    }
    if (node.type === 'heading') tag = `h${node.depth}`;
    if (node.type === 'list') tag = node.ordered ? 'ol' : 'ul';
    if (node.type === 'code') tag = 'pre';
    if (node.type === 'link') tag = linkAllowed(node.url) ? 'a' : 'span';
    if (node.type === 'table') tag = 'table';
    if (node.type === 'inlineMath' || node.type === 'math') tag = 'span';
    if (node.type === 'tableCell' && table?.header) tag = 'th';
    if (!tag) {
      const { start, end } = node.position;
      container.append(expanded.slice(start.offset, end.offset));
      return;
    }
    if (node.type === 'code') {
      if (isMermaidLanguage(node.lang)) {
        container.append(mermaidPreview(node.value, parent, { debounce: 0 }));
        return;
      }
      if (isMathFence(node.lang)) {
        container.append(renderMathFencePreview(node.value));
        return;
      }
      if (isLegacyDiagramFence(node.lang)) {
        const legacy = renderLegacyDiagramPreview(node.lang, node.value, parent, { debounce: 0 });
        if (legacy) {
          container.append(legacy);
          return;
        }
      }
      container.append(previewCodeBlock(node.value, node.lang));
      return;
    }
    if (node.type === 'blockquote' && node.children?.[0]?.type === 'paragraph') {
      const firstPara = node.children[0];
      const firstInline = firstPara.children?.[0];
      const alertMatch = firstInline?.type === 'text' ? ALERT_MARKER_RE.exec(firstInline.value) : null;
      if (alertMatch) {
        const meta = GITHUB_ALERTS[alertMatch[1].toUpperCase()];
        const quote = document.createElement('blockquote');
        quote.className = 'markdown-alert';
        quote.dataset.alert = meta.kind;
        const heading = document.createElement('p');
        heading.className = 'markdown-alert-title';
        heading.textContent = meta.label;
        quote.append(heading);
        const remainder = firstInline.value.slice(alertMatch[0].length).replace(/^[ \t]*\r?\n+/, '');
        const restInlines = firstPara.children.slice(1);
        const strippedInlines = remainder
          ? [{ ...firstInline, value: remainder }, ...restInlines]
          : restInlines[0]?.type === 'break'
            ? restInlines.slice(1)
            : restInlines;
        if (strippedInlines.length) {
          const bodyP = document.createElement('p');
          strippedInlines.forEach((child) => append(bodyP, child, table));
          wrapCrossNodeMarks(bodyP);
          quote.append(bodyP);
        }
        node.children.slice(1).forEach((child) => append(quote, child, table));
        container.append(quote);
        return;
      }
    }
    const el = document.createElement(tag);
    if (node.type === 'heading') headings.push(el);
    if (tag === 'a') {
      if (courseNoteLink(node.url)) {
        const packed = PACKED_COURSE_LINK.exec(node.url);
        const [file, id] = packed ? [packed[1], packed[2]] : node.url.split('#');
        el.href = ZHIXU.url(file || ZHIXU.file, id);
      } else {
        el.href = node.url;
        el.target = '_blank';
        el.rel = 'noopener noreferrer';
      }
      if (node.title) el.title = node.title;
    }
    if (tag === 'ol' && node.start !== undefined && node.start !== null && node.start !== 1) el.start = node.start;
    if (node.type === 'tableCell') {
      const align = table?.align?.[colIndex];
      if (align === 'left' || align === 'center' || align === 'right') el.dataset.align = align;
    }
    if (tag === 'li' && node.checked !== null && node.checked !== undefined) {
      el.dataset.task = node.checked ? 'done' : 'todo';
      const box = document.createElement('span');
      box.setAttribute('aria-label', node.checked ? '已完成' : '未完成');
      box.textContent = node.checked ? '☑' : '☐';
      const body = document.createElement('div');
      node.children?.forEach((child) => append(body, child, table));
      el.append(box, body);
      container.append(el);
      return;
    }
    if (node.type === 'math' || node.type === 'inlineMath') {
      globalThis.katex.render(node.value, el, {
        displayMode: node.type === 'math',
        trust: false,
        throwOnError: false,
        strict: 'ignore'
      });
    } else if (node.type === 'table') {
      const head = el.createTHead();
      const body = el.createTBody();
      const align = node.align ?? [];
      node.children.forEach((row, index) => append(index === 0 ? head : body, row, { header: index === 0, align }));
    } else if (node.type === 'tableRow') {
      node.children?.forEach((cell, idx) => append(el, cell, table, idx));
    } else if (tag === 'sub' && node.children?.length === 1 && node.children[0].type === 'text') {
      el.textContent = node.children[0].value.replace(UNESCAPE_INLINE_RE, '$1');
    } else if (node.children) {
      node.children.forEach((child) => append(el, child, table));
      if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'tableCell') wrapCrossNodeMarks(el);
    } else if (node.value) {
      el.textContent = node.value;
    }
    container.append(el);
  }

  const fragment = document.createDocumentFragment();
  append(fragment, tree);
  if (references.size) {
    const list = document.createElement('ol');
    list.className = 'zx-note-footnotes';
    list.setAttribute('aria-label', '脚注');
    for (const [key, item] of references) {
      footnotes.get(key).children.forEach((child) => append(item.target, child));
      list.append(item.target);
    }
    for (const item of references.values()) {
      item.links.forEach((link, i) =>
        item.target.append(jumpButton('↩', link, `返回脚注 ${item.number} 的第 ${i + 1} 处引用`))
      );
    }
    fragment.append(list);
  }
  for (const nav of contents) {
    if (!headings.length) nav.textContent = '还没有标题';
    for (const heading of headings) {
      heading.tabIndex = -1;
      const button = jumpButton(heading.textContent, heading);
      button.style.paddingInlineStart = `${Number(heading.localName[1]) - 1}em`;
      nav.append(button);
    }
  }
  for (const table of fragment.querySelectorAll('table')) {
    const wrap = document.createElement('div');
    wrap.className = 'zx-note-table';
    wrap.tabIndex = 0;
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', '笔记表格');
    table.replaceWith(wrap);
    wrap.append(table);
  }
  parent.replaceChildren(fragment);
}
