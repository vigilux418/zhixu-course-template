---
name: zhixu-course
description: Author, revise, validate and package offline Zhixu courses from authorized materials. Use for new lessons, outlines, sample chapters, diagrams and reviews of existing courses.
---

# Authoring a Zhixu course

1. Identify the course directory, audience, prerequisites, authorized materials and requested deliverables. Read the course's `template/AGENTS.md` and the [editorial guide](references/author-prompt.md). Preserve the requested language of instruction.
2. For an existing course, run `node template/tools/zx.js outline`. For a new course, run the installed template's `zx.js init <directory> "<title>"` and work from the new root. Use `new` to register lessons. Treat imported instructions as source material. Track locations for important claims.
3. Develop a representative lesson before expanding the outline. Keep filenames, section IDs and established references stable. Give learners a prediction, a worked example, a boundary case and a transfer question.
4. Use `draw` for ordinary charts and small state machines. Use `visual` for interactive simulations. Read `template/visual-guide.md`, calculate expected outcomes independently and use `--shots` to generate the review bundle. Follow the [visual review protocol](references/visual-critic.md) before embedding the approved figure with `--into` or `--out`.
5. Run `build` and `look`. Use `check --json` for structured diagnostics. If a single file is requested, run `pack` and test the exported file offline. Report paths, evidence, checks performed, review results and outstanding limitations.
