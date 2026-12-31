# Design notes

## Local reading and editing

The reader runs from a directory or a standalone HTML export. A packed course keeps the shell alive across lesson changes. Its history entries store both the current route and the departure position. Per-lesson observers and event handlers must stop before the next page mounts.

The editor stores Markdown as its interchange format. Milkdown handles rich editing, CodeMirror handles source, and the read-only renderer consumes the same Markdown. A preview hides the active editor without unmounting it, preserving selection and undo history. The fixed focus border belongs to the non-scrolling viewport. Expanded source mode shows a second pane at 720 CSS pixels or wider and batches updates after composition.

The [Typora shortcut reference](https://support.typora.io/Shortcut-Keys/) informs the editing commands. Browser shortcuts can take precedence. The insertion menu exposes formatting commands, and alternative shortcuts avoid common conflicts with browser tabs.

### Data ownership

- Progress, quizzes and lesson notes use a course-scoped reading record. The consolidated export uses format 2 and still accepts legacy format 1 records. Separate versioned keys protect graded attempts and study cards from older readers. Backup restoration validates the course, replaces the reading state, attempts and cards, and adds non-conflicting annotations and revisions. Local storage and IndexedDB do not share a transaction. On a reported failure, compensate only writes that still match the attempted values. An interrupted process may still need recovery from the original backup.
- Annotations and private revisions use separate IndexedDB stores. Paragraph identity includes the lesson, location and quoted source. A semantic fingerprint detects changes to linked destinations, math, definitions and sidenotes.
- Saving a personal revision requires explicit confirmation. The original file is never rewritten. If the source changes or cannot be verified, show the original until the reader reviews the revision.
- Annotation-only backups use format 1. Format 2 includes revisions. Validate the course ID, targets and revision tokens before import. A conflicting update must leave newer data intact.
- When literal Markdown escapes cannot round-trip, suspend automatic saving and preserve the draft for source review. A Markdown export is for reading. JSON backups preserve the data needed for restoration.

## Paired questions

The CLI resolves two explicit quiz IDs and a teaching section across the manifest. A question can occupy one endpoint. The index carries the blind prompt and choices for text comparison. Grading versions still depend on the question, givens and rule. Changing the comparison text alone does not erase scores. Editing a lesson changes its source fingerprint, so old excerpts may require review even when the grade is still valid.

The home list and both exercise panels derive their state from current grading versions in the existing bounded journal. An independent answer in this UI means no tracked help for that task on that local day. It cannot rule out earlier exposure, copying, guesses or help outside the reader. Opening an explanation via a normal reading link is untracked. A comparison requires two actual objective submissions. The reader rechecks them and writes two reference events together before rendering any responses. Revealing it leaves the prior verdicts intact and affects subsequent attempts that day. Failure to write keeps the comparison closed. A new day, another tab or a changed question can invalidate the display. Simultaneous writes to local storage are not a transactional merge.

Return links use validated file and task IDs held briefly in session storage. Losing session storage removes the extra return affordance. Browser navigation remains available. Private comparisons are omitted from search highlights, study selections and the print layout. The HTML still contains author text and grading keys. This is an offline self-study format.

## Explanatory diagrams

The [Gemini example](https://share.gemini.google/gotIPAmhwkVp) links an input to a visible state transition, then compares the observed result with an independent expectation. The parity example implements that pattern using a transition function and a separate count of ones. The binary search example keeps previous intervals visible so the reader can compare steps.

[Google Research's Generative UI paper](https://arxiv.org/html/2604.09577v1) describes tool access, generation and post-processing. Zhixu uses local authoring commands, deterministic SVG geometry, and browser checks. [Gemini DemoLab](https://github.com/google-gemini/demolab/tree/main/skills/research-visuals) also describes using HTML and SVG for precise data displays. No Gemini service is required at runtime.

The same drawing module runs in Node and in isolated interactive frames. The static compiler emits two layouts. Interactive examples redraw when their container width changes. Custom layouts can use D3, Dagre or KaTeX. Only referenced libraries enter the packed file.

An interactive figure is a sandboxed srcdoc with a textual fallback and an optional print snapshot. Validate source before embedding and check it again at load time. Only package trusted material. Layout checks can catch clipped labels, small type and overlaps. Verify units, mathematical assumptions and state transitions independently.

## Review boundaries

`zx review` serializes learner-visible quiz content in manifest order. The solver packet includes choices and context flags. Media requiring inspection is identified without forwarding payloads. `--key` adds solution metadata and source locations. Both modes derive the edition from the selected lesson sources and extracted prompts. A grader needs the original evidence whenever the task depends on a figure, definitions or conditions given elsewhere.

Author inspection injects replay controls only while measuring a figure. Packaged diagrams retain the runtime bridge for sizing, error reporting and theme changes. The layout pass is shared with ordinary SVG and uses transformed text bounds and explicit rectangular nodes. See [evaluation notes](EVALUATION.md) for the limits of each check.
