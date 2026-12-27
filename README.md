# Zhixu · 知序

Write a course in semantic HTML. Open [index.html](index.html) in Chrome or Edge to read it offline. Search, math, code highlighting, quizzes and Markdown notes work without a server.

The included Chinese course explores algorithms in four lessons. Try [binary search](02-binary-search.html#binary-demo) or [compare growth rates](03-time-complexity.html#fig-growth). Lessons can contain English, Chinese or both. Developer tools use English. The reader controls are in Chinese.

## Create a course

Use Node.js 26 from the repository root. Course authors need no npm dependencies.

```sh
node template/tools/zx.js init ../my-course "Introduction to Algorithms"
cd ../my-course
node template/tools/zx.js new 02-practice "Practice"
```

Edit `course/course.js` and the lesson files. For agent-assisted writing, provide the [authoring guide](template/AGENTS.md) or use the [course skill](skills/zhixu-course/SKILL.md).

```sh
node template/tools/zx.js build   # Validate the course and regenerate the index
node template/tools/zx.js look    # Check desktop, narrow and print layouts in Chromium
node template/tools/zx.js pack    # Write a standalone HTML file to export/
```

## Draw and review

Use [the editorial prompt](template/teaching.md) to plan an explanation. [Drawing tools](template/visual-guide.md) support functions, state machines, vector projections and timelines in static or interactive form.

```sh
node template/tools/zx.js draw visuals/transit-static.json
node template/tools/zx.js visual visuals/projection.json --shots export/projection --json
node template/tools/zx.js review 03-time-complexity
```

These examples run in this repository. Solve the exported questions independently before using `review --key` to compare answers. See [design evidence and evaluation limits](engine/EVALUATION.md).

## Read and annotate

Press `/` to search, `[` or `]` to change lessons and `N` to take notes. Right-click a paragraph or use its **…** menu to annotate or privately revise it. In the editor, `Ctrl+/` switches between rich text and Markdown. `Ctrl+Alt+P` toggles preview. Expand the source editor on a wide screen for live side-by-side preview.

**Back up both stores before moving files, upgrading or clearing browser data.** Use **外观与设置 → 导出备份** for progress, quizzes and lesson notes. Use **本讲笔记 → 段落批注 → 批注备份与导出 → 备份批注** for annotations and private revisions.

To upgrade a 6.x course, replace `template/` and rerun `build`. Keep the course ID and lesson filenames stable. Rebuild standalone files with `pack`.

[Drawing guide](template/visual-guide.md) · [Development and testing](engine/README.md) · [Third-party notices](engine/README.md#licenses)

Created by [vigilux418](https://github.com/vigilux418). The engine, documentation and examples use the [MIT license](LICENSE). Authors choose the license for their own course content.
