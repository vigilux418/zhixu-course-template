'use strict';
/* Inspect desktop, narrow-screen and print layouts in the local Chromium installation. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { INDEX_FILE, readText, isFile } = require('./files');
const { generate } = require('./build');
const { launchBrowser } = require('./browser');
const { checkup } = require('./checkup');
const { padTo } = require('./report');

const VIEWS = [
  { label: '1440 px', width: 1440, height: 900 },
  { label: '390 px', width: 390, height: 844 },
  {
    label: 'Print',
    width: 673,
    height: 960,
    media: 'print',
    only: [
      'page/overflow',
      'cells/print',
      'table/crushed',
      'media/broken',
      'svg/text-out',
      'svg/text-overlap',
      'svg/text-box',
      'svg/node-out',
      'svg/node-overlap',
      'svg/text-node',
      'svg/arrow',
      'svg/fact',
      'svg/route',
      'svg/invalid',
      'svg/reference'
    ]
  }
];
const BOOT_TIMEOUT = 10000;
const FONT_NAMES = { 'Zhixu Serif': 'body font', 'Zhixu Kai': 'calligraphic font', 'Zhixu Mono': 'monospace font' };

const ADVICE = {
  'data/stale': 'Regenerate the course with node template/tools/zx.js build',
  'boot/failed': 'Check the manifest and confirm the template directory is complete.',
  'boot/timeout': 'Open the page and check the startup message at the top.',
  'console/error': 'Remove custom scripts from lessons. Report errors in the reader to the maintainer.',
  'page/overflow': 'Wrap long content or use a scrollable table or code block.',
  'cells/wrap': 'Reduce the number of cells or split them into two .cells groups.',
  'cells/print': 'Shorten pointer labels or split the row. Printed pages cannot scroll horizontally.',
  'control/wrap': 'Shorten the button label.',
  'table/crushed': 'Remove secondary columns or split the table.',
  'line/orphan-punct':
    'Rephrase the sentence. If the punctuation follows a formula or sidenote, check the reader layout.',
  'line/orphan-ref': 'Move the sidenote to another word in the sentence.',
  'line/orphan-open': 'Rephrase the sentence or check the layout around the opening quote.',
  'line/stretched': 'Shorten long URLs or identifiers, or wrap them in <code>.',
  'media/broken': 'Check the image path and filename case. Store images under images/.',
  'svg/text-size': 'Increase the font size or provide a compact SVG layout.',
  'svg/text-out': 'Move the label inside the viewport or expand the viewBox.',
  'svg/text-box': 'Enlarge the node rectangle or shorten the label.',
  'svg/invalid': 'Check the coordinates and calculations before drawing this mark.',
  'svg/reference': 'Check the local ID on the marker or <use> reference.',
  'svg/arrow': 'Match data-arrow source and destination to named rectangles and end the route at the correct node.',
  'svg/route':
    'Reroute the arrow to keep the tip visible and clear other nodes. Use data-halo for deliberate label crossings.',
  'svg/fact': 'Display the declared fact in both SVG layouts.',
  'svg/node-out': 'Move the node inside the viewport or expand the viewBox.',
  'svg/node-overlap': 'Separate the node rectangles or reflow the diagram.',
  'svg/text-node': 'Move the label clear of other nodes. Keep each node label inside its own g[data-node].',
  'svg/text-overlap': 'Move the labels apart or shorten their text.',
  'font/system': 'Check the bundled fonts under template/fonts/.'
};

function settled(timeout) {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (/zx-(ready|failed)/.test(document.documentElement.className)) document.fonts.ready.then(() => resolve('ok'));
      else if (Date.now() - started > timeout) resolve('timeout');
      else setTimeout(tick, 20);
    };
    tick();
  });
}

function preparePrint() {
  dispatchEvent(new Event('beforeprint'));
  void document.body.offsetHeight;
  return document.fonts.ready.then(() => undefined);
}

function restorePrint() {
  dispatchEvent(new Event('afterprint'));
}

function markBundledText() {
  const OWN = { 'Zhixu Mono': /[A-Za-z0-9]/, 'Zhixu Serif': /[一-鿿]/, 'Zhixu Kai': /[一-鿿]/ };
  const counts = {};
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;

    if (el.dataset.zxFont || !el.checkVisibility()) continue;
    const family = getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, '').trim();
    if (!OWN[family]?.test(node.data)) continue;
    counts[family] = (counts[family] ?? 0) + 1;
    if (counts[family] <= 40) el.dataset.zxFont = family;
  }
  return counts;
}

function merge(issues) {
  const merged = new Map();
  for (const { rule, message } of issues) {
    const key = `${rule}\n${message}`;
    merged.set(key, { rule, message, times: (merged.get(key)?.times ?? 0) + 1 });
  }
  return [...merged.values()];
}

async function fontIssues(page) {
  const counts = await page.evaluate(markBundledText);
  const issues = [];
  for (const [family, count] of Object.entries(counts)) {
    const used = await page.fontsUsed(`[data-zx-font="${family}"]`);
    if (used.some((font) => font.custom)) continue;
    const actual = used.map((font) => font.family).join(', ');
    issues.push({
      rule: 'font/system',
      message: `${count} text runs use ${actual} instead of the bundled ${FONT_NAMES[family]}`
    });
  }
  return issues;
}

async function examine(page, url, view) {
  await page.setView(view);
  await page.goto(url);
  if ((await page.evaluate(settled, BOOT_TIMEOUT)) === 'timeout') {
    return [
      { rule: 'boot/timeout', message: `Reader startup timed out after ${BOOT_TIMEOUT / 1000} seconds`, times: 1 }
    ];
  }
  let issues;
  if (view.media === 'print') {
    await page.evaluate(preparePrint);
    let checkError = null;
    try {
      issues = await page.evaluate(checkup, view.only);
    } catch (error) {
      checkError = error;
      throw error;
    } finally {
      try {
        await page.evaluate(restorePrint);
      } catch (restoreError) {
        if (!checkError) throw restoreError;
      }
    }
  } else {
    issues = await page.evaluate(checkup, view.only);
    issues.push(...(await fontIssues(page)));
  }
  for (const text of new Set(page.errors)) issues.unshift({ rule: 'console/error', message: text.slice(0, 200) });
  return merge(issues);
}

async function shoot(page, view, dir, stem) {
  const height = await page.contentHeight();
  const slice = view.width > 600 ? 1800 : 2400;
  const scale = view.width > 600 ? 0.6 : 1;
  const files = [];
  for (let top = 0; top < height; top += slice) {
    const clip = { x: 0, y: top, width: view.width, height: Math.min(slice, height - top), scale };
    const file = path.join(dir, `${stem}-${view.width}-${String(files.length + 1).padStart(2, '0')}.jpg`);
    fs.writeFileSync(file, await page.screenshot(clip));
    files.push(file);
  }
  return files;
}

async function look(root, only, options) {
  const shots = Boolean(options && options.shots);
  const launch = (options && options.launch) || launchBrowser;
  const started = Date.now();
  const generated = generate(root);
  const files = only.length > 0 ? only : [INDEX_FILE, ...generated.files];

  const stale = [...generated.outputs]
    .filter(([file, text]) => !isFile(path.join(root, file)) || readText(path.join(root, file)) !== text)
    .map(([file]) => file);
  const browser = await launch();
  let primaryError = null;
  try {
    const page = await browser.newPage();
    const shotDir = shots ? fs.mkdtempSync(path.join(os.tmpdir(), 'zx-shots-')) : null;
    const shotFiles = [];
    const pages = [];
    for (const file of files) {
      const url = pathToFileURL(path.join(root, file)).href;
      const views = [];
      for (const view of VIEWS) {
        views.push({ label: view.label, issues: await examine(page, url, view) });
        if (shotDir && !view.media) shotFiles.push(...(await shoot(page, view, shotDir, path.basename(file, '.html'))));
      }
      pages.push({ file, views });
    }
    return { browser: browser.name, stale, pages, shots: shotFiles, seconds: (Date.now() - started) / 1000 };
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    try {
      await browser.close();
    } catch (closeError) {
      if (!primaryError) throw closeError;
    }
  }
}

function formatLook({ browser, stale, pages, shots, seconds }) {
  const lines = [];
  const seen = new Set();
  let total = 0;
  if (stale.length > 0) {
    seen.add('data/stale');
    total += 1;
    lines.push(`data/stale  ${stale.join(', ')} is out of date. Rebuild after editing the lessons or manifest.`, '');
  }
  for (const { file, views } of pages) {
    lines.push(file);
    for (const { label, issues } of views) {
      lines.push(`  ${padTo(label, 10)}${issues.length ? `Issues: ${issues.length}` : 'OK'}`);
      for (const { rule, message, times } of issues) {
        seen.add(rule);
        total += 1;
        lines.push(`    ${rule.padEnd(18)} ${message}${times > 1 ? ` (${times} occurrences)` : ''}`);
      }
    }
  }
  if (seen.size > 0) {
    lines.push('', 'Suggested fix: ');
    for (const rule of seen) lines.push(`  ${rule.padEnd(18)} ${ADVICE[rule]}`);
  }
  if (shots.length > 0) lines.push('', `Screenshots (${shots.length}):`, ...shots.map((file) => `  ${file}`));
  lines.push(
    '',
    `${total === 0 ? '✓ Layout checks passed' : `✗ Layout checks failed: ${total} issues`} (${pages.length} pages, ${seconds.toFixed(1)} s, ${browser})`
  );
  return { text: lines.join('\n'), ok: total === 0 };
}

module.exports = { look, formatLook };
