# Diagram and lesson evaluation

This document separates design evidence, software verification and writing trials. The examples and grading cases are synthetic. No private course materials, transcripts or conversation logs are required.

## Why these changes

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

## Prompt trial

Use [the cases](../skills/zhixu-course/evals/evals.json) with a fresh writer per version. Give each writer only the editorial prompt and assigned case inputs. Do not send expectations or keys to writers. Keep the same language, length, source constraints and Markdown format. Record the output unchanged. Ask a separate evaluator to solve first, then award one point for each criterion supported by the output. Incorrect conclusions, fabricated evidence and invalid universal arguments block acceptance regardless of score.

| Version | Core cases A–C | Additional cases D–E | Observed failure and response |
| --- | ---: | ---: | --- |
| 6.4 editorial guide | 22/24 | Not run | Both the transcription conflict and the incomplete answer sketch were left implicit. |
| First revision | 23/24 | Not run | A valid pair of possibilities did not explicitly diagnose the incorrect carry-over. Require a specific tempting error and its cause. |
| Second revision | 24/24 | 7/8 | Close reading stopped at a limit on evidence. Separate positive interpretation from source reconciliation. |
| Shipped guide | 24/24 | 8/8 | All specified criteria met in this run. |

A tests paging at a byte boundary, B distinguishes transmission from arrival, and C tests quantifier order. D requests an unexecuted diagnostic note. E asks for close reading without inventing a biography. Cases D and E were added after the initial comparison. The core comparison used one independent evaluator with anonymous labels and alternating order. Later revisions used separate independent evaluators. The published guide was tuned on these cases. They are regression examples, not a held-out estimate.

After freezing the final wording, a fresh writer received two additional cases without the rubric. Case F changes an inclusive threshold to a strict one and includes a conflicting transcript. Case G asks only for one English Socratic hint. An independent reviewer awarded 6/6 and 2/2. These cases were not used to tune the wording. They are now published for regression use.

The protocol follows the [evaluation guidance](https://developers.openai.com/api/docs/guides/evaluation-best-practices) on task-specific criteria and edge cases. One generation per case and version cannot measure variance. Each group was written together. Scores count checks, not independent learners. Grader judgment, especially about diagnostic feedback, can change the result. No claim is made about skill discovery, model superiority or classroom learning. A stronger follow-up would randomize authors across unseen topics, use two independent subject teachers and measure delayed transfer with learners.

## Release review

- The question-only pass exposed an underdetermined complexity question. An asymptotic upper bound alone cannot establish a fourfold increase. The corrected question states an exact cost model. Factorial questions now state the base case. All twelve existing record keys were preserved.
- The extraction pass separated superscripts from subscripts, preserved table rows, array boundaries and code indentation, and kept visible callout premises. Reviewers must still check for implicit prerequisites and solutions written into prompts.
- Sparse and dense graph tests exposed a bypass running over the label of a two-way edge. That topology now uses a grouped transition list. The projection layout considers three labels jointly to keep a narrow-screen label off the input vector.
- The interactive review examined 68 final screenshots across four examples, including light, dark, sepia and narrow states. Check labels and controls independently of the JSON log. Verify meaningful positions against a separate calculation before accepting the result.

Run `npm test` in this directory for the fast suite. Run `npm run test:tools` for the CLI and inspection checks and `npm run e2e` for the Chromium reader. The [drawing guide](../template/visual-guide.md) describes the author-facing commands. The [review protocol](../skills/zhixu-course/references/visual-critic.md) defines the evidence required for a visual verdict.
