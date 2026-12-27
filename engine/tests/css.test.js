'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CSS_DIR = path.join(ROOT, 'engine', 'src', 'css');
const cssFiles = fs.readdirSync(CSS_DIR).filter((name) => name.endsWith('.css'));

const GROUPING = ['@media', '@keyframes', '@supports'];

function parse(file) {
  const text = fs.readFileSync(path.join(CSS_DIR, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const stack = [];
  let buffer = '';
  let quote = null;
  let depth = 0;
  let current = null;

  for (const char of text) {
    if (quote) {
      buffer += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      buffer += char;
    } else if (char === '(') {
      depth += 1;
      buffer += char;
    } else if (char === ')') {
      depth -= 1;
      buffer += char;
    } else if (char === '{' && depth === 0) {
      const prelude = buffer.trim().replace(/\s+/g, ' ');
      buffer = '';
      if (GROUPING.some((name) => prelude.startsWith(name))) {
        stack.push(prelude);
        current = null;
      } else {
        current = { file, context: stack.join(' / '), prelude, declarations: [] };
        rules.push(current);
        stack.push(null);
      }
    } else if (char === '}' && depth === 0) {
      if (current && buffer.trim()) current.declarations.push(buffer.trim());
      buffer = '';
      stack.pop();
      current = null;
    } else if (char === ';' && depth === 0) {
      if (current && buffer.trim()) current.declarations.push(buffer.trim());
      buffer = '';
    } else {
      buffer += char;
    }
  }
  return rules;
}

function splitSelectors(prelude) {
  const parts = [];
  let depth = 0;
  let part = '';
  for (const char of prelude) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === ',' && depth === 0) {
      parts.push(part.trim());
      part = '';
    } else part += char;
  }
  parts.push(part.trim());
  return parts;
}

const rules = cssFiles.flatMap(parse);
const declarations = rules.flatMap((rule) =>
  rule.declarations.map((text) => {
    const at = text.indexOf(':');
    return { rule, property: text.slice(0, at).trim(), value: text.slice(at + 1).trim() };
  })
);

function contrast(a, b) {
  const channels = (color) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
  const luminance = (rgb) => {
    const [r, g, b] = rgb.map((value) => {
      const unit = value / 255;
      return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [light, dark] = [a, b]
    .map((color) => luminance(Array.isArray(color) ? color : channels(color)))
    .sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const themeTokens = (theme) =>
  Object.fromEntries(
    declarations
      .filter(
        ({ rule }) => rule.file === 'tokens.css' && splitSelectors(rule.prelude).includes(`html[data-theme='${theme}']`)
      )
      .map(({ property, value }) => [property, value])
  );

test('Text contrast meets 4.5:1 in all themes', () => {
  const pairs = {
    '--paper': ['--ink', '--text', '--muted', '--accent', '--seal', '--good', '--bad'],
    '--wash': ['--ink', '--text', '--muted', '--accent'],
    '--raise': ['--ink', '--text', '--muted', '--accent'],
    '--accent-wash': ['--ink', '--text', '--muted', '--accent'],
    '--mark-wash': ['--text', '--mark'],
    '--mark-ink': ['--ink', '--text'],
    '--good-wash': ['--ink', '--text'],
    '--bad-wash': ['--ink', '--text'],
    '--accent': ['--on-accent']
  };
  const problems = [];
  for (const theme of ['light', 'sepia', 'dark']) {
    const tokens = themeTokens(theme);
    for (const [background, colors] of Object.entries(pairs)) {
      for (const color of colors) {
        const ratio = contrast(tokens[color], tokens[background]);
        if (ratio < 4.5) problems.push(`${theme} ${color} on ${background} has contrast ${ratio.toFixed(2)}`);
      }
    }
  }
  assert.deepStrictEqual(problems, []);
});

const JS_DIR = path.join(ROOT, 'engine', 'src', 'js');
test('Theme transitions cover every color token', () => {
  const settings = fs.readFileSync(path.join(JS_DIR, 'settings.js'), 'utf8');
  const listed = /const THEME_COLORS = \[([^\]]+)\]/.exec(settings)[1].match(/--[\w-]+/g);
  const isColor = (value) => /^(#[0-9a-f]{3,8}|rgb\()/i.test(value);
  for (const theme of ['light', 'sepia', 'dark']) {
    const colors = Object.entries(themeTokens(theme))
      .filter(([, value]) => isColor(value))
      .map(([name]) => name);
    assert.deepStrictEqual([...listed].sort(), colors.sort(), `${theme} theme`);
  }
});

test('Syntax highlighting meets 4.5:1 on normal, marked and active lines', () => {
  const channels = (color) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
  const marked = declarations.find(
    ({ rule, property }) => rule.prelude === '.zx-line.is-marked' && property === 'background'
  );
  const share = Number(/(\d+)%/.exec(marked.value)[1]) / 100;
  const problems = [];
  for (const theme of ['light', 'sepia', 'dark']) {
    const tokens = Object.fromEntries(
      declarations
        .filter(
          ({ rule }) =>
            rule.file === 'tokens.css' && splitSelectors(rule.prelude).includes(`html[data-theme='${theme}']`)
        )
        .map(({ property, value }) => [property, value])
    );
    const wash = channels(tokens['--wash']);
    const accent = channels(tokens['--accent']);
    const backgrounds = {
      normal: wash,
      marked: wash.map((value, index) => value * (1 - share) + accent[index] * share),
      active: channels(tokens['--lit'])
    };
    const colors = Object.keys(tokens).filter((name) => name.startsWith('--code-'));
    assert.strictEqual(colors.length, 7, `${theme} theme must define seven syntax colors`);
    for (const name of [...colors, '--ink']) {
      for (const [label, background] of Object.entries(backgrounds)) {
        const ratio = contrast(tokens[name], background);
        if (ratio < 4.5) problems.push(`${theme} ${name} on ${label} has contrast ${ratio.toFixed(2)}`);
      }
    }
  }
  assert.deepStrictEqual(problems, []);
});
