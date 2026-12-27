'use strict';
/* Copy licensed upstream distributions into template/vendor. */
const fs = require('fs');
const path = require('path');

const [katexDir, hljsDir] = process.argv.slice(2).map((dir) => path.resolve(dir));
if (!katexDir || !hljsDir) {
  console.error('Usage: node engine/vendor.js <katex-dir> <highlight.js-dir>');
  process.exit(1);
}

const vendor = path.join(__dirname, '..', 'template', 'vendor');

function copy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

function version(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
}

const LEGACY_FONTS = /,url\([^)]*\.(?:woff|ttf)\) format\("(?:woff|truetype)"\)/g;
const katexOut = path.join(vendor, 'katex');
fs.rmSync(katexOut, { recursive: true, force: true });
copy(path.join(katexDir, 'dist', 'katex.min.js'), path.join(katexOut, 'katex.min.js'));
fs.writeFileSync(
  path.join(katexOut, 'katex.min.css'),
  fs.readFileSync(path.join(katexDir, 'dist', 'katex.min.css'), 'utf8').replace(LEGACY_FONTS, '')
);
copy(path.join(katexDir, 'LICENSE'), path.join(katexOut, 'LICENSE'));
for (const file of fs.readdirSync(path.join(katexDir, 'dist', 'fonts'))) {
  if (file.endsWith('.woff2')) {
    copy(path.join(katexDir, 'dist', 'fonts', file), path.join(katexOut, 'fonts', file));
  }
}

const hljsOut = path.join(vendor, 'highlight');
fs.rmSync(hljsOut, { recursive: true, force: true });
copy(path.join(hljsDir, 'highlight.min.js'), path.join(hljsOut, 'highlight.min.js'));
copy(path.join(hljsDir, 'LICENSE'), path.join(hljsOut, 'LICENSE'));
const bundled = new Set(require(path.join(hljsOut, 'highlight.min.js')).listLanguages());
let extra = 0;
for (const file of fs.readdirSync(path.join(hljsDir, 'languages'))) {
  const name = file.replace(/\.min\.js$/, '');
  if (file.endsWith('.min.js') && !bundled.has(name)) {
    copy(path.join(hljsDir, 'languages', file), path.join(hljsOut, 'languages', file));
    extra += 1;
  }
}

fs.writeFileSync(path.join(vendor, 'VERSIONS.txt'), `katex ${version(katexDir)}\nhighlight.js ${version(hljsDir)}\n`);
console.log(`Updated KaTeX ${version(katexDir)} and highlight.js ${version(hljsDir)}.`);
console.log(`highlight.js: ${bundled.size} bundled languages, ${extra} loaded on demand.`);
