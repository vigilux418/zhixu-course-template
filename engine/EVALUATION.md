# Diagram and lesson evaluation

This document separates design evidence, software verification and writing trials. The examples and grading cases are synthetic. No private course materials, transcripts or conversation logs are required.

## 6.13 · Finding a place again

The [6.13 release](https://github.com/vigilux418/zhixu-course-template/releases/tag/v6.13.0-lts) includes the comparison viewer and reproducibility records. The comparison uses the 6.12 public algorithms example and fresh offline Chromium contexts. See [decisions](ROADMAP.md) and [navigation contracts](DESIGN.md). The 16-scene viewer includes 96 captures. Three widths and two versions are available for each scene. The narrow note example uses 320 × 568. Most other 320 px captures use 844 px of height.

| Observation | 6.12 | 6.13 |
| --- | ---: | ---: |
| Reachable index entries for the stress query 的 | 30 / 33 | 33 / 33 |
| Active entry after a pointer chose result 25 and search reopened | 1 | 25 |
| Editor height after reopening a saved note, 320 × 568 | 0 px | 265 px |
| Same operation at 390 × 844 | 258 px | 423 px |
| Same operation at 640 × 320 | 0 px | 126 px |
| Same operation at 1440 × 960 | 558 px | 627 px |
| Active outline row visible after navigating deep into 96 synthetic sections | 0 / 5 | 5 / 5 |

- Four independent AI reviews covered navigation, search and preferences, notebook interaction and cross-feature integration. An early candidate misdirected a lesson-title search and exposed an inert Tab stop. Another failed to account for the added height of resume links and lost the active row on leaving Focus. Rotation at the bottom moved readers to an earlier section. A disabled shortcut still appeared in a notice. A selection in a private docked preview could enter a local study draft as a lecture citation. No request was sent. Repairs were replayed with synthetic data. Directory navigation required a separate check after native history restoration.
- The 132 title and text probes at two widths use one result per indexed entry in each pass. All reached the intended destination. 126 highlighted a range. Six title probes used the opening heading because the short title can differ from the displayed heading. The checks measure neither recall against arbitrary queries nor subjective search quality.
- The sample retained all four lesson fingerprints, 16 question grades and four delayed grades. Format 2 backups traveled through separate contexts in both directions, including an unfinished decision. Source text and scoring were unchanged. The standalone increased from 14,935,727 to 14,960,711 bytes. No new runtime dependency or network service is required.
- The selected bounds sweep spans five pages, 19 widths and three sets of preferences. The 12 page and 20 panel accessibility scans use a subset of axe rules. Three additional notebook observations flagged scrollable regions. Chromium keyboard checks reached and scrolled the quotation and moved within the rich editor. Preserve these observations for assistive technology review. No screen-reader certification, hardware phone, IME or human preference test was performed.

## 6.12 · Reading and returning to a section

The 6.11 local checkout and peeled tag matched remote main. The previous release had five assets matching the local digest and byte count. See the [design record](ROADMAP.md) and the [offline viewer and independent reports](https://github.com/vigilux418/zhixu-course-template/releases/tag/v6.12.0-lts).

| Public algorithms example, 6.11 → 6.12 defaults | 1440 × 960 | 390 × 844 | 320 × 844 |
| --- | ---: | ---: | ---: |
| Complete lesson rows in the opening viewport | 4 → 4 | 0 → 2 | 0 → 1 |
| First paragraph top in lesson 2, CSS px | 548 → 392 | 400 → 375 | 463 → 442 |
| Fully visible commands in the tools panel | 8/12 → 13/13 | 9/12 → 13/13 | 8/12 → 13/13 |
| Heading displacement after switching to sans at 21 px, rounded CSS px | 0 → 0 | 1 → 1 | 5 → 3 |

The initial size rose from 17 to 18 px. Fresh contexts used the same authored content. Desktop shows the same four lessons with the first row lower on the screen. A long author line or large print can require more scrolling. The figures are observations from the release replay. They measure neither time saved nor aesthetic preference.

- **Independent reviews.** A brand label omitted the visible name, a repeated fragment could leave a disclosure closed and Back lost the section list. Continue missed the recap. Search could highlight invisible objectives. Tab could return to the wrong control, and Escape could close two layers. The first compact menu cut off Print. Independent AI reviewers verified fixes, including 66 focus round trips, 64 quiz destinations, ten goal searches and synthetic courses of one and 100 lessons. The final gate retested the packed book at the small-screen breakpoint.
- **Rendering.** A separate sweep covered five pages at 19 widths and three preference sets. All 285 layouts passed the selected bounds checks. Twelve sets of axe observations on the contents and second lesson returned no violations for the chosen WCAG 2.0 and 2.1 A/AA rules. Chromium screen and print checks passed on all five pages. Real input methods, assistive technologies and physical phones remain untested.
- **Scope and cost.** Two tests for the retired stairs were removed. The existing packed case now exercises a section jump, focus and Back. The 63 core, 141 tool and eight Chromium tests passed. Static local dependency counts are 50 reader and 44 CLI modules without cycles. The sample gained 254,299 bytes (1.73%), including two offline font subsets and their licenses. No new reader service or npm dependency is required. All four source fingerprints and all 20 grade versions remained unchanged. Existing preferences are respected. Exact line recovery is not guaranteed across reflow or history traversal.

## 6.11 · Can I find the tool and keep my place?

The local 6.10 commit, peeled tag, remote main, five release asset digests and archive manifest agreed at intake. The [decision record](ROADMAP.md) identifies sources. The [evaluation ZIP](https://github.com/vigilux418/zhixu-course-template/releases/tag/v6.11.0-lts) contains a local comparison viewer, probes, logs and four independent AI reviews.

| Binary search lesson at default preferences | 1440 × 960 | 390 × 844 | 320 × 844 |
| --- | ---: | ---: | ---: |
| Header tool buttons with visible labels before → after | 2 / 6 → 7 / 7 | 0 / 5 → 6 / 6 | 0 / 5 → 6 / 6 |
| Toolbar visible after scrolling down 860 px | No → Yes | No → Yes | No → Yes |
| Fifth heading displacement in the final replay, absolute CSS px | 868 → 1 | 2139 → 1 | 2389 → 1 |

The count excludes the home link and running heading. In a fresh offline profile the probe aligns the fifth heading, reverses scroll by 10 px to expose the old bar, chooses sans and increases size to 21 px. Coordinates vary across runs, especially with 6.10. These are single replay measurements. In a separate review of the candidate, 45 individual setting sequences at five widths finished within four rounded pixels. Very long paragraphs, late media, bottom clamping and new viewports can change the exact line.

- **Find and return.** The candidate initially left filtered rows visible. Enter could activate two commands. Packed jumps could leave focus behind. A paragraph command could return the reader to the beginning and the cover could retain a stale due count. After repair all 16 sample questions in four configurations landed at 76 CSS px, with no scroll displacement when exposing paragraph actions. A fresh reviewer also reached a generated question in a closed disclosure in an inactive tab. Opening the index revealed no test answer tokens or new attempt.
- **Layout.** The stable root gutter fixed a reflow when closing overlays. Forced colors preserve the selected preference. Long titles had escaped the drawer and dense courses could split three-digit numbers. A 24-view synthetic trial included a 116-lesson outline. In the release sweep, five pages × 19 widths × three preference sets gave 285 views. Checks included body bounds, header targets and specific text blocks, allowing the measured margins for row backgrounds and paragraph controls. Twelve sampled axe runs on the home and binary search pages reported no violations for the selected WCAG 2.0 and 2.1 A/AA rules.
- **Compatibility.** The existing suite passed 65 core, 141 tools and eight offline Chromium cases. The packed scenario now includes filter, keyboard focus and reflow checks. Screen and print layout checks passed on all five pages. Four passage fingerprints, 16 quiz versions and four delayed versions survived. Synthetic backups crossed 6.10 → 6.11 → 6.10 → 6.11 → 6.11 in separate contexts. Four local protocol simulations checked the optional study companion.
- **Cost.** The standalone grew from 14,654,209 to 14,681,428 bytes, about 0.19%. A static local import scan found 52 reader modules and 44 CLI modules without cycles. No new dependency, external font, account, telemetry or learning store was introduced.

The trials used desktop Chromium, including emulated touch. No usability trial with people, hardware phone test, screen-reader certification or learning-outcome study took place. A very long introduction can put the primary link below the fold. The chapter index remains accessible from the bar.

## 6.10 · Could I explain it before seeing the choices?

[6.9](https://github.com/vigilux418/zhixu-course-template/releases/tag/v6.9.0-lts) supplied alternatives on the first screen. In the four sample tasks the new opening withholds both lists. The reader can record an explanation or skip. After submitting both choices the reader can test a selected rule and write a second account. See the [decision record](ROADMAP.md), [author contract](../template/AGENTS.md#delayed-practice) and [release evidence](https://github.com/vigilux418/zhixu-course-template/releases/tag/v6.10.0-lts).

| Question | Evidence and repair |
| --- | --- |
| What survives? | At intake the prior remote branch, peeled tag and five asset sizes and digests matched the local edition. The new build preserved four passage fingerprints, 16 ordinary grades and four delayed grades. Separate Chromium contexts passed a real backup through 6.9, including a study draft edit. A second replay carried the first explanation and locked decision back and forth before the revision. Nine malformed imports left the original notes and attempts intact. |
| Are the examples sound? | Two independent AI solvers derived all four results without alternatives, then evaluated the choices before seeing keys. A pooled maximum was clarified to concern only new readings. The final solver and a separate reviewer verified the 15 checks and four quotations. Independent small models enumerated weather batches and carriage triples and traced the drawer and call sequences. |
| Can an author catch a broken link? | A reviewer rejected 34 malformed inputs and accepted nine controls. Six selections were compared across four review modes. A changed referenced section affected a filtered edition. A stale quote blocked both exports. Uniqueness is limited to eligible prose. Logical relevance and the order of checks require review. |
| What does the reader see? | With synthetic prerequisites, 19 Chromium runs covered every reason plus four undecided responses, all verdict combinations in aggregate and the absence of unrelated checks. Real paired submissions, retry, source return, local Markdown, scoped accessibility and overflow probes covered desktop and narrow layouts. Four simulated provider protocols kept a private marker out of requests. |
| What broke in review? | A note saved before midnight could disappear from view. Settings now retrieves even unfinished and historical notes. Browser Back in a packed course could drop a draft. A first interception came too late. Checking at the loader restored the correct history entry on cancellation. A two-tab replay caught an intermediate DOM string in place of prose. A single-file Markdown link also needed its own book filename. All four failures were retested. |

The release uses the existing test commands and dependencies. The extra probes live in the evaluation download. Desktop Chromium with simulated dates and viewports cannot substitute for a physical phone, an assistive technology user, a paid provider or a human retention study. The two versions of a note are self-reports. The book contains the keys.

## 6.9 · Did the reason hold up?

The [6.8 release](https://github.com/vigilux418/zhixu-course-template/releases/tag/v6.8.0-lts) linked two tasks and their comparison. Each of the four sample pairs now leads to an authored decision in another setting, with a separate reason choice. [Design evidence and a proposed learner trial](ROADMAP.md) explain the choice. The [release evidence](https://github.com/vigilux418/zhixu-course-template/releases/tag/v6.9.0-lts) includes the blind inputs, frozen outputs, checks, screenshots, scripts and independent AI reviews.

| Question | Evidence and repair |
| --- | --- |
| What survives an upgrade? | At intake the prior branch, peeled tag, five asset digests and sizes matched the local baseline. Adding a hidden declaration initially changed the source hash and could label an unchanged passage as old. Compiling the reading source separately preserved all four passage versions, all 16 existing quiz grades and their order. Separate Chromium contexts exchanged actual format 2 backups across 6.8 → 6.9 → 6.8 → 6.9. A locked choice survived and a fresh reader completed the reason and restored the report. |
| Can a conclusion be solved without the reasons? | Three separate AI solvers saw successive drafts, each with outcomes frozen first. The initial carriage alternatives hinted at the correct set by combining the other two. In the next draft three keyed reasons were uniquely longest. We rewrote the alternatives and shortened the reasons. The last solver agreed on all four conclusions and all four reasons and found no competing valid option. The three CLI packets shared one edition and 27 item numbers, including seven worked examples. Only the four new items were independently solved in this round. |
| Does disclosure depend on a successful write? | A failed save kept the next tier hidden but clipped the warning on a 320 × 568 viewport. On success a first implementation displayed DOM object names. An absent prior choice later caused a stray word. Both error and success paths were fixed and replayed. Separate probes exercised all four outcome and reason combinations, two undecided choices, missing and stale tasks, concurrent tabs, reload, a leap day, previous attempts, malformed backups and recovery after write failure. |
| Can the author publish an invalid item? | Malformed end tags could duplicate a declaration in the standalone HTML. A malformed comment could expose it in an editable lesson. Invisible characters could disguise a duplicate or empty choice. After repair, an independent probe rejected all 33 malformed fixtures and accepted its five controls. The standalone contains one compiled copy of each sample prompt and explanation. An invalid audit grade held inside an array now fails validation. A separate review found a valid decision label with 41 supplementary characters could exceed the journal’s 80 UTF-16 units. The reader now shortens the stored label without cutting a surrogate pair. |
| What does the change cost? | The sample standalone grew from 14,609,422 to 14,633,173 bytes, about 0.16%. No runtime dependency or separate persistent store was added. A static local import scan found 48 reader modules and 44 CLI modules with no cycles. The graph counts omit dynamic and external dependencies. |

These checks used Windows Chromium, synthetic local dates, viewport emulation and controlled provider responses. Text search, sampled accessibility snapshots and print styles were checked for early disclosure. No real learner, physical phone, assistive technology user or live model provider participated. Static keys and private backup grades remain inspectable. Recognizing a rule is different from producing a proof. A retry of a published item cannot establish transfer to an unseen item.

## 6.8 · Which condition changed?

The [release evidence](https://github.com/vigilux418/zhixu-course-template/releases/tag/v6.8.0-lts) contains offline probes, screenshots, independent AI reports and a separate author pilot. [Design sources and a proposed comparison trial](ROADMAP.md) distinguish these checks from learner outcomes.

| Check | Result and scope |
| --- | --- |
| Prior edition | The 6.7.0-lts GitHub branch and all five asset sizes and digests matched the local baseline at the start of this iteration. All twelve old quiz IDs, positions within lessons and grading versions survived. Four additional objective tasks complete four pairs. No additional runtime dependency or permanent learner database was added. |
| Independent reading | An AI solver recorded 23 answers before seeing the key, including seven worked examples. All agreed. An editor corrected a causal imprecision. A later match loses on position alone. Ordering is useful for continuing the search to the left. The original and revised solver packets agree on the tasks. |
| Author tools | A disabled correct choice passed the first implementation. A control took keyboard focus in Chromium and the inert twin did not. The revision rejects this twin during checking, blind review and both export formats. A 25-case follow-up covered malformed, hidden, reused and valid routes. The published comparisons use the same prompt text and option order as blind review. |
| Reader | Independent replay found a stale review count and stale help in adjacent tabs, an expired comparison and a submitted value automatically reused after midnight. After repair, three tabs agreed, unsent drafts survived and empty submissions earned no credit. A missing endpoint, a stale version, invalid data and a failed write prevented disclosure. Repeated comparison, markup-like answers, print and excerpt checks used synthetic responses. |
| Portability | Separate Chromium profiles exercised the actual format 2 backup in both directions between 6.7 and 6.8 and between two 6.8 readers. The attempt maps matched. This is a test of quiz portability. It does not cover every historical backup or simultaneous writes. |
| Separate author pilot | A fresh AI author used a newly initialized course and the bundled instructions for a timing problem. The first audit flagged a missing scaffold recap. A reread prompted a self-contained return section. A separate solver, given the meaning of a completed bit, obtained 5 ms and two complete bits for the example, then 10 and 6 ms by changing only the start event. A narrow Chromium replay took the second problem first, tried the wrong shortcut, used a hint, revisited the explanation, and compared responses. |

These were targeted engineering and content checks on Windows. The pilot involved one AI author and one topic. No comparative claim about writing quality, long-term transfer, adoption or live provider performance follows from these results.

## 6.7 · Study across revisions

The [research record](ROADMAP.md) explains the baseline and open experiments. The [release evidence](https://github.com/vigilux418/zhixu-course-template/releases/tag/v6.7.0-lts) contains three independent AI review reports, reproducible checks, actual screenshots and the limits of each test.

| Failure reproduced | Change and repeat check |
| --- | --- |
| The original binary search widget gave away the next endpoint before the requested prediction. | The first exercise shows the observed face and withholds the move. A fresh solver tried the new questions before reading their answers. A simulated DOM replay checked 704 combinations of endpoints and presence claims. An early build still asked for a card after a hit. The final lesson and source agreed after correction. |
| Correcting an answer with the same ID left the earlier full score intact. Moving a highlight without changing its digits had the same problem. | Publish a grading version and separate attempt history. The old result is historical when the task changes. Replays included changed cells, tab labels, an inline SVG, an image replaced in place, a formula, text and a line break. Storage failures during a hint no longer earn unaided credit on the next successful write on that page. |
| A repeated quote inside a closed disclosure could jump to another occurrence. | The reader verifies the edition, identifies the original block, opens the disclosure, checks a local fingerprint and highlights only a unique match. A private snapshot stays available when the source changes. A two-tab conflict cannot silently close an unsaved draft on a source jump. |
| A guessed diagram filename could include an unpublished draft with the same ID. | Publish separate sources only by declaration. A seeded draft stayed out, as did unrelated credentials, backups and working files. Independent decompression and re-export produced a matching archive on the same machine. |
| A model request could charge help to a quiz before a conflicting edit prevented sending. | Check the draft first. Validate all linked quiz versions and record help with one local write. Controlled loopback fixtures exercised four protocols, explicit consent, payload boundaries, plain-text rendering, cancellation and provider failure. |

Tests exercised a desktop Chromium engine on Windows, including phone-sized layouts and print. No physical handset, live paid provider or human learner was tested. The revised workflow adds a first-frame artifact to the existing independent review. Its effect on learning or writing cost is unknown.

## 6.6 · Review the route to the answer

This iteration started with repairs in three courses that had already used the 6.5 guide. A choice could have the right letter and a false explanation. An observer could miss an intermediate event. A proof could hide a choice in a disclosure. A wide drawing could be correct while the compact drawing reversed a relation. We separated four checks to avoid confusing one with another.

| Check | Evidence | What it supports |
| --- | --- | --- |
| Read-only replay on three existing courses | 89 lessons. The original packet covered 613 quizzes. The expanded packet kept all 613 and added 410 worked examples. Four examples without a reliable split were routed to manual review. | More tasks reach the solver. The extraction comparison says nothing about the correctness of all 1,023 answers. |
| Anonymous comparison of actual sample lessons | One fresh reviewer scored unstyled text against 16 revision targets. Before and after scores were 4→4, 2→4, 2→4 and 1→4. | These texts now support the specified reasoning moves. The rubric was written after the revisions, before scoring. It is tailored to these aims. Images were assessed separately. |
| Two writing tasks | Authors in separate contexts each received one guide, then the same two briefs in sequence. A third model context solved first, then graded anonymous outputs in alternating order. The ticket exercise scored 12/12 for both versions. An independently designed lightbox exercise scored 8/8 for both. | The new instructions passed these checks. The tie gives no evidence of a prompt-only improvement. One run per version and task does not capture variation. |
| Rendered inspection | Four lessons at 28 screen widths between 320 and 1440 CSS pixels plus print emulation, 116 views in all. In a separate test all twelve simulated legacy review links worked in both formats. | The selected page and figure checks passed in desktop Chromium. No physical printer or mobile hardware was tested. |

The reader study still needed is a comparison with first-time learners. Have them predict the next state, explain an error without the key, then solve a changed case after a delay. Record where they need outside help. None of the results above measures mastery, retention, scores or teacher approval.

### How to reproduce the review

The public [release evidence](https://github.com/vigilux418/zhixu-course-template/releases/tag/v6.6.0-lts) contains synthetic briefs, frozen rubrics, unedited answers, independent findings, mutation probes and an editable illustrated adaptation. It omits the source courses and personal conversations. Run the [authoring workflow](../template/AGENTS.md#8-independent-review) on your own course to repeat the inventory.

- **Course map.** Read every priority section in order and from its revision link. Identify the first move the reader has to supply. A block of twelve standalone disclosures in one lesson had no quizzes at all. The map now surfaces these even if the packet is empty. It also flags late marked definitions. Plain prose and teaching quality still require judgment.
- **Questions.** A group of four review lessons had nine quizzes and 118 examples. A quiz-only pass missed all 118. Always inspect context and unstructured questions separately. In adversarial fixtures nested solutions, hidden choices and trailing text escaped the original extractor. Retests withheld those strings, recovered direct text givens and rejected partial identity baselines.
- **Content.** The reviewer solved the five examples and twelve quizzes before checking their solutions. Correct final values had concealed missing arguments. The revised search lesson holds the target fixed and varies the unseen final card, then exhibits a worst-case input. The cost lesson now distinguishes a sufficient distribution from a necessary one. The final recursion example separates an empty call from a comparison.
- **Figures.** A marker ID in the enlarged copy resolved to the hidden wide image, removing all five arrowheads. Each copy now owns its references. A medium-width view exposed 9 px subtitles between the usual wide and narrow checks. The new layout switches by available column width. Automated tests inspect declared facts and selected geometry. Inspect the painted image, every significant state and the reference calculation independently.
- **Recovery.** Test the first miss, leaving after a hint, a return visit with no exposed answer, voluntary reveal without a score change and an unaided retry. Old exports carry the previous reader until repacked. The audit flags changed options and keys. It cannot migrate arbitrary prose selections.

### Design sources

[The Carpentries' open curriculum](https://github.com/carpentries/lesson-development-training) uses [backward design](https://carpentries.github.io/lesson-development-training/lesson-design.html) and [diagnostic questions](https://carpentries.github.io/lesson-development-training/misconceptions-mcqs.html). We mapped a task to the earlier move that prepares it and the step to revisit after an error. The [PRIMM project](https://computingeducationresearch.org/projects/primm/) informed how the example lessons use working code before modification.

In [3Blue1Brown's lesson on linear transformations](https://www.3blue1brown.com/lessons/linear-transformations/) a seemingly convincing picture becomes testable by looking at a different line. The [source](https://github.com/3b1b/videos/blob/master/_2016/eola/chapter3.py) illustrates sequencing. We used the same teaching principle with original examples. Show what changes under a different observation, then ask what is still unknowable. [Ainsworth's DeFT framework](https://doi.org/10.1016/j.learninstruc.2006.03.001) informs the explicit mapping between a mark, an object and a step of reasoning.

[Atkinson, Renkl and Merrill](https://doi.org/10.1037/0022-0663.95.4.774) studied self-explanation prompts and fading worked steps. The [EEF guidance](https://educationendowmentfoundation.org.uk/education-evidence/guidance-reports/metacognition) also discusses modelling and scaffolding. We ask for a model, a consequential step for the reader and a change of condition. A short hint, an interpretation and a full lesson call for different amounts of support.

## 6.5 · Design history

Three recurrent failures informed the test design. A novice could not tell an address from the value stored there. A transfer calculation combined intervals whose endpoints were never specified. A proof tested one permitted choice and treated it as universal. The revised prompt asks the writer to identify the object, state transition or quantifier that makes a difference, and to test what happens when a condition changes.

| Evidence | Application | Check |
| --- | --- | --- |
| The US Institute of Education Sciences [practice guide](https://ies.ed.gov/ncee/wwc/PracticeGuide/1) discusses alternating examples and problems, linking concrete and abstract representations and asking for explanations. | Move from a concrete prediction to the first difficult step and then the general rule. | Can a beginner explain why changing one premise changes the result? |
| The Education Endowment Foundation [worked-example guidance](https://educationendowmentfoundation.org.uk/news/working-with-worked-examples-simple-techniques-to-enhance-their-effectiveness) discusses reducing support as learners take over. | Leave a consequential step for the learner. Use shorter responses for hints and interpretation. | The learner has enough information to decide before the solution appears. |
| Butler's [transfer experiments](https://pubmed.ncbi.nlm.nih.gov/20804289/) compared repeated study with retrieval on new inference questions. | Change an assumption in the transfer problem and include feedback on a plausible wrong move. | Replaying the previous arithmetic alone must not guarantee success. |
| Huang et al. examined [limitations of intrinsic self-correction](https://arxiv.org/abs/2310.01798). Shi et al. studied [position bias in automated judging](https://arxiv.org/abs/2406.07791). | Use an independent attempt, then compare keys. For the initial comparison conceal writer identities and alternate candidate order. | Verify the edition and individual answers. Require evidence for each failed criterion. |
| [Google Research's Generative UI paper](https://arxiv.org/html/2604.09577v1) describes generation supported by tools and post-processing. [PaperVizAgent](https://github.com/google-research/papervizagent) provides a reference for iterative visual critique. | Share geometry between static and interactive modes. Keep replay instrumentation in the authoring path. | Check the visible state, its underlying numbers and independent screenshots after a revision. |
| [D3 ticks](https://d3js.org/d3-array/ticks), [Vega label placement](https://vega.github.io/vega/docs/transforms/label/) and [Vega-Lite selections](https://vega.github.io/vega-lite/docs/selection.html) offer reference implementations for readable scales, collision avoidance and direct manipulation. | Use integer tick indices, candidate label placement and a shared selection model. | Narrow and shifted domains, nearly coincident tips, gaps, zero projection, opposite directions and keyboard operation. |
| [SVG 2 bounding boxes](https://www.w3.org/TR/SVG2/coords.html#BoundingBoxes) and [WAI guidance on complex images](https://www.w3.org/WAI/tutorials/images/complex/) distinguish rendered geometry from a textual explanation. | Measure transformed text and marked nodes and retain a fallback describing the conclusion. | Test rotated and hidden content, inspect actual screenshots and read the fallback without the image. |

These sources motivate specific decisions. None establishes the educational effectiveness of this template.

### 6.5 prompt trial

Use [the cases](../skills/zhixu-course/evals/evals.json) with a fresh writer per version. Give each writer only the editorial prompt and assigned case inputs. Do not send expectations or keys to writers. Keep the same language, length, source constraints and Markdown format. Record the output unchanged. Ask a separate evaluator to solve first, then award one point for each criterion supported by the output. Incorrect conclusions, fabricated evidence and invalid universal arguments block acceptance regardless of score.

| Version | Core cases A–C | Additional cases D–E | Observed failure and response |
| --- | ---: | ---: | --- |
| 6.4 editorial guide | 22/24 | Not run | Both the transcription conflict and the incomplete answer sketch were left implicit. |
| First revision | 23/24 | Not run | A valid pair of possibilities did not explicitly diagnose the incorrect carry-over. Require a specific tempting error and its cause. |
| Second revision | 24/24 | 7/8 | Close reading stopped at a limit on evidence. Separate positive interpretation from source reconciliation. |
| 6.5 guide | 24/24 | 8/8 | All specified criteria met in this run. |

A tests paging at a byte boundary, B distinguishes transmission from arrival, and C tests quantifier order. D requests an unexecuted diagnostic note. E asks for close reading without inventing a biography. Cases D and E were added after the initial comparison. The core comparison used one independent evaluator with anonymous labels and alternating order. Later revisions used separate independent evaluators. The published guide was tuned on these cases. They are regression examples, not a held-out estimate.

After freezing the final wording, a fresh writer received two additional cases without the rubric. Case F changes an inclusive threshold to a strict one and includes a conflicting transcript. Case G asks only for one English Socratic hint. An independent reviewer awarded 6/6 and 2/2. These cases were not used to tune the wording. They are now published for regression use.

The protocol follows the [evaluation guidance](https://developers.openai.com/api/docs/guides/evaluation-best-practices) on task-specific criteria and edge cases. One generation per case and version cannot measure variance. Each group was written together. Scores count checks, not independent learners. Grader judgment, especially about diagnostic feedback, can change the result. No claim is made about skill discovery, model superiority or classroom learning. A stronger follow-up would randomize authors across unseen topics, use two independent subject teachers and measure delayed transfer with learners.

### 6.5 release review

- The question-only pass exposed an underdetermined complexity question. An asymptotic upper bound alone cannot establish a fourfold increase. The corrected question states an exact cost model. Factorial questions now state the base case. All twelve existing record keys were preserved.
- The extraction pass separated superscripts from subscripts, preserved table rows, array boundaries and code indentation, and kept visible callout premises. Reviewers must still check for implicit prerequisites and solutions written into prompts.
- Sparse and dense graph tests exposed a bypass running over the label of a two-way edge. That topology now uses a grouped transition list. The projection layout considers three labels jointly to keep a narrow-screen label off the input vector.
- The interactive review examined 68 final screenshots across four examples, including light, dark, sepia and narrow states. Check labels and controls independently of the JSON log. Verify meaningful positions against a separate calculation before accepting the result.

Run `npm test` in this directory for the fast suite. Run `npm run test:tools` for the CLI and inspection checks and `npm run e2e` for the Chromium reader. The [drawing guide](../template/visual-guide.md) describes the author-facing commands. The [review protocol](../skills/zhixu-course/references/visual-critic.md) defines the evidence required for a visual verdict.
