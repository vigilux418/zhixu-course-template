/* Only one modal can be open at a time. The docked notebook is nonmodal. */

import { $, h, tool } from './dom.js';

export function dialog(classes, ...children) {
  const el = h(`dialog.${classes}`, null, ...children);

  let pressedOnBackdrop = false;
  el.addEventListener('pointerdown', (event) => {
    pressedOnBackdrop = event.target === el;
  });
  el.addEventListener('click', (event) => {
    if (pressedOnBackdrop && event.target === el) closePanel(el);
  });
  document.body.append(el);
  return el;
}

export function panel(classes, title, ...children) {
  const el = dialog(classes);
  if (typeof title === 'string') el.setAttribute('aria-label', title);
  const close = tool('close', '关闭', () => closePanel(el));
  el.append(h('div.zx-dialog-head', null, h('h2', null, title), close), ...children);
  return el;
}

export function show(el, opened) {
  const modal = $('dialog:modal');
  if (modal === el) {
    opened?.();
    return;
  }
  if (modal) closePanel(modal, () => openModal(el, opened));
  else openModal(el, opened);
}

const panelGuards = new WeakMap();

export function guardPanel(el, guard) {
  panelGuards.set(el, guard);
  el.addEventListener('cancel', (event) => {
    event.preventDefault();
    closePanel(el);
  });
}

export function closePanel(el, closed) {
  const close = () => {
    el.close();
    closed?.();
  };
  const guard = panelGuards.get(el);
  if (guard) guard(close);
  else close();
}

function openModal(el, opened) {
  if (!el.isConnected || el.open) return;

  el.showModal();
  opened?.();
}

let noticeTimer;
export function studyNotice(text) {
  let el = $('.zx-study-notice');
  if (!el) {
    el = h('div.zx-study-notice', { role: 'status' });
    document.body.append(el);
  }
  el.textContent = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => el.remove(), 4000);
}

export const modalOpen = () => Boolean($('dialog:modal'));
