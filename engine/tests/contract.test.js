'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const { CALLOUTS, SVG_COLORS } = require(path.join(ROOT, 'template', 'tools', 'lib', 'contract.js'));
const css = (name) => fs.readFileSync(path.join(ROOT, 'engine', 'src', 'css', `${name}.css`), 'utf8');
const contract = fs.readFileSync(path.join(ROOT, 'template', 'AGENTS.md'), 'utf8');

function block(text, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = new RegExp(`(?:^|\\n)${escaped} \\{\\n([^}]*)\\}`).exec(text);
  assert.ok(found, `Missing selector: ${selector}`);
  const pairs = found[1]
    .split(';')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => [line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim()]);
  return Object.fromEntries(pairs);
}

test('Callout colors, icons and titles match the contract', () => {
  const components = css('components');
  const tokens = css('tokens');
  const styled = [...components.matchAll(/^\.callout\.([\w-]+) \{$/gm)].map((match) => match[1]);

  assert.deepEqual(['note', ...styled], Object.keys(CALLOUTS));
  for (const [type, title] of Object.entries(CALLOUTS)) {
    const rule = block(components, type === 'note' ? '.callout' : `.callout.${type}`);
    assert.deepEqual(
      [rule['--c'], rule['--icon'], rule['--title']],
      [`var(--c-${type})`, `var(--icon-${type})`, `'${title}'`],
      `${type} color, icon and title`
    );
    for (const token of [`--c-${type}:`, `--icon-${type}:`]) {
      assert.ok(tokens.includes(`  ${token} `), `Missing token in tokens.css: ${token}`);
    }
  }
});

test('The authoring guide lists the canonical callout titles', () => {
  const rows = [...contract.matchAll(/^\| `([\w-]+)` \| ([^|]+) \| [^|]+ \|$/gm)]
    .map((match) => [match[1], match[2].trim()])
    .filter(([type]) => type in CALLOUTS);
  assert.deepEqual(rows, Object.entries(CALLOUTS));
});

test('SVG fill and stroke tokens match the documented palette', () => {
  const base = css('base');
  for (const kind of ['f', 's']) {
    const styled = [...base.matchAll(new RegExp(`^\\.${kind}-([\\w-]+) \\{$`, 'gm'))].map((match) => match[1]);
    assert.deepEqual(styled, SVG_COLORS, `${kind}- classes`);
  }
  const listed = /Palette: (.+?)\. Use `f-<name>`/.exec(contract)[1].match(/`([\w-]+)`/g);
  assert.deepEqual(
    listed.map((name) => name.slice(1, -1)),
    SVG_COLORS
  );
});
