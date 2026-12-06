'use strict';
/* 交互图工具链测试（V-01 / V-03 / V-04 / V-05 / V-06 / V-07 / V-08 / V-10 / C6）。
 *   node --test engine/tests/visual.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { gzipSync } = require('node:zlib');
const {
  readVisual,
  inspectVisual,
  visualFigure,
  decodeVisualPayload,
  validateVisualHtml,
  writeVisualIntoLesson
} = require('../../template/tools/lib/visual');

function tempCourse(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `zx-vis-${prefix}-`));
  fs.mkdirSync(path.join(dir, 'course'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'course', 'course.js'),
    'window.ZHIXU_COURSE = { id: "vis-test", title: "测试课", units: [{ lessons: [] }] };\n'
  );
  return dir;
}

const minManifest = (extra = {}) => ({
  version: 1,
  id: 'sample',
  title: '示例图件',
  entry: 'index.html',
  fallback: '降级文字摘要。',
  height: 360,
  checks: [
    {
      name: '基本操作',
      steps: [
        { action: 'click', selector: '#go' },
        { action: 'text', selector: '#out', value: '1' }
      ]
    }
  ],
  ...extra
});

test('readVisual 拒绝非法清单、越界路径、禁用元素与外部 CSS url()/@import', () => {
  const dir = tempCourse('reject');
  try {
    const put = (html, manifest = {}) => {
      fs.writeFileSync(path.join(dir, 'index.html'), html);
      fs.writeFileSync(path.join(dir, 'visual.json'), JSON.stringify(minManifest(manifest)));
    };
    const okHtml =
      '<!doctype html><html><head><title>ok</title></head><body><button id="go">点</button><span id="out">0</span></body></html>';

    put(okHtml, { version: 2 });
    assert.throws(() => readVisual(dir, 'visual.json'), /图件清单/);

    put(okHtml, { id: 'Bad_Id' });
    assert.throws(() => readVisual(dir, 'visual.json'), /图件清单/);

    put(okHtml, { height: 200 });
    assert.throws(() => readVisual(dir, 'visual.json'), /图件清单/);

    put(okHtml, { checks: [{ name: '只读', steps: [{ action: 'text', selector: '#out', value: '0' }] }] });
    assert.throws(() => readVisual(dir, 'visual.json'), /至少一个交互控件/);

    put(okHtml, { entry: '../escape.html' });
    assert.throws(() => readVisual(dir, 'visual.json'));

    put('<!doctype html><html><head><style>@import "a.css";</style></head><body></body></html>');
    assert.throws(() => readVisual(dir, 'visual.json'), /@import/);

    put(
      '<!doctype html><html><head><style>body{background:url(https://leak.invalid/x.png)}</style></head><body></body></html>'
    );
    assert.throws(() => readVisual(dir, 'visual.json'), /外部或未内嵌/);

    put('<!doctype html><html><head></head><body style="background:url(https://leak.invalid/y.png)"></body></html>');
    assert.throws(() => readVisual(dir, 'visual.json'), /外部或未内嵌/);

    put('<!doctype html><html><head></head><body><iframe srcdoc="x"></iframe></body></html>');
    assert.throws(() => readVisual(dir, 'visual.json'), /不支持的元素/);

    put('<!doctype html><html><head></head><body><script type="module">1</script></body></html>');
    assert.throws(() => readVisual(dir, 'visual.json'), /普通脚本/);

    // Internal SVG #id url() and data:image/ url() must remain allowed.
    put(
      '<!doctype html><html><head><style>.a{fill:url(#grad);background:url(data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=)}</style></head><body><button id="go">点</button><span id="out">0</span></body></html>'
    );
    const valid = readVisual(dir, 'visual.json');
    assert.equal(valid.id, 'sample');
    assert.equal(validateVisualHtml(valid.html, new Set(valid.libs)), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('readVisual 默认按 data-visual-libs 共享 d3/dagre/katex/ui 且 figure 体积不包含重复库字节', () => {
  const dir = tempCourse('shared');
  try {
    fs.writeFileSync(
      path.join(dir, 'index.html'),
      [
        '<!doctype html><html><head><meta charset="utf-8">',
        '<link rel="stylesheet" href="zx:ui">',
        '<script src="zx:d3"></script>',
        '<script src="zx:dagre"></script>',
        '<script src="zx:katex"></script>',
        '</head><body><button id="go">点</button><span id="out">0</span></body></html>'
      ].join('\n')
    );
    fs.writeFileSync(path.join(dir, 'visual.json'), JSON.stringify(minManifest()));
    const shared = readVisual(dir, 'visual.json');
    assert.deepEqual(shared.libs, ['ui', 'd3', 'dagre', 'katex']);
    const fig = visualFigure(shared);
    assert.match(fig, /data-visual-libs="ui,d3,dagre,katex"/);
    assert.ok(Buffer.byteLength(fig) < 20000, `共享库 figure 应极小，实际 ${Buffer.byteLength(fig)} B`);

    const inlined = readVisual(dir, 'visual.json', { inlineLibs: true });
    assert.deepEqual(inlined.libs, []);
    assert.ok(Buffer.byteLength(inlined.html) > 600000, '兼容 --inline-libs 应内联完整库');
    assert.equal(validateVisualHtml(inlined.html, new Set()), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('decodeVisualPayload 与 validateVisualHtml 拒绝缺失 CSP、宽松 CSP 与未声明共享库', () => {
  assert.ok(decodeVisualPayload('not base64!').error);
  assert.ok(decodeVisualPayload('YWJjZA==').error);
  const badCsp =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src https:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
  const html = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${badCsp}"></head><body></body></html>`;
  const decoded = decodeVisualPayload(gzipSync(html).toString('base64'));
  assert.equal(decoded.html, html);
  assert.match(validateVisualHtml(html, new Set()), /Content-Security-Policy/);

  const strict =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
  const undeclared = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"><script data-zx-lib="d3"></script></head><body></body></html>`;
  assert.match(validateVisualHtml(undeclared, new Set()), /未在 data-visual-libs 中声明/);
  assert.equal(validateVisualHtml(undeclared, new Set(['d3'])), null);

  // V-01 bypass regressions: inert template/noscript head, HTML5 --!>/<!--> comments, uppercase SVG foreignObject/attrs, CSS escapes & url modifiers.
  const bypasses = [
    `<!doctype html><html><template><head><meta http-equiv="Content-Security-Policy" content="${strict}"></head></template><head></head><body><script>fetch("https://leak.invalid/t")</script></body></html>`,
    `<!doctype html><html><noscript><head><meta http-equiv="Content-Security-Policy" content="${strict}"></head></noscript><head></head><body><script>fetch("https://leak.invalid/n")</script></body></html>`,
    `<!doctype html><html><!-- a --!><head></head><body><script>fetch("https://leak.invalid/b")</script><!-- b --><head><meta http-equiv="Content-Security-Policy" content="${strict}"></head><body></body></html>`,
    `<!doctype html><html><!--><head><meta http-equiv="Content-Security-Policy" content="${strict}"></head><body></body></html>`,
    `<!doctype html><html><head><script>1</script><meta http-equiv="Content-Security-Policy" content="${strict}"></head><body></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"></head><body><svg viewBox="0 0 10 10"><FOREIGNOBJECT><IFRAME SRC="https://leak.invalid/"></IFRAME></FOREIGNOBJECT></svg></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"></head><body><svg viewBox="0 0 10 10"><image HREF="https://leak.invalid/x.png"/></svg></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"><style>@\\69 mport "https://leak.invalid/x.css";</style></head><body></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"><style>body{background:\\75 rl(https://leak.invalid/x.png)}</style></head><body></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"><style>body{background:url('https://leak.invalid/a)b.png')}</style></head><body></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"><style>body{background:url("https://leak.invalid/a.png" crossorigin(anonymous))}</style></head><body></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"></head><body><xmp><!--</xmp><form><math><mtext></form><form><mglyph><style></math><meta http-equiv="refresh" content="0;url=https://leak.invalid/mxss"></style></mglyph></form></mtext></math></form><xmp>--></xmp></body></html>`,
    `<!doctype html><html><head><noframes><!--</noframes><script>fetch("https://leak.invalid/nf")</script><noframes>--></noframes><meta http-equiv="Content-Security-Policy" content="${strict}"></head><body></body></html>`,
    `<!doctype html><html><head><div><script>fetch("https://leak.invalid/div")</script></div><meta http-equiv="Content-Security-Policy" content="${strict}"></head><body></body></html>`,
    `<!doctype html><html><head><svg><script>fetch("https://leak.invalid/svg")</script></svg><meta http-equiv="Content-Security-Policy" content="${strict}"></head><body></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"></head><body><svg><script href="https://leak.invalid/s.js"></script></svg></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"></head><body><script>/*<!--<script>*/</script></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"><style>a{content:"/*";background:url(https://leak.invalid/strc.png)}</style></head><body></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"><style>@\\69\r\nmport "https://leak.invalid/crlf.css";</style></head><body></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"><style>body{background:\\75\r\nrl(https://leak.invalid/crlf.png)}</style></head><body></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"></head><body><svg><style>body{background:&#x75;rl(https://leak.invalid/ent.png)}</style></svg></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"></head><body><svg><desc><textarea><!--</textarea><meta http-equiv="refresh" content="0;url=https://leak.invalid/ta"><textarea>--></textarea></desc></svg></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"></head><body><svg><title><!--</title><meta http-equiv="refresh" content="0;url=https://leak.invalid/tt"><title>--></title></svg></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"><style>a{content:"/*\n;}body{background:url(https://leak.invalid/bs.png)}</style></head><body></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"><style>body{--a:\\22 ;background:url(https://leak.invalid/e22.png);--b:\\22 ;}</style></head><body></body></html>`,
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"><style>body{--a:\\";background:url(https://leak.invalid/eq.png);--b:\\"}</style></head><body></body></html>`
  ];
  for (const payload of bypasses) {
    assert.ok(validateVisualHtml(payload, new Set()), `必须拒绝绕过载荷：${payload.slice(0, 90)}`);
  }
  // Legitimate data:image/svg+xml with CSS-escaped double quotes must NOT be falsely rejected.
  const escapedSvgData = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${strict}"><style>i{background:url("data:image/svg+xml;utf8,<svg xmlns=\\"http://www.w3.org/2000/svg\\"></svg>")}</style></head><body></body></html>`;
  assert.equal(validateVisualHtml(escapedSvgData, new Set()), null);
});

test('inspectVisual 支持无遮挡 SVG 点击、拒绝遮挡 SVG、支持 range 0.10 容差、drag、三色主题、裁切截图与 critic-bundle.json', async () => {
  const dir = tempCourse('replay');
  try {
    fs.writeFileSync(
      path.join(dir, 'index.html'),
      [
        '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>body{padding:12px}.cover{position:relative}</style></head><body>',
        '<input id="r" type="range" min="0" max="1" step="0.05" value="0.5">',
        '<svg viewBox="0 0 240 90" width="240" height="90">',
        '  <g id="node-ok" style="cursor:pointer"><circle cx="50" cy="45" r="22" fill="var(--visual-accent)"/></g>',
        '  <g id="node-blocked"><circle cx="130" cy="45" r="22" fill="var(--visual-muted)"/></g>',
        '  <rect x="105" y="20" width="50" height="50" fill="var(--visual-rule)"/>',
        '  <circle id="knob" cx="195" cy="45" r="14" fill="var(--visual-good)"/>',
        '</svg>',
        '<p id="state">init</p><p id="tone"></p><p id="dragged">0</p>',
        '<script>',
        'const syncTone=()=>document.querySelector("#tone").textContent=document.documentElement.dataset.tone||"light";',
        'new MutationObserver(syncTone).observe(document.documentElement,{attributeFilter:["data-tone"]});syncTone();',
        'document.querySelector("#node-ok").addEventListener("click",()=>{document.querySelector("#state").textContent="svg-clicked";document.querySelector("#node-ok circle").setAttribute("r","26");});',
        'document.querySelector("#r").addEventListener("input",(e)=>{document.querySelector("#state").textContent="r="+Number(e.target.value).toFixed(2);});',
        'let d=false,sx=0;const k=document.querySelector("#knob");',
        'k.addEventListener("pointerdown",(e)=>{d=true;sx=e.clientX;});',
        'k.addEventListener("pointermove",(e)=>{if(d)document.querySelector("#dragged").textContent=String(Math.round(e.clientX-sx));});',
        'k.addEventListener("pointerup",()=>{d=false;});',
        '</script></body></html>'
      ].join('\n')
    );
    fs.writeFileSync(
      path.join(dir, 'visual.json'),
      JSON.stringify(
        minManifest({
          id: 'svg-probe',
          height: 300,
          checks: [
            {
              name: 'SVG点击与滑块容差与拖拽',
              steps: [
                { action: 'click', selector: '#node-ok' },
                { action: 'text', selector: '#state', value: 'svg-clicked' },
                { action: 'input', selector: '#r', value: '0.10' },
                { action: 'value', selector: '#r', value: '0.10' },
                { action: 'text', selector: '#state', value: 'r=0.10' },
                { action: 'drag', selector: '#knob', dx: -20, dy: 0 },
                { action: 'text', selector: '#dragged', value: '-20' }
              ]
            }
          ]
        })
      )
    );
    const shotsDir = path.join(dir, 'shots');
    const item = readVisual(dir, 'visual.json');
    const report = await inspectVisual(item, { shots: shotsDir, captureSnapshot: true });
    assert.equal(report.ok, true, JSON.stringify(report.runs));
    assert.equal(report.diagnostics.hasVectorOrCanvas, true);
    assert.equal(report.diagnostics.stateVisualChanged, true);
    assert.ok(report.snapshot?.startsWith('data:image/jpeg;base64,'));
    const tones = new Set(report.runs.map((r) => r.tone));
    assert.deepEqual([...tones].sort(), ['dark', 'light', 'sepia']);
    const bundle = JSON.parse(fs.readFileSync(path.join(shotsDir, 'critic-bundle.json'), 'utf8'));
    assert.equal(bundle.ok, true);
    assert.ok(bundle.shots.length >= 4);
    assert.ok(
      bundle.shots.every((s) => s.height < 960 && fs.existsSync(s.file)),
      '截图应按内容裁切而非硬编码 960'
    );

    // Occluded SVG must still be rejected.
    fs.writeFileSync(
      path.join(dir, 'blocked.json'),
      JSON.stringify(
        minManifest({
          id: 'blocked',
          checks: [
            {
              name: '遮挡节点',
              steps: [
                { action: 'click', selector: '#node-blocked' },
                { action: 'visible', selector: '#state' }
              ]
            }
          ]
        })
      )
    );
    const blocked = await inspectVisual(readVisual(dir, 'blocked.json'), { tones: ['light'] });
    assert.equal(blocked.ok, false);
    assert.match(blocked.runs[0].checks[0].message, /被遮挡/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('inspectVisual 检出 SVG 文字重叠，且 ADK 工具支持 shots/out/into 不将 Base64 塞入返回值', async () => {
  const dir = tempCourse('adk');
  try {
    fs.writeFileSync(
      path.join(dir, 'overlap.html'),
      '<!doctype html><html><head></head><body><button id="go">点</button><span id="out">1</span><svg viewBox="0 0 200 80" width="200" height="80"><text x="60" y="40">重叠甲</text><text x="62" y="40">重叠乙</text></svg></body></html>'
    );
    fs.writeFileSync(path.join(dir, 'overlap.json'), JSON.stringify(minManifest({ entry: 'overlap.html' })));
    const bad = await inspectVisual(readVisual(dir, 'overlap.json'), { tones: ['light'] });
    assert.equal(bad.ok, false);
    assert.ok(bad.runs[0].layoutIssues.some((i) => i.rule === 'svg/text-overlap'));

    fs.writeFileSync(
      path.join(dir, 'clean.html'),
      '<!doctype html><html><head></head><body><button id="go">点</button><span id="out">0</span><script>document.querySelector("#go").onclick=()=>{document.querySelector("#out").textContent="1";};</script></body></html>'
    );
    fs.writeFileSync(path.join(dir, 'clean.json'), JSON.stringify(minManifest({ id: 'clean', entry: 'clean.html' })));
    fs.writeFileSync(
      path.join(dir, '01.html'),
      '<!doctype html><html lang="zh-CN"><head></head><body><main><figure id="visual-clean"><figcaption>占位</figcaption></figure></main></body></html>'
    );

    const { createGoogleVisualTools } = await import('../google-visual-tools.mjs');
    const [inspectTool, emitTool] = createGoogleVisualTools(dir);
    const insp = await inspectTool.execute({ manifest: 'clean.json', shots: 'adk-shots' });
    assert.equal(insp.ok, true);
    assert.ok(fs.existsSync(path.join(dir, 'adk-shots', 'critic-bundle.json')));

    const emitted = await emitTool.execute({
      manifest: 'clean.json',
      out: 'out/clean.figure.html',
      into: '01.html',
      snapshot: false
    });
    assert.equal(emitted.ok, true);
    assert.equal(emitted.figure, undefined, '提供 out/into 时默认不把大段 figure Base64 塞入上下文');
    assert.equal(emitted.out, 'out/clean.figure.html');
    assert.ok(emitted.figureBytes > 100);
    assert.match(fs.readFileSync(path.join(dir, '01.html'), 'utf8'), /data-zx-visual="/);
    assert.throws(() => writeVisualIntoLesson(dir, '01.html', '<figure></figure>', 'missing-id'), /找不到/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('paperviz-critic-bridge.py 严格 fail-closed（魔数、SHA-256、四类关键态覆盖与字段校验）', () => {
  const { createHash } = require('node:crypto');
  const dir = tempCourse('bridge');
  const script = path.resolve(__dirname, '..', 'paperviz-critic-bridge.py');
  const tinyJpeg = (tag) =>
    Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
      Buffer.from(tag, 'utf8'),
      Buffer.from([0xff, 0xd9])
    ]);
  const sha = (buf) => createHash('sha256').update(buf).digest('hex');
  try {
    const shot = path.join(dir, 'a.jpg');
    const shotBytes = tinyJpeg('a');
    fs.writeFileSync(shot, shotBytes);
    const bundle = path.join(dir, 'critic-bundle.json');
    const htmlSha = sha(Buffer.from('<html></html>'));
    fs.writeFileSync(
      bundle,
      JSON.stringify({ ok: true, id: 'x', htmlSha256: htmlSha, shots: [{ file: shot, sha256: sha(shotBytes) }] })
    );
    const bundleSha = sha(fs.readFileSync(bundle));

    // Fake non-image file must fail magic-byte verification.
    const fakeShot = path.join(dir, 'fake.jpg');
    fs.writeFileSync(fakeShot, 'not-a-jpeg');
    const fakeBundle = path.join(dir, 'fake-bundle.json');
    fs.writeFileSync(fakeBundle, JSON.stringify({ ok: true, id: 'x', shots: [{ file: fakeShot }] }));
    const fakeReview = path.join(dir, 'fake-review.json');
    fs.writeFileSync(
      fakeReview,
      JSON.stringify({
        id: 'x',
        visionVerified: true,
        verdict: 'pass',
        inspectedShots: ['fake.jpg'],
        scores: { faithfulness: 5, readability: 5, pedagogy: 5, aesthetics: 5 },
        findings: [],
        revisions: []
      })
    );
    assert.throws(() => execFileSync('python', ['-B', script, 'validate', fakeBundle, fakeReview]));

    const unverified = path.join(dir, 'bad.json');
    fs.writeFileSync(
      unverified,
      JSON.stringify({
        id: 'x',
        visionVerified: false,
        verdict: 'pass',
        inspectedShots: ['a.jpg'],
        scores: { faithfulness: 5, readability: 5, pedagogy: 5, aesthetics: 5 },
        findings: [],
        revisions: []
      })
    );
    assert.throws(() => execFileSync('python', ['-B', script, 'validate', bundle, unverified]));

    const valid = path.join(dir, 'good.json');
    fs.writeFileSync(
      valid,
      JSON.stringify({
        id: 'x',
        htmlSha256: htmlSha,
        bundleSha256: bundleSha,
        visionVerified: true,
        verdict: 'pass',
        inspectedShots: ['a.jpg'],
        scores: { faithfulness: 5, readability: 4, pedagogy: 5, aesthetics: 4 },
        findings: [],
        revisions: []
      })
    );
    const out = JSON.parse(execFileSync('python', ['-B', script, 'validate', bundle, valid], { encoding: 'utf8' }));
    assert.equal(out.passed, true);

    // Missing htmlSha256 or bundleSha256 when critic-bundle.json carries htmlSha256 must fail closed (A7).
    const missingSha = path.join(dir, 'missing-sha.json');
    const validObj = JSON.parse(fs.readFileSync(valid, 'utf8'));
    delete validObj.htmlSha256;
    fs.writeFileSync(missingSha, JSON.stringify(validObj));
    assert.throws(() => execFileSync('python', ['-B', script, 'validate', bundle, missingSha]));

    const missingBundleSha = path.join(dir, 'missing-bsha.json');
    const validObj2 = JSON.parse(fs.readFileSync(valid, 'utf8'));
    delete validObj2.bundleSha256;
    fs.writeFileSync(missingBundleSha, JSON.stringify(validObj2));
    assert.throws(() => execFileSync('python', ['-B', script, 'validate', bundle, missingBundleSha]));

    // Tampered shot SHA-256 or mismatched htmlSha256 must be rejected.
    const badHtmlSha = path.join(dir, 'bad-sha.json');
    fs.writeFileSync(
      badHtmlSha,
      JSON.stringify({ ...JSON.parse(fs.readFileSync(valid, 'utf8')), htmlSha256: '0'.repeat(64) })
    );
    assert.throws(() => execFileSync('python', ['-B', script, 'validate', bundle, badHtmlSha]));

    const shotTamper = path.join(dir, 'tamper-bundle.json');
    fs.writeFileSync(
      shotTamper,
      JSON.stringify({ ok: true, id: 'x', shots: [{ file: shot, sha256: 'f'.repeat(64) }] })
    );
    assert.throws(() => execFileSync('python', ['-B', script, 'validate', shotTamper, valid]));

    // Require coverage across wide-light-initial, wide-light-interactive, wide-dark, and narrow when present in bundle.
    const sInit = path.join(dir, 'x-663-light-initial.jpg');
    const sAct = path.join(dir, 'x-663-light-1.jpg');
    const sDark = path.join(dir, 'x-663-dark-1.jpg');
    const sNarrow = path.join(dir, 'x-325-light-1.jpg');
    for (const [p, t] of [
      [sInit, 'i'],
      [sAct, '1'],
      [sDark, 'd'],
      [sNarrow, 'n']
    ]) {
      fs.writeFileSync(p, tinyJpeg(t));
    }
    const covBundle = path.join(dir, 'cov-bundle.json');
    fs.writeFileSync(
      covBundle,
      JSON.stringify({
        ok: true,
        id: 'x',
        shots: [
          { file: sInit, width: 663, tone: 'light', name: 'initial', initial: true },
          { file: sAct, width: 663, tone: 'light', name: 'step1', initial: false },
          { file: sDark, width: 663, tone: 'dark', name: 'step1', initial: false },
          { file: sNarrow, width: 325, tone: 'light', name: 'step1', initial: false }
        ]
      })
    );
    const partialReview = path.join(dir, 'partial.json');
    fs.writeFileSync(
      partialReview,
      JSON.stringify({
        id: 'x',
        visionVerified: true,
        verdict: 'pass',
        inspectedShots: ['x-663-light-initial.jpg', 'x-663-light-1.jpg', 'x-663-dark-1.jpg'],
        scores: { faithfulness: 5, readability: 5, pedagogy: 5, aesthetics: 5 },
        findings: [],
        revisions: []
      })
    );
    assert.throws(() => execFileSync('python', ['-B', script, 'validate', covBundle, partialReview]));

    const fullReview = path.join(dir, 'full.json');
    fs.writeFileSync(
      fullReview,
      JSON.stringify({
        id: 'x',
        visionVerified: true,
        verdict: 'pass',
        inspectedShots: ['x-663-light-initial.jpg', 'x-663-light-1.jpg', 'x-663-dark-1.jpg', 'x-325-light-1.jpg'],
        scores: { faithfulness: 5, readability: 5, pedagogy: 5, aesthetics: 5 },
        findings: [],
        revisions: []
      })
    );
    const covOut = JSON.parse(
      execFileSync('python', ['-B', script, 'validate', covBundle, fullReview], { encoding: 'utf8' })
    );
    assert.equal(covOut.passed, true);

    // Reject duplicate inspectedShots, uppercase BLOCKER, and broken JSON.
    const dupShots = path.join(dir, 'dup.json');
    fs.writeFileSync(
      dupShots,
      JSON.stringify({
        id: 'x',
        visionVerified: true,
        verdict: 'pass',
        inspectedShots: ['x-663-light-initial.jpg', 'x-663-light-initial.jpg', 'x-663-light-initial.jpg'],
        scores: { faithfulness: 5, readability: 5, pedagogy: 5, aesthetics: 5 },
        findings: [],
        revisions: []
      })
    );
    assert.throws(() => execFileSync('python', ['-B', script, 'validate', covBundle, dupShots]));

    const upperBlocker = path.join(dir, 'upper.json');
    fs.writeFileSync(
      upperBlocker,
      JSON.stringify({
        id: 'x',
        visionVerified: true,
        verdict: 'pass',
        inspectedShots: ['a.jpg'],
        scores: { faithfulness: 5, readability: 5, pedagogy: 5, aesthetics: 5 },
        findings: [{ severity: 'BLOCKER', detail: 'bad' }],
        revisions: []
      })
    );
    assert.throws(() => execFileSync('python', ['-B', script, 'validate', bundle, upperBlocker]));

    const badJson = path.join(dir, 'broken.json');
    fs.writeFileSync(badJson, '{not-json');
    assert.throws(() => execFileSync('python', ['-B', script, 'validate', bundle, badJson]));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('C6 自定义 --id 连续两次写入保持原锚点，且 CDP 可信 keydown 能激活原生 button', async () => {
  const dir = tempCourse('custom-id-key');
  try {
    fs.writeFileSync(
      path.join(dir, '01.html'),
      '<!doctype html><html><body><p><a href="#fig-original">图 1-1</a></p><figure id="fig-original"><figcaption>占位</figcaption></figure></body></html>'
    );
    fs.writeFileSync(
      path.join(dir, 'w.html'),
      [
        '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>btn</title></head><body>',
        '<svg width="60" height="30" viewBox="0 0 60 30"><circle id="dot" cx="15" cy="15" r="8" fill="#3366cc"/></svg>',
        '<button id="inc" type="button">加一</button><span id="out">0</span>',
        '<script>let n=0;document.getElementById("inc").onclick=()=>{n+=1;document.getElementById("out").textContent=String(n);document.getElementById("dot").setAttribute("cx",String(15+n*12));};</script>',
        '</body></html>'
      ].join('\n')
    );
    fs.writeFileSync(
      path.join(dir, 'w.json'),
      JSON.stringify({
        version: 1,
        id: 'native-key',
        title: '原生按钮键盘回放',
        entry: 'w.html',
        fallback: '原生按钮响应 Enter 与 Space。',
        checks: [
          {
            name: 'Enter 与 Space 激活原生按钮',
            steps: [
              { action: 'keydown', selector: '#inc', value: 'Enter' },
              { action: 'text', selector: '#out', value: '1' },
              { action: 'keydown', selector: '#inc', value: ' ' },
              { action: 'text', selector: '#out', value: '2' }
            ]
          }
        ]
      })
    );
    const item = readVisual(dir, 'w.json');
    const report = await inspectVisual(item, { tones: ['light'] });
    assert.equal(report.ok, true, JSON.stringify(report.runs));
    const fig = visualFigure(item, { id: 'fig-original' });
    assert.match(fig, /^<figure id="fig-original" /);
    writeVisualIntoLesson(dir, '01.html', fig, 'fig-original');
    writeVisualIntoLesson(dir, '01.html', fig, 'fig-original');
    const updated = fs.readFileSync(path.join(dir, '01.html'), 'utf8');
    assert.match(updated, /<figure id="fig-original" data-zx-visual="/);
    assert.doesNotMatch(updated, /id="visual-native-key"/);
    assert.throws(() => visualFigure(item, { id: 'Bad_ID' }), /无效的图件 id/);
    const imgSrcsetError = validateVisualHtml(
      "<!doctype html><html><head><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';\"></head><body><img imagesrcset=\"https://leak.invalid/a.png\" imagesizes=\"100vw\"></body></html>",
      new Set()
    );
    assert.match(String(imgSrcsetError), /imagesrcset/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
