/* Snapshot the author's text before numbering, formula rendering and reader decorations. */
import { $, $$, reveal } from './dom.js';
import { course, lessonByFile, page } from './course.js';

const skippedAnnotationContent = 'figure, table, pre, nav, .note, .answer, .quiz, .code-notes, .stepper, figcaption';
const skippedSemanticBlocks = 'figure, table, pre, nav, .answer, .quiz, .code-notes, .stepper, figcaption';
const PACKED_COURSE_HREF = /^#([a-z0-9][a-z0-9-]*\.html)(?:\/([a-z][a-z0-9-]*))?$/;
const normalizeQuote = (text) => text.replace(/\s+/g, ' ').trim();

/* Convert packed routes back to stable relative lesson links. */
export function normalizeCourseHref(raw, currentFile = page.file) {
  const trimmed = (raw || '').trim();
  const packed = PACKED_COURSE_HREF.exec(trimmed);
  if (!packed) return trimmed;
  const [, targetFile, anchor] = packed;
  if (targetFile === currentFile) return anchor ? `#${anchor}` : targetFile;
  return anchor ? `${targetFile}#${anchor}` : targetFile;
}

/* Capture links, sidenotes, raw formulas and terms before numbering and rendering change the DOM. */
function semanticSourceHash(element) {
  function encode(node) {
    if (node.nodeType === Node.TEXT_NODE) return `t:${node.nodeValue.replace(/\s+/g, ' ')}`;
    if (!(node instanceof Element) || node.matches(skippedSemanticBlocks)) return '';
    if (node.classList.contains('note')) return `n(${normalizeQuote(node.textContent)})`;
    if (node.classList.contains('math')) return `m(${node.textContent.trim()})`;
    const tag = node.localName;
    if (tag === 'br') return 'br';
    const inner = [...node.childNodes].map(encode).join('');
    if (tag === 'a') return `a(${normalizeCourseHref(node.getAttribute('href'))}):[${inner}]`;
    if (tag === 'dfn') return `dfn(${node.dataset.def || ''}):[${inner}]`;
    if (['mark', 'strong', 'b', 'em', 'i', 'del', 's', 'code', 'sub', 'sup', 'kbd', 'cite'].includes(tag)) {
      return `${tag}:[${inner}]`;
    }
    return inner;
  }
  const serialized = [...element.childNodes].map(encode).join('').trim();
  let h1 = 2166136261;
  let h2 = 2166136261 ^ 0x9e3779b9;
  for (let i = 0; i < serialized.length; i += 1) {
    const cp = serialized.charCodeAt(i);
    h1 = Math.imul(h1 ^ cp, 16777619);
    h2 = Math.imul(h2 ^ (cp + i), 16777619);
  }
  return `v1:${serialized.length.toString(36)}x${(h1 >>> 0).toString(36)}x${(h2 >>> 0).toString(36)}`;
}

function revisionSource(element) {
  const markers = { b: '**', strong: '**', i: '*', em: '*', del: '~~', s: '~~' };
  const escapeText = (text) => text.replace(/[\\`*_{}[\]<>$~#|]/g, '\\$&');
  function contents(node) {
    if (node.nodeType === Node.TEXT_NODE) return escapeText(node.nodeValue.replace(/\s+/g, ' '));
    if (!(node instanceof Element) || node.matches(skippedAnnotationContent)) return '';
    if (node.classList.contains('math')) return `$${node.textContent.trim()}$`;
    if (node.localName === 'br') return '  \n';
    const text = [...node.childNodes].map(contents).join('');
    if (node.localName === 'code') {
      let length = 1;
      for (const [run] of node.textContent.matchAll(/`+/g)) length = Math.max(length, run.length + 1);
      const fence = '`'.repeat(length);
      return `${fence}${length > 1 ? ' ' : ''}${node.textContent}${length > 1 ? ' ' : ''}${fence}`;
    }
    const rawHref = node.localName === 'a' && node.getAttribute('href');
    const href = rawHref ? normalizeCourseHref(rawHref) : '';
    const allowedHref =
      href &&
      (/^(?:https?:\/\/|mailto:)/i.test(href) ||
        /^(?:[a-z0-9-]+\.html(?:#[a-z][a-z0-9-]*)?|#[a-z][a-z0-9-]*)$/.test(href));
    if (allowedHref && !/[\s<>]/.test(href)) return `[${text || escapeText(href)}](<${href}>)`;
    const mark = Object.hasOwn(markers, node.localName) && markers[node.localName];
    if (mark && text.trim()) return text.replace(/\S(?:[\s\S]*\S)?/, (body) => mark + body + mark);
    return node.localName === 'p' ? ` ${text} ` : text;
  }
  return [...element.childNodes]
    .map(contents)
    .join('')
    .trim()
    .replace(/^(\d+)([.)]\s)/, '$1\\$2')
    .replace(/^([-+*]\s)/, '\\$1');
}

/* Resolve empty links after numbering but before math and sidenote enhancement. */
export function refreshRevisionSources(groups) {
  for (const group of groups) {
    for (const item of group.items) item.source = revisionSource(item.element);
  }
}

function quoteOf(element) {
  const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement.closest(skippedAnnotationContent) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  });
  let quote = '';
  while (text.nextNode()) quote += text.currentNode.nodeValue;
  return normalizeQuote(quote);
}

function annotationRevision(blocks) {
  const content = JSON.stringify(blocks.map(({ kind, quote, block }) => [kind, quote, block]));
  let hash = 2166136261;
  for (const character of content) hash = Math.imul(hash ^ character.codePointAt(0), 16777619);
  return `${content.length.toString(36)}x${(hash >>> 0).toString(36)}`;
}

export function snapshotAnnotationTargets(main) {
  const groups = [];
  for (const section of $$(':scope > section', main)) {
    const id = section.id || (section.classList.contains('recap') ? 'zx-recap' : '');
    const heading = $(':scope > h2', section);
    if (!id || !heading) continue;
    const title = quoteOf(heading);
    if (!title) continue;
    const blocks = $$('p, li', section).flatMap((element) => {
      if (element.closest(skippedAnnotationContent)) return [];
      const kind = element.localName;
      const list = element.closest('li');
      if ((kind === 'li' && $('li', element)) || (kind === 'p' && list && !$('li', list))) return [];
      const quote = quoteOf(element);
      return quote
        ? [
            {
              element,
              kind,
              quote,
              block: element.id,
              source: '',
              sourceHash: semanticSourceHash(element)
            }
          ]
        : [];
    });
    const revision = annotationRevision(blocks);
    const counts = new Map();
    const contexts = new Map();
    const neighbors = (index) => [blocks[index - 1]?.quote ?? '', blocks[index + 1]?.quote ?? ''];
    const contextKey = (kind, quote, index) => JSON.stringify([kind, quote, ...neighbors(index)]);
    for (const [index, { kind, quote }] of blocks.entries()) {
      const key = `${kind}:${quote}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      const keyWithContext = contextKey(kind, quote, index);
      contexts.set(keyWithContext, (contexts.get(keyWithContext) ?? 0) + 1);
    }
    const items = blocks.map(({ element, kind, quote, block, source, sourceHash }, index) => ({
      element,
      source,
      sourceHash,
      anchor: {
        section: id,
        kind,
        block,
        quote,
        before: blocks[index - 1]?.quote ?? '',
        after: blocks[index + 1]?.quote ?? '',
        duplicated: counts.get(`${kind}:${quote}`) > 1,
        uniqueContext: contexts.get(contextKey(kind, quote, index)) === 1,
        index,
        revision
      }
    }));
    const group = {
      element: section,
      title,
      items,
      anchor: {
        section: id,
        kind: 'section',
        block: '',
        quote: title,
        before: '',
        after: '',
        duplicated: false,
        uniqueContext: true,
        index: 0,
        revision
      }
    };
    groups.push(group);
  }
  return groups;
}

export function matchAnnotationTarget(groups, anchor) {
  const group = groups.find(({ anchor: current }) => current.section === anchor.section);
  if (anchor.kind === 'section') return group;
  if (anchor.block) {
    const byId = groups.flatMap(({ items }) => items).find(({ anchor: current }) => current.block === anchor.block);
    return byId?.anchor.kind === anchor.kind && byId.anchor.quote === anchor.quote ? byId : undefined;
  }
  if (!group) return undefined;
  const matches = group.items.filter(
    ({ anchor: current }) => current.kind === anchor.kind && current.quote === anchor.quote
  );
  if (!anchor.duplicated && matches.length === 1) return matches[0];
  const context = matches.filter(
    ({ anchor: current }) => current.before === anchor.before && current.after === anchor.after
  );
  if (anchor.revision === group.anchor.revision) {
    const original = context.find(({ anchor: current }) => current.index === anchor.index);
    if (original) return original;
  }
  // Even a sole surviving quote can be the wrong one if the source contained duplicates.
  if (anchor.uniqueContext && context.length === 1 && (!anchor.duplicated || anchor.before || anchor.after)) {
    return context[0];
  }
  return undefined;
}

export function annotationLesson(file) {
  if (lessonByFile(file)) return file;
  const aliases = course.annotationAliases;
  const name = aliases && Object.hasOwn(aliases, file) && aliases[file];
  return lessonByFile(name) ? name : file;
}

export function revealAnnotationTarget(target) {
  const element = target.element;
  reveal(element);
  const destination = (target.anchor.kind === 'section' && $(':scope > h2', element)) || element;
  destination.tabIndex = -1;
  destination.focus({ preventScroll: true });
  const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) + 20;
  scrollBy(0, element.getBoundingClientRect().top - top);
}
