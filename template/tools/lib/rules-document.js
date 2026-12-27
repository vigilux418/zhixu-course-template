'use strict';
/* Validate document structure and prevent unsupported executable content. */
const { ENGINE_STYLE, ENGINE_SCRIPT } = require('./files');
const { attr, attrText, getAttr, isElement, isText, significantChildren, textOf } = require('./dom');
const { isExternal } = require('./refs');
const { FILE_START } = require('./report');

const FORBIDDEN_ELEMENTS = new Set(['script', 'style', 'iframe', 'object', 'embed', 'form']);
const URL_ATTRIBUTES = new Map([
  ['img', ['src', 'srcset']],
  ['source', ['src', 'srcset']],
  ['audio', ['src']],
  ['video', ['src', 'poster']],
  ['track', ['src']],
  ['link', ['href']]
]);

function isEngineScript(element) {
  return element.name === 'script' && attr(element, 'src') === ENGINE_SCRIPT && element.parent.name === 'head';
}

const isMeta = (element, name) => element.name === 'meta' && attr(element, 'name') === name;
const flawless = () => null;

const HEAD_LINES = [
  {
    label: '<meta charset="utf-8">',
    matches: (element) => element.name === 'meta' && getAttr(element, 'charset') !== undefined,
    flaw: (element) => (attr(element, 'charset').toLowerCase() === 'utf-8' ? null : 'Set charset to utf-8')
  },
  {
    label: '<meta name="viewport" content="width=device-width, initial-scale=1">',
    matches: (element) => isMeta(element, 'viewport'),
    flaw: flawless
  },
  {
    label: '<title>',
    matches: (element) => element.name === 'title',
    flaw: (element) => (textOf(element).trim() ? null : 'Provide a nonempty <title> for the table of contents')
  },
  {
    label: '<meta name="description" content="…">',
    matches: (element) => isMeta(element, 'description'),
    flaw: (element) => (attrText(element, 'content') ? null : 'The description content must not be empty')
  },
  {
    label: `<link rel="stylesheet" href="${ENGINE_STYLE}">`,
    matches: (element) =>
      element.name === 'link' && attr(element, 'rel') === 'stylesheet' && attr(element, 'href') === ENGINE_STYLE,
    flaw: flawless
  },
  {
    label: `<script src="${ENGINE_SCRIPT}"></script>`,
    matches: isEngineScript,
    flaw: (element) =>
      element.attrs.length === 1 ? null : 'The runtime script accepts only src. Remove async, defer and type.'
  }
];

function checkHead(head, report) {
  const found = new Map();
  for (const node of significantChildren(head)) {
    const line = HEAD_LINES.find(({ matches }) => isElement(node) && matches(node));
    if (line && !found.has(line)) {
      found.set(line, node);
    } else if (line) {
      report.error(node, 'head/extra', `Duplicate ${line.label}`);
    } else if (isText(node) || !FORBIDDEN_ELEMENTS.has(node.name)) {
      report.error(
        node,
        'head/extra',
        'Remove extra elements from <head>. Use the six entries in the lesson scaffold.'
      );
    }
  }
  for (const line of HEAD_LINES) {
    const element = found.get(line);
    const flaw = element ? line.flaw(element) : `Missing ${line.label} in <head>`;
    if (flaw) report.error(element || head, 'head/required', flaw);
  }
}

function kindOf(node) {
  return isElement(node) ? node.name : node.type;
}

function hasShape(parent, kinds) {
  const nodes = significantChildren(parent);
  return nodes.length === kinds.length && nodes.every((node, index) => kindOf(node) === kinds[index]);
}

function checkSkeleton(lesson, report) {
  const { root } = lesson.doc;
  const [doctype] = significantChildren(root);
  if (!hasShape(root, ['doctype', 'html']) || doctype.value.toLowerCase() !== 'html') {
    report.error(
      FILE_START,
      'html/document',
      'Start the file with <!doctype html> followed by a single <html> element'
    );
  }
  if (!lesson.html) return;
  if (!hasShape(lesson.html, ['head', 'body'])) {
    report.error(lesson.html, 'html/document', 'Place only <head> and <body> inside <html>, in that order');
  }
  if (!attrText(lesson.html, 'lang')) {
    report.error(lesson.html, 'head/lang', 'Set the language on <html>, e.g. lang="zh-CN"');
  }
  if (lesson.head) checkHead(lesson.head, report);
}

function srcsetUrls(value) {
  return value.split(',').map((candidate) => candidate.trim().split(/\s+/)[0]);
}

function externalUrls(element) {
  const urls = [];
  for (const name of URL_ATTRIBUTES.get(element.name) || []) {
    const value = attr(element, name) || '';
    urls.push(...(name === 'srcset' ? srcsetUrls(value) : [value.trim()]));
  }
  return urls.filter(isExternal);
}

function checkForbidden(element, report) {
  if (FORBIDDEN_ELEMENTS.has(element.name) && !isEngineScript(element)) {
    report.error(element, 'forbidden/element', `Element <${element.name}> is not allowed`);
  }
  for (const attribute of element.attrs) {
    const name = attribute.name.toLowerCase();
    if (name === 'style' || name.startsWith('on')) {
      report.error(
        attribute,
        'forbidden/attr',
        `Attribute ${attribute.name} is not allowed. Use documented classes and built-in interactions.`
      );
    }
  }
  for (const url of externalUrls(element)) {
    report.error(
      element,
      'forbidden/external',
      `External resource ${url} is not allowed. Store images, media and fonts locally.`
    );
  }
}

function checkDocument(lesson, report) {
  checkSkeleton(lesson, report);
  for (const element of lesson.elements) checkForbidden(element, report);
}

module.exports = { checkDocument };
