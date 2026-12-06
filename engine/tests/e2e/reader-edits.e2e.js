'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { makeCourse, newContext, noteSource, activeNoteSource, open, scratch } = require('./harness');
const path = require('node:path');

const fixture = {
  'a.html':
    '<section id="paths"><h2>路径</h2><p id="target">原文有 <strong>重点</strong> 和 <span class="math">x^2</span>。</p><p>另一个段落。</p></section>'
};
const wide = { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' };
const action = (page, name) => page.getByRole('button', { name, exact: true });
const editor = (page) => page.locator('.zx-note-rich .ProseMirror').first();
const status = (page, text) => page.locator('.zx-note-status').filter({ hasText: text }).waitFor();
const anchor = (page) => page.locator('#target');

async function direct(page, label, touch = false) {
  if (touch) await anchor(page).getByRole('button', { name: '段落操作' }).tap();
  else await anchor(page).click({ button: 'right' });
  await page.getByRole('menuitem', { name: label, exact: true }).click();
  await editor(page).waitFor();
}

async function openJournal(page) {
  await action(page, '本讲笔记').click();
  await action(page, '整讲').click();
}

test('右键到批注两步，直接进入 Markdown 并可从原段标记重开', async () => {
  const root = makeCourse('direct-notes', fixture);
  const context = await newContext(wide);
  const page = await open(context, root, 'a.html');
  await direct(page, '段落批注');
  const [p, dialog] = await Promise.all([anchor(page).boundingBox(), page.locator('.zx-note-direct').boundingBox()]);
  assert.ok(dialog.x >= p.x + p.width - 1);
  const surface = await page.locator('.zx-note-surface').boundingBox();
  assert.ok(surface.height >= 170, `编辑区只有 ${surface.height} 像素`);
  await editor(page).press('Control+b');
  await page.keyboard.insertText('直接记下');
  await status(page, '已保存');
  assert.equal(await editor(page).locator('strong').textContent(), '直接记下');
  await action(page, '关闭').click();
  await anchor(page).locator('.zx-note-marker').click();
  await editor(page).locator('strong').filter({ hasText: '直接记下' }).waitFor();
  assert.deepEqual(page.errors, []);
  await context.close();
});

test('触屏两步打开段落私稿，显式应用，重开保留，原文可见可恢复', async () => {
  const root = makeCourse('own-revision', fixture);
  const context = await newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
  const page = await open(context, root, 'a.html');
  await direct(page, '编辑段落', true);
  assert.equal(await editor(page).locator('strong').textContent(), '重点');
  assert.ok((await editor(page).locator('.katex').count()) > 0);
  await (await noteSource(page)).fill('这是 **我的解释**，保留 $x^2$。');
  assert.match(await anchor(page).textContent(), /原文有/);
  await action(page, '应用改写').click();
  await status(page, '已应用改写');
  await anchor(page).locator('.zx-revision-content strong').waitFor();
  assert.equal(await anchor(page).locator('.zx-revision-content strong').textContent(), '我的解释');
  await action(page, '查看原文').click();
  assert.equal(await anchor(page).locator('.zx-revision-original').isVisible(), true);
  await page.reload();
  await page.waitForSelector('html.zx-ready');
  await anchor(page).locator('.zx-revision-content strong').waitFor();
  await direct(page, '编辑段落', true);
  page.once('dialog', (dialog) => dialog.accept());
  await action(page, '撤销改写').click();
  await page.waitForFunction(() => !document.querySelector('#target').hasAttribute('data-zx-revised'));
  assert.match(await anchor(page).innerText(), /原文有/);
  assert.deepEqual(page.errors, []);
  await context.close();
});

test('编辑中的链接、表格、源码快捷键与正文搜索彼此独立', async () => {
  const root = makeCourse('editor-actions', fixture);
  const context = await newContext(wide);
  const page = await open(context, root, 'a.html');
  await direct(page, '段落批注');
  await editor(page).press('Control+k');
  await page.getByLabel('链接地址').fill('https://example.invalid/course');
  await action(page, '插入链接').click();
  await editor(page).getByRole('link').waitFor();
  assert.equal(await editor(page).getByRole('link').getAttribute('href'), 'https://example.invalid/course');
  assert.equal(await page.locator('.zx-dialog--search[open]').count(), 0);
  await editor(page).press('Control+End');
  await editor(page).press('Enter');
  await editor(page).press('Alt+Shift+t');
  await editor(page).locator('table:visible').first().waitFor();
  await editor(page).press('Control+/');
  const cm = await activeNoteSource(page);
  assert.match(await cm.inputValue(), /\|/);
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.matches('#target .zx-paragraph-action'));
  await page.keyboard.press('Control+k');
  await page.locator('.zx-dialog--search[open]').waitFor();
  await context.close();
});

test('真实代码高亮与 Mermaid 图在 Rich 和只读预览中离线显示', async () => {
  const root = makeCourse('offline-diagrams', fixture);
  const context = await newContext(wide);
  const network = [];
  await context.route(/^https?:/, (route) => {
    network.push(route.request().url());
    return route.abort();
  });
  const page = await open(context, root, 'a.html');
  await direct(page, '段落批注');
  assert.equal(await page.evaluate(() => ZHIXU.mermaidPayload), undefined);
  await (
    await noteSource(page)
  ).fill('~~~python\ndef value():\n    return "read"\n~~~\n\n~~~mermaid\nflowchart LR\n A[开始] --> B[结束]\n~~~');
  await action(page, '即时排版').click();
  await editor(page).locator('.zx-code-keyword').first().waitFor();
  await editor(page).locator('.zx-note-diagram img').waitFor();
  await page.waitForFunction(() => document.querySelector('.zx-note-diagram img')?.naturalWidth > 0);
  await noteSource(page);
  await action(page, '预览').click();
  const preview = page.getByLabel('笔记预览');
  await preview.locator('.zx-code-keyword').first().waitFor();
  await preview.locator('.zx-note-diagram img').waitFor();
  assert.deepEqual(network, []);
  assert.deepEqual(page.errors, []);
  await context.close();
});

test('本讲与全课 Markdown 分层组织整讲、段落和个人改写', async () => {
  const root = makeCourse('combined-journal', fixture);
  const context = await newContext(wide);
  const page = await open(context, root, 'a.html');
  await openJournal(page);
  await (await noteSource(page)).fill('# 我的标题\n\n一整讲的笔记。');
  await status(page, '已保存');
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await direct(page, '段落批注');
  await (await noteSource(page)).fill('~~~\n段落批注未闭合');
  await status(page, '已保存');
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await direct(page, '编辑段落');
  await (await noteSource(page)).fill('这段我重新解释。');
  await action(page, '应用改写').click();
  await status(page, '已应用改写');
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await openJournal(page);
  for (const [label, section, leaf] of [
    ['导出本讲笔记', '##', '###'],
    ['导出全部笔记', '###', '####']
  ]) {
    const [download] = await Promise.all([page.waitForEvent('download'), action(page, label).click()]);
    const text = fs.readFileSync(await download.path(), 'utf8');
    assert.ok(text.includes(`${section} 整讲笔记`));
    assert.ok(text.includes(`${section} 路径`));
    assert.ok(text.includes(`${leaf} 第 1 段批注`));
    assert.ok(text.includes(`${leaf} 第 1 段 · 个人改写`));
    // C5: 仅原文摘录使用 > ，正文标题降级输出，未闭合围栏包裹为 ~~~~markdown。
    assert.match(text, /^> 原文摘录　/m);
    assert.ok(text.includes(`${section}# 我的标题`));
    assert.match(text, /~~~~markdown\n~~~\n段落批注未闭合\n~~~~/);
    assert.match(text, /^这段我重新解释。$/m);
  }
  await context.close();
});

test('R-01 / R-06a：插入菜单在 4 组窄窗与大字号视口中完全无裁切且全部按钮中心可命中', async () => {
  const root = makeCourse('insert-clip', fixture);
  const cases = [
    { width: 1280, height: 720, size: 17 },
    { width: 1280, height: 800, size: 21 },
    { width: 1440, height: 900, size: 21 },
    { width: 320, height: 720, size: 17 }
  ];
  for (const vp of cases) {
    const context = await newContext({ viewport: { width: vp.width, height: vp.height }, reducedMotion: 'reduce' });
    const page = await open(context, root, 'a.html');
    if (vp.size !== 17) {
      await page.evaluate((s) => {
        ZHIXU.write('zhixu:prefs', { ...ZHIXU.prefs(), size: s });
        ZHIXU.applyPrefs();
      }, vp.size);
    }
    await direct(page, '段落批注');
    const summary = page.locator('.zx-note-insert > summary');
    await summary.click();
    const menu = page.locator('.zx-note-insert > div');
    await menu.waitFor();
    const check = await page.evaluate(() => {
      const dlg = document.querySelector('.zx-notebook[open]').getBoundingClientRect();
      const box = document.querySelector('.zx-note-insert > div').getBoundingClientRect();
      const btns = [...document.querySelectorAll('.zx-note-insert > div > button:not([hidden])')];
      const misses = btns
        .filter((btn) => {
          const r = btn.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !hit || !btn.contains(hit);
        })
        .map((btn) => btn.textContent);
      return {
        leftClip: box.left < dlg.left - 1 || box.left < 0,
        rightClip: box.right > dlg.right + 1 || box.right > innerWidth + 1,
        count: btns.length,
        misses
      };
    });
    assert.ok(check.count >= 5, `${vp.width}@${vp.size} 应显示插入按钮`);
    assert.equal(check.leftClip, false, `${vp.width}@${vp.size} 插入菜单左裁切`);
    assert.equal(check.rightClip, false, `${vp.width}@${vp.size} 插入菜单右裁切`);
    assert.deepEqual(check.misses, [], `${vp.width}@${vp.size} 存在无法点中的按钮`);
    await context.close();
  }
});

test('R-02：真实讲义含旁注、术语 dfn、mark 与空引用链接的段落改写保真，切回原文无损', async () => {
  const richFixture = {
    'a.html': [
      '<section id="intro"><h2>引言</h2>',
      '<p id="rich-p">见<a href="#fig-demo"></a>，其中 <dfn data-def="用于检验的术语">不变式</dfn> 属于<mark>核心概念</mark><span class="note">作者旁注内容。</span>。</p>',
      '<figure id="fig-demo"><svg viewBox="0 0 10 10" role="img" aria-label="图"></svg><figcaption>示意图</figcaption></figure>',
      '</section>'
    ].join('\n')
  };
  const root = makeCourse('fidelity', richFixture);
  const context = await newContext(wide);
  const page = await open(context, root, 'a.html');
  await page.locator('#rich-p').click({ button: 'right', position: { x: 10, y: 10 } });
  await page.getByRole('menuitem', { name: '编辑段落', exact: true }).click();
  await editor(page).waitFor();
  const src = await noteSource(page);
  const initial = await src.inputValue();
  assert.match(initial, /\[图 1-1\]\(<#fig-demo>\)/, '空引用链接应带出可读编号而非 #fig-demo');
  await src.fill(initial.replace('属于', '正是'));
  await action(page, '应用改写').click();
  await status(page, '已应用改写');
  await page.locator('#rich-p .zx-revision-content').waitFor();
  const state = await page.evaluate(() => {
    const c = document.querySelector('#rich-p .zx-revision-content');
    return {
      linkText: c.querySelector('a')?.textContent,
      hasDfn: c.querySelectorAll('dfn').length,
      hasMark: c.querySelectorAll('mark').length,
      hasRef: c.querySelectorAll('sup.zx-ref').length,
      noteIds: document.querySelectorAll('#zx-note-1').length
    };
  });
  assert.equal(state.linkText, '图 1-1');
  assert.equal(state.hasDfn, 1);
  assert.equal(state.hasMark, 1);
  assert.equal(state.hasRef, 1);
  assert.equal(state.noteIds, 1, '旁注迁移不得复制重复 id');
  await action(page, '查看原文').click();
  assert.equal(await page.locator('#rich-p .zx-revision-original sup.zx-ref').count(), 1);
  assert.deepEqual(page.errors, []);
  await context.close();
});

test('R-02b / R-03 / C4：作者仅改链接目标时旧改写自动退回原文并提示，format 2 备份完整恢复', async () => {
  const v1Course = makeCourse('relink-rev', {
    'a.html':
      '<section id="s1"><h2>一</h2><p id="p">参考<a href="#s2">下节</a>。</p></section><section id="s2"><h2>二</h2><p>二。</p></section><section id="s3"><h2>三</h2><p>三。</p></section>'
  });
  const v2Course = makeCourse('relink-rev', {
    'a.html':
      '<section id="s1"><h2>一</h2><p id="p">参考<a href="#s3">下节</a>。</p></section><section id="s2"><h2>二</h2><p>二。</p></section><section id="s3"><h2>三</h2><p>三。</p></section>'
  });
  const ctx1 = await newContext(wide);
  const p1 = await open(ctx1, v1Course, 'a.html');
  await p1.locator('#p').click({ button: 'right', position: { x: 10, y: 10 } });
  await p1.getByRole('menuitem', { name: '编辑段落', exact: true }).click();
  await editor(p1).waitFor();
  await (await noteSource(p1)).fill('我的说明：参考[下节](<#s2>)。');
  await action(p1, '应用改写').click();
  await status(p1, '已应用改写');
  await action(p1, '查看批注列表').click();
  await p1.getByText('批注备份与导出', { exact: true }).click();
  const [dl] = await Promise.all([p1.waitForEvent('download'), action(p1, '备份批注').click()]);
  const local = path.join(scratch('rev-backup'), 'backup.json');
  await dl.saveAs(local);
  const json = fs.readFileSync(local, 'utf8');
  const parsed = JSON.parse(json);
  assert.equal(parsed.format, 2, '含个人改写时必须导出 format: 2');
  assert.equal(parsed.revisions.length, 1);
  assert.match(parsed.revisions[0].baseSourceHash, /^v1:/);
  await ctx1.close();

  const ctx2 = await newContext(wide);
  const p2 = await open(ctx2, v2Course, 'a.html');
  await action(p2, '本讲笔记').click();
  await action(p2, '段落批注').click();
  await p2.getByText('批注备份与导出', { exact: true }).click();
  await p2.locator('.zx-note-transfer input').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(json)
  });
  await p2.getByText('个人改写：新增 1 条', { exact: false }).waitFor();
  await action(p2, '仅导入新增').click();
  await status(p2, '已导入批注与个人改写');
  // 作者把链接从 #s2 改为 #s3，默认必须显示作者原文 (#s3) 并标记 stale！
  await p2.locator('#p[data-zx-revision-state="stale"]').waitFor();
  assert.match(await p2.locator('#p .zx-revision-original a').getAttribute('href'), /s3/);
  assert.equal(await p2.locator('#p .zx-revision-original').isVisible(), true);
  assert.equal(await p2.locator('#p .zx-revision-content').isVisible(), false);
  await action(p2, '核对改写').click();
  await p2.locator('.zx-revision-banner').waitFor();
  await action(p2, '确认并应用').click();
  await p2.locator('#p[data-zx-revised]').waitFor();
  assert.deepEqual(p2.errors, []);
  await ctx2.close();
});

test('R-04 / R-05 / M-01 / M-03：直达多条切换与删除、6层 Esc、Typora 标题方向、Ctrl+K 内链与搜索命中原文', async () => {
  const root = makeCourse('ux-suite', {
    'a.html': '<section id="s1"><h2>一</h2><p id="target">独特的原始关键词在这里。</p><p id="p2">第二段。</p></section>'
  });
  const context = await newContext(wide);
  const page = await open(context, root, 'a.html');
  await direct(page, '段落批注');
  await (await noteSource(page)).fill('第一条批注');
  await status(page, '已保存');
  await action(page, '+ 新建').click();
  await (await noteSource(page)).fill('第二条批注');
  await status(page, '已保存');
  await page
    .locator('.zx-direct-pager')
    .filter({ hasText: /第 [12] \/ 2 条/ })
    .waitFor();
  const firstLabel = await page.locator('.zx-direct-pager > span').textContent();
  await action(page, '下一条批注').click();
  await page.waitForFunction((prev) => {
    const text = document.querySelector('.zx-direct-pager > span')?.textContent || '';
    return /第 [12] \/ 2 条/.test(text) && text !== prev;
  }, firstLabel);
  // 切到源码后清空当前批注，自动删除不留空记录
  await (await noteSource(page)).fill('');
  await status(page, '内容已清空');
  await page.locator('.zx-direct-pager').filter({ hasText: '已有 1 条' }).waitFor();

  // Esc 分层：先关 linkForm，再关插入菜单，最后才关 notebook
  await action(page, '即时排版').click();
  await editor(page).waitFor();
  await editor(page).press('Control+k');
  await page.getByLabel('链接地址').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.getByLabel('链接地址').isVisible(), false);
  assert.equal(await page.locator('.zx-notebook[open]').count(), 1, '第一次 Esc 只关链接表单');

  await page.locator('.zx-note-insert > summary').click();
  await page.locator('.zx-note-insert[open]').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.zx-note-insert[open]').count(), 0);
  assert.equal(await page.locator('.zx-notebook[open]').count(), 1, '第二次 Esc 只关插入菜单');

  // Ctrl+K 支持课程内锚点链接
  await editor(page).press('Control+k');
  await page.getByLabel('链接地址').fill('#s1');
  await action(page, '插入链接').click();
  assert.equal(await editor(page).locator('a[href="#s1"]').count(), 1);

  // M-01 Typora 标题方向（即时排版）
  await (await noteSource(page)).fill('标题测试');
  await action(page, '即时排版').click();
  await editor(page).waitFor();
  await editor(page).click();
  await editor(page).press('Control+=');
  assert.equal(await editor(page).locator('h6').count(), 1, 'P + Ctrl+= -> H6');
  await editor(page).press('Control+2');
  await editor(page).press('Control+=');
  assert.equal(await editor(page).locator('h1').count(), 1, 'H2 + Ctrl+= -> H1');
  await editor(page).press('Control+-');
  assert.equal(await editor(page).locator('h2').count(), 1, 'H1 + Ctrl+- -> H2');
  await editor(page).press('Control+6');
  await editor(page).press('Control+-');
  assert.equal(await editor(page).locator('h6').count(), 0, 'H6 + Ctrl+- -> P');

  // M-02 Mermaid 随正文主题自动切换暗色，且支持 if x < a 与 mindmap 与 MathML
  await (
    await noteSource(page)
  ).fill(
    '~~~mmd\n---\ntitle: 条件\n---\nflowchart LR\n  A["if x < a"] --> B["$$\\\\frac{1}{2}$$"]\n~~~\n\n~~~mermaid\nmindmap\n  root((核心))\n    甲\n~~~'
  );
  await action(page, '预览').click();
  const preview = page.getByLabel('笔记预览');
  await page.waitForFunction(() => document.querySelectorAll('.zx-note-preview .zx-note-diagram img').length === 2);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await page.waitForFunction(
    () => document.querySelector('.zx-note-preview .zx-note-diagram')?.dataset.diagramTone === 'dark'
  );
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });

  // 关闭笔记，改写段落隐藏关键词，测试 R-06b 搜索提示“查看原文”
  await page.keyboard.press('Escape');
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await direct(page, '编辑段落');
  await (await noteSource(page)).fill('完全不同的个人表述。');
  await action(page, '应用改写').click();
  await status(page, '已应用改写');
  await page.keyboard.press('Escape');
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await page.keyboard.press('/');
  await page.getByRole('combobox', { name: '搜索' }).fill('原始关键词');
  await page.locator('.zx-result').first().waitFor();
  await page.keyboard.press('Enter');
  await page.locator('.zx-find-banner').waitFor();
  await page.locator('.zx-find-banner').getByRole('button', { name: '查看原文' }).click();
  assert.equal(await page.locator('#target .zx-revision-original').isVisible(), true);
  assert.equal(await page.evaluate(() => CSS.highlights.has('zx-find')), true);
  assert.deepEqual(page.errors, []);
  await context.close();
});

test('R-02 / C4 / C5 / C3 / Typora-A 终审回归：图号跳转、旁注就位与待定位、同段冲突、原文搜索、320x568 浮动条、语言列表焦点与源文保真', async () => {
  const root = makeCourse('lts-audit-reg', {
    'a.html': [
      '<section id="s1"><h2>一</h2>',
      '<p id="p-link">见<a href="#fig-scan"></a>，最多猜七次<span class="note">因为 2 的 7 次方等于 128。</span>，就一定能猜中。</p>',
      '<p id="p-search">蓝莓代号只在此处作者原文出现。</p>',
      '<p id="p-other">第二段原始正文不含该词。</p>',
      ...Array.from({ length: 18 }, (_, i) => `<p>占位正文第 ${i + 1} 段，用于拉长页面以检验图号跳转。</p>`),
      '<figure id="fig-scan"><svg viewBox="0 0 10 10" role="img" aria-label="图"></svg><figcaption>扫描图</figcaption></figure>',
      '</section>'
    ].join('\n')
  });

  // 1. R-02: packed/folder figure link jump without double-routing + inline margin note anchor + unplaced fallback.
  const ctx = await newContext(wide);
  const page = await open(ctx, root, 'a.html');
  await page.locator('#p-link').click({ button: 'right', position: { x: 10, y: 10 } });
  await page.getByRole('menuitem', { name: '编辑段落', exact: true }).click();
  await editor(page).waitFor();
  const src1 = await noteSource(page);
  const origMd = await src1.inputValue();
  await src1.fill(`${origMd} 读者只补这一句。`);
  await action(page, '应用改写').click();
  await status(page, '已应用改写');
  await page.locator('#p-link .zx-revision-content').waitFor();

  const linkAndNote = await page.evaluate(() => {
    const c = document.querySelector('#p-link .zx-revision-content');
    const a = c.querySelector('a');
    const ref = c.querySelector('sup.zx-ref');
    const prev = ref?.previousSibling?.textContent ?? '';
    const next = ref?.nextElementSibling?.classList.contains('zx-note')
      ? (ref.nextElementSibling.nextSibling?.textContent ?? '')
      : (ref?.nextSibling?.textContent ?? '');
    return {
      href: a?.getAttribute('href'),
      prev,
      next,
      unplaced: ref?.dataset.zxUnplaced ?? null,
      badge: c.querySelector('.zx-note-unplaced')?.textContent ?? null
    };
  });
  assert.doesNotMatch(linkAndNote.href || '', /a\.html\/a\.html/, '单文件路由不得重复拼接文件名');
  assert.ok(linkAndNote.prev.endsWith('最多猜七次'), `旁注应留在原句后，实际 prev=${linkAndNote.prev}`);
  assert.ok(linkAndNote.next.startsWith('，就一定能猜中。'), `旁注不得被挪到新句末，实际 next=${linkAndNote.next}`);
  assert.equal(linkAndNote.unplaced, null);
  assert.equal(linkAndNote.badge, null);

  await page.keyboard.press('Escape');
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await page.locator('#p-link .zx-revision-content a').click();
  await page.waitForFunction(() => {
    const reached = location.hash.endsWith('fig-scan') || globalThis.ZHIXU?.anchor?.() === 'fig-scan';
    const fig = document.getElementById('fig-scan');
    const inView = fig ? fig.getBoundingClientRect().top < innerHeight : false;
    return reached && inView;
  });
  assert.doesNotMatch(await page.evaluate(() => location.hash), /a\.html\/a\.html/);

  // Completely rewriting the paragraph loses anchor -> mark unplaced, clearing cleanly on 查看原文.
  await page.locator('#p-link').scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await page.locator('#p-link > .zx-paragraph-action').click();
  await page.getByRole('menuitem', { name: '编辑段落', exact: true }).click();
  await editor(page).waitFor();
  await (await noteSource(page)).fill('整段完全重写，不再保留原有词句。');
  await action(page, '应用改写').click();
  await status(page, '已应用改写');
  await page.locator('#p-link .zx-revision-content .zx-note-unplaced').waitFor();
  assert.equal(await page.locator('#p-link .zx-revision-content sup.zx-ref[data-zx-unplaced="1"]').count(), 1);
  assert.match(await page.locator('#p-link .zx-revision-content .zx-note-unplaced').innerText(), /原位置待定位/);
  await action(page, '查看原文').click();
  assert.equal(await page.locator('#p-link .zx-note-unplaced').count(), 0);
  assert.equal(await page.locator('#p-link .zx-revision-original sup.zx-ref[data-zx-unplaced]').count(), 0);

  // 2. C4: same-paragraph different-ID revision import must report conflict + orphan count.
  await action(page, '查看批注列表').click();
  await page.getByText('批注备份与导出', { exact: true }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), action(page, '备份批注').click()]);
  const exported = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  const conflictBackup = {
    ...exported,
    revisions: [
      { ...exported.revisions[0], id: 'f'.repeat(32), markdown: '另一台设备的独立改写。' },
      {
        id: 'e'.repeat(32),
        file: 'a.html',
        anchor: { ...exported.revisions[0].anchor, block: 'missing-para', quote: '已删除的旧段落。' },
        markdown: '待定位旧改写。'
      }
    ]
  };
  await page.locator('.zx-note-transfer input').setInputFiles({
    name: 'conflict.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(conflictBackup))
  });
  await page.getByText('个人改写：新增 1 条，已相同 0 条，冲突 1 条。', { exact: false }).waitFor();
  await page.getByText('待定位：改写 1 条', { exact: false }).waitFor();
  await action(page, '新增并覆盖冲突').click();
  await status(page, '已导入批注与个人改写');
  await page.locator('[data-revision-state="applied"]').waitFor();
  await page.locator('[data-revision-state="orphan"]').waitFor();
  assert.equal(await page.locator('[data-revision-state="applied"]').count(), 1);
  assert.equal(await page.locator('[data-revision-state="orphan"]').count(), 1);

  // 3. C4: author-index search must NOT highlight another paragraph's personal revision.
  await page.keyboard.press('Escape');
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await page.locator('#p-search').click({ button: 'right', position: { x: 10, y: 10 } });
  await page.getByRole('menuitem', { name: '编辑段落', exact: true }).click();
  await editor(page).waitFor();
  await (await noteSource(page)).fill('此处已替换为别的内容。');
  await action(page, '应用改写').click();
  await status(page, '已应用改写');
  await page.keyboard.press('Escape');
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await page.locator('#p-other').click({ button: 'right', position: { x: 10, y: 10 } });
  await page.getByRole('menuitem', { name: '编辑段落', exact: true }).click();
  await editor(page).waitFor();
  await (await noteSource(page)).fill('私人改写里也提到蓝莓代号。');
  await action(page, '应用改写').click();
  await status(page, '已应用改写');
  await page.keyboard.press('Escape');
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await page.keyboard.press('/');
  await page.getByRole('combobox', { name: '搜索' }).fill('蓝莓代号');
  await page.locator('.zx-result').first().waitFor();
  await page.keyboard.press('Enter');
  await page.locator('.zx-find-banner').waitFor();

  // 4. Typora full extensions + rich-edit source preservation + legacy ~strike~ + C5 collection export + C3 language picker Esc.
  await action(page, '本讲笔记').click();
  await action(page, '整讲').click();
  const typoraSamples = [
    ['水是 H~2~O；单独的下标：~2~。', (s) => s === '水是 H~2~O；单独的下标：~2~。 补记。'],
    [String.raw`公式 \(x^2+1\) 继续。`, (s) => s === String.raw`公式 \(x^2+1\) 继续。 补记。`],
    ['\\[\n\\frac{1}{2}\n\\]', (s) => s.startsWith('\\[\n\\frac{1}{2}\n\\]') && s.includes('补记。')],
    ['第一行<br/>第二行', (s) => s === '第一行<br/>第二行 补记。']
  ];
  for (const [before, checkAfter] of typoraSamples) {
    await (await noteSource(page)).fill(before);
    await action(page, '即时排版').click();
    await editor(page).waitFor();
    await editor(page).press('Control+End');
    await page.keyboard.insertText(' 补记。');
    await page.waitForFunction(() =>
      document.querySelector('.zx-note-rich .ProseMirror')?.textContent.includes('补记。')
    );
    const after = (await (await noteSource(page)).inputValue()).replace(/\n+$/, '');
    assert.ok(
      checkAfter(after),
      `Typora 编辑往返失真: before=${JSON.stringify(before)} after=${JSON.stringify(after)}`
    );
  }
  await (await noteSource(page)).fill('旧~删除线~仍生效。');
  await action(page, '预览').click();
  assert.equal(await page.locator('.zx-note-preview del').innerText(), '删除线');

  // Verify full Typora extension rendering in both preview and rich modes.
  const fullTypora = [
    '水是 H~2~O，单独 ~2~，上标 X^2^，高亮 ==key== 与 ==**重点**==。',
    '',
    '> [!NOTE]\n> 提示内容。',
    '',
    '> [!WARNING]\n> 警告内容。',
    '',
    String.raw`行内 \(x^2+1\) 与换行<br/>继续。`,
    '',
    '\\[\n\\frac{1}{2}\n\\]',
    '',
    '~~~math\n\\sum_{i=1}^n i\n~~~',
    '',
    '~~~sequence\nAlice->Bob: Hello\nBob-->Alice: Ok\n~~~',
    '',
    '~~~flow\nst=>start: Start\ne=>end: End\nst->e\n~~~'
  ].join('\n');
  await (await noteSource(page)).fill(fullTypora);
  await action(page, '预览').click();
  const prevPane = page.locator('.zx-note-surface > .zx-note-preview');
  await prevPane.locator('.zx-note-diagram img').nth(1).waitFor({ timeout: 8000 });
  const prevCheck = await prevPane.evaluate((el) => ({
    subs: [...el.querySelectorAll('sub')].map((n) => n.textContent),
    sups: [...el.querySelectorAll('sup')].map((n) => n.textContent),
    marks: [...el.querySelectorAll('mark')].map((n) => n.textContent),
    alerts: el.querySelectorAll('blockquote.markdown-alert[data-alert]').length,
    katex: el.querySelectorAll('.katex').length,
    katexDisplay: el.querySelectorAll('.katex-display').length,
    brs: el.querySelectorAll('br').length,
    diagrams: [...el.querySelectorAll('.zx-note-diagram img')].length
  }));
  assert.deepEqual(prevCheck.subs, ['2', '2']);
  assert.deepEqual(prevCheck.sups, ['2']);
  assert.deepEqual(prevCheck.marks, ['key', '重点']);
  assert.equal(prevCheck.alerts, 2);
  assert.ok(prevCheck.katex >= 3, JSON.stringify(prevCheck));
  assert.equal(prevCheck.katexDisplay, 2);
  assert.equal(prevCheck.brs, 1);
  assert.equal(prevCheck.diagrams, 2);

  await action(page, '即时排版').click();
  await editor(page).waitFor();
  await page.locator('.zx-note-rich .zx-note-diagram img').nth(1).waitFor({ timeout: 8000 });
  const richCheck = await editor(page).evaluate((el) => ({
    subs: [...el.querySelectorAll('sub')].map((n) => n.textContent),
    sups: [...el.querySelectorAll('sup')].map((n) => n.textContent),
    marks: [...el.querySelectorAll('mark')].map((n) => n.textContent),
    alerts: el.querySelectorAll('blockquote.markdown-alert[data-alert]').length,
    katex: el.querySelectorAll('.katex').length,
    katexDisplay: el.querySelectorAll('.katex-display').length,
    brs: el.querySelectorAll('br:not(.ProseMirror-trailingBreak)').length,
    diagrams: [...el.querySelectorAll('.zx-note-diagram img')].length
  }));
  assert.deepEqual(richCheck.subs, ['2', '2']);
  assert.deepEqual(richCheck.sups, ['2']);
  assert.deepEqual(richCheck.marks, ['key', '重点']);
  assert.equal(richCheck.alerts, 2);
  assert.ok(richCheck.katex >= 3, JSON.stringify(richCheck));
  assert.equal(richCheck.katexDisplay, 2);
  assert.equal(richCheck.brs, 1);
  assert.equal(richCheck.diagrams, 2);
  // Switching back without editing keeps original source verbatim (including ~~~sequence & ~~~flow).
  assert.equal(await (await noteSource(page)).inputValue(), fullTypora);

  // Code wrap & line-number persisted prefs via CM6 Compartment (defaults both true).
  const longCode = '~~~javascript\nconst s = "' + 'abcdefghij'.repeat(18) + '";\n~~~';
  await (await noteSource(page)).fill(longCode);
  await action(page, '预览').click();
  const wrapOn = await prevPane.locator('pre').evaluate((el) => el.scrollWidth <= el.clientWidth + 2);
  assert.equal(wrapOn, true, '默认开启代码折行');
  await action(page, 'Markdown').click();
  await page.locator('.zx-note-cm .cm-lineNumbers').waitFor();
  await page.locator('.zx-note-insert > summary').click();
  await page.locator('[data-note-pref="noteCodeWrap"]').click();
  await page.locator('[data-note-pref="noteCodeNumbers"]').click();
  await page.locator('.zx-note-insert > summary').click();
  assert.equal(
    await page.locator('.zx-note-cm .cm-lineNumbers').count(),
    0,
    '关闭行号后 CM6 Compartment 立即移除行号槽'
  );
  await action(page, '预览').click();
  const wrapOff = await prevPane.locator('pre').evaluate((el) => el.scrollWidth > el.clientWidth + 10);
  assert.equal(wrapOff, true, '关闭代码折行后长代码应横向滚动');
  // Restore defaults for subsequent steps
  await action(page, 'Markdown').click();
  await page.locator('.zx-note-insert > summary').click();
  await page.locator('[data-note-pref="noteCodeWrap"]').click();
  await page.locator('[data-note-pref="noteCodeNumbers"]').click();
  await page.locator('.zx-note-insert > summary').click();

  // C5: multi-line Setext heading + case-equivalent GFM footnote in real lecture collection export.
  await (await noteSource(page)).fill('跨两行的\n标题\n===\n\n读者脚注[^AB]。\n\n[^ab]: 本条说明。');
  await status(page, '已保存');
  await action(page, '段落批注').click();
  if (!(await page.locator('details.zx-note-transfer').evaluate((el) => el.open))) {
    await page.getByText('批注备份与导出', { exact: true }).click();
  }
  const [colDl] = await Promise.all([page.waitForEvent('download'), action(page, '导出本讲笔记').click()]);
  const colMd = fs.readFileSync(await colDl.path(), 'utf8');
  assert.match(colMd, /^### 跨两行的 标题$/m);
  assert.match(colMd, /\[\^AB-n1\]/);
  assert.match(colMd, /^\[\^ab-n1\]: 本条说明。$/m);

  // C3: code block language listbox Escape keeps focus inside notebook; second Escape closes it.
  await action(page, '整讲').click();
  await (await noteSource(page)).fill('~~~javascript\nconst a = 1;\n~~~');
  await action(page, '即时排版').click();
  const langBtn = page.locator('.milkdown-code-block .language-button').first();
  await langBtn.waitFor();
  await langBtn.click();
  const langInput = page.locator('.milkdown-code-block .search-input').first();
  await langInput.waitFor();
  await langInput.focus();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  assert.equal(await page.locator('.zx-notebook[open]').count(), 1, '首次 Esc 只关语言列表');
  const inBook = await page.evaluate(() =>
    Boolean(document.querySelector('.zx-notebook')?.contains(document.activeElement))
  );
  assert.equal(inBook, true, '关闭语言列表后焦点必须留在笔记窗内');
  await page.keyboard.press('Escape');
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  assert.deepEqual(page.errors, []);
  await ctx.close();

  // 5. C3: 320x568 short touch viewport selection floating toolbar has 6/6 clickable buttons.
  const narrowCtx = await newContext({ viewport: { width: 320, height: 568 }, hasTouch: true });
  const np = await open(narrowCtx, root, 'a.html');
  await action(np, '本讲笔记').click();
  await action(np, '整讲').click();
  await (await noteSource(np)).fill('第一行文字。\n第二行选中浮动工具加粗。');
  await action(np, '即时排版').click();
  await editor(np).waitFor();
  await np.evaluate(() => {
    const p =
      document.querySelector('.zx-note-rich .ProseMirror p:last-of-type') ||
      document.querySelector('.zx-note-rich .ProseMirror p');
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    let node;
    while (walker.nextNode()) node = walker.currentNode;
    const range = document.createRange();
    range.setStart(node, Math.max(0, node.length - 5));
    range.setEnd(node, node.length);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await np.locator('.milkdown-toolbar[data-show="true"]').waitFor();
  await np.waitForTimeout(120);
  const tb = await np.evaluate(() => {
    const bar = document.querySelector('.milkdown-toolbar[data-show="true"]');
    const dlg = document.querySelector('.zx-notebook').getBoundingClientRect();
    const btns = [...bar.querySelectorAll('button')];
    const hits = btns.map((btn) => {
      const r = btn.getBoundingClientRect();
      const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return Boolean(el && btn.contains(el));
    });
    const br = bar.getBoundingClientRect();
    return {
      count: btns.length,
      hits,
      insideDialog:
        br.top >= dlg.top - 1 && br.bottom <= dlg.bottom + 1 && br.left >= dlg.left - 1 && br.right <= dlg.right + 1
    };
  });
  assert.equal(tb.count, 6);
  assert.equal(tb.insideDialog, true);
  assert.deepEqual(tb.hits, [true, true, true, true, true, true], `320x568 浮动条应 6/6 可命中: ${JSON.stringify(tb)}`);
  assert.deepEqual(np.errors, []);
  await narrowCtx.close();

  // 6. H-04: multi-paragraph & block-level personal revision (valid HTML5 sibling, reload, toggle original, format 2 backup, collection export).
  const multiCtx = await newContext(wide);
  const mp = await open(multiCtx, root, 'a.html');
  await mp.locator('#p-other').scrollIntoViewIfNeeded();
  await mp.waitForTimeout(150);
  await mp.locator('#p-other > .zx-paragraph-action').click();
  await mp.getByRole('menuitem', { name: '编辑段落', exact: true }).click();
  await editor(mp).waitFor();
  const multiMd = [
    '改写第一段，保留 **要点** 与 H~2~O。',
    '',
    '- 列表项甲',
    '- 列表项乙',
    '',
    '> [!TIP]\n> 多段提示。',
    '',
    '$$\n\\frac{a}{b}\n$$'
  ].join('\n');
  await (await noteSource(mp)).fill(multiMd);
  await action(mp, '应用改写').click();
  await status(mp, '已应用改写');
  await mp.locator('#p-other[data-zx-revised-blocks] + .zx-revision-blocks').waitFor();
  const domShape = await mp.evaluate(() => {
    const p = document.querySelector('#p-other');
    const blocks = p.nextElementSibling;
    return {
      nestedBlocksInP: p.querySelectorAll('div, ul, ol, blockquote, pre, table').length,
      isSibling: Boolean(blocks?.classList.contains('zx-revision-blocks')),
      liCount: blocks?.querySelectorAll('li').length ?? 0,
      alertCount: blocks?.querySelectorAll('blockquote.markdown-alert[data-alert="tip"]').length ?? 0,
      katexDisplay: blocks?.querySelectorAll('.katex-display').length ?? 0,
      subText: blocks?.querySelector('sub')?.textContent ?? null
    };
  });
  assert.deepEqual(domShape, {
    nestedBlocksInP: 0,
    isSibling: true,
    liCount: 2,
    alertCount: 1,
    katexDisplay: 1,
    subText: '2'
  });
  await action(mp, '查看原文').click();
  assert.equal(await mp.locator('#p-other[data-zx-revised-blocks]').count(), 0);
  assert.equal(await mp.locator('#p-other + .zx-revision-blocks').isVisible(), false);
  await action(mp, '查看改写').click();
  await mp.locator('#p-other[data-zx-revised-blocks] + .zx-revision-blocks:visible').waitFor();
  await mp.reload();
  await mp.locator('html.zx-ready').waitFor({ state: 'attached' });
  await mp.locator('#p-other[data-zx-revised-blocks] + .zx-revision-blocks').waitFor();
  // Verify author search does NOT match revised block text
  await mp.keyboard.press('/');
  await mp.getByRole('combobox', { name: '搜索' }).fill('列表项甲');
  await mp.waitForTimeout(150);
  assert.equal(await mp.locator('.zx-result').count(), 0);
  assert.deepEqual(mp.errors, []);
  await multiCtx.close();
});

test('R3 回归：转义引用合集重解析、未闭合 HTML 注释隔离、Typora 撤销保真、flow 边标签、块改写着色与提示条插位', async () => {
  const { pathToFileURL } = require('node:url');
  const { markdownTree } = await import(pathToFileURL(path.resolve(__dirname, '../../src/editor/markdown.mjs')).href);
  const collect = (node, kind) =>
    (node.type === kind ? [node] : []).concat((node.children ?? []).flatMap((child) => collect(child, kind)));
  const downloadText = async (page, label) => {
    const [dl] = await Promise.all([page.waitForEvent('download'), action(page, label).click()]);
    const target = path.join(scratch('r3-dl'), `${Date.now()}-${Math.random().toString(16).slice(2)}.md`);
    await dl.saveAs(target);
    return fs.readFileSync(target, 'utf8');
  };

  const root = makeCourse('r3-reg', {
    'a.html': [
      '<section id="s1"><h2>一</h2>',
      '<p id="p-main">紫荆花唯一检索词在作者原文段落里。</p>',
      '<ul><li id="li-item">橄榄枝唯一检索词在列表项原文里。</li></ul>',
      '</section>'
    ].join('\n')
  });
  const ctx = await newContext(wide);
  const page = await open(ctx, root, 'a.html');

  // 1. P1-1: 转义方括号快捷/折叠引用下载合集后重解析仍命中定义
  await action(page, '本讲笔记').click();
  await action(page, '整讲').click();
  const refNote =
    String.raw`快捷引用 [A\]B]，折叠引用 [A\]B][]。` + '\n\n' + String.raw`[A\]B]: https://example.invalid/reference`;
  await (await noteSource(page)).fill(refNote);
  await status(page, '已保存');
  const refCollected = await downloadText(page, '导出本讲笔记');
  const refTree = markdownTree(refCollected);
  const refLinks = collect(refTree, 'linkReference');
  const refDefs = new Set(collect(refTree, 'definition').map((d) => d.identifier));
  assert.equal(refLinks.length, 2, `合集重解析应保留 2 处 linkReference:\n${refCollected}`);
  assert.ok(refLinks.every((r) => refDefs.has(r.identifier)));

  // 2. P1-3: 跨段新增 H~2~O + 全删 Ctrl+Z 撤销后仍保留未触碰段落 H\~2\~O
  await (await noteSource(page)).fill('独立前段。\n\n旧字面 H\\~2\\~O。');
  await action(page, '即时排版').click();
  const pm = editor(page);
  await pm.waitFor();
  assert.equal(await pm.locator('sub').count(), 0, '初始转义 H\\~2\\~O 不应渲染为 <sub>');
  assert.equal(await pm.locator('span[data-zx-typora-kind="sub-esc"]').count(), 1);
  await pm.press('Control+a');
  await pm.press('Backspace');
  await pm.press('Control+z');
  await page.waitForFunction(
    () => document.querySelectorAll('.zx-note-rich .ProseMirror span[data-zx-typora-kind="sub-esc"]').length === 1
  );
  assert.equal(await pm.locator('span[data-zx-typora-kind="sub-esc"]').count(), 1, '撤销后应恢复 typora_meta 标记');
  await pm.press('ArrowLeft');
  await pm.press('Control+Home');
  await page.waitForFunction(() => getSelection()?.isCollapsed === true);
  await page.keyboard.insertText('新增下标 H~2~O。 ');
  await page.waitForFunction(() =>
    document.querySelector('.zx-note-rich .ProseMirror')?.textContent.includes('新增下标')
  );
  assert.equal(await pm.locator('sub').count(), 1);
  const savedSub = await (await noteSource(page)).inputValue();
  assert.equal(savedSub.trim(), '新增下标 H~2~O。 独立前段。\n\n旧字面 H\\~2\\~O。');

  // 3. P1-3 多类扩展：加粗转义下标、单波浪旧删除线、\(a+b\)、\(x\)2、<br/>、转义与真实 GitHub Alert（含全删撤销）
  const richCombo = [
    '首段。',
    '',
    '加粗 **H\\~2\\~O**，旧删 ~删除线~，公式 \\(a+b\\)，系数 \\(x\\)2 项。',
    '',
    '第一行<br/>第二行',
    '',
    '> \\[!NOTE\\]',
    '> 字面引用。',
    '',
    '> [!TIP]',
    '> 真实提示。'
  ].join('\n');
  await (await noteSource(page)).fill(richCombo);
  await action(page, '即时排版').click();
  await pm.waitFor();
  assert.equal(await pm.locator('blockquote.markdown-alert[data-alert="tip"]').count(), 1);
  assert.equal(await pm.locator('blockquote.markdown-alert[data-alert="note"]').count(), 0);
  await pm.press('Control+a');
  await pm.press('Backspace');
  await pm.press('Control+z');
  await page.waitForFunction(
    () => document.querySelectorAll('.zx-note-rich .ProseMirror span[data-zx-typora-kind="sub-esc"]').length === 1
  );
  await pm.press('ArrowLeft');
  await pm.press('Control+Home');
  await page.waitForFunction(() => getSelection()?.isCollapsed === true);
  await page.keyboard.insertText('前插 H~2~O ');
  await page.waitForFunction(() => document.querySelector('.zx-note-rich .ProseMirror')?.textContent.includes('前插'));
  const savedCombo = await (await noteSource(page)).inputValue();
  assert.ok(savedCombo.includes('前插 H~2~O 首段。'), savedCombo);
  assert.ok(savedCombo.includes('**H\\~2\\~O**'), savedCombo);
  assert.ok(savedCombo.includes('~删除线~'), savedCombo);
  assert.ok(savedCombo.includes('\\(a+b\\)'), savedCombo);
  assert.ok(savedCombo.includes('\\(x\\)2'), savedCombo);
  assert.ok(savedCombo.includes('第一行<br/>第二行'), savedCombo);
  assert.ok(savedCombo.includes('> \\[!NOTE'), savedCombo);
  assert.ok(savedCombo.includes('> [!TIP]'), savedCombo);

  // 4. 顺修 #1 / #2: flow 边标签转义保留 | 与 ; 字面显示，且 \(x^2\)1 预览不误渲染公式
  await (
    await noteSource(page)
  ).fill(
    '系数 \\(x^2\\)1 项。\n\n~~~flow\nst=>start: Start\nc=>condition: Check\ne=>end: End\nst->c\nc(yes|ok;1)->e\n~~~'
  );
  await action(page, '预览').click();
  await page.waitForFunction(() => {
    const img = document.querySelector('.zx-note-surface > .zx-note-preview .zx-note-diagram img');
    return img && img.complete && img.naturalWidth > 10;
  });
  const previewCheck = await page.evaluate(() => {
    const pv = document.querySelector('.zx-note-surface > .zx-note-preview');
    const img = pv.querySelector('.zx-note-diagram img');
    const src = img?.getAttribute('src') || '';
    const svg = src.startsWith('data:image/svg+xml;base64,')
      ? new TextDecoder().decode(Uint8Array.from(atob(src.split(',')[1]), (c) => c.charCodeAt(0)))
      : decodeURIComponent(src.split(',')[1] || '');
    return {
      katexCount: pv.querySelectorAll('.katex').length,
      hasLiteralEdge: svg.includes('yes|ok;1')
    };
  });
  assert.deepEqual(previewCheck, { katexCount: 0, hasLiteralEdge: true });

  // 5. P1-2: 未闭合 HTML 注释不吞并本讲与全课合集中的后续批注
  await (await noteSource(page)).fill('整讲先写一行。\n\n<!-- 稍后继续');
  await status(page, '已保存');
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await page.locator('#p-main > .zx-paragraph-action').click();
  await page.getByRole('menuitem', { name: '段落批注', exact: true }).click();
  await (await noteSource(page)).fill('此批注应作为独立正文显示。');
  await status(page, '已保存');
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await action(page, '本讲笔记').click();
  await action(page, '整讲').click();
  const lessonMd = await downloadText(page, '导出本讲笔记');
  const courseMd = await downloadText(page, '导出全部笔记');
  assert.equal(
    collect(markdownTree(lessonMd), 'text').some((n) => n.value.includes('此批注应作为独立正文')),
    true
  );
  assert.equal(
    collect(markdownTree(courseMd), 'text').some((n) => n.value.includes('此批注应作为独立正文')),
    true
  );

  // 6. 顺修 #3 / #5 / #6: 块改写代码着色、同 ID 未应用草稿不误标冲突、隐藏命中提示条插位与右键菜单
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await page.locator('#p-main > .zx-paragraph-action').click();
  await page.getByRole('menuitem', { name: '编辑段落', exact: true }).click();
  await (await noteSource(page)).fill('块级改写首段。\n\n~~~js\nconst value = 42;\n~~~');
  await action(page, '应用改写').click();
  await status(page, '已应用改写');
  // 顺修 #6：同一改写继续修改但不应用，关闭暂存后导出本讲合集应标（草稿）而非（同段冲突）
  await (await noteSource(page)).fill('块级改写首段（未应用草稿）。\n\n~~~js\nconst value = 99;\n~~~');
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await action(page, '本讲笔记').click();
  await action(page, '整讲').click();
  const draftCollection = await downloadText(page, '导出本讲笔记');
  assert.ok(draftCollection.includes('（草稿）'), draftCollection);
  assert.equal(draftCollection.includes('（同段冲突）'), false, draftCollection);
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });

  const codeColors = await page.evaluate(() => {
    const kw = document.querySelector('#p-main + .zx-revision-blocks .zx-code-keyword');
    const blocks = document.querySelector('#p-main + .zx-revision-blocks');
    return {
      kwColor: kw ? getComputedStyle(kw).color : '',
      inkColor: blocks ? getComputedStyle(blocks).color : ''
    };
  });
  assert.ok(codeColors.kwColor && codeColors.kwColor !== codeColors.inkColor, JSON.stringify(codeColors));

  // 搜索命中 <p data-zx-revised-blocks> 隐藏原文 -> 提示条插在 .zx-revision-blocks 之后，右键仍可开菜单
  await page.keyboard.press('/');
  await page.getByRole('combobox', { name: '搜索' }).fill('紫荆花');
  await page.locator('.zx-result').first().waitFor();
  await page.keyboard.press('Enter');
  await page.locator('.zx-find-banner').waitFor();
  const pBannerOk = await page.evaluate(() => {
    const p = document.querySelector('#p-main');
    const blocks = p.nextElementSibling;
    return Boolean(
      blocks?.classList.contains('zx-revision-blocks') &&
      blocks.nextElementSibling?.classList.contains('zx-find-banner')
    );
  });
  assert.equal(pBannerOk, true);
  await page
    .locator('#p-main + .zx-revision-blocks p')
    .first()
    .click({ button: 'right', position: { x: 10, y: 8 } });
  await page.getByRole('menuitem', { name: '编辑段落', exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.zx-find-banner').getByRole('button', { name: '关闭提示' }).click();
  await page.locator('.zx-find-banner').waitFor({ state: 'hidden' });

  // 搜索命中 <li> 隐藏原文 -> 提示条插在 <li> 内部，<ul> 不得出现直接子 <p>
  await page.locator('#li-item > .zx-paragraph-action').click();
  await page.getByRole('menuitem', { name: '编辑段落', exact: true }).click();
  await (await noteSource(page)).fill('改写后的列表项内容。');
  await action(page, '应用改写').click();
  await status(page, '已应用改写');
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await page.keyboard.press('/');
  await page.getByRole('combobox', { name: '搜索' }).fill('橄榄枝');
  await page.locator('.zx-result').first().waitFor();
  await page.keyboard.press('Enter');
  await page.locator('#li-item > .zx-find-banner').waitFor();
  const liBannerOk = await page.evaluate(() => ({
    insideLi: Boolean(document.querySelector('#li-item > .zx-find-banner')),
    directPInUl: document.querySelectorAll('ul > p').length
  }));
  assert.deepEqual(liBannerOk, { insideLi: true, directPInUl: 0 });
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('R4 回归：双层引用多行定义/Setext 合集重解析，与失配暂停草稿重开/刷新关窗保护及显式确认', async () => {
  const { pathToFileURL } = require('node:url');
  const { markdownTree } = await import(pathToFileURL(path.resolve(__dirname, '../../src/editor/markdown.mjs')).href);
  const collect = (node, kind) =>
    (node.type === kind ? [node] : []).concat((node.children ?? []).flatMap((child) => collect(child, kind)));
  const resolvedRefs = (md) => {
    const t = markdownTree(md);
    const defs = new Map(collect(t, 'definition').map((d) => [d.identifier, d.url]));
    return collect(t, 'linkReference').filter((r) => defs.has(r.identifier));
  };
  const downloadText = async (page, label) => {
    const [dl] = await Promise.all([page.waitForEvent('download'), action(page, label).click()]);
    const target = path.join(scratch('r4-dl'), `${Date.now()}-${Math.random().toString(16).slice(2)}.md`);
    await dl.saveAs(target);
    return fs.readFileSync(target, 'utf8');
  };

  const root = makeCourse('r4-reg', {
    'a.html': '<section id="s1"><h2>一</h2><p id="p1">第一段作者原文。</p></section>'
  });
  const ctx = await newContext(wide);
  const page = await open(ctx, root, 'a.html');

  // 1. P1-A: 双层引用多行定义（快捷/折叠/完整）+ 转义方括号 + 嵌套多行 Setext 标题，本讲与全课合集全部命中
  await action(page, '本讲笔记').click();
  await action(page, '整讲').click();
  const nestedDoc = [
    String.raw`快捷引用 [A\]B]，折叠引用 [A\]B][]。`,
    '',
    String.raw`[A\]B]: https://example.invalid/escaped`,
    '',
    '> > 见 [前提 条件]、[前提 条件][] 与 [相关说明][前提 条件]。',
    '> >',
    '> > [前提',
    '> > 条件]: https://example.invalid/nested',
    '',
    '> > 第一句',
    '> > 第二句',
    '> > ====',
    '',
    '脚注[^fn]。',
    '',
    '[^fn]:',
    '    > 见 [脚注前提]、[脚注前提][] 与 [说明][脚注前提]。',
    '    >',
    '    > [脚注前提',
    '    > ]: https://example.invalid/fn-nested',
    '    >',
    '    > 脚注首行',
    '    > 脚注次行',
    '    > ====',
    '',
    '- > 列表首行',
    '      > 保留大于',
    '  > ====',
    '',
    '[tight]: https://example.invalid/tight',
    '紧接标题',
    '====',
    '',
    '见 [tight]。',
    '',
    '> 硬换行首\\',
    '> 硬换行次',
    '> ====',
    '',
    '制表脚注[^f2]。',
    '',
    '[^f2]: -\t> A',
    '        > B',
    '        > ===='
  ].join('\n');
  await (await noteSource(page)).fill(nestedDoc);
  await status(page, '已保存');
  const single = await downloadText(page, '导出本条');
  const chapter = await downloadText(page, '导出本讲笔记');
  const course = await downloadText(page, '导出全部笔记');
  assert.equal(single, nestedDoc);
  assert.equal(resolvedRefs(single).length, 9);
  assert.equal(resolvedRefs(chapter).length, 9, chapter);
  assert.equal(resolvedRefs(course).length, 9, course);
  assert.ok(chapter.includes('> > ### 第一句 第二句'), chapter);
  assert.ok(chapter.includes('    > ### 脚注首行 脚注次行'), chapter);
  assert.ok(chapter.includes('- > ### 列表首行 > 保留大于'), chapter);
  assert.ok(chapter.includes('### 紧接标题') && !chapter.includes('紧接标题='), chapter);
  assert.ok(chapter.includes('> ### 硬换行首 硬换行次'), chapter);
  assert.equal(
    collect(markdownTree(chapter), 'heading').some((h) => h.depth === 1 && JSON.stringify(h).includes('"A')),
    false,
    chapter
  );
  assert.equal(chapter.includes('前提 > 条件'), false, chapter);

  // 2. P1-B: 序列化失配暂停 -> 关窗 -> 重开 -> 富文本继续输入仍暂停 -> 关窗 -> 刷新重开关窗仍不覆盖 -> 切源码显式确认保存
  const committed = '原先保存的笔记。';
  const stored = () =>
    page.evaluate(() => ZHIXU.read(`zhixu:course:${window.ZHIXU_COURSE.id}`)?.notes?.[ZHIXU.file] ?? null);
  await (await noteSource(page)).fill(committed);
  await status(page, '已保存');
  assert.equal(await stored(), committed);

  await page.evaluate(() => {
    const api = ZHIXU.noteEditor;
    const mount = api.mount;
    let fired = false;
    api.mount = async (...args) => {
      const ed = await mount(...args);
      if (!ed?.readSafe) return ed;
      const real = ed.readSafe;
      ed.readSafe = () => {
        const res = real();
        if (!fired && res.markdown.includes('等待核对的编辑')) {
          fired = true;
          return { ok: false, markdown: res.markdown, reason: 'r4-e2e-injected-mismatch' };
        }
        return res;
      };
      return ed;
    };
  });
  await action(page, '即时排版').click();
  await editor(page).waitFor();
  await editor(page).press('Control+End');
  await page.keyboard.insertText('等待核对的编辑。');
  await status(page, '已暂停自动保存');
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  assert.equal(await stored(), committed, '首次关窗不得覆盖已保存笔记');

  // 重开后保持暂停态，未编辑直接关窗不得覆盖
  await action(page, '本讲笔记').click();
  await action(page, '整讲').click();
  await editor(page).waitFor();
  await status(page, '已暂停自动保存');
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  assert.equal(await stored(), committed, '重开未核对直接关窗不得覆盖已保存笔记');

  // 再次重开并在即时排版续写，仍保持暂停且不丢现稿；点确认先引导到 Markdown 源码
  await action(page, '本讲笔记').click();
  await action(page, '整讲').click();
  await editor(page).waitFor();
  await editor(page).press('Control+End');
  await page.keyboard.insertText('续写。');
  await status(page, '已暂停自动保存');
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  assert.equal(await stored(), committed, '富文本续写未在源码核对前不得覆盖已保存笔记');

  // 刷新页面后从 sessionStorage 恢复 blocked，关窗仍不覆盖；随后切源码显式确认保存
  await page.reload();
  await page.locator('html.zx-ready').waitFor({ state: 'attached' });
  await action(page, '本讲笔记').click();
  await action(page, '整讲').click();
  await editor(page).waitFor();
  await status(page, '已暂停自动保存');
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  assert.equal(await stored(), committed, '刷新后重开关窗仍不得覆盖已保存笔记');

  await action(page, '本讲笔记').click();
  await action(page, '整讲').click();
  await editor(page).waitFor();
  await action(page, '确认保存草稿').click();
  const srcBox = page.locator('.zx-note-cm [data-zx-source="cm6"]:visible,textarea.zx-notes:visible').first();
  await srcBox.waitFor();
  assert.equal(await stored(), committed, '首次点确认仅切至 Markdown 源码核对，尚未覆盖');
  assert.equal(await action(page, '确认保存草稿').isVisible(), true);

  // R5 P1: 暂停态下在 Markdown 源码继续编辑，应更新待确认草稿但保持暂停与确认按钮可见，不得自动覆盖已保存笔记
  await srcBox.focus();
  await srcBox.press('Control+End');
  await page.keyboard.insertText('稍后再核对前面的转义。');
  await page.waitForFunction(() =>
    (
      document.querySelector('.zx-note-cm')?.textContent ||
      document.querySelector('textarea.zx-notes')?.value ||
      ''
    ).includes('稍后再核对前面的转义。')
  );
  await page.waitForTimeout(500);
  assert.equal(await stored(), committed, '暂停态下修改 Markdown 源码不得自动覆盖已保存笔记');
  await status(page, '已暂停自动保存');
  assert.equal(await action(page, '确认保存草稿').isVisible(), true);
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  assert.equal(await stored(), committed, '暂停态下修改源码后关窗仍不得覆盖已保存笔记');

  // 重开后源码改动仍保留在待确认草稿中且继续暂停，直至显式点击确认保存
  await action(page, '本讲笔记').click();
  await action(page, '整讲').click();
  await srcBox.waitFor();
  await status(page, '已暂停自动保存');
  assert.equal(await action(page, '确认保存草稿').isVisible(), true);
  assert.ok((await (await noteSource(page)).inputValue()).includes('稍后再核对前面的转义。'));
  await action(page, '确认保存草稿').click();
  await status(page, '已保存');
  assert.equal(await action(page, '确认保存草稿').isVisible(), false);
  const finalSaved = await stored();
  assert.ok(
    finalSaved.includes('等待核对的编辑。') &&
      finalSaved.includes('续写。') &&
      finalSaved.includes('稍后再核对前面的转义。'),
    finalSaved
  );

  // 显式确认后恢复正常自动保存
  await srcBox.focus();
  await srcBox.press('Control+End');
  await page.keyboard.insertText('恢复自动保存。');
  await page.waitForFunction(() =>
    (ZHIXU.read(`zhixu:course:${window.ZHIXU_COURSE.id}`)?.notes?.[ZHIXU.file] ?? '').includes('恢复自动保存。')
  );

  // R6 P1: 同段存在批注 B（含失配暂停草稿）与 A，删除 A 后必须只清除 A，完整保留 B 的暂存草稿与暂停状态
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await page.locator('#p1 > .zx-paragraph-action').click();
  await page.getByRole('menuitem', { name: '段落批注', exact: true }).click();
  await (await noteSource(page)).fill('应当保留的批注B。');
  await status(page, '已保存');
  await page.locator('.zx-direct-pager').getByText('第 1 / 1 条').waitFor();
  await action(page, '+ 新建').click();
  await page.locator('.zx-direct-pager').getByText('新批注（已有 1 条）').waitFor();
  await (await noteSource(page)).fill('应当删除的批注A。');
  await status(page, '已保存');
  await page
    .locator('.zx-direct-pager')
    .getByText(/第 [12] \/ 2 条/)
    .waitFor();
  await page.evaluate(() => {
    const api = ZHIXU.noteEditor;
    const mount = api.mount;
    let fired = false;
    api.mount = async (...args) => {
      const ed = await mount(...args);
      if (!ed?.readSafe) return ed;
      const real = ed.readSafe;
      ed.readSafe = () => {
        const res = real();
        if (!fired && res.markdown.includes('未确认的独立草稿')) {
          fired = true;
          return { ok: false, markdown: res.markdown, reason: 'r6-sibling-delete-mismatch' };
        }
        return res;
      };
      return ed;
    };
  });
  await page.getByRole('button', { name: '上一条批注' }).click();
  await editor(page).waitFor();
  await page.waitForFunction(() =>
    (document.querySelector('.zx-note-rich .ProseMirror')?.textContent || '').includes('应当保留的批注B')
  );
  await editor(page).press('Control+End');
  await page.keyboard.insertText('未确认的独立草稿。');
  await status(page, '已暂停自动保存');
  const readDrafts = () =>
    page.evaluate(() => ZHIXU.read(`zhixu:drafts:${window.ZHIXU_COURSE.id}`, 'sessionStorage') ?? []);
  const bDraftBefore = (await readDrafts()).find(([, v]) => v.markdown?.includes('未确认的独立草稿'));
  assert.ok(bDraftBefore && bDraftBefore[1].blocked === true, 'B 应存在带 blocked: true 的暂存草稿');

  // 切到 A 并删除 A
  await page.getByRole('button', { name: '下一条批注' }).click();
  await editor(page).waitFor();
  await page.waitForFunction(() =>
    (document.querySelector('.zx-note-rich .ProseMirror')?.textContent || '').includes('应当删除的批注A')
  );
  page.once('dialog', (d) => d.accept());
  await page.locator('.zx-direct-pager').getByRole('button', { name: '删除这条', exact: true }).click();
  await page.locator('.zx-direct-pager').getByText('第 1 / 1 条').waitFor();
  await status(page, '已暂停自动保存');
  assert.equal(await action(page, '确认保存草稿').isVisible(), true);
  assert.deepEqual(
    (await readDrafts()).find(([k]) => k === bDraftBefore[0]),
    bDraftBefore,
    '删除 A 后 B 的暂存草稿必须逐字段一致'
  );
  const bAfterExport = await downloadText(page, '导出本条');
  assert.ok(bAfterExport.includes('未确认的独立草稿。'), bAfterExport);

  // 关窗重开 B，现稿与暂停状态仍保留，且 A 已彻底删除
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await page.locator('#p1 > .zx-note-marker').click();
  await page.locator('.zx-direct-pager').getByText('第 1 / 1 条').waitFor();
  await status(page, '已暂停自动保存');
  assert.equal(await action(page, '确认保存草稿').isVisible(), true);
  const bReopenedExport = await downloadText(page, '导出本条');
  assert.equal(bReopenedExport, bAfterExport);

  // R6b M-01: 新建个人改写首次应用后，note.key 立即迁移为 UUID 键；不关窗续写关窗重开可恢复，撤销改写不复活幽灵草稿
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  await page.locator('#p1 > .zx-paragraph-action').click();
  await page.getByRole('menuitem', { name: '编辑段落', exact: true }).click();
  await (await noteSource(page)).fill('首次应用正文。');
  await action(page, '应用改写').click();
  await status(page, '已应用改写');
  // 不关窗继续二改（未应用），关窗后重开应恢复二改草稿
  await (await noteSource(page)).fill('首次应用正文。紧接着的二改草稿。');
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  const revDraftKeys = (await readDrafts()).map(([k]) => k).filter((k) => k.startsWith('revision:'));
  assert.equal(revDraftKeys.length, 1, JSON.stringify(revDraftKeys));
  assert.match(revDraftKeys[0], /^revision:[^:]+:[0-9a-f]{32}$/);
  await page.locator('#p1 > .zx-paragraph-action').click();
  await page.getByRole('menuitem', { name: '编辑段落', exact: true }).click();
  await editor(page).waitFor();
  assert.ok((await (await noteSource(page)).inputValue()).includes('紧接着的二改草稿。'));
  // 撤销改写应彻底清理草稿，不得复活幽灵草稿或伪冲突
  page.once('dialog', (d) => d.accept());
  await action(page, '撤销改写').click();
  await editor(page).waitFor();
  await page.waitForFunction(() =>
    (document.querySelector('.zx-note-rich .ProseMirror')?.textContent || '').includes('第一段作者原文。')
  );
  assert.equal((await readDrafts()).filter(([k]) => k.startsWith('revision:')).length, 0);

  // R7 P1: 同段存在未应用本地改写草稿（base: null、独立 ID）时，导入两条冲突改写并「以此稿替换」只清除实际删除 ID 的暂存，逐字段保留本地未应用草稿且仍可导出
  const localUnapplied = '本地独立改写草稿，尚未应用。';
  const primaryDraftText = '被替换主稿的未应用草稿。';
  await (await noteSource(page)).fill(localUnapplied);
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  const localDraftBefore = (await readDrafts()).find(([, v]) => v.markdown === localUnapplied);
  assert.ok(localDraftBefore && localDraftBefore[1].base === null, '应存在 base: null 的本地未应用草稿');
  const p1Anchor = localDraftBefore[1].target.anchor;
  const id1 = '1'.repeat(32);
  const id2 = '2'.repeat(32);
  const r7Course = await page.evaluate(() => window.ZHIXU_COURSE.id);
  const r7Revisions = [
    { id: id1, file: 'a.html', anchor: p1Anchor, markdown: '备份中的第一份改写。' },
    {
      id: id2,
      file: 'a.html',
      anchor: { ...p1Anchor, block: '', duplicated: false, revision: 'historical1' },
      markdown: '备份中的第二份改写。'
    }
  ];
  await action(page, '本讲笔记').click();
  await action(page, '段落批注').click();
  const transfer = page.getByText('批注备份与导出', { exact: true });
  await transfer.click();
  await page.locator('.zx-note-transfer input').setInputFiles({
    name: 'r7-conflict-revisions.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({ app: 'zhixu-annotations', format: 2, course: r7Course, annotations: [], revisions: r7Revisions })
    )
  });
  await page.getByText('个人改写：新增 2 条，已相同 0 条，冲突 0 条。', { exact: false }).waitFor();
  await action(page, '仅导入新增').click();
  await status(page, '已导入批注与个人改写');
  const conflictCard = page.locator('[data-revision-state="conflict"]');
  await conflictCard.waitFor();
  const conflictId = await conflictCard.getAttribute('data-revision');
  const primaryId = conflictId === id1 ? id2 : id1;
  const expectedWinner = conflictId === id1 ? '备份中的第一份改写。' : '备份中的第二份改写。';

  // 同时在即将被替换的主稿上留下暂存草稿，验证替换后主稿草稿被清除而本地未应用草稿与同段批注草稿均保留
  await page.locator(`[data-revision="${primaryId}"]`).getByRole('button', { name: '核对改写', exact: true }).click();
  await editor(page).waitFor();
  await (await noteSource(page)).fill(primaryDraftText);
  await action(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  assert.ok(
    (await readDrafts()).some(([k, v]) => k === `revision:a.html:${primaryId}` && v.markdown === primaryDraftText)
  );

  await action(page, '本讲笔记').click();
  await action(page, '段落批注').click();
  await conflictCard.getByRole('button', { name: '核对改写', exact: true }).click();
  await editor(page).waitFor();
  page.once('dialog', (d) => d.accept());
  await action(page, '以此稿替换').click();
  await status(page, '已替换当前个人改写');

  const draftsAfterReplace = await readDrafts();
  assert.equal(
    draftsAfterReplace.some(([k]) => k === `revision:a.html:${primaryId}`),
    false,
    '被替换主稿的暂存草稿应已清除'
  );
  assert.equal(
    draftsAfterReplace.some(([k]) => k === `revision:a.html:${conflictId}`),
    false,
    '已应用的备用稿不应残留暂存草稿'
  );
  assert.deepEqual(
    draftsAfterReplace.find(([k]) => k === localDraftBefore[0]),
    localDraftBefore,
    '独立 ID 的本地未应用改写草稿必须逐字段保留'
  );
  assert.deepEqual(
    draftsAfterReplace.find(([k]) => k === bDraftBefore[0]),
    bDraftBefore,
    '同段批注 B 的暂停草稿必须逐字段保留'
  );

  await action(page, '查看批注列表').click();
  await page.locator(`[data-revision="${conflictId}"]`).waitFor();
  if (!(await action(page, '导出本讲笔记').isVisible())) await transfer.click();
  const chapterAfterReplace = await downloadText(page, '导出本讲笔记');
  assert.ok(chapterAfterReplace.includes(localUnapplied), chapterAfterReplace);
  assert.ok(chapterAfterReplace.includes(expectedWinner), chapterAfterReplace);
  assert.equal(chapterAfterReplace.includes(primaryDraftText), false, chapterAfterReplace);

  // R8 P1: 第二标签页短暂占用 IndexedDB 写事务期间，「以此稿替换」与旧版改写「确认并应用」接受的续写不得被提交完成清除，且正文仅应用已确认快照
  const lockRevisionStore = async (holder) => {
    await holder.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const openReq = indexedDB.open('zhixu-reader-revisions', 1);
          openReq.onerror = () => reject(openReq.error);
          openReq.onsuccess = () => {
            const db = openReq.result;
            const started = performance.now();
            const tx = db.transaction('revisions', 'readwrite');
            const store = tx.objectStore('revisions');
            let stop = false;
            window.__zxReleaseRevLock = () => {
              stop = true;
            };
            window.__zxRevLockDone = new Promise((done) =>
              tx.addEventListener(
                'complete',
                () => {
                  db.close();
                  done();
                },
                { once: true }
              )
            );
            const pump = () => {
              const req = store.count();
              req.onsuccess = () => {
                if (!stop && performance.now() - started < 12000) pump();
                resolve();
              };
              req.onerror = () => reject(req.error);
            };
            pump();
          };
        })
    );
  };
  const runQueuedApply = async ({ label, replacing, addition }) => {
    const field = await noteSource(page);
    const submitted = await downloadText(page, '导出本条');
    const expectedAfter = submitted + addition;
    const completion = replacing ? '已替换当前个人改写' : '已应用改写';
    const holder = await ctx.newPage();
    await holder.goto(page.url());
    await holder.locator('html.zx-ready').waitFor({ state: 'attached' });
    await page.bringToFront();
    await lockRevisionStore(holder);
    let midExport = '';
    let doneTooEarly = false;
    try {
      if (replacing) page.once('dialog', (d) => d.accept());
      await action(page, label).click();
      await field.fill(expectedAfter);
      midExport = await downloadText(page, '导出本条');
      doneTooEarly = await page.locator('.zx-note-status').filter({ hasText: completion }).isVisible();
    } finally {
      await holder.evaluate(() => {
        window.__zxReleaseRevLock?.();
        return window.__zxRevLockDone;
      });
      await holder.close();
    }
    assert.equal(midExport, expectedAfter);
    assert.equal(doneTooEarly, false);
    await status(page, completion);
    const visibleText = await page.locator('#p1 .zx-revision-content').textContent();
    assert.ok(visibleText.includes(submitted) && !visibleText.includes(addition), visibleText);
    assert.equal(await downloadText(page, '导出本条'), expectedAfter);
    await action(page, '关闭').click();
    await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
    await page.locator('#p1 > .zx-paragraph-action').click();
    await page.getByRole('menuitem', { name: '编辑段落', exact: true }).click();
    await editor(page).waitFor();
    assert.equal(await downloadText(page, '导出本条'), expectedAfter);
    assert.equal((await page.locator('.zx-note-status').textContent()).includes('别处改过'), false);
    // 撤销当前已保存改写，为下一组准备干净状态
    page.once('dialog', (d) => d.accept());
    await action(page, '撤销改写').click();
    await editor(page).waitFor();
    await action(page, '关闭').click();
    await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
  };

  // (a) 冲突替换排队续写：再导入一条同段冲突改写 id3，点击「以此稿替换」并在写入排队期间续写
  const id3 = '3'.repeat(32);
  await page.locator('.zx-note-transfer input').setInputFiles({
    name: 'r8-conflict.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        app: 'zhixu-annotations',
        format: 2,
        course: r7Course,
        annotations: [],
        revisions: [
          {
            id: id3,
            file: 'a.html',
            anchor: { ...p1Anchor, block: '', duplicated: false, revision: 'historical3' },
            markdown: '第三份替换改写。'
          }
        ]
      })
    )
  });
  await page.getByText('个人改写：新增 1 条，已相同 0 条，冲突 0 条。', { exact: false }).waitFor();
  await action(page, '仅导入新增').click();
  await status(page, '已导入批注与个人改写');
  await page.locator(`[data-revision="${id3}"][data-revision-state="conflict"]`).waitFor();
  await page.locator(`[data-revision="${id3}"]`).getByRole('button', { name: '核对改写', exact: true }).click();
  await editor(page).waitFor();
  await runQueuedApply({ label: '以此稿替换', replacing: true, addition: '等待替换时的续写。' });
  assert.deepEqual(
    (await readDrafts()).find(([k]) => k === localDraftBefore[0]),
    localDraftBefore,
    '排队替换后本地未应用独立草稿仍须逐字段保留'
  );

  // (b) 旧版缺少语义指纹的改写「确认并应用」排队续写
  const id4 = '4'.repeat(32);
  await action(page, '本讲笔记').click();
  await action(page, '段落批注').click();
  if (!(await action(page, '备份批注').isVisible())) await transfer.click();
  await page.locator('.zx-note-transfer input').setInputFiles({
    name: 'r8-legacy.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        app: 'zhixu-annotations',
        format: 2,
        course: r7Course,
        annotations: [],
        revisions: [{ id: id4, file: 'a.html', anchor: p1Anchor, markdown: '旧版待核对改写。' }]
      })
    )
  });
  await page.getByText('个人改写：新增 1 条，已相同 0 条，冲突 0 条。', { exact: false }).waitFor();
  await action(page, '仅导入新增').click();
  await status(page, '已导入批注与个人改写');
  await page.locator(`[data-revision="${id4}"][data-revision-state="unverified"]`).waitFor();
  await page.locator(`[data-revision="${id4}"]`).getByRole('button', { name: '核对改写', exact: true }).click();
  await editor(page).waitFor();
  await runQueuedApply({ label: '确认并应用', replacing: false, addition: '等待确认时的续写。' });
  assert.deepEqual(page.errors, []);
  await ctx.close();
});
