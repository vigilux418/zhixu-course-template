/* Offline Typora Markdown extensions aligned with mature open-source specs:
 * - ~sub~ / ^sup^ escaping & whitespace rules: markdown-it-sub / markdown-it-sup (MIT) & marktext/muya (MIT)
 * - ==mark== flanking delimiter pairing: markdown-it-mark (MIT) / CommonMark
 * - GitHub alerts ([!NOTE|TIP|IMPORTANT|WARNING|CAUTION]): remark-github-blockquote-alert (MIT)
 * - Legacy sequence / flow fences: bramp/js-sequence-diagrams grammar.jison (BSD) & adrai/flowchart.js (MIT) */

export const GITHUB_ALERTS = {
  NOTE: { kind: 'note', label: '注记' },
  TIP: { kind: 'tip', label: '提示' },
  IMPORTANT: { kind: 'important', label: '重要' },
  WARNING: { kind: 'warning', label: '警告' },
  CAUTION: { kind: 'caution', label: '注意' }
};

export const ALERT_MARKER_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?=[ \t]*(?:\r?\n|$))/i;
export const SAFE_HTML_BREAK_RE = /^<br\s*\/?>$/i;
export const UNESCAPE_INLINE_RE = /\\([ \\!"#$%&'()*+,./:;<=>?@[\]^_`{|}~-])/g;
const UNESCAPED_SPACE_RE = /(^|[^\\])(\\\\)*\s/;

export const isMathFence = (language) => /^math$/i.test((language ?? '').trim());
export const isLegacyDiagramFence = (language) => /^(?:sequence|flow)$/i.test((language ?? '').trim());
export const isSafeHtmlBreak = (raw) => SAFE_HTML_BREAK_RE.test(String(raw ?? '').trim());

/* Keep inline math detection consistent between editing and preview. */
export function canMapInlineBackslashMath(inner, nextChar = '') {
  const trimmed = String(inner ?? '').trim();
  return Boolean(trimmed && !trimmed.includes('$') && !/[\r\n]/.test(trimmed) && !/\d/.test(nextChar ?? ''));
}

/* Only promote display math that occupies its own paragraph. */
export function canMapBlockBackslashMath(inner, standalone = false) {
  const trimmed = String(inner ?? '').trim();
  return Boolean(standalone && trimmed && !trimmed.includes('$$'));
}

const SUB_WORD_CHAR = /[A-Za-z0-9α-ωΑ-Ω]/;
const SUB_SHORT_FORMULA = /^[A-Za-z0-9+\-*/=.,()\\ α-ωΑ-Ω]{1,12}$/;
const UNICODE_PUNCT_RE = /[\p{P}\p{S}]/u;

function isFlankingMark(text, start, end, prevExt = '', nextExt = '') {
  const prev = start > 0 ? text[start - 1] : prevExt;
  const next = end < text.length ? text[end] : nextExt;
  const prevWhite = !prev || /\s/.test(prev);
  const nextWhite = !next || /\s/.test(next);
  const prevPunct = !prevWhite && UNICODE_PUNCT_RE.test(prev);
  const nextPunct = !nextWhite && UNICODE_PUNCT_RE.test(next);
  const leftFlanking = !nextWhite && (!nextPunct || prevWhite || prevPunct);
  const rightFlanking = !prevWhite && (!prevPunct || nextWhite || nextPunct);
  return { canOpen: leftFlanking, canClose: rightFlanking };
}

function isEscapedAt(text, pos) {
  let slashes = 0;
  for (let i = pos - 1; i >= 0 && text[i] === '\\'; i -= 1) slashes += 1;
  return slashes % 2 === 1;
}

/* Distinguish Typora subscripts from single-tilde strikethrough in older notes. */
export function isTyporaSubscript(source, start, end, inner) {
  if (!inner || UNESCAPED_SPACE_RE.test(inner) || /(^|[^\\])(\\\\)*~/.test(inner)) return false;
  const before = start > 0 ? source[start - 1] : '';
  const after = end < source.length ? source[end] : '';
  if (SUB_WORD_CHAR.test(before) || SUB_WORD_CHAR.test(after)) return true;
  return SUB_SHORT_FORMULA.test(inner);
}

/* Match escaped whitespace in subscript and superscript spans. */
function scanSubSup(text, from, to, includeSub) {
  const spans = [];
  for (let i = from; i < to;) {
    if (text[i] === '\\' && i + 1 < to) {
      i += 2;
      continue;
    }
    const ch = text[i];
    const isSup = ch === '^' && text[i - 1] !== '[' && text[i - 1] !== '^' && text[i + 1] !== '^';
    const isSub = includeSub && ch === '~' && text[i - 1] !== '~' && text[i + 1] !== '~';
    if (isSup || isSub) {
      let j = i + 1;
      let found = -1;
      while (j < to) {
        if (text[j] === '\\' && j + 1 < to) {
          j += 2;
          continue;
        }
        if (text[j] === ch) {
          if (text[j + 1] === ch) break;
          found = j;
          break;
        }
        if (/\s/.test(text[j])) break;
        j += 1;
      }
      if (found > i + 1) {
        const rawInner = text.slice(i + 1, found);
        const valid = !UNESCAPED_SPACE_RE.test(rawInner) && (isSup || isTyporaSubscript(text, i, found + 1, rawInner));
        if (valid) {
          spans.push({
            type: isSup ? 'sup' : 'sub',
            from: i,
            to: found + 1,
            innerFrom: i + 1,
            innerTo: found,
            rawValue: rawInner,
            value: rawInner.replace(UNESCAPE_INLINE_RE, '$1')
          });
          i = found + 1;
          continue;
        }
      }
    }
    i += 1;
  }
  return spans;
}

/* Follow CommonMark delimiter flanking rules. */
export function scanMarkPairs(text) {
  const delims = [];
  for (let i = 0; i < text.length;) {
    if (text[i] === '\\' && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (text[i] === '=') {
      let end = i;
      while (end < text.length && text[end] === '=') end += 1;
      const runLen = end - i;
      if (runLen >= 2) {
        const { canOpen, canClose } = isFlankingMark(text, i, end);
        if (canOpen || canClose) {
          // Align with markdown-it-mark loneMarkers: odd runs keep the extra '=' on the outer edge.
          const shifted = runLen % 2 === 1 && canOpen && !canClose;
          const offset = shifted ? 1 : 0;
          for (let pos = i + offset; pos + 2 <= end; pos += 2) {
            delims.push({ pos, runStart: i, runEnd: end, shifted, canOpen, canClose, matched: false });
          }
        }
      }
      i = end;
      continue;
    }
    i += 1;
  }
  const pairs = [];
  const stack = [];
  for (const delim of delims) {
    if (delim.canClose && stack.length) {
      const open = stack.pop();
      const openPos = (open.runEnd - open.runStart) % 2 === 1 && !open.shifted ? open.pos + 1 : open.pos;
      if (delim.pos > openPos + 2 && !text.slice(openPos + 2, delim.pos).includes('\n')) {
        pairs.push({
          type: 'mark',
          from: openPos,
          to: delim.pos + 2,
          innerFrom: openPos + 2,
          innerTo: delim.pos,
          rawValue: text.slice(openPos + 2, delim.pos),
          value: text.slice(openPos + 2, delim.pos)
        });
        open.matched = true;
        delim.matched = true;
        continue;
      }
    }
    if (delim.canOpen) stack.push(delim);
  }
  pairs.sort((a, b) => a.from - b.from || b.to - a.to);
  return pairs;
}

/* Scan plain text for highlight, superscript and subscript delimiters. */
export function findInlineExtensionSpans(text, { includeSub = false, flat = false } = {}) {
  const marks = scanMarkPairs(text);
  const topMarks = [];
  let lastEnd = 0;
  for (const m of marks) {
    if (m.from < lastEnd) continue;
    topMarks.push(m);
    lastEnd = m.to;
  }
  const spans = [];
  let cursor = 0;
  for (const m of topMarks) {
    if (m.from > cursor) spans.push(...scanSubSup(text, cursor, m.from, includeSub));
    spans.push(m);
    if (flat) spans.push(...scanSubSup(text, m.innerFrom, m.innerTo, includeSub));
    cursor = m.to;
  }
  if (cursor < text.length) spans.push(...scanSubSup(text, cursor, text.length, includeSub));
  return spans;
}

/* Check flanking across inline syntax tree nodes. */
export function findBoundaryMarkDelims(text, prevChar = '', nextChar = '') {
  const out = [];
  for (let i = 0; i < text.length;) {
    if (text[i] === '\\' && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (text[i] === '=' && !isEscapedAt(text, i)) {
      let end = i;
      while (end < text.length && text[end] === '=') end += 1;
      const runLen = end - i;
      if (runLen >= 2) {
        const { canOpen, canClose } = isFlankingMark(text, i, end, prevChar, nextChar);
        const offset = runLen % 2 === 1 && canOpen && !canClose ? 1 : 0;
        for (let pos = i + offset; pos + 2 <= end; pos += 2) {
          out.push({ pos, canOpen, canClose });
        }
      }
      i = end;
      continue;
    }
    i += 1;
  }
  return out;
}

const SAFE_MERMAID_ID = /^[A-Za-z0-9_.\u4e00-\u9fff-]+$/;
const SAFE_ACTOR_TEXT = /^[^\r\n<>:;"`]+$/;
const escapeMermaidLabel = (raw) =>
  String(raw ?? '')
    .trim()
    .replace(/"/g, "'")
    .replace(/[<>]/g, (c) => (c === '<' ? '＜' : '＞'));
const escapeMermaidEdgeLabel = (raw) => escapeMermaidLabel(raw).replace(/[|;]/g, (c) => (c === '|' ? '#124;' : '#59;'));
const MAX_LEGACY_DIAGRAM_CHARS = 20000;

/* Parse the supported subset of the js-sequence-diagrams grammar. */
function convertSequenceToMermaid(source) {
  const header = [];
  const body = [];
  const actorIds = new Map();
  let nextActor = 1;
  let statements = 0;

  const resolveActor = (rawToken) => {
    const token = rawToken.trim();
    if (!token) return null;
    const quoted = token.startsWith('"') && token.endsWith('"') && token.length >= 2;
    const label = quoted ? token.slice(1, -1).trim() : token;
    if (!label || !SAFE_ACTOR_TEXT.test(label)) return null;
    if (actorIds.has(label)) return actorIds.get(label);
    if (!quoted && SAFE_MERMAID_ID.test(label)) {
      actorIds.set(label, label);
      return label;
    }
    const id = `p${nextActor++}`;
    actorIds.set(label, id);
    body.push(`  participant ${id} as ${escapeMermaidLabel(label)}`);
    return id;
  };

  for (const rawLine of String(source ?? '').split(/\r\n?|\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const title = line.match(/^title(?:\s*:\s*|\s+)(.+)$/i);
    if (title) {
      header.push(`---\ntitle: ${escapeMermaidLabel(title[1])}\n---`);
      continue;
    }
    const part = line.match(/^participant\s+("[^"]+"|[^\r\n]+?)(?:\s+as\s+(.+))?$/i);
    if (part) {
      const rawActor = part[1].trim();
      const label = rawActor.startsWith('"') && rawActor.endsWith('"') ? rawActor.slice(1, -1).trim() : rawActor;
      if (!label || !SAFE_ACTOR_TEXT.test(label)) return null;
      const id = SAFE_MERMAID_ID.test(label) ? label : `p${nextActor++}`;
      actorIds.set(label, id);
      const alias = part[2] ? escapeMermaidLabel(part[2]) : id !== label ? escapeMermaidLabel(label) : '';
      body.push(alias ? `  participant ${id} as ${alias}` : `  participant ${id}`);
      statements += 1;
      continue;
    }
    const note = line.match(/^note\s+(left of|right of|over)\s+([^:]+)\s*:\s*(.*)$/i);
    if (note) {
      const placement = note[1].toLowerCase();
      const rawActors = placement === 'over' ? note[2].split(',') : [note[2]];
      if (rawActors.length > 2) return null;
      const ids = rawActors.map(resolveActor);
      if (ids.some((x) => !x)) return null;
      body.push(`  Note ${placement} ${ids.join(',')}: ${escapeMermaidLabel(note[3])}`);
      statements += 1;
      continue;
    }
    if (!line.includes(':')) return null;
    const msg = line.match(/^("[^"]+"|[^:\r\n]+?)\s*(-->>|->>|-->|->)\s*("[^"]+"|[^:\r\n]+?)\s*:\s*(.*)$/);
    if (msg) {
      const fromId = resolveActor(msg[1]);
      const toId = resolveActor(msg[3]);
      if (!fromId || !toId) return null;
      const arrow = msg[2].startsWith('--') ? '-->>' : '->>';
      body.push(`  ${fromId}${arrow}${toId}: ${escapeMermaidLabel(msg[4])}`);
      statements += 1;
      continue;
    }
    return null;
  }
  return statements > 0 ? [...header, 'sequenceDiagram', ...body].join('\n') : null;
}

function formatFlowNode(id, kind, label) {
  const safe = escapeMermaidLabel(label || id);
  if (kind === 'start' || kind === 'end') return `${id}(["${safe}"])`;
  if (kind === 'condition') return `${id}{"${safe}"}`;
  if (kind === 'inputoutput' || kind === 'input') return `${id}[/"${safe}"/]`;
  if (kind === 'output') return `${id}[\\"${safe}"\\]`;
  if (kind === 'subroutine') return `${id}[["${safe}"]]`;
  return `${id}["${safe}"]`;
}

/* Translate supported flowchart.js declarations. */
function convertFlowToMermaid(source) {
  const normalized = String(source ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\\\n/g, ' ');
  const nodes = new Map();
  const edges = [];
  for (const rawLine of normalized.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//') || line.startsWith('#')) continue;
    if (line.includes('@>')) return null;
    const decl = line.match(
      /^([a-zA-Z0-9_]+)\s*=>\s*(start|end|operation|subroutine|condition|inputoutput|input|output|parallel)\s*:\s*(.*)$/i
    );
    if (decl) {
      const [, id, kind, body] = decl;
      const label = body.split(':>')[0].split('|')[0].trim();
      nodes.set(id, { kind: kind.toLowerCase(), label });
      continue;
    }
    if (line.includes('->')) {
      const parts = line.split('->').map((part) => part.trim());
      if (parts.length < 2 || parts.some((p) => !p)) return null;
      for (let i = 0; i < parts.length - 1; i += 1) {
        const src = parts[i].match(/^([a-zA-Z0-9_]+)(?:\(([^)]*)\))?$/);
        const dst = parts[i + 1].match(/^([a-zA-Z0-9_]+)(?:\(([^)]*)\))?$/);
        if (!src || !dst) return null;
        const cond = src[2]
          ?.split(',')
          .map((s) => s.trim())
          .find((s) => s && !/^(?:left|right|top|bottom|align-next=.*)$/i.test(s));
        edges.push({ from: src[1], to: dst[1], label: cond ? escapeMermaidEdgeLabel(cond) : '' });
      }
      continue;
    }
    return null;
  }
  if (!edges.length && !nodes.size) return null;
  const out = ['flowchart TD'];
  for (const [id, info] of nodes) out.push(`  ${formatFlowNode(id, info.kind, info.label)}`);
  for (const edge of edges) {
    out.push(edge.label ? `  ${edge.from} -->|${edge.label}| ${edge.to}` : `  ${edge.from} --> ${edge.to}`);
  }
  return out.join('\n');
}

/* Convert legacy sequence and flow fences without executing embedded markup. */
export function convertLegacyDiagram(language, source) {
  if (String(source ?? '').length > MAX_LEGACY_DIAGRAM_CHARS) return null;
  const lang = (language ?? '').trim().toLowerCase();
  if (lang === 'sequence') return convertSequenceToMermaid(source);
  if (lang === 'flow') return convertFlowToMermaid(source);
  return null;
}
