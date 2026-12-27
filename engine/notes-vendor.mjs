/* Build the offline editor, Mermaid 12.4.1, shared visual libraries, and complete third-party notices. */
import { build } from 'esbuild';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const here = fileURLToPath(new URL('.', import.meta.url));
const templateDir = resolve(here, '../template');
const outdir = resolve(templateDir, 'vendor/notes');
const visualOut = resolve(templateDir, 'vendor/visual');
const katexDir = resolve(templateDir, 'vendor/katex');

const safeCommentText = (text) =>
  text.replace(/\r\n/g, '\n').replace(/<!--/g, '< !--').replace(/--!?>/g, '-- >').trim();

const b64gz = (buf) => gzipSync(buf, { level: 9 }).toString('base64');

const { outputFiles, metafile } = await build({
  absWorkingDir: here,
  entryPoints: { editor: 'src/editor/editor.mjs' },
  outdir,
  format: 'iife',
  bundle: true,
  target: 'chrome120',
  supported: { 'template-literal': false },
  minify: true,
  write: false,
  metafile: true,
  legalComments: 'inline',
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [
    {
      name: 'template-katex',
      setup(pipeline) {
        pipeline.onResolve({ filter: /^katex$/ }, () => ({ path: 'katex', namespace: 'template' }));
        pipeline.onLoad({ filter: /^katex$/, namespace: 'template' }, () => ({
          contents: 'export default globalThis.katex;',
          loader: 'js'
        }));
        pipeline.onResolve({ filter: /^katex\/dist\/katex\.min\.css$/ }, () => ({
          path: 'katex.css',
          namespace: 'template'
        }));
        pipeline.onLoad({ filter: /^katex\.css$/, namespace: 'template' }, () => ({
          contents: '',
          loader: 'css'
        }));
      }
    }
  ]
});

const packages = new Set();
for (const { inputs } of Object.values(metafile.outputs)) {
  for (const input of Object.keys(inputs)) {
    const parts = input.split('/');
    const index = parts.lastIndexOf('node_modules');
    if (index === -1) continue;
    const scoped = parts[index + 1].startsWith('@');
    packages.add(parts.slice(0, index + (scoped ? 3 : 2)).join('/'));
  }
}

const notices = [...packages].sort().map((relative) => {
  const directory = join(here, relative);
  const pkg = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
  const files = readdirSync(directory).filter((name) => /^(?:licen[cs]e|notice|copying)(?:\..+)?$/i.test(name));
  // This npm release omits the tagged upstream license.
  if (!files.length && pkg.name === 'remark-math' && pkg.version === '6.0.0') {
    const license = safeCommentText(readFileSync(join(here, 'licenses', 'remark-math-6.0.0.txt'), 'utf8'));
    return `[${pkg.name} ${pkg.version}]\n${license}`;
  }
  if (!files.length) throw new Error(`Missing notice for ${pkg.name} ${pkg.version}`);
  const texts = files.sort().map((file) => safeCommentText(readFileSync(join(directory, file), 'utf8')));
  return `[${pkg.name} ${pkg.version}]\n${texts.join('\n\n')}`;
});

mkdirSync(outdir, { recursive: true });
let editorRawBytes = 0;
let editorWrappedBytes = 0;
for (const file of outputFiles) {
  if (file.path.endsWith('editor.js')) {
    editorRawBytes = file.contents.length;
    const payload = b64gz(file.contents);
    const loader = [
      '/* Compressed offline Markdown editor payload (gzip + base64). */',
      'ZHIXU.editorReady = (function () {',
      `  var payload = "${payload}";`,
      '  var bytes = Uint8Array.from(atob(payload), function (c) { return c.charCodeAt(0); });',
      '  var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));',
      '  return new Response(stream).text().then(function (code) {',
      '    var el = document.createElement("script");',
      '    el.textContent = code;',
      '    document.head.appendChild(el);',
      '  });',
      '})();',
      ''
    ].join('\n');
    editorWrappedBytes = Buffer.byteLength(loader);
    writeFileSync(file.path, loader);
  } else {
    writeFileSync(file.path, file.contents);
  }
}
writeFileSync(join(outdir, 'LICENSES.txt'), `${notices.join('\n\n')}\n`);

/* Full Mermaid 12.4.1 (includes mindmap/architecture/MathML & PR #8947 infinite-hang fix).
 * Guardrail 1 / C2: derive the bundled dependency inventory directly from dist/mermaid.min.js.map VLQ mappings
 * so exact bundled versions (e.g. elkjs@0.12.0, dompurify@3.4.17, katex@0.18.11) and every copyright attribution
 * (including khroma@2.1.0, roughjs@4.6.6, @braintree/sanitize-url@7.1.2, fastdom@1.0.12, etc.) are included. */
function decodeMermaidMappedSources(map) {
  const b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lut = new Int8Array(128).fill(-1);
  for (let i = 0; i < b64.length; i += 1) lut[b64.charCodeAt(i)] = i;
  const used = new Uint32Array(map.sources.length);
  const raw = map.mappings;
  let srcIdx = 0;
  for (let i = 0; i < raw.length;) {
    const c = raw.charCodeAt(i);
    if (c === 59 || c === 44) {
      i += 1;
      continue;
    }
    let field = 0;
    while (i < raw.length) {
      const ch = raw.charCodeAt(i);
      if (ch === 59 || ch === 44) break;
      let res = 0;
      let shift = 0;
      while (i < raw.length) {
        const d = lut[raw.charCodeAt(i)];
        i += 1;
        res |= (d & 31) << shift;
        shift += 5;
        if ((d & 32) === 0) break;
      }
      const val = res & 1 ? -(res >> 1) : res >> 1;
      if (field === 1) {
        srcIdx += val;
        if (srcIdx >= 0 && srcIdx < used.length) used[srcIdx] += 1;
      }
      field += 1;
    }
  }
  const bundled = new Map();
  let usesWorkspaceParser = false;
  for (let i = 0; i < map.sources.length; i += 1) {
    if (!used[i]) continue;
    const src = map.sources[i];
    if (src.startsWith('../../parser/dist/')) {
      usesWorkspaceParser = true;
      continue;
    }
    const mm = src.match(/\.pnpm\/([^/]+)\/node_modules\/((?:@[^/]+\/)?[^/]+)\//);
    if (!mm) continue;
    const name = mm[2];
    const prefix = `${name.replace('/', '+')}@`;
    const version = mm[1].startsWith(prefix) ? mm[1].slice(prefix.length).split('_')[0] : 'unknown';
    const key = `${name}@${version}`;
    bundled.set(key, { name, version, segments: (bundled.get(key)?.segments ?? 0) + used[i] });
  }
  return { bundled, usesWorkspaceParser };
}

function buildPackageIndex(rootModules) {
  const byExact = new Map();
  const byName = new Map();
  const stack = [rootModules];
  while (stack.length) {
    const dir = stack.pop();
    if (!existsSync(dir)) continue;
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      if (!ent.isDirectory() || ent.name === '.bin' || ent.name === '.pnpm') continue;
      if (ent.name.startsWith('@')) {
        const scopeDir = join(dir, ent.name);
        for (const sub of readdirSync(scopeDir, { withFileTypes: true })) {
          if (!sub.isDirectory()) continue;
          const pkgDir = join(scopeDir, sub.name);
          const pkgJson = join(pkgDir, 'package.json');
          if (existsSync(pkgJson)) {
            const name = `${ent.name}/${sub.name}`;
            const { version } = JSON.parse(readFileSync(pkgJson, 'utf8'));
            const key = `${name}@${version}`;
            if (!byExact.has(key)) byExact.set(key, pkgDir);
            if (!byName.has(name)) byName.set(name, pkgDir);
          }
          const nested = join(pkgDir, 'node_modules');
          if (existsSync(nested)) stack.push(nested);
        }
        continue;
      }
      const pkgDir = join(dir, ent.name);
      const pkgJson = join(pkgDir, 'package.json');
      if (existsSync(pkgJson)) {
        const { version } = JSON.parse(readFileSync(pkgJson, 'utf8'));
        const key = `${ent.name}@${version}`;
        if (!byExact.has(key)) byExact.set(key, pkgDir);
        if (!byName.has(ent.name)) byName.set(ent.name, pkgDir);
      }
      const nested = join(pkgDir, 'node_modules');
      if (existsSync(nested)) stack.push(nested);
    }
  }
  return { byExact, byName };
}

function repoUrlOf(pkg, name, version) {
  const raw = typeof pkg?.repository === 'string' ? pkg.repository : pkg?.repository?.url;
  if (raw) {
    let clean = raw
      .replace(/^git\+/, '')
      .replace(/^git:\/\//, 'https://')
      .replace(/^github:/, 'https://github.com/')
      .replace(/\.git$/, '');
    if (/^[\w.-]+\/[\w.-]+$/.test(clean)) clean = `https://github.com/${clean}`;
    if (name === 'elkjs') return `https://github.com/kieler/elkjs/tree/${version}`;
    if (name === 'dompurify') return `https://github.com/cure53/DOMPurify/tree/${version}`;
    return clean;
  }
  return pkg?.homepage || `https://www.npmjs.com/package/${name}/v/${version}`;
}

const FASTDOM_LICENSE = [
  '(The MIT License)',
  '',
  'Copyright (c) 2016 Wilson Page <wilsonpage@me.com>',
  'Contributors listed in bundled source header: Wilson Page, Kornel Lesinski',
  '',
  'Permission is hereby granted, free of charge, to any person obtaining',
  'a copy of this software and associated documentation files (the',
  "'Software'), to deal in the Software without restriction, including",
  'without limitation the rights to use, copy, modify, merge, publish,',
  'distribute, sublicense, and/or sell copies of the Software, and to',
  'permit persons to whom the Software is furnished to do so, subject to',
  'the following conditions:',
  '',
  'The above copyright notice and this permission notice shall be',
  'included in all copies or substantial portions of the Software.',
  '',
  "THE SOFTWARE IS PROVIDED 'AS IS', WITHOUT WARRANTY OF ANY KIND,",
  'EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF',
  'MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.',
  'IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY',
  'CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,',
  'TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE',
  'SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.'
].join('\n');

const mermaidDir = join(here, 'node_modules', 'mermaid');
const mermaidPkg = JSON.parse(readFileSync(join(mermaidDir, 'package.json'), 'utf8'));
const mermaidBytes = readFileSync(join(mermaidDir, 'dist', 'mermaid.min.js'));
const mermaidMap = JSON.parse(readFileSync(join(mermaidDir, 'dist', 'mermaid.min.js.map'), 'utf8'));
const mermaidPayload = b64gz(mermaidBytes);
writeFileSync(join(outdir, 'mermaid.js'), `ZHIXU.mermaidPayload = "${mermaidPayload}";\n`);

const { bundled, usesWorkspaceParser } = decodeMermaidMappedSources(mermaidMap);
if (usesWorkspaceParser) {
  const parserPkg = JSON.parse(
    readFileSync(join(here, 'node_modules', '@mermaid-js', 'parser', 'package.json'), 'utf8')
  );
  const parserVer = mermaidPkg.dependencies?.['@mermaid-js/parser']?.replace(/^[^\d]*/, '') || parserPkg.version;
  bundled.set(`@mermaid-js/parser@${parserVer}`, { name: '@mermaid-js/parser', version: parserVer, segments: 1 });
}

const pkgIndex = buildPackageIndex(join(here, 'node_modules'));
const sortedBundled = [...bundled.values()].sort((a, b) =>
  `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`)
);
const manifestLines = [
  `[mermaid ${mermaidPkg.version} — BUNDLED DEPENDENCY INVENTORY (derived from dist/mermaid.min.js.map VLQ mappings; ${sortedBundled.length} packages)]`,
  'Format: package@bundledVersion | license | upstream source (if license text came from a nearby local npm version, noted explicitly).'
];
const groupedTexts = new Map();

for (const { name, version } of sortedBundled) {
  const label = `${name}@${version}`;
  const exactDir = pkgIndex.byExact.get(label);
  const pkgDir = exactDir || pkgIndex.byName.get(name);
  if (name === 'fastdom' && !pkgDir) {
    manifestLines.push(
      `- ${label} | MIT | https://github.com/wilsonpage/fastdom/tree/${version} (patched by upstream mermaid pnpm workspace; not installed as direct npm dependency)`
    );
    const body = safeCommentText(FASTDOM_LICENSE);
    if (!groupedTexts.has(body)) groupedTexts.set(body, []);
    groupedTexts.get(body).push(`${label} (MIT)`);
    continue;
  }
  if (!pkgDir || !existsSync(pkgDir)) {
    throw new Error(`Missing local license metadata for bundled Mermaid dependency: ${label}`);
  }
  const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
  const spdx =
    name === 'dompurify'
      ? 'Apache-2.0 (dual-licensed MPL-2.0 OR Apache-2.0; elected Apache-2.0)'
      : name === 'elkjs'
        ? 'EPL-2.0 (dual-licensed EPL-2.0 OR GPL-3.0-or-later; distributed unmodified under EPL-2.0)'
        : typeof pkg.license === 'string'
          ? pkg.license
          : pkg.license?.type || 'SEE LICENSE';
  const url = repoUrlOf(pkg, name, version);
  const verNote = pkg.version !== version ? ` [license text file read from local ${name}@${pkg.version}]` : '';
  manifestLines.push(`- ${label} | ${spdx} | ${url}${verNote}`);

  const dirEntries = readdirSync(pkgDir);
  const licFile = dirEntries
    .filter((file) => /^licen[cs]e(?:\.(?:txt|md))?$/i.test(file))
    .sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
  if (!licFile) {
    throw new Error(`Missing LICENSE file in node_modules/${name} for bundled ${label}`);
  }
  const noticeFiles = dirEntries.filter((file) => /^notice(?:\.(?:txt|md))?$/i.test(file)).sort();
  const parts = [safeCommentText(readFileSync(join(pkgDir, licFile), 'utf8'))];
  for (const nf of noticeFiles) {
    parts.push(`[${label} — ${nf}]\n${safeCommentText(readFileSync(join(pkgDir, nf), 'utf8'))}`);
  }
  const body = parts.join('\n\n');
  if (!groupedTexts.has(body)) groupedTexts.set(body, []);
  groupedTexts.get(body).push(`${label} (${spdx})`);
}

const dedupedBlocks = [];
for (const [body, labels] of groupedTexts) {
  const header =
    labels.length === 1
      ? `[${labels[0]}]`
      : `[Shared verbatim license text for ${labels.length} bundled packages]\n${labels.map((item) => `  - ${item}`).join('\n')}`;
  dedupedBlocks.push(`${header}\n\n${body}`);
}

const mermaidNotices =
  [
    `[mermaid ${mermaidPkg.version} — LICENSE]\n${safeCommentText(readFileSync(join(mermaidDir, 'LICENSE'), 'utf8'))}`,
    `[mermaid ${mermaidPkg.version} — THIRD_PARTY_NOTICES]\n${safeCommentText(readFileSync(join(mermaidDir, 'THIRD_PARTY_NOTICES'), 'utf8'))}`,
    manifestLines.join('\n'),
    ...dedupedBlocks
  ].join('\n\n') + '\n';

if (/<!--|--!?>/.test(mermaidNotices)) {
  throw new Error('MERMAID-LICENSES.txt contains HTML comment delimiter');
}
writeFileSync(join(outdir, 'MERMAID-LICENSES.txt'), mermaidNotices);

/* Shared visual libraries (zx:d3, zx:dagre, zx:katex, zx:ui) — on-demand loaded once per page / pack. */
mkdirSync(visualOut, { recursive: true });
const d3Bytes = readFileSync(join(here, 'node_modules', 'd3', 'dist', 'd3.min.js'));
const d3Lic = safeCommentText(readFileSync(join(here, 'node_modules', 'd3', 'LICENSE'), 'utf8')) + '\n';
writeFileSync(join(visualOut, 'd3.min.js'), d3Bytes);
writeFileSync(join(visualOut, 'D3-LICENSE.txt'), d3Lic);
writeFileSync(join(visualOut, 'd3.js'), `(ZHIXU.visualLibs = ZHIXU.visualLibs || {}).d3 = "${b64gz(d3Bytes)}";\n`);

const dagreDir = join(here, 'node_modules', '@dagrejs', 'dagre');
const dagreBytes = readFileSync(join(dagreDir, 'dist', 'dagre.min.js'));
const dagreLic = safeCommentText(readFileSync(join(dagreDir, 'LICENSE'), 'utf8')) + '\n';
writeFileSync(join(visualOut, 'dagre.min.js'), dagreBytes);
writeFileSync(join(visualOut, 'DAGRE-LICENSE.txt'), dagreLic);
writeFileSync(
  join(visualOut, 'dagre.js'),
  `(ZHIXU.visualLibs = ZHIXU.visualLibs || {}).dagre = "${b64gz(dagreBytes)}";\n`
);

const traceBytes = readFileSync(join(templateDir, 'tools', 'lib', 'trace.js'));
writeFileSync(
  join(visualOut, 'trace.js'),
  `(ZHIXU.visualLibs = ZHIXU.visualLibs || {}).trace = "${b64gz(traceBytes)}";\n`
);
const drawBytes = readFileSync(join(templateDir, 'tools', 'lib', 'drawing.js'));
writeFileSync(
  join(visualOut, 'draw.js'),
  `(ZHIXU.visualLibs = ZHIXU.visualLibs || {}).draw = "${b64gz(drawBytes)}";\n`
);
const uiBytes = Buffer.concat(
  ['ui.css', 'drawing.css', 'trace.css'].map((name) => readFileSync(join(here, 'src', 'visual', name)))
);
writeFileSync(join(visualOut, 'ui.css'), uiBytes);
writeFileSync(join(visualOut, 'ui.js'), `(ZHIXU.visualLibs = ZHIXU.visualLibs || {}).ui = "${b64gz(uiBytes)}";\n`);

/* Guardrail 3: inline KaTeX woff2 fonts as data: URIs so zx:katex works offline inside about:srcdoc in folder mode. */
const katexCssRaw = readFileSync(join(katexDir, 'katex.min.css'), 'utf8');
const katexCssInlined = katexCssRaw.replace(/url\((['"]?)(fonts\/[\w.-]+\.(woff2?))\1\)/g, (_, __, rel, ext) => {
  const fontPath = join(katexDir, rel);
  if (!existsSync(fontPath)) throw new Error(`Missing KaTeX font: ${rel}`);
  const mime = ext === 'woff2' ? 'font/woff2' : 'font/woff';
  return `url(data:${mime};base64,${readFileSync(fontPath).toString('base64')})`;
});
const katexJsBytes = readFileSync(join(katexDir, 'katex.min.js'));
writeFileSync(join(visualOut, 'katex-inline.css'), katexCssInlined);
writeFileSync(
  join(visualOut, 'katex.js'),
  `(ZHIXU.visualLibs = ZHIXU.visualLibs || {}).katex = { css: "${b64gz(Buffer.from(katexCssInlined, 'utf8'))}", js: "${b64gz(katexJsBytes)}" };\n`
);

console.log(
  [
    `Updated the notebook editor and license notices for ${packages.size} dependencies.`,
    `editor.js: ${editorRawBytes} B → ${editorWrappedBytes} B (b64gz)`,
    `mermaid.js (${mermaidPkg.version}): ${mermaidBytes.length} B → ${Buffer.byteLength(mermaidPayload)} B (b64gz)`,
    `visual libs: d3=${d3Bytes.length} B, dagre=${dagreBytes.length} B, ui=${uiBytes.length} B, katex-inline.css=${Buffer.byteLength(katexCssInlined)} B`
  ].join('\n')
);
