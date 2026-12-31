'use strict';
/* Assemble an editable course from public inputs. Never archive a directory recursively. */
const fs = require('node:fs');
const path = require('node:path');
const { generate } = require('./build');
const { courseSource } = require('./course');
const { attr, attrText, descendants } = require('./dom');
const { COURSE_FILE, INDEX_FILE } = require('./files');
const { localPath, schemeOf } = require('./refs');
const { drawFigure, readVisual, decodeVisualPayload } = require('./visual');
const { localFile, archiveName, templateFiles } = require('./release');
const { writeZip } = require('./zip');

const ASSET = /^(images|media|files)\//;
const REFERENCES = new Map([
  ['a', ['href']],
  ['img', ['src', 'srcset']],
  ['image', ['href', 'xlink:href']],
  ['use', ['href', 'xlink:href']],
  ['video', ['src', 'poster']],
  ['audio', ['src']],
  ['source', ['src', 'srcset']],
  ['track', ['src']]
]);

function addFigure(root, element, lesson, add, warnings) {
  const interactive = attr(element, 'data-zx-visual') !== undefined;
  const declared = attr(element, 'data-source');
  if (!interactive && declared === undefined && attr(element, 'data-drawing') === undefined) return;
  const id = attrText(element, 'id');
  const spec = declared;
  if (!interactive && spec === 'inline') return;
  if (spec === undefined) {
    warnings.push(`${lesson}#${id}: retained the inline figure only. Set data-source to include its specification.`);
    return;
  }
  if (!/^visuals\/.+\.json$/.test(spec)) throw new Error(`Expected a JSON specification under visuals/: ${spec}`);
  const onSource = (name) => {
    if (!name.startsWith('visuals/') && !ASSET.test(name)) throw new Error(`Unsupported visual source: ${name}`);
    add(name);
  };
  add(spec);
  if (interactive) {
    const visual = readVisual(root, spec, { onSource });
    if (
      decodeVisualPayload(attr(element, 'data-zx-visual')).html?.replace(/\r\n?/g, '\n') !==
      visual.html.replace(/\r\n?/g, '\n')
    )
      throw new Error(`Figure #${id} does not match ${spec}. Rebuild the figure before publishing.`);
  } else if (drawFigure(root, spec).id !== id) {
    throw new Error(`Figure #${id} does not match the drawing ID in ${spec}.`);
  }
}

function addAssets(lesson, pages, add) {
  for (const el of descendants(lesson.main)) {
    for (const key of REFERENCES.get(el.name) || []) {
      const raw = attrText(el, key);
      if (!raw) continue;
      const references = key === 'srcset' ? raw.split(',').map((s) => s.trim().split(/\s+/)[0]) : [raw];
      for (const url of references) {
        if (url.startsWith('#') || (el.name === 'a' && schemeOf(url))) continue;
        if (attr(el, 'data-visual-snapshot') !== undefined && url.startsWith('data:image/')) continue;
        const name = localPath(url.split('#')[0])?.replace(/^(\.\/)+/, '');
        if (pages.has(name)) continue;
        if (!name || !ASSET.test(name))
          throw new Error(`${lesson.file}: store local assets under images/, media/ or files/: ${url}`);
        add(name);
      }
    }
  }
}

const README = `# Zhixu course

Extract the entire archive, then open [index.html](index.html) in Chrome or Edge.
The reader runs offline. Learning records stay in the reader's browser.

## Edit and rebuild

Only run tools from a trusted author. Use Node.js 26 in this folder. No npm install is needed.
Edit course/course.js and the registered lessons. Keep IDs and lesson filenames stable.
See [the authoring guide](template/AGENTS.md) and [drawing guide](template/visual-guide.md).

\`\`\`
node template/tools/zx.js build
node template/tools/zx.js pack
node template/tools/zx.js export --format zip
\`\`\`

The bundled engine and tools are pinned by template/VERSION and template/vendor/VERSIONS.txt.
See template/LICENSE and the notices under template/, template/fonts/ and template/vendor/.
Course text, illustrations and attachments are supplied by the author. Check the author's
license or obtain permission before redistributing them.
`;

async function exportCourse(root) {
  if (fs.lstatSync(path.join(root, 'template'), { throwIfNoEntry: false })?.isSymbolicLink())
    throw new Error('The template directory must not be a link.');
  localFile(root, COURSE_FILE);
  const { course, files, lessons, outputs, result } = generate(root, {
    beforeLesson: (file) => localFile(root, file)
  });
  if (!result.ok) return { result };

  const entries = new Map();
  const paths = new Map();
  const warnings = [];
  function add(name, source = localFile(root, name)) {
    const key = name.normalize().toUpperCase();
    if (paths.has(key) && paths.get(key) !== name)
      throw new Error(`Conflicting archive paths: ${name} and ${paths.get(key)}`);
    paths.set(key, name);
    entries.set(name, source);
  }

  // Serialize documented fields only. Discard executable setup and custom metadata.
  add(COURSE_FILE, Buffer.from(courseSource(course)));
  for (const [name, text] of outputs) add(name, Buffer.from(text));
  const pages = new Set([INDEX_FILE, ...files]);
  for (const lesson of lessons) {
    add(lesson.file, Buffer.from(lesson.source));
    addAssets(lesson, pages, add);
    for (const element of lesson.elements) {
      if (element.name === 'figure') addFigure(root, element, lesson.file, add, warnings);
    }
  }

  for (const [name, file] of templateFiles()) add(name, file);
  const license = localFile(root, 'LICENSE', true);
  if (license) add('LICENSE', license);
  add('AGENTS.md', entries.get('template/course-guide.md'));
  add('README.md', Buffer.from(README));

  const directory = path.join(root, 'export');
  fs.mkdirSync(directory, { recursive: true });
  if (!fs.lstatSync(directory).isDirectory()) throw new Error('The export directory must not be a link.');
  const file = `export/${archiveName(course.title)}`;
  localFile(root, file, true);
  const size = await writeZip(path.join(root, file), entries);
  return { result, file, count: entries.size, size, warnings };
}

module.exports = { exportCourse };
