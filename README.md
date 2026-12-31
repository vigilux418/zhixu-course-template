# Zhixu · 知序

Write a course in semantic HTML. Open [index.html](index.html) in Chrome or Edge to read it offline. Search, math, code highlighting, quizzes and Markdown notes work without a server.

The included Chinese course explores algorithms in four lessons. Try [binary search](02-binary-search.html#binary-demo) or [compare growth rates](03-time-complexity.html#fig-growth). Lessons can contain English, Chinese or both. Developer tools use English. The reader controls are in Chinese.

Open a lesson or expand its row to choose a section. **上次读到** returns to each unfinished lesson’s saved section. Select the quiz count at either end of the lesson to choose a task.

Search with `/` or `Ctrl K`. Use **本讲** to narrow the results. Arrow keys move between entries, `Page Down` advances ten and `Enter` opens the selection. **外观** previews the typography. **外观 → 快捷键** can disable single-character commands.

Press `F` in a lesson to read with fewer controls. On a narrow screen choose **工具 → 专注阅读**. Use **退出专注** to return. Press `?` for tools, then try `错题` for review, `批注` for annotations or `备份` for backups.

## Try a change of condition

Open [the maximum number of guesses](02-binary-search.html#q1tu21k5). Submit an answer, follow **试试变式** and count two actual search paths. Return to the explanation from either task. Once both have been attempted, use **展开对照** to compare your responses and the rule that changed. The home page suggests what to retry. [Author a pair](template/AGENTS.md#paired-practice) with four HTML attributes.

On a later local date open **隔日练习** in the contents, or choose **提前试做** for an early rehearsal. Write your reasoning before seeing any options, or skip straight to them. Lock the result, then select a reason. Check the example tied to that reason against the original passage. Save a second explanation or export both as Markdown. **工具 → 推理笔记** keeps the latest four dates per question version, counting skips. Skipped entries with no text stay hidden. Only the choices are graded.

[Write a delayed question](template/AGENTS.md#delayed-practice) · [Review without options](template/AGENTS.md#8-independent-review)

## Study a question

In **笔记 → 段落批注**, filter the list using words from the note or its original quote. Select a passage in the lesson and choose **摘录**. Collect evidence across lessons, include a diagram step and press `Q`. Save a review card, try it again with the answer hidden, or export it as Markdown. [Direct model questions](template/TUTOR.md) require an explicitly started local companion and a configured provider. Standalone reading needs neither.

## Create a course

Use Node.js 26 from the repository root. Course authors need no npm dependencies.

```sh
node template/tools/zx.js init ../my-course "Introduction to Algorithms"
cd ../my-course
node template/tools/zx.js new 02-practice "Practice"
```

Edit `course/course.js` and the lesson files. New courses include [instructions for agents](AGENTS.md) at the root. The [course skill](skills/zhixu-course/SKILL.md) is optional.

```sh
node template/tools/zx.js build   # Validate the course and regenerate the index
node template/tools/zx.js look    # Check desktop, narrow and print layouts in Chromium
node template/tools/zx.js pack    # Export a single offline HTML file
node template/tools/zx.js export --format zip  # Export an editable course
```

## Draw and review

Use [the editorial prompt](template/teaching.md) to plan an explanation. [Drawing tools](template/visual-guide.md) support functions, state machines, vector projections and timelines in static or interactive form.

```sh
node template/tools/zx.js draw visuals/transit-static.json
node template/tools/zx.js visual visuals/projection.json --shots export/projection --json
node template/tools/zx.js audit 03-time-complexity
node template/tools/zx.js review 02-binary-search --examples --derive
```

Use the private reading map to find examples, later definitions and disclosures to check by hand. Supply any missing givens. For delayed items, derive a solution first. Switch `--derive` to `--first` for choices, remove it for reasons, then use `--key` to verify each claim. See the [review procedure](template/AGENTS.md#8-independent-review) and [evaluation](engine/EVALUATION.md).

## Read and annotate

Return to **小测回顾** for missed questions and changed tasks. Self-reports and correct answers after help are separate from unaided results. A hint, solution, comparison or in-reader model request marks that task as assisted for the local calendar day.

Press `/` to search, `[` or `]` to change lessons and `N` to take notes. Right-click a paragraph or use its **…** menu to annotate or privately revise it. In the editor, `Ctrl+/` switches between rich text and Markdown. `Ctrl+Alt+P` toggles preview. Expand the source editor on a wide screen for live side-by-side preview.

**Before an upgrade**, export your data from the original reader. Use **外观 → 学习资料 → 导出备份** for progress, attempts, reasoning notes, lecture notes, study cards, annotations and private revisions. Readers before 6.7 require a second export under **本讲笔记 → 段落批注 → 批注备份与导出**. Keep backups private.

For a 6.x course, replace `template/`, merge the author instructions, preserve the course ID and lesson filenames, and rerun `build` after every edit. Repack existing exports. Keep stable quiz IDs. Legacy results without an edition remain historical. See [publishing and migration](template/AGENTS.md#publication-and-upgrades).

[Research decisions](engine/ROADMAP.md) · [Development](engine/README.md) · [Third-party notices](engine/README.md#licenses)

Created by [vigilux418](https://github.com/vigilux418). The engine, documentation and examples use the [MIT license](LICENSE). Authors choose the license for their own course content.
