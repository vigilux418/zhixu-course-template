# Design notes

## Local reading and editing

The reader runs from a directory or a standalone HTML export. A packed course keeps the shell alive across lesson changes. Its history entries store both the current route and the departure position. Per-lesson observers and event handlers must stop before the next page mounts.

The editor stores Markdown as its interchange format. Milkdown handles rich editing, CodeMirror handles source, and the read-only renderer consumes the same Markdown. A preview hides the active editor without unmounting it, preserving selection and undo history. The fixed focus border belongs to the non-scrolling viewport. Expanded source mode shows a second pane at 720 CSS pixels or wider and batches updates after composition.

The [Typora shortcut reference](https://support.typora.io/Shortcut-Keys/) informs the editing commands. Browser shortcuts can take precedence. The insertion menu exposes formatting commands, and alternative shortcuts avoid common conflicts with browser tabs.

### Page design and navigation

The home page pairs the book title with an introduction and a single reading action. Each lesson has a direct link. Section links are created on first expansion, using the compiled outline. The expanded lesson filenames are local to the current browser history entry, sharing space with the standalone router's existing fields. When a browser refuses history writes the current outline still works. The saved reading target is looked up in the current course search index, including a named or generated recap. If it is missing or the suggested lesson has changed, open the beginning.

Wide openings set the objectives in a second grid track. It contributes to header height even when the objectives are long. A narrow layout, focus mode or a docked notebook puts them behind an inline disclosure. Search and excerpt links can open it. At 365 CSS pixels or below the section count can yield its place to the controls. The full outline remains in the drawer. Focus mode is temporary for this lesson. It centers the text, returns marginal notes to popovers and keeps an exit visible. Pressing Escape dismisses a foreground interaction first. Printing hides reading controls and includes objectives. Printing does not disclose private drafts.

The [interface font subsets](fonts/README.md) cover labels and numerals. Use the ordinary reading stack for course prose. The initial type size is 18 px and the default screen measure is 38 em. Explicit preferences have priority. Chinese word segmentation groups short words in selected plain display text only. Browser dictionaries differ and longer text can still wrap mid-word.

### Reader controls and reflow

The bar stays at the reading position. The chapter outline, text search and action search have different scopes. The tools dialog filters actual destinations using their labels and aliases. Enter activates a unique match outside composition. It cannot directly restore, clear, grade or send. The Tools menu opens the study draft without attaching a selection. The header study button and Q include the current eligible selection. Sending still requires an explicit action in a configured companion. The per-lesson index consumes the same public stems and grading versions as review. Links use the reader router in both formats. Destinations are focused after reveal so the next Tab stays in the target. History restoration still takes precedence.

The reading action, chapter list and grading feedback share the existing reading record. Theme, type, size, leading and maximum column width use the existing browser preferences. No personal reading record is required for the defaults. A stable scrollbar gutter prevents rewrapping when a dialog opens. A typography change measures a reading block before applying preferences, refits wide figures and corrects the scroll offset using the relative point in that block. This is an approximation when a paragraph wraps, content arrives late or a page becomes shorter than its previous position.

### Recovering a reading position

The outline uses the current section for each unfinished chapter. The reading record already contains these keys. Resume links are resolved against the current indexed headings. A normal click records its destination, link class and viewport position in the current outline history entry. On return, reconstruct the outline, consume that hint and align the matching link after fonts and native navigation settle. The directory reader waits through pageshow. The packed reader handles its own history. At a width change, retain the relative point within the active section or pin the bottom if it was visible. This approximates the previous line when media or wrapping change.

The compiler resolves empty internal references before building search snippets. The reader ranks matching entries, with optional current-file filtering, and renders ten at a time. One option stays active while focus remains in the input. The existing tab-scoped handoff now carries the search scope. No query history is added to backups. Each hit describes a section or opening. A short title with no rendered equivalent lands on the heading. Personal revisions, solution elements and docked notes have separate ownership. A notebook selection cannot serve as a lecture source. The annotation filter operates only on the displayed collection and saved quotes, including entries awaiting relocation.

Reading preferences, learning data and shortcuts have independent tab panels. Resetting appearance writes only theme, typeface, size, leading and measure. The global single-character preference is independent of editor commands, Ctrl K and Escape. Narrow screens can hide the editing context at short heights. Jumping to the source restores focus and reveals the original text where supported.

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

## Delayed practice

A validated `div.recall` is a plain-text author declaration. The build exposes it through the pair in the index, strips the declaration from standalone bodies and excludes it from search. The directory reader removes it before collecting annotation or excerpt positions. The same stripped source determines the passage version. A declaration on its own lines can be added without invalidating otherwise unchanged excerpts. Audit and blind review still see the full author source. The grading version binds the two file/ID/grade triples to the new prompt, lists and keys. Explanatory edits alone preserve the grade.

The shelf derives from current objective submissions to both questions. It gives priority to a saved first decision, then a later attempt, then optional early practice. A date strictly after the latest paired submissions and tracked help qualifies as delayed. Repeating either paired question first can postpone the delayed attempt. Early work stays early across midnight. New tracked help or another paired submission since a delayed lock downgrades that attempt. A completed preview, an error or an undecided response schedules the same exercise for a later day. A delayed two-step success remains available as a report. Reopening a report or reading a related section does not count as tracked help for the paired quizzes.

- The existing format 2 journal uses a reserved `@recall:<source-id>` key per source lesson. The first entry grades the selected outcome. The second grades the conjunction and repeats the outcome. In `given` a `p:` or `d:` prefix denotes early or delayed work. One or two lower-case letters encode selections. A dash means undecided. At most eight events per grading version and four versions survive. After both new choices, a learner can compare the previous full attempt if retained. These entries never enter the ordinary quiz totals.
- Before replacing local data, check the general backup shape, the sequence of selections and the available grading definitions. Earlier editions may lack definitions. Before either disclosure, recheck the current day, version and journal, then save. The [Web Locks API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API) coordinates concurrent return-exercise submissions when available. A stale transition stops without replacing the newer decision. Ordinary quiz edits and backups are outside this lock. The device clock is trusted.
- The interface withholds reasons and feedback. A determined reader can inspect keys in the course and grades in a private backup. This design has no proctoring role. Repeated attempts, voluntary early exposure and untracked help prevent causal claims about learning.

### Reasoning before options

The optional `p.evidence` and `ul.checks` travel together. The quote must occur once in eligible paragraph text in the teaching section. A check is selected by **reason position**, including the valid rule as a starting point for uncertainty. Neither field affects the task grade. The blind edition includes a digest input from the cited section even when the review selects only the source lesson. `--derive` filters to delayed prompts after assigning the same numbers and edition as the other packets.

A separate list in the format 2 study record stores a grading version, local start date and two plain-text fields. Each field permits 1,200 UTF-16 units. At most four dates per grading version survive, including empty skips. Changing an item starts a new version. Old notes can be read in settings without presenting a new prompt as their source. The same-day first account is immutable. On a later day an unfinished account without a locked outcome remains a dated note. A locked outcome carries its date through the second decision and revision. Neither field enters the quiz journal, study prompt or score. The reader trusts its own local clock. Prior exposure, edits in another program or changed device time prevent any strong provenance claim.

Web Locks serialize participating recall actions. Before saving, reread the exercise stamp and the specific note. A stale edit must remain recoverable on screen. A skip still writes an empty record. A storage failure during writing keeps the options closed. In the packed reader, check for unsaved prose before applying a history traversal. Use the browser unload warning on document departure. This does not recover a killed process. A format 2 restore replaces the study collection. Keep a private backup before restoring.

The report's Markdown includes the selected check, full solution, evidence and current revision. Settings exports only the named note with a matching prompt if available. Relative links assume a neighboring course. A standalone file uses its basename and fragment. A companion export uses a directory-relative lesson path without the private session URL. Session storage carries the return route. A disappeared or rescheduled report cannot be reopened by a stale link.

## Explanatory diagrams

The [Gemini example](https://share.gemini.google/gotIPAmhwkVp) links an input to a visible state transition, then compares the observed result with an independent expectation. The parity example implements that pattern using a transition function and a separate count of ones. The binary search example keeps previous intervals visible so the reader can compare steps.

[Google Research's Generative UI paper](https://arxiv.org/html/2604.09577v1) describes tool access, generation and post-processing. Zhixu uses local authoring commands, deterministic SVG geometry, and browser checks. [Gemini DemoLab](https://github.com/google-gemini/demolab/tree/main/skills/research-visuals) also describes using HTML and SVG for precise data displays. No Gemini service is required at runtime.

The same drawing module runs in Node and in isolated interactive frames. The static compiler emits two layouts. Interactive examples redraw when their container width changes. Custom layouts can use D3, Dagre or KaTeX. Only referenced libraries enter the packed file.

An interactive figure is a sandboxed srcdoc with a textual fallback and an optional print snapshot. Validate source before embedding and check it again at load time. Only package trusted material. Layout checks can catch clipped labels, small type and overlaps. Verify units, mathematical assumptions and state transitions independently.

## Review boundaries

`zx review` serializes learner-visible quiz content in manifest order. The solver packet includes choices and context flags. Media requiring inspection is identified without forwarding payloads. `--key` adds solution metadata and source locations. Both modes derive the edition from the selected lesson sources and extracted prompts. A grader needs the original evidence whenever the task depends on a figure, definitions or conditions given elsewhere.

Author inspection injects replay controls only while measuring a figure. Packaged diagrams retain the runtime bridge for sizing, error reporting and theme changes. The layout pass is shared with ordinary SVG and uses transformed text bounds and explicit rectangular nodes. See [evaluation notes](EVALUATION.md) for the limits of each check.
