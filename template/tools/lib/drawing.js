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
  // Reserve a little extra for fallback fonts. Geometry is deterministic without a DOM or a canvas.
  const textWidth = (s) =>
    [...s].reduce(
      (w, c) => w + (/[^\x00-\x7f]|[WM@%]/.test(c) ? 16 : /[ilItf.,:'\s]/.test(c) ? 6 : /[A-Zmw]/.test(c) ? 12 : 10),
      0
    );
  function wrap(s, width) {
    const rows = [];
    let row = '';
    for (const token of s.match(/[a-zA-Z0-9]+|./gu) ?? []) {
      const chunks = textWidth(token) > width ? [...token] : [token];
      for (const c of chunks) {
        if (row && textWidth(row + c) > width) {
          rows.push(row.trimEnd());
          row = '';
        }
        row += row ? c : c.trimStart();
      }
    }
    if (row) rows.push(row);
    return rows;
  }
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
  const isPair = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const fraction = (x, a, b) => (Number.isFinite(b - a) ? (x - a) / (b - a) : (x / 2 - a / 2) / (b / 2 - a / 2));
  const mix = (a, b, t) => (t <= 0 ? a : t >= 1 ? b : Number.isFinite(b - a) ? a + (b - a) * t : a * (1 - t) + b * t);
  const muted = (s) => `<g data-tone="muted">${s}</g>`;
  const toned = (tone, s) => `<g data-tone="${tone}">${s}</g>`;

  function arrow(path, from, to, role = 'edge', size = 8) {
    const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
    const wing = (offset) => point(to[0] - size * Math.cos(angle + offset), to[1] - size * Math.sin(angle + offset));
    return line(path, role) + `<path fill="currentColor" d="M${point(...to)}L${wing(0.46)}L${wing(-0.46)}Z"/>`;
  }

  // Use integer tick indices and a shared exponent or offset so nearby labels remain distinguishable.
  // See https://d3js.org/d3-array/ticks
  function axis([lo, hi], count) {
    const span = hi - lo;
    const offset = Math.abs(lo) > 1000 * span ? lo : 0;
    const magnitude = Math.max(Math.abs(lo - offset), Math.abs(hi - offset));
    const exponent = magnitude >= 1e5 || magnitude < 0.01 ? Math.max(-323, Math.floor(Math.log10(magnitude))) : 0;
    const unit = 10 ** exponent;
    const a = (lo - offset) / unit,
      b = (hi - offset) / unit;
    const step = (b - a) / count;
    const power = Math.floor(Math.log10(step));
    const factor = [1, 2, 5, 10].find((n) => n * 10 ** power >= step * (1 - 1e-10));
    const increment = factor * 10 ** power;
    const ticks = [];
    for (let i = Math.ceil(a / increment - 1e-9); i <= b / increment + 1e-9; i++) {
      const n = Number(`${i * factor}e${power}`);
      ticks.push({ s: String(n), pos: clamp((n - a) / (b - a), 0, 1) });
    }
    const scale = exponent
      ? '×10' + [...String(exponent)].map((c) => (c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[c])).join('')
      : '';
    const scientific = offset.toExponential().replace('e+', 'e');
    const origin = offset
      ? (offset > 0 ? '+' : '') + (scientific.length < String(offset).length ? scientific : String(offset))
      : '';
    return { ticks, note: [scale, origin].filter(Boolean).join(' ') };
  }

  // Clip against each pair of parallel boundaries. Keep the boundary coordinate exact even
  // when both segment endpoints are many orders of magnitude outside the visible window.
  function clip(a, b, lo, hi) {
    for (let i = 0; i < 2; i++) {
      if (Math.min(a[i], b[i]) > hi[i] || Math.max(a[i], b[i]) < lo[i]) return null;
      const cut = (p) => {
        const edge = clamp(p[i], lo[i], hi[i]);
        if (edge === p[i]) return p;
        const q = [edge, edge],
          j = 1 - i;
        const t = fraction(edge, a[i], b[i]);
        q[j] = mix(a[j], b[j], t);
        if (t > 0.25 && t < 0.75) {
          const mid = mix(a[i], b[i], 0.5);
          q[j] = mix(a[j], b[j], 0.5) + (edge - mid) * ((b[j] / 2 - a[j] / 2) / (b[i] / 2 - a[i] / 2));
          if (!Number.isFinite(q[j])) q[j] = mix(a[j], b[j], t);
        }
        return q;
      };
      [a, b] = [cut(a), cut(b)];
    }
    return [a, b];
  }

  function samples(series, x0, x1, y0, y1) {
    if (series.points !== undefined) {
      const points = series.points;
      if (
        !Array.isArray(points) ||
        points.length < 2 ||
        points.length > 4096 ||
        points.some((p) => p !== null && !isPair(p))
      )
        throw new Error('Expected 2–4096 [x, y] pairs in points. Use null for a gap.');
      return points;
    }
    // Trim monotone branches analytically. Sample the inverse at vertical tangents and log's asymptote.
    const points = [];
    function branch(a, b, fn, reverse = false) {
      if (!(b > a)) return;
      if (points.length && points.at(-1)[reverse ? 1 : 0] !== a) points.push(null);
      function visit(p, q, depth) {
        const t = mix(p[0], q[0], 0.5);
        const mid = [t, fn(t)];
        const error = Math.abs(
          reverse
            ? fraction(mid[1], x0, x1) - fraction(mix(p[1], q[1], 0.5), x0, x1)
            : fraction(mid[1], y0, y1) - fraction(mix(p[1], q[1], 0.5), y0, y1)
        );
        if (depth < 16 && t > p[0] && t < q[0] && error > 0.00025) {
          visit(p, mid, depth + 1);
          visit(mid, q, depth + 1);
        } else points.push(reverse ? [q[1], q[0]] : q);
      }
      const first = [a, fn(a)];
      if (!points.at(-1)) points.push(reverse ? [first[1], a] : first);
      visit(first, [b, fn(b)], 0);
    }
    switch (series.fn) {
      case 'linear':
        return [
          [x0, x0],
          [x1, x1]
        ];
      case 'square': {
        const inner = Math.sqrt(Math.max(0, y0)),
          outer = Math.sqrt(y1);
        const f = (x) => (Math.abs(x) === outer ? y1 : Math.abs(x) === inner ? Math.max(0, y0) : x * x);
        branch(Math.max(x0, -outer), Math.min(x1, -inner), f);
        branch(Math.max(x0, inner), Math.min(x1, outer), f);
        break;
      }
      case 'sqrt':
      case 'log2': {
        const log = series.fn === 'log2';
        const direct = log ? Math.log2 : Math.sqrt;
        const low = direct(Math.max(x0, 0)),
          high = direct(x1);
        branch(
          Math.max(low, y0),
          Math.min(high, y1),
          (t) => (t === low ? Math.max(0, x0) : t === high ? x1 : log ? 2 ** t : t * t),
          true
        );
        break;
      }
      case 'sin':
      case 'cos': {
        const fn = Math[series.fn];
        const q = Math.PI / 2;
        if ((x1 - x0) / q > 256 || Math.max(Math.abs(x0), Math.abs(x1)) > 1e12)
          throw new Error('Use a smaller trigonometric domain or supply explicit points.');
        let a = x0;
        for (let k = Math.floor(x0 / q) + 1; a < x1; k++) {
          const b = Math.min(x1, k * q);
          // Locate visible endpoints before subdivision, including narrow bands near an extremum.
          const bound = (x, y) => {
            if (fn(x) >= y0 && fn(x) <= y1) return x;
            for (let i = 0; i < 54; i++) {
              const m = mix(x, y, 0.5);
              if ((fn(m) < y0 && fn(x) < y0) || (fn(m) > y1 && fn(x) > y1)) x = m;
              else y = m;
            }
            return y;
          };
          if (Math.max(fn(a), fn(b)) >= y0 && Math.min(fn(a), fn(b)) <= y1) branch(bound(a, b), bound(b, a), fn);
          a = b;
        }
        break;
      }
      default:
        throw new Error('Specify points or choose a built-in function: linear, square, log2, sqrt, sin, cos');
    }
    return points;
  }

  function plot(spec, w) {
    const [x0, x1] = extent(spec.x),
      [y0, y1] = extent(spec.y);
    if (!Array.isArray(spec.series) || !spec.series.length || spec.series.length > 5)
      throw new Error('A line chart requires 1–5 series');
    const data = spec.series.map((s, i) => {
      const name = label(s?.name, 'Series name', 48);
      const points = samples(s, x0, x1, y0, y1),
        segments = [];
      let previous;
      for (let j = 1; j < points.length; j++) {
        const a = points[j - 1],
          b = points[j];
        const pair = a && b && clip(a, b, [x0, y0], [x1, y1]);
        if (pair && (pair[0][0] !== pair[1][0] || pair[0][1] !== pair[1][1])) segments.push({ pair, gap: !previous });
        previous = pair;
      }
      if (!segments.length) throw new Error(`Series "${name}" does not intersect the plotting area`);
      const [u, v] = segments.at(-1).pair[1];
      return { name, i, segments, u, v };
    });
    const items = [];
    const yAxis = axis([y0, y1], 5);
    const left = Math.max(35, ...yAxis.ticks.map((t) => textWidth(t.s) + 14));
    const keyWidth = Math.max(...data.map((s) => textWidth(s.name)));
    // Direct labels are clear for right-edge endpoints and a single curve exiting through the top.
    // Move the whole key below the graph for interior endpoints and long series names.
    const exits = data.filter((s) => s.u !== x1);
    const side = w - 26 - keyWidth;
    const direct =
      side - left >= w * 0.5 &&
      (!exits.length ||
        (exits.length === 1 && exits[0].v === y1 && fraction(exits[0].u, x0, x1) * (side - left) > keyWidth + 8));
    const right = direct ? side : w - 18;
    const x = (n) => left + fraction(n, x0, x1) * (right - left);
    let xa;
    for (let count = 6; count >= 2; count--) {
      const candidate = axis([x0, x1], count);
      if (candidate.ticks.length < 2) continue;
      xa = candidate;
      let last = -Infinity;
      let fits = true;
      for (const t of xa.ticks) {
        const tw = textWidth(t.s);
        t.at = clamp(left + t.pos * (right - left), tw / 2 + 4, w - tw / 2 - 4);
        if (t.at - tw / 2 < last + 9) fits = false;
        last = t.at + tw / 2;
      }
      if (fits) break;
      xa.ticks = [xa.ticks[0], xa.ticks.at(-1)];
    }
    const titles = (s, dimension, note) =>
      wrap([!s ? '' : label(s, dimension + ' axis title', 64), note].filter(Boolean).join('  '), w - 18);
    const yt = titles(spec.yTitle, 'Vertical', yAxis.note),
      xt = titles(spec.xTitle, 'Horizontal', xa.note);
    const offset = 22 * Math.max(0, yt.length - 1);
    const topExit = direct && exits.length;
    const titleCrowded =
      topExit && yt.length && x(exits[0].u) - textWidth(exits[0].name) / 2 < textWidth(yt.at(-1)) + 18;
    const top = 42 + offset + (titleCrowded ? 22 : 0),
      bottom = (w < 490 ? 252 : 300) + offset;
    const y = (n) => bottom - fraction(n, y0, y1) * (bottom - top);
    yt.forEach((s, i) => items.push(text(8, 18 + 22 * i, s, 'start', 'title')));
    xt.forEach((s, i) => items.push(text(Math.max(right, textWidth(s) + 8), bottom + 52 + 22 * i, s, 'end', 'title')));
    for (const t of yAxis.ticks) {
      const v = bottom - t.pos * (bottom - top);
      items.push(
        line(`M${point(left, v)}H${fmt(right)}`, t.s === '0' ? 'axis' : 'grid'),
        text(left - 10, v + 5, t.s, 'end')
      );
    }
    for (const t of xa.ticks) {
      const u = left + t.pos * (right - left);
      if (t.s === '0' && x0 < 0) items.push(line(`M${point(u, top)}V${bottom}`, 'axis'));
      items.push(line(`M${point(u, bottom)}v5`, 'axis'), text(t.at, bottom + 24, t.s));
    }
    items.push(line(`M${point(left, top)}V${bottom}H${fmt(right)}`, 'axis'));
    for (const { i, segments, u, v } of data) {
      const path = [];
      let previous;
      for (const { pair, gap } of segments) {
        const [p, q] = pair.map(([a, b]) => point(x(a), y(b)));
        if (gap || p !== previous) path.push('M' + p);
        path.push('L' + q);
        previous = q;
      }
      items.push(
        `<g data-tone="${colors[i]}" data-series="${i}">${line(path.join(''), 'curve')}<circle cx="${fmt(x(u))}" cy="${fmt(y(v))}" r="3.6" fill="currentColor"/></g>`
      );
    }
    let h = bottom + 38 + xt.length * 22;
    if (!direct) {
      let u = 8,
        row = 0;
      for (const { i, name } of data) {
        const lines = wrap(name, w - 56);
        const width = Math.max(...lines.map(textWidth)) + 56;
        if (u > 8 && u + width > w) {
          h += row;
          row = 0;
          u = 8;
        }
        const key = lines.map((s, j) => text(u + 36, h + 15 + j * 22, s, 'start', 'label')).join('');
        items.push(
          `<g data-tone="${colors[i]}" data-key="${i}">${line(`M${point(u, h + 10)}h27`, 'sample')}${key}</g>`
        );
        u += width;
        row = Math.max(row, lines.length * 22 + 6);
      }
      h += row;
    } else {
      // Preserve order and separate coincident endpoints without moving a data mark.
      const labels = data.filter((s) => s.u === x1).sort((a, b) => b.v - a.v);
      let pos = top;
      for (const s of labels) {
        s.pos = Math.max(y(s.v), pos);
        pos = s.pos + 24;
      }
      pos = bottom - 3;
      for (const s of labels.toReversed()) {
        s.pos = Math.min(pos, s.pos);
        pos = s.pos - 24;
        items.push(
          toned(
            colors[s.i],
            line(`M${point(right + 4, y(s.v))}L${point(right + 14, s.pos)}`, 'leader') +
              text(right + 18, s.pos + 5, s.name, 'start', 'label')
          )
        );
      }
      if (exits.length) {
        const { i, name, u } = exits[0];
        items.push(
          toned(
            colors[i],
            line(`M${point(x(u), top - 5)}v-8`, 'leader') + text(x(u), top - 18, name, 'middle', 'label')
          )
        );
      }
    }
    return { items, h };
  }

  // Square grid, signed projection and a right-angle construction. Normalise the operands
  // independently before the dot product so orthogonality survives a change in data units.
  function projection(spec, w) {
    const { vector: v, onto: u, labels = ['v', 'u', 'p'], values = true } = spec;
    if (!isPair(v) || !isPair(u)) throw new Error('vector and onto must each be a finite [x, y] pair');
    if (!Array.isArray(labels) || labels.length !== 3 || typeof values !== 'boolean')
      throw new Error('Provide three vector labels and a boolean values option');
    const names = labels.map((s) => label(s, 'Vector label', 6));
    if (new Set(names).size !== 3) throw new Error('Use distinct vector labels');
    const magnitude = ([x, y]) => Math.max(Math.abs(x), Math.abs(y));
    const vm = magnitude(v) || 1,
      um = magnitude(u);
    if (!um) throw new Error('Project onto a nonzero vector');
    const [a, b] = u.map((x) => x / um),
      [c, d] = v.map((x) => x / vm);
    const scalar = (a * c + b * d) / (a * a + b * b);
    const p = a * d === b * c ? v : [a * scalar * vm, b * scalar * vm];
    const bound = Math.max(...[u, v, p].map(magnitude));
    const radius = spec.radius ?? bound;
    if (!Number.isFinite(radius) || radius < bound)
      throw new Error('radius must be finite and enclose all three vector tips');
    const items = [];
    let { ticks, note } = axis([-radius, radius], 6);
    const left = Math.max(26, ...ticks.map((t) => textWidth(t.s) + 10));
    const side = Math.min(w - left - 24, 326);
    if (
      ticks.some(
        (t, i) => i && side * (t.pos - ticks[i - 1].pos) < (textWidth(t.s) + textWidth(ticks[i - 1].s)) / 2 + 6
      )
    )
      ticks = ticks.filter((t, i) => Math.abs(i - ticks.length / 2 + 0.5) % 2 === 0);
    const top = note ? 40 : 20;
    const bottom = top + side;
    const namesAndValues = [v, u, p].map(([x, y], i) => {
      const number = (n) => String(Number(n.toPrecision(5))).replace('e+', 'e');
      return names[i] + ' = (' + number(x) + ', ' + number(y) + ')';
    });
    const spare = w - left - side - 24;
    const beside = values && Math.max(...namesAndValues.map(textWidth)) + 18 < spare;
    const start = left + (beside ? 0 : spare / 2);
    const ox = start + side / 2,
      oy = top + side / 2;
    const end = ([x, y]) => [ox + ((x / radius) * side) / 2, oy - ((y / radius) * side) / 2];
    const origin = [ox, oy];
    const ends = [v, u, p].map(end);
    const [tip, , foot] = ends;
    const segment = (p, q) => 'M' + point(...p) + 'L' + point(...q);
    if (note) items.push(text(start, 17, note, 'start', 'title'));
    for (const t of ticks) {
      const x = start + side * t.pos,
        y = bottom - side * t.pos;
      const role = t.s === '0' ? 'axis' : 'grid';
      items.push(
        line(`M${point(start, y)}h${fmt(side)}M${point(x, bottom)}v-${fmt(side)}`, role),
        text(start - 8, y + 5, t.s, 'end'),
        text(x, bottom + 22, t.s)
      );
    }
    items.push(text(start + side + 12, oy + 5, 'x'), text(ox, top - 6, 'y'));
    const distance = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
    const norm = Math.hypot(a, b);
    const dx = a / norm,
      dy = -b / norm;
    const length = side / 2 / Math.max(Math.abs(dx), Math.abs(dy));
    items.push(
      muted(line(segment([ox - length * dx, oy - length * dy], [ox + length * dx, oy + length * dy]), 'guide'))
    );
    const shafts = ends.map((q) => [origin, q]);
    shafts.push([tip, foot]);
    const height = distance(foot, tip);
    if (height > 0.01) {
      items.push(muted(line(segment(foot, tip), 'perpendicular')));
      if (height >= 12) {
        const cornerSize = Math.min(10, height * 0.54);
        const sign = scalar < 0 ? -1 : 1;
        const corner = [foot[0] + sign * dx * cornerSize, foot[1] + sign * dy * cornerSize];
        const normal = [
          foot[0] + ((tip[0] - foot[0]) * cornerSize) / height,
          foot[1] + ((tip[1] - foot[1]) * cornerSize) / height
        ];
        shafts.push([corner, normal]);
        items.push(
          line(
            segment(corner, [corner[0] + normal[0] - foot[0], corner[1] + normal[1] - foot[1]]) +
              'L' +
              point(...normal),
            'right-angle'
          )
        );
      }
    }
    const scale = side / 2 / radius;
    if (!Number.isFinite(scale)) throw new Error('Rescale the vectors to a larger unit');
    const keys = ['vector', 'onto', 'projection'],
      tones = ['accent', 'ink', 'mark'];
    // Underlay the reference vector. The dashed projection still reveals it when both point the same way.
    for (const i of [1, 0, 2]) {
      const [x, y] = [v, u, p][i],
        dest = ends[i],
        length = distance(origin, dest);
      const zero = x === 0 && y === 0;
      const mark =
        length < 4
          ? `<circle cx="${fmt(dest[0])}" cy="${fmt(dest[1])}" r="${i === 2 ? 3 : 5}" fill="currentColor"/>`
          : arrow(segment(origin, dest), origin, dest, 'vector', Math.min(length * 0.7, i === 2 ? 9 : 12));
      items.push(
        `<g data-vector="${keys[i]}" data-origin-x="${fmt(ox)}" data-origin-y="${fmt(oy)}" data-scale="${scale}" data-x="${x}" data-y="${y}" data-end-x="${fmt(dest[0])}" data-end-y="${fmt(dest[1])}" data-zero="${zero}" data-tone="${tones[i]}">${mark}</g>`
      );
    }

    // Candidate anchor search follows https://vega.github.io/vega/docs/transforms/label/
    // Prefer nearby labels. Try other sides before falling back to a key outside the plot.
    const choices = [];
    for (const [i, [x, y]] of ends.entries()) {
      const hw = textWidth(names[i]) / 2 + 3;
      const candidates = [
        [0, -1],
        [0, 1],
        [1, 0],
        [-1, 0],
        [1, -1],
        [-1, -1],
        [1, 1],
        [-1, 1],
        [1, -1.2],
        [-1, -1.2],
        [1, 1.2],
        [-1, 1.2]
      ];
      const options = [];
      for (const [sx, sy] of candidates) {
        const cx = x + sx * (hw + 9),
          cy = y + sy * 20;
        const inside = ([u, v]) => Math.abs(cx - u) < hw + 6 && Math.abs(cy - v) < 15;
        if (
          cx - hw < start ||
          cx + hw > start + side ||
          cy - 11 < top ||
          cy + 11 > bottom ||
          [origin, ...ends].some(inside)
        )
          continue;
        const hits = shafts.filter(([a, b]) => clip(a, b, [cx - hw, cy - 12], [cx + hw, cy + 12])).length;
        options.push({ cx, cy, hw, i, cost: hits * 100 + options.length });
      }
      choices.push(options.sort((a, b) => a.cost - b.cost));
    }
    // Three labels only. Choose their positions jointly so coincident tips do not
    // force a later label onto a shaft when an unobstructed assignment exists.
    let placed = [],
      best = Infinity;
    function fit(picked, cost) {
      if (cost >= best) return;
      if (picked.length === 3) {
        placed = picked;
        best = cost;
        return;
      }
      for (const candidate of choices[picked.length]) {
        if (cost + candidate.cost >= best) break;
        if (
          !picked.some(
            (o) => Math.abs(candidate.cx - o.cx) < candidate.hw + o.hw + 5 && Math.abs(candidate.cy - o.cy) < 23
          )
        )
          fit([...picked, candidate], cost + candidate.cost);
      }
    }
    fit([], 0);
    if (placed.length === 3)
      for (const { cx, cy, i } of placed) items.push(toned(tones[i], text(cx, cy + 5, names[i], 'middle', 'label')));
    let h = bottom + 34;
    if (values || placed.length < 3) {
      const entries = values ? namesAndValues : names;
      const x = beside ? start + side + 34 : 10;
      let y = beside ? oy - 31 : h + 14;
      for (const [i, name] of entries.entries()) {
        for (const s of wrap(name, w - x - 8)) {
          items.push(toned(tones[i], text(x, y, s, 'start', 'label')));
          y += 22;
        }
        y += beside ? 14 : 3;
      }
      if (!beside) h = y - 10;
    }
    return { items, h };
  }

  function machine(spec, w) {
    const { states, edges, accept = [], active = [], start = states?.[0] } = spec;
    if (
      !Array.isArray(states) ||
      states.length < 1 ||
      states.length > 6 ||
      new Set(states.map((s) => label(s, 'State name', 6))).size !== states.length
    )
      throw new Error('Provide 1–6 uniquely named states');
    const index = (name) => {
      const i = states.indexOf(name);
      if (i < 0) throw new Error('Unknown state: ' + name);
      return i;
    };
    if (index(start) !== 0) throw new Error('Place the start state first in states');
    if (!Array.isArray(accept) || !Array.isArray(active) || !Array.isArray(edges) || edges.length > 24)
      throw new Error('accept, active and edges must be arrays. At most 24 edges are supported.');
    [...accept, ...active].forEach(index);
    const seen = new Set();
    const routes = edges.map((edge) => {
      const a = index(edge?.from),
        b = index(edge?.to);
      const key = a + ':' + b;
      if (seen.has(key)) throw new Error('Combine parallel edges in the same direction into one label');
      seen.add(key);
      return {
        a,
        b,
        span: Math.abs(b - a),
        tone: edge.active ? 'accent' : 'muted',
        name: label(edge.label, 'Edge label', 12)
      };
    });
    const names = states.map((s) => wrap(s, 54));
    const r = Math.max(
      24,
      ...names.map((rows) => Math.ceil(Math.hypot(Math.max(...rows.map(textWidth)) / 2, rows.length * 10) + 9))
    );
    const multiline = (x, y, rows, kind) =>
      rows.map((s, i) => text(x, y + 5 + (i - (rows.length - 1) / 2) * 21, s, 'middle', kind)).join('');
    function node(i, x, y) {
      const name = states[i];
      const circle = (radius, role) =>
        `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${radius}" data-ring="${role}" stroke="currentColor" fill="none"/>`;
      const hit = active.includes(name),
        yes = accept.includes(name);
      return `<g data-state="${escape(name)}" data-tone="${yes ? 'good' : 'ink'}">${circle(r, hit ? 'active' : 'node')}${yes ? circle(r - 4, 'accept') : ''}${multiline(x, y, names[i], 'state')}</g>`;
    }
    const transition = (e, body) =>
      `<g data-from="${escape(states[e.a])}" data-to="${escape(states[e.b])}" data-tone="${e.tone}">${body}</g>`;
    const straight = (p, q) => arrow('M' + point(...p) + 'L' + point(...q), p, q);

    // A source-by-source transition list preserves all arcs when a graph would obscure their labels.
    function list() {
      const items = [],
        left = r + 10,
        right = w - 40;
      let h = 40;
      states.forEach((_, i) => {
        const top = h;
        const group = routes
          .filter((e) => e.a === i)
          .map((e) => {
            const rows = wrap(e.name, right - left - r - 24);
            return { e, rows, height: Math.max(56, rows.length * 22 + 28) };
          });
        const height = Math.max(
          r * 2 + 16,
          group.reduce((n, g) => n + g.height, 0)
        );
        const center = top + height / 2;
        if (i === 0) items.push(toned('ink', straight([left, 6], [left, center - r - 3])));
        else items.push(line(`M8 ${top}H${w - 8}`));
        items.push(node(i, left, center));
        for (const { e, rows, height } of group) {
          const from = left + r + 8,
            to = right - 32;
          const y = h + height - 14;
          items.push(
            transition(
              e,
              straight([from, y], [to, y]) +
                multiline((from + to) / 2, y - 18 - (rows.length - 1) * 10.5, rows, 'label') +
                multiline(right, h + height / 2, names[e.b], 'state')
            )
          );
          h += height;
        }
        h = top + height;
      });
      return { items, h };
    }

    const loops = routes.filter((e) => !e.span);
    const loopWidth = Math.max(0, ...loops.map((e) => textWidth(e.name)));
    const longest = Math.max(0, ...routes.filter((e) => e.span).map((e) => textWidth(e.name)));
    const n = states.length - 1;
    const pad = Math.max(r + 10, loopWidth / 2 + 9);
    const room = w - pad - Math.max(pad, r + 40);
    const minimum = Math.max(2 * r + Math.max(54, longest + 20), loopWidth + 22);
    const vertical = n * minimum > room;
    const gap = vertical ? 2 * r + 72 : Math.min(190, room / Math.max(n, 1));
    const length = gap * n;
    const loopSide = routes.some((e) => e.b > e.a + 1) ? 1 : -1;
    const box = { left: -r, right: r };
    for (const e of routes) {
      const { a, b, span, name } = e;
      const side = !span ? loopSide : b > a ? -1 : 1;
      const width = textWidth(name);
      const flat = span === 1 && !seen.has(b + ':' + a);
      // Keep the two directions separate. Reserve the inner lane for adjacent edges and self-loops.
      const depth = flat ? 0 : !span ? r + 39 : r + 16 + (span - 1) * (vertical ? width + 20 : 32);
      const v = side * (depth + (vertical ? width / 2 + 10 : 16));
      const half = vertical ? width / 2 : 12;
      box.left = Math.min(box.left, v - half);
      box.right = Math.max(box.right, v + half);
      Object.assign(e, { side, flat, depth, v });
      if (span > 1 && loops.length && side === loopSide) return list();
      if (
        span > 1 &&
        routes.some(
          (f) =>
            f !== e &&
            (f.b - f.a) * side < 0 &&
            // An adjacent reverse pair has an arc on each side. A bypass crossing
            // either arc can obscure its label even when text boxes never overlap.
            (f.span > 1 || (f.span === 1 && seen.has(f.b + ':' + f.a))) &&
            Math.max(Math.min(a, b), Math.min(f.a, f.b)) < Math.min(Math.max(a, b), Math.max(f.a, f.b))
        )
      )
        return list();
    }
    const breadth = box.right - box.left + 18;
    if (vertical && breadth > w) return list();
    const origin = vertical ? r + 40 : Math.max(pad, r + 40) + (room - length) / 2;
    const cross = ((vertical ? w : breadth) - box.right - box.left) / 2;
    const h = vertical ? length + 2 * r + 52 : breadth;
    const xy = (u, v) => (vertical ? [cross + v, origin + u] : [origin + u, cross + v]);
    const p = (u, v) => point(...xy(u, v));
    const items = [toned('ink', straight(xy(-r - 33, 0), xy(-r - 3, 0)))];
    for (const e of routes) {
      const { span, side, depth, v, flat } = e;
      const a = e.a * gap,
        b = e.b * gap;
      let body;
      if (!span) {
        const dy = side * (r + 3) * 0.94;
        const rim = (r + 3) * 0.34;
        const head = xy(a + rim, dy),
          tail = xy(a + r * 0.77, side * (r + 55));
        body = arrow(
          `M${p(a - rim, dy)}C${p(a - r * 0.77, side * (r + 55))} ${point(...tail)} ${point(...head)}`,
          tail,
          head
        );
      } else if (flat) {
        const dir = Math.sign(b - a);
        body = straight(xy(a + dir * (r + 2), 0), xy(b - dir * (r + 3), 0));
      } else {
        const dx = Math.sign(b - a) * (r + 3) * (span === 1 ? 0.86 : 0.53);
        const dy = side * Math.sqrt((r + 3) ** 2 - dx ** 2);
        const control = (4 * side * depth - dy) / 3;
        const tail = xy(b - dx * 1.4, control),
          head = xy(b - dx, dy);
        body = arrow(`M${p(a + dx, dy)}C${p(a + dx * 1.4, control)} ${point(...tail)} ${point(...head)}`, tail, head);
      }
      const [lx, ly] = xy((a + b) / 2, v);
      items.push(transition(e, body + text(lx, ly + 5, e.name, 'middle', 'label')));
    }
    states.forEach((_, i) => items.push(node(i, ...xy(i * gap, 0))));
    return { items, h };
  }

  function svg(spec, width = 632, layout = 'single') {
    const w = Math.round(width);
    if (!Number.isFinite(w) || w < 230 || w > 1600) throw new Error('Drawing width must be between 230 and 1600 px');
    const title = label(spec.alt, 'alt', 350);
    const renderers = { lines: plot, machine, projection };
    if (typeof spec.kind !== 'string' || !Object.hasOwn(renderers, spec.kind))
      throw new Error('Expected kind to be lines, machine or projection');
    const draw = renderers[spec.kind];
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
