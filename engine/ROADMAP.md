# Research and decisions

Start here when resuming work after a context reset. Read [evaluation results](EVALUATION.md), [runtime boundaries](DESIGN.md) and [the author guide](../template/teaching.md) before revisiting the decisions. Check the actual checkout and release tag. A proposed experiment below is not a completed study.

## Baseline and custody

The 2027-01-01 study used [6.6.0-lts at a6b0525](https://github.com/vigilux418/zhixu-course-template/tree/a6b052542ad5f2cf36c732c5f6c1a8db94d00a9a). The maintainer keeps the full local archive in `../zhixu-research/2027-01-01-strategy/` relative to the repository root. Verify its SHA256SUMS.txt. The archive is deliberately outside student packages. Store later reports in new dated directories and record stable findings here.

| Material | Where to look |
| --- | --- |
| 26-page decision study | report.html or report.pdf. Pages 3–11 compare products, 12–21 audit the template, 22–25 specify trials and stop conditions. |
| Scripted prototype | studio.html. Its static hint and graded examples are public practice material, unsuitable as unseen outcomes. |
| Evidence | evidence.zip contains raw measurements, code, reference URLs and blank study forms. The PDF digest is `46aa0b8ff19a9b63f4a356670137d76c8ffc29631ed241cbcd7ffff69175ada7`. |
| Release checks | [6.7 artifacts and acceptance notes](https://github.com/vigilux418/zhixu-course-template/releases/tag/v6.7.0-lts). |

## Product bet

A reader should be able to preserve the *evidence available at the time of a question*, return to it across lessons, and later make a decision unaided. If an author corrects a problem or a diagram, an earlier answer must not silently transfer to the new grading version.

- [EasyRead](https://github.com/Edwardxlai/easyread/blob/main/docs/guide.md) demonstrates multi-source reading and passage links. We kept each citation independent. The learner can see the old observation even when the current edition cannot be aligned.
- [OpenMAIC](https://github.com/THU-MAIC/OpenMAIC/blob/main/packages/docs/content/docs/getting-started.mdx) supports offline HTML and also offers extractable ZIPs for large courses. The Zhixu ZIP includes the editable lessons, explicit diagram sources and a pinned rebuild toolchain. Authors can review changes as ordinary files.
- [DeepTutor](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.3) separates question-linked assistance from attempts. Zhixu separates assisted answers, self-reports and unaided attempts in an offline, version-aware record. Self-study HTML contains its answers and cannot enforce exam integrity.
- [W3C selectors](https://www.w3.org/TR/annotation-model/) and the [CSS Highlight API](https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API) inform the selection design. Local version and block evidence stay separate from the outbound text. An ambiguous match must not highlight an unrelated sentence.
- [3Blue1Brown's Fourier example](https://github.com/3b1b/3Blue1Brown.com/blob/main/app/pages/lessons/2018/fourier-transforms/Advanced.jsx) shares one state across views. [OpenDSA](https://opendsa-server.cs.vt.edu/ODSA/Books/testing/html/Intro.html) offers stepwise practice. A Zhixu diagram should agree with its accessible description, its exported snapshot and the facts available to the learner at each step. See [Google's preference study](https://arxiv.org/html/2604.09577v1) and [PaperVizAgent](https://github.com/google-research/papervizagent) for generation and critique. Preference alone cannot establish understanding.

## 6.8 decision record · 2027-01-01

The [6.7 baseline](https://github.com/vigilux418/zhixu-course-template/tree/f875ec3d63f1fe3dcfe9ec7bc09c1747063932f1) preserves questions and evidence across lessons. An instructor could write variations, yet the reader had no relationship between them. The retry list returned a learner to the same task. Our next question is whether the learner can tell when to stop using a familiar shortcut.

The distinctive capability we chose to build is **an offline comparison that an author can inspect and a learner can reproduce across course revisions**. One declaration connects two separately graded questions, a teaching section and an explanation. It reuses the course index and attempt journal. The working example changes the stopping rule or the quantity being counted. It makes no inference about overall mastery. See [the engineering results](EVALUATION.md) and [the author contract](../template/AGENTS.md#paired-practice).

| Reference at the inspected revision | Decision for this reader |
| --- | --- |
| [EasyRead navigation](https://github.com/Edwardxlai/easyread/blob/27f760645573393ce4237deb7a43f1e1c9f7484a/docs/guide.md#L28) | Offer a return from the specific explanatory section to the exact exercise. Constrain the destination to the course index. Keep the route in tab storage for one hop. |
| [OpenMAIC standalone player](https://github.com/THU-MAIC/OpenMAIC/blob/8ae3ce81b3c7e6a27d90ab1618bbdc289508351a/lib/standalone-player/scenes/QuizScene.tsx#L108-L132) | Gate a comparison on two actual submissions. Keep free interpretation and self-judgment outside the machine-checked pair. |
| [DeepTutor learning policy](https://github.com/HKUDS/DeepTutor/blob/514d192bbfa519726a69214016abbd80fce349e9/deeptutor/learning/policy.py#L84-L104) | Separate independent and assisted outcomes. The home page recommends a concrete next task based on the latest local verdicts. No statistical mastery model was fitted. |

The [case-comparison synthesis](https://eric.ed.gov/?id=EJ1000186) associates finding commonalities and subsequent explanations with stronger results. It also reports variation with test delay. [Work on prior knowledge](https://eric.ed.gov/?id=EJ860917) motivates an accessible worked example before expecting a novice to compare. [Pan and Rickard](https://pubmed.ncbi.nlm.nih.gov/29733621/) report substantial variation across transfer tasks. These are design hypotheses in this setting. Changing just the numbers or publishing an answer next to a question is a weak test of this hypothesis.

For the next learner study, run a distinct trial from the hint-timing study below. Keep the two problems, explanations, time, prompts and available tools equal. Randomize within prerequisite bands to an ordinary sequential presentation or a linked comparison. Use an unpublished third problem at day seven under the same no-help conditions, inspired by [Butler's delayed tests](https://pubmed.ncbi.nlm.nih.gov/20804289/). Blind two scorers to the arm. Score selection of the changed condition, correct rule and rejection of the shortcut separately. Predefine the primary outcome as all three correct. Report omissions, attrition, time, disagreements and uncertainty. A software replay, a single author pilot and published practice pairs are ineligible as learner outcomes. Stop on an exposure of private answers or an incorrect key. Rework if readers cannot return or report that the guidance gives the second answer away.

Release records are archived in dated sibling directories `../zhixu-research/2027-01-01-v6.7.0/` and `../zhixu-research/2027-01-01-v6.8.0/`. Keep the strategy study and earlier checkpoints intact. The public evaluation ZIP for each release contains only material prepared for redistribution.

## Decisions that remain open

1. **Run the learning trial before claiming better outcomes.** The [Learn Your Way study](https://www.frontiersin.org/journals/artificial-intelligence/articles/10.3389/frai.2026.1783117/full) compared a whole interactive environment with textbook reading. [Bastani et al.](https://pubmed.ncbi.nlm.nih.gov/40560616/) show why the outcome after removing help matters. Our pilot target is 24 volunteers randomized within prerequisite bands. Vary only the timing of the hint. Use a fresh, independently scored transfer problem at day seven without help. Record dropout and harms. Pilot feasibility comes before effect estimation. Test model hints against expert hints in a separate cohort.
2. **Test author burden.** Compare the 6.6 guide with the additional first-frame evidence requirement on six new source packets, two independent runs per arm per packet. Freeze costs and rubrics, blind the two solvers, pair by packet, and count critical faults before repair. A tie at higher cost argues for dropping the extra work. The two earlier writing tasks tied.
3. **Keep the reader independent.** Compare the same CLI, reader and model responses with and without a Windows host. Six authors and six readers each try both twice with balanced order. Require no data incidents. Consider expanding the author pilot only if five of six complete the task unaided and the median paired saving on the second task reaches 25%. Compare against the users' existing tools too. The [WebView2 runtime](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution) can be shared, but actual memory and energy require native tests. Do not assume phone support from viewport checks.
4. **Keep model integration narrow.** Study mode needs only text. A writing agent may access a disposable draft and propose a diff. The maintainer decides what is published. Measure an existing CLI or [Codex App Server](https://learn.chatgpt.com/docs/app-server) against [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) on identical tasks before adopting or forking a harness. Never run an unknown course's scripts as trusted author tools.
5. **Measure before changing storage and fonts.** The four-lesson baseline exported 14,498,392 bytes. Text fonts accounted for 66.6%. WOFF2 saved 15.62% but increased median font construction and loading times for both Chinese faces. Keep WOFF until a lower-powered device trial. Repeated parsing of a synthetic 1.71 MB reading record took 10.18 ms for nine reads versus 1.03 ms for one snapshot. These are microbenchmarks. Four searches over 200 repeated lessons took 8.21 ms in Node. Use real missed queries and end-to-end latency before adding a vector service. Prioritize independent backup recovery, portable Markdown and unresolved-link review.

These are design references and local measurements. They do not establish uniqueness, market adoption or improved learner performance.
