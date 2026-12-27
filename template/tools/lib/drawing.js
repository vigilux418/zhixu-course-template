'use strict';
// Use one geometry implementation in Node and isolated browser frames. Specifications contain data only.
(function (root) {
  const escape = (value) =>
    String(value).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );
  const fmt = (n) => {
    if (!Number.isFinite(n)) throw new Error('Coordinate exceeds the numeric range');
    return Number(n.toFixed(2));
  };
  function label(value, name, limit = 80) {
    if (typeof value !== 'string' || !value.trim() || value.length > limit)
      throw new Error(`${name} must contain 1 to ${limit} characters`);
    return value.trim();
  }
  const textWidth = (s) => [...s].reduce((w, c) => w + (/[^\x00-\x7f]/.test(c) ? 15 : /[WM]/.test(c) ? 13 : 9), 0);
  const text = (x, y, s, anchor = 'middle', kind = 'axis') =>
    `<text x="${fmt(x)}" y="${fmt(y)}" text-anchor="${anchor}" data-type="${kind}">${escape(s)}</text>`;
  const line = (d, role = 'grid') => `<path d="${d}" data-line="${role}" fill="none" stroke="currentColor"/>`;
  const point = (x, y) => `${fmt(x)} ${fmt(y)}`;
  const colors = ['accent', 'mark', 'good', 'ink', 'bad'];
  function extent(axis) {
    if (!Array.isArray(axis) || axis.length !== 2 || !axis.every(Number.isFinite) || axis[0] >= axis[1]) {
      throw new Error('Each axis domain (x, y) must contain two finite numbers in ascending order');
    }
    return axis;
  }
  const functions = {
    linear: (n) => n,
    square: (n) => n * n,
    log2: (n) => (n > 0 ? Math.log2(n) : NaN),
    sqrt: (n) => Math.sqrt(n),
    sin: (n) => Math.sin(n),
    cos: (n) => Math.cos(n)
  };
  // Clip segments in data space. Clamping each endpoint would invent horizontal lines at the boundary.
  function clip(a, b, lo, hi) {
    let first = 0,
      last = 1;
    for (let i = 0; i < 2; i++) {
      const d = b[i] - a[i];
      if (!d) {
        if (a[i] < lo[i] || a[i] > hi[i]) return null;
        continue;
      }
      const u = (lo[i] - a[i]) / d,
        v = (hi[i] - a[i]) / d;
      first = Math.max(first, Math.min(u, v));
      last = Math.min(last, Math.max(u, v));
    }
    if (first >= last) return null;
    return [first, last].map((t) => a.map((n, i) => n + (b[i] - n) * t));
  }
  function ticks(min, max, limit) {
    const step = (max - min) / limit;
    const unit = 10 ** Math.floor(Math.log10(step));
    const inc = unit * ([1, 2, 2.5, 5, 10].find((n) => n * unit >= step) ?? 10);
    if (!Number.isFinite(inc) || inc <= 0) throw new Error('Axis domain is too large or too small');
    const values = [];
    for (let k = 0; k <= limit + 1; k++) {
      const n = (Math.ceil(min / inc) + k) * inc;
      if (n > max + 1e-8 * inc) break;
      values.push(Number(n.toPrecision(8)));
    }
    return values;
  }
  function seriesPoints(series, x0, x1) {
    if (series.points !== undefined) {
      const points = series.points;
      if (
        !Array.isArray(points) ||
        points.length < 2 ||
        points.length > 4096 ||
        points.some((p) => p !== null && (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite)))
      ) {
        throw new Error('Expected 2–4096 [x, y] pairs in points. Use null for a gap.');
      }
      return points;
    }
    if (!Object.hasOwn(functions, series.fn))
      throw new Error('Specify points or choose a built-in function: ' + Object.keys(functions).join(', '));
    return Array.from({ length: 241 }, (_, i) => {
      const x = x0 + ((x1 - x0) * i) / 240,
        y = functions[series.fn](x);
      return Number.isFinite(y) ? [x, y] : null;
    });
  }
  function plot(spec, w) {
    const [x0, x1] = extent(spec.x),
      [y0, y1] = extent(spec.y);
    if (!Array.isArray(spec.series) || !spec.series.length || spec.series.length > 5)
      throw new Error('A line chart requires 1–5 series');
    const data = spec.series.map((s) => ({ name: label(s.name, 'Series name', 18), points: seriesPoints(s, x0, x1) }));
    const compact = w < 490;
    const yt = ticks(y0, y1, 5);
    const axisText = (n) => (String(n).length > 6 ? n.toExponential(1) : String(n));
    const left = Math.max(35, ...yt.map((n) => textWidth(axisText(n)) + 14));
    const right = w - 16 - Math.max(...data.map((s) => textWidth(s.name))) - 20;
    const top = 42,
      bottom = compact ? 252 : 300;
    if (right - left < w * 0.45) throw new Error('Insufficient label space. Shorten series names or rescale the axes.');
    const x = (n) => left + ((n - x0) / (x1 - x0)) * (right - left);
    const y = (n) => bottom - ((n - y0) / (y1 - y0)) * (bottom - top);
    const items = [];
    if (spec.yTitle) items.push(text(8, 19, label(spec.yTitle, 'Vertical axis title', 16), 'start', 'title'));
    if (spec.xTitle)
      items.push(text(right, bottom + 55, label(spec.xTitle, 'Horizontal axis title', 12), 'end', 'title'));
    for (const n of yt) {
      items.push(line(`M${point(left, y(n))}H${fmt(right)}`), text(left - 10, y(n) + 5, axisText(n), 'end'));
    }
    const tickWidth = Math.max(40, ...[x0, x1].map((n) => textWidth(axisText(n)) + 14));
    for (const n of ticks(x0, x1, Math.min(5, Math.max(2, Math.floor((right - left) / tickWidth))))) {
      items.push(line(`M${point(x(n), bottom)}v5`, 'axis'), text(x(n), bottom + 23, axisText(n)));
    }
    items.push(line(`M${point(left, top)}V${bottom}H${fmt(right)}`, 'axis'));
    const labels = [];
    data.forEach(({ name, points }, i) => {
      const path = [];
      let prev, tip;
      for (let j = 1; j < points.length; j++) {
        const a = points[j - 1],
          b = points[j];
        const seg = a && b && clip(a, b, [x0, y0], [x1, y1]);
        if (!seg) {
          prev = null;
          continue;
        }
        const [start, end] = seg.map(([u, v]) => [x(u), y(v)]);
        const origin = point(...start),
          dest = point(...end);
        if (origin !== prev) path.push('M' + origin);
        path.push('L' + dest);
        prev = dest;
        tip = end;
      }
      if (!tip) throw new Error(`Series "${name}" does not intersect the plotting area`);
      const [u, v] = tip;
      items.push(
        `<g data-tone="${colors[i]}" data-series="${i}">${line(path.join(''), 'curve')}<circle cx="${fmt(u)}" cy="${fmt(v)}" r="3.6" fill="currentColor"/></g>`
      );
      labels.push({ name, i, u, v, pos: v });
    });
    // Relax nearby endpoint labels in both directions without changing their order.
    labels.sort((a, b) => a.v - b.v);
    let pos = top;
    for (const item of labels) {
      item.pos = Math.max(item.v, pos);
      pos = item.pos + 23;
    }
    pos = bottom - 2;
    for (const item of labels.toReversed()) {
      item.pos = Math.min(item.pos, pos);
      pos = item.pos - 23;
    }
    for (const { name, i, u, v, pos } of labels) {
      const anchor = u < right - 8 && v <= top + 1 ? u + 14 : right + 14;
      const leader = line(`M${point(u + 5, v)}L${point(anchor - 5, pos)}`, 'leader');
      items.push(`<g data-tone="${colors[i]}">${leader}${text(anchor, pos + 5, name, 'start', 'label')}</g>`);
    }
    return { items, h: bottom + (spec.xTitle ? 68 : 36) };
  }

  // Route backward edges separately and rotate the state chain on narrow screens.
  function machine(spec, w) {
    const { states, edges, accept = [], active = [], start = states?.[0] } = spec;
    if (!Array.isArray(states) || states.length < 1 || states.length > 6 || new Set(states).size !== states.length)
      throw new Error('Provide 1–6 uniquely named states');
    const index = (name) => {
      const i = states.indexOf(name);
      if (i < 0) throw new Error('Unknown state: ' + name);
      return i;
    };
    if (index(start) !== 0) throw new Error('Place the start state first in states');
    if (!Array.isArray(accept) || !Array.isArray(active) || !Array.isArray(edges) || edges.length > 24)
      throw new Error('accept, active and edges must be arrays. At most 24 edges are supported.');
    [...accept, ...active, start].forEach(index);
    const r = Math.max(24, ...states.map((s) => textWidth(label(s, 'State name', 6)) / 2 + 10));
    if (r > 46) throw new Error('State name too long. Use a shorter symbol.');
    const vertical = w < 490 || w < states.length * (2 * r + 52);
    const gap = vertical ? 2 * r + 66 : Math.min(180, (w - 2 * r - 86) / Math.max(1, states.length - 1));
    const length = gap * (states.length - 1);
    const h = vertical ? length + 2 * r + 84 : 2 * r + 184;
    const xy = (u, v) => (vertical ? [w / 2 + v, (h - length) / 2 + u] : [(w - length) / 2 + u, h / 2 + v]);
    const p = (u, v) => point(...xy(u, v));
    const arrows = [],
      nodes = [],
      names = [];
    const route = (path, from, to, tone) => {
      const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
      const wing = (offset) => point(to[0] - 8 * Math.cos(angle + offset), to[1] - 8 * Math.sin(angle + offset));
      arrows.push(
        `<g data-tone="${tone}">${line(path, 'edge')}<path fill="currentColor" d="M${point(...to)}L${wing(0.46)}L${wing(-0.46)}Z"/></g>`
      );
    };
    const offset = index(start) * gap;
    route(`M${p(offset - r - 32, 0)}L${p(offset - r - 3, 0)}`, xy(offset - r - 32, 0), xy(offset - r - 3, 0), 'ink');
    const seen = new Set();
    for (const edge of edges) {
      const a = index(edge.from) * gap,
        b = index(edge.to) * gap;
      const key = a + ':' + b;
      if (seen.has(key)) throw new Error('Combine parallel edges in the same direction into one label');
      seen.add(key);
      const name = label(edge.label, 'Edge label', 7);
      const tone = edge.active ? 'accent' : 'muted';
      const side = b >= a ? -1 : 1;
      let d, tail, head, lx, ly;
      if (a === b) {
        // Keep the loop clear of the steeper transition and its arrowhead.
        const dy = (r + 3) * 0.94;
        tail = xy(a + r * 0.72, -r - 57);
        head = xy(a + (r + 3) * 0.34, -dy);
        d = `M${p(a - (r + 3) * 0.34, -dy)}C${p(a - r * 0.72, -r - 57)} ${point(...tail)} ${point(...head)}`;
        [lx, ly] = xy(a, -r - 54);
      } else if (b - a === gap && !edges.some((e) => e.from === edge.to && e.to === edge.from)) {
        tail = xy(a + r + 2, 0);
        head = xy(b - r - 3, 0);
        d = `M${point(...tail)}L${point(...head)}`;
        [lx, ly] = xy((a + b) / 2, -16);
      } else {
        const lane = side * (r + 28 + Math.min(2, Math.round(Math.abs(b - a) / gap) - 1) * 12);
        const delta = Math.sign(b - a) * (r + 3) * 0.84;
        const dy = side * (r + 3) * 0.54;
        tail = xy(b - delta * 1.9, (4 * lane - dy) / 3);
        head = xy(b - delta, dy);
        d = `M${p(a + delta, dy)}C${p(a + delta * 1.9, (4 * lane - dy) / 3)} ${point(...tail)} ${point(...head)}`;
        [lx, ly] = xy((a + b) / 2, lane + side * 13);
      }
      route(d, tail, head, tone);
      names.push(`<g data-tone="${tone}">${text(lx, ly + 5, name, 'middle', 'label')}</g>`);
    }
    states.forEach((name, i) => {
      const [x, y] = xy(gap * i, 0);
      const circle = (radius, role) =>
        `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${fmt(radius)}" data-ring="${role}" stroke="currentColor" fill="none"/>`;
      const hit = active.includes(name),
        yes = accept.includes(name);
      nodes.push(
        `<g data-state="${escape(name)}" data-tone="${yes ? 'good' : 'ink'}">${circle(r, hit ? 'active' : 'node')}${yes ? circle(r - 4, 'accept') : ''}${text(x, y + 5, name, 'middle', 'state')}</g>`
      );
    });
    return { items: [...arrows, ...nodes, ...names], h };
  }

  function svg(spec, width = 632, layout = 'single') {
    const w = Math.round(width);
    if (!Number.isFinite(w) || w < 230 || w > 1600) throw new Error('Drawing width must be between 230 and 1600 px');
    const title = label(spec.alt, 'alt', 350);
    const draw = { lines: plot, machine }[spec.kind];
    if (!['lines', 'machine'].includes(spec.kind)) throw new Error('Expected kind to be lines or machine');
    const { items, h } = draw(spec, w);
    return `<svg data-drawing="${escape(layout)}" viewBox="0 0 ${w} ${fmt(h)}" width="${w}" role="img" aria-label="${escape(title)}">\n    ${items.join('\n    ')}\n  </svg>`;
  }
  function figure(spec) {
    if (typeof spec.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(spec.id) || spec.id.startsWith('zx-'))
      throw new Error('A valid figure ID is required');
    return `<figure id="${spec.id}" data-drawing>\n  ${svg(spec, 632, 'wide')}\n  ${svg(spec, 316, 'compact')}\n  <figcaption>${escape(label(spec.caption, 'caption', 500))}</figcaption>\n</figure>`;
  }
  const api = Object.freeze({ svg, figure });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ZXDraw = api;
})(globalThis);
