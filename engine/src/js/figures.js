/* Preserve the authored SVG dimensions when zooming. Wide media may use the sidenote margin. */

import { $, $$, h, keyboardScrollable, tool } from './dom.js';
import { dialog, show } from './dialogs.js';
import { onClear } from './boot.js';

const naturalWidth = (media) => media.naturalWidth ?? media.viewBox.baseVal.width;

function judge(media) {
  const width = media.getBoundingClientRect().width;
  const shrunk = naturalWidth(media) > width + 1;
  media.parentElement.classList.toggle('zx-zoom', shrunk);
}

export function enhanceFigures(main) {
  for (const table of $$('table', main)) {
    const box = h('div.zx-table');
    table.replaceWith(box);
    box.append(table);
    keyboardScrollable(box);
  }

  const lightbox = dialog('zx-dialog.zx-dialog--lightbox');
  lightbox.addEventListener('click', () => lightbox.close());
  const zoom = (figure) => {
    const copy = figure.cloneNode(true);
    copy.removeAttribute('id');
    copy.classList.remove('zx-zoom');
    $('.zx-zoom-btn', copy).remove();
    $('svg[data-drawing="compact"]', copy)?.remove();
    copy.removeAttribute('data-drawing');
    lightbox.replaceChildren(copy);
    show(lightbox);
  };

  const watcher = new ResizeObserver((entries) => entries.forEach(({ target }) => judge(target)));

  onClear(() => {
    lightbox.remove();
    watcher.disconnect();
  });

  for (const figure of $$('figure', main)) {
    if (figure.hasAttribute('data-zx-visual')) continue;
    const media = $(':scope > svg, :scope > img', figure);
    if (!media) continue;

    if (media.viewBox) media.setAttribute('width', media.viewBox.baseVal.width);
    if (figure.closest('.stepper')) continue;
    media.after(tool('expand', '放大查看', () => zoom(figure), '.zx-zoom-btn'));
    figure.addEventListener('click', (event) => {
      if (event.target.closest('svg, img') && !event.target.closest('button') && figure.classList.contains('zx-zoom'))
        zoom(figure);
    });
    watcher.observe(media);
    media.addEventListener('load', () => {
      judge(media);
      fitWide();
    });
  }
}

/* Reset all widths before measuring to avoid feedback between layout and overflow detection. */
export function fitWide() {
  const blocks = $$('main > section:not(.recap) > :is(.zx-table, .zx-code, figure)');
  for (const block of blocks) block.classList.remove('zx-wide');
  const cramped = blocks.filter(isCramped);
  for (const block of cramped) block.classList.add('zx-wide');

  for (const figure of $$('main figure:has(> .zx-zoom-btn)')) judge($(':scope > svg, :scope > img', figure));
}

function isCramped(block) {
  if (block.hasAttribute('data-zx-visual')) return false;
  const media = $(':scope > svg, :scope > img', block);
  if (media) return naturalWidth(media) > block.clientWidth;
  const scroller = $(':scope > pre', block) ?? block;
  return scroller.scrollWidth > scroller.clientWidth;
}

/* Defer grid writes until the next frame to avoid a resize observation loop. */
export function refitOnResize(column) {
  let width = column.clientWidth;
  const observer = new ResizeObserver(() => {
    if (column.clientWidth === width) return;
    width = column.clientWidth;
    requestAnimationFrame(fitWide);
  });
  observer.observe(column);
  onClear(() => observer.disconnect());
}
