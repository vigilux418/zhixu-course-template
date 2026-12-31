'use strict';
/* Helpers for traversing the parsed lesson tree. */

const BLOCK_ELEMENTS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'dd',
  'details',
  'dialog',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hgroup',
  'hr',
  'li',
  'main',
  'menu',
  'nav',
  'ol',
  'p',
  'pre',
  'search',
  'section',
  'summary',
  'table',
  'ul'
]);

const isBlock = (node) => BLOCK_ELEMENTS.has(node.name);
const isElement = (node) => node.type === 'element';
const isText = (node) => node.type === 'text';

function getAttr(element, name) {
  return element.attrs.find((attr) => attr.name === name);
}

function attr(element, name) {
  const found = getAttr(element, name);
  return found && found.value;
}

function attrText(element, name) {
  return (attr(element, name) || '').trim();
}

function classesOf(element) {
  // DOMTokenList separates tokens at ASCII whitespace only. A non-breaking space is part of the class.
  return (attr(element, 'class') || '').split(/[\t\n\f\r ]+/).filter(Boolean);
}

function hasClass(element, name) {
  return classesOf(element).includes(name);
}

function is(node, name, className) {
  return node.name === name && hasClass(node, className);
}

function childElements(node) {
  return node.children.filter(isElement);
}

function* descendants(node) {
  for (const child of childElements(node)) {
    yield child;
    yield* descendants(child);
  }
}

function textExcept(node, skip) {
  if (isText(node)) return node.value;
  if (!node.children || skip(node)) return '';
  return node.children.map((child) => textExcept(child, skip)).join('');
}

function textOf(node) {
  return textExcept(node, () => false);
}

function collapse(text) {
  return text.replace(/\s+/g, ' ').trim();
}

function significantChildren(node) {
  return node.children.filter((child) => child.type !== 'comment' && !(isText(child) && child.value.trim() === ''));
}

function firstNonText(element) {
  return element.children.find((child) => !isText(child));
}

function closest(element, test) {
  for (let node = element; isElement(node); node = node.parent) {
    if (test(node)) return node;
  }
  return null;
}

function previousElement(element) {
  const siblings = childElements(element.parent);
  return siblings[siblings.indexOf(element) - 1];
}

function firstBlockInside(element) {
  for (const inner of descendants(element)) {
    if (isBlock(inner)) return inner;
  }
  return null;
}

module.exports = {
  isBlock,
  isElement,
  isText,
  getAttr,
  attr,
  attrText,
  classesOf,
  hasClass,
  is,
  childElements,
  descendants,
  textExcept,
  textOf,
  collapse,
  significantChildren,
  firstNonText,
  closest,
  previousElement,
  firstBlockInside
};
