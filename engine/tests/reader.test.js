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
  const sections = page.locator('.zx-reveal-sections').nth(1);
  await sections.click();
  await page.locator('#zx-sections-2 a').nth(2).click();
  await page.waitForSelector('#binary-code h2:focus');
  await page.keyboard.press('f');
  await page.waitForSelector('html.zx-focus');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('html.zx-focus').count(), 0);
  await page.goBack();
  await page.waitForSelector('#zx-sections-2 a:focus');
  assert.match(await page.locator('.zx-continue').getAttribute('href'), /binary-code$/);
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
  const search = page.locator('.zx-dialog--search input');
  await search.fill('的');
  await search.press('PageDown');
  assert.equal(await search.getAttribute('aria-activedescendant'), 'zx-hit-11');
  assert.equal(await page.locator('.zx-result').count(), 10);
  await search.fill('猜数字');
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

  await page.setViewportSize({ width: 390, height: 844 });
  await page.keyboard.press('Shift+Slash');
  const filter = page.getByRole('searchbox', { name: '查找工具' });
  await filter.fill('本讲小测');
  assert.equal(await page.locator('.zx-index-group :is(a,button):visible').count(), 1);
  await filter.press('Enter');
  await page.getByRole('dialog', { name: '本讲小测' }).getByRole('link').nth(1).press('Enter');
  await page.waitForSelector('#q1fne7xx:focus');
  const position = () => page.locator('#q1fne7xx').evaluate((el) => el.getBoundingClientRect().top);
  const start = await position();
  assert.ok(start >= 60 && start < 120);
  await button(page, '外观与设置').click();
  await page.getByRole('slider', { name: '正文字号' }).press('End');
  await page.keyboard.press('Escape');
  assert.ok(Math.abs((await position()) - start) < 12);
});

test('Offline grades survive legacy progress writes, a corrected answer key and a return to the older course', async (t) => {
  const { fragmentPage } = require('./tools/helpers');
  function edition(answer) {
    const dir = makeCourse({
      'lesson.html': fragmentPage(
        `<div class="quiz" id="stable" data-answer="${answer}"><p>1+1？</p><ol><li>3</li><li>2</li></ol>
         <p class="hint">Count.</p></div>
         <div class="quiz" id="reflect"><p>Why?</p><p class="explain">Explain.</p></div>`
      )
    });
    const packed = lib('pack').pack(dir);
    assert.equal(packed.result.errors, 0);
    return path.join(dir, packed.file);
  }
  const context = await browser.newContext({ reducedMotion: 'reduce', offline: true });
  t.after(() => context.close());
  context.setDefaultTimeout(5500);
  const page = await context.newPage();
  await page.goto(pathToFileURL(edition('a')).href);
  await page.waitForSelector('html.zx-ready');
  const writeLegacy = (ok) =>
    page.evaluate(
      (ok) =>
        ZHIXU.write('zhixu:course:test', {
          quiz: { 'lesson.html': { stable: { ok, at: '2026-12-20', stem: '1+1？', id: 'stable' } } },
          notes: { 'lesson.html': 'Keep this note.' }
        }),
      ok
    );
  await writeLegacy(true);
  await page.reload();
  await page
    .locator('.zx-review')
    .getByText(/待核验/)
    .waitFor();
  await page.locator('.zx-row').first().click();
  const grade = (p) => p.locator('.zx-finish-note').textContent();
  const submit = async (p, index) => {
    const quiz = p.locator('#stable');
    await quiz.locator('label.zx-opt').nth(index).click();
    await button(quiz, '检查答案').click();
  };
  assert.match(await grade(page), /独立答对 0 \/ 1/);
  await submit(page, 0);
  await button(page.locator('#reflect'), '看参考答案').click();
  await button(page.locator('#reflect'), '我答对了').click();
  assert.match(await grade(page), /练习完成 2 \/ 2.*独立答对 1 \/ 1/);

  const updated = await context.newPage();
  await updated.goto(pathToFileURL(edition('b')).href);
  await updated
    .locator('.zx-review')
    .getByText(/题目已更新/)
    .waitFor();
  await updated.locator('.zx-row').first().click();
  assert.match(await grade(updated), /独立答对 0 \/ 1/);
  await submit(updated, 1);
  assert.match(await grade(updated), /独立答对 1 \/ 1/);

  await writeLegacy(false);
  await button(page.locator('#stable'), '重做').click();
  await submit(page, 1);
  await page.reload();
  await submit(page, 0);
  assert.match(await grade(page), /独立答对 0 \/ 1/);
  assert.match(await page.locator('#stable .zx-quiz-status').textContent(), /提示后答对，明天可独立重做/);
  await updated.reload();
  assert.match(await grade(updated), /练习完成 2 \/ 2.*独立答对 1 \/ 1/);
  assert.match(await updated.locator('#reflect .zx-quiz-status').textContent(), /自评答对/);
  assert.equal(await updated.evaluate(() => ZHIXU.read('zhixu:course:test').notes['lesson.html']), 'Keep this note.');
  const revisedQuiz = updated.locator('#stable');
  await button(revisedQuiz, '查看答案').click();
  await button(revisedQuiz, '重做').click();
  await submit(updated, 1);
  assert.match(await revisedQuiz.locator('.zx-quiz-status').textContent(), /看解后答对/);
  assert.match(await grade(updated), /独立答对 0 \/ 1/);
});

test('Study cards retain only selected evidence, hide answers on retry and travel in a private backup', async (t) => {
  const p = await open(t);
  await p
    .locator('#binary-guess > p')
    .first()
    .evaluate((el) => {
      const hidden = document.createElement('span');
      hidden.hidden = true;
      hidden.textContent = 'PRIVATE_FIXTURE';
      el.append(hidden);
      const range = document.createRange();
      range.selectNodeContents(el);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    });
  await p.keyboard.press('q');
  await p.getByLabel('我的疑问').fill('What premise permits this move?');
  await button(p, '预览提问').click();
  const preview = await p.locator('.zx-study-text').innerText();
  assert.match(preview, /What premise/);
  assert.doesNotMatch(preview, /PRIVATE_FIXTURE/);
  assert.equal(await button(p, '发送给 AI').count(), 0);
  await button(p, '返回编辑').click();
  await button(p, '存为复习卡').click();
  await button(p, '复习卡（1）').click();
  await button(p, 'What premise permits this move?').click();
  assert.equal(await p.locator('.zx-study-quote:visible').count(), 0);
  await p.getByLabel('我的重做').fill('An ordering.');
  await p.keyboard.press('Escape');
  await button(p, '外观与设置').click();
  await p.getByRole('tab', { name: '学习资料' }).click();
  const [file] = await Promise.all([p.waitForEvent('download'), button(p, '导出备份').click()]);
  const data = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
  assert.equal(data.format, 2);
  assert.equal(data.study.cards[0].retry, 'An ordering.');
  assert.equal(data.reader.app, 'zhixu-annotations');
  assert.equal(data.study.cards[0].refs.length, 1);
  await p.keyboard.press('Escape');
  await p.setViewportSize({ width: 1440, height: 960 });
  await p.keyboard.press('n');
  const editor = p.locator('.zx-note-rich .ProseMirror').first();
  await editor.focus();
  await p.keyboard.insertText('PRIVATE_NOTE');
  await button(p, '预览').click();
  await p
    .locator('.zx-note-frame .zx-note-preview p')
    .first()
    .evaluate((el) => {
      const range = new Range();
      range.selectNodeContents(el);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    });
  await p.keyboard.press('q');
  await p.locator('.zx-study[open]').waitFor();
  assert.equal(await p.locator('.zx-study[open] .zx-study-quote').count(), 0);
});

test('Paired questions unlock together and count an explicit comparison as help on both', async (t) => {
  const page = await open(t, lesson, 390);
  const first = page.locator('#q1tu21k5');
  const second = page.locator('#q-two-lookups');
  async function submit(item, value) {
    await item.locator('input.zx-fill').fill(value);
    await button(item, '检查答案').click();
  }
  await submit(first, '10');
  assert.equal(await page.locator('.zx-compare-action').count(), 0);
  await first.getByRole('link', { name: /试试变式/ }).click();
  await submit(second, '8');
  assert.equal(await page.locator('.zx-contrast').count(), 0);
  await button(second, '展开对照').click();
  assert.deepEqual(await second.locator('.zx-responses bdi').allTextContents(), ['10', '8']);
  await submit(second, '7');
  assert.match(await second.locator('.zx-quiz-status').textContent(), /答对，明天/);
  await second.getByRole('link', { name: /回看/ }).click();
  await page.locator('.zx-back-to-task').click();
  await second.getByRole('link', { name: /回到原题/ }).click();
  await submit(first, '10');
  assert.match(await first.locator('.zx-quiz-status').textContent(), /对照后答对/);
  const tomorrow = await page.evaluate(() => new Date().setHours(36, 0, 0, 0));
  await page.clock.setFixedTime(new Date(tomorrow));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  assert.equal(await first.locator('input.zx-fill').inputValue(), '');
  await button(first, '检查答案').click();
  assert.equal(await first.locator('.zx-quiz-status').textContent(), '先填写答案');
  await first.locator('.zx-recall-link').click();
  await button(page, '开始练习').click();
  const modal = page.locator('dialog.zx-recall');
  assert.equal(await modal.locator('input, .zx-observation, .zx-recall-source').count(), 0);
  assert.doesNotMatch(await modal.innerText(), /undefined|null|false|\[object HTML/);
  await modal.locator('textarea').fill('4 → 2 and 4 → 6 → 7 → 8');
  await button(modal, '保存推理，看选项').click();
  assert.equal(await modal.locator('legend').innerText(), '你的结论是什么？');
  await modal.getByLabel('5 个').check();
  await button(modal, '锁定结论，选理由').click();
  await modal.locator('.zx-recall-locked').waitFor();
  await page.reload();
  await button(page, '继续作答').click();
  assert.match(await modal.locator('.zx-recall-locked').innerText(), /5 个/);
  assert.equal(await modal.locator('.zx-recall-explain').count(), 0);
  assert.match(await modal.locator('.zx-working-text').innerText(), /4 → 2/);
  assert.doesNotMatch(await modal.innerText(), /undefined|null|false|\[object HTML/);
  await modal.getByLabel('暂时不确定').check();
  await button(modal, '核对两步').click();
  await modal.locator('.zx-recall-explain').waitFor();
  assert.doesNotMatch(await modal.innerText(), /undefined|\[object HTML/);
  assert.deepEqual(await modal.locator('.zx-recall-check strong').allTextContents(), ['结论正确', '理由未确定']);
  assert.match(await modal.locator('.zx-observation').innerText(), /从这一步试起/);
  await modal.locator('textarea').fill('Five distinct positions.');
  await button(modal, '保存补充').click();
  await modal.getByText('已经保存。', { exact: true }).waitFor();
  await modal.locator('.zx-recall-report a').click();
  await page.locator('.zx-back-to-task').click();
  await modal.locator('.zx-recall-source').waitFor();
  assert.equal(await modal.locator('textarea').inputValue(), 'Five distinct positions.');
});
