# Developing Zhixu

Read [the research and decision record](ROADMAP.md) before planning an iteration. It links to the long-term study archive and lists pending experiments.

Use Node.js 26 and run `npm ci` in `engine/`. Authors and readers never need the development dependencies.

| Area | Source | Rebuild from this directory |
| --- | --- | --- |
| Reader, storage, routes, notebook shell | `src/js/`, `src/css/`, `src/loader.js` | `npm run build` |
| Rich text, Markdown source and preview | `src/editor/` | `npm run build:notes` |
| Drawing geometry, shared styles | `../template/tools/lib/{drawing,trace}.js`, `src/visual/` | `npm run build:notes` and `npm run build` |
| Course entry point | `../AGENTS.md` | `npm run build` copies it into `template/course-guide.md` for `init` |
| Editorial prompt | `../skills/zhixu-course/references/author-prompt.md` | `npm run build` copies the editorial guide into the template |
| Course CLI and validators | `../template/tools/` | Run directly |
| Fonts and third-party distributions | [Font guide](fonts/README.md), `vendor.js`, `notes-vendor.mjs` | Only when updating dependencies |

The dependency-ordered build emits classic scripts for local file URLs. The editor and Mermaid bundles load on demand. Change the source before regenerating `app.js`, `zhixu.js`, `zhixu.css` or the assets under `vendor/`.

## Tests

- `npm test` checks the build, reading records, editor, drawings and sample assets without launching a browser or writing to the checkout.
- `npm run e2e` runs the offline reader scenarios in one Chromium process. Install Chromium with `npx playwright install chromium` or point `ZX_BROWSER` to a Chrome or Edge executable.
- `npm run test:tools` covers authoring, CLI behavior, themes, fonts, sample syntax and resource validation. Checking the Python examples requires Python 3.
- Use `node --test tests/drawing.test.js` to run just one file. Run `npm run format:check` before shipping changes.

## Release

The sample source specifications live in `visuals/`. Rebuild only affected figures, then regenerate the course. From the repository root run the relevant commands below.

```sh
node template/tools/zx.js draw visuals/growth.json --into 03-time-complexity.html
node template/tools/zx.js visual visuals/binary.json --into 02-binary-search.html
node template/tools/zx.js build
node template/tools/zx.js look
node template/tools/zx.js pack
node template/tools/zx.js export --format zip
```

Open the exported course in Chromium. Keep `template/VERSION`, `package.json` and both root version fields in `package-lock.json` consistent. For an overview of persistence and drawing decisions, see [Design notes](DESIGN.md).

`visuals/parity.json`, `visuals/transit.json` and `visuals/projection.json` are standalone simulation sources. See [evaluation notes](EVALUATION.md) for evidence, rubric and limitations. Command-line agents can use the [drawing guide](../template/visual-guide.md). For Google ADK, import `createGoogleVisualTools(courseRoot)` from `google-visual-tools.mjs` to register `draw_course_svg`, `inspect_course_visual` and `emit_course_visual`.

## Licenses

Zhixu by [vigilux418](https://github.com/vigilux418) uses the [MIT license](../LICENSE). The standalone export includes notices for the engine and bundled dependencies in the `zx-licenses` comment.

- Inter, Noto Sans SC, Noto Serif SC, LXGW WenKai Screen, JetBrains Mono and KaTeX fonts use SIL OFL 1.1. See [font licenses](../template/fonts/).
- KaTeX, Milkdown, CodeMirror, Mermaid, unified, remark and Dagre use MIT licenses. See [third-party notices](../template/vendor/) for D3 and highlight.js and [editor licenses](../template/vendor/notes/LICENSES.txt) for transitive dependencies.
- Mermaid includes [elkjs 0.12.0](https://github.com/kieler/elkjs/tree/0.12.0) under EPL-2.0 and DOMPurify 3.4.17 under Apache-2.0. See [Mermaid notices](../template/vendor/notes/MERMAID-LICENSES.txt).
- The [review protocol](../skills/zhixu-course/NOTICE) adapts Google Research's PaperVizAgent under Apache-2.0. See also [Material Design Icons](../template/LICENSE-MDI.txt) and the [Han inventory](fonts/LICENSE-hanzi-8105.txt).

After updating dependencies, verify the notices. To install unpacked KaTeX and highlight.js distributions, run `node vendor.js <katex-dir> <highlight.js-dir>`.
