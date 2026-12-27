# Teaching diagrams

Write down the comparison or prediction the learner should be able to make. Choose a scale, keep a stable set of labels and calculate an expected result before writing the drawing code.

| Task | Tool |
| --- | --- |
| Plot a function, compare series or explain a small state machine | `zx draw` generates ordinary inline SVG |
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

### Hand-authored SVG

For a narrow layout, use `<figure data-drawing>` with two SVGs in order, `data-drawing="wide"` followed by `data-drawing="compact"`. Provide a `viewBox`, `role="img"` and descriptive `aria-label` on each, with one shared caption. A useful starting width is 632 units for the full view and 316 for the compact view. Reposition labels and reduce tick density before shrinking type. Aim for 14–16 px labels. `look` flags labels rendered below approximately 11 px.

Wrap a rectangular node in `<g data-node>` with one `rect` and one or more `text` labels. Use `data-halo` when a label must cross a line and `data-math` for math variables. See the [component reference](AGENTS.md#58-figures) for the theme palette.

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
| `<script src="zx:d3"></script>` | Scales, axes, interpolation and SVG data binding |
| `<script src="zx:dagre"></script>` | Directed graph layout |
| `<script src="zx:katex"></script>` | Offline equation rendering with embedded fonts |

Style the host with `.zxv`, `.zxv-bar`, `.zxv-stage`, `.zxv-btn`, `.zxv-field` and `.zxv-status`. Mark selected buttons with `aria-pressed`. Use `--visual-paper`, `--visual-wash`, `--visual-ink`, `--visual-muted`, `--visual-rule`, `--visual-accent`, `--visual-good` and `--visual-mark`. Canvas renderers should observe the root `data-tone` attribute and redraw for `light`, `sepia` or `dark`.

Only use trusted local assets. The compiler inlines local stylesheets, classic scripts and images. Modules, async scripts, deferred scripts, remote resource URLs and CSS imports are unsupported. Visuals run in sandboxed `srcdoc` frames with scripts enabled, no same-origin permission and an offline content security policy.

### Replay and review

- Operate controls with `click`, `input`, `hover`, `drag` or `keydown`. A drag takes `dx` and `dy` or `toSelector`. Pass a key name in `value` for keyboard actions. A `wait` may specify up to 1,500 ms.
- Verify results with `text`, `value`, `visible` or `count`. Values for text, input and keys are strings. Counts are nonnegative integers.
- The default run exercises every behavior on desktop and samples narrower layouts and other themes. `--shots` adds cropped screenshots and a `critic-bundle.json` with checksums. The browser inspects rendered labels, bounds and control sizes at initial, intermediate and final states.
- Review the wide light initial view, an interactive state, a dark view and a narrow view. Read the diagram independently of the caption. Follow the visual review protocol when using the course skill.
- Finish with `build`, `look` and a direct inspection of the standalone export. In the template repository, `visuals/binary.json` and `visuals/parity.json` are runnable examples.
