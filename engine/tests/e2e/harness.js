'use strict';
/* 端到端验收的公共部分：stage.js 的全部工具，外加“测试文件跑完时收拾现场”。
 * 内核由环境变量 ZX_ENGINE 指定（chromium、firefox、webkit），默认 chromium。 */
const { after } = require('node:test');
const stage = require('./stage');

after(stage.dispose);

const SOURCE_SELECTOR = '.zx-note-cm [data-zx-source="cm6"], textarea.zx-notes';

/** 包装当前可见的 Markdown 源码编辑器（优先 CodeMirror 6，退化时兼容 textarea.zx-notes）。 */
function wrapNoteSource(page) {
  const loc = page.locator(`${SOURCE_SELECTOR}`).locator('visible=true').first();
  return {
    locator: loc,
    async waitFor(options) {
      await loc.waitFor(options);
    },
    async inputValue() {
      await loc.waitFor();
      return loc.evaluate((el) => {
        if (el.tagName === 'TEXTAREA') return el.value;
        return [...el.querySelectorAll('.cm-line')]
          .map((line) => {
            let out = '';
            const w = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
            for (let n = w.nextNode(); n; n = w.nextNode()) {
              if (!n.parentElement?.closest('.cm-placeholder')) out += n.data;
            }
            return out;
          })
          .join('\n');
      });
    },
    async fill(text) {
      await loc.waitFor();
      const isTextarea = await loc.evaluate((el) => el.tagName === 'TEXTAREA');
      if (isTextarea) {
        await loc.fill(text);
        return;
      }
      await loc.focus();
      await loc.evaluate((el, value) => {
        const sel = getSelection();
        const range = document.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
        if (value === '') {
          el.dispatchEvent(
            new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'deleteContentBackward' })
          );
          if (el.textContent) {
            const dt = new DataTransfer();
            dt.setData('text/plain', '');
            const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
            el.dispatchEvent(paste);
          }
          return;
        }
        const dt = new DataTransfer();
        dt.setData('text/plain', value);
        const paste = new Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(paste, 'clipboardData', { value: dt });
        el.dispatchEvent(paste);
      }, text);
      // Wait one animation frame for CodeMirror to flush DOM/state updates.
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
    },
    async pressSequentially(text, options) {
      await loc.waitFor();
      await loc.click();
      // WebKit contenteditable drops caret before CM6 flushes DOM mutations on 0ms CJK bursts.
      const opts = stage.ENGINE === 'webkit' && options?.delay === undefined ? { ...options, delay: 20 } : options;
      await page.keyboard.type(text, opts);
    },
    async press(key, options) {
      await loc.waitFor();
      await loc.press(key, options);
    },
    async evaluate(fn, arg) {
      await loc.waitFor();
      return loc.evaluate(fn, arg);
    }
  };
}

/** 切到 Markdown 源码视图并返回当前源码输入包装器。 */
async function noteSource(page) {
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  const field = wrapNoteSource(page);
  await field.waitFor();
  return field;
}

/** 等待已处于 Markdown 源码视图的编辑器（如 ~~~latex 自动切源码后）并返回包装器。 */
async function activeNoteSource(page) {
  const field = wrapNoteSource(page);
  await field.waitFor();
  return field;
}

/** 读取页面中当前可见源码编辑器的值（供 waitForFunction 轮询）。 */
function waitNoteSourceValue(page, expected) {
  return page.waitForFunction((text) => {
    const cm = document.querySelector('.zx-note-cm:not([hidden]) [data-zx-source="cm6"]');
    if (cm) {
      const val = [...cm.querySelectorAll('.cm-line')]
        .map((line) => {
          let out = '';
          const w = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
          for (let n = w.nextNode(); n; n = w.nextNode()) {
            if (!n.parentElement?.closest('.cm-placeholder')) out += n.data;
          }
          return out;
        })
        .join('\n');
      return val === text;
    }
    const ta = document.querySelector('textarea.zx-notes:not([hidden])');
    return Boolean(ta && ta.value === text);
  }, expected);
}

module.exports = { ...stage, noteSource, activeNoteSource, waitNoteSourceValue };
