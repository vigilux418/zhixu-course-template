'use strict';
/* Verify runnable examples and generated sample files. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const COURSES = [ROOT];

const decode = (text) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

function codeBlocks(language) {
  const blocks = [];
  for (const dir of COURSES) {
    for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.html') && name !== 'index.html')) {
      const html = fs.readFileSync(path.join(dir, file), 'utf8');
      const pattern = new RegExp(`<pre[^>]*data-lang="${language}"[^>]*><code>([\\s\\S]*?)</code></pre>`, 'g');
      for (const [, source] of html.matchAll(pattern)) blocks.push({ file, source: decode(source) });
    }
  }
  return blocks;
}

test('Python examples parse successfully', () => {
  const blocks = codeBlocks('python');
  assert.ok(blocks.length > 0);
  for (const { file, source } of blocks) {
    try {
      execFileSync('python', ['-I', '-c', 'import ast, sys; ast.parse(sys.stdin.read())'], {
        input: source,
        stdio: ['pipe', 'pipe', 'pipe']
      });
    } catch (error) {
      assert.fail(`${file} contains invalid Python:\n${source}\n${error.stderr}`);
    }
  }
});

test('Generated sample index and manifest match their sources', () => {
  const tools = (name) => require(path.join(ROOT, 'template', 'tools', 'lib', name));
  const { outputs } = tools('build').generate(ROOT);
  for (const [file, text] of outputs) {
    assert.equal(
      tools('files').readText(path.join(ROOT, file)),
      text,
      `${file} is stale. Run node template/tools/zx.js build`
    );
  }
});

test('JavaScript examples parse successfully', () => {
  for (const { file, source } of codeBlocks('javascript')) {
    assert.doesNotThrow(() => new Function(source), `${file} contains invalid JavaScript:\n${source}`);
  }
});
