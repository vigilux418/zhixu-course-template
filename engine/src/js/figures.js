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

// Fragment lookups use document order. On phones the original wide SVG is hidden,
// so a clone that shares its IDs silently loses markers, gradients and use targets.
function scopeFigureReferences(copy) {
  const ids = new Map();
  for (const el of $$('[id]', copy)) {
    const id = 'zx-zoom-' + ids.size;
    ids.set(el.id, id);
    el.id = id;
  }
  if (!ids.size) return;
  for (const el of $$('*', copy)) {
    for (const attr of el.attributes) {
      const value = attr.value;
      if (attr.localName === 'href' && value.startsWith('#') && ids.has(value.slice(1)))
        attr.value = '#' + ids.get(value.slice(1));
      else if (attr.name === 'aria-labelledby' || attr.name === 'aria-describedby')
        attr.value = value.replace(/\S+/g, (key) => ids.get(key) || key);
      else if (/^(?:marker-(?:start|mid|end)|fill|stroke|filter|clip-path|mask|style)$/.test(attr.name))
        attr.value = value.replace(/url\(\s*['"]?#([^'"\s)]+)['"]?\s*\)/gi, (all, key) =>
          ids.has(key) ? 'url(#' + ids.get(key) + ')' : all
        );
    }
  }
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
    scopeFigureReferences(copy);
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
