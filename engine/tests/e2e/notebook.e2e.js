'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeCourse, newContext, open, noteSource, activeNoteSource, arrived, scratch, PACKED } = require('./harness');

const wide = { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' };
const phone = { viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', hasTouch: true };
const section = (content) => `<section id="part"><h2>小节</h2>${content}</section>`;
const buttons = (page, name) => page.getByRole('button', { name, exact: true });
const click = (page, name) => buttons(page, name).click();
const rich = (page) => page.locator('.zx-note-rich .ProseMirror');
const noteKey = (id) => `zhixu:course:${id}`;
const lectures = (page, id) => page.evaluate((key) => ZHIXU.read(key)?.notes, noteKey(id));
const close = (page) => page.locator('.zx-notebook[open]').getByRole('button', { name: '关闭', exact: true }).click();
const status = (page, label) => page.locator('.zx-note-status').filter({ hasText: label }).waitFor();
const notes = (page) => click(page, '本讲笔记');
const composingDraft = (area, text) =>
  area.evaluate((el, value) => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
    if (el.tagName === 'TEXTAREA') {
      el.value = value;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: value }));
      return;
    }
    const line = el.querySelector('.cm-line') || el;
    line.textContent = value;
    el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: value }));
  }, text);
const annotations = async (page) => {
  await notes(page);
  await click(page, '段落批注');
  await page.getByLabel('批注列表').waitFor();
};

async function downloaded(page, label) {
  const [download] = await Promise.all([page.waitForEvent('download'), click(page, label)]);
  const local = path.join(scratch('note-download'), 'exported');
  await download.saveAs(local);
  return fs.readFileSync(local, 'utf8');
}

async function onlineRequests(context) {
  const requests = [];
  await context.route(/^https?:/, (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  return requests;
}

test('无公式的真实课程按需加载 Markdown 编辑器，源码预览和即时排版复用离线 KaTeX', async () => {
  const root = makeCourse('rich-note', { 'a.html': section('<p>正文无公式。</p>') });
  const context = await newContext(wide);
  const requests = await onlineRequests(context);
  const page = await open(context, root, 'a.html');
  assert.deepEqual(await page.evaluate(() => [typeof ZHIXU.noteEditor, typeof window.katex]), [
    'undefined',
    'undefined'
  ]);
  await notes(page);
  await rich(page).waitFor();
  await page.evaluate(() => {
    window.originalKatex = window.katex;
  });
  const text =
    '# 推导\n\n行内 $x^2$。\n\n$$\n1+2=3\n$$\n\n|名|值|\n|---|---|\n|甲|2|\n\n- [x] 确认\n\n~~~js\nlet n = 2;\n~~~\n';
  await (await noteSource(page)).fill(text);
  await click(page, '预览');
  await page.getByLabel('笔记预览').locator('.katex').last().waitFor();
  assert.equal(await page.getByLabel('笔记预览').locator('.katex').count(), 2);
  await click(page, '即时排版');
  await rich(page).locator('.katex').last().waitFor();
  assert.equal(await rich(page).locator('.katex').count(), 2);
  assert.ok((await rich(page).locator('table').count()) > 0);
  await page.getByLabel('笔记主题').selectOption('latex-dark');
  await page.waitForFunction(() => {
    const active = document.querySelector('.zx-note-rich .cm-activeLineGutter');
    return active && getComputedStyle(active).backgroundColor === 'rgb(86, 88, 96)';
  });
  assert.equal(
    await rich(page)
      .locator('h1')
      .evaluate((title) => getComputedStyle(title).color === getComputedStyle(title.closest('.zx-note-surface')).color),
    true,
    'LaTeX Dark 的标题沿用笔记的文字颜色'
  );
  assert.deepEqual(
    await rich(page)
      .locator('.cm-activeLineGutter')
      .first()
      .evaluate((line) => {
        const style = getComputedStyle(line);
        return [style.backgroundColor, style.color];
      }),
    ['rgb(86, 88, 96)', 'rgb(234, 228, 216)'],
    'LaTeX Dark 的活动行号使用笔记配色'
  );
  assert.equal((await lectures(page, 'rich-note'))['a.html'], text);
  assert.equal(await page.evaluate(() => window.originalKatex === window.katex), true);
  assert.deepEqual(requests, []);
  assert.deepEqual(page.errors, []);
  await context.close();
});

test('即时排版键入粗体、撤销、换主题；翻讲保存原讲义', async () => {
  const root = makeCourse('rich-edit', { 'a.html': section('<p>甲。</p>'), 'b.html': section('<p>乙。</p>') });
  const context = await newContext(wide);
  const page = await open(context, root, 'a.html');
  await notes(page);
  await rich(page).waitFor();
  await rich(page).press('Control+b');
  await page.keyboard.insertText('第一项');
  assert.equal(await rich(page).locator('strong').textContent(), '第一项');
  await rich(page).press('Control+z');
  assert.equal(await rich(page).textContent(), '');
  await page.keyboard.insertText('保存目标');
  await page.getByLabel('笔记主题').selectOption('latex-dark');
  assert.equal(await page.locator('.zx-notebook').getAttribute('data-note-theme'), 'latex-dark');
  await page.locator('.zx-pager [rel="next"]').evaluate((link) => link.click());
  await arrived(page, 'b.html');
  assert.match((await lectures(page, 'rich-edit'))['a.html'], /保存目标/);
  assert.equal((await lectures(page, 'rich-edit'))['b.html'], undefined);
  await notes(page);
  assert.equal(await page.getByLabel('笔记主题').inputValue(), 'latex-dark');
  assert.deepEqual(page.errors, []);
  await context.close();
});

test('旧笔记逐字导出，预览保留原始 HTML 和远程图片文字，未知围栏不会吞掉下一条', async () => {
  const root = makeCourse('raw-note', { 'a.html': section('<p>正文。</p>') });
  const context = await newContext(wide);
  const requests = await onlineRequests(context);
  const original = '    缩进\r\n\r\n<span>手记</span>\r\n\r\n![图](https://example.invalid/image.png)\r\n';
  const page = await open(context, root, 'a.html');
  await page.evaluate(
    ([key, markdown]) => {
      ZHIXU.write(key, { notes: { 'a.html': markdown, 'retired.html': '~~~js\n旧讲草稿' } });
    },
    [noteKey('raw-note'), original]
  );
  await notes(page);
  await activeNoteSource(page);
  await click(page, '预览');
  const preview = page.getByLabel('笔记预览');
  await preview.waitFor();
  assert.match(await preview.textContent(), /<span>手记<\/span>/);
  assert.match(await preview.textContent(), /https:\/\/example\.invalid/);
  assert.equal(await preview.locator('img').count(), 0);
  assert.equal(await downloaded(page, '导出本条'), original);
  const all = await downloaded(page, '导出全部笔记');
  // C5: 笔记正文直接以可读 Markdown 输出（仅原文摘录用 > ），未闭合围栏整条包裹为 ~~~markdown。
  assert.ok(all.includes('    缩进'));
  assert.ok(all.includes('<span>手记</span>'));
  assert.ok(all.includes('![图](https://example.invalid/image.png)'));
  assert.match(all, /retired\.html[\s\S]+~~~~markdown\n~~~js\n旧讲草稿\n~~~~/);
  assert.equal((await lectures(page, 'raw-note'))['a.html'], original);
  assert.deepEqual(requests, []);
  assert.deepEqual(page.errors, []);
  await context.close();
});

test('键入 LaTeX 围栏和两种剪贴板语言元数据均进入源码保留代码', async () => {
  const root = makeCourse('note-latex', { 'a.html': section('<p>正文。</p>') });
  const context = await newContext(wide);
  const page = await open(context, root, 'a.html');
  await notes(page);
  await rich(page).waitFor();
  await rich(page).pressSequentially('~~~latex');
  assert.match(await rich(page).textContent(), /~~~latex/);
  await rich(page).press('Enter');
  const area = await activeNoteSource(page);
  assert.match(await area.inputValue(), /^~~~latex\n/);
  for (const type of ['metadata', 'html']) {
    await area.fill('');
    await click(page, '即时排版');
    await rich(page).waitFor();
    await rich(page).evaluate((el, origin) => {
      const clipboardData = new DataTransfer();
      if (origin === 'metadata') {
        clipboardData.setData('text/plain', 'x^2');
        clipboardData.setData('vscode-editor-data', '{"mode":"latex"}');
      } else {
        clipboardData.setData('text/html', '<pre data-language="LaTeX">x^2</pre>');
      }
      const paste = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(paste, 'clipboardData', { value: clipboardData });
      el.dispatchEvent(paste);
    }, type);
    const reopened = await activeNoteSource(page);
    assert.match(await reopened.inputValue(), /~~~latex\nx\^2\n~~~/, type);
  }
  assert.deepEqual(page.errors, []);
  await context.close();
});

test('引用和列表内键入 LaTeX 围栏时，续写与闭围栏保留容器前缀', async () => {
  const root = makeCourse('nested-latex', { 'a.html': section('<p>正文。</p>') });
  const context = await newContext(wide);
  const page = await open(context, root, 'a.html');
  await notes(page);
  for (const [markdown, expected] of [
    ['> before\n>\n> edit\n>\n> trailing\n', /> ~~~latex\n> E=mc\n> ~~~\n>\n> trailing/],
    ['- before\n- edit\n- trailing\n', /[*-] ~~~latex\n {2,}E=mc\n {2,}~~~\n[*-] trailing/]
  ]) {
    await (await noteSource(page)).fill(markdown);
    await click(page, '即时排版');
    const target = rich(page)
      .locator('p')
      .filter({ hasText: /^edit$/ });
    await target.evaluate((el) => {
      el.closest('[contenteditable]').focus();
      const range = document.createRange();
      range.selectNodeContents(el);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    });
    await page.keyboard.insertText('~~~latex');
    await page.keyboard.press('Enter');
    const source = await activeNoteSource(page);
    await page.keyboard.insertText('E=mc');
    assert.match(await source.inputValue(), expected);
  }
  assert.deepEqual(page.errors, []);
  await context.close();
});

test('组合输入时保留草稿，换模式、清除及应用内翻讲受写前守卫保护', async () => {
  const root = makeCourse('composition-note', { 'a.html': section('<p>甲。</p>'), 'b.html': section('<p>乙。</p>') });
  const context = await newContext(wide);
  const page = await open(context, root, 'a.html');
  page.on('dialog', (dialog) => dialog.accept());
  await notes(page);
  const source = await noteSource(page);
  await source.fill('已有笔记');
  await status(page, '已保存');
  await composingDraft(source, '组合中的笔记');
  await click(page, '即时排版');
  await status(page, '请先完成当前输入');
  assert.equal(await source.inputValue(), '组合中的笔记');
  await page.locator('.zx-pager [rel="next"]').evaluate((link) => link.click());
  assert.equal(await page.evaluate(() => ZHIXU.file), 'a.html');
  await click(page, '外观与设置');
  await click(page, '清除记录');
  await page.locator('.zx-status').filter({ hasText: '请先完成笔记输入' }).waitFor();
  assert.equal((await lectures(page, 'composition-note'))['a.html'], '已有笔记');
  await page.keyboard.press('Escape');
  await source.evaluate((el) => el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })));
  await page.waitForFunction((key) => ZHIXU.read(key)?.notes['a.html'] === '组合中的笔记', noteKey('composition-note'));
  await click(page, '即时排版');
  await rich(page).waitFor();
  assert.match(await rich(page).textContent(), /组合中的笔记/);
  await context.close();
});

test('单文件浏览器后退保存旧讲目标下的会话草稿', { skip: !PACKED && '单文件前进后退在同一文档' }, async () => {
  const root = makeCourse('history-draft', { 'a.html': section('<p>甲。</p>'), 'b.html': section('<p>乙。</p>') });
  const context = await newContext(wide);
  const page = await open(context, root, 'a.html');
  await page.locator('.zx-pager [rel="next"]').click();
  await arrived(page, 'b.html');
  await notes(page);
  const source = await noteSource(page);
  await source.fill('已保存的笔记');
  await status(page, '已保存');
  await composingDraft(source, '保留这份草稿');
  await page.goBack();
  await arrived(page, 'a.html');
  assert.equal((await lectures(page, 'history-draft'))['b.html'], '已保存的笔记');
  page.on('dialog', (dialog) => dialog.accept());
  await click(page, '外观与设置');
  await click(page, '清除记录');
  await page.waitForFunction(
    (key) =>
      !ZHIXU.read(key)?.notes?.['b.html'] &&
      document.querySelector('html.zx-ready') &&
      !document.querySelector('dialog:modal'),
    noteKey('history-draft')
  );
  await page.goForward();
  await arrived(page, 'b.html');
  await notes(page);
  assert.equal(await (await noteSource(page)).inputValue(), '保留这份草稿');
  await context.close();
});

async function addParagraph(page, index, text) {
  await openLocationBrowser(page);
  await page.getByLabel('选择段落').selectOption(String(index));
  await click(page, '写段落批注');
  await (await noteSource(page)).fill(text);
  await status(page, '已保存');
  await click(page, '返回批注列表');
  await page.getByLabel('批注列表').waitFor();
}

async function openLocationBrowser(page) {
  const summary = page.locator('.zx-note-locate:not([open]) > summary');
  if (await summary.isVisible()) await summary.click();
}

test('宽屏同节沿正文跟随两段批注，右栏手动浏览后可以恢复跟随', async () => {
  const filler = '<p>讨论保持同一输入，比较读者可以预测的不同轨迹。</p>'.repeat(20);
  const root = makeCourse('follow-notes', {
    'a.html': section(`<p id="first">第一段。</p>${filler}<p id="second">第二段。</p>${filler}`)
  });
  const context = await newContext(wide);
  const page = await open(context, root, 'a.html');
  await annotations(page);
  await openLocationBrowser(page);
  const selector = page.getByLabel('选择段落');
  await selector.selectOption('');
  await page.getByLabel('批注小节').selectOption('part');
  await addParagraph(page, 0, '**甲段**的批注');
  await addParagraph(page, 21, '乙段的批注');
  assert.equal(await page.locator('.zx-note-marker').count(), 2);

  const scrollParagraph = (id) =>
    page.locator(`#${id}`).evaluate((el) => scrollBy(0, el.getBoundingClientRect().top - 130));
  const current = (text) =>
    page.getByLabel('批注列表').locator('.zx-note-entry[aria-current="true"]').getByText(text).waitFor();
  await click(page, '跟随正文');
  await scrollParagraph('first');
  await current('的批注');
  await scrollParagraph('second');
  await current('乙段的批注');
  await page.getByLabel('批注列表').dispatchEvent('wheel');
  assert.equal(await buttons(page, '跟随正文').getAttribute('aria-pressed'), 'false');
  await scrollParagraph('first');
  await current('乙段的批注');
  await click(page, '跟随正文');
  await current('的批注');
  assert.deepEqual(page.errors, []);
  await context.close();
});

test('窄屏通过键盘选择未批注段落，跳原文先关闭模态并保留选定目标', async () => {
  const filler = '<p>先看一个可比较的步骤。</p>'.repeat(45);
  const root = makeCourse('phone-notes', {
    'a.html': section(`${filler}<p id="last">需要跳转的段落。</p>${filler}`)
  });
  const context = await newContext(phone);
  const page = await open(context, root, 'a.html');
  await annotations(page);
  assert.ok(await buttons(page, '跟随正文').isDisabled());
  await addParagraph(page, 45, '手机上的批注');
  await page.waitForSelector('.zx-note-entry');
  const before = await page.evaluate(() => scrollY);
  await page.setViewportSize({ width: 390, height: 470 });
  await click(page, '跳到原文');
  await page.waitForFunction(() => !document.querySelector('.zx-notebook[open]'));
  await page.waitForFunction((from) => scrollY > from + 200, before);
  assert.equal(
    await page.evaluate(() => document.querySelector('#last').getBoundingClientRect().top < innerHeight),
    true
  );
  assert.deepEqual(page.errors, []);
  await context.close();
});

test('删除一个同文段落后保留待重新定位，批注备份跨真实版本可回读并重绑', async () => {
  const sourceRoot = makeCourse('rebind-note', {
    'a.html': section('<p>上文甲。</p><p>相同句。</p><p>分界。</p><p>相同句。</p><p>下文乙。</p>')
  });
  const targetRoot = makeCourse('rebind-note', {
    'a.html': section('<p>分界。</p><p>相同句。</p><p>下文乙。</p><p id="next">新的位置。</p>')
  });
  const first = await newContext(wide);
  const origin = await open(first, sourceRoot, 'a.html');
  await annotations(origin);
  await addParagraph(origin, 1, '属于被删除的第一处');
  await origin.getByText('批注备份与导出', { exact: true }).click();
  const backup = await downloaded(origin, '备份批注');
  await first.close();

  const next = await newContext(wide);
  const page = await open(next, targetRoot, 'a.html');
  await annotations(page);
  await page.getByText('批注备份与导出', { exact: true }).click();
  await page.locator('.zx-note-transfer input').setInputFiles({
    name: 'annotations.json',
    mimeType: 'application/json',
    buffer: Buffer.from(backup)
  });
  await page.getByText('新增 1 条，已相同 0 条，冲突 0 条。').waitFor();
  await click(page, '仅导入新增');
  await status(page, '已导入批注');
  await page.getByText('待重新定位 · 相同句。', { exact: true }).waitFor();
  assert.equal(await page.locator('.zx-note-marker').count(), 0);
  await click(page, '编辑批注');
  await click(page, '重新定位');
  await page.getByLabel('重新定位到').selectOption({ label: '段落 · 新的位置。' });
  await click(page, '绑定到此处');
  await status(page, '已重新定位');
  assert.equal(await (await noteSource(page)).inputValue(), '属于被删除的第一处');
  await page.locator('#next .zx-note-marker').waitFor();
  assert.deepEqual(page.errors, []);
  await next.close();
});

test('两个讲义共享批注备份范围，导入确认会复核版本，清除再导回拒绝同 ID 的旧草稿', async () => {
  const root = makeCourse('annotation-cas', {
    'a.html': section('<p>甲。</p>'),
    'b.html': section('<p>乙。</p>')
  });
  const context = await newContext(wide);
  const a = await open(context, root, 'a.html');
  const b = await open(context, root, 'b.html');
  const other = await open(context, root, 'a.html');
  await annotations(a);
  await annotations(b);
  await Promise.all([addParagraph(a, 0, '甲初稿'), addParagraph(b, 0, '乙初稿')]);
  await b.getByText('批注备份与导出', { exact: true }).click();
  const backup = await downloaded(b, '备份批注');
  assert.deepEqual(
    JSON.parse(backup)
      .annotations.map(({ file }) => file)
      .sort(),
    ['a.html', 'b.html']
  );

  await annotations(other);
  await click(other, '编辑批注');
  const otherSource = await noteSource(other);
  await click(a, '编辑批注');
  const source = await noteSource(a);
  await Promise.all([source.fill('甲页的新稿'), otherSource.fill('同讲另一页的新稿')]);
  const savedBy = await Promise.race([status(a, '已保存').then(() => a), status(other, '已保存').then(() => other)]);
  const stale = savedBy === a ? other : a;
  await status(stale, '笔记在别处改过');
  assert.match(await (await activeNoteSource(stale)).inputValue(), /新稿/);

  const restore = async () => {
    await b.locator('.zx-note-transfer input').setInputFiles({
      name: 'annotations.json',
      mimeType: 'application/json',
      buffer: Buffer.from(backup)
    });
    await b.locator('.zx-note-import').waitFor();
  };
  await restore();
  await b.getByText('新增 0 条，已相同 1 条，冲突 1 条。').waitFor();
  await (await noteSource(savedBy)).fill('在确认导入前保存的最新稿');
  await status(savedBy, '已保存');
  await click(b, '新增并覆盖冲突');
  await b.getByText('批注刚刚有更新，已重新统计。', { exact: false }).waitFor();
  assert.match(await downloaded(b, '备份批注'), /在确认导入前保存的最新稿/);

  // The reimport recreates the same IDs. A still-open editor has the old token.
  b.on('dialog', (dialog) => dialog.accept());
  await click(b, '清除批注');
  await status(b, '已清除当前可读取的批注');
  await restore();
  await b.getByText('新增 2 条，已相同 0 条，冲突 0 条。').waitFor();
  await click(b, '仅导入新增');
  await status(b, '已导入批注');
  await (await noteSource(savedBy)).fill('清除前打开的旧草稿');
  await status(savedBy, '笔记在别处改过');
  assert.equal((await downloaded(b, '备份批注')).includes('清除前打开的旧草稿'), false);
  assert.deepEqual([a.errors, b.errors, other.errors], [[], [], []]);
  await context.close();
});
