'use strict';
// Share one Chromium process but isolate local data for each scenario.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { makeCourse, lib } = require('./tools/helpers');
const ROOT = path.resolve(__dirname, '../..');
const lesson = '02-binary-search.html';
const button = (page, name) => page.getByRole('button', { name, exact: true });
let browser;
before(async () => {
  const options = process.env.ZX_BROWSER
    ? { executablePath: process.env.ZX_BROWSER }
    : fs.existsSync(chromium.executablePath())
      ? {}
      : { channel: 'chrome' };
  browser = await chromium.launch(options);
});
after(() => browser?.close());

async function open(t, file = lesson, width = 1440) {
  const page = await browser.newPage({
    viewport: { width, height: width < 600 ? 700 : 900 },
    hasTouch: width < 600,
    reducedMotion: 'reduce'
  });
  page.setDefaultTimeout(5500);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https?:/, (r) => {
    errors.push(r.request().url());
    return r.abort();
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.goto(pathToFileURL(path.resolve(ROOT, file)).href);
  await page.waitForSelector('html.zx-ready');
  return page;
}

async function annotate(page, action = '段落批注') {
  const p = page.locator('main section p:has(.zx-paragraph-action)').first();
  if (page.viewportSize().width < 600) await p.locator('.zx-paragraph-action').tap();
  else await p.click({ button: 'right' });
  await page.getByRole('menuitem', { name: action, exact: true }).click();
  await page.locator('.zx-note-rich .ProseMirror').first().waitFor();
  return p;
}

test('Focus borders stay fixed while long annotations scroll and reopen', async (t) => {
  const page = await open(t);
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  const violations = await page.evaluate(async () =>
    (await axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] })).violations.map((v) => v.id)
  );
  assert.deepEqual(violations, []);
  const p = await annotate(page);
  const editor = page.locator('.zx-note-rich .ProseMirror').first();
  await editor.press('Control+b');
  await page.keyboard.insertText('二分不变量');
  await editor.press('Control+b');
  await page.keyboard.insertText('保持区间的含义不变。'.repeat(80));
  await page.locator('.zx-note-status').filter({ hasText: '已保存' }).waitFor();
  const frame = page.locator('.zx-note-frame');
  async function scrollTo(top) {
    const metrics = await frame.evaluate((el, n) => {
      const viewport = el.firstElementChild;
      viewport.scrollTop = n;
      const rect = el.getBoundingClientRect(),
        ring = getComputedStyle(el, '::after');
      return {
        top: rect.top,
        bottom: rect.bottom,
        scroll: viewport.scrollTop,
        position: ring.position,
        inset: ring.inset,
        border: ring.borderTopStyle,
        inner: getComputedStyle(document.activeElement).outlineStyle
      };
    }, top);
    assert.equal(metrics.scroll, top);
    assert.equal(metrics.position, 'absolute');
    assert.equal(metrics.inset, '0px');
    assert.equal(metrics.border, 'solid');
    assert.equal(metrics.inner, 'none');
    return [metrics.top, metrics.bottom];
  }
  assert.deepEqual(await scrollTo(0), await scrollTo(420));
  await button(page, '预览').click();
  await page.locator('.zx-note-preview strong').waitFor();
  assert.deepEqual(await scrollTo(0), await scrollTo(180));
  await page.keyboard.press('Control+Alt+p');
  assert.equal(await page.locator('.zx-note-surface').evaluate((el) => el.scrollTop), 420);
  await button(page, '关闭').click();
  await p.locator('.zx-note-marker').click();
  await editor.locator('strong').filter({ hasText: '二分不变量' }).waitFor();
});

test('Markdown preview preserves selection, undo, references and editor shortcuts', async (t) => {
  const page = await open(t);
  await annotate(page);
  await button(page, 'Markdown').click();
  const cm = page.locator('[data-zx-source="cm6"]');
  await cm.focus();
  await page.keyboard.insertText('变量');
  await cm.press('Control+a');
  await cm.press('Control+b');
  await button(page, '预览').click();
  await page.locator('.zx-note-preview strong').waitFor();
  await button(page, 'Markdown').click();
  await cm.press('Control+z');
  assert.equal(await cm.textContent(), '变量');
  await cm.press('Control+Alt+2');
  assert.equal(await cm.textContent(), '## 变量');
  await cm.press('Control+k');
  await page.locator('.zx-note-link-form input').waitFor();
  assert.equal(await page.locator('.zx-dialog--search[open]').count(), 0);
  await page.keyboard.press('Escape');
  await cm.press('Control+a');
  await page.keyboard.insertText('[TOC]\n\n## 量级\n\n[参考][r] $x^2$[^a]\n\n[r]: #binary-demo\n\n[^a]: 二次方');
  await button(page, '扩展编辑区').click();
  await page.locator('[data-split] .zx-note-preview .katex').first().waitFor();
  await cm.press('Control+End');
  await page.keyboard.insertText('\n\n**同步预览**');
  await page.locator('[data-split] .zx-note-preview strong').filter({ hasText: '同步预览' }).waitFor();
  await cm.press('Control+Alt+p');
  const preview = page.locator('.zx-note-preview');
  await preview.locator('.zx-note-toc button').click();
  await preview.locator('.katex').first().waitFor();
  await preview.locator('sup button').click();
  assert.equal(await preview.locator('.zx-note-footnotes li:focus').count(), 1);
  assert.match(await preview.locator('a').getAttribute('href'), /#binary-demo$/);
  await preview.getByRole('button', { name: /返回脚注/ }).click();
  assert.equal(await preview.locator('sup button:focus').count(), 1);
  await button(page, '关闭').click();
  await page.locator('.zx-notebook[open]').waitFor({ state: 'hidden' });
});

test('Touch revisions require confirmation and can be reverted', async (t) => {
  const page = await open(t, lesson, 360);
  const p = await annotate(page, '编辑段落');
  const original = await p.innerText();
  await button(page, '扩展编辑区').click();
  await page.locator('.zx-note-insert summary').click();
  const box = await page.locator('.zx-note-insert > div').boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 360 && box.y + box.height <= 700, JSON.stringify(box));
  await page.keyboard.press('Escape');
  await button(page, 'Markdown').click();
  await page.locator('[data-zx-source="cm6"]').focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('我的**解释**。');
  assert.equal(await p.innerText(), original);
  await page.locator('.zx-note-status').filter({ hasText: '改写待应用' }).waitFor();
  await button(page, '应用改写').click();
  await p.locator('.zx-revision-content strong').waitFor();
  page.once('dialog', (d) => d.accept());
  await button(page, '撤销改写').click();
  await p.locator('.zx-revision-content').waitFor({ state: 'detached' });
  assert.equal(await p.innerText(), original);
});

test('An unselected frame is checked without advancing the lesson or disturbing a disclosure', async (t) => {
  const page = await open(t, '04-recursion.html', 320);
  const inspect = () => page.evaluate(lib('checkup').checkup, ['svg/arrow', 'svg/fact', 'svg/route', 'svg/reference']);
  assert.deepEqual(await inspect(), []);
  await page.locator('#fig-call-stack .zx-zoom-btn').click();
  const zoom = page.locator('.zx-dialog--lightbox[open] svg[data-drawing="wide"]');
  assert.equal(
    await zoom.evaluate(
      (svg) =>
        [...svg.querySelectorAll('[data-arrow]')].filter(
          (path) => document.getElementById(path.getAttribute('marker-end').slice(5, -1))?.ownerSVGElement === svg
        ).length
    ),
    5
  );
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const lesson = document.querySelector('main');
    const svg = lesson.querySelector('#fig-call-stack [data-drawing="compact"]');
    svg.querySelector('[data-arrow]').setAttribute('d', 'M78 142V93');
    svg.querySelector('[data-arrow="base one"]').setAttribute('d', 'M144 264H149V300H313V264H307');
    svg.querySelector('[data-fact]').setAttribute('opacity', '0');
    lesson.insertAdjacentHTML(
      'beforeend',
      `<details name="group"><summary>Trace</summary>
      <div class="tabs"><div data-tab="B" hidden><div class="stepper" data-step="1">
      <figure class="is-current"></figure><figure><svg viewBox="0 0 120 36">
        <defs><marker id="tip" orient="auto"><path d="M0 0L3 2L0 4Z"/></marker></defs>
        <path class="s-ink" d="M0 18H110" marker-end="url(#tip)"/><text x="10" y="22">Middle</text>
      </svg></figure></div></div></div></details>
      <figure id="tree-test"><ul class="tree"><li>A<ul><li>B</li></ul></li></ul>
      <div class="cells"><span data-label="Source address">A</span><span data-label="Destination address">B</span></div></figure>`
    );
  });
  const problems = await inspect();
  assert.ok(problems.some((p) => p.rule === 'svg/arrow' && p.message.includes('call3 call2')));
  assert.ok(problems.some((p) => p.rule === 'svg/arrow' && p.message.includes('Arrowhead')));
  assert.ok(problems.some((p) => p.rule === 'svg/fact'));
  assert.ok(
    problems.some((p) => p.rule === 'svg/route' && p.message.includes('step 2')),
    JSON.stringify(problems)
  );
  assert.equal(
    await page
      .locator('details[name="group"]:not([open]) [data-tab][hidden] [data-step="1"] figure.is-current')
      .count(),
    1
  );
  assert.ok(
    await page
      .locator('#tree-test')
      .evaluate(
        (el) =>
          getComputedStyle(el.querySelector('li')).textAlign === 'left' &&
          [...el.querySelectorAll('span')].every(
            (cell) => parseFloat(getComputedStyle(cell, '::after').width) <= cell.clientWidth
          )
      )
  );
});

test('Packed courses support responsive figures, search, printing and quizzes offline', async (t) => {
  const names = fs.readdirSync(ROOT).filter((s) => /^\d+.*\.html$/.test(s));
  const dir = makeCourse(
    Object.fromEntries([...names, 'course/course.js'].map((n) => [n, fs.readFileSync(path.join(ROOT, n))]))
  );
  const packed = lib('pack').pack(dir);
  assert.equal(packed.result.errors, 0);
  const page = await open(t, path.join(dir, packed.file), 390);
  await page.locator('.zx-row').nth(2).click();
  const fig = page.locator('#fig-growth');
  await fig.locator('svg[data-drawing="compact"]').waitFor();
  const plot = await fig.locator('svg[data-drawing="compact"]').boundingBox();
  const zoom = await fig.locator('.zx-zoom-btn').boundingBox();
  assert.ok(zoom.y >= plot.y + plot.height - 1, 'Zoom controls must not cover narrow SVG labels');
  await fig.locator('.zx-zoom-btn').click();
  await page.locator('.zx-dialog--lightbox[open] svg[data-drawing="wide"]').waitFor();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1366, height: 830 });
  await fig.locator('svg[data-drawing="wide"]').waitFor();
  await page.keyboard.press('/');
  await page.locator('.zx-dialog--search input').fill('猜数字');
  await page.locator('.zx-result').first().click();
  const binary = page.locator('#visual-binary');
  await binary.scrollIntoViewIfNeeded();
  await page.locator('#visual-binary.zx-visual-ready').waitFor();
  const widget = page.frameLocator('#visual-binary iframe');
  await widget.locator('#next').click();
  assert.equal(await widget.locator('#decision').textContent(), '11 ＜ 13');
  const snapshot = binary.locator('img[data-visual-snapshot]');
  assert.equal(await snapshot.isVisible(), false);
  await page.emulateMedia({ media: 'print' });
  assert.equal(await snapshot.isVisible(), true);
  assert.equal(await binary.locator('iframe').isVisible(), false);
  await page.emulateMedia({ media: 'screen' });
  const quiz = page.locator('.quiz').first();
  await quiz.locator('label.zx-opt').first().click();
  assert.equal(await quiz.locator('input').first().isChecked(), true);
  await button(quiz, '检查答案').click();
  assert.equal(await quiz.getAttribute('data-state'), 'right');
  await page.goBack();
  await fig.waitFor();
  await page.goForward();
  await quiz.waitFor();
  assert.equal(await quiz.getAttribute('data-state'), 'review');
  assert.equal(await quiz.locator('[data-mark]').count(), 0);
  assert.equal(await quiz.locator('.explain').isVisible(), false);
  await button(quiz, '查看答案').click();
  assert.equal(await quiz.locator('.explain').isVisible(), true);
  await button(quiz, '重做').click();
  await quiz.locator('label.zx-opt').nth(1).click();
  await button(quiz, '检查答案').click();
  assert.equal(await quiz.getAttribute('data-state'), 'wrong');
  await page.goBack();
  await fig.waitFor();
  await page.goForward();
  await quiz.waitFor();
  assert.equal(await quiz.locator('[data-mark]').count(), 0);
  assert.equal(await quiz.locator('.explain').isVisible(), false);
  await page.evaluate(() => ZHIXU.go(ZHIXU.file, 'zx-quiz-qnu0ayb'));
  await page.waitForFunction(() => Math.abs(document.querySelector('#qnu0ayb').getBoundingClientRect().top) < 180);
});
