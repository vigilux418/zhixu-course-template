import { dict } from './plain.js';

export const root = document.documentElement;

export const wideScreen = matchMedia('(min-width: 1280px)');

export const $ = (selector, scope = document) => scope.querySelector(selector);
export const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];

/* Ignore composing keystrokes, including IMEs that report key code 229 after composition ends. */
export const composing = (event) => event.isComposing || event.keyCode === 229;

/* Skip false, null and undefined children and attributes. */
export function h(spec, attrs, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag);
  if (classes.length) el.className = classes.join(' ');
  for (const [name, value] of Object.entries(attrs ?? dict())) {
    if (value === null || value === undefined || value === false) continue;
    el.setAttribute(name, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false));
  return el;
}

export function parse(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content.firstElementChild;
}

const ICONS = {
  tools:
    '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  book: '<path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/>',
  review: '<path d="M3 5v6h6M4 10a8 8 0 1 1 2 8M12 8v5l3 2"/>',
  practice: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 12l3 3 5-6"/>',
  reason: '<path d="M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9zm1 4h4"/>',
  save: '<path d="M4 14v5h16v-5M12 3v11m-4-4 4 4 4-4"/>',
  keys: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.1m4 0h.1m4 0h.1m4 0h.1M6 12h.1m4 0h.1m4 0h.1m4 0h.1M8 15h8"/>',
  arrow: '<path d="M3 12h17m-7-7 7 7-7 7"/>',
  study:
    '<path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-6 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/><path d="M8 9h8M8 13h5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  note: '<path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17z"/><path d="M14.5 7.5l3 3"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3" stroke-linecap="round"/>',
  print: '<path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="8" rx="2"/><path d="M7 14h10v6H7z"/>',
  type: '<path d="M3 18l5-12 5 12M5 14h6"/><circle cx="17.5" cy="14.5" r="3"/><path d="M20.5 11.5V18"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  prev: '<path d="M14.5 6l-6 6 6 6"/>',
  next: '<path d="M9.5 6l6 6-6 6"/>',
  expand: '<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>',
  folio:
    '<g fill="currentColor" stroke="none"><path d="M1 3.5 10.5 7v15L1 18.5z"/><path d="M13 7 23 2v15.5L13 22z"/><path d="m5.5 1 9 2.4-3 1.6-6-2Z" opacity=".6"/></g>',
  focus: '<path d="M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M8 10h8m-8 4h8"/>',
  link: '<path d="M10.5 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M13.5 10.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>'
};

export function icon(name) {
  return parse(`<svg class="zx-icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`);
}

export function tool(name, label, onClick, extraClass = '') {
  const button = h(`button.zx-tool${extraClass}`, { type: 'button', 'aria-label': label, title: label }, icon(name));
  button.addEventListener('click', onClick);
  return button;
}

/* Make overflowing content keyboard-scrollable only when necessary. */
const scrollers = new Set();

export function refreshScrollers() {
  for (const el of scrollers) {
    if (el.scrollWidth > el.clientWidth) el.tabIndex = 0;
    else el.removeAttribute('tabindex');
  }
}

export function discardScrollers() {
  scrollerWatcher.disconnect();
  scrollers.clear();
}

const scrollerWatcher = new ResizeObserver(refreshScrollers);

export function keyboardScrollable(el) {
  scrollers.add(el);
  scrollerWatcher.observe(el);
}

/* Reveal hidden ancestors before navigating to a search hit. */
const revealers = new WeakMap();

export const revealable = (el, show) => revealers.set(el, show);

export function reveal(el) {
  for (let node = el; node; node = node.parentElement) {
    if (node.tagName === 'DETAILS') node.open = true;
    revealers.get(node)?.();
  }
}

export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  h('a', { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

export const today = () => new Date().toLocaleDateString('sv-SE');
