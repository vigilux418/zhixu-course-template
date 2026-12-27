# Design notes

## Local reading and editing

The reader runs from a directory or a standalone HTML export. A packed course keeps the shell alive across lesson changes. Its history entries store both the current route and the departure position. Per-lesson observers and event handlers must stop before the next page mounts.

The editor stores Markdown as its interchange format. Milkdown handles rich editing, CodeMirror handles source, and the read-only renderer consumes the same Markdown. A preview hides the active editor without unmounting it, preserving selection and undo history. The fixed focus border belongs to the non-scrolling viewport. Expanded source mode shows a second pane at 720 CSS pixels or wider and batches updates after composition.

The [Typora shortcut reference](https://support.typora.io/Shortcut-Keys/) informs the editing commands. Browser shortcuts can take precedence. The insertion menu exposes formatting commands, and alternative shortcuts avoid common conflicts with browser tabs.

### Data ownership

- Progress, quizzes and lesson notes use a course-scoped reading record. Its backup stays at format 1.
- Annotations and private revisions use separate IndexedDB stores. Paragraph identity includes the lesson, location and quoted source. A semantic fingerprint detects changes to linked destinations, math, definitions and sidenotes.
- Saving a personal revision requires explicit confirmation. The original file is never rewritten. If the source changes or cannot be verified, show the original until the reader reviews the revision.
- Annotation-only backups use format 1. Format 2 includes revisions. Validate the course ID, targets and revision tokens before import. A conflicting update must leave newer data intact.
- When literal Markdown escapes cannot round-trip, suspend automatic saving and preserve the draft for source review. A Markdown export is for reading. JSON backups preserve the data needed for restoration.

## Explanatory diagrams

The [Gemini example](https://share.gemini.google/gotIPAmhwkVp) links an input to a visible state transition, then compares the observed result with an independent expectation. The parity example implements that pattern using a transition function and a separate count of ones. The binary search example keeps previous intervals visible so the reader can compare steps.

[Google Research's Generative UI paper](https://arxiv.org/html/2604.09577v1) describes tool access, generation and post-processing. Zhixu uses local authoring commands, deterministic SVG geometry, and browser checks. [Gemini DemoLab](https://github.com/google-gemini/demolab/tree/main/skills/research-visuals) also describes using HTML and SVG for precise data displays. No Gemini service is required at runtime.

The same drawing module runs in Node and in isolated interactive frames. The static compiler emits two layouts. Interactive examples redraw when their container width changes. Custom layouts can use D3, Dagre or KaTeX. Only referenced libraries enter the packed file.

An interactive figure is a sandboxed srcdoc with a textual fallback and an optional print snapshot. Validate source before embedding and check it again at load time. Only package trusted material. Layout checks can catch clipped labels, small type and overlaps. Verify units, mathematical assumptions and state transitions independently.
