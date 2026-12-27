'use strict';
/* This function is serialized into the page. It must not capture any module bindings. */

function checkup(only) {
  const issues = [];
  const report = (rule, message) => issues.push({ rule, message });
  const html = document.documentElement;
  const main = document.querySelector('main') ?? document.body;
  const range = document.createRange();
  const CLOSERS = '，。、；：？！）》」』”’';

  const ASCII_CLOSERS = ',.;:?!)]%';

  const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible';
  const place = (el) => {
    const heading = el.closest('main > section')?.querySelector('h2');
    return heading ? `Section "${heading.textContent.trim().slice(0, 14)}"` : 'Page';
  };
  const name = (el) => {
    const classes = [...el.classList]
      .slice(0, 2)
      .map((item) => `.${item}`)
      .join('');
    return `<${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${classes}>`;
  };

  const blockOf = (el) => {
    let block = el;
    while (getComputedStyle(block).display === 'inline') block = block.parentElement;
    const style = getComputedStyle(block);
    const box = block.getBoundingClientRect();
    return {
      el: block,
      left: box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
      top: box.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop),
      size: parseFloat(style.fontSize)
    };
  };

  const charRect = (node, index) => {
    range.setStart(node, index);
    range.setEnd(node, index + 1);
    return range.getClientRects()[0];
  };

  const lineCount = (el) => {
    const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const tops = [];
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) if (rect.width > 1 && rect.height > 1) tops.push(rect.top);
    }
    tops.sort((a, b) => a - b);
    const size = parseFloat(getComputedStyle(el).fontSize);
    return tops.reduce(
      (count, top, index) => (index === 0 || top - tops[index - 1] > size * 0.6 ? count + 1 : count),
      0
    );
  };

  const proseTexts = function* (root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.parentElement.closest('pre, .katex, svg, textarea, button')) yield node;
    }
  };

  const authorSvgs = () =>
    [...main.querySelectorAll('svg')].filter((svg) => visible(svg) && !svg.matches('.zx-icon, .zx-seal'));

  const figureName = (svg) => {
    const figure = svg.closest('figure');
    const label = figure?.querySelector(':scope > figcaption')?.dataset.label;
    if (label) return label;
    return figure?.id ? `Figure #${figure.id}` : 'Figure';
  };

  const svgCoords = (svg) => {
    const frame = svg.getBoundingClientRect();
    if (frame.width <= 0 || frame.height <= 0) return null;
    const vb = svg.viewBox?.baseVal;
    const hasVb = Boolean(vb && vb.width > 0 && vb.height > 0);
    const scale = hasVb ? Math.min(frame.width / vb.width, frame.height / vb.height) : 1;
    const originX = hasVb ? frame.left + (frame.width - vb.width * scale) / 2 - vb.x * scale : frame.left;
    const originY = hasVb ? frame.top + (frame.height - vb.height * scale) / 2 - vb.y * scale : frame.top;
    const view = hasVb
      ? { left: vb.x, right: vb.x + vb.width, top: vb.y, bottom: vb.y + vb.height }
      : { left: 0, right: frame.width, top: 0, bottom: frame.height };
    const boxOf = (el) => {
      const rect = el.getBoundingClientRect();
      return {
        left: (rect.left - originX) / scale,
        right: (rect.right - originX) / scale,
        top: (rect.top - originY) / scale,
        bottom: (rect.bottom - originY) / scale,
        width: rect.width / scale,
        height: rect.height / scale
      };
    };
    return { view, scale, boxOf };
  };

  const localBoundsIn = (el, target) => {
    const box = el.getBBox();
    if (box.width <= 0 && box.height <= 0) return null;
    const from = el.getScreenCTM();
    const to = target.getScreenCTM();
    if (!from || !to || Math.abs(to.a * to.d - to.b * to.c) < 1e-9) return null;
    const rel = to.inverse().multiply(from);
    const xs = [];
    const ys = [];
    for (const [x, y] of [
      [box.x, box.y],
      [box.x + box.width, box.y],
      [box.x, box.y + box.height],
      [box.x + box.width, box.y + box.height]
    ]) {
      const point = new DOMPoint(x, y).matrixTransform(rel);
      xs.push(point.x);
      ys.push(point.y);
    }
    return {
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys)
    };
  };

  const checks = {
    'boot/failed'() {
      if (!html.classList.contains('zx-failed')) return;
      report('boot/failed', document.querySelector('.zx-alert')?.textContent.trim() ?? 'The reader failed to start');
    },

    'page/overflow'() {
      if (html.scrollWidth <= innerWidth + 1) return;
      const clipped = (el) => {
        for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
          if (getComputedStyle(node).overflowX !== 'visible') return true;
        }
        return false;
      };
      const wide = [...document.querySelectorAll('body *')].filter(
        (el) => visible(el) && el.getBoundingClientRect().right > innerWidth + 1 && !clipped(el)
      );
      const outer = wide.filter((el) => !wide.includes(el.parentElement)).slice(0, 3);
      const culprits = outer.map((el) => `${place(el)}, ${name(el)}`).join(', ');
      report(
        'page/overflow',
        `Horizontal overflow: content ${html.scrollWidth} px, viewport ${innerWidth} px. Check ${culprits}.`
      );
    },

    'cells/wrap'() {
      for (const cells of main.querySelectorAll('.cells')) {
        if (!visible(cells)) continue;
        const rows = new Set(
          [...cells.children].filter(visible).map((cell) => Math.round(cell.getBoundingClientRect().top))
        );
        if (rows.size > 1) {
          report('cells/wrap', `${place(cells)}: ${cells.children.length} cells wrap onto ${rows.size} rows`);
        }
      }
    },

    'control/wrap'() {
      for (const control of main.querySelectorAll('button, .zx-stepper-count')) {
        if (!visible(control) || !control.textContent.trim()) continue;
        const lines = lineCount(control);
        if (lines > 1) {
          report('control/wrap', `${place(control)}: "${control.textContent.trim()}" wraps onto ${lines} lines`);
        }
      }
    },

    'table/crushed'() {
      for (const table of main.querySelectorAll('table')) {
        if (!visible(table)) continue;
        const crushed = [...table.querySelectorAll('th, td')].filter((cell) => {
          const style = getComputedStyle(cell);
          const inner = cell.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
          return cell.textContent.trim().length > 1 && inner < parseFloat(style.fontSize) * 2;
        });
        if (crushed.length) {
          const sample = crushed[0].textContent.trim().slice(0, 8);
          report(
            'table/crushed',
            `${place(table)}: ${crushed.length} table cells are narrower than two characters, including "${sample}"`
          );
        }
      }
    },

    'line/orphan-punct'() {
      for (const node of proseTexts(main)) {
        for (let index = 0; index < node.data.length; index += 1) {
          const char = node.data[index];
          const ascii = ASCII_CLOSERS.includes(char);
          if (!CLOSERS.includes(char) && !ascii) continue;
          const rect = charRect(node, index);
          if (!rect || getComputedStyle(node.parentElement).visibility !== 'visible') continue;
          const block = blockOf(node.parentElement);
          if (Math.abs(rect.left - block.left) >= 2 || rect.top - block.top < block.size * 0.6) continue;
          const lead = document.createRange();
          lead.setStart(block.el, 0);
          lead.setEnd(node, index);
          const text = lead.toString();
          if (ascii && (!text || /\s$/.test(text))) continue;

          if (
            char === '.' &&
            /[A-Za-z]/.test(node.data[index - 1] ?? '') &&
            /[A-Za-z]/.test(node.data[index + 1] ?? '')
          ) {
            continue;
          }
          const before = text.replace(/\s+/g, ' ').slice(-10);
          const after = node.data.slice(index + 1, index + 5);
          report(
            'line/orphan-punct',
            `${place(block.el)}: a line starts with "${char}" near "…${before}[${char}]${after}…"`
          );
        }
      }
    },

    'line/orphan-open'() {
      const OPENERS = '（《〈【〔［｛“‘「『([{';
      for (const node of proseTexts(main)) {
        for (let index = 0; index < node.data.length; index += 1) {
          if (!OPENERS.includes(node.data[index])) continue;
          const rect = charRect(node, index);
          if (!rect || getComputedStyle(node.parentElement).visibility !== 'visible') continue;
          const next = upcoming(node, index);
          if (!next || next.top <= rect.top + rect.height / 2) continue;
          report(
            'line/orphan-open',
            `${place(node.parentElement)}: a line ends with "${node.data[index]}" near "…${node.data.slice(Math.max(0, index - 8), index + 1)}[line break]…"`
          );
        }
      }

      function upcoming(node, index) {
        const rect = (text, at) => {
          range.setStart(text, at);
          range.setEnd(text, at + 1);
          return range.getClientRects()[0];
        };
        if (!/\s/.test(node.data[index + 1] ?? '')) return node.data[index + 1] ? rect(node, index + 1) : null;
        for (let sibling = node.parentElement.nextSibling; sibling; sibling = sibling.nextSibling) {
          if (sibling.nodeType === Node.TEXT_NODE) {
            const at = sibling.data.search(/\S/);
            if (at >= 0) return rect(sibling, at);
            continue;
          }
          if (sibling.nodeType !== Node.ELEMENT_NODE || sibling.tagName === 'WBR') continue;
          const box = sibling.getClientRects()[0];
          if (box) return box;
        }
        return null;
      }
    },

    /* Measure the visible sidenote marker rather than its zero-height superscript. */
    'line/orphan-ref'() {
      for (const ref of main.querySelectorAll('sup.zx-ref')) {
        if (!visible(ref)) continue;
        const block = blockOf(ref.parentElement);
        if (Math.abs(ref.querySelector('button').getBoundingClientRect().left - block.left) < 2) {
          report('line/orphan-ref', `${place(ref)}: sidenote marker ${ref.textContent.trim()} starts a line`);
        }
      }
    },

    'line/stretched'() {
      for (const block of main.querySelectorAll('p')) {
        const style = getComputedStyle(block);
        if (style.textAlign !== 'justify' || !visible(block)) continue;
        const limit = parseFloat(style.fontSize) * 1.5;
        search: for (const node of proseTexts(block)) {
          for (let index = 0; index < node.data.length; index += 1) {
            if (!/\p{Script=Han}/u.test(node.data[index]) || !(charRect(node, index)?.width > limit)) continue;
            const near = node.data.slice(Math.max(0, index - 4), index + 5);
            report('line/stretched', `${place(block)}: justification creates excessive spacing near "${near}"`);
            break search;
          }
        }
      }
    },

    'svg/text-size'() {
      for (const svg of authorSvgs()) {
        for (const text of svg.querySelectorAll('text')) {
          const m = text.getScreenCTM();
          if (!m || !visible(text) || !text.textContent.trim()) continue;
          const size = parseFloat(getComputedStyle(text).fontSize) * Math.hypot(m.c, m.d);
          if (size > 0 && size < 10.9) {
            report(
              'svg/text-size',
              `${place(svg)}: SVG label "${text.textContent.trim().slice(0, 12)}" renders at only ${size.toFixed(1)} px`
            );
            break;
          }
        }
      }
    },
    'svg/text-out'() {
      for (const svg of authorSvgs()) {
        const coords = svgCoords(svg);
        if (!coords) continue;
        const frame = coords.view;
        for (const text of svg.querySelectorAll('text')) {
          const box = coords.boxOf(text);
          const out = Math.max(
            frame.left - box.left,
            box.right - frame.right,
            frame.top - box.top,
            box.bottom - frame.bottom
          );
          if (box.width > 0 && out > 1.5) {
            const words = text.textContent.trim().slice(0, 12);
            report(
              'svg/text-out',
              `${place(svg)}: SVG label "${words}" extends ${Math.round(out)} px beyond the viewport`
            );
          }
        }
      }
    },

    'svg/text-box'() {
      for (const svg of authorSvgs()) {
        const coords = svgCoords(svg);
        if (!coords) continue;
        for (const node of svg.querySelectorAll('g[data-node]')) {
          if (node.parentElement?.closest('g[data-node]')) continue;
          const rects = [...node.querySelectorAll('rect')].filter((el) => el.closest('g[data-node]') === node);
          if (rects.length !== 1) continue;
          const rect = rects[0];
          const frame = rect.getBBox();
          const rectCtm = rect.getScreenCTM();
          if (frame.width <= 0 || frame.height <= 0 || !rectCtm) continue;
          const scaleX = Math.hypot(rectCtm.a, rectCtm.b) / coords.scale || 1;
          const scaleY = Math.hypot(rectCtm.c, rectCtm.d) / coords.scale || 1;
          const texts = [...node.querySelectorAll('text')].filter((el) => el.closest('g[data-node]') === node);
          for (const text of texts) {
            const box = localBoundsIn(text, rect);
            if (!box || box.right - box.left <= 0) continue;
            const sides = [
              ['left', (frame.x - box.left) * scaleX],
              ['right', (box.right - (frame.x + frame.width)) * scaleX],
              ['top', (frame.y - box.top) * scaleY],
              ['bottom', (box.bottom - (frame.y + frame.height)) * scaleY]
            ].filter(([, over]) => over > 1.5);
            if (sides.length) {
              const words = text.textContent.trim().slice(0, 12);
              const detail = sides.map(([dir, over]) => `${dir}: ${Math.round(over)}`).join(', ');
              const label = figureName(svg);
              const owner = label === 'Figure' ? 'SVG' : `${label}`;
              report(
                'svg/text-box',
                `${place(svg)}: ${owner} label "${words}" exceeds its node bounds (${detail}, SVG units)`
              );
            }
          }
        }
      }
    },

    'svg/text-overlap'() {
      for (const svg of authorSvgs()) {
        const coords = svgCoords(svg);
        if (!coords) continue;
        const texts = [...svg.querySelectorAll('text')]
          .map((text) => ({ words: text.textContent.trim().slice(0, 12), box: coords.boxOf(text) }))
          .filter(({ box }) => box.width > 0);
        texts.forEach((first, index) => {
          for (const second of texts.slice(index + 1)) {
            const width = Math.min(first.box.right, second.box.right) - Math.max(first.box.left, second.box.left);
            const height = Math.min(first.box.bottom, second.box.bottom) - Math.max(first.box.top, second.box.top);
            if (width > 2 && height > Math.min(first.box.height, second.box.height) / 2) {
              report('svg/text-overlap', `${place(svg)}: SVG labels "${first.words}" and "${second.words}" overlap`);
            }
          }
        });
      }
    },

    'media/broken'() {
      for (const image of main.querySelectorAll('img')) {
        if (image.complete && image.naturalWidth === 0) {
          report('media/broken', `${place(image)}: image failed to load (${image.getAttribute('src')})`);
        }
      }
    }
  };

  for (const [rule, run] of Object.entries(checks)) if (!only || only.includes(rule)) run();
  return issues;
}

module.exports = { checkup };
