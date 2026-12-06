'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');

globalThis.window = { ZHIXU_COURSE: { id: 'note-tests', units: [] }, ZHIXU_DATA: {} };
globalThis.ZHIXU = { read: () => null, write: () => true };

test('撤销回底稿也会等完较早的异步保存，再用新版本令牌写回底稿', async () => {
  const { createNoteSave } = await import('../src/js/note-save.js');
  const state = createNoteSave(() => undefined);
  const target = { type: 'annotation', id: 'a' };
  const writes = [];
  let complete;
  state.select('annotation:a', target, { base: 'rev0', markdown: '原稿' }, (where, base, text) => {
    writes.push({ where, base, text });
    return new Promise((resolve) => {
      complete = resolve;
    });
  });
  state.edit('新稿', false);
  const first = state.save();
  state.edit('原稿', false);
  assert.equal(state.dirty(), true);
  assert.strictEqual(state.save(), first, '守卫等待已开始的写入');
  complete({ status: 'saved', base: 'rev1' });
  await first;
  assert.equal(state.dirty(), true);
  const second = state.save();
  complete({ status: 'saved', base: 'rev2' });
  await second;
  assert.equal(state.dirty(), false);
  assert.deepEqual(writes, [
    { where: target, base: 'rev0', text: '新稿' },
    { where: target, base: 'rev1', text: '原稿' }
  ]);
});

test('跨讲合并导出把未闭合的数学围栏放回源码块，原有缩进照写', async () => {
  const { noteMarkdownDocument } = await import('../src/js/note-drafts.js');
  const markdown = noteMarkdownDocument('笔记', [
    { label: '旧讲', markdown: '$$$\nx^2' },
    { label: '新讲', markdown: '    保持缩进' }
  ]);
  assert.match(markdown, /~~~markdown\n\$\$\$\nx\^2\n~~~\n\n## 新讲\n\n    保持缩进/);
});

test('C5 隔离正文：ATX/Setext 标题降级封顶 H6，引用链接与脚注跨条目消歧，围栏与行内代码不动', async () => {
  const { isolateMarkdownBody } = await import('../src/js/note-drafts.js');
  const sample = [
    '# 一级标题',
    '',
    '##### 五级标题',
    '',
    'Setext 标题',
    '===',
    '',
    '正文见 [参考][ref] 与 `代码中的 [ref] 和 [^1]` 以及脚注[^1]。',
    '',
    '```md',
    '# 围栏里的标题不动',
    '[ref]: https://inside-code.invalid',
    '```',
    '',
    '[ref]: https://example.invalid/a',
    '[^1]: 脚注说明'
  ].join('\n');
  const out = isolateMarkdownBody(sample, 3, 'n1');
  assert.match(out, /^#### 一级标题$/m);
  assert.match(out, /^###### 五级标题$/m);
  assert.match(out, /^#### Setext 标题$/m);
  assert.match(out, /\[参考\]\[ref-n1\]/);
  assert.match(out, /`代码中的 \[ref\] 和 \[\^1\]`/);
  assert.match(out, /\[\^1-n1\]/);
  assert.match(out, /^\[ref-n1\]: https:\/\/example\.invalid\/a$/m);
  assert.match(out, /^\[\^1-n1\]: 脚注说明$/m);
  assert.match(out, /^# 围栏里的标题不动$/m);
  assert.match(out, /^\[ref\]: https:\/\/inside-code\.invalid$/m);

  // Single-line display math $$x^2$$ must NOT trigger unclosed-fence wrapping; [ref]:\n--- must NOT become Setext H2.
  const mathAndRef = [
    '$$x^2 + 1$$',
    '$$a + b$$ and $y$ 见 [四空格][ml4]。',
    '$$c^2$$.',
    '',
    '# 正常标题',
    '',
    '见 [多行][ml]。',
    '',
    '[ml]:',
    '  https://example.invalid/ml',
    '---',
    '',
    '[ml4]:',
    '    https://example.invalid/ml4'
  ].join('\n');
  const mathOut = isolateMarkdownBody(mathAndRef, 2, 'm1');
  assert.doesNotMatch(mathOut, /^~~~markdown/m);
  assert.match(mathOut, /^\$\$x\^2 \+ 1\$\$$/m);
  assert.match(mathOut, /^### 正常标题$/m);
  assert.match(mathOut, /\[多行\]\[ml-m1\]/);
  assert.match(mathOut, /^\[ml-m1\]:$/m);
  assert.doesNotMatch(mathOut, /^#### https:\/\/example\.invalid\/ml/m);
  assert.match(mathOut, /\[四空格\]\[ml4-m1\]/);
  assert.match(mathOut, /^\[ml4-m1\]:$/m);
  assert.match(isolateMarkdownBody('$$x \\$$', 2, 'm2'), /^~~~markdown/m);
  assert.match(isolateMarkdownBody('$$x^2$$ and $$y^2\n# Heading', 2, 'm3'), /^~~~markdown/m);
});

test('同文异位置的恢复草稿仍属原批注目标', async () => {
  const { createNoteSave } = await import('../src/js/note-save.js');
  const { keepNoteDraft, dropNoteDraft } = await import('../src/js/note-drafts.js');
  const old = { type: 'annotation', id: 'b', file: 'a.html', anchor: { block: 'first' } };
  const moved = { ...old, anchor: { block: 'second' } };
  const key = 'annotation:b';
  const states = [];
  const editor = createNoteSave((state) => states.push(state));
  keepNoteDraft({ key, target: old, base: 'rev0', markdown: '相同的笔记' });
  editor.select(key, moved, { base: 'rev1', markdown: '相同的笔记' }, () => assert.fail('打开时不写入'));
  assert.equal(states.at(-1), 'conflict');
  assert.equal(editor.dirty(), true);
  assert.strictEqual(editor.get().target, old);
  dropNoteDraft(key);
});

test('C4 备份格式：纯批注写出 format 1，含个人改写写出 format 2 且兼容回读 format 1 与 format 2', async () => {
  const { annotationBackup, parseAnnotationBackup, planRevisionImport } = await import('../src/js/annotation-store.js');
  const anchor = {
    section: 'intro',
    kind: 'p',
    block: 'p1',
    quote: '原句。',
    before: '',
    after: '',
    duplicated: false,
    uniqueContext: true,
    index: 0,
    revision: '10xabc'
  };
  const ann = { id: 'a'.repeat(32), file: '01.html', anchor, markdown: '批注', rev: 'r1' };
  const rev = {
    id: 'b'.repeat(32),
    file: '01.html',
    anchor,
    markdown: '改写',
    baseSourceHash: 'v1:8x12ax34b',
    hashVersion: 1,
    rev: 'r2'
  };
  const v1 = annotationBackup([ann], []);
  assert.equal(v1.format, 1);
  assert.equal('revisions' in v1, false);
  const parsedV1 = parseAnnotationBackup(JSON.stringify(v1));
  assert.equal(parsedV1.format, 1);
  assert.equal(parsedV1.annotations.length, 1);
  assert.deepEqual(parsedV1.revisions, []);

  const v2 = annotationBackup([ann], [rev]);
  assert.equal(v2.format, 2);
  assert.equal(v2.revisions.length, 1);
  assert.equal(v2.revisions[0].baseSourceHash, 'v1:8x12ax34b');
  const parsedV2 = parseAnnotationBackup(JSON.stringify(v2));
  assert.equal(parsedV2.format, 2);
  assert.equal(parsedV2.revisions[0].markdown, '改写');

  const downgrade = annotationBackup([ann], [rev], { pureV1: true });
  assert.equal(downgrade.format, 1);
  assert.equal('revisions' in downgrade, false);

  // Legacy revision without baseSourceHash stays without hash (never auto-blessed).
  const legacyV2 = {
    app: 'zhixu-annotations',
    format: 2,
    course: 'note-tests',
    annotations: [],
    revisions: [{ id: 'c'.repeat(32), file: '01.html', anchor, markdown: '旧改写' }]
  };
  const parsedLegacy = parseAnnotationBackup(JSON.stringify(legacyV2));
  assert.equal(parsedLegacy.revisions[0].baseSourceHash, undefined);

  // Reject bad hash, section-level revision, or unknown format.
  assert.throws(
    () =>
      parseAnnotationBackup(JSON.stringify({ ...v2, revisions: [{ ...v2.revisions[0], baseSourceHash: 'bad-hash' }] })),
    /语义指纹/
  );
  assert.throws(
    () =>
      parseAnnotationBackup(
        JSON.stringify({ ...v2, revisions: [{ ...v2.revisions[0], anchor: { ...anchor, kind: 'section' } }] })
      ),
    /位置不完整/
  );
  assert.throws(() => parseAnnotationBackup(JSON.stringify({ ...v2, format: 9 })), /不支持/);

  const plan = planRevisionImport(parsedV2.revisions, [rev]);
  assert.equal(plan[0].status, 'same');
});

test('M-01 / M-03 源码快捷键：标题升降级方向与 Typora 一致，内链校验放行课程锚点', async () => {
  globalThis.document = { documentElement: { style: {} } };
  globalThis.matchMedia = () => ({ matches: false, addEventListener: () => {} });
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  const { computeSourceEdit, isAllowedNoteLink } = await import('../src/js/note-commands.js');
  const run = (line, cmd) => {
    const e = computeSourceEdit(line, 0, 0, cmd);
    return line.slice(0, e.from) + e.replacement + line.slice(e.to);
  };
  assert.equal(run('正文', 'heading-up'), '###### 正文');
  assert.equal(run('## 二级', 'heading-up'), '# 二级');
  assert.equal(run('# 一级', 'heading-up'), '# 一级');
  assert.equal(run('## 二级', 'heading-down'), '### 二级');
  assert.equal(run('###### 六级', 'heading-down'), '六级');
  assert.equal(run('正文', 'heading-down'), '正文');

  assert.equal(computeSourceEdit('词', 0, 1, 'strike').replacement, '~~词~~');
  assert.equal(computeSourceEdit('x^2', 0, 3, 'inline-math').replacement, '$x^2$');
  assert.equal(computeSourceEdit('**粗**与[链](#a)', 0, 13, 'clear-format').replacement, '粗与链');

  assert.equal(isAllowedNoteLink('https://example.com/a'), true);
  assert.equal(isAllowedNoteLink('mailto:a@b.com'), true);
  assert.equal(isAllowedNoteLink('#fig-1'), true);
  assert.equal(isAllowedNoteLink('02-binary-search.html#sec-a'), true);
  assert.equal(isAllowedNoteLink('javascript:alert(1)'), false);
  assert.equal(isAllowedNoteLink('../secret.html'), false);
  assert.equal(isAllowedNoteLink('https://a.com/ b'), false);
});

test('M-02 Mermaid 预检：放行 if x < a 与安全 YAML title，拒绝危险指令与 HTML/XSS', async () => {
  const { isSafeMermaidSource, isMermaidLanguage } = await import('../src/editor/diagrams.mjs');
  assert.equal(isMermaidLanguage('mermaid'), true);
  assert.equal(isMermaidLanguage('mmd'), true);
  assert.equal(isMermaidLanguage('MMD'), true);
  assert.equal(isMermaidLanguage('js'), false);

  assert.equal(isSafeMermaidSource('flowchart LR\n  A["if x < a"] --> B["y < z"]'), true);
  assert.equal(isSafeMermaidSource('flowchart LR\n  A -->|if x < a + 1| B["only = 1, once = true"]'), true);
  assert.equal(isSafeMermaidSource('flowchart LR\n  A["if x < a + 1"] --> B'), true);
  assert.equal(isSafeMermaidSource('---\ntitle: 二分查找\n---\nflowchart TD\n  A --> B'), true);
  assert.equal(isSafeMermaidSource('---\nconfig:\n  securityLevel: loose\n---\nflowchart TD\n  A --> B'), false);
  assert.equal(isSafeMermaidSource('%%{init: {"securityLevel":"loose"}}%%\nflowchart LR\n  A-->B'), false);
  assert.equal(isSafeMermaidSource('flowchart LR\n  A["<script>alert(1)</script>"] --> B'), false);
  assert.equal(isSafeMermaidSource('flowchart LR\n  A["<img src=x onerror=alert(1)>"] --> B'), false);
  assert.equal(isSafeMermaidSource('flowchart LR\n  A["<foreignObject>x</foreignObject>"] --> B'), false);
  assert.equal(isSafeMermaidSource('flowchart LR\n  A["<a href=javascript:alert(1)>x</a>"] --> B'), false);
  assert.equal(isSafeMermaidSource('flowchart LR\n  A["<a title=1 xlink:href=https://evil.invalid>"] --> B'), false);
  assert.equal(isSafeMermaidSource('flowchart LR\n  A["<a foo=1 href=https://evil.invalid>"] --> B'), false);
  assert.equal(isSafeMermaidSource('flowchart LR\n  A["<a/href=https://evil.invalid>"] --> B'), false);
  assert.equal(isSafeMermaidSource('flowchart LR\n  A["<portal src=https://evil.invalid>"] --> B'), false);
  assert.equal(isSafeMermaidSource('flowchart LR\n  A["<use href=https://evil.invalid/x.svg#a/>"] --> B'), false);
  assert.equal(isSafeMermaidSource('flowchart LR\n  A["<div onclick=alert(1)>x</div>"] --> B'), false);
  assert.equal(isSafeMermaidSource('flowchart LR\n  A["<div onstart=alert(1)>x</div>"] --> B'), false);
});

test('C5 AST 与回退隔离一致：多行 Setext 合并为单标题，脚注按 Unicode 大小写折叠消歧', async () => {
  const { isolateMarkdownBody } = await import('../src/js/note-drafts.js');
  const { isolateMarkdownAst, markdownTree } = await import('../src/editor/markdown.mjs');
  const sample = [
    '跨两行的',
    '标题',
    '===',
    '',
    '读者脚注[^AB]、德语[^Straße]与希腊[^ϴ]。',
    '',
    '[^ab]: 本条脚注。',
    '[^STRASSE]: 德语脚注。',
    '[^Θ]: 希腊脚注。'
  ].join('\n');

  for (const fn of [isolateMarkdownBody, isolateMarkdownAst]) {
    const out = fn(sample, 2, 'e1');
    const ast = markdownTree(out);
    const headings = ast.children.filter((n) => n.type === 'heading');
    assert.equal(headings.length, 1);
    assert.equal(headings[0].depth, 3);
    assert.equal(headings[0].children[0].value, '跨两行的 标题');
    const para = ast.children.find((n) => n.type === 'paragraph');
    const refs = para.children.filter((n) => n.type === 'footnoteReference').map((n) => n.identifier);
    const defs = ast.children.filter((n) => n.type === 'footnoteDefinition').map((n) => n.identifier);
    assert.deepEqual(refs, defs);
    assert.equal(refs.length, 3);
    assert.ok(refs.every((id) => id.endsWith('-e1')));
  }
});

test('Typora 扩展往返保护与社区规则：下标/上标/高亮/警告框/反斜杠公式/安全 br/旧版 sequence 与 flow', async () => {
  const { markdownTree, protectTyporaSource, restoreTyporaSource, richTree } =
    await import('../src/editor/markdown.mjs');
  const { convertLegacyDiagram, findInlineExtensionSpans, isTyporaSubscript } =
    await import('../src/editor/typora-ext.mjs');

  // 保留 singleTilde，旧笔记 ~删除线~ 仍为 delete，词内与短公式下标映射为纯文本装饰
  const subSrc = '水是 H~2~O；单独的下标：~2~；旧~删除线~与~~双波浪~~。';
  const legacyAst = markdownTree(subSrc);
  const delNodes = legacyAst.children[0].children.filter((n) => n.type === 'delete');
  assert.equal(delNodes.length, 4, '不应全局关闭 singleTilde，旧 ~删除线~ 仍解析为 delete');
  assert.equal(isTyporaSubscript(subSrc, 4, 7, '2'), true);
  assert.equal(isTyporaSubscript(subSrc, 20, 25, '删除线'), false);
  assert.equal(isTyporaSubscript('x~a\\ b~', 1, 7, 'a\\ b'), true);
  assert.equal(isTyporaSubscript('~a b~', 0, 5, 'a b'), false);

  const subState = protectTyporaSource(subSrc);
  assert.match(subState.text, /H\\~2\\~O/);
  const afterSub = restoreTyporaSource(
    '水是 H\\~2\\~O；单独的下标：\\~2\\~；旧~~删除线~~与~~双波浪~~。 补记。\n',
    subState
  );
  assert.equal(afterSub, '水是 H~2~O；单独的下标：~2~；旧~删除线~与~~双波浪~~。 补记。\n');

  // 原本显式转义的 \~2\~ 必须保持转义，不被误还原
  const escapedState = protectTyporaSource('字面量 H\\~2\\~O 与下标 H~2~O。');
  assert.equal(
    restoreTyporaSource('字面量 H\\~2\\~O 与下标 H\\~2\\~O。', escapedState),
    '字面量 H\\~2\\~O 与下标 H~2~O。'
  );

  // \(...\) 映射为 $...$ 供 KaTeX 实时排版，序列化后精确还原；紧跟数字 \(x\)2 走字面量守卫
  const inlineSrc = String.raw`公式 \(x^2+1\) 与行内代码 ` + '`\\(keep\\)` 继续。';
  const inlineState = protectTyporaSource(inlineSrc);
  assert.equal(inlineState.text, '公式 $x^2+1$ 与行内代码 `\\(keep\\)` 继续。');
  const afterInline = restoreTyporaSource('公式 $x^2+1$ 与行内代码 `\\(keep\\)` 继续。 补记。\n', inlineState);
  assert.equal(afterInline, `${inlineSrc} 补记。\n`);
  const digitGuard = protectTyporaSource(String.raw`系数 \(x\)2 项`);
  assert.doesNotMatch(digitGuard.text, /\$x\$/);

  // 独立 \[...\] 映射为 $$...$$ 供 KaTeX 块级实时排版，序列化后精确还原
  const blockSrc = '\\[\n\\frac{1}{2}\n\\]';
  const blockState = protectTyporaSource(blockSrc);
  assert.equal(blockState.text, '$$\n\\frac{1}{2}\n$$');
  assert.equal(
    restoreTyporaSource('$$\n\\frac{1}{2}\n$$\n\n补记。\n', blockState),
    '\\[\n\\frac{1}{2}\n\\]\n\n补记。\n'
  );

  // 安全 <br/> 允许进入即时排版并原样还原，带属性或其它 HTML 仍拒绝
  assert.equal(richTree(markdownTree('第一行<br/>第二行')), true);
  assert.equal(richTree(markdownTree('第一行<br onclick="x"/>第二行')), false);
  const brState = protectTyporaSource('第一行<br/>第二行');
  assert.equal(brState.text, '第一行  \n第二行');
  assert.equal(restoreTyporaSource('第一行  \n第二行 补记。', brState), '第一行<br/>第二行 补记。');

  // GitHub Alerts [!NOTE] 不被 remark-stringify 转义为 \[!NOTE\]
  const alertState = protectTyporaSource('> [!NOTE]\n> 正文。');
  assert.equal(restoreTyporaSource('> \\[!NOTE\\]\n> 正文。', alertState), '> [!NOTE]\n> 正文。');

  // 行内 ^sup^ / ==mark==（含转义空格、奇数 === run、排除 [^fn] 与嵌套）
  const spans = findInlineExtensionSpans('X^a\\ b^ ===key=== [^fn] ==H~2~O==', { includeSub: true, flat: true });
  assert.deepEqual(
    spans.map((s) => [s.type, s.value]),
    [
      ['sup', 'a b'],
      ['mark', 'key'],
      ['mark', 'H~2~O'],
      ['sub', '2']
    ]
  );

  // Legacy sequence / flow -> Mermaid（含带引号参与者、Note over A,B、input/output 与剥离 :> 外链）
  const seq = convertLegacyDiagram(
    'sequence',
    'title: 握手\n"Client A"->Server: SYN\nNote over "Client A",Server: RTT\nServer-->"Client A": ACK'
  );
  assert.match(seq, /sequenceDiagram/);
  assert.match(seq, /participant p1 as Client A/);
  assert.match(seq, /Note over p1,Server: RTT/);
  const flow = convertLegacyDiagram(
    'flow',
    'st=>start: Start:>https://evil.invalid\nin=>input: X|past\nout=>output: Y\ne=>end: End\nst->in->out->e'
  );
  assert.match(flow, /flowchart TD/);
  assert.doesNotMatch(flow, /evil\.invalid/);
  assert.match(flow, /in\[\/"X"\/\]/);
  assert.match(flow, /out\[\\"Y"\\\]/);
  assert.equal(convertLegacyDiagram('flow', 'st@>e({"stroke":"Red"})'), null);
});

test('C4 同段异 ID 个人改写导入判定为冲突，相同正文判定为 same，备份内重复目标也报冲突', async () => {
  const { planRevisionImport } = await import('../src/js/annotation-store.js');
  const anchor = {
    section: 's1',
    kind: 'p',
    block: 'target',
    quote: '同一段落的作者原文。',
    before: '',
    after: '',
    duplicated: false,
    uniqueContext: true,
    index: 0,
    revision: '10xabc'
  };
  const existing = {
    id: '1'.repeat(32),
    file: 'a.html',
    anchor,
    markdown: '设备甲独立改写。',
    baseSourceHash: 'v1:8x1x2',
    hashVersion: 1,
    rev: 'rev-a'
  };
  const diffIncoming = { ...existing, id: '2'.repeat(32), markdown: '设备乙独立改写。' };
  const conflictPlan = planRevisionImport([diffIncoming], [existing]);
  assert.equal(conflictPlan[0].status, 'conflict');
  assert.equal(conflictPlan[0].expectedId, existing.id);
  assert.equal(conflictPlan[0].replaceId, existing.id);

  const sameBodyIncoming = { ...existing, id: '3'.repeat(32) };
  const samePlan = planRevisionImport([sameBodyIncoming], [existing]);
  assert.equal(samePlan[0].status, 'same');

  const intraPlan = planRevisionImport([existing, diffIncoming], []);
  assert.equal(intraPlan[0].status, 'new');
  assert.equal(intraPlan[1].status, 'conflict');
  assert.equal(intraPlan[1].replaceId, existing.id);

  // A3: 备份内含两条冲突 ID 且本地已有同段改写时，replaceIds 覆盖全部被替代行与 expectedRevs
  const thirdIncoming = { ...existing, id: '4'.repeat(32), markdown: '设备丙独立改写。' };
  const multiPlan = planRevisionImport([diffIncoming, thirdIncoming], [existing]);
  assert.equal(multiPlan[0].status, 'conflict');
  assert.deepEqual(multiPlan[0].replaceIds, [existing.id]);
  assert.equal(multiPlan[1].status, 'conflict');
  assert.deepEqual(multiPlan[1].replaceIds.sort(), [existing.id, diffIncoming.id].sort());
});

test('C2 Mermaid 许可归档覆盖源码映射内嵌版本与关键版权署名', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.resolve(__dirname, '../..');
  const lic = fs.readFileSync(path.join(root, 'template/vendor/notes/MERMAID-LICENSES.txt'), 'utf8');
  assert.match(lic, /elkjs@0\.12\.0/);
  assert.doesNotMatch(lic, /\[elkjs 0\.12\.2/);
  assert.match(lic, /dompurify@3\.4\.17/);
  assert.match(lic, /katex@0\.18\.11/);
  assert.match(lic, /@braintree\/sanitize-url@7\.1\.2/);
  assert.match(lic, /khroma@2\.1\.0/);
  assert.match(lic, /roughjs@4\.6\.6/);
  assert.match(lic, /fastdom@1\.0\.12/);
  assert.match(lic, /Copyright \(c\) 2017 Braintree/);
  assert.match(lic, /Copyright \(c\) 2019-present Fabio Spampinato/);
  assert.match(lic, /Copyright \(c\) 2019 Preet Shihn/);
  assert.match(lic, /- d3-array@2\.12\.1 \| BSD-3-Clause \| https:\/\/github\.com\/d3\/d3-array/);
  assert.match(lic, /- d3-path@1\.0\.9 \| BSD-3-Clause \| https:\/\/github\.com\/d3\/d3-path/);
  assert.match(lic, /- d3-shape@1\.3\.7 \| BSD-3-Clause \| https:\/\/github\.com\/d3\/d3-shape/);
  assert.match(lic, /- js-yaml@4\.3\.2 \| MIT \| https:\/\/github\.com\/nodeca\/js-yaml/);
  assert.doesNotMatch(lic, /<!--|--!?>/);
  assert.equal(fs.existsSync(path.join(root, 'skills/zhixu-course/LICENSE-APACHE-2.0.txt')), true);
  const notice = fs.readFileSync(path.join(root, 'skills/zhixu-course/NOTICE'), 'utf8');
  assert.match(notice, /e088a8fff74cc363b6897c0843631fff76484908/);
});

test('R3 P1-1 / P1-2 合集隔离：转义方括号引用与 CommonMark §4.6 第 1–5 类未闭合 HTML 块（含同名哨兵对抗）', async () => {
  const { isolateMarkdownAst, markdownTree } = await import('../src/editor/markdown.mjs');
  const prevZhixu = globalThis.ZHIXU;
  globalThis.ZHIXU = { read: () => null, write: () => true };
  let isolateMarkdownBody;
  try {
    ({ isolateMarkdownBody } = await import('../src/js/note-drafts.js'));
  } finally {
    globalThis.ZHIXU = prevZhixu;
  }
  const collect = (node, kind) =>
    (node.type === kind ? [node] : []).concat((node.children ?? []).flatMap((child) => collect(child, kind)));

  const refCases = [
    [String.raw`快捷 [A\]B]，折叠 [A\]B][]。` + '\n\n' + String.raw`[A\]B]: https://example.invalid/ref`, 2],
    [
      String.raw`折叠 [Alpha\[beta][] 与完整 [文][Alpha\[beta]。` +
        '\n\n' +
        String.raw`[Alpha\[beta]: https://example.invalid/open`,
      2
    ],
    [String.raw`反斜杠 [a\\] 与 [a\\][]。` + '\n\n' + String.raw`[a\\]: https://example.invalid/bs`, 2]
  ];
  for (const [label, fn] of [
    ['ast', isolateMarkdownAst],
    [
      'fallback',
      (raw, depth, scope) => {
        const saved = globalThis.ZHIXU;
        globalThis.ZHIXU = { read: () => null, write: () => true };
        try {
          return isolateMarkdownBody(raw, depth, scope);
        } finally {
          globalThis.ZHIXU = saved;
        }
      }
    ]
  ]) {
    for (const [src, want] of refCases) {
      const iso = fn(src, 2, 'n1');
      const tree = markdownTree(iso);
      const links = collect(tree, 'linkReference');
      const defIds = new Set(collect(tree, 'definition').map((d) => d.identifier));
      assert.equal(links.length, want, `${label} linkReference count mismatch:\n${iso}`);
      assert.ok(
        links.every((r) => defIds.has(r.identifier)),
        `${label} broken linkReference:\n${iso}`
      );
    }
    for (const openHtml of [
      '第一行\n\n<!-- 稍后继续',
      '<pre>尚未关闭',
      '<script>const x = 1;',
      '<style>body { color: red; }',
      '<textarea>草稿',
      '<?xml version="1.0"',
      '<!DOCTYPE html',
      '<![CDATA[raw'
    ]) {
      const iso = fn(openHtml, 2, 'n1');
      assert.match(iso, /^~{3,}markdown\n/, `${label} should wrap unclosed HTML block: ${openHtml}`);
      const merged = `## 整讲笔记\n\n${iso}\n\n## 第 1 段批注\n\n此批注应作为独立正文显示。\n`;
      const visible = collect(markdownTree(merged), 'text').some((n) => n.value.includes('此批注应作为独立正文'));
      assert.equal(visible, true, `${label} trailing annotation swallowed for: ${openHtml}`);
    }
    assert.doesNotMatch(fn('> <!-- 引用内未闭合', 2, 'n1'), /^~{3,}markdown\n/);
    assert.doesNotMatch(fn('<!-- 已闭合 -->\n\n正文', 2, 'n1'), /^~{3,}markdown\n/);
  }

  // 嵌套转义图片引用与同名哨兵对抗（AST 偏移判定）
  const nested =
    String.raw`[![img\]1]][A\]B]` +
    '\n\n' +
    String.raw`[img\]1]: https://example.invalid/i.png` +
    '\n' +
    String.raw`[A\]B]: https://example.invalid/l`;
  const nestedTree = markdownTree(isolateMarkdownAst(nested, 2, 'n2'));
  const nestedDefs = new Set(collect(nestedTree, 'definition').map((d) => d.identifier));
  assert.equal(collect(nestedTree, 'linkReference').length, 1);
  assert.equal(collect(nestedTree, 'imageReference').length, 1);
  assert.ok(
    [...collect(nestedTree, 'linkReference'), ...collect(nestedTree, 'imageReference')].every((r) =>
      nestedDefs.has(r.identifier)
    )
  );
  assert.match(
    isolateMarkdownAst('<!-- open\n\n## zx-iso-sentinel-h\n\nzx-iso-sentinel-p', 2, 'n3'),
    /^~{3,}markdown\n/
  );
  const literalSentinel = isolateMarkdownAst('## zx-iso-sentinel-h\n\nzx-iso-sentinel-p', 2, 'n4');
  assert.doesNotMatch(literalSentinel, /^~{3,}markdown\n/);
  assert.match(literalSentinel, /^#### zx-iso-sentinel-h/m);
});

test('R3 P1-3 与 6 组顺修：逐实例还原、失配暂停保存、共用公式判定、5 等号 run、sequence 早退与 flow 边标签转义', async () => {
  const { protectTyporaSource, restoreTyporaSourceChecked } = await import('../src/editor/markdown.mjs');
  const { canMapBlockBackslashMath, canMapInlineBackslashMath, convertLegacyDiagram, scanMarkPairs } =
    await import('../src/editor/typora-ext.mjs');
  const { isSafeMermaidSource } = await import('../src/editor/diagrams.mjs');

  const init = protectTyporaSource('独立前段。\n\n旧字面 H\\~2\\~O。');
  assert.equal(init.needsSeeding, true);
  assert.deepEqual(
    init.subEvents.map(({ plain, raw }) => ({ plain, raw })),
    [{ plain: '~2~', raw: '\\~2\\~' }]
  );
  const liveOk = {
    subTokens: [
      { plain: '~2~', raw: null },
      { plain: '~2~', raw: '\\~2\\~' }
    ],
    strikeDelims: [],
    inlineMath: [],
    blockMath: [],
    breaks: [],
    alerts: [],
    literalMath: [],
    literalNeedles: []
  };
  const serialized = '新增下标 H\\~2\\~O。 独立前段。\n\n旧字面 H\\~2\\~O。\n';
  const okRes = restoreTyporaSourceChecked(serialized, init, liveOk);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.markdown, '新增下标 H~2~O。 独立前段。\n\n旧字面 H\\~2\\~O。\n');

  const badRes = restoreTyporaSourceChecked(serialized, init, { ...liveOk, subTokens: [{ plain: '~2~', raw: null }] });
  assert.equal(badRes.ok, false);
  assert.equal(badRes.reason, 'sub-mismatch');
  assert.equal(badRes.markdown, serialized);

  // 转义警告框 > \[!NOTE\] 不应被误判为块级反斜杠公式
  const escAlert = protectTyporaSource('> \\[!NOTE\\]\n> 字面正文。');
  assert.equal(escAlert.literalMathEvents.length, 0);
  assert.deepEqual(escAlert.alertEvents, [{ marker: '[!NOTE]', escaped: true }]);

  // createNoteSave.hold 暂停自动保存、拒绝 commit、保留现稿，并在恢复编辑后解除拦截
  const prevZhixu = globalThis.ZHIXU;
  globalThis.ZHIXU = { read: () => null, write: () => true };
  try {
    const { createNoteSave } = await import('../src/js/note-save.js');
    const statuses = [];
    let commits = 0;
    const saves = createNoteSave((s) => statuses.push(s));
    saves.select('k', { type: 'lecture', file: 'a.html' }, { base: 'v0', markdown: '原文' }, () => {
      commits += 1;
      return { status: 'saved', base: 'v1' };
    });
    saves.hold('未落盘现稿');
    assert.equal(statuses.at(-1), 'paused');
    assert.equal(saves.get().markdown, '未落盘现稿');
    assert.equal(saves.save(), false);
    assert.equal(commits, 0);
    // 暂停态下继续 edit（含改回原文）仍更新待确认稿并保持 blocked，直至显式 confirm
    saves.edit('待核对修改稿', false);
    assert.equal(saves.get().markdown, '待核对修改稿');
    assert.equal(saves.get().blocked, true);
    assert.equal(statuses.at(-1), 'paused');
    assert.equal(saves.save(), false);
    assert.equal(commits, 0);
    saves.edit('原文', false);
    assert.equal(saves.get().blocked, true);
    assert.equal(saves.save(), false);
    saves.edit('已核对现稿', true);
    assert.equal(saves.get().blocked, true);
    assert.equal(saves.save(), false);
    saves.confirm();
    assert.equal(saves.get().blocked, false);
    assert.equal(saves.save(), true);
    assert.equal(commits, 1);

    // R8 P1: save({ force: true, commit }) 在未修改时仍可提交，提交期间的续写与暂停态在完成后保留并更新 base/baseline
    const savedBag = new Map();
    globalThis.ZHIXU = {
      read: (k) => savedBag.get(k) ?? null,
      write: (k, v) => {
        savedBag.set(k, v);
        return true;
      }
    };
    const outcomes = [];
    const revStatuses = [];
    const revSaves = createNoteSave(
      (s) => revStatuses.push(s),
      (_target, outcome) => outcomes.push(outcome)
    );
    let releaseCommit;
    const revTarget = { type: 'revision', id: '2'.repeat(32), file: 'a.html', anchor: { section: 's1', kind: 'p' } };
    revSaves.select('revision:a.html:' + revTarget.id, revTarget, { base: 'r0', markdown: '旧改写。' }, () => ({
      status: 'saved',
      base: 'r-unused'
    }));
    const pendingSave = revSaves.save({
      force: true,
      commit: () =>
        new Promise((resolve) => {
          releaseCommit = resolve;
        })
    });
    revSaves.edit('旧改写。排队时续写。', false);
    releaseCommit({ status: 'saved', base: 'r1', removedIds: ['1'.repeat(32)] });
    assert.equal(await pendingSave, true);
    assert.deepEqual(outcomes.at(-1)?.removedIds, ['1'.repeat(32)]);
    assert.equal(revSaves.get().base, 'r1');
    assert.equal(revSaves.get().baseline, '旧改写。');
    assert.equal(revSaves.get().markdown, '旧改写。排队时续写。');
    assert.equal(revSaves.dirty(), true);
    assert.equal(revStatuses.at(-1), 'draft');

    // 提交期间触发失配暂停：完成后保留 blocked: true 与续写内容，基线同步到 r2
    let releaseHoldCommit;
    const pendingHold = revSaves.save({
      force: true,
      commit: () =>
        new Promise((resolve) => {
          releaseHoldCommit = resolve;
        })
    });
    revSaves.hold('旧改写。排队时续写。失配。');
    releaseHoldCommit({ status: 'saved', base: 'r2', removedIds: [] });
    assert.equal(await pendingHold, true);
    assert.equal(revSaves.get().base, 'r2');
    assert.equal(revSaves.get().baseline, '旧改写。排队时续写。');
    assert.equal(revSaves.get().blocked, true);
    assert.equal(revSaves.get().markdown, '旧改写。排队时续写。失配。');
    assert.equal(revStatuses.at(-1), 'paused');

    // 未修改强制提交遇到同步异常/拒绝/冲突：不抛未捕获异常，也不凭空写入脏草稿
    revSaves.confirm();
    revSaves.select('revision:a.html:clean', revTarget, { base: 'r2', markdown: '干净稿。' }, () => {
      throw new Error('sync-boom');
    });
    assert.equal(revSaves.save({ force: true }), false);
    assert.equal(revStatuses.at(-1), 'unavailable');
    assert.equal(revSaves.dirty(), false);
    assert.equal(await revSaves.save({ force: true, commit: () => Promise.reject(new Error('async-boom')) }), false);
    assert.equal(revStatuses.at(-1), 'unavailable');
    const draftEntries = [...savedBag.values()].flat();
    assert.equal(
      draftEntries.some(([k]) => k === 'revision:a.html:clean'),
      false
    );

    // R8b Minor-1 & pending 去重：已有持久化草稿 B，排队提交期间改回精确基线 A 且提交失败，旧草稿 B 必须清理不得重开复活
    let releaseFail;
    revSaves.select('revision:a.html:revert-fail', revTarget, { base: 'r2', markdown: '基线A。' }, () => ({
      status: 'unavailable'
    }));
    revSaves.edit('旧草稿B。', false);
    assert.equal(revSaves.remember(), true);
    const p1 = revSaves.save({
      commit: () =>
        new Promise((resolve) => {
          releaseFail = resolve;
        })
    });
    assert.equal(revSaves.save(), p1);
    revSaves.edit('基线A。', false);
    releaseFail({ status: 'unavailable' });
    assert.equal(await p1, false);
    assert.equal(revSaves.dirty(), false);
    assert.equal(
      [...savedBag.values()].flat().some(([k]) => k === 'revision:a.html:revert-fail'),
      false
    );
  } finally {
    globalThis.ZHIXU = prevZhixu;
  }

  // 共用公式映射判定
  assert.equal(canMapInlineBackslashMath('x^2', ' '), true);
  assert.equal(canMapInlineBackslashMath('x^2', '1'), false);
  assert.equal(canMapInlineBackslashMath('x$y', ''), false);
  assert.equal(canMapBlockBackslashMath('\\frac{1}{2}', true), true);
  assert.equal(canMapBlockBackslashMath('\\frac{1}{2}', false), false);

  // 5 等号奇数 run（a=====key=====b）
  const oddPairs = scanMarkPairs('a=====key=====b');
  assert.ok(
    oddPairs.some((p) => p.rawValue === 'key'),
    `expected inner key match, got ${JSON.stringify(oddPairs)}`
  );
  assert.equal(
    oddPairs.some((p) => p.rawValue.startsWith('=key')),
    false
  );

  // sequence > 20,000 字符早退与无冒号长行防回溯
  assert.equal(convertLegacyDiagram('sequence', 'A->B: hi\n'.repeat(2500)), null);
  const t0 = Date.now();
  assert.equal(convertLegacyDiagram('sequence', 'a->'.repeat(6000)), null);
  assert.ok(Date.now() - t0 < 200, 'sequence no-colon fast reject should finish under 200ms');

  // flow 边标签转义保留 | 与 ; 字面含义
  const flowEsc = convertLegacyDiagram(
    'flow',
    'st=>start: Start\nc=>condition: Check\ne=>end: End\nst->c\nc(yes|ok;1)->e'
  );
  assert.match(flowEsc, /c -->\|yes#124;ok#59;1\| e/);
  assert.equal(isSafeMermaidSource(flowEsc), true);
});

test('R4 P1 回归：嵌套引用块多行定义/Setext 标题隔离，以及暂停草稿 blocked 持久化重开恢复', async () => {
  const { isolateMarkdownAst, markdownTree } = await import('../src/editor/markdown.mjs');
  const collect = (node, kind) =>
    (node.type === kind ? [node] : []).concat((node.children ?? []).flatMap((child) => collect(child, kind)));

  const cases = [
    [
      '> > 见 [前提 条件]、[前提 条件][] 与 [相关说明][前提 条件]。\n> >\n> > [前提\n> > 条件]: https://example.invalid/nested',
      3
    ],
    [
      '> > > [一 二 三]、[一 二 三][] 与 [文][一\n> > > 二\n> > > 三]。\n> > >\n> > > [一\n> > > 二\n> > > 三]: https://example.invalid/3',
      3
    ],
    ['- > > 见 [前提 条件] 与 [前提 条件][]。\n  > >\n  > > [前提\n  > > 条件]: https://example.invalid/lb', 2],
    [
      '> > [前提 条件]、[前提 条件][] 与 [文][前提\n> > 条件\n> > ]。\n> >\n> > [前提\n> > 条件\n> > ]: https://example.invalid/own',
      3
    ],
    ['> > [a > b] 与 [a > b][]。\n> >\n> > [a\n> >     > b]: https://example.invalid/gt', 2],
    ['> > [A\\]B C\\[D] 与 [A\\]B C\\[D][]。\n> >\n> > [A\\]B\n> > C\\[D]: https://example.invalid/esc', 2],
    ['> > [前提 条件] 与 [前提 条件][]。\n> >\n> > [前提\n条件]: https://example.invalid/lazy', 2],
    // M-01: GFM footnoteDefinition（4 空格 / Tab 缩进）内嵌 blockquote 多行定义与独占行 `]:`
    [
      '正文[^fn]\n\n[^fn]:\n    > 见 [前提]、[前提][] 与 [说明][前提]。\n    >\n    > [前提\n    > ]: https://example.invalid/fn-own',
      3
    ],
    ['正文[^fn]\n\n[^fn]:\n\t> 见 [前提] 与 [前提][]。\n\t>\n\t> [前提\n\t> ]: https://example.invalid/fn-tab', 2],
    [
      '> 正文[^1]\n>\n> [^1]:\n>     > [前提]、[前提][]\n>     >\n>     > [前提\n>     > ]: https://example.invalid/bq-fn',
      2
    ],
    // m-02: 列表项精确内容缩进宽度与 CommonMark §2.2 4 列制表位，保留超界字面 `>`
    ['- > [前提 >] 与 [前提 >][]。\n  >\n  > [前提\n      > ]: https://example.invalid/li-lit', 2],
    ['   > > [前提 >] 与 [前提 >][]。\n   > >\n   > > [前提\n   >\t > ]: https://example.invalid/tab-lit', 2],
    ['- - > [前提] 与 [前提][]。\n    >\n    > [前提\n    > ]: https://example.invalid/nested-li', 2]
  ];
  for (const [src, want] of cases) {
    const iso = isolateMarkdownAst(src, 2, 'n1');
    const tree = markdownTree(iso);
    const defs = new Map(collect(tree, 'definition').map((d) => [d.identifier, d.url]));
    const refs = collect(tree, 'linkReference');
    assert.equal(refs.length, want, `linkReference mismatch:\n${iso}`);
    assert.ok(
      refs.every((r) => defs.has(r.identifier)),
      `unresolved nested linkReference:\n${iso}`
    );
  }
  assert.equal(isolateMarkdownAst('> > 第一句\n> > 第二句\n> > ====', 2, 'n1'), '> > ### 第一句 第二句');
  assert.equal(isolateMarkdownAst('> > > 甲\n> > > 乙\n> > > ----', 2, 'n1'), '> > > #### 甲 乙');
  assert.equal(isolateMarkdownAst('- > > 第一\n  > > 第二\n  > > ====', 2, 'n1'), '- > > ### 第一 第二');
  assert.equal(isolateMarkdownAst('> > 第一\n> >     > 字面\n> > ====', 2, 'n1'), '> > ### 第一 > 字面');
  assert.equal(
    isolateMarkdownAst('正文[^fn]\n\n[^fn]:\n    > 第一句\n    > 第二句\n    > ====', 2, 'n1'),
    '正文[^fn-n1]\n\n[^fn-n1]:\n    > ### 第一句 第二句'
  );
  assert.equal(
    isolateMarkdownAst('> [^1]:\n>     > 第一句\n>     > 第二句\n>     > ====', 2, 'n1'),
    '> [^1-n1]:\n>     > ### 第一句 第二句'
  );
  assert.equal(isolateMarkdownAst('- > 第一句\n      > 第二句\n  > ====', 2, 'n1'), '- > ### 第一句 > 第二句');
  assert.equal(
    isolateMarkdownAst('   > > 第一句\n   >\t > 第二句\n   > > ====', 2, 'n1'),
    '   > > ### 第一句 > 第二句'
  );
  // M-02: remark-parse@11 中 definition 无空行紧接 Setext 标题时位置重叠，不得吞删定义或错位拼接下划线
  assert.equal(
    isolateMarkdownAst('[k]: https://example.invalid/k\nTitle\n====\n\n见 [k]。', 2, 'n1'),
    '[k-n1]: https://example.invalid/k\n### Title\n\n见 [k][k-n1]。'
  );
  assert.equal(
    isolateMarkdownAst('[k]: https://example.invalid/k\nTitle\n====\n\n见 [k]。', 2, ''),
    '[k]: https://example.invalid/k\n### Title\n\n见 [k]。'
  );
  assert.equal(
    isolateMarkdownAst(
      '[a]: https://example.invalid/a\n[b]: https://example.invalid/b\nTitle\n----\n\n[a] 与 [b]',
      2,
      'n1'
    ),
    '[a-n1]: https://example.invalid/a\n[b-n1]: https://example.invalid/b\n#### Title\n\n[a][a-n1] 与 [b][b-n1]'
  );
  assert.equal(
    isolateMarkdownAst(
      '> > [k\n> > 1]: https://example.invalid/k\n> > T1\n> > T2\n> > ====\n> >\n> > 见 [k 1]。',
      2,
      'n1'
    ),
    '> > [k\n> > 1-n1]: https://example.invalid/k\n> > ### T1 T2\n> >\n> > 见 [k 1][k 1-n1]。'
  );
  assert.equal(
    isolateMarkdownAst('> [k]: https://example.invalid/k\nT1\n> ====\n\n见 [k]。', 2, 'n1'),
    '> [k-n1]: https://example.invalid/k\n> ### T1\n\n见 [k][k-n1]。'
  );
  assert.equal(
    isolateMarkdownAst('[k]: https://example.invalid/k\n    Title\n====\n\n[k]', 2, 'n1'),
    '[k-n1]: https://example.invalid/k\n### Title\n\n[k][k-n1]'
  );
  // m-04: Setext 反斜杠硬换行（仅 AST break 节点）去尾斜杠，不误伤行内代码与转义双斜杠
  assert.equal(isolateMarkdownAst('> Line1\\\n> Line2\n> ====', 2, 'n1'), '> ### Line1 Line2');
  assert.equal(isolateMarkdownAst('> Line1\\\\\\\n> Line2\n> ====', 2, 'n1'), '> ### Line1\\\\ Line2');
  assert.equal(isolateMarkdownAst('> `Line1\\\n> Line2`\n> ====', 2, 'n1'), '> ### `Line1\\ Line2`');
  // m-05: 行内 footnoteDefinition 同行容器前缀 Tab 展开，追加 -scopeId 不改变制表位与代码正文
  const tabFnIso = isolateMarkdownAst('[^fn]: -\t> A\n        > B\n        > ====\n\nx[^fn]', 2, 'n1');
  assert.equal(collect(markdownTree(tabFnIso), 'heading').length, 0, tabFnIso);
  const tabFnCodeIso = isolateMarkdownAst('[^fn]: -     \tcode\n\nx[^fn]', 2, 'n1');
  assert.deepEqual(
    collect(markdownTree(tabFnCodeIso), 'code').map((c) => c.value),
    ['\tcode']
  );

  // P1-B: hold 写入 blocked: true；重开（含跨会话重新水合 sessionStorage）仍保持 paused 且拒绝 save，直至显式 confirm
  const prevZhixu = globalThis.ZHIXU;
  const storage = new Map();
  globalThis.ZHIXU = {
    read: (k) => (storage.has(k) ? JSON.parse(storage.get(k)) : null),
    write: (k, v) => {
      storage.set(k, JSON.stringify(v));
      return true;
    }
  };
  try {
    const { createNoteSave } = await import(`../src/js/note-save.js?r4a=${Date.now()}`);
    const statuses1 = [];
    let writes = 0;
    const commit = () => {
      writes += 1;
      return { status: 'saved', base: `v${writes}` };
    };
    const target = { type: 'lecture', file: '02-binary-search.html' };
    const s1 = createNoteSave((st) => statuses1.push(st));
    s1.select('r4-hold', target, { base: 'v0', markdown: '原先保存的笔记。' }, commit);
    s1.hold('待人工核对的现稿');
    assert.equal(statuses1.at(-1), 'paused');
    assert.equal(s1.save(), false);
    assert.equal(s1.remember(), true);
    assert.equal(writes, 0);

    // 同一 sessionDrafts 重开
    const statuses2 = [];
    const s2 = createNoteSave((st) => statuses2.push(st));
    const reopened = s2.select('r4-hold', target, { base: 'v0', markdown: '原先保存的笔记。' }, commit);
    assert.equal(reopened, '待人工核对的现稿');
    assert.equal(s2.get().blocked, true);
    assert.equal(statuses2.at(-1), 'paused');
    assert.equal(s2.save(), false);
    assert.equal(writes, 0);
    assert.equal(s2.remember(), true);

    // 模拟刷新页面后从 sessionStorage 重新加载 drafts
    const persisted = [...storage.values()].map((raw) => JSON.parse(raw)).flat();
    const row = persisted.find(([k]) => k === 'r4-hold')?.[1];
    assert.equal(row?.blocked, true);

    // 即使在途异步保存迟到完成，也不得把 paused 冲回 draft 或触发补存
    let resolveAsync;
    const asyncStatuses = [];
    const s3 = createNoteSave((st) => asyncStatuses.push(st));
    s3.select(
      'r4-async',
      target,
      { base: 'v0', markdown: '旧文' },
      () => new Promise((resolve) => (resolveAsync = resolve))
    );
    s3.edit('中间稿', true);
    const pending = s3.save();
    s3.hold('失配现稿');
    resolveAsync({ status: 'saved', base: 'v1' });
    await pending;
    assert.equal(s3.get().blocked, true);
    assert.equal(asyncStatuses.at(-1), 'paused');

    // R5 P1: 暂停态下源码编辑更新待确认草稿但保持 blocked 与 paused，不触发自动保存，直至显式 confirm
    s2.edit('待人工核对的现稿。稍后再核对。', false);
    assert.equal(s2.get().markdown, '待人工核对的现稿。稍后再核对。');
    assert.equal(s2.get().blocked, true);
    assert.equal(statuses2.at(-1), 'paused');
    assert.equal(s2.save(), false);
    await new Promise((r) => setTimeout(r, 220));
    assert.equal(writes, 0);
    const updatedRow = [...storage.values()]
      .map((raw) => JSON.parse(raw))
      .flat()
      .find(([k]) => k === 'r4-hold')?.[1];
    assert.equal(updatedRow?.markdown, '待人工核对的现稿。稍后再核对。');
    assert.equal(updatedRow?.blocked, true);

    // 显式 confirm 后才解除拦截并允许保存
    s2.confirm();
    assert.equal(s2.get().blocked, false);
    assert.equal(statuses2.at(-1), 'draft');
    assert.equal(s2.save(), true);
    assert.equal(writes, 1);
  } finally {
    globalThis.ZHIXU = prevZhixu;
  }
});
