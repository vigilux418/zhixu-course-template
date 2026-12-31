'use strict';
/* This function is serialized into the page. It must not capture any module bindings. */

function checkup(only, visual = false) {
  const issues = [];
  const report = (rule, message) => issues.push({ rule, message });
  const html = document.documentElement;
  const main = visual ? document.body : (document.querySelector('main') ?? document.body);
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

  // Project oriented boxes onto their edge normals (separating axis test). All distances
  // are CSS pixels, including for rotated, skewed and independently scaled groups.
  const project = (points, [nx, ny]) => {
    const values = points.map(({ x, y }) => nx * x + ny * y);
    return [Math.min(...values), Math.max(...values)];
  };
  const unit = (x, y) => {
    const length = Math.hypot(x, y);
    return [x / length, y / length];
  };
  const screenAxes = [
    [1, 0],
    [0, 1]
  ];
  // Chromium can return a box and checkVisibility() = true under SVG display="none".
  const rendered = (el) =>
    el.getClientRects().length > 0 &&
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    !el.closest('defs, symbol, clipPath, mask, marker, pattern');
  const measure = (el) => {
    if (!rendered(el)) return null;
    const { x, y, width, height } = el.getBBox();
    const matrix = el.getScreenCTM();
    if (!matrix || width <= 0 || height <= 0) return null;
    // The adjugate rows are edge normals. A collapsed group has no inverse or area.
    const { a, b, c, d } = matrix;
    const determinant = a * d - b * c;
    if (!determinant || !Number.isFinite(determinant)) return null;
    const sign = Math.sign(determinant);
    const point = (u, v) => new DOMPoint(u, v).matrixTransform(matrix);
    const points = [point(x, y), point(x + width, y), point(x, y + height), point(x + width, y + height)];
    const [left, right] = project(points, screenAxes[0]);
    const [top, bottom] = project(points, screenAxes[1]);
    return {
      points,
      axes: [unit(sign * d, -sign * c), unit(-sign * b, sign * a)],
      scaleY: Math.abs(determinant) / Math.hypot(a, b),
      left,
      right,
      top,
      bottom
    };
  };
  const overflow = (inner, outer) => {
    const sides = ['left', 'right', 'top', 'bottom'];
    return outer.axes
      .flatMap((axis) => {
        const [lo, hi] = project(outer.points, axis);
        const [a, b] = project(inner.points, axis);
        return [lo - a, b - hi];
      })
      .map((over, i) => (over > 1.5 ? `${sides[i]} ${over.toFixed(1)} px` : ''))
      .filter(Boolean)
      .join(', ');
  };
  const intersects = (a, b) => {
    if (a.bottom <= b.top || b.bottom <= a.top) return false;
    return [a, b].every((box) =>
      box.axes.every((axis, i) => {
        const [a0, a1] = project(a.points, axis);
        const [b0, b1] = project(b.points, axis);
        // A font's full ascent and descent include space around the ink.
        const tolerance = box.label && i === 1 ? Math.min(a1 - a0, b1 - b0) / 2 : 2;
        return Math.min(a1, b1) - Math.max(a0, b0) > tolerance;
      })
    );
  };

  function inspectSvg(svg) {
    if (!rendered(svg) || svg.matches('.zx-icon, .zx-seal, [aria-hidden="true"]') || svg.ownerSVGElement) return;
    const frame = svg.getBoundingClientRect();
    if (!frame.width || !frame.height) return;
    const viewport = {
      axes: screenAxes,
      points: [
        { x: frame.left, y: frame.top },
        { x: frame.right, y: frame.bottom }
      ]
    };
    const figure = svg.closest('figure');
    const stepper = figure?.parentElement.closest('.stepper');
    const step = stepper ? [...stepper.querySelectorAll(':scope > figure')].indexOf(figure) + 1 : 0;
    const name =
      figure?.querySelector(':scope > figcaption')?.dataset.label ||
      figure?.id ||
      svg.id ||
      svg.getAttribute('aria-label')?.slice(0, 28);
    const issue = (rule, message) => {
      const prefix = step ? 'step ' + step + ', ' : '';
      if (!only || only.includes(rule)) report(rule, `${place(svg)}: ${prefix}${name || 'SVG'} — ${message}`);
    };
    const words = (el) => el?.textContent.trim().replace(/\s+/g, ' ').slice(0, 24);
    // A failed numeric calculation can silently drop a mark before it has a box to measure.
    for (const mark of svg.querySelectorAll('path, polyline, polygon, rect, line, circle, ellipse, text, g, use')) {
      const bad = [...mark.attributes].find(
        ({ name, value }) =>
          /^(?:d|points|x|y|[xy][12]|c[xy]|r[xy]?|width|height|transform)$/.test(name) &&
          /(?:^|[\s,(MmLlHhVvCcSsQqTtAa])[+-]?(?:NaN|Infinity|undefined|null)(?![a-z_-])/.test(value)
      );
      if (bad && rendered(mark))
        issue(
          'svg/invalid',
          `Invalid ${bad.name} on <${mark.localName}${mark.id ? '#' + mark.id : ''}>: ${bad.value.slice(0, 72)}`
        );
      if (mark.localName === 'use') {
        const target = mark.href.baseVal;
        if (target.startsWith('#') && !document.getElementById(target.slice(1)) && rendered(mark))
          issue('svg/reference', `Missing <use> target ${target}`);
      }
      for (const ref of mark.attributes) {
        if (!['marker-start', 'marker-mid', 'marker-end'].includes(ref.name)) continue;
        const id = ref.value.trim().match(/^url\(\s*['"]?#([^'"\s)]+)['"]?\s*\)$/)?.[1];
        if (id && document.getElementById(id)?.localName !== 'marker' && rendered(mark))
          issue('svg/reference', 'Missing ' + ref.name + ' marker #' + id);
      }
    }
    const nodes = new Map();
    const boxes = [];
    for (const group of svg.querySelectorAll('g[data-node]')) {
      if (group.parentElement.closest('g[data-node]')) continue;
      const rects = group.querySelectorAll('rect');
      if (rects.length !== 1) continue;
      const box = measure(rects[0]);
      if (!box) continue;
      box.owner = group;
      box.name = `node "${group.id || group.dataset.node || words(group.querySelector('text')) || nodes.size + 1}"`;
      nodes.set(group, box);
      boxes.push(box);
      const excess = overflow(box, viewport);
      if (excess) issue('svg/node-out', `${box.name} extends beyond the viewport (${excess})`);
    }
    const painted = (color, opacity) => color !== 'none' && Number(opacity) > 0 && !/^rgba\(.*,\s*0\)$/.test(color);
    let small = false;
    for (const text of svg.querySelectorAll('text')) {
      const label = words(text);
      const box = measure(text);
      const style = getComputedStyle(text);
      const unpainted =
        !text.childElementCount &&
        !painted(style.fill, style.fillOpacity) &&
        !painted(style.stroke, style.strokeOpacity);
      if (!label || !box || unpainted) {
        if (text.hasAttribute('data-fact'))
          issue('svg/fact', 'Declared label "' + text.dataset.fact + '" is not visible');
        continue;
      }
      box.label = true;
      box.halo = text.hasAttribute('data-halo');
      box.name = `label "${label}"`;
      box.owner = text.closest('g[data-node]');
      boxes.push(box);
      const size = parseFloat(style.fontSize) * box.scaleY;
      if (!small && size > 0 && size < 10.9) {
        issue('svg/text-size', `${box.name} renders at only ${size.toFixed(1)} px`);
        small = true;
      }
      const outside = overflow(box, viewport);
      if (outside) issue('svg/text-out', `${box.name} extends beyond the viewport (${outside})`);
      const node = nodes.get(box.owner);
      const excess = node && overflow(box, node);
      if (excess) issue('svg/text-box', `${box.name} exceeds its node bounds (${excess})`);
    }
    // Distances to the four sides are measured along the transformed box normals.
    const depth = (point, box) =>
      Math.min(
        ...box.axes.map(([nx, ny]) => {
          const [lo, hi] = project(box.points, [nx, ny]);
          const dot = point.x * nx + point.y * ny;
          return Math.min(dot - lo, hi - dot);
        })
      );
    // Sample simple marker outlines in their actual tangent frame. A path can end
    // inside the viewport while the back of its arrowhead extends past the edge.
    const checkTip = (marker, line, length, matrix, style) => {
      const shape = marker.firstElementChild;
      const view = marker.viewBox.baseVal;
      if (
        !shape?.matches('path:only-child, polygon:only-child, polyline:only-child') ||
        !view.width ||
        !view.height ||
        getComputedStyle(shape).transform !== 'none' ||
        style.vectorEffect === 'non-scaling-stroke'
      )
        return;
      const sx = marker.markerWidth.baseVal.value / view.width;
      const sy = marker.markerHeight.baseVal.value / view.height;
      if (Math.abs(sx - sy) > 1e-6) return;
      const scale = sx * (marker.getAttribute('markerUnits') === 'userSpaceOnUse' ? 1 : parseFloat(style.strokeWidth));
      const end = line.getPointAtLength(length);
      const prev = line.getPointAtLength(length - Math.min(0.05, length / 2));
      const transform = matrix
        .translate(end.x, end.y)
        .rotate((Math.atan2(end.y - prev.y, end.x - prev.x) * 180) / Math.PI)
        .scale(scale)
        .translate(-marker.refX.baseVal.value, -marker.refY.baseVal.value);
      const perimeter = shape.getTotalLength();
      if (!perimeter) return;
      for (let i = 0; i <= 24; i++) {
        const p = shape.getPointAtLength((perimeter * i) / 24);
        if (p.x < view.x || p.x > view.x + view.width || p.y < view.y || p.y > view.y + view.height) continue;
        if (depth(p.matrixTransform(transform), viewport) < -1.5) {
          issue('svg/arrow', 'Arrowhead of "' + line.dataset.arrow + '" extends beyond the viewport');
          return;
        }
      }
    };
    for (const mark of svg.querySelectorAll('[data-arrow], [marker-end]')) {
      const arrow = mark.dataset.arrow;
      const style = getComputedStyle(mark);
      const matrix = mark.getScreenCTM?.();
      if (
        !matrix ||
        !rendered(mark) ||
        !mark.getTotalLength ||
        !painted(style.stroke, style.strokeOpacity) ||
        !parseFloat(style.strokeWidth)
      ) {
        if (arrow) issue('svg/arrow', 'No visible stroke for "' + arrow + '"');
        continue;
      }
      const length = mark.getTotalLength();
      const at = (fraction) => mark.getPointAtLength(length * fraction).matrixTransform(matrix);
      if (arrow) {
        const route = arrow.trim().split(/\s+/);
        const marker = document.getElementById(style.markerEnd.match(/#([^"')]+)["']?\)$/)?.[1] || '');
        if (
          !length ||
          route.length !== 2 ||
          marker?.localName !== 'marker' ||
          marker.ownerSVGElement !== svg ||
          ![...marker.querySelectorAll('path,polygon,polyline,rect,line,circle,ellipse,use')].some((shape) => {
            const paint = getComputedStyle(shape);
            return (
              paint.display !== 'none' &&
              paint.visibility === 'visible' &&
              Number(paint.opacity) > 0 &&
              (painted(paint.fill, paint.fillOpacity) || painted(paint.stroke, paint.strokeOpacity))
            );
          }) ||
          !['auto', 'auto-start-reverse'].includes(marker.getAttribute('orient')) ||
          !marker.markerWidth.baseVal.value ||
          !marker.markerHeight.baseVal.value
        ) {
          issue(
            'svg/arrow',
            'Use a nonempty route and a painted, auto-oriented end marker in this SVG for "' + arrow + '"'
          );
          continue;
        }
        checkTip(marker, mark, length, matrix, style);
        route.forEach((key, index) => {
          const ends = [...nodes.values()].filter((node) => node.owner.dataset.node === key);
          const end = index ? 'End' : 'Start';
          const distance = ends.length === 1 ? depth(at(index), ends[0]) : NaN;
          if (!(distance >= -8 && distance <= 2))
            issue('svg/arrow', end + ' of "' + arrow + '" must touch the boundary of node "' + key + '" (within 8 px)');
        });
      }
      if (!length || style.markerEnd === 'none') continue;
      // Sample the centerline, excluding deliberate halos and node labels behind opaque fills.
      const bounds = mark.getBoundingClientRect();
      const candidates = boxes.filter(
        (box) =>
          (box.label ? !box.halo && !box.owner : arrow) &&
          box.left < bounds.right &&
          box.right > bounds.left &&
          box.top < bounds.bottom &&
          box.bottom > bounds.top
      );
      if (!candidates.length && !arrow) continue;
      // Later opaque swatches can hide the shaft deliberately. Never let one hide the tip.
      const covers = [...svg.querySelectorAll('rect,circle,ellipse')]
        .filter((shape) => {
          if (!(mark.compareDocumentPosition(shape) & Node.DOCUMENT_POSITION_FOLLOWING) || !rendered(shape))
            return false;
          const fill = getComputedStyle(shape);
          return (
            Number(fill.opacity) === 1 &&
            Number(fill.fillOpacity) === 1 &&
            fill.fill !== 'none' &&
            !fill.fill.startsWith('rgba(')
          );
        })
        .map((shape) => {
          const inverse = shape.getScreenCTM().inverse();
          return (point) => shape.isPointInFill(point.matrixTransform(inverse));
        });
      const count = Math.min(384, Math.ceil((length * Math.hypot(matrix.a, matrix.b, matrix.c, matrix.d)) / 3));
      if (count && covers.some((covered) => covered(at(1)) && covered(at(1 - Math.min(2 / count, 0.5))))) {
        issue(
          'svg/route',
          'An opaque shape overlaps the end of ' + (arrow || 'a marked line') + '. Check the arrowhead.'
        );
        continue;
      }
      for (let j = 0; j <= count && count; j++) {
        const point = at(j / count);
        const hit = candidates.find(
          (box) => depth(point, box) > 3.5 && (!box.label || !covers.some((covered) => covered(point)))
        );
        if (hit) {
          issue('svg/route', 'Arrow crosses ' + hit.name);
          break;
        }
      }
    }
    boxes.sort((a, b) => a.left - b.left);
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      for (let j = i + 1; j < boxes.length && boxes[j].left < a.right; j++) {
        const b = boxes[j];
        if (a.label !== b.label && a.owner === b.owner) continue;
        if (!intersects(a, b)) continue;
        const rule = a.label !== b.label ? 'svg/text-node' : a.label ? 'svg/text-overlap' : 'svg/node-overlap';
        issue(rule, `${a.name} overlaps ${b.name}`);
      }
    }
  }

  // Inspect every screen layout without advancing reader state or changing the captured page.
  const restore = [];
  if (!visual && !matchMedia('print').matches) {
    const expose = (query, attr, value) => {
      for (const el of main.querySelectorAll(query)) {
        const before = el.getAttribute(attr);
        if (value === null) el.removeAttribute(attr);
        else el.setAttribute(attr, value);
        restore.push(() => (before === null ? el.removeAttribute(attr) : el.setAttribute(attr, before)));
      }
    };
    expose('.stepper[data-step] > figure:not(.is-current):has(svg)', 'style', 'visibility:visible');
    expose('.tabs > [data-tab][hidden]:has(figure svg)', 'hidden', null);
    expose('details[name]:has(figure svg)', 'name', null);
    expose('details:not([open]):has(figure svg)', 'open', '');
  }
  try {
    for (const svg of main.querySelectorAll('svg')) inspectSvg(svg);
  } finally {
    for (const reset of restore.reverse()) reset();
  }

  const checks = {
    'cells/print'() {
      if (!matchMedia('print').matches) return;
      for (const row of main.querySelectorAll('.cells')) {
        if (visible(row) && row.scrollWidth > row.clientWidth + 1)
          report(
            'cells/print',
            place(row) + ': printed cells exceed the available width by ' + (row.scrollWidth - row.clientWidth) + ' px'
          );
      }
    },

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
          return cell.textContent.trim().length > 1 && inner < parseFloat(style.fontSize) * (visual ? 1.8 : 2);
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

    'media/broken'() {
      for (const image of main.querySelectorAll('img')) {
        if (image.complete && image.naturalWidth === 0) {
          report(
            'media/broken',
            visual
              ? 'Embedded image failed to load'
              : `${place(image)}: image failed to load (${image.getAttribute('src')})`
          );
        }
      }
    }
  };

  if (visual) {
    only = ['control/wrap', 'table/crushed', 'media/broken'];
    if (html.scrollWidth > innerWidth + 2) report('page/overflow', 'Visual exceeds the viewport width');
    if (document.body.scrollHeight > innerHeight + 2)
      report('page/height', 'Visual exceeds the maximum supported height');
  }
  for (const [rule, run] of Object.entries(checks)) if (!only || only.includes(rule)) run();
  return issues;
}

module.exports = { checkup };
