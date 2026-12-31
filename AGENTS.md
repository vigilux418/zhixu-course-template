# Writing a Zhixu course

When maintaining the template itself, read `engine/ROADMAP.md` and `engine/EVALUATION.md` if present. They identify the archived research, verified results and open questions. Keep the research archive outside course packages.

For lesson work, read [the teaching guide](template/teaching.md) before writing and [the component guide](template/AGENTS.md) before editing HTML. Use the learner's language. For a hint, review or local repair, stay within that scope. Skip the course workflow for unrelated tasks.

1. Locate the authorized evidence and the reader's specific stumbling blocks. Map hard decisions to prerequisite knowledge, worked examples and independent attempts. Try a difficult later section before scaling up.
2. For revisions save `node template/tools/zx.js audit --json` outside the course. Keep IDs stable. After each batch run `build` and `audit`. Read the actual lessons in order, including optional endings. Reconstruct the hard moves from earlier visible premises and revisit them from exam links.
3. Follow the [review procedure](template/AGENTS.md#8-independent-review). Include worked examples and manually inspect disclosures. For delayed questions, freeze a derivation from `review --examples --derive` without alternatives. Commit outcomes with `--first` before showing reasons. Check every choice and diagram independently. Repair and retest before handing off.

Run commands from the course root with `node template/tools/zx.js`. Keep private review material outside the reader and public packages.
