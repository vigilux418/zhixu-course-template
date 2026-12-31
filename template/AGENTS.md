# Zhixu course authoring guide

For writing or revising lessons, first follow the [editorial guide](teaching.md). Use the learner's requested language and format. For changes to the engine or a layout-only repair, skip the editorial workflow.

Write semantic HTML in Chinese, English or both. Keep the language, audience and notation of the course. The reader supplies navigation, section numbers, the glossary, search, code highlighting, math, quiz grading and print layouts. The examples below use the bundled Chinese course.

## 1. Files

Edit `course/course.js`, the registered lesson files, and local assets under `images/` or `media/`. Source specifications for diagrams may live in `visuals/`. Keep other HTML files out of the course root. The CLI generates `index.html` and `course/data.js`. Treat `template/` as a replaceable distribution when writing lessons.

## 2. Workflow

Run from the course root with Node.js 26. No npm installation is required.

```sh
node template/tools/zx.js outline
node template/tools/zx.js audit --json > ../before.json
node template/tools/zx.js new 05-sorting "Sorting" --unit 2
node template/tools/zx.js build 05-sorting
node template/tools/zx.js audit 05-sorting
node template/tools/zx.js look 05-sorting
```

`build` escapes raw delimiters in code and math and regenerates the index even if the course has errors. Resolve every error before delivery. `check --json` is read-only. `look` checks wide, narrow and print layouts with local Chromium. Add `--shots` to inspect screenshots. Wait for `html.zx-ready` when automating the reader. Use `?theme=light`, `?theme=sepia` or `?theme=dark` for a temporary theme.

For interactive inspection use `preview`. For distribution use `pack` and open the resulting HTML file in `export/`. To scaffold a separate course use `init ../my-course "Course title"`. See [Drawing](visual-guide.md) for `draw` and `visual`, which can replace a figure by ID with `--into`.

## 3. Course manifest

```js
window.ZHIXU_COURSE = {
  id: "thinking-in-algorithms",
  title: "算法与问题求解",
  subtitle: "从零开始，学会把问题讲清楚",
  description: "四讲建立算法直觉：什么是算法、如何查找、如何衡量快慢、如何用递归拆解问题。",
  author: "知序示例课程",
  units: [
    {
      title: "建立直觉",
      description: "先弄清算法是什么，再看一个漂亮的例子。",
      lessons: ["01-what-is-an-algorithm.html", "02-binary-search.html"]
    },
    {
      title: "度量与递归",
      lessons: ["03-time-complexity.html", "04-recursion.html"]
    }
  ]
};
```

Choose a unique, stable course ID using lowercase letters, numbers and hyphens. Specify a title and an ordered, nonempty list of units. Subtitle, description and author are optional. Only a single-unit course may omit its unit title. Use lowercase lesson filenames ending in `.html`. The `new` command rewrites the manifest, so keep it free of comments.

## 4. Lesson scaffold

```html
<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>二分查找</title>
<meta name="description" content="在有序数据里，每次比较都排除一半候选。">
<link rel="stylesheet" href="template/zhixu.css">
<script src="template/zhixu.js"></script>
</head>
<body>
<main>
<h1>每次扔掉一半：二分查找</h1>
<p class="lead">翻字典时没有人从第一页开始找。把这个习惯写成步骤，就是二分查找。</p>
<ul class="goals">
  <li>说清二分查找成立的前提</li>
  <li>手工模拟一次查找过程</li>
</ul>

<section id="idea">
<h2>核心想法</h2>
<p>正文……</p>
</section>

<section class="recap">
<h2>本讲小结</h2>
<ul>
  <li>用二分查找时，比较的依据要和排序的依据一致。</li>
  <li>每次比较排除一半候选，所以很快。</li>
</ul>
</section>
</main>
</body>
</html>
```

Keep the six head elements from the scaffold. Set `lang` to the primary language. The short `title` appears in navigation. The summary appears in search results and the course index. Place exactly one `h1` at the start of `main`. The lead, two to four learning goals and final recap are optional. Each regular section needs a stable ID and a leading `h2`. Use `h3` within sections.

## 5. Components

### 5.1 Inline content

```html
<p>普通强调用 <strong>加粗</strong> 与 <em>着重</em>，关键句可以 <mark>标亮</mark>。
行内代码写成 <code>mid = (lo + hi) // 2</code>，按键写成 <kbd>Ctrl</kbd> + <kbd>K</kbd>，
行内公式写成 <span class="math">O(\log n)</span>。</p>

<p>第一次出现的术语用 <dfn data-def="解决一类问题的、有限且明确的步骤。">算法</dfn> 标出并给出定义；
它会进入全课术语表。之后再提到时只写 <dfn>算法</dfn>，读者点一下就能看到定义。</p>

<p>正文之外的补充放进旁注<span class="note">宽屏上排在正文右侧的页边；窄屏上点序号弹出来。</span>，不打断主线。</p>
```

Define a term with `dfn[data-def]` on its first use. Later references use plain `dfn`. Place a short, inline-only sidenote immediately after its target, without whitespace. Do not add sidenotes to `h1` or `h2`. Wide screens use the right margin when possible.

### 5.2 Links and numbering

```html
<figure id="fig-halving">
  <svg viewBox="0 0 320 60" role="img" aria-label="区间每次缩小一半">
    <rect class="f-accent-soft s-accent" x="10" y="15" width="300" height="30" rx="6"/>
    <rect class="f-accent" x="10" y="15" width="150" height="30" rx="6"/>
  </svg>
  <figcaption>每比较一次，候选区间缩小一半。</figcaption>
</figure>
<p>如<a href="#fig-halving"></a>所示，区间不断减半。时间复杂度的定义见<a href="03-time-complexity.html"></a>。</p>
```

Leave the link text empty for an automatic reference to a registered lesson, numbered section, figure, table, worked example or displayed equation. Use `outline` to discover stable IDs. Provide text for all other links. Use complete HTTPS URLs for external links.

### 5.3 Callouts

```html
<div class="callout pitfall">
  <p>循环条件写成 <code>lo &lt; hi</code> 会漏掉最后一个元素。</p>
</div>

<div class="callout insight" data-title="为什么这么快">
  <p>每一步都把问题规模减半，一百万个元素也只需要二十步左右。</p>
</div>

<details class="callout question">
  <summary>想一想：如果数组没有排序呢？</summary>
  <p>那么“比中间大就去右半边”这个推理不再成立，只能逐个检查。</p>
</details>
```

Use one callout type per element. Set `data-title` for a custom title or place a `summary` first in a collapsible callout.

| Type | Default label | Use |
| --- | --- | --- |
| `note` | 补充 | Context or source |
| `insight` | 直觉 | Intuition |
| `memory` | 记忆法 | Mnemonic |
| `question` | 想一想 | Prediction |
| `pitfall` | 易错 | Common misconception |
| `danger` | 警告 | Consequences of a serious mistake |
| `exam` | 考点 | Exam or interview practice |

### 5.4 Disclosure

```html
<details>
  <summary>为什么不用 (lo + hi) / 2？</summary>
  <p>在整数有上限的语言里，<code>lo + hi</code> 可能溢出。</p>
</details>
```

Make `summary` the first child of `details`. Give related disclosures the same `name` to keep only one open.

### 5.5 Code

```html
<pre data-lang="python" data-file="binary_search.py" data-mark="4"><code>def binary_search(items, target):
    lo, hi = 0, len(items) - 1
    while lo &lt;= hi:
        mid = (lo + hi) // 2
        if items[mid] == target:
            return mid
        if items[mid] &lt; target:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1</code></pre>
<ol class="code-notes">
  <li data-line="3">用 <code>&lt;=</code>：区间只剩一个元素时仍要检查它。</li>
  <li data-line="7-8">目标更大，去右半边；<code>mid</code> 已经排除，所以加一。</li>
</ol>
```

Place exactly one `code` element inside `pre`. Start the first line immediately after the opening tag. Specify `data-lang` or use `text` for plain code. Reserve `data-file` for complete runnable files. The builder checks Python, JavaScript and JSON syntax.

`data-lines` enables line numbers. Supply a positive starting number if needed. `data-mark="4,6-8"` highlights the displayed line numbers. Follow the block with `ol.code-notes`. Each `li[data-line]` references one line or a contiguous range.

### 5.6 Math

```html
<p>行内公式：归并排序的时间复杂度是 <span class="math">O(n \log n)</span>。</p>
<div class="math" id="eq-master">T(n) = 2\,T\!\left(\frac{n}{2}\right) + O(n)</div>
<p>把<a href="#eq-master"></a>逐层展开，就得到上面的结论。</p>
```

Use `span.math` inline and `div.math` for display math. Assign an ID to number an equation. Use `\lt` and `\gt` in LaTeX. The validator and reader use the same bundled KaTeX version.

### 5.7 Tables

```html
<table>
  <caption>两种查找方式的比较</caption>
  <thead>
    <tr><th>方法</th><th>前提</th><th class="num">一百万个元素最多比较</th></tr>
  </thead>
  <tbody>
    <tr><td>顺序查找</td><td>无</td><td class="num">1 000 000 次</td></tr>
    <tr><td>二分查找</td><td>有序</td><td class="num">20 次</td></tr>
  </tbody>
</table>
```

Keep tables semantic. A `caption` receives an automatic number and `class="num"` right-aligns numeric cells. The reader adds horizontal scrolling when needed.

### 5.8 Figures

```html
<figure>
  <svg viewBox="0 0 360 120" role="img" aria-label="三个步骤依次相连">
    <g data-node>
      <rect class="f-card s-line" x="10" y="35" width="90" height="50" rx="8"/>
      <text class="t-title" x="55" y="65" text-anchor="middle">输入</text>
    </g>
    <g data-node>
      <rect class="f-accent-soft s-accent" x="135" y="35" width="90" height="50" rx="8"/>
      <text class="t-title" x="180" y="65" text-anchor="middle">处理</text>
    </g>
    <g data-node>
      <rect class="f-mark-soft s-mark" x="260" y="35" width="90" height="50" rx="8"/>
      <text class="t-title" x="305" y="65" text-anchor="middle">输出</text>
    </g>
    <path class="s-muted w2" d="M100 60H135M225 60H260"/>
    <text class="t-small" x="180" y="108" text-anchor="middle">每一步都必须明确</text>
  </svg>
  <figcaption>算法把输入一步步变成输出。</figcaption>
</figure>
```

Use `figure` for inline SVG, local images and audio or video. Add a `figcaption` for numbering. Group related figures in `div.figures`. Give images meaningful alternative text and set `controls` on media. Keep local assets small because `pack` embeds them.

For charts and state machines, start with [the drawing guide](visual-guide.md). Hand-authored SVG requires a valid `viewBox`, positive dimensions, `role="img"` and a descriptive `aria-label`. Decorative graphics use `aria-hidden="true"`. Use a width up to 660 units. For responsive variants add `data-drawing` to the figure and place the wide SVG before the compact SVG, with `data-drawing="wide"` and `data-drawing="compact"` respectively.

Use `t-title` for headings, `t-small` for secondary labels, `t-mono` for code, `data-halo` for labels over lines and `data-math` for variables. Reserve 14–16 units of horizontal padding. SVG text is baseline-positioned. Use `dominant-baseline="central"` or offset the baseline by about 0.35 em. Wrap exactly one rectangle and its text in a non-nested `g[data-node]` for bounds checks. Only inline SVG participates in theme changes and label inspection.

Palette: `ink`, `text`, `muted`, `line`, `accent`, `accent-soft`, `mark`, `mark-soft`, `card`, `soft`. Use `f-<name>` for fill and `s-<name>` for stroke. Line styles include `w1`, `w2` and `dash`.

### 5.9 Steps, flows, timelines, arrays and trees

```html
<ol class="steps">
  <li><h4>取中点</h4><p>看区间正中间的元素。</p></li>
  <li><h4>比较</h4><p>与目标比较，决定去左半边还是右半边。</p></li>
</ol>

<ol class="flow">
  <li>读题</li>
  <li>拆解<small>分成小问题</small></li>
  <li>验证</li>
</ol>

<ol class="timeline">
  <li><time>1946</time> 莫奇利在讲座中第一次公开描述二分查找。</li>
  <li><time>1962</time> 第一个没有错误的实现发表。</li>
</ol>

<div class="cells">
  <span class="on" data-label="lo">2</span><span class="on">5</span><span class="hit" data-label="mid">8</span><span class="on">12</span><span class="off">16</span>
</div>

<ul class="tree">
  <li>fib(4)
    <ul>
      <li>fib(3)<ul><li>fib(2)</li><li>fib(1)</li></ul></li>
      <li>fib(2)</li>
    </ul>
  </li>
</ul>
```

Use `steps` for procedures, `flow` for short transitions and `timeline` with `time` for events. In `cells`, mark current candidates `on`, excluded cells `off` and the focus `hit`. Use `data-label` for an index or pointer. Nest unordered lists to form a tree.

### 5.10 Comparisons and definitions

```html
<div class="cards">
  <div><h4>顺序查找</h4><p>从头到尾逐个比较，不要求数据有序。</p></div>
  <div><h4>二分查找</h4><p>每次排除一半，要求数据有序。</p></div>
</div>

<dl>
  <dt>输入</dt><dd>问题给出的已知信息。</dd>
  <dt>输出</dt><dd>希望得到的答案。</dd>
</dl>
```

Use `cards` for two to four parallel concepts. Use a definition list for term–description pairs.

### 5.11 Worked examples

```html
<div class="example">
  <p>在按从小到大排好的 <code>[2, 5, 8, 12, 16, 23, 38]</code> 里找 23。每次只翻中间一张，翻出 12 后，下一张应该翻谁？为什么？</p>
  <details class="answer">
    <summary>解答</summary>
    <p>先把手指放在 12 上。左边三张都比 12 小，连同 12 本身都不可能是 23。右边剩下 16、23、38，正中间是 23。两次翻牌就找到了。</p>
    <p>如果第二次还翻出 12，检查你圈的左边界。它应当是 16 的位置，因为 12 刚刚已经被排除了。</p>
  </details>
</div>
```

Examples are numbered automatically. Optionally add `data-title`. Place the complete problem before one direct `details.answer`. Put its reasoning in the body after `summary`. Optional hints may use a separate `details` before the answer. Avoid putting givens only in a title or an earlier solution.

For a prediction exercise, add `data-print-page` to `details.answer` to start its solution on a new printed page. Keep the first frame, caption, text fallback and accessible name within the same givens. Use a different input for the preceding demonstration if it would expose hidden values.

### 5.12 Quizzes

```html
<div class="quiz" data-answer="b">
  <p>二分查找每比较一次，大约排除多少候选？</p>
  <ol>
    <li>一个</li>
    <li>一半</li>
    <li>全部</li>
  </ol>
  <p class="hint">想想比较之后，区间的哪一部分不必再看。</p>
  <div class="explain"><p>目标只可能在中点的一侧，另一侧整体排除。</p></div>
</div>

<div class="quiz" data-answer="a,c">
  <p>下面哪些数据可以直接使用二分查找？</p>
  <ol>
    <li>按学号排好序的名单，按学号找人</li>
    <li>未排序的电话号码，按号码查找</li>
    <li>按拼音排序的词典，按同样的顺序查拼音</li>
  </ol>
  <div class="explain"><p>学号和拼音都能用来排除一整侧。中间的电话号码比目标大，目标仍可能在它右边，因为号码没有排序。</p></div>
</div>

<div class="quiz" data-answer="20|二十">
  <p>在一百万个不同的升序元素里用二分查找，偶数个时取靠左的中点。每轮检查一个元素，直到找到或区间为空。最多检查多少个元素？填整数。</p>
  <div class="explain"><p>每轮留下较大的一侧时，剩余个数减半并向下取整。19 轮后最多还剩一个，因为 <span class="math">2^{19} \le 10^6 \lt 2^{20}</span>。找最大值时总能走到较大或等长的右侧，要再查一次。</p></div>
</div>

<div class="quiz">
  <p>用自己的话解释：为什么二分查找要求数据有序？</p>
  <div class="explain"><p>只有在有序时，“比中间小”才能推出“目标一定在左半边”。</p></div>
</div>
```

Start with a question. A direct `ol` child defines the options. Wrap numbered lists in a `div` when they belong to the prompt. Use one letter for single choice, sorted letters separated by commas for multiple choice, or `|`-separated alternatives for fill-in questions without options. Self-assessment omits both options and `data-answer` and requires an `.explain` block.

Place an optional `.hint` before the explanation. Hints appear after the first wrong answer. Give duplicate prompts distinct IDs so saved answers remain separate.

#### Paired practice

When the same principle leads to a different decision, link two independently solvable objective quizzes. Put these four attributes on the **first** `div.quiz` only. Use the reader's language. Example for a change of stopping rule in a course on search:

```text
data-transfer="02-search.html#first-copy"
data-revisit="01-order.html#discard"
data-decision="Which positions are still possible?"
data-contrast="For any match, equality ends the search. For the first match, keep this index as a candidate and use the ordering to check the earlier positions."
```

- Use explicit `filename.html#id` links even within a lesson. Each quiz needs its own stable ID, a graded answer and an accessible prompt. Put it directly inside `main` or a top-level section. Keep the question and choices visible outside feedback and conditional widgets. No quiz may appear twice or start a chain. The second must come later in reading order.
- Revisit a visible numbered section in the first lesson of the pair or an earlier one. It must teach the missing step. Give it a meaningful heading. The heading and decision (1–64 Unicode characters) will appear after one attempt. Keep both free of clues to the other answer.
- Write 1–360 characters of plain text for the contrast. State the shared test, the condition that changes, what now fails and how to decide. After both current questions have a recorded submission, readers can reveal the author's comparison and the text of their answers. Diagrams and external givens still require the original question. The comparison counts as help on both questions for that local day. There is no mastery grade.
- Inspect the routes in `audit`, verify each task in `review` before opening its key, and actually try the pair in both orders. Validate a wrong answer, a return from the teaching section and a correct retry. Pair labels and feedback travel inside the HTML. Treat it as self-study material.

#### Delayed practice

Consider one additional question when applying the idea to a new setting is a learning goal. Use a new context where the old shortcut fails. A reader must be able to solve this item without either lesson, the label or the linked explanation. Start by computing the answer with **no options**. Choose one plausible error per distractor. Include a reason that remains valid even after a wrong first choice. Save the detailed derivation and a check against the tempting error for the explanation.

Place this optional sibling directly in `main` or a top-level section of the **first** lesson. In this example the source quiz has `id="any-match"` and its variant asks for the first match.

```html
<div class="recall" hidden data-for="any-match" data-answer="b" data-reason="a">
  <p>Prices never fall as shelf numbers increase from 1 to 8. Shelf 3 costs $5, shelf 6 costs $7. Which shelves could be the last affordable one with $5?</p>
  <ol><li>Only 3</li><li>3 through 5</li><li>3 through 6</li></ol>
  <ol>
    <li>The first rise above $5 may occur at any shelf from 4 to 6.</li>
    <li>Each successive shelf must cost strictly more than the previous one.</li>
    <li>The last observed price above budget is still a candidate.</li>
  </ol>
  <p class="explain">Shelf 3 qualifies. Shelf 6 and all later shelves are too expensive. On shelves 4 and 5 try the prices (6,6), (5,6) or (5,5). These give last affordable shelves 3, 4 and 5. A price can stay the same, so finding $5 once does not settle the question.</p>
  <p class="evidence">Consecutive values can be equal.</p>
  <ul class="checks">
    <li>Slide the first price above $5 from shelf 4 to 5 to 6. The last affordable shelf moves from 3 to 4 to 5.</li>
    <li>Set shelves 3 through 6 to $5, $5, $5, $7. The prices never fall, yet the first two steps are flat.</li>
    <li>Try paying for shelf 6. Its $7 price leaves you $2 short. Observing the price does not make it affordable.</li>
  </ul>
</div>
```

Use exactly these elements and attributes with plain text inside `p` and `li`. No nested markup or comments. Each list has 2–6 distinct choices of at most 240 characters. Use one lowercase letter per key in list order. Keep the question within 480 characters and feedback within 720. The reader adds its own undecided option. The compiler normalizes whitespace and Unicode NFC. Avoid references to option letters, wording copied across tiers, answer-length cues and alternatives that differ only in typography.

The reader offers the exercise from the contents after both paired submissions. A later local date than the latest paired submissions and tracked help qualifies. Same-day work is a preview. The learner locks the outcome before seeing reasons. A return after a preview or an error uses the **same** problem. Both selections must be correct on a delayed try to retire it. No points enter the lesson total. Never describe a published task as an unseen test.

#### Let readers test their own reasoning

The last two elements in the example, `p.evidence` and `ul.checks`, are optional as a pair. Include them for a difficult decision that readers can solve without either list. The example assumes a direct paragraph in `01-order.html#discard` that explains nondecreasing order and includes “Consecutive values can be equal.”

- Quote 1–240 code points from one eligible text run in a direct `p` of the section named by `data-revisit`. The phrase must occur exactly once among eligible runs after whitespace normalization and NFC. The paragraph and nested `strong`, `em`, `mark`, `code`, `kbd` and `dfn` may carry only `id`, `lang` and `data-def`. Other nodes, including links and formulas, split the runs. This check verifies the text. Read it in context to assess its relevance.
- Match each `li` to a **reason**, in order. Give a distinct plain-text check of 1–240 code points. Use a counterexample to locate a false inference or trace a correct rule on a second case. The undecided route uses the valid rule's check. Never assume a reason selection diagnoses a particular belief. Reserve `evidence` and `checks` for this declaration.
- Readers can save an initial explanation or skip before seeing the lists. Their words stay separate from grades and model requests. After both decisions they can verify the observation, read the general solution and quotation, revisit the section and record a revision. Corrections and quotations can change without changing scores. Run the independent review again when editing these fields.

### 5.13 Step-by-step demonstrations

```html
<div class="stepper" data-title="在有序数组里找 23">
  <figure>
    <div class="cells">
      <span class="on" data-label="lo">2</span><span class="on">5</span><span class="on">8</span><span class="hit" data-label="mid">12</span><span class="on">16</span><span class="on">23</span><span class="on" data-label="hi">38</span>
    </div>
    <figcaption>中点是 12，比 23 小：目标只可能在右半边。</figcaption>
  </figure>
  <figure>
    <div class="cells">
      <span class="off">2</span><span class="off">5</span><span class="off">8</span><span class="off">12</span><span class="on" data-label="lo">16</span><span class="hit" data-label="mid">23</span><span class="on" data-label="hi">38</span>
    </div>
    <figcaption>新的中点正好是 23，找到了。</figcaption>
  </figure>
</div>
```

Each figure represents a step, and its caption explains the transition. Provide at least two steps. Print layouts show every step.

### 5.14 Tabs

```html
<div class="tabs">
  <div data-tab="Python">
    <pre data-lang="python"><code>print(max([3, 7, 2]))</code></pre>
  </div>
  <div data-tab="JavaScript">
    <pre data-lang="javascript"><code>console.log(Math.max(3, 7, 2));</code></pre>
  </div>
</div>
```

Provide two or more uniquely named `div[data-tab]` children. The reader remembers the last selected label across matching tab groups.

### 5.15 Tasks and quotations

```html
<ul class="tasks">
  <li>不看讲义，自己写出二分查找</li>
  <li>用长度为 0、1、2 的数组测试它</li>
</ul>

<blockquote>
  <p>程序必须首先让人读懂，其次才是让机器执行。</p>
  <cite>《计算机程序的构造和解释》</cite>
</blockquote>
```

Task text must be unique within a lesson. The reader persists completion locally. Use `cite` to identify the source of a quotation.

## 6. Compatibility

- Preserve published filenames, section IDs and explicit paragraph IDs. If a lesson must move, add `annotationAliases: { "01-old.html": "01-new.html" }` to the manifest. Keep valid links and stable annotation targets.
- Use lowercase IDs starting with a letter, containing only letters, digits and hyphens. Reserve `zx-` for the reader.
- Escape literal `<` and `&` as `&lt;` and `&amp;`. Close non-void elements explicitly and keep block elements outside paragraphs.
- Use the supplied HTML components. Lesson bodies do not parse Markdown. No custom scripts, CSS, event attributes, iframes or remote media.
- The bundled body font covers the standard 8,105 Chinese characters plus supplemental glyphs. Review font fallback warnings.

## 7. Read the lesson as a beginner

Use `audit` as a private reading map. It lists section and subtopic locations, marked terms defined later, exam callouts, figures, routes, quiz feedback gaps and disclosures. These are places to read, never a score. Unmarked terms and missing reasoning require a real read-through.

For a large course, keep the following working notes privately. One row per difficult decision is enough. Use evidence from real sources. The example below is fictitious.

| Evidence and reader difficulty | First move and its reason | Where to learn, try and recover |
| --- | --- | --- |
| Practice `P4` asks for a record by name. The list is sorted by employee number. | Write the lookup field next to the ordering field. A smaller number says nothing about the name. | Demonstrate a three-record counterexample at `#order`. Retry with an alphabetical list at `#lookup`. Link the wrong turn back to the exact comparison. |

Read from the start and from the practice link. Ask a separate reader to cover the next line and derive it using only what was visible earlier. If they need outside knowledge, add the missing step where it is needed. Inspect every important route including the last lesson and optional branches. Keep the student's answer and feedback apart. A quiz hint appears only after a wrong answer. The first miss enters review immediately. Returning learners can try again before revealing the solution. A correct response after a hint stays in review until an independent retry succeeds.

## 8. Independent review

For each high-risk step, keep a private first-view capture, its visible premises and a fresh reader's justified attempt before showing any solution. Ask them to read diagrams without the caption first. Check the actual reveal and a changed condition from the lesson and revision entry points. Inspect search, keyboard focus, alternative text, narrow layouts and print for missing facts or early answers. Report any missing independent check.

Run these commands from the course root. Use the same lesson filters throughout a batch. Keep packets and the private map outside the course and away from the solver until needed.

```sh
node template/tools/zx.js audit
node template/tools/zx.js review --examples --derive > ../derivations.json
# Record open solutions before releasing options.
node template/tools/zx.js review --examples --first > ../outcomes.json
# Freeze the first choices before releasing the reasons.
node template/tools/zx.js review --examples > ../questions.json
# Record independent attempts before running the next command.
node template/tools/zx.js review --examples --key > ../solutions.json
node template/tools/zx.js audit --against ../before.json
```

1. Use the Q numbers from `audit` to locate the source for `review --examples`. Give a fresh solver the questions and the minimum referenced facts. Check `needsContext`, especially `section` for shared givens. Supply neutral copies of figures, table headings, units and prerequisites. Keep keys, filenames, titles and editorial notes private. Inspect for answers embedded in prose.
2. A `div.example` with a prompt followed by a single direct `details.answer` can join quizzes in the packet. Disclosures including summaries, text after the answer and nested solutions are withheld. `manualExamples` counts examples without a usable split. `manualQuizzes` flags quizzes withheld due to hidden context, nesting or an empty extraction. Use the map to review these and any trailing content. Inspect these, standalone proof disclosures, unmarked exercises and any omitted content separately. Plain `review` includes quizzes and delayed questions. The latter carry `kind: "recall"`. For these items, start with `--derive`, which contains only delayed prompts, numbers, kind and context flags. Check that the givens determine a result before showing options. Then send just their entries from the `--first` packet. Keep related practice items apart until both selections are frozen. Check the edition and numbering across all four packets. Confirm that one and only one reason works. Record a counterexample to every alternative. The keyed entry uses the source quiz ID with a separate `reason` key. Check optional `evidence` against `evidenceSource`. Verify every entry in `checks` against the reason at that position, especially after reordering.
3. Require a justification for each clause of each choice. Accept the possibility of no valid option or several defensible answers. Then compare editions, numbering, text, reasoning, hints and keys. Recheck the full solution including images in the source. A change to the selected source invalidates the packet. Check external evidence and media separately. Retest the failure and a nearby case.
4. Compare against a full pre-edit `audit --json`. Lost course identity, files, anchors, quiz keys or delayed questions return exit code 1. Inspect `reread` for changed lessons and `regrade` for changed answers or options under an existing key. Preserve an implicit key as an explicit ID when rewording the same problem. Give a different task a new ID. The check cannot prove that arbitrary paragraph annotations still match or that a destination still teaches the right thing.

## 9. Acceptance

Run a full `build`. Resolve all errors. Use `look`, inspect the figures and any answer routes in the reader, and check the saved course identity. Confirm wide and compact figures show the same claims. In hand-drawn diagrams mark shared facts with `data-fact` and directed connections with `data-arrow` as described in the [drawing guide](visual-guide.md). Replay intermediate states and check what the arrows actually connect. For standalone delivery, open the exported file offline and exercise links, formulas, quizzes and interactions. Report any areas that remain unverified.

## Publication and upgrades

- Run `build` after edits. The directory reader depends on the generated `course/data.js`. Keep the course ID, lesson files and quiz IDs stable. Correcting a key, changing a choice, moving a diagram marker or changing a local quiz image can invalidate a result. Use `data-grade-version="2"` on the quiz and increment it if a changed premise lies outside its markup. Check `audit --against` before publishing. An old unversioned score is retained as historical evidence. A delayed question depends on the identities and grading versions of both endpoints and its own text, ordered choices and two keys. Changing only its feedback preserves the result.
- In an interactive visual, set `document.body.dataset.zxEvidence` to a short plain-text description of the **current observation** on each transition. Keep it within 600 UTF-16 units. Do not include unopened values, later reasoning or personal data. Clear it when there is no meaningful observation. Check the caption, keyboard path, text alternative and first frame before showing a solution.
- Run `node template/tools/zx.js pack` for a standalone file or `node template/tools/zx.js export --format zip` for a complete editable directory. Review the actual lesson source and attachments. Use only trusted input. Put linked assets under `images/`, `media/` or `files/`. A ZIP includes the lesson HTML as written, including comments. It does not follow symlinks or include unrelated workspace files. ZIP32 allows at most 65,534 entries here and requires each file and the total archive to stay below 4 GiB.
- To publish editable diagram sources, add an explicit `data-source="visuals/name.json"` to the figure and keep its reviewed inputs in the allowed directories. Rebuild interactive figures before publishing. Use `data-source="inline"` for a hand-drawn static figure. Otherwise the inline rendering travels without a separate specification. Never put private notes or secrets in published sources.
- Extract the archive in a fresh directory and test entry, reference jumps, a quiz and a rebuild before delivery. A new course inherits the bundled tools. Keep credentials outside the course. [Study cards and optional AI](TUTOR.md) describes the explicit opt-in workflow.

The current backup can restore legacy reading records. Import legacy annotation JSON separately through the notebook. Restoring a full backup replaces local reading history, reasoning notes and study cards and merges only new annotations and revisions. Save a separate copy of current data first. A companion origin or new browser profile may have separate storage.
