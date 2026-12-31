'use strict';
/* Explicit template inventory. Do not collect adjacent logs, configuration or untracked tools. */
const fs = require('node:fs');
const path = require('node:path');
const { TEMPLATE_DIR } = require('./files');

function files(prefix, names, suffix = '') {
  return names
    .trim()
    .split(/\s+/)
    .map((name) => prefix + name + suffix);
}

const INVENTORY = [
  ...files(
    '',
    `
    AGENTS.md app.js course-guide.md lesson.html LICENSE LICENSE-MDI.txt teaching.md TUTOR.md VERSION
    visual-guide.md zhixu.css zhixu.js tools/zx.js tools/tutor.js
  `
  ),
  ...files(
    'tools/lib/',
    `
    anatomy audit browser build charref check checkup contract course dom drawing escape export files html lesson
    look outline pack plain preview refs release report review rules-code rules-course rules-document rules-examples
    rules-links rules-markup rules-media rules-recall rules-structure rules-text rules-transfers rules-widgets scaffold tokenizer trace visual zip
  `,
    '.js'
  ),
  ...files(
    'fonts/',
    `
    jbm.woff serif.woff serif.ranges.txt wenkai.woff OFL-JetBrainsMono.txt OFL-KaTeX.txt OFL-LXGWWenKai.txt
    OFL-NotoSerifSC.txt ui.woff2 ui-sc.woff2 OFL-Inter.txt OFL-NotoSansSC.txt
  `
  ),
  ...files(
    'vendor/',
    `
    VERSIONS.txt highlight/LICENSE highlight/highlight.min.js katex/LICENSE katex/katex.min.js katex/katex.min.css
    notes/editor.css notes/editor.js notes/mermaid.js notes/LICENSES.txt notes/MERMAID-LICENSES.txt
    visual/D3-LICENSE.txt visual/DAGRE-LICENSE.txt visual/d3.js visual/d3.min.js visual/dagre.js visual/dagre.min.js
    visual/draw.js visual/katex.js visual/katex-inline.css visual/trace.js visual/ui.css visual/ui.js
  `
  ),
  ...files(
    'vendor/katex/fonts/KaTeX_',
    `
    AMS-Regular Caligraphic-Bold Caligraphic-Regular Fraktur-Bold Fraktur-Regular Main-Bold Main-BoldItalic
    Main-Italic Main-Regular Math-BoldItalic Math-Italic SansSerif-Bold SansSerif-Italic SansSerif-Regular
    Script-Regular Size1-Regular Size2-Regular Size3-Regular Size4-Regular Typewriter-Regular
  `,
    '.woff2'
  ),
  ...files(
    'vendor/highlight/languages/',
    `
    1c abnf accesslog actionscript ada angelscript apache applescript arcade arduino armasm asciidoc aspectj
    autohotkey autoit avrasm awk axapta basic bnf brainfuck cal capnproto ceylon clean clojure-repl clojure cmake
    coffeescript coq cos crmsh crystal csp d dart delphi django dns dockerfile dos dsconfig dts dust ebnf elixir
    elm erb erlang-repl erlang excel fix flix fortran freedesktop fsharp gams gauss gcode gherkin glsl gml golo
    gradle groovy haml handlebars haskell haxe hsp http hy inform7 irpf90 isbl jboss-cli julia-repl julia lasso
    latex ldif leaf lisp livecodeserver livescript llvm lsl mathematica matlab maxima mel mercury mipsasm mizar
    mojolicious monkey moonscript n1ql nestedtext nginx nim nix node-repl nsis ocaml openscad oxygene parser3 pf
    pgsql pony powershell processing profile prolog properties protobuf puppet purebasic q qml reasonml rib roboconf
    routeros rsl ruleslanguage sas scala scheme scilab smali smalltalk sml sqf stan stata step21 stylus subunit
    taggerscript tap tcl thrift tp twig vala vbscript-html vbscript verilog vhdl vim wren x86asm xl xquery zephir
  `,
    '.min.js'
  )
];

const DEVICE = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(\.|$)/i;
const INVALID = /[\\/:*?"<>|\u0000-\u001f]/g;

function portable(name) {
  for (const part of name.split('/')) {
    if (!part || /^[. ]|[. ]$/.test(part) || part.match(INVALID) || DEVICE.test(part) || Buffer.byteLength(part) > 255)
      throw new Error(`Unsafe or nonportable archive path: ${name}`);
  }
}

/* Check each component before following it, including Windows directory junctions. */
function localFile(root, name, optional = false) {
  portable(name);
  let file = root;
  const parts = name.split('/');
  for (const [index, part] of parts.entries()) {
    file = path.join(file, part);
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat && optional) return;
    if (!stat) throw new Error(`Missing export file: ${name}`);
    if (index < parts.length - 1 ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)
      throw new Error(`Expected an ordinary file with no links: ${name}`);
    if (stat.isFile() && stat.size >= 0xffffffff) throw new Error(`File exceeds ZIP32 size limit: ${name}`);
  }
  return file;
}

function archiveName(title) {
  const name =
    title
      .replace(INVALID, '-')
      .trim()
      .replace(/^[. ]+|[. ]+$/g, '') || 'course';
  const stem = [...name].slice(0, 60).join('');
  return `${DEVICE.test(stem) ? '-' : ''}${stem}.zip`;
}

function templateFiles() {
  const root = path.dirname(TEMPLATE_DIR);
  const entries = new Map();
  for (const name of INVENTORY) {
    const relative = 'template/' + name;
    entries.set(relative, localFile(root, relative));
  }
  return entries;
}

module.exports = { localFile, archiveName, templateFiles };
