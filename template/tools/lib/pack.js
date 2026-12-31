'use strict';
/* Package lessons, fonts and required dependencies into a self-contained HTML file. */
const fs = require('fs');
const path = require('path');
const { TEMPLATE_DIR, COURSE_FILE, DATA_FILE, INDEX_FILE, readText, isFile, isInside, mimeOf } = require('./files');
const { parse, applyEdits, escapeHtml } = require('./html');
const { attr, getAttr, hasClass, descendants } = require('./dom');
const { schemeOf, localPath } = require('./refs');
const { readingSource } = require('./lesson');
const { generate } = require('./build');

const EXPORT_DIR = 'export';

const FILE_ATTRIBUTES = ['src', 'href', 'poster'];

const dataUri = (file) => `data:${mimeOf(file)};base64,${fs.readFileSync(file).toString('base64')}`;
const engineFile = (templateDir, name) => readText(path.join(templateDir, name));

function inlineFonts(css, dir) {
  return css.replace(/url\((['"]?)(fonts\/[\w.-]+\.woff2?)\1\)/g, (match, quote, file) => {
    return `url(${dataUri(path.join(dir, file))})`;
  });
}

function embedEdit(root, element, name, pages) {
  const found = getAttr(element, name);
  if (!found || found.value.startsWith('#') || schemeOf(found.value) || found.value.startsWith('//')) return null;
  const [reference] = found.value.split('#');
  if (pages.includes(reference)) return null;
  const file = path.resolve(root, localPath(reference));
  if (!isInside(root, file) || !isFile(file)) return null;

  const download = element.name === 'a' ? ` download="${escapeHtml(path.basename(file))}"` : '';
  return {
    start: found.offset,
    end: found.end,
    text: `${name}="${dataUri(file)}"${download}`
  };
}

function pageBody(root, source, pages) {
  const doc = parse(source);
  const main = [...descendants(doc.root)].find((element) => element.name === 'main');
  const edits = [...descendants(main)]
    .flatMap((element) => FILE_ATTRIBUTES.map((name) => embedEdit(root, element, name, pages)))
    .filter(Boolean)
    .map((edit) => ({
      ...edit,
      start: edit.start - main.offset,
      end: edit.end - main.offset
    }));
  return `${applyEdits(source.slice(main.offset, main.contentEnd), edits)}</main>`;
}

const PLACEHOLDERS = {
  audio: '（这里是一段音频）',
  video: '（这里是一段视频）'
};

function plainBody(source) {
  const doc = parse(source);
  const main = [...descendants(doc.root)].find((element) => element.name === 'main');
  const elements = [...descendants(main)];
  const edits = elements
    .filter((element) => element.name === 'img' || element.name in PLACEHOLDERS)
    .map((element) => ({
      start: element.offset,

      end: element.name === 'img' ? element.contentStart : source.indexOf('>', element.contentEnd) + 1,
      text: element.name === 'img' ? `（图：${escapeHtml(attr(element, 'alt'))}）` : PLACEHOLDERS[element.name]
    }));
  for (const figure of elements.filter((element) => element.name === 'figure' && getAttr(element, 'data-zx-visual'))) {
    for (const name of ['data-zx-visual', 'data-visual-height', 'data-visual-libs']) {
      const attribute = getAttr(figure, name);
      if (attribute) edits.push({ start: attribute.offset, end: attribute.end, text: '' });
    }
  }
  const relative = edits.map((edit) => ({
    ...edit,
    start: edit.start - main.contentStart,
    end: edit.end - main.contentStart
  }));
  return applyEdits(source.slice(main.contentStart, main.contentEnd), relative);
}

function vendorFiles(lessons, templateDir) {
  const files = {};
  const elements = lessons.flatMap((lesson) => lesson.elements);
  const pres = elements.filter((element) => element.name === 'pre');
  if (pres.length > 0) {
    files['vendor/highlight/highlight.min.js'] = engineFile(templateDir, 'vendor/highlight/highlight.min.js');
    for (const language of new Set(pres.map((pre) => attr(pre, 'data-lang')))) {
      const name = `vendor/highlight/languages/${language}.min.js`;
      if (isFile(path.join(templateDir, name))) files[name] = engineFile(templateDir, name);
    }
  }
  if (lessons.length) {
    const dir = path.join(templateDir, 'vendor', 'katex');
    files['vendor/katex/katex.min.css'] = inlineFonts(engineFile(templateDir, 'vendor/katex/katex.min.css'), dir);
    files['vendor/katex/katex.min.js'] = engineFile(templateDir, 'vendor/katex/katex.min.js');
    for (const name of ['editor.js', 'editor.css', 'mermaid.js']) {
      files[`vendor/notes/${name}`] = engineFile(templateDir, `vendor/notes/${name}`);
    }
  }
  const visualLibs = new Set();
  for (const element of elements) {
    if (element.name !== 'figure' || !getAttr(element, 'data-zx-visual')) continue;
    for (const name of (attr(element, 'data-visual-libs') || '').split(',')) {
      const token = name.trim();
      if (['d3', 'dagre', 'ui', 'draw', 'trace'].includes(token)) visualLibs.add(token);
    }
  }
  for (const lib of [...visualLibs].sort()) {
    const rel = `vendor/visual/${lib}.js`;
    if (isFile(path.join(templateDir, rel))) files[rel] = engineFile(templateDir, rel);
  }
  return files;
}

function licenseBlock(templateDir, files) {
  const names = [
    'LICENSE',
    'LICENSE-MDI.txt',
    'fonts/OFL-Inter.txt',
    'fonts/OFL-NotoSansSC.txt',
    'fonts/OFL-NotoSerifSC.txt',
    'fonts/OFL-LXGWWenKai.txt',
    'fonts/OFL-JetBrainsMono.txt'
  ];
  if ('vendor/katex/katex.min.js' in files) names.push('vendor/katex/LICENSE', 'fonts/OFL-KaTeX.txt');
  if ('vendor/highlight/highlight.min.js' in files) names.push('vendor/highlight/LICENSE');
  if ('vendor/notes/editor.js' in files) names.push('vendor/notes/LICENSES.txt');
  if ('vendor/notes/mermaid.js' in files) names.push('vendor/notes/MERMAID-LICENSES.txt');
  if ('vendor/visual/d3.js' in files) names.push('vendor/visual/D3-LICENSE.txt');
  if ('vendor/visual/dagre.js' in files) names.push('vendor/visual/DAGRE-LICENSE.txt');
  const notices = names.map((name) => `[template/${name}]\n${engineFile(templateDir, name).trimEnd()}`).join('\n\n');
  if (/<!--|--!?>/.test(notices)) throw new Error('Cannot embed license text containing HTML comment delimiters');
  return `<!-- zx-licenses\n${notices}\n-->`;
}

function assertInert(text, what) {
  if (/<\/(script|style)|<!--/i.test(text))
    throw new Error(`Cannot inline ${what} because it contains </script, </style or <!--`);
  return text;
}

const megabytes = (text) => `${(Buffer.byteLength(text) / 1048576).toFixed(1)} MB`;

const LARGE = 20 * 1048576;

/* Validate first and replace the previous export only after the full document is ready. */
function pack(root, { templateDir = TEMPLATE_DIR } = {}) {
  const { course, lessons, files, result, outputs } = generate(root, { templateDir });
  if (!result.ok) return { result, file: null, summary: '', large: false };

  const pages = [INDEX_FILE, ...files];
  const sources = new Map(
    lessons.map((lesson) => [lesson.file, { title: lesson.title, source: readingSource(lesson) }])
  );
  sources.set(INDEX_FILE, {
    title: course.title,
    source: outputs.get(INDEX_FILE)
  });
  const packed = {
    pages: Object.fromEntries(
      pages.map((file) => [
        file,
        {
          title: sources.get(file).title,
          body: pageBody(root, sources.get(file).source, pages)
        }
      ])
    ),
    files: {
      [`../${COURSE_FILE}`]: readText(path.join(root, COURSE_FILE)),
      [`../${DATA_FILE}`]: outputs.get(DATA_FILE),
      'app.js': engineFile(templateDir, 'app.js'),
      ...vendorFiles(lessons, templateDir)
    }
  };

  const css = assertInert(inlineFonts(engineFile(templateDir, 'zhixu.css'), templateDir), 'zhixu.css');

  const data = JSON.stringify(packed).replace(/</g, '\\u003c');
  const html = [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta http-equiv="Content-Security-Policy" content="frame-src \'none\'">',
    `<title>${escapeHtml(course.title)}</title>`,
    `<style>${css}</style>`,
    `<script type="application/json" id="zx-pack">${data}</script>`,
    `<script data-packed>${assertInert(engineFile(templateDir, 'zhixu.js'), 'zhixu.js')}</script>`,
    '</head>',
    '<body>',

    '<noscript>',
    '<main>',
    `<h1>${escapeHtml(course.title)}</h1>`,
    '<p>这个浏览器没有开启 JavaScript。下面是全部讲义的正文，按顺序排开；目录、搜索、小测、图片和学习记录，要开启 JavaScript 才有。</p>',
    ...files.flatMap((file) => ['<article>', plainBody(sources.get(file).source), '</article>']),
    '</main>',
    '</noscript>',
    '</body>',
    '</html>',
    licenseBlock(templateDir, packed.files),
    ''
  ].join('\n');

  const name = `${course.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim()}.html`;
  const target = path.join(root, EXPORT_DIR, name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(`${target}.tmp`, html);
  fs.renameSync(`${target}.tmp`, target);

  const summary = `${megabytes(html)} total. Styles and fonts: ${megabytes(css)}. ${pages.length} pages, runtime and dependencies: ${megabytes(data)}.`;
  return {
    result,
    file: `${EXPORT_DIR}/${name}`,
    summary,
    large: Buffer.byteLength(html) > LARGE
  };
}

module.exports = { pack };
