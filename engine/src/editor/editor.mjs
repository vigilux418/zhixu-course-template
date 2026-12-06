import { CrepeBuilder } from '@milkdown/crepe/builder';
import { blockEdit } from '@milkdown/crepe/feature/block-edit';
import { codeMirror } from '@milkdown/crepe/feature/code-mirror';
import { latex } from '@milkdown/crepe/feature/latex';
import { listItem } from '@milkdown/crepe/feature/list-item';
import { table } from '@milkdown/crepe/feature/table';
import { toolbar } from '@milkdown/crepe/feature/toolbar';
import {
  commandsCtx,
  editorViewCtx,
  marksCtx,
  nodesCtx,
  parserCtx,
  schemaTimerCtx,
  serializerCtx
} from '@milkdown/kit/core';
import { createTimer } from '@milkdown/kit/ctx';
import {
  clearTextInCurrentBlockCommand,
  codeBlockSchema,
  createCodeBlockCommand,
  insertHrCommand,
  setBlockTypeCommand,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleStrongCommand,
  wrapInBlockquoteCommand,
  wrapInBulletListCommand,
  wrapInHeadingCommand,
  wrapInOrderedListCommand
} from '@milkdown/kit/preset/commonmark';
import { Fragment, Slice } from '@milkdown/kit/prose/model';
import { Plugin, TextSelection } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import { $inputRule, $mark, $prose } from '@milkdown/kit/utils';
import {
  insertTableCommand,
  strikethroughInputRule,
  strikethroughSchema,
  toggleStrikethroughCommand
} from '@milkdown/kit/preset/gfm';
import { markRule } from '@milkdown/kit/prose';
import { uploadPlugin } from '@milkdown/kit/plugin/upload';
import { Compartment } from '@codemirror/state';
import { EditorView as CodeView } from '@codemirror/view';
import '@milkdown/crepe/theme/frame.css';
import '@milkdown/crepe/theme/common/prosemirror.css';
import '@milkdown/crepe/theme/common/reset.css';
import '@milkdown/crepe/theme/common/block-edit.css';
import '@milkdown/crepe/theme/common/code-mirror.css';
import '@milkdown/crepe/theme/common/latex.css';
import '@milkdown/crepe/theme/common/list-item.css';
import '@milkdown/crepe/theme/common/table.css';
import '@milkdown/crepe/theme/common/toolbar.css';
import './editor.css';
import {
  codeIsLatex,
  equivalentMarkdown,
  findLiteralMathOccurrences,
  isolateMarkdownAst,
  linkAllowed,
  markdownTree,
  previewMarkdown,
  previewParagraph,
  previewRevision,
  protectTyporaSource,
  renderLegacyDiagramPreview,
  renderMathFencePreview,
  restoreTyporaSourceChecked,
  richTree
} from './markdown.mjs';
import {
  ALERT_MARKER_RE,
  GITHUB_ALERTS,
  findBoundaryMarkDelims,
  findInlineExtensionSpans,
  isLegacyDiagramFence,
  isMathFence
} from './typora-ext.mjs';
import { codeHighlightStyle, noteLanguages } from './code-languages.mjs';
import { isMermaidLanguage, mermaidPreview, refreshMermaid } from './diagrams.mjs';
import { mountSourceEditor } from './source-editor.mjs';

const MERMAID_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="6" height="5" rx="1"/><rect x="15" y="4" width="6" height="5" rx="1"/><rect x="9" y="15" width="6" height="5" rx="1"/><path d="M6 9v3h12V9M12 12v3"/></svg>';

function nextHeading(current, direction) {
  if (direction === 'heading-up') return current === 0 ? 6 : Math.max(1, current - 1);
  return current === 0 || current === 6 ? 0 : current + 1;
}

function clipboardText(transfer) {
  let text = transfer?.getData('text/plain') ?? '';
  let language;
  try {
    language = JSON.parse(transfer?.getData('vscode-editor-data') || 'null')?.mode;
  } catch {
    language = undefined;
  }
  const html = transfer?.getData('text/html');
  if (html) {
    const template = document.createElement('template');
    template.innerHTML = html;
    const content = template.content;
    content.querySelectorAll('script, style, template, noscript').forEach((el) => el.remove());
    const code = content.querySelector('pre');
    const justCode =
      code &&
      content.textContent.trim() === code.textContent.trim() &&
      (!text || text.trim() === code.textContent.trim());
    if (justCode) {
      language ||= code.dataset.language;
      text ||= code.textContent;
    } else if (!text) {
      content.querySelectorAll('pre[data-language]').forEach((el) => {
        if (codeIsLatex(el.dataset.language)) el.replaceWith(`\n\n${latexFence(el.textContent)}\n\n`);
      });
      content.querySelectorAll('p, pre, div, li, h1, h2, h3, h4, h5, h6').forEach((el) => el.append('\n'));
      content.querySelectorAll('br').forEach((el) => el.replaceWith('\n'));
      text = content.textContent.trim();
    }
  }
  return { text, language };
}

function latexFence(text) {
  let length = 3;
  for (const [run] of text.matchAll(/~+/g)) length = Math.max(length, run.length + 1);
  const fence = '~'.repeat(length);
  return `${fence}latex\n${text}\n${fence}`;
}

const TYPORA_META_MARK = 'typora_meta';

function baseMarkSignature(marks) {
  return marks
    .filter((m) => m.type.name !== TYPORA_META_MARK)
    .map((m) => `${m.type.name}:${JSON.stringify(m.attrs)}`)
    .sort()
    .join('|');
}

function isInlineCodeMarks(marks) {
  return marks.some((m) => m.type.name === 'inlineCode' || m.type.spec.code);
}

/** 将同一 textblock 中仅因 `typora_meta` 切分的相邻文本节点合并为与 mdast text 对齐的区间。 */
function groupTextRuns(textblock, blockContentStart) {
  const runs = [];
  let cur = null;
  let offset = 0;
  textblock.forEach((child) => {
    const absFrom = blockContentStart + offset;
    offset += child.nodeSize;
    if (!child.isText || isInlineCodeMarks(child.marks)) {
      if (cur) {
        runs.push(cur);
        cur = null;
      }
      return;
    }
    const sig = baseMarkSignature(child.marks);
    const meta = child.marks.find((m) => m.type.name === TYPORA_META_MARK) ?? null;
    if (!cur || cur.sig !== sig) {
      if (cur) runs.push(cur);
      cur = { sig, text: '', absStart: absFrom, metas: [] };
    }
    const relFrom = cur.text.length;
    cur.text += child.text;
    const relTo = cur.text.length;
    if (meta) {
      const prev = cur.metas[cur.metas.length - 1];
      if (prev && prev.mark.eq(meta) && prev.to === relFrom) prev.to = relTo;
      else cur.metas.push({ from: relFrom, to: relTo, mark: meta });
    }
  });
  if (cur) runs.push(cur);
  return runs;
}

/** 收集 textblock 内与 mdast delete 节点 1-to-1 对齐的连续删除线区间。 */
function groupStrikeRuns(textblock, blockContentStart) {
  const runs = [];
  let cur = null;
  let offset = 0;
  textblock.forEach((child) => {
    const absFrom = blockContentStart + offset;
    const absTo = absFrom + child.nodeSize;
    offset += child.nodeSize;
    const strike = child.marks.find((m) => m.type.name === 'strike_through') ?? null;
    if (!strike) {
      if (cur) {
        runs.push(cur);
        cur = null;
      }
      return;
    }
    const piece = child.isText
      ? child.text
      : child.type.name === 'math_inline'
        ? String(child.attrs.value ?? '')
        : child.type.name === 'hardbreak' && child.attrs.isInline
          ? '\n'
          : '';
    if (!cur || !cur.mark.eq(strike)) {
      if (cur) runs.push(cur);
      cur = { from: absFrom, to: absTo, mark: strike, text: piece };
    } else {
      cur.to = absTo;
      cur.text += piece;
    }
  });
  if (cur) runs.push(cur);
  return runs;
}

function attachDomAttrs(domSpec, extras) {
  const entries = Object.entries(extras).filter(([, v]) => v);
  if (!entries.length) return domSpec;
  if (domSpec instanceof HTMLElement) {
    for (const [k, v] of entries) domSpec.setAttribute(k, v);
    return domSpec;
  }
  if (Array.isArray(domSpec)) {
    const [tag, second, ...rest] = domSpec;
    if (second && typeof second === 'object' && !Array.isArray(second) && !(second instanceof Node)) {
      return [tag, { ...second, ...Object.fromEntries(entries) }, ...rest];
    }
    return [tag, Object.fromEntries(entries), ...(second !== undefined ? [second, ...rest] : [])];
  }
  return domSpec;
}

function extendSchemaWithAttrs(spec, extraAttrs, domMap) {
  return {
    ...spec,
    attrs: { ...(spec.attrs ?? {}), ...extraAttrs },
    parseDOM: spec.parseDOM?.map((rule) => ({
      ...rule,
      getAttrs: (dom) => {
        const base = typeof rule.getAttrs === 'function' ? rule.getAttrs(dom) : rule.attrs;
        if (base === false) return false;
        const added = {};
        if (dom instanceof Element) {
          for (const [attrName, domName] of domMap) {
            const val = dom.getAttribute(domName);
            if (val) added[attrName] = val;
          }
        }
        return { ...(base ?? {}), ...added };
      }
    })),
    toDOM: spec.toDOM
      ? (item) => {
          const out = spec.toDOM(item);
          const extras = {};
          for (const [attrName, domName, skipDefault] of domMap) {
            const val = item.attrs?.[attrName];
            if (val && val !== skipDefault) extras[domName] = val;
          }
          return attachDomAttrs(out, extras);
        }
      : undefined
  };
}

/** 透明 ProseMirror 文档标记：保存字面转义来源并原生参与 prosemirror-history 撤销/重做与剪贴板。 */
const typoraMetaMark = $mark(TYPORA_META_MARK, () => ({
  priority: 100,
  inclusive: false,
  spanning: false,
  excludes: '',
  attrs: {
    kind: { default: '' },
    key: { default: '' },
    raw: { default: '' },
    uid: { default: '' }
  },
  parseDOM: [
    {
      tag: 'span[data-zx-typora-kind]',
      getAttrs: (dom) => ({
        kind: dom.getAttribute('data-zx-typora-kind') || '',
        key: dom.getAttribute('data-zx-typora-key') || '',
        raw: dom.getAttribute('data-zx-typora-raw') || '',
        uid: dom.getAttribute('data-zx-typora-uid') || ''
      })
    }
  ],
  toDOM: (mark) => [
    'span',
    {
      'data-zx-typora-kind': mark.attrs.kind,
      'data-zx-typora-key': mark.attrs.key,
      'data-zx-typora-raw': mark.attrs.raw,
      'data-zx-typora-uid': mark.attrs.uid
    },
    0
  ],
  parseMarkdown: {
    match: () => false,
    runner: () => {}
  },
  toMarkdown: {
    match: (mark) => mark.type.name === TYPORA_META_MARK,
    runner: () => false
  }
}));

/** 在 Schema 编译前为 5 类内建节点/标记追加来源属性（均原生参与 undo/redo）。 */
const typoraSchemaAttrsPlugin = (ctx) => {
  const timer = createTimer('TyporaSchemaAttrs');
  ctx.record(timer);
  const upstream = [...ctx.get(schemaTimerCtx)];
  ctx.update(schemaTimerCtx, (xs) => [...xs, timer]);
  return async () => {
    await Promise.all(upstream.map((t) => ctx.wait(t)));
    await Promise.resolve();
    ctx.update(nodesCtx, (list) =>
      list.map(([id, spec]) => {
        if (id === 'math_inline') {
          return [
            id,
            extendSchemaWithAttrs(spec, { zxRaw: { default: '' }, zxKey: { default: '' } }, [
              ['zxRaw', 'data-zx-raw', ''],
              ['zxKey', 'data-zx-key', '']
            ])
          ];
        }
        if (id === 'code_block') {
          return [
            id,
            extendSchemaWithAttrs(spec, { zxMathRaw: { default: '' }, zxMathKey: { default: '' } }, [
              ['zxMathRaw', 'data-zx-math-raw', ''],
              ['zxMathKey', 'data-zx-math-key', '']
            ])
          ];
        }
        if (id === 'hardbreak') {
          return [id, extendSchemaWithAttrs(spec, { zxRaw: { default: '' } }, [['zxRaw', 'data-zx-raw', '']])];
        }
        if (id === 'blockquote') {
          return [
            id,
            extendSchemaWithAttrs(spec, { zxEscAlert: { default: '' } }, [['zxEscAlert', 'data-zx-esc-alert', '']])
          ];
        }
        return [id, spec];
      })
    );
    ctx.update(marksCtx, (list) =>
      list.map(([id, spec]) =>
        id === 'strike_through'
          ? [id, extendSchemaWithAttrs(spec, { zxDelim: { default: '~~' } }, [['zxDelim', 'data-zx-delim', '~~']])]
          : [id, spec]
      )
    );
    ctx.done(timer);
  };
};

/** 清理被用户局部改写而不再匹配原字面的 `typora_meta` 标记（随同当前编辑步进入 history，Ctrl+Z 可一起恢复）。 */
function pruneStaleTyporaMeta(state) {
  const metaType = state.schema.marks[TYPORA_META_MARK];
  if (!metaType) return null;
  let tr = null;
  state.doc.descendants((node, pos) => {
    if (node.type.spec.code || node.type.name === 'math_block' || node.type.name === 'math_inline') return false;
    if (!node.isTextblock) return true;
    for (const run of groupTextRuns(node, pos + 1)) {
      for (const item of run.metas) {
        const slice = run.text.slice(item.from, item.to);
        if (slice !== item.mark.attrs.key) {
          tr ??= state.tr;
          tr.removeMark(run.absStart + item.from, run.absStart + item.to, item.mark);
        }
      }
    }
    return false;
  });
  return tr;
}

/** 挂载时一次性将初始 Typora 来源写入文档标记与节点属性（addToHistory: false）。若数量或文本不对齐返回 false 退回源码模式。 */
function seedTyporaProvenance(view, typoraState) {
  if (!typoraState.needsSeeding) return true;
  const { doc, schema } = view.state;
  const metaType = schema.marks[TYPORA_META_MARK];
  const strikeType = schema.marks.strike_through;
  if (!metaType) return false;
  const tr = view.state.tr.setMeta('addToHistory', false);
  let uid = 0;
  let subIdx = 0;
  let strikeIdx = 0;
  let inlineMathIdx = 0;
  let blockMathIdx = 0;
  let breakIdx = 0;
  let alertIdx = 0;
  const pendingLit = [...(typoraState.literalMathEvents ?? [])];
  let ok = true;

  doc.descendants((node, pos) => {
    if (!ok) return false;
    if (node.type.name === 'code_block') {
      if (String(node.attrs.language ?? '').toLowerCase() === 'latex') {
        const ev = typoraState.blockMathEvents[blockMathIdx++];
        const key = node.textContent.trim();
        if (!ev || ev.key !== key) {
          ok = false;
          return false;
        }
        if (ev.style === 'bracket' && ev.raw) {
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, zxMathRaw: ev.raw, zxMathKey: ev.key });
        }
      }
      return false;
    }
    if (node.type.spec.code || node.type.name === 'math_block') return false;
    if (node.type.name === 'math_inline') {
      const ev = typoraState.inlineMathEvents[inlineMathIdx++];
      const key = String(node.attrs.value ?? '').trim();
      if (!ev || ev.key !== key) {
        ok = false;
        return false;
      }
      if (ev.style === 'paren' && ev.raw) {
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, zxRaw: ev.raw, zxKey: ev.key });
      }
      return false;
    }
    if (node.type.name === 'hardbreak') {
      if (node.attrs.isInline) return false;
      const ev = typoraState.breakEvents[breakIdx++];
      if (!ev) {
        ok = false;
        return false;
      }
      if (ev.kind === 'html' && ev.raw) {
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, zxRaw: ev.raw });
      }
      return false;
    }
    if (node.type.name === 'blockquote' && node.firstChild?.type.name === 'paragraph') {
      const runs = groupTextRuns(node.firstChild, pos + 2);
      const firstRun = node.firstChild.firstChild?.isText ? runs[0] : null;
      const match = firstRun ? ALERT_MARKER_RE.exec(firstRun.text) : null;
      if (match) {
        const ev = typoraState.alertEvents[alertIdx++];
        if (!ev || ev.marker !== match[0]) {
          ok = false;
          return false;
        }
        if (ev.escaped) {
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, zxEscAlert: ev.marker });
        }
      }
    }
    if (node.isTextblock) {
      if (strikeType) {
        for (const sRun of groupStrikeRuns(node, pos + 1)) {
          const ev = typoraState.strikeEvents[strikeIdx++];
          if (!ev || ev.text !== sRun.text) {
            ok = false;
            return false;
          }
          if (ev.delim === '~') {
            tr.removeMark(sRun.from, sRun.to, strikeType);
            tr.addMark(sRun.from, sRun.to, strikeType.create({ ...sRun.mark.attrs, zxDelim: '~' }));
          }
        }
      }
      for (const run of groupTextRuns(node, pos + 1)) {
        const claimed = [];
        if (pendingLit.length) {
          let cursor = 0;
          while (cursor < run.text.length && pendingLit.length) {
            const target = pendingLit[0].raw;
            const at = run.text.indexOf(target, cursor);
            if (at === -1) break;
            pendingLit.shift();
            claimed.push([at, at + target.length]);
            tr.addMark(
              run.absStart + at,
              run.absStart + at + target.length,
              metaType.create({ kind: 'lit-math', key: target, raw: target, uid: `l${++uid}` })
            );
            cursor = at + target.length;
          }
        }
        if (run.text.includes('~')) {
          for (const span of findInlineExtensionSpans(run.text, { includeSub: true, flat: true })) {
            if (span.type !== 'sub') continue;
            if (claimed.some(([a, b]) => span.from < b && span.to > a)) continue;
            const plain = run.text.slice(span.from, span.to);
            const ev = typoraState.subEvents[subIdx++];
            if (!ev || ev.plain !== plain) {
              ok = false;
              return false;
            }
            if (ev.raw !== null) {
              tr.addMark(
                run.absStart + span.from,
                run.absStart + span.to,
                metaType.create({ kind: 'sub-esc', key: plain, raw: ev.raw, uid: `s${++uid}` })
              );
            }
          }
        }
      }
    }
    return true;
  });

  if (
    !ok ||
    subIdx !== typoraState.subEvents.length ||
    strikeIdx !== typoraState.strikeEvents.length ||
    inlineMathIdx !== typoraState.inlineMathEvents.length ||
    blockMathIdx !== typoraState.blockMathEvents.length ||
    breakIdx !== typoraState.breakEvents.length ||
    alertIdx !== typoraState.alertEvents.length ||
    pendingLit.length > 0
  ) {
    return false;
  }
  if (tr.docChanged) view.dispatch(tr);
  return true;
}

/** 从实时 ProseMirror doc 收集逐实例来源表（顺序与 remark-parse AST 完全对齐）。 */
function collectLiveProvenance(doc) {
  const subTokens = [];
  const strikeDelims = [];
  const inlineMath = [];
  const blockMath = [];
  const breaks = [];
  const alerts = [];
  const literalMath = [];
  const needleSet = new Set();

  doc.descendants((node) => {
    if (node.type.spec.code || node.type.name === 'math_block' || node.type.name === 'math_inline') return false;
    if (node.isText) {
      for (const m of node.marks) {
        if (m.type.name === TYPORA_META_MARK && m.attrs.kind === 'lit-math' && m.attrs.raw) {
          needleSet.add(m.attrs.raw);
        }
      }
    }
    return true;
  });
  const literalNeedles = [...needleSet];

  doc.descendants((node, pos) => {
    if (node.type.name === 'code_block') {
      if (String(node.attrs.language ?? '').toLowerCase() === 'latex') {
        const key = node.textContent.trim();
        const raw = node.attrs.zxMathRaw && key === node.attrs.zxMathKey ? node.attrs.zxMathRaw : null;
        blockMath.push({ key, raw });
      }
      return false;
    }
    if (node.type.spec.code || node.type.name === 'math_block') return false;
    if (node.type.name === 'math_inline') {
      const key = String(node.attrs.value ?? '').trim();
      const raw = node.attrs.zxRaw && key === node.attrs.zxKey ? node.attrs.zxRaw : null;
      inlineMath.push({ key, raw });
      return false;
    }
    if (node.type.name === 'hardbreak') {
      if (!node.attrs.isInline) breaks.push({ raw: node.attrs.zxRaw || null });
      return false;
    }
    if (node.type.name === 'blockquote' && node.firstChild?.type.name === 'paragraph') {
      const runs = groupTextRuns(node.firstChild, pos + 2);
      const firstRun = node.firstChild.firstChild?.isText ? runs[0] : null;
      const match = firstRun ? ALERT_MARKER_RE.exec(firstRun.text) : null;
      if (match) {
        alerts.push({
          marker: match[0],
          escaped: Boolean(node.attrs.zxEscAlert && node.attrs.zxEscAlert === match[0])
        });
      }
    }
    if (node.isTextblock) {
      for (const sRun of groupStrikeRuns(node, pos + 1)) {
        strikeDelims.push({ text: sRun.text, delim: sRun.mark.attrs.zxDelim === '~' ? '~' : '~~' });
      }
      for (const run of groupTextRuns(node, pos + 1)) {
        const claimed = [];
        if (literalNeedles.length) {
          for (const hit of findLiteralMathOccurrences(run.text, literalNeedles)) {
            const matched = run.metas.find(
              (m) =>
                m.mark.attrs.kind === 'lit-math' &&
                m.from === hit.from &&
                m.to === hit.to &&
                m.mark.attrs.raw === hit.raw
            );
            literalMath.push({ raw: hit.raw, restore: Boolean(matched) });
            if (matched) claimed.push([hit.from, hit.to]);
          }
        }
        if (run.text.includes('~')) {
          for (const span of findInlineExtensionSpans(run.text, { includeSub: true, flat: true })) {
            if (span.type !== 'sub') continue;
            if (claimed.some(([a, b]) => span.from < b && span.to > a)) continue;
            const plain = run.text.slice(span.from, span.to);
            const matched = run.metas.find(
              (m) =>
                m.mark.attrs.kind === 'sub-esc' &&
                m.from === span.from &&
                m.to === span.to &&
                m.mark.attrs.key === plain
            );
            subTokens.push({ plain, raw: matched ? matched.mark.attrs.raw : null });
          }
        }
      }
    }
    return true;
  });

  return { subTokens, strikeDelims, inlineMath, blockMath, breaks, alerts, literalMath, literalNeedles };
}

function buildTyporaDecorations(state) {
  const decos = [];
  const { from: selFrom, to: selTo } = state.selection;
  const touches = (a, b) => selTo >= a && selFrom <= b;

  state.doc.descendants((node, pos) => {
    if (node.type.spec.code || node.type.name === 'math_block' || node.type.name === 'math_inline') return false;
    if (node.type.name === 'blockquote' && node.firstChild?.type.name === 'paragraph') {
      const firstPara = node.firstChild;
      const firstText = firstPara.firstChild;
      const match = firstText?.isText ? ALERT_MARKER_RE.exec(firstText.text) : null;
      if (match && node.attrs.zxEscAlert !== match[0]) {
        const meta = GITHUB_ALERTS[match[1].toUpperCase()];
        decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'markdown-alert', 'data-alert': meta.kind }));
        const pContentStart = pos + 2;
        const tailMatch = firstText.text.slice(match[0].length).match(/^[ \t]*\r?\n/);
        const markerEnd = pContentStart + match[0].length + (tailMatch ? tailMatch[0].length : 0);
        decos.push(
          Decoration.widget(
            pContentStart,
            () => {
              const title = document.createElement('span');
              title.className = 'markdown-alert-title';
              title.textContent = meta.label;
              title.setAttribute('aria-hidden', 'true');
              return title;
            },
            { side: -1, key: `alert-${meta.kind}` }
          )
        );
        if (!touches(pContentStart, markerEnd)) {
          decos.push(Decoration.inline(pContentStart, markerEnd, { class: 'zx-md-delim' }));
        }
      }
    }
    if (node.type.name === 'paragraph' || node.type.name === 'heading') {
      const tokens = [];
      let childPos = pos + 1;
      node.forEach((child, _offset, idx) => {
        if (child.isText && child.text.includes('==') && !isInlineCodeMarks(child.marks)) {
          const prevChar = idx > 0 ? node.child(idx - 1).textContent.slice(-1) : '';
          const nextChar = idx + 1 < node.childCount ? node.child(idx + 1).textContent[0] : '';
          for (const d of findBoundaryMarkDelims(child.text, prevChar, nextChar)) {
            tokens.push({ absPos: childPos + d.pos, childPos, ...d });
          }
        }
        childPos += child.nodeSize;
      });
      if (tokens.length >= 2) {
        const stack = [];
        for (const tok of tokens) {
          if (tok.canClose && stack.length) {
            const open = stack.pop();
            if (open.childPos !== tok.childPos) {
              decos.push(Decoration.inline(open.absPos + 2, tok.absPos, { nodeName: 'mark' }));
              if (!touches(open.absPos, tok.absPos + 2)) {
                decos.push(Decoration.inline(open.absPos, open.absPos + 2, { class: 'zx-md-delim' }));
                decos.push(Decoration.inline(tok.absPos, tok.absPos + 2, { class: 'zx-md-delim' }));
              }
            }
            continue;
          }
          if (tok.canOpen) stack.push(tok);
        }
      }
    }
    if (node.isText) {
      if (isInlineCodeMarks(node.marks)) return false;
      const metaMark = node.marks.find((mark) => mark.type.name === TYPORA_META_MARK);
      if (metaMark?.attrs.kind === 'lit-math') return false;
      const includeSub = metaMark?.attrs.kind !== 'sub-esc';
      const spans = findInlineExtensionSpans(node.text, { includeSub, flat: true });
      for (const span of spans) {
        const from = pos + span.from;
        const to = pos + span.to;
        const innerFrom = pos + span.innerFrom;
        const innerTo = pos + span.innerTo;
        decos.push(Decoration.inline(innerFrom, innerTo, { nodeName: span.type }));
        if (!touches(from, to)) {
          decos.push(Decoration.inline(from, innerFrom, { class: 'zx-md-delim' }));
          decos.push(Decoration.inline(innerTo, to, { class: 'zx-md-delim' }));
        }
      }
    }
    return true;
  });
  return DecorationSet.create(state.doc, decos);
}

async function mountEditor(root, source, events) {
  const tree = markdownTree(source);
  if (!richTree(tree)) return null;
  const typoraState = protectTyporaSource(source);
  const inlineOnly = Boolean(events.inlineOnly);
  const wrapCompartment = new Compartment();
  let currentWrap = events.codeWrap !== false;
  const syncedCodeViews = new WeakMap();
  let mountedReady = false;
  let editorView = null;
  const convertLegacyBlock = (converted, anchorEl) => {
    const view = editorView;
    const host = anchorEl?.closest('.milkdown-code-block');
    if (!view || !host) return;
    let blockPos = -1;
    let blockNode = null;
    try {
      const domPos = view.posAtDOM(host, 0);
      const $pos = view.state.doc.resolve(Math.max(0, Math.min(view.state.doc.content.size, domPos)));
      for (let d = $pos.depth; d >= 0; d -= 1) {
        if ($pos.node(d).type.name === 'code_block') {
          blockPos = $pos.before(d);
          blockNode = $pos.node(d);
          break;
        }
      }
      if (!blockNode && $pos.nodeAfter?.type.name === 'code_block') {
        blockPos = $pos.pos;
        blockNode = $pos.nodeAfter;
      }
    } catch {
      return;
    }
    if (!blockNode || blockPos < 0) return;
    const tr = view.state.tr
      .setNodeMarkup(blockPos, undefined, { ...blockNode.attrs, language: 'mermaid' })
      .replaceWith(blockPos + 1, blockPos + blockNode.nodeSize - 1, view.state.schema.text(converted));
    view.dispatch(tr.scrollIntoView());
    events.message?.('已转为 Mermaid 围栏');
  };
  const builder = new CrepeBuilder({ root, defaultValue: typoraState.text })
    .addFeature(codeMirror, {
      languages: noteLanguages,
      extensions: [
        wrapCompartment.of(currentWrap ? CodeView.lineWrapping : []),
        codeHighlightStyle,
        CodeView.theme({
          '.cm-gutters': { backgroundColor: 'var(--note-wash)', color: 'var(--note-muted)' },
          '.cm-activeLineGutter': { backgroundColor: 'var(--note-rule)', color: 'var(--note-ink)' }
        })
      ],
      previewOnlyByDefault: false,
      copyText: '复制',
      previewToggleText: (previewOnly) => (previewOnly ? '编辑' : '隐藏源码'),
      previewLabel: '预览',
      searchPlaceholder: '搜索语言…',
      noResultText: '无匹配语言',
      renderPreview: (language, value) => {
        if (isMermaidLanguage(language)) return mermaidPreview(value, root, { debounce: mountedReady ? 250 : 0 });
        if (isMathFence(language)) return renderMathFencePreview(value);
        if (isLegacyDiagramFence(language)) {
          return renderLegacyDiagramPreview(language, value, root, {
            debounce: mountedReady ? 250 : 0,
            onConvert: convertLegacyBlock
          });
        }
        return null;
      }
    })
    .addFeature(latex, { katexOptions: { trust: false, throwOnError: false, strict: 'ignore' } })
    .addFeature(listItem)
    .addFeature(table)
    .addFeature(toolbar, {
      boldLabel: '加粗',
      italicLabel: '斜体',
      strikethroughLabel: '删除线',
      codeLabel: '行内代码',
      latexLabel: '行内公式',
      linkLabel: '链接',
      buildToolbar(groupBuilder) {
        const fn = groupBuilder.getGroup('function');
        const link = fn?.group?.items?.find((item) => item.key === 'link');
        if (link && events.openLink) {
          link.onRun = () => events.openLink();
        }
      }
    });

  if (!inlineOnly) {
    builder.addFeature(blockEdit, {
      textGroup: {
        label: '文本',
        text: { label: '正文' },
        h1: { label: '一级标题' },
        h2: { label: '二级标题' },
        h3: { label: '三级标题' },
        h4: { label: '四级标题' },
        h5: { label: '五级标题' },
        h6: { label: '六级标题' },
        quote: { label: '引用' },
        divider: { label: '分隔线' }
      },
      listGroup: {
        label: '列表',
        bulletList: { label: '无序列表' },
        orderedList: { label: '有序列表' },
        taskList: { label: '任务列表' }
      },
      advancedGroup: {
        label: '高级',
        image: null,
        codeBlock: { label: '代码块' },
        table: { label: '表格' },
        math: { label: '公式块' }
      },
      buildMenu(groupBuilder) {
        const advanced = groupBuilder.getGroup('advanced');
        advanced?.addItem('mermaid', {
          label: 'Mermaid 图',
          icon: MERMAID_ICON,
          onRun(ctx) {
            const cmds = ctx.get(commandsCtx);
            const codeBlock = codeBlockSchema.type(ctx);
            cmds.call(clearTextInCurrentBlockCommand.key);
            cmds.call(setBlockTypeCommand.key, { nodeType: codeBlock, attrs: { language: 'mermaid' } });
          }
        });
      }
    });
  }

  // Require double tildes for live strikethrough so typing ~2~ keeps Typora subscript semantics.
  await builder.editor.remove([uploadPlugin, strikethroughInputRule]);
  builder.editor.use(
    $inputRule((ctx) => markRule(/(?<![\w:/~])(~~)([^~].*?)\1(?![\w/~])$/, strikethroughSchema.type(ctx)))
  );

  const typoraLivePlugin = $prose(
    () =>
      new Plugin({
        appendTransaction(transactions, _oldState, newState) {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          return pruneStaleTyporaMeta(newState);
        },
        props: {
          decorations: (state) => buildTyporaDecorations(state)
        }
      })
  );
  builder.editor.use(typoraMetaMark).use(typoraSchemaAttrsPlugin).use(typoraLivePlugin);

  function syncCodeBlockWrap(forceMeasure = false) {
    for (const host of root.querySelectorAll('.cm-editor')) {
      const cm = CodeView.findFromDOM(host);
      if (!cm) continue;
      const changed = syncedCodeViews.get(cm) !== currentWrap;
      if (changed) {
        syncedCodeViews.set(cm, currentWrap);
        cm.dispatch({ effects: wrapCompartment.reconfigure(currentWrap ? CodeView.lineWrapping : []) });
      }
      if (changed || forceMeasure) cm.requestMeasure();
    }
  }

  const watch = $prose(
    () =>
      new Plugin({
        view: () => ({
          update(view, last) {
            if (mountedReady && !view.state.doc.eq(last.doc)) {
              events.changed();
              queueMicrotask(syncCodeBlockWrap);
            }
          }
        })
      })
  );
  builder.editor.use(watch);
  await builder.create();

  const { view, parse, serialize, commands } = builder.editor.action((ctx) => ({
    view: ctx.get(editorViewCtx),
    parse: ctx.get(parserCtx),
    serialize: ctx.get(serializerCtx),
    commands: ctx.get(commandsCtx)
  }));
  editorView = view;
  const readDoc = (doc) => restoreTyporaSourceChecked(serialize(doc), typoraState, collectLiveProvenance(doc));
  const readSafe = () => readDoc(view.state.doc);
  const read = () => readSafe().markdown;
  let toolbarObserver;
  const destroy = () => {
    toolbarObserver?.disconnect();
    listener.abort();
    return builder.destroy();
  };
  const listener = new AbortController();
  const capture = { capture: true, signal: listener.signal };
  const seeded = seedTyporaProvenance(view, typoraState);
  const initialRead = seeded ? readSafe() : { ok: false, markdown: '' };
  if (!seeded || !initialRead.ok || !equivalentMarkdown(tree, markdownTree(initialRead.markdown))) {
    await destroy();
    return null;
  }
  mountedReady = true;
  const floatingBar = root.querySelector('.milkdown-toolbar');
  if (floatingBar) {
    let adjusting = false;
    const clampToolbar = () => {
      if (adjusting || floatingBar.dataset.show !== 'true') return;
      const surfaceRect = root.getBoundingClientRect();
      const dialogRect = root.closest('.zx-notebook')?.getBoundingClientRect() ?? surfaceRect;
      const sel = view.state.selection;
      if (sel.empty) return;
      let selTop;
      let selBottom;
      let selLeft;
      let selRight;
      try {
        const domSel = document.getSelection();
        if (domSel && domSel.rangeCount > 0 && view.dom.contains(domSel.anchorNode)) {
          const r = domSel.getRangeAt(0).getBoundingClientRect();
          if (r.width > 0 || r.height > 0) {
            selTop = r.top;
            selBottom = r.bottom;
            selLeft = r.left;
            selRight = r.right;
          }
        }
        if (selTop === undefined) {
          const fromBox = view.coordsAtPos(sel.from);
          const toBox = view.coordsAtPos(sel.to);
          selTop = Math.min(fromBox.top, toBox.top);
          selBottom = Math.max(fromBox.bottom, toBox.bottom);
          selLeft = Math.min(fromBox.left, toBox.left);
          selRight = Math.max(fromBox.right, toBox.right);
        }
      } catch {
        return;
      }
      const gap = 8;
      const pad = 4;
      const maxW = Math.max(120, dialogRect.width - pad * 2);
      adjusting = true;
      try {
        floatingBar.dataset.zxFixed = 'true';
        floatingBar.style.maxWidth = `${maxW}px`;
        const barRect = floatingBar.getBoundingClientRect();
        const barW = barRect.width || maxW;
        const barH = barRect.height || 40;
        const aboveTop = selTop - barH - gap;
        const belowTop = selBottom + gap;
        let top;
        if (aboveTop >= surfaceRect.top + pad) top = aboveTop;
        else if (belowTop + barH <= dialogRect.bottom - pad) top = belowTop;
        else if (aboveTop >= dialogRect.top + pad) top = aboveTop;
        else top = Math.max(dialogRect.top + pad, Math.min(dialogRect.bottom - barH - pad, aboveTop));
        const desiredLeft = (selLeft + selRight) / 2 - barW / 2;
        const left = Math.max(dialogRect.left + pad, Math.min(dialogRect.right - barW - pad, desiredLeft));
        floatingBar.style.left = `${Math.round(left)}px`;
        floatingBar.style.top = `${Math.round(top)}px`;
      } finally {
        adjusting = false;
      }
    };
    toolbarObserver = new MutationObserver(() => {
      if (floatingBar.dataset.show === 'true') clampToolbar();
      else delete floatingBar.dataset.zxFixed;
    });
    toolbarObserver.observe(floatingBar, { attributes: true, attributeFilter: ['style', 'data-show'] });
    root.addEventListener('scroll', clampToolbar, { passive: true, signal: listener.signal });
    addEventListener('resize', clampToolbar, { passive: true, signal: listener.signal });
  }
  view.dom.setAttribute('aria-label', '笔记正文');
  view.dom.setAttribute('role', 'textbox');
  view.dom.setAttribute('aria-multiline', 'true');
  const confirmFormula = root.querySelector('.milkdown-latex-inline-edit .container > button');
  if (confirmFormula) {
    confirmFormula.setAttribute('aria-label', '应用公式');
    confirmFormula.addEventListener(
      'click',
      (event) => {
        // Crepe applies on pointerdown. Keyboard and assistive clicks need the same action.
        if (event.detail === 0)
          confirmFormula.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
      },
      { signal: listener.signal }
    );
  }

  function editAsSource(text, insertMarker, caret = text.length) {
    const marker = `zhixupaste${crypto.getRandomValues(new Uint32Array(2)).join('x')}`;
    const nextDoc = insertMarker(view.state.tr, marker).doc;
    const res = readDoc(nextDoc);
    const markdown = res.markdown;
    const from = markdown.indexOf(marker);
    if (from === -1) {
      const fallback = readSafe();
      const kept = `${fallback.markdown}\n\n`;
      events.source(kept + text, kept.length + caret, !fallback.ok);
      return;
    }
    const line = markdown.slice(markdown.lastIndexOf('\n', from - 1) + 1, from);
    const prefix = line.match(/^(?:[ \t]+|>[ \t]?|[-+*][ \t]+|\d{1,9}[.)][ \t]+)*/)[0];
    const continuation = prefix.replace(/(?:[-+*]|\d{1,9}[.)])(?=[ \t])/g, (m) => ' '.repeat(m.length));
    const carryPrefix = (value) => value.replace(/\r\n?|\n/g, (newline) => newline + continuation);
    const edited = markdown.slice(0, from) + carryPrefix(text) + markdown.slice(from + marker.length);
    events.source(edited, from + carryPrefix(text.slice(0, caret)).length, !res.ok);
  }

  function pasteAsSource(text, selection, inline = false) {
    if (inline) {
      editAsSource(text, (tr, marker) => tr.insertText(marker, selection.from, selection.to));
      return;
    }
    editAsSource(text, (tr, marker) => {
      const { paragraph } = view.state.schema.nodes;
      const block = paragraph.create(null, view.state.schema.text(marker));
      if (selection.$to.parent.type.spec.code) return tr.insert(selection.$to.after(1), block);
      return tr.replaceSelection(new Slice(Fragment.from(block), 0, 0));
    });
  }

  root.addEventListener(
    'paste',
    (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      const { text, language } = clipboardText(event.clipboardData);
      if (!text && !codeIsLatex(language)) {
        events.message('可粘贴文字或 Markdown 链接');
        return;
      }
      if (view.composing) {
        events.message('请先完成当前输入，再粘贴');
        return;
      }
      const selection = view.state.selection;
      if (codeIsLatex(language)) {
        pasteAsSource(latexFence(text), selection);
        return;
      }
      const codeHost = event.target.closest('.cm-editor');
      const codeView = codeHost && CodeView.findFromDOM(codeHost);
      if (codeView) {
        codeView.dispatch(codeView.state.replaceSelection(text));
        return;
      }
      if (selection.$from.parent.type.spec.code && selection.empty) {
        view.dispatch(view.state.tr.insertText(text));
        return;
      }
      if (/^[ \t]+$/.test(text)) {
        view.dispatch(view.state.tr.insertText(text));
        return;
      }
      const pasted = markdownTree(text);
      const content = richTree(pasted) && parse(text);
      if (!content || !equivalentMarkdown(pasted, markdownTree(serialize(content)))) {
        const inline = pasted.children.length === 1 && pasted.children[0].type === 'paragraph';
        pasteAsSource(text, selection, inline);
        return;
      }
      const inline = content.childCount === 1 && content.firstChild.type.name === 'paragraph';
      let fragment = inline ? content.firstChild.content : content.content;
      if (inline && !/[\r\n]/.test(text)) {
        const edge = (value) => (value ? Fragment.from(view.state.schema.text(value)) : Fragment.empty);
        fragment = edge(text.match(/^[ \t]+/)?.[0])
          .append(fragment)
          .append(edge(text.match(/[ \t]+$/)?.[0]));
      }
      const slice = new Slice(fragment, 0, 0);
      const tr = view.state.tr.replaceSelection(slice);
      if (tr.docChanged) view.dispatch(tr.scrollIntoView());
      else if (text.trim()) pasteAsSource(text, selection, inline);
    },
    capture
  );
  root.addEventListener(
    'drop',
    (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      events.message('可粘贴文字或 Markdown 链接');
    },
    capture
  );
  function preserveLatexFence(event, suffix = '\n') {
    if (event.isComposing || event.keyCode === 229 || view.composing) return;
    const { $from, empty } = view.state.selection;
    if (!empty || $from.parent.type.name !== 'paragraph' || $from.parentOffset !== $from.parent.content.size) return;
    const fence = $from.parent.textContent;
    const match = /^((?:`{3,}|~{3,}))[ \t]*latex(?:[ \t].*)?$/i.exec(fence);
    if (!match) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const opener = fence + suffix;
    const text = `${opener}${suffix === '\n' ? '\n' : '\n\n'}${match[1]}`;
    editAsSource(text, (tr, marker) => tr.insertText(marker, $from.start(), $from.end()), opener.length);
  }
  root.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Enter') preserveLatexFence(event);
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key === 'End' && !inlineOnly) {
        const last = view.state.doc.lastChild;
        const prev = view.state.doc.childCount >= 2 ? view.state.doc.child(view.state.doc.childCount - 2) : null;
        const hasTrailingEmptyPara =
          last?.type.name === 'paragraph' && last.content.size === 0 && prev?.type.name === 'code_block';
        const cmHost = event.target.closest('.cm-editor');
        const codeBlockEl = cmHost?.closest('.milkdown-code-block');
        let exitMode = null;
        if (!cmHost && last) {
          if (last.type.name === 'code_block' || last.type.name === 'table' || last.type.name === 'hr') {
            exitMode = 'append';
          } else if (hasTrailingEmptyPara) {
            exitMode = 'focus-tail';
          }
        } else if (cmHost && codeBlockEl) {
          const isLastCode = last?.type.name === 'code_block' && codeBlockEl === view.dom.lastElementChild;
          const isBeforeEmpty = hasTrailingEmptyPara && codeBlockEl.nextElementSibling === view.dom.lastElementChild;
          const targetNode = isLastCode ? last : isBeforeEmpty ? prev : null;
          if (targetNode) {
            const isLatexBlock = String(targetNode.attrs.language ?? '').toLowerCase() === 'latex';
            const cm = CodeView.findFromDOM(cmHost);
            const atCodeEnd = cm ? cm.state.selection.main.head === cm.state.doc.length : false;
            if (isLatexBlock || atCodeEnd) exitMode = isLastCode ? 'append' : 'focus-tail';
          }
        }
        if (exitMode) {
          const para = exitMode === 'append' ? view.state.schema.nodes.paragraph?.create() : null;
          if (exitMode === 'focus-tail' || para) {
            event.preventDefault();
            event.stopImmediatePropagation();
            // Blur nested CM6 BEFORE dispatching so Milkdown's forwardUpdate (which checks cm.hasFocus)
            // cannot pull selection back inside the code block, and view.focus() sees !hasFocus().
            const active = document.activeElement;
            if (active && active !== view.dom && active instanceof HTMLElement) active.blur();
            const tr = para ? view.state.tr.insert(view.state.doc.content.size, para) : view.state.tr;
            tr.setSelection(TextSelection.atEnd(tr.doc));
            view.dispatch(tr.scrollIntoView());
            view.focus();
            const tail = view.dom.lastElementChild;
            const domSel = document.getSelection();
            if (domSel && tail?.localName === 'p') {
              const range = document.createRange();
              range.setStart(tail, 0);
              range.collapse(true);
              domSel.removeAllRanges();
              domSel.addRange(range);
            }
          }
        }
      }
    },
    capture
  );
  root.addEventListener(
    'beforeinput',
    (event) => {
      if (event.inputType === 'insertParagraph') preserveLatexFence(event);
      if (event.inputType === 'insertText' && event.data === ' ') preserveLatexFence(event, ' ');
    },
    capture
  );

  const editCommands = {
    bold: [toggleStrongCommand],
    italic: [toggleEmphasisCommand],
    strike: [toggleStrikethroughCommand],
    'inline-code': [toggleInlineCodeCommand],
    hr: [insertHrCommand],
    table: [insertTableCommand, { row: 3, col: 2 }],
    quote: [wrapInBlockquoteCommand],
    ordered: [wrapInOrderedListCommand],
    unordered: [wrapInBulletListCommand],
    code: [createCodeBlockCommand, ''],
    math: [createCodeBlockCommand, 'latex'],
    mermaid: [createCodeBlockCommand, 'mermaid']
  };

  function act(name, address) {
    const { selection } = view.state;
    if (name === 'link') {
      if (!linkAllowed(address)) return false;
      const mark = view.state.schema.marks.link.create({ href: address });
      const tr = view.state.tr;
      if (selection.empty) tr.replaceSelectionWith(view.state.schema.text(address, [mark]), false);
      else tr.removeMark(selection.from, selection.to, mark.type).addMark(selection.from, selection.to, mark);
      view.dispatch(tr.scrollIntoView());
      view.focus();
      return true;
    }
    if (name === 'inline-math') {
      const mathType = view.state.schema.nodes.math_inline;
      if (!mathType) return false;
      const value = selection.empty ? 'x' : view.state.doc.textBetween(selection.from, selection.to) || 'x';
      const node = mathType.create({ value });
      view.dispatch(view.state.tr.replaceSelectionWith(node).scrollIntoView());
      view.focus();
      return true;
    }
    if (name === 'clear-format') {
      const { from, to, empty } = selection;
      const tr = view.state.tr;
      if (!empty) {
        for (const [markName, markType] of Object.entries(view.state.schema.marks)) {
          if (markName !== TYPORA_META_MARK) tr.removeMark(from, to, markType);
        }
      } else {
        tr.setStoredMarks([]);
        if (selection.$from.parent.type.name === 'heading' && !inlineOnly) {
          tr.setBlockType(selection.$from.before(), selection.$from.after(), view.state.schema.nodes.paragraph);
        }
      }
      view.dispatch(tr.scrollIntoView());
      view.focus();
      return true;
    }
    let action = editCommands[name];
    if (name === 'heading-up' || name === 'heading-down') {
      const current = selection.$from.parent.type.name === 'heading' ? (selection.$from.parent.attrs.level ?? 0) : 0;
      const target = nextHeading(current, name);
      if (target === 0) {
        if (current === 0) return true;
        view.dispatch(
          view.state.tr.setBlockType(
            selection.$from.before(),
            selection.$from.after(),
            view.state.schema.nodes.paragraph
          )
        );
        view.focus();
        return true;
      }
      if (target === current) return true;
      view.dispatch(
        view.state.tr.setBlockType(selection.$from.before(), selection.$from.after(), view.state.schema.nodes.heading, {
          level: target
        })
      );
      view.focus();
      return true;
    }
    if (name.startsWith('heading-')) {
      const level = Number(name.slice(8));
      if (level === 0) {
        view.dispatch(
          view.state.tr.setBlockType(
            selection.$from.before(),
            selection.$from.after(),
            view.state.schema.nodes.paragraph
          )
        );
        view.focus();
        return true;
      }
      action = [wrapInHeadingCommand, level];
    }
    if (!action) return false;
    const acted = commands.call(action[0].key, action[1]);
    view.focus();
    return acted;
  }

  function dismiss(kind) {
    if (kind === 'slash') {
      const menu = root.querySelector('.milkdown-slash-menu[data-show="true"]');
      if (!menu) return false;
      menu.setAttribute('data-show', 'false');
      return true;
    }
    return false;
  }

  function setPrefs({ codeWrap: nextWrap } = {}) {
    if (typeof nextWrap === 'boolean') currentWrap = nextWrap;
    syncCodeBlockWrap(true);
  }

  return { read, readSafe, destroy, act, dismiss, setPrefs, focus: () => view.focus() };
}

ZHIXU.noteEditor = {
  mount: mountEditor,
  mountSource: mountSourceEditor,
  preview: previewMarkdown,
  paragraph: previewParagraph,
  revision: previewRevision,
  isolateMarkdown: isolateMarkdownAst,
  retheme: refreshMermaid
};
