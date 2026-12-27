'use strict';

/* A shared time scale for causal traces. Adjacent intervals may share an endpoint.
   Row order is the teaching order, independent of the chronological order. */
(function (root) {
  const escape = (s) =>
    s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  function string(s, field, limit = 240) {
    if (typeof s !== 'string' || !s.trim() || s.length > limit)
      throw new Error(`Expected ${field} (1–${limit} characters)`);
    return s.trim();
  }
  const short = (value) => String(Number(value.toPrecision(7)));
  const measure = (s) => [...s].reduce((w, c) => w + (/[^\x00-\x7f]|[WM@]/.test(c) ? 16 : 10), 0);
  function prepare(spec) {
    const { steps, domain, unit } = spec;
    if (spec.kind !== 'timeline' || !Array.isArray(steps) || !steps.length || steps.length > 12)
      throw new Error('A timeline needs 1–12 steps');
    if (
      !Array.isArray(domain) ||
      domain.length !== 2 ||
      !domain.every(Number.isFinite) ||
      domain[0] >= domain[1] ||
      !Number.isFinite(domain[1] - domain[0])
    )
      throw new Error('Provide an increasing, finite time domain');
    const [start, end] = domain;
    if (short(start) === short(end)) throw new Error('Rebase the time axis to distinguish its endpoints');
    return {
      start,
      end,
      unit: string(unit, 'unit', 8),
      alt: string(spec.alt, 'alt', 600),
      steps: steps.map(({ label, from, to, detail, tone = 'accent' }, i) => {
        if (
          !Number.isFinite(from) ||
          !Number.isFinite(to) ||
          from >= to ||
          from < start ||
          to > end ||
          short(from) === short(to)
        )
          throw new Error(`Step ${i + 1}: expected start ≤ from < to ≤ end, with distinguishable endpoints`);
        if (!['accent', 'mark', 'good', 'ink'].includes(tone)) throw new Error('Unknown span tone: ' + tone);
        return {
          label: string(label, 'step label', 36),
          from,
          to,
          detail: detail === undefined ? '' : string(detail, 'step detail', 500),
          tone
        };
      })
    };
  }
  function render(data, width, layout, active) {
    const { start, end, steps, unit, alt } = data;
    const w = Math.round(width);
    if (!Number.isFinite(w) || w < 230 || w > 1600) throw new Error('Expected a width between 230 and 1600 px');
    const left = Math.max(17, measure(short(start)) / 2 + 4);
    const right = w - Math.max(17, measure(short(end)) / 2 + 4);
    const span = right - left;
    if (span < w * 0.55) throw new Error('Rebase large timestamps or use a shorter unit');
    const x = (t) => left + span * ((t - start) / (end - start));
    const fmt = (n) => Number(n.toFixed(3));
    const label = (a, b, s, anchor = 'start', role = 'axis') =>
      `<text x="${fmt(a)}" y="${b}" text-anchor="${anchor}" data-type="${role}">${escape(s)}</text>`;
    const parts = [];
    const tickLabels = [
      [start, short(start)],
      [end, short(end)]
    ];
    const rough = (end - start) / Math.max(2, Math.floor(span / 64));
    const power = 10 ** Math.floor(Math.log10(rough));
    const delta = [1, 2, 5, 10].map((v) => v * power).find((d) => d >= rough && d > 0);
    if (delta)
      for (let i = 0; i < 32; i++) {
        const v = (Math.ceil(start / delta) + i) * delta;
        if (v >= end) break;
        const token = short(v);
        if (
          tickLabels.every(
            ([old, s]) => token !== s && Math.abs(x(old) - x(v)) > 12 + (measure(s) + measure(token)) / 2
          )
        )
          tickLabels.push([v, token]);
      }
    let y = 52;
    const groups = [];
    steps.forEach(({ from, to, label: name, tone }, i) => {
      const blockStart = y - 18;
      const interval = `${short(from)} – ${short(to)} ${unit}`;
      const rowWidth = w - 24;
      if (Math.max(measure(name), measure(interval)) > rowWidth)
        throw new Error(`Step ${i + 1}: shorten the label or rescale the unit`);
      const stacked = measure(name) + measure(interval) + 24 > rowWidth;
      const title = label(12, y, name, 'start', 'row');
      if (stacked) y += 19;
      const range = label(w - 12, y, interval, 'end', 'range');
      const a = fmt(x(from)),
        b = fmt(x(to));
      if (b - a < 1) throw new Error(`Step ${i + 1} is shorter than one pixel. Use an inset or a different domain.`);
      const bar = `<rect data-span="${i}" data-start="${from}" data-end="${to}" x="${a}" y="${y + 10}" width="${fmt(b - a)}" height="10" fill="currentColor"/>`;
      const ticks = `<path d="M${a} ${y + 6}v18M${b} ${y + 6}v18" stroke="currentColor" stroke-width="1.6"/>`;
      groups.push(
        `<g data-step="${i}" data-tone="${tone}"${active === i ? ' data-current="true"' : ''}><rect data-row="" x="1" y="${blockStart}" width="${w - 2}" height="${y + 31 - blockStart}" rx="5" fill="transparent"/>${title}${range}${bar}${ticks}</g>`
      );
      y += 59;
    });
    const h = y - 23;
    for (const [value, tick] of tickLabels) {
      const xx = fmt(x(value));
      parts.push(
        `<path data-line="grid" d="M${xx} 27V${h - 3}" stroke="currentColor"/>`,
        label(xx, 18, tick, 'middle')
      );
    }
    return `<svg data-drawing="${layout}" data-timeline="" width="${w}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escape(alt)}">\n${[...parts, ...groups].join('\n')}\n</svg>`;
  }
  function figure(spec) {
    if (typeof spec.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(spec.id) || spec.id.startsWith('zx-'))
      throw new Error('A valid figure ID is required');
    const data = prepare(spec);
    return `<figure id="${spec.id}" data-drawing>\n${render(data, 632, 'wide')}\n${render(data, 280, 'compact')}\n<figcaption>${escape(string(spec.caption, 'caption', 500))}</figcaption>\n</figure>`;
  }

  /* Provide one focusable button per step. Clicking the drawing is equivalent
     to activating the corresponding button, including on a touch screen. */
  function mount(host, spec) {
    const data = prepare(spec);
    const box = document.createElement('div');
    box.className = 'zxv-trace';
    const plot = document.createElement('div');
    const output = document.createElement('output');
    output.setAttribute('aria-live', 'polite');
    const nav = document.createElement('div');
    nav.className = 'zxv-bar';
    let active = 0,
      lastWidth = 0;
    const buttons = data.steps.map((step, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'zxv-btn';
      button.setAttribute('aria-label', step.label);
      button.textContent = index + 1;
      button.addEventListener('click', () => select(index));
      nav.append(button);
      return button;
    });
    function select(index) {
      if (!Number.isInteger(index) || !data.steps[index]) throw new RangeError('Unknown step index');
      const width = Math.max(230, Math.min(1600, plot.clientWidth));
      const html = render(data, width, 'single', index);
      lastWidth = width;
      active = index;
      const { label, detail, from, to } = data.steps[index];
      plot.innerHTML = html;
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
      output.dataset.index = index;
      const heading = document.createElement('strong');
      heading.textContent = `${label} · ${short(to - from)} ${data.unit}`;
      output.replaceChildren(heading, detail);
    }
    plot.addEventListener('click', (e) => {
      const row = e.target.closest('[data-step]');
      if (row) select(Number(row.dataset.step));
    });
    box.append(nav, plot, output);
    host.replaceChildren(box);
    select(0);
    const observer = new ResizeObserver(() => {
      if (lastWidth !== Math.max(230, Math.min(1600, plot.clientWidth))) select(active);
    });
    observer.observe(plot);
    return {
      select,
      get index() {
        return active;
      },
      destroy() {
        observer.disconnect();
        box.remove();
      }
    };
  }
  const api = Object.freeze({ svg: (spec, width = 632) => render(prepare(spec), width, 'single'), figure, mount });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ZXTrace = api;
})(globalThis);
