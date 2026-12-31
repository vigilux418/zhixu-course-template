'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { gzipSync, gunzipSync } = require('node:zlib');
const { parse, applyEdits, escapeHtml } = require('./html');
const { attr, getAttr, descendants } = require('./dom');
const { isInside, mimeOf } = require('./files');
const { launchBrowser } = require('./browser');
const { checkup } = require('./checkup');

const VENDOR_DIR = path.resolve(__dirname, '../../vendor/visual');
const KATEX_DIR = path.resolve(__dirname, '../../vendor/katex');
const VISUAL_POLICY =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
const REQUIRED_CSP = {
  'default-src': ["'none'"],
  'script-src': ["'unsafe-inline'"],
  'style-src': ["'unsafe-inline'"],
  'img-src': ['data:'],
  'font-src': ['data:'],
  'connect-src': ["'none'"],
  'form-action': ["'none'"],
  'base-uri': ["'none'"]
};
const MAX_VISUAL_BYTES = 2 * 1024 * 1024;
const MAX_SNAPSHOT_BYTES = 80 * 1024;
const IMAGES = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif']);
const ALLOWED_SHARED_LIBS = ['d3', 'dagre', 'katex', 'ui', 'draw', 'trace'];
const SHARED_LIB_SET = new Set(ALLOWED_SHARED_LIBS);
const SCRIPT_LIBRARIES = {
  'zx:d3': 'd3',
  'zx:dagre': 'dagre',
  'zx:draw': 'draw',
  'zx:trace': 'trace',
  'zx:katex': 'katex'
};
const STYLE_LIBRARIES = {
  'zx:ui': 'ui',
  'zx:katex': 'katex'
};
const FORBIDDEN_ELEMENTS = new Set([
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'base',
  'template',
  'noscript',
  'noframes',
  'noembed',
  'xmp',
  'plaintext',
  'listing',
  'form',
  'audio',
  'video',
  'source',
  'track',
  'portal'
]);
const HEAD_ALLOWED_ELEMENTS = new Set(['meta', 'title', 'style', 'script']);
const FORBIDDEN_ATTRS = ['srcset', 'imagesrcset', 'imagesizes', 'ping', 'formaction', 'background'];
const FORMAT_VERSION = 1;
const OPERATING_ACTIONS = new Set(['click', 'input', 'drag', 'hover', 'keydown']);
const OBSERVING_ACTIONS = new Set(['text', 'value', 'count', 'visible', 'attr']);
const ACTIONS = new Set([...OPERATING_ACTIONS, ...OBSERVING_ACTIONS, 'wait']);

function localVisualFile(root, base, name, onSource) {
  if (typeof name !== 'string' || !name || path.isAbsolute(name) || /[:?#]/.test(name)) {
    throw new Error('Visual assets must use local paths relative to the course directory');
  }
  if (onSource && name.includes('\\')) throw new Error(`Use forward slashes in visual source paths: ${name}`);
  const target = path.resolve(base, name);
  onSource?.(path.relative(root, target).split(path.sep).join('/'));
  const file = fs.realpathSync(target);
  if (!isInside(root, file) || !fs.statSync(file).isFile())
    throw new Error(`Path escapes the course directory: ${name}`);
  return file;
}

function scriptText(text) {
  return text.replace(/<\/script/gi, '<\\/script');
}

function styleText(text) {
  return text.replace(/<\/style/gi, '<\\/style');
}

function safeAsset(root, base, file, expected, onSource) {
  const asset = localVisualFile(root, base, file, onSource);
  if (path.extname(asset).toLowerCase() !== expected) throw new Error(`Expected resource type ${expected}: ${file}`);
  return fs.readFileSync(asset, 'utf8');
}

function replaceElement(source, node, text) {
  const end = node.contentEnd === null ? node.contentStart : source.indexOf('>', node.contentEnd) + 1;
  return { start: node.offset, end, text };
}

const SAFE_CSS_URL_DATA =
  /^data:(?:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml|avif)|font\/(?:woff2?|ttf|otf)|application\/font-woff2?);/i;
const SAFE_IMAGE_DATA = /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml|avif);/i;

function getAttrCI(el, name) {
  const target = name.toLowerCase();
  return el.attrs.find((item) => item.name.toLowerCase() === target);
}

/* Normalize line endings and null characters before scanning CSS. */
function preprocessCss(css) {
  return String(css ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\f/g, '\n')
    .replace(/\0/g, '\uFFFD');
}

function decodeCssEscapes(text, allowLineContinuation = false) {
  return text.replace(/\\(?:([0-9a-fA-F]{1,6})[ \t\n]?|(\n)|(.))/g, (_, hex, nl, ch) => {
    if (nl !== undefined) return allowLineContinuation ? '' : '\n';
    if (ch !== undefined) return ch;
    const code = parseInt(hex, 16);
    if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '\uFFFD';
    return String.fromCodePoint(code);
  });
}

function readCssQuoted(text, start) {
  const quote = text[start];
  let raw = '';
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\n') return null;
    if (ch === '\\') {
      if (i + 1 >= text.length) return null;
      const esc = text.slice(i).match(/^\\(?:[0-9a-fA-F]{1,6}[ \t\n]?|[\s\S])/);
      raw += esc[0];
      i += esc[0].length;
      continue;
    }
    if (ch === quote) return { value: decodeCssEscapes(raw, true), raw, end: i + 1 };
    raw += ch;
    i += 1;
  }
  return null;
}

function skipCssBadString(text, start) {
  let i = start + 1;
  while (i < text.length) {
    if (text[i] === '\n') return i;
    if (text[i] === '\\' && i + 1 < text.length) {
      const esc = text.slice(i).match(/^\\(?:[0-9a-fA-F]{1,6}[ \t\n]?|[\s\S])/);
      i += esc[0].length;
      continue;
    }
    i += 1;
  }
  return text.length;
}

/* Strip comments and decode escapes outside strings without modifying quoted URL data. */
function normalizeCssForScan(css) {
  const pre = preprocessCss(css);
  let out = '';
  let i = 0;
  while (i < pre.length) {
    const ch = pre[i];
    if (ch === "'" || ch === '"') {
      const q = readCssQuoted(pre, i);
      if (q) {
        out += pre.slice(i, q.end);
        i = q.end;
      } else {
        // CSS Syntax Level 3 §4.3.5: bad-string consumes through the next unescaped newline or EOF.
        out += ' ';
        i = skipCssBadString(pre, i);
      }
      continue;
    }
    if (ch === '/' && pre[i + 1] === '*') {
      const end = pre.indexOf('*/', i + 2);
      out += ' ';
      i = end === -1 ? pre.length : end + 2;
      continue;
    }
    if (ch === '\\' && i + 1 < pre.length && pre[i + 1] !== '\n') {
      const esc = pre.slice(i).match(/^\\(?:([0-9a-fA-F]{1,6})[ \t\n]?|(.))/);
      if (esc) {
        const decoded = decodeCssEscapes(esc[0], false);
        // Escaped punctuation outside strings is an ident code point, never a delimiter (quote/paren/comment/#).
        out += /['"\\()/*#]/.test(decoded) ? '\uFFFD' : decoded;
        i += esc[0].length;
        continue;
      }
    }
    out += ch;
    i += 1;
  }
  return out;
}

function readBalancedParen(text, openIndex) {
  let depth = 1;
  let i = openIndex + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "'" || ch === '"') {
      const q = readCssQuoted(text, i);
      if (!q) return -1;
      i = q.end;
      continue;
    }
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

/* Reject nested markup in foreign style elements. */
function styleElementCss(el, rawHtml, where) {
  if (el.foreign) {
    if (el.children.some((child) => child.type !== 'text')) {
      throw new Error(`${where}: a foreign-namespace <style> cannot contain nested tags or comments`);
    }
    return el.children.map((child) => child.value).join('');
  }
  return el.contentStart !== null && el.contentEnd !== null ? rawHtml.slice(el.contentStart, el.contentEnd) : '';
}

/* Validate embedded CSS and inline styles against the offline resource policy. */
function validateVisualCss(css, where = 'Visual stylesheet') {
  if (/<\/style/i.test(css)) throw new Error(`${where}: unexpected </style sequence`);
  const stripped = normalizeCssForScan(css);
  if (/<\/style/i.test(stripped)) throw new Error(`${where}: unexpected </style sequence`);
  // Mask out top-level quoted strings when searching for @import / url( / src( / image-set(, preserving exact offsets.
  let unquoted = '';
  for (let i = 0; i < stripped.length;) {
    const ch = stripped[i];
    if (ch === "'" || ch === '"') {
      const q = readCssQuoted(stripped, i);
      if (q) {
        unquoted += ' '.repeat(q.end - i);
        i = q.end;
        continue;
      }
    }
    unquoted += ch;
    i += 1;
  }
  if (/@import(?![a-z0-9_-])/i.test(unquoted)) throw new Error(`${where}: @import is not supported`);
  for (const match of unquoted.matchAll(/(?<![a-z0-9_-])(?:url|src)\s*\(/gi)) {
    let i = match.index + match[0].length;
    while (i < stripped.length && /\s/.test(stripped[i])) i += 1;
    let target;
    if (stripped[i] === "'" || stripped[i] === '"') {
      const q = readCssQuoted(stripped, i);
      if (!q) throw new Error(`${where}: unterminated quoted URL`);
      target = q.value.trim();
      let rest = q.end;
      while (rest < stripped.length && /\s/.test(stripped[rest])) rest += 1;
      if (stripped[rest] !== ')') {
        throw new Error(`${where}: URL modifiers are unsupported or the closing parenthesis is missing`);
      }
    } else {
      const close = stripped.indexOf(')', i);
      if (close === -1) throw new Error(`${where}: unterminated url()`);
      target = stripped.slice(i, close).trim();
      if (/['"(\s]/.test(target)) {
        throw new Error(`${where}: invalid url() syntax`);
      }
    }
    if (!target || target.startsWith('#') || SAFE_CSS_URL_DATA.test(target)) continue;
    throw new Error(`${where}: external or unembedded resource: ${target.slice(0, 60)}`);
  }
  for (const match of unquoted.matchAll(/(?<![a-z0-9_-])(?:-webkit-)?image-set\s*\(/gi)) {
    const open = match.index + match[0].length - 1;
    const close = readBalancedParen(stripped, open);
    if (close === -1) throw new Error(`${where}: unterminated image-set()`);
    const body = stripped.slice(open + 1, close);
    let i = 0;
    while (i < body.length) {
      if (/^type\s*\(/i.test(body.slice(i)) && (i === 0 || !/[a-z0-9_-]/i.test(body[i - 1]))) {
        const tOpen = body.indexOf('(', i);
        const tClose = readBalancedParen(body, tOpen);
        if (tClose === -1) throw new Error(`${where}: unterminated type() in image-set()`);
        i = tClose + 1;
        continue;
      }
      if (body[i] === "'" || body[i] === '"') {
        const q = readCssQuoted(body, i);
        if (!q) throw new Error(`${where}: unterminated string in image-set()`);
        const target = q.value.trim();
        if (!SAFE_IMAGE_DATA.test(target)) {
          throw new Error(`${where}: image-set() accepts only data:image/ URLs`);
        }
        i = q.end;
        continue;
      }
      i += 1;
    }
  }
}

/* Check that the CSP restricts all resource classes. */
function isStrictVisualCsp(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  const map = new Map();
  for (const raw of value.split(';')) {
    const part = raw.trim();
    if (!part) continue;
    const tokens = part.split(/\s+/);
    const name = tokens[0].toLowerCase();
    const vals = tokens.slice(1).map((token) => token.toLowerCase());
    if (!vals.length || map.has(name)) return false;
    map.set(name, vals);
  }
  for (const [directive, expected] of Object.entries(REQUIRED_CSP)) {
    const actual = map.get(directive);
    if (!actual || actual.length !== expected.length || actual.some((item, index) => item !== expected[index])) {
      return false;
    }
  }
  for (const [directive, vals] of map) {
    if (directive in REQUIRED_CSP) continue;
    if (vals.some((item) => item !== "'none'" && item !== 'data:')) return false;
  }
  return true;
}

/* Validate decoded HTML before embedding it as a sandboxed visual. */
function validateVisualHtml(html, expectedLibs = null) {
  if (typeof html !== 'string' || !html.trim()) return 'Empty visual document';
  if (Buffer.byteLength(html) > MAX_VISUAL_BYTES) return 'Decoded visual exceeds the 2 MiB limit';
  if (/<!-->|<!--->|--!>/.test(html)) return 'Invalid HTML comment terminator in visual';
  const parsed = parse(html);
  if (parsed.problems.length) {
    const problem = parsed.problems[0];
    return `Visual HTML, line ${problem.line}: ${problem.message}`;
  }
  const all = [...descendants(parsed.root)];
  const htmlNodes = all.filter((node) => node.name.toLowerCase() === 'html');
  const headNodes = all.filter((node) => node.name.toLowerCase() === 'head');
  const bodyNodes = all.filter((node) => node.name.toLowerCase() === 'body');
  if (htmlNodes.length !== 1 || headNodes.length !== 1 || bodyNodes.length !== 1) {
    return 'A visual must contain exactly one html, head and body element';
  }
  const [htmlEl] = htmlNodes;
  const [head] = headNodes;
  const [body] = bodyNodes;
  if (htmlEl.parent !== parsed.root || head.parent !== htmlEl || body.parent !== htmlEl || head.offset > body.offset) {
    return 'Expected head and body as direct children of html';
  }

  let hasStrictCsp = false;
  let seenScript = false;
  const libPlaceholders = new Set();
  for (const el of all) {
    const at = `Visual, line ${el.line}`;
    const lowerName = el.name.toLowerCase();
    if (FORBIDDEN_ELEMENTS.has(lowerName)) return `${at}: disallowed element <${el.name}>`;
    if (el.foreign && lowerName === 'textarea') {
      return `${at}: <${el.name}> is not allowed in SVG or MathML`;
    }
    if (el.foreign && lowerName === 'title' && el.children.some((child) => child.type !== 'text')) {
      return `${at}: nested tags and comments are not allowed in SVG or MathML titles`;
    }
    if (el.parent === head && !HEAD_ALLOWED_ELEMENTS.has(lowerName)) {
      return `${at}: <${el.name}> cannot be a direct child of <head>`;
    }
    for (const forbidden of FORBIDDEN_ATTRS) {
      if (getAttrCI(el, forbidden)) return `${at}: disallowed attribute ${forbidden}`;
    }
    const httpEquiv = getAttrCI(el, 'http-equiv');
    if (httpEquiv) {
      if (
        lowerName !== 'meta' ||
        el.foreign ||
        el.parent !== head ||
        httpEquiv.value.trim().toLowerCase() !== 'content-security-policy'
      ) {
        return `${at}: http-equiv="${httpEquiv.value}" is not allowed`;
      }
      if (seenScript) return `${at}: Content-Security-Policy must precede all scripts`;
      if (!isStrictVisualCsp(getAttrCI(el, 'content')?.value || '')) {
        return `${at}: Content-Security-Policy does not meet the offline requirements`;
      }
      hasStrictCsp = true;
    }
    const styleAttr = getAttrCI(el, 'style');
    if (styleAttr) {
      try {
        validateVisualCss(styleAttr.value, `${at}, inline style`);
      } catch (error) {
        return error.message;
      }
    }
    if (lowerName === 'style') {
      const lib = getAttrCI(el, 'data-zx-lib')?.value;
      if (lib) {
        const base = lib === 'katex-css' ? 'katex' : lib;
        if (!SHARED_LIB_SET.has(base)) return `${at}: unknown shared stylesheet ${lib}`;
        libPlaceholders.add(base);
      }
      try {
        const css = styleElementCss(el, html, `${at}, stylesheet`);
        validateVisualCss(css, `${at}, stylesheet`);
      } catch (error) {
        return error.message;
      }
    }
    if (lowerName === 'script') {
      seenScript = true;
      if (el.foreign) return `${at}: scripts are not allowed in SVG or MathML`;
      const scriptType = (getAttrCI(el, 'type')?.value || '').trim().toLowerCase();
      if (scriptType === 'module' || ['async', 'defer', 'nomodule'].some((name) => getAttrCI(el, name))) {
        return `${at}: remove module, async, defer or nomodule from the script`;
      }
      if (
        getAttrCI(el, 'src') ||
        getAttrCI(el, 'href') ||
        el.attrs.some((item) => item.name.toLowerCase().endsWith(':href'))
      ) {
        return `${at}: use an inline script or shared library placeholder without src or href`;
      }
      const jsText =
        el.contentStart !== null && el.contentEnd !== null ? html.slice(el.contentStart, el.contentEnd) : '';
      if (/<!--[\s\S]*?<\s*script\b/i.test(jsText)) {
        return `${at}: unsafe nested HTML comment and script delimiters`;
      }
      const lib = getAttrCI(el, 'data-zx-lib')?.value;
      if (lib) {
        if (!SHARED_LIB_SET.has(lib)) return `${at}: unknown shared script ${lib}`;
        libPlaceholders.add(lib);
      }
      continue;
    }
    const src = getAttrCI(el, 'src');
    const href = getAttrCI(el, 'href');
    if (lowerName === 'img' && src) {
      if (!SAFE_IMAGE_DATA.test(src.value.trim())) {
        return `${at}: <img> requires an embedded data:image/ URL`;
      }
    } else if (src) {
      return `${at}: external or unembedded src is not allowed`;
    }
    if (href && !href.value.trim().startsWith('#')) {
      return `${at}: href may only reference a fragment in this document`;
    }
    for (const item of el.attrs) {
      const attrLower = item.name.toLowerCase();
      if (
        attrLower === 'xlink:href' ||
        attrLower.endsWith(':href') ||
        ['action', 'poster', 'data'].includes(attrLower)
      ) {
        const value = item.value.trim();
        if (value && !value.startsWith('#')) return `${at}: disallowed resource attribute ${item.name}`;
      }
    }
  }
  if (!hasStrictCsp) return 'Missing offline Content-Security-Policy meta tag in the visual head';
  if (expectedLibs) {
    for (const lib of libPlaceholders) {
      if (!expectedLibs.has(lib)) return `Shared library not declared in data-visual-libs: ${lib}`;
    }
  }
  return null;
}

/* Read shared libraries from the selected template installation. */
function readSharedLibSource(id, templateDir = path.resolve(VENDOR_DIR, '../..')) {
  const visualDir = path.join(templateDir, 'vendor', 'visual');
  const katexDir = path.join(templateDir, 'vendor', 'katex');
  if (id === 'd3') {
    return {
      js: fs.readFileSync(path.join(visualDir, 'd3.min.js'), 'utf8'),
      license: { label: 'D3', file: path.join(visualDir, 'D3-LICENSE.txt') }
    };
  }
  if (id === 'draw' || id === 'trace') {
    const file = id === 'draw' ? 'drawing.js' : 'trace.js';
    return { js: fs.readFileSync(path.join(templateDir, 'tools', 'lib', file), 'utf8') };
  }
  if (id === 'dagre') {
    return {
      js: fs.readFileSync(path.join(visualDir, 'dagre.min.js'), 'utf8'),
      license: { label: 'Dagre', file: path.join(visualDir, 'DAGRE-LICENSE.txt') }
    };
  }
  if (id === 'ui') {
    return { css: fs.readFileSync(path.join(visualDir, 'ui.css'), 'utf8') };
  }
  if (id === 'katex') {
    const inlinePath = path.join(visualDir, 'katex-inline.css');
    const css = fs.existsSync(inlinePath)
      ? fs.readFileSync(inlinePath, 'utf8')
      : fs
          .readFileSync(path.join(katexDir, 'katex.min.css'), 'utf8')
          .replace(
            /url\((['"]?)(fonts\/[\w.-]+\.woff2?)\1\)/g,
            (_, __, rel) =>
              `url(data:${mimeOf(path.join(katexDir, rel))};base64,${fs.readFileSync(path.join(katexDir, rel)).toString('base64')})`
          );
    return {
      css,
      js: fs.readFileSync(path.join(katexDir, 'katex.min.js'), 'utf8'),
      license: { label: 'KaTeX', file: path.join(katexDir, 'LICENSE') }
    };
  }
  throw new Error(`Unknown shared visual library: ${id}`);
}

/* Expand placeholders for isolated replay. */
function hydrateVisualHtml(html, libs = [], templateDir = path.resolve(VENDOR_DIR, '../..')) {
  let out = html;
  const loaded = new Map();
  const get = (id) => {
    if (!loaded.has(id)) loaded.set(id, readSharedLibSource(id, templateDir));
    return loaded.get(id);
  };
  out = out.replace(/<style\s+data-zx-lib="([a-z0-9-]+)"([^>]*)><\/style>/gi, (match, id, rest) => {
    const key = id === 'katex-css' ? 'katex' : id;
    if (!SHARED_LIB_SET.has(key)) return match;
    const src = get(key);
    if (!src.css) return match;
    return `<style${rest}>${styleText(src.css)}</style>`;
  });
  out = out.replace(/<script\s+data-zx-lib="([a-z0-9-]+)"([^>]*)><\/script>/gi, (match, id, rest) => {
    if (!SHARED_LIB_SET.has(id)) return match;
    const src = get(id);
    if (!src.js) return match;
    return `<script${rest}>${scriptText(src.js)}</script>`;
  });
  for (const id of libs) {
    if (SHARED_LIB_SET.has(id)) get(id);
  }
  return out;
}

const VISUAL_BASE_STYLE = `:root{color-scheme:light;--visual-paper:#fcfcfa;--visual-wash:#f3f4f3;--visual-raise:#ffffff;--visual-ink:#14181f;--visual-text:#2a2f38;--visual-muted:#5f6875;--visual-accent:#2757c6;--visual-accent-strong:#1b3f96;--visual-accent-wash:#eaf0fc;--visual-on-accent:#ffffff;--visual-rule:#e2e4e3;--visual-rule-strong:#c5c9c9;--visual-good:#1c7449;--visual-good-wash:#e6f4ec;--visual-bad:#b93225;--visual-bad-wash:#fbebe8;--visual-mark:#9a5b0a;--visual-mark-wash:#fbf1dc}
:root[data-tone=sepia]{color-scheme:light;--visual-paper:#f6f0e3;--visual-wash:#ece4d2;--visual-raise:#fbf7ec;--visual-ink:#2a2318;--visual-text:#3a3125;--visual-muted:#6a5f4c;--visual-accent:#2a52a8;--visual-accent-strong:#1c3a7c;--visual-accent-wash:#e4e3dc;--visual-on-accent:#ffffff;--visual-rule:#ddd3be;--visual-rule-strong:#c2b69c;--visual-good:#1f6b45;--visual-good-wash:#e1e8d2;--visual-bad:#a82f23;--visual-bad-wash:#f3dfd3;--visual-mark:#8a5208;--visual-mark-wash:#f1e3c2}
:root[data-tone=dark]{color-scheme:dark;--visual-paper:#15181d;--visual-wash:#1d2128;--visual-raise:#21262e;--visual-ink:#eef1f5;--visual-text:#c9cfd9;--visual-muted:#949eac;--visual-accent:#8ab0fb;--visual-accent-strong:#b1cbfd;--visual-accent-wash:#1c2940;--visual-on-accent:#0f1522;--visual-rule:#2c323b;--visual-rule-strong:#414a57;--visual-good:#73cf9d;--visual-good-wash:#17291f;--visual-bad:#f08d80;--visual-bad-wash:#321c19;--visual-mark:#e3b15d;--visual-mark-wash:#2e2717}
*,*::before,*::after{box-sizing:border-box}
body{margin:0;background:var(--visual-paper);color:var(--visual-ink);font-family:system-ui,-apple-system,'Segoe UI','PingFang SC','Microsoft YaHei UI',sans-serif;line-height:1.5}svg,img,canvas{max-width:100%;height:auto}`;

/** Compile the original visual document into one offline, author-supplied artifact. */
function bundleVisual(
  root,
  sourceFile,
  { inlineLibs = false, templateDir = path.resolve(VENDOR_DIR, '../..'), onSource } = {}
) {
  const source = fs.readFileSync(sourceFile, 'utf8');
  const parsed = parse(source);
  if (parsed.problems.length) {
    const problem = parsed.problems[0];
    throw new Error(`Visual HTML, line ${problem.line}: ${problem.message}`);
  }
  const all = [...descendants(parsed.root)];
  const head = all.find((node) => node.name === 'head');
  if (!head || !all.some((node) => node.name === 'body'))
    throw new Error('Expected a complete HTML document with head and body');
  const base = path.dirname(sourceFile);
  const edits = [];
  const usedLibs = [];
  const markLib = (id) => {
    if (!usedLibs.includes(id)) usedLibs.push(id);
  };
  let katexCssEmitted = false;

  for (const el of all) {
    const lowerName = el.name.toLowerCase();
    const src = getAttrCI(el, 'src');
    const href = getAttrCI(el, 'href');
    const at = `Line ${el.line}`;
    if (
      FORBIDDEN_ELEMENTS.has(lowerName) ||
      FORBIDDEN_ATTRS.some((name) => getAttrCI(el, name)) ||
      getAttrCI(el, 'http-equiv')
    ) {
      throw new Error(`${at}: unsupported element or resource attribute`);
    }
    if (el.foreign && lowerName === 'textarea') {
      throw new Error(`${at}: <${el.name}> is not allowed in SVG or MathML`);
    }
    if (el.foreign && lowerName === 'title' && el.children.some((child) => child.type !== 'text')) {
      throw new Error(`${at}: nested tags and comments are not allowed in SVG or MathML titles`);
    }
    const styleAttr = getAttrCI(el, 'style');
    if (styleAttr) validateVisualCss(styleAttr.value, `${at}, inline style`);
    if (lowerName === 'style') {
      const css = styleElementCss(el, source, `${at}, stylesheet`);
      validateVisualCss(css, `${at}, stylesheet`);
    }
    if (lowerName === 'script') {
      if (el.foreign) throw new Error(`${at}: scripts are not allowed in SVG or MathML`);
      if (href || el.attrs.some((item) => item.name.toLowerCase().endsWith(':href'))) {
        throw new Error(`${at}: scripts cannot use href or xlink:href`);
      }
      if (
        (getAttrCI(el, 'type')?.value || '').trim().toLowerCase() === 'module' ||
        ['async', 'defer', 'nomodule'].some((name) => getAttrCI(el, name))
      ) {
        throw new Error(`${at}: use a classic script. Place scripts that depend on the DOM at the end of body.`);
      }
      if (!src) continue;
      const sharedId = Object.hasOwn(SCRIPT_LIBRARIES, src.value) && SCRIPT_LIBRARIES[src.value];
      const attrs = el.attrs
        .filter(({ name }) => name === 'id' || (name.startsWith('data-') && name !== 'data-zx-lib'))
        .map(({ name, value }) => ` ${name}="${escapeHtml(value)}"`)
        .join('');
      if (sharedId) {
        markLib(sharedId);
        if (inlineLibs) {
          const lib = readSharedLibSource(sharedId, templateDir);
          const prefix = sharedId === 'katex' && !katexCssEmitted ? `<style>${styleText(lib.css)}</style>` : '';
          if (sharedId === 'katex') katexCssEmitted = true;
          edits.push(replaceElement(source, el, `${prefix}<script${attrs}>${scriptText(lib.js)}</script>`));
        } else {
          const prefix = sharedId === 'katex' && !katexCssEmitted ? '<style data-zx-lib="katex-css"></style>' : '';
          if (sharedId === 'katex') katexCssEmitted = true;
          edits.push(replaceElement(source, el, `${prefix}<script data-zx-lib="${sharedId}"${attrs}></script>`));
        }
        continue;
      }
      const text = safeAsset(root, base, src.value, '.js', onSource);
      edits.push(replaceElement(source, el, `<script${attrs}>${scriptText(text)}</script>`));
      continue;
    }
    if (el.name === 'link' && attr(el, 'rel') === 'stylesheet' && href) {
      const sharedStyle = Object.hasOwn(STYLE_LIBRARIES, href.value) && STYLE_LIBRARIES[href.value];
      const media = attr(el, 'media');
      const mediaAttr = media ? ` media="${escapeHtml(media)}"` : '';
      if (sharedStyle) {
        markLib(sharedStyle);
        if (sharedStyle === 'katex') {
          if (katexCssEmitted) {
            edits.push(replaceElement(source, el, ''));
            continue;
          }
          katexCssEmitted = true;
        }
        if (inlineLibs) {
          const lib = readSharedLibSource(sharedStyle, templateDir);
          edits.push(replaceElement(source, el, `<style${mediaAttr}>${styleText(lib.css)}</style>`));
        } else {
          const token = sharedStyle === 'katex' ? 'katex-css' : sharedStyle;
          edits.push(replaceElement(source, el, `<style data-zx-lib="${token}"${mediaAttr}></style>`));
        }
        continue;
      }
      const css = safeAsset(root, base, href.value, '.css', onSource);
      validateVisualCss(css, `${at}, stylesheet`);
      edits.push(replaceElement(source, el, `<style${mediaAttr}>${css}</style>`));
      continue;
    }
    if (el.name === 'img' && src) {
      if (/^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml|avif);/i.test(src.value.trim())) continue;
      const imageFile = localVisualFile(root, base, src.value, onSource);
      if (!IMAGES.has(path.extname(imageFile).toLowerCase())) throw new Error(`${at}: unsupported local image`);
      const data = fs.readFileSync(imageFile).toString('base64');
      edits.push({ start: src.offset, end: src.end, text: `src="data:${mimeOf(imageFile)};base64,${data}"` });
      continue;
    }
    if (src || (href && !href.value.startsWith('#')))
      throw new Error(`${at}: embed resources and link only to internal fragments`);
    for (const name of ['xlink:href', 'action', 'poster', 'data']) {
      const value = getAttr(el, name)?.value;
      if (value && !value.startsWith('#')) throw new Error(`${at}: external resource attribute ${name}`);
    }
  }

  let notice = '';
  if (inlineLibs) {
    const blocks = [];
    for (const id of usedLibs) {
      const lib = readSharedLibSource(id, templateDir);
      if (!lib.license || !fs.existsSync(lib.license.file)) continue;
      const text = fs.readFileSync(lib.license.file, 'utf8').replace(/--!?>/g, '-- >').replace(/<!--/g, '< !--');
      blocks.push(`<!-- ${lib.license.label} distribution\n${text.trimEnd()}\n-->`);
    }
    notice = blocks.length ? ` ${blocks.join(' ')} ` : '';
  }

  const shared = `<meta http-equiv="Content-Security-Policy" content="${VISUAL_POLICY}"><style>\n${VISUAL_BASE_STYLE}\n</style>${RUNTIME_BRIDGE}`;
  edits.push({ start: head.contentStart, end: head.contentStart, text: shared + notice });
  const html = applyEdits(source, edits);
  if (Buffer.byteLength(html) > MAX_VISUAL_BYTES)
    throw new Error('Visual exceeds 2 MiB. Reduce asset sizes or drawing complexity.');
  const issue = validateVisualHtml(html, inlineLibs ? new Set() : new Set(usedLibs));
  if (issue) throw new Error(issue);
  const legacyNames = usedLibs.map(
    (id) =>
      ({
        d3: 'd3.min.js',
        dagre: 'dagre.min.js',
        katex: 'katex.min.js',
        ui: 'ui.css',
        draw: 'drawing.js',
        trace: 'trace.js'
      })[id]
  );
  const standaloneHtml = inlineLibs ? html : hydrateVisualHtml(html, usedLibs, templateDir);
  return { html, standaloneHtml, libs: inlineLibs ? [] : usedLibs, libraries: legacyNames };
}

function readVisual(root, name, options = {}) {
  const realRoot = fs.realpathSync(root);
  const at = localVisualFile(realRoot, realRoot, name, options.onSource);
  const data = JSON.parse(fs.readFileSync(at, 'utf8'));
  const { version, id, title, entry, fallback, checks, height = 480 } = data ?? {};
  if (
    version !== FORMAT_VERSION ||
    !/^[a-z][a-z0-9-]*$/.test(id ?? '') ||
    typeof title !== 'string' ||
    !title.trim() ||
    typeof fallback !== 'string' ||
    !fallback.trim() ||
    !Number.isInteger(height) ||
    height < 260 ||
    height > 960 ||
    !Array.isArray(checks) ||
    !checks.length
  ) {
    throw new Error('Invalid visual manifest. Provide version, id, title, entry, fallback and at least one check.');
  }
  let operates = false;
  for (const sample of checks) {
    if (typeof sample.name !== 'string' || !Array.isArray(sample.steps) || !sample.steps.length) {
      throw new Error('Each visual check requires a name and steps');
    }
    let observed = false;
    for (const step of sample.steps) {
      if (!step || typeof step.action !== 'string' || !ACTIONS.has(step.action)) {
        throw new Error(`${sample.name}: invalid check action`);
      }
      if (step.action === 'wait') {
        if (!Number.isInteger(step.value) || step.value < 0 || step.value > 1500) {
          throw new Error(`${sample.name}: wait duration must be an integer from 0 to 1500 ms`);
        }
        continue;
      }
      if (typeof step.selector !== 'string' || !step.selector) {
        throw new Error(`${sample.name}: invalid selector`);
      }
      if (['text', 'value', 'input', 'keydown'].includes(step.action) && typeof step.value !== 'string') {
        throw new Error(`${sample.name}: expected a string value`);
      }
      if (step.action === 'count' && (!Number.isInteger(step.value) || step.value < 0)) {
        throw new Error(`${sample.name}: expected a nonnegative node count`);
      }
      if (step.action === 'attr') {
        const { name, value, min, max } = step;
        const exact = typeof value === 'string' && min === undefined && max === undefined;
        const range =
          value === undefined &&
          (min !== undefined || max !== undefined) &&
          (min === undefined || Number.isFinite(min)) &&
          (max === undefined || Number.isFinite(max)) &&
          !(min > max);
        if (typeof name !== 'string' || !/^[A-Za-z_][\w.:-]*$/.test(name) || !(exact || range)) {
          throw new Error(
            `${sample.name}: attr requires a name and either a string value or ordered numeric min/max bounds`
          );
        }
      }
      if (step.action === 'drag') {
        const hasDelta = Number.isFinite(step.dx) || Number.isFinite(step.dy);
        const hasTarget = typeof step.toSelector === 'string' && Boolean(step.toSelector);
        if (!hasDelta && !hasTarget) throw new Error(`${sample.name}: drag requires dx, dy or toSelector`);
      }
      operates ||= OPERATING_ACTIONS.has(step.action);
      observed ||= OBSERVING_ACTIONS.has(step.action);
    }
    if (!observed) throw new Error(`${sample.name}: add at least one assertion`);
  }
  if (!operates) throw new Error('At least one check must operate an interactive control');
  const file = localVisualFile(realRoot, path.dirname(at), entry, options.onSource);
  if (!/\.html$/i.test(file)) throw new Error('The visual entry point must be an HTML file');
  return { id, title, fallback, checks, height, ...bundleVisual(realRoot, file, options) };
}

/** The same error reporting and height signal accompany author tests and reader frames. */
function visualBridge(replay) {
  const errors = [];
  const benign = (message) => /^ResizeObserver loop\b/i.test(String(message ?? ''));
  const reportError = (error) => {
    const text = String(error || 'Failed to load a local resource');
    if (benign(text)) return;
    if (replay && errors.length < 10) errors.push(text.slice(0, 300));
    parent.postMessage({ kind: 'zx-visual-error', message: text.slice(0, 200) }, '*');
  };
  addEventListener(
    'error',
    (event) => {
      if (benign(event.message)) return;
      reportError(event.message || 'Failed to load a local resource');
    },
    true
  );
  addEventListener('unhandledrejection', (event) => reportError(String(event.reason)));
  addEventListener('securitypolicyviolation', (event) =>
    reportError(`Blocked resource request: ${event.blockedURI || event.violatedDirective}`)
  );
  addEventListener(
    'DOMContentLoaded',
    () => {
      const sendHeight = () => parent.postMessage({ kind: 'zx-visual-size', height: document.body.scrollHeight }, '*');
      new ResizeObserver(sendHeight).observe(document.body);
      sendHeight();
      // Authors can expose the current observation without sharing the frame DOM or future states.
      const evidence = () =>
        parent.postMessage(
          {
            kind: 'zx-visual-evidence',
            text: (document.body.dataset.zxEvidence || '').slice(0, 600)
          },
          '*'
        );
      new MutationObserver(evidence).observe(document.body, { attributeFilter: ['data-zx-evidence'] });
      if (document.body.dataset.zxEvidence) evidence();
    },
    { once: true }
  );
  addEventListener('message', async (event) => {
    if (event.source !== parent) return;
    if (event.data?.kind === 'zx-visual-tone') {
      const tone = event.data.tone;
      document.documentElement.dataset.tone = tone === 'dark' || tone === 'sepia' ? tone : 'light';
      return;
    }
    if (!replay || event.data?.kind !== 'zx-visual-check') return;
    if (event.data.tone) {
      document.documentElement.dataset.tone =
        event.data.tone === 'dark' || event.data.tone === 'sepia' ? event.data.tone : 'light';
    }
    try {
      await replay(event, errors);
    } catch (error) {
      reportError(`Visual inspection failed: ${error.message}`);
      parent.postMessage({ kind: 'zx-visual-report', checks: [], layoutIssues: [], errors }, '*');
    }
  });
}

// Only the authoring browser receives the replay driver and layout checks.
const RUNTIME_BRIDGE = `<script>(${visualBridge})();</script>`;
async function replayVisual(event, errors, checkup) {
  const observed = [];
  const results = [];
  const sync = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const waitMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const text = (value) =>
    String(value ?? '')
      .replace(/\s+/g, ' ')
      .trim();
  const shown = (node) =>
    node &&
    node.getClientRects().length > 0 &&
    node.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const isNumericInput = (el) => el.matches('input[type=range],input[type=number]');
  const sameNumeric = (actual, expected) => {
    const a = Number(actual);
    const b = Number(expected);
    if (!Number.isFinite(a) || !Number.isFinite(b) || String(actual).trim() === '' || String(expected).trim() === '') {
      return String(actual) === String(expected);
    }
    return Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));
  };
  const firePointer = (target, type, x, y, buttons) => {
    if (typeof PointerEvent === 'function') {
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          view: window,
          clientX: x,
          clientY: y,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          buttons
        })
      );
    }
  };
  const fireMouse = (target, type, x, y, buttons) => {
    target.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        clientX: x,
        clientY: y,
        buttons
      })
    );
  };
  function operable(el) {
    if (typeof el.matches === 'function' && el.matches(':disabled')) throw new Error('Control is disabled');
    if (el.getAttribute('aria-disabled') === 'true') throw new Error('Control is disabled');
    el.scrollIntoView({ block: 'nearest' });
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    if (!hit || !el.contains(hit)) throw new Error('The center of the control is obscured');
    return { rect, cx, cy, hit };
  }
  let hasRenderedDrawing = false;
  const visualFingerprint = () => {
    const parts = [];
    for (const svg of document.querySelectorAll('svg')) {
      if (!shown(svg) || svg.ownerSVGElement) continue;
      const box = svg.getBBox();
      if ((box.width || box.height) && svg.clientWidth && svg.clientHeight)
        parts.push(svg.getAttribute('viewBox'), svg.getAttribute('class'), svg.innerHTML);
    }
    for (const canvas of document.querySelectorAll('canvas')) {
      if (!shown(canvas) || !canvas.clientWidth || !canvas.clientHeight || !canvas.width || !canvas.height) continue;
      try {
        parts.push(`c:${canvas.width}x${canvas.height}:${canvas.toDataURL().slice(-64)}`);
      } catch {
        parts.push(`c:${canvas.width}x${canvas.height}`);
      }
    }
    hasRenderedDrawing ||= parts.length > 0;
    return parts.join(';');
  };
  await sync();
  await document.fonts.ready;
  const findings = new Map();
  function recordLayout(stage, step) {
    for (const issue of checkup(null, true)) {
      const key = issue.rule + '\n' + issue.message;
      const severity = issue.rule === 'control/wrap' ? 'warning' : 'error';
      if (!findings.has(key)) findings.set(key, { ...issue, stage, step, severity });
    }
  }
  recordLayout('initial');
  const initialHeight = Math.ceil(document.body.scrollHeight);
  const beforeFingerprint = visualFingerprint();
  let operated = false;
  let changed = false;

  for (const [index, step] of event.data.steps.entries()) {
    const { action, selector, value } = step;
    try {
      if (action === 'wait') {
        await waitMs(value);
        await sync();
        await document.fonts.ready;
        recordLayout(`wait ${value} ms`, index + 1);
        if (operated && !changed) changed = visualFingerprint() !== beforeFingerprint;
        continue;
      }
      const nodes = [...document.querySelectorAll(selector)];
      const el = nodes[0];
      if (action === 'count') {
        if (nodes.length !== value) throw new Error(`Expected ${value}, got ${nodes.length}`);
      } else {
        if (!shown(el)) throw new Error('No visible control or output matches this selector');
        if (action === 'click') {
          const { cx, cy } = operable(el);
          operated = true;
          if (typeof el.click === 'function') {
            el.click();
          } else {
            firePointer(el, 'pointerdown', cx, cy, 1);
            fireMouse(el, 'mousedown', cx, cy, 1);
            firePointer(el, 'pointerup', cx, cy, 0);
            fireMouse(el, 'mouseup', cx, cy, 0);
            fireMouse(el, 'click', cx, cy, 0);
          }
        }
        if (action === 'hover') {
          const { cx, cy } = operable(el);
          operated = true;
          firePointer(el, 'pointerover', cx, cy, 0);
          firePointer(el, 'pointerenter', cx, cy, 0);
          fireMouse(el, 'mouseover', cx, cy, 0);
          fireMouse(el, 'mousemove', cx, cy, 0);
        }
        if (action === 'drag') {
          const { cx, cy } = operable(el);
          let tx = cx + (Number.isFinite(step.dx) ? step.dx : 0);
          let ty = cy + (Number.isFinite(step.dy) ? step.dy : 0);
          if (step.toSelector) {
            const target = document.querySelector(step.toSelector);
            if (!shown(target)) throw new Error(`Drag destination not found: ${step.toSelector}`);
            const tr = target.getBoundingClientRect();
            tx = tr.left + tr.width / 2;
            ty = tr.top + tr.height / 2;
          }
          operated = true;
          firePointer(el, 'pointerdown', cx, cy, 1);
          fireMouse(el, 'mousedown', cx, cy, 1);
          const stepsCount = 6;
          for (let i = 1; i <= stepsCount; i += 1) {
            const px = cx + ((tx - cx) * i) / stepsCount;
            const py = cy + ((ty - cy) * i) / stepsCount;
            firePointer(el, 'pointermove', px, py, 1);
            fireMouse(window, 'mousemove', px, py, 1);
          }
          firePointer(el, 'pointerup', tx, ty, 0);
          fireMouse(window, 'mouseup', tx, ty, 0);
        }
        if (action === 'keydown') {
          operable(el);
          operated = true;
          if (typeof el.focus === 'function') el.focus();
          if (event.data.trustedKeys) {
            await new Promise((done, fail) => {
              const timer = setTimeout(() => {
                removeEventListener('message', onAck);
                fail(new Error(`Timed out dispatching trusted key ${value}`));
              }, 4000);
              const onAck = (msg) => {
                if (msg.data?.kind !== 'zx-visual-key-ack') return;
                clearTimeout(timer);
                removeEventListener('message', onAck);
                done();
              };
              addEventListener('message', onAck);
              parent.postMessage({ kind: 'zx-visual-key', key: value }, '*');
            });
          } else {
            el.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));
            el.dispatchEvent(new KeyboardEvent('keyup', { key: value, bubbles: true, cancelable: true }));
          }
        }
        if (action === 'input') {
          if (
            !el.matches(
              'input:not([type]),input:is([type=text],[type=range],[type=number],[type=search],[type=url],[type=email]),select,textarea'
            ) ||
            el.readOnly
          ) {
            throw new Error('Expected an editable input, slider, text area or select element');
          }
          operable(el);
          operated = true;
          el.value = value;
          const accepted = isNumericInput(el) ? sameNumeric(el.value, value) : el.value === value;
          if (!accepted) throw new Error(`The control did not accept ${value}. Actual value: ${el.value}`);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (action === 'attr') {
          if (nodes.length !== 1) throw new Error(`Expected one target, got ${nodes.length}`);
          const { name, min, max } = step;
          const actual = el.getAttribute(name);
          observed.push({ selector, name, actual });
          if (actual === null) throw new Error(`Missing attribute ${name}`);
          if (value !== undefined) {
            if (actual !== value) throw new Error(`Expected ${name}="${value}", got "${actual}"`);
          } else {
            const n = Number(actual);
            if (
              !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(actual.trim()) ||
              !Number.isFinite(n) ||
              n < min ||
              n > max
            ) {
              throw new Error(`Expected ${name} in [${min ?? '-Infinity'}, ${max ?? 'Infinity'}], got "${actual}"`);
            }
          }
        }
        if (action === 'text' || action === 'value') {
          const actual = action === 'text' ? text(el.textContent) : el.value;
          observed.push({ selector, actual });
          const matched =
            action === 'value' && isNumericInput(el) ? sameNumeric(actual, value) : text(actual) === text(value);
          if (!matched) throw new Error(`Expected ${value}, got ${actual}`);
        }
      }
      await sync();
      if (['click', 'input', 'keydown', 'drag', 'hover'].includes(action)) {
        await document.fonts.ready;
        recordLayout(`${action} ${selector}`, index + 1);
        if (!changed) changed = visualFingerprint() !== beforeFingerprint;
      }
    } catch (error) {
      results.push({ action, selector, step: index + 1, message: String(error.message).slice(0, 400) });
    }
  }
  await document.fonts.ready;
  if (typeof document.getAnimations === 'function') {
    for (const anim of document.getAnimations({ subtree: true })) {
      try {
        anim.finish();
      } catch {
        // Skip infinite animations.
      }
    }
  }
  await sync();
  recordLayout('final');
  const layoutIssues = [...findings.values()];
  const contentHeight = Math.ceil(document.body.scrollHeight);
  if (!changed) changed = visualFingerprint() !== beforeFingerprint;
  parent.postMessage(
    {
      kind: 'zx-visual-report',
      checks: results,
      layoutIssues,
      observed,
      initialHeight,
      contentHeight,
      hasVectorOrCanvas: Boolean(document.querySelector('svg, canvas')),
      hasRenderedDrawing,
      stateVisualChanged: operated && changed,
      errors: errors.slice(0, 10)
    },
    '*'
  );
}

const CHECK_NO_TRANSITION_STYLE =
  '<style data-zx-check-notrans>*,*::before,*::after{transition:none!important;animation:none!important}</style>';

/* Set the theme before first paint and disable transitions during inspection. */
function prepareCheckHtml(docHtml, tone) {
  const safeTone = tone === 'dark' || tone === 'sepia' ? tone : 'light';
  let out = docHtml.replace(/<html\b([^>]*)>/i, (full, attrs) => {
    const cleaned = attrs.replace(/\sdata-tone=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    return `<html${cleaned} data-tone="${safeTone}">`;
  });
  const instrument = `(${visualBridge})((event, errors) => (${replayVisual})(event, errors, ${checkup}));`;
  out = out.replace(RUNTIME_BRIDGE, () => `<script>${scriptText(instrument)}</script>`);
  out = out.replace(/<\/head>/i, `${CHECK_NO_TRANSITION_STYLE}</head>`);
  return out;
}

/* Wait for the iframe compositor and retry a potentially blank screenshot once. */
async function captureSettledShot(page, width, height) {
  const waitParentPaint = (extraMs) =>
    page.evaluate(
      (ms) =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => requestAnimationFrame(resolve), ms)))
        ),
      extraMs
    );
  // Frame metadata can arrive before the compositor paints a sandboxed child.
  for (const delay of [60, 180, 400]) {
    await waitParentPaint(delay);
    const image = await page.screenshot({ x: 0, y: 0, width, height, scale: 1 });
    const painted = await page.evaluate(async (encoded) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.fromBase64(encoded)], { type: 'image/jpeg' }));
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      const { data } = context.getImageData(0, 0, context.canvas.width, context.canvas.height);
      return data.some((channel, index) => Math.abs(channel - data[index % 4]) > 10);
    }, image.toString('base64'));
    if (painted) return image;
  }
  throw new Error('The diagram snapshot is blank. Check the initial frame and retry.');
}

async function runFrameCheck(page, html, steps, tone) {
  const prepared = prepareCheckHtml(html, tone);
  const trustedKeys = typeof page.dispatchKey === 'function' && steps.some((step) => step.action === 'keydown');
  if (!trustedKeys) {
    return page.evaluate(
      (docHtml, stepList, activeTone) =>
        new Promise((resolve, reject) => {
          document.body.style.margin = 0;
          document.body.style.background =
            activeTone === 'dark' ? '#15181d' : activeTone === 'sepia' ? '#f6f0e3' : '#fcfcfa';
          const frame = document.createElement('iframe');
          frame.sandbox = 'allow-scripts';
          frame.referrerPolicy = 'no-referrer';
          frame.style.cssText = 'display:block;border:0;width:100%;height:960px';
          const timeout = setTimeout(
            () => reject(new Error('Timed out waiting for a visual diagnostics report')),
            8000
          );
          const receive = (event) => {
            if (event.source !== frame.contentWindow || event.data?.kind !== 'zx-visual-report') return;
            clearTimeout(timeout);
            removeEventListener('message', receive);
            if (Number.isFinite(event.data.contentHeight)) {
              frame.style.height = `${Math.min(960, Math.max(260, Math.ceil(event.data.contentHeight)))}px`;
            }
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(event.data)));
          };
          addEventListener('message', receive);
          frame.addEventListener(
            'load',
            () => frame.contentWindow.postMessage({ kind: 'zx-visual-check', steps: stepList, tone: activeTone }, '*'),
            { once: true }
          );
          frame.srcdoc = docHtml;
          document.body.append(frame);
        }),
      prepared,
      steps,
      tone
    );
  }

  let signal = await page.evaluate(
    (docHtml, stepList, activeTone) => {
      document.body.style.margin = 0;
      document.body.style.background =
        activeTone === 'dark' ? '#15181d' : activeTone === 'sepia' ? '#f6f0e3' : '#fcfcfa';
      const frame = document.createElement('iframe');
      frame.sandbox = 'allow-scripts';
      frame.referrerPolicy = 'no-referrer';
      frame.style.cssText = 'display:block;border:0;width:100%;height:960px';
      const queue = [];
      let waiter = null;
      const push = (payload) => {
        if (waiter) {
          const resolve = waiter;
          waiter = null;
          resolve(payload);
        } else {
          queue.push(payload);
        }
      };
      const receive = (event) => {
        if (event.source !== frame.contentWindow) return;
        const kind = event.data?.kind;
        if (kind === 'zx-visual-key') {
          push({ type: 'key', key: event.data.key });
        } else if (kind === 'zx-visual-report') {
          removeEventListener('message', receive);
          if (Number.isFinite(event.data.contentHeight)) {
            frame.style.height = `${Math.min(960, Math.max(260, Math.ceil(event.data.contentHeight)))}px`;
          }
          requestAnimationFrame(() => requestAnimationFrame(() => push({ type: 'report', report: event.data })));
        }
      };
      addEventListener('message', receive);
      window.__zxVisualSession = {
        frame,
        next: () =>
          new Promise((resolve, reject) => {
            if (queue.length) {
              resolve(queue.shift());
              return;
            }
            const timer = setTimeout(() => {
              waiter = null;
              removeEventListener('message', receive);
              reject(new Error('Timed out waiting for a visual diagnostics report'));
            }, 8000);
            waiter = (payload) => {
              clearTimeout(timer);
              resolve(payload);
            };
          }),
        ack: () => frame.contentWindow.postMessage({ kind: 'zx-visual-key-ack' }, '*')
      };
      frame.addEventListener(
        'load',
        () =>
          frame.contentWindow.postMessage(
            { kind: 'zx-visual-check', steps: stepList, tone: activeTone, trustedKeys: true },
            '*'
          ),
        { once: true }
      );
      frame.srcdoc = docHtml;
      document.body.append(frame);
      return window.__zxVisualSession.next();
    },
    prepared,
    steps,
    tone
  );
  while (signal.type === 'key') {
    await page.dispatchKey(signal.key);
    signal = await page.evaluate(() => {
      window.__zxVisualSession.ack();
      return window.__zxVisualSession.next();
    });
  }
  await page.evaluate(() => {
    delete window.__zxVisualSession;
  });
  return signal.report;
}

async function inspectVisual(artifact, { shots, captureSnapshot = false, tones = ['light', 'dark', 'sepia'] } = {}) {
  const renderHtml = artifact.standaloneHtml || artifact.html;
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.blockRemoteResources();
    // Chromium 159 can terminate when a sandboxed srcdoc is attached to a siteless about:blank target.
    const runs = [];
    const warnings = [];
    const shotRecords = [];
    const record = (check, width, tone, name) => {
      const pageErrors = page.errors.filter((msg) => !/^ResizeObserver loop\b/i.test(msg));
      return { width, tone, name, ...check, errors: [...new Set([...check.errors, ...pageErrors])] };
    };
    let initial = null;
    let snapshotDataUri = null;
    let initialHeight663 = null;

    if (captureSnapshot || shots) {
      await page.setView({ width: 663, height: 1000 });
      await page.goto('data:text/html;charset=utf-8,<!doctype html><body></body>');
      const init = await runFrameCheck(page, renderHtml, [], 'light');
      initialHeight663 = init.contentHeight;
      const clipH = Math.min(960, Math.max(260, init.contentHeight || artifact.height || 480));
      const jpeg = await captureSettledShot(page, 663, clipH);
      initial = record(init, 663, 'light', 'initial');
      if (captureSnapshot) {
        if (jpeg.length <= MAX_SNAPSHOT_BYTES) snapshotDataUri = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
        else
          warnings.push(
            `Print snapshot omitted (${jpeg.length} bytes exceeds ${MAX_SNAPSHOT_BYTES}). Only the text fallback will print.`
          );
      }
      if (shots) {
        fs.mkdirSync(shots, { recursive: true });
        const initShot = path.join(shots, `${artifact.id}-663-light-initial.jpg`);
        fs.writeFileSync(initShot, jpeg);
        shotRecords.push({
          file: initShot,
          width: 663,
          height: clipH,
          tone: 'light',
          name: 'initial',
          initial: true,
          sha256: createHash('sha256').update(jpeg).digest('hex')
        });
      }
    }

    // Replay all behaviors on desktop. Sample smaller viewports by default and capture all requested screenshots.
    const plan = [];
    for (const tone of tones) {
      const widths = tone === 'sepia' ? [663] : [663, 325, 255];
      for (const width of widths) {
        let indices = [...artifact.checks.keys()];
        if (tone === 'sepia') indices = [0];
        else if (!shots && (width !== 663 || tone !== 'light')) indices = [width === 325 ? indices.length - 1 : 0];
        else if (tone === 'dark' && indices.length > 3) indices = [0, indices.length - 1];
        for (const i of indices) plan.push({ tone, width, sample: artifact.checks[i], index: i + 1 });
      }
    }

    let currentWidth = null;
    for (const item of plan) {
      if (item.width !== currentWidth) {
        await page.setView({ width: item.width, height: 1000 });
        currentWidth = item.width;
      }
      await page.goto('data:text/html;charset=utf-8,<!doctype html><body></body>');
      const check = await runFrameCheck(page, renderHtml, item.sample.steps, item.tone);
      if (item.tone === 'light' && item.width === 663 && initialHeight663 === null) {
        initialHeight663 = check.initialHeight;
      }
      const clipH = Math.min(960, Math.max(260, check.contentHeight || artifact.height || 480));
      if (shots) {
        fs.mkdirSync(shots, { recursive: true });
        const screenshot = await captureSettledShot(page, item.width, clipH);
        check.screenshot = path.join(shots, `${artifact.id}-${item.width}-${item.tone}-${item.index}.jpg`);
        fs.writeFileSync(check.screenshot, screenshot);
        shotRecords.push({
          file: check.screenshot,
          width: item.width,
          height: clipH,
          tone: item.tone,
          name: item.sample.name,
          initial: false,
          sha256: createHash('sha256').update(screenshot).digest('hex'),
          observed: check.observed
        });
      }
      runs.push(record(check, item.width, item.tone, item.sample.name));
    }

    const hasVectorOrCanvas = runs.some((run) => run.hasVectorOrCanvas);
    const anyVisualChange = runs.some((run) => run.stateVisualChanged);
    if (!hasVectorOrCanvas) warnings.push('No SVG or canvas detected. Check whether the visual needs a diagram.');
    else if (runs.every((run) => !run.hasRenderedDrawing))
      warnings.push('SVG or canvas elements exist, but no visible drawing dimensions were measured during replay.');
    else if (!anyVisualChange)
      warnings.push('No SVG or canvas changes detected. Verify that the controls update the drawing.');
    if (initialHeight663 !== null && Math.abs(initialHeight663 - artifact.height) > 80) {
      warnings.push(
        `Declared height ${artifact.height} differs from the initial height at 663 px (${initialHeight663}) by more than 80 px`
      );
    }

    const layoutBlocking = (issue) => (issue.severity ? issue.severity === 'error' : issue.rule !== 'control/wrap');
    const ok = (initial ? [initial, ...runs] : runs).every(
      ({ checks, errors, layoutIssues }) =>
        !checks.length && !errors.length && !(layoutIssues || []).some(layoutBlocking)
    );
    const diagnostics = {
      hasVectorOrCanvas,
      stateVisualChanged: anyVisualChange,
      manifestHeight: artifact.height,
      initialHeight663,
      snapshotBytes: snapshotDataUri ? Buffer.byteLength(snapshotDataUri) : 0,
      warnings
    };

    if (shots) {
      const bundle = {
        schema: 'zhixu-visual-critic-bundle/v1',
        id: artifact.id,
        title: artifact.title,
        fallback: artifact.fallback,
        libs: artifact.libs || [],
        htmlSha256: createHash('sha256').update(artifact.html, 'utf8').digest('hex'),
        ok,
        diagnostics,
        shots: shotRecords,
        requiredReviewFields: ['visionVerified', 'verdict', 'inspectedShots', 'scores', 'findings', 'revisions']
      };
      fs.writeFileSync(path.join(shots, 'critic-bundle.json'), JSON.stringify(bundle, null, 2) + '\n');
    }

    return {
      ok,
      browser: browser.name,
      libs: artifact.libs || [],
      libraries: artifact.libraries,
      diagnostics,
      ...(initial && { initial }),
      snapshot: snapshotDataUri,
      criticBundle: shots ? path.join(shots, 'critic-bundle.json') : undefined,
      runs
    };
  } finally {
    await browser.close();
  }
}

function visualFigure(item, { snapshot, id } = {}) {
  const figId = id || `visual-${item.id}`;
  if (typeof figId !== 'string' || !/^[a-z][a-z0-9-]*$/.test(figId)) {
    throw new Error(`Invalid figure ID: ${figId}`);
  }
  const payload = gzipSync(item.html, { level: 9 }).toString('base64');
  const libsAttr = item.libs?.length ? ` data-visual-libs="${escapeHtml(item.libs.join(','))}"` : '';
  const lines = [`<figure id="${figId}" data-zx-visual="${payload}" data-visual-height="${item.height}"${libsAttr}>`];
  const snap = snapshot ?? item.snapshot;
  if (typeof snap === 'string' && /^data:image\/(?:jpeg|png|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(snap)) {
    lines.push(`  <img data-visual-snapshot src="${snap}" alt="${escapeHtml(item.title)}（静态快照）">`);
  }
  lines.push(`  <p data-visual-fallback>${escapeHtml(item.fallback)}</p>`);
  lines.push(`  <figcaption>${escapeHtml(item.title)}</figcaption>`);
  lines.push('</figure>');
  return lines.join('\n');
}

/* Replace the figure with the requested ID, preserving surrounding lesson source. */
function writeVisualIntoLesson(root, lessonRel, figureHtml, figureId) {
  const realRoot = fs.realpathSync(root);
  const file = localVisualFile(realRoot, realRoot, lessonRel);
  const source = fs.readFileSync(file, 'utf8');
  const doc = parse(source);
  const matches = [...descendants(doc.root)].filter((node) => attr(node, 'id') === figureId);
  const [target] = matches;
  if (matches.length !== 1 || target.name !== 'figure' || target.foreign || target.contentEnd === null) {
    throw new Error(`Expected one complete <figure id="${figureId}"> in ${lessonRel}`);
  }
  const end = source.indexOf('>', target.contentEnd) + 1;
  if (end <= target.contentEnd || !/^<\/figure\s*>$/i.test(source.slice(target.contentEnd, end))) {
    throw new Error(`Invalid closing tag for figure "${figureId}" in ${lessonRel}`);
  }
  const spec = attr(target, 'data-source');
  if (spec) figureHtml = figureHtml.replace(/^<figure /, () => `<figure data-source="${escapeHtml(spec)}" `);
  const updated = applyEdits(source, [{ start: target.offset, end, text: figureHtml }]);
  writeAtomically(file, updated);
  return path.relative(realRoot, file).replace(/\\/g, '/');
}

/* Bound decompression before validating the visual document. */
function decodeVisualPayload(raw) {
  if (typeof raw !== 'string') return { error: 'Missing data-zx-visual payload' };
  const cleaned = raw.replace(/\s+/g, '');
  if (!cleaned || cleaned.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)) {
    return { error: 'Invalid Base64 encoding in data-zx-visual' };
  }
  const buf = Buffer.from(cleaned, 'base64');
  if (!buf.length || buf.toString('base64') !== cleaned) {
    return { error: 'Corrupt Base64 payload in data-zx-visual' };
  }
  try {
    const out = gunzipSync(buf, { maxOutputLength: MAX_VISUAL_BYTES + 1 });
    if (out.length > MAX_VISUAL_BYTES) return { error: 'Decoded visual exceeds the 2 MiB limit' };
    return { html: out.toString('utf8') };
  } catch (error) {
    return {
      error: `Could not decompress data-zx-visual: ${error.code === 'ERR_BUFFER_TOO_LARGE' ? 'payload exceeds 2 MiB' : error.message}`
    };
  }
}

function writeAtomically(file, content) {
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  const fd = fs.openSync(temporary, 'wx', fs.existsSync(file) ? fs.statSync(file).mode : 0o666);
  try {
    try {
      fs.writeFileSync(fd, content, 'utf8');
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

/* Validate before creating directories. Never truncate a lesson, source file or manifest with --out. */
function writeFigureFragment(root, out, figure, into) {
  const realRoot = fs.realpathSync(root);
  const output = path.resolve(realRoot, out);
  if (
    !isInside(realRoot, output) ||
    !/\.(?:html?|txt)$/i.test(out) ||
    (into && path.relative(output, path.resolve(realRoot, into)) === '')
  )
    throw new Error('Use a separate HTML or text fragment inside the course directory for --out');
  let current = realRoot;
  for (const part of path.relative(realRoot, output).split(path.sep)) {
    current = path.join(current, part);
    if (fs.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new Error('The fragment path must not follow a symbolic link');
  }
  if (fs.existsSync(output)) {
    const existing = fs.readFileSync(output, 'utf8').trim();
    if (existing && !/^<figure(?:\s|>)[\s\S]*<\/figure>$/i.test(existing))
      throw new Error('Refusing to overwrite an existing document. Use --into to replace a figure.');
  }
  fs.mkdirSync(path.dirname(output), { recursive: true });
  writeAtomically(output, figure + '\n');
}

function drawFigure(root, manifest, { out, into } = {}) {
  const realRoot = fs.realpathSync(root);
  const file = localVisualFile(realRoot, realRoot, manifest);
  const spec = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const renderer = spec.kind === 'timeline' ? require('./trace') : require('./drawing');
  const figure = renderer.figure(spec);
  if (out) writeFigureFragment(realRoot, out, figure, into);
  if (into) writeVisualIntoLesson(realRoot, into, figure, spec.id);
  return { ok: true, id: spec.id, kind: spec.kind, out, into, ...(!out && !into ? { figure } : {}) };
}

module.exports = {
  drawFigure,
  writeFigureFragment,
  ALLOWED_SHARED_LIBS,
  MAX_SNAPSHOT_BYTES,
  decodeVisualPayload,
  inspectVisual,
  readVisual,
  validateVisualHtml,
  visualFigure,
  writeVisualIntoLesson
};
