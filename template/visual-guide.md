# Teaching diagrams

Write down the comparison or prediction the learner should be able to make. Choose a scale, keep a stable set of labels and calculate an expected result before writing the drawing code.

| Task | Tool |
| --- | --- |
| Plot a function, project a vector, compare time intervals or explain a state machine | `zx draw` generates ordinary inline SVG |
| Illustrate a proof, construction or custom layout | Hand-authored SVG and `zx look` |
| Change a parameter or trace an algorithm | `zx visual` runs an isolated HTML simulation |

All commands run at the course root. Node.js 26 is required for authoring. Browser checks use Chrome, Edge or the Chromium executable specified by `ZX_BROWSER`.

## Static diagrams

Save this specification as `visuals/growth.json`. In the lesson, add `<figure id="fig-growth"><figcaption>Growth</figcaption></figure>` at the intended position.

```json
{
  "id": "fig-growth",
  "kind": "lines",
  "x": [0, 20],
  "y": [0, 20],
  "xTitle": "Input size n",
  "yTitle": "Operations",
  "series": [
    {"name": "log₂ n", "fn": "log2"},
    {"name": "n²", "fn": "square"},
    {"name": "n", "fn": "linear"}
  ],
  "alt": "At n = 20, the linear value is 20 and the logarithmic value is about 4.32.",
  "caption": "The quadratic curve exceeds the vertical range before n reaches 5."
}
```

```sh
node template/tools/zx.js draw visuals/growth.json --into 03-time-complexity.html
node template/tools/zx.js build
node template/tools/zx.js look 03-time-complexity
```

Without an output option, `draw` prints the figure. Use `--out visuals/growth.figure.html` to save a fragment. `--into` replaces the figure with the matching ID. The reader selects a compact layout for narrow columns and uses the full layout for zoom and print. Both layouts work without a charting dependency at read time.

Provide one to five series. Choose `linear`, `square`, `sqrt`, `log2`, `sin` or `cos` for `fn`. Angles use radians. For custom data, replace `fn` with `"points": [[0,1],[1,3],null,[3,2],[4,6]]`. Supply finite coordinates in drawing order. A `null` breaks the path. Use explicit samples at discontinuities or for rapidly changing functions. Segments are clipped to the specified domain.

### State machines

```json
{
  "id": "fig-parity",
  "kind": "machine",
  "states": ["even", "odd"],
  "accept": ["even"],
  "active": ["odd"],
  "edges": [
    {"from":"even","to":"odd","label":"1","active":true},
    {"from":"odd","to":"even","label":"1"},
    {"from":"even","to":"even","label":"0"},
    {"from":"odd","to":"odd","label":"0"}
  ],
  "alt": "Reading one 1 moves the machine from even to odd.",
  "caption": "A 1 changes parity. A 0 leaves it unchanged."
}
```

List up to six states in order, starting with the initial state. Double circles indicate acceptance. The current node has a solid fill and the most recent transition has an accent stroke. Combine labels for parallel edges in the same direction. Check self-loops, transitions in both directions and the first and last accepted inputs. For dense topologies, use Dagre and review the routing manually.

If a bypass would cross a two-way edge or dense arcs compete for space, the renderer switches to a list grouped by source state. Each transition keeps its label, destination, activation and direction. A dense list may need more than one teaching step to fit in an interactive frame.

### Vector projection

```json
{
  "kind": "projection", "id": "fig-foot", "vector": [2,3], "onto": [2,2],
  "radius": 5, "labels": ["v","u","p"],
  "alt": "The foot of (2,3) on the line through (2,2) is (2.5,2.5).",
  "caption": "The residual (-0.5,0.5) is perpendicular to (2,2)."
}
```

Both axes use the same scale. The origin and scale are stable if `radius` is fixed. It must contain every component of all three vectors. Zero input is meaningful. Zero direction is invalid. The default includes a coordinate key. Set `values: false` when an external readout already supplies the values. Label placement considers all three vectors together.

Each `g[data-vector]` represents `vector`, `onto` or `projection`. The `data-x` and `data-y` attributes are model coordinates. The `data-end-x` and `data-end-y` attributes are SVG coordinates. To implement dragging, transform a client point by the inverse screen CTM, subtract `data-origin-x` and divide by `data-scale`. Reverse the sign for y. Provide a keyboard-accessible alternative. See `visuals/projection.html` in the repository.

### Timelines

A timeline uses one domain for all rows. The horizontal position encodes start time and length encodes duration. Intervals may overlap. Keep the domain fixed when comparing two inputs. Name the event at each endpoint in the surrounding explanation.

```json
{
  "kind": "timeline", "id": "fig-transit", "domain": [0,9], "unit": "ms",
  "alt": "The last bit leaves the switch at 7 ms and arrives at 9 ms.",
  "caption": "The last bit still has to travel after transmission.",
  "steps": [
    {"label":"Send","from":0,"to":2},
    {"label":"Travel","from":2,"to":3,"tone":"mark"},
    {"label":"Forward","from":3,"to":7},
    {"label":"Travel","from":7,"to":9,"tone":"mark"}
  ]
}
```

For static output use `zx draw` as above. For interactive output include `zx:ui` and `zx:trace`, then call `ZXTrace.mount(host, spec)`. Return to a zero-based row with `select(i)`, read `index` and call `destroy()` before discarding the instance. Buttons and pointer selection share one state. Each step supports `detail` and a tone of `accent`, `mark`, `good` or `ink`. Up to 12 rows are supported. Split very tall frames into separate figures. Subpixel intervals are rejected to avoid misrepresenting duration. See `visuals/transit.html`.

### Hand-authored SVG

For a narrow layout, use `<figure data-drawing>` with two SVGs in order, `data-drawing="wide"` followed by `data-drawing="compact"`. Provide a `viewBox`, `role="img"` and descriptive `aria-label` on each, with one shared caption. A useful starting width is 632 units for the full view and 316 for the compact view. Reposition labels and reduce tick density before shrinking type. Aim for 14–16 px labels. `look` flags labels rendered below approximately 11 px.

Wrap a rectangular node in `<g data-node>` with one `rect` and one or more `text` labels. Use `data-halo` when a label must cross a line and `data-math` for math variables. See the [component reference](AGENTS.md#58-figures) for the theme palette.

### Keep both layouts truthful

Before drawing, name the sender, receiver and event in ordinary language. A request, a data transfer and a completion signal can follow three different routes. Use separate arrows when those distinctions determine the answer. Work out the next state before looking at the caption.

Give each important directed connection a `data-arrow` containing two space-separated node names, in order. Use one continuous `path`, `line` or `polyline` and an auto-oriented end marker. Place each endpoint just outside its own rectangle, within 8 rendered pixels of the boundary. Each layout needs a unique marker ID. The names in `data-node` are local to the SVG.

```html
<svg viewBox="0 0 280 72" role="img" aria-label="The controller sends the completion signal to the CPU.">
  <defs>
    <marker id="done-wide" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto">
      <path class="f-ink" d="M0 1L10 5L0 9Z"/>
    </marker>
  </defs>
  <g data-node="controller">
    <rect class="f-soft s-line" x="4" y="18" width="104" height="44"/>
    <text x="56" y="45" text-anchor="middle" data-fact="sender">Controller</text>
  </g>
  <g data-node="cpu">
    <rect class="f-soft s-line" x="200" y="18" width="76" height="44"/>
    <text x="238" y="45" text-anchor="middle" data-fact="receiver">CPU</text>
  </g>
  <path data-arrow="controller cpu" d="M109 40H198" class="s-ink w2" marker-end="url(#done-wide)"/>
  <text x="154" y="28" text-anchor="middle" data-fact="event">Done</text>
</svg>
```

In a responsive pair repeat each `text[data-fact]` under the same node with the same name and wording. Reserve these keys for essential facts, such as a time, endpoint or invariant. Other labels may be shortened. `build` compares these facts, directed connections and their counts across the two layouts. It also compares machine states and transitions, timeline intervals and projection coordinates from `draw`. See the recursion lesson in the example course for a complete pair.

`look` measures visible SVGs in every stepper frame, including frames inside tabs and collapsed explanations. It checks arrow endpoints against named rectangles and samples routes with end markers for conflicts. Screenshots capture the default reading state. Open the other frames yourself. Compare the first change, the boundary and the last state in both directions. For a tree, trace each leaf back to its parent. For a row of cells, verify that every pointer still names the correct value. Check print for the same information without interaction.

## Interactive diagrams

Create an HTML document and a JSON manifest under `visuals/`. Controls, geometry, readouts and explanations should reflect one shared state. Include a reset path. Compare at least one boundary case against an independent result.

```json
{
  "version": 1,
  "id": "slope",
  "title": "The slope of a secant line",
  "entry": "slope.html",
  "fallback": "For f(x) = x² the slope between 1 and 1 + h is 2 + h.",
  "height": 420,
  "checks": [{
    "name": "Shrink the interval",
    "steps": [
      {"action":"text","selector":"#slope","value":"3.00"},
      {"action":"input","selector":"#distance","value":"0.10"},
      {"action":"text","selector":"#slope","value":"2.10"},
      {"action":"click","selector":"#reset"},
      {"action":"text","selector":"#slope","value":"3.00"}
    ]
  }]
}
```

```sh
node template/tools/zx.js visual visuals/slope.json --json --shots export/slope
node template/tools/zx.js visual visuals/slope.json --into 02-secant.html
```

The target ID defaults to `visual-slope`. Use `--id` for a custom placeholder. Use `--out` to write a fragment or `--emit` to print it. `--inline-libs` embeds each dependency in the figure. Otherwise the reader and packer share each dependency once. The default print snapshot has an 80 KiB limit. Keep the text fallback accurate with or without an image. Set `height` to the expected initial height in pixels, between 260 and 960.

### Available libraries

| Reference | Purpose |
| --- | --- |
| `<link rel="stylesheet" href="zx:ui">` | Layout, controls, focus styles and drawing tokens |
| `<script src="zx:draw"></script>` | Call `ZXDraw.svg(spec, width)` with the specification above. Load `zx:ui` for styling and redraw when the measured width changes. |
| `<script src="zx:trace"></script>` | Use `ZXTrace.svg(spec, width)` or `ZXTrace.mount(host, spec)` for shared-scale intervals. Load `zx:ui` first. |
| `<script src="zx:d3"></script>` | Scales, axes, interpolation and SVG data binding |
| `<script src="zx:dagre"></script>` | Directed graph layout |
| `<script src="zx:katex"></script>` | Offline equation rendering with embedded fonts |

Style the host with `.zxv`, `.zxv-bar`, `.zxv-stage`, `.zxv-btn`, `.zxv-field` and `.zxv-status`. Mark selected buttons with `aria-pressed`. Use `--visual-paper`, `--visual-wash`, `--visual-ink`, `--visual-muted`, `--visual-rule`, `--visual-accent`, `--visual-good` and `--visual-mark`. Canvas renderers should observe the root `data-tone` attribute and redraw for `light`, `sepia` or `dark`.

Only use trusted local assets. The compiler inlines local stylesheets, classic scripts and images. Modules, async scripts, deferred scripts, remote resource URLs and CSS imports are unsupported. Visuals run in sandboxed `srcdoc` frames with scripts enabled, no same-origin permission and an offline content security policy.

### Replay and review

- Operate controls with `click`, `input`, `hover`, `drag` or `keydown`. A drag takes `dx` and `dy` or `toSelector`. Pass a key name in `value` for keyboard actions. A `wait` may specify up to 1,500 ms.
- Verify results with `text`, `value`, `visible` or `count`. Values for text, input and keys are strings. Counts are nonnegative integers.
- Assert the drawing itself with `{"action":"attr","selector":"[data-vector='projection']","name":"data-x","min":2.49999,"max":2.50001}`. Use `"value":"true"` for a literal string instead of numeric bounds. Target one visible element. This checks a DOM attribute, not computed CSS. Use an independently calculated reference and inspect the drawn position as well.
- The default run exercises every behavior on desktop and samples narrower layouts and other themes. `--shots` adds cropped screenshots and a `critic-bundle.json` with checksums. The browser inspects rendered labels, bounds and control sizes at initial, intermediate and final states.
- Review the wide light initial view, an interactive state, a dark view and a narrow view. Read the diagram independently of the caption. Follow the visual review protocol when using the course skill.
- Finish with `build`, `look` and a direct inspection of the standalone export. In the template repository, `visuals/binary.json` and `visuals/parity.json` are runnable examples.

## Diagnostic limits

`look` and `visual` share checks for transformed label bounds, collisions, invalid numbers, missing references and declared arrows. Sampling may miss short intersections. The checks cannot infer the meaning of an unmarked path or prove a marked claim. Inspect marker shapes, masks, raster details and actual arrow directions. Give a reviewer the diagram and input alone, then compare their reconstruction with the governing rule and the prose.

Built-in curves are adaptively sampled and clipped. For trigonometric spans over 64 periods, extremely large arguments, discontinuities, or custom functions supply measured points. Near-coincident endpoints and long names may move the key below the plot. Ticks can share a displayed exponent or origin offset. Compare labels and paths at full, narrow and print sizes.
