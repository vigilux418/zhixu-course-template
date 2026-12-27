/* Packed navigation replaces the lesson within a persistent shell. Dispose per-page listeners and observers on every turn. */

import { $, discardScrollers, h, root } from './dom.js';
import { showPage } from './course.js';

let scope = new AbortController();
const cleanups = [];

export const pageSignal = () => scope.signal;

export const onClear = (cleanup) => cleanups.push(cleanup);

const bodyOf = () => $('main') ?? $('.zx-home');

export async function turn(to, render) {
  scope.abort();
  scope = new AbortController();
  for (const cleanup of cleanups.splice(0)) cleanup();
  $('dialog:modal')?.close();
  discardScrollers();
  showPage(to);
  const next = document.createElement('template');
  next.innerHTML = ZHIXU.body(to);
  $('.zx-side')?.remove();
  bodyOf().replaceWith(next.content);
  document.title = ZHIXU.title(to);
  root.classList.add('zx-loading');
  scrollTo(0, 0);
  await render();
}

export function failed(error) {
  console.error(error);
  root.classList.remove('zx-loading');
  bodyOf().prepend(
    h(
      'p.zx-alert',
      { role: 'alert' },
      `Reader initialization failed: ${error.message}. The original content is still available.`
    )
  );
}

export function rebuild() {
  if (ZHIXU.packed) ZHIXU.onTurn(ZHIXU.file);
  else location.reload();
}
