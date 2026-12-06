'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { gzipSync, gunzipSync } = require('node:zlib');
const { parse, applyEdits, escapeHtml } = require('./html');
const { attr, getAttr, descendants } = require('./dom');
const { isInside, mimeOf } = require('./files');
const { launchBrowser } = require('./browser');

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
const ALLOWED_SHARED_LIBS = ['d3', 'dagre', 'katex', 'ui'];
const SHARED_LIB_SET = new Set(ALLOWED_SHARED_LIBS);
const SCRIPT_LIBRARIES = {
  'zx:d3': 'd3',
  'zx:dagre': 'dagre',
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
const ACTIONS = new Set(['click', 'input', 'drag', 'hover', 'keydown', 'wait', 'text', 'value', 'count', 'visible']);
const OPERATING_ACTIONS = new Set(['click', 'input', 'drag', 'hover', 'keydown']);
const OBSERVING_ACTIONS = new Set(['text', 'value', 'count', 'visible']);

function localVisualFile(root, base, name) {
  if (typeof name !== 'string' || !name || path.isAbsolute(name) || /[:?#]/.test(name)) {
    throw new Error('图件只能引用课程目录中的本地相对路径');
  }
  const file = fs.realpathSync(path.resolve(base, name));
  if (!isInside(root, file) || !fs.statSync(file).isFile()) throw new Error(`路径越出课程目录：${name}`);
  return file;
}

function scriptText(text) {
  return text.replace(/<\/script/gi, '<\\/script');
}

function styleText(text) {
  return text.replace(/<\/style/gi, '<\\/style');
}

function safeAsset(root, base, file, expected) {
  const asset = localVisualFile(root, base, file);
  if (path.extname(asset).toLowerCase() !== expected) throw new Error(`资源类型应为 ${expected}：${file}`);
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

/** 按 CSS Syntax Level 3 §3.3 预处理换行与 NUL，避免 CRLF 破坏十六进制转义终止符。 */
function preprocessCss(css) {
  return String(css ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\f/g, '\n')
    .replace(/\0/g, '\uFFFD');
}

/** 按 CSS Syntax Level 3 §4.3.7 解码反斜杠转义（含字符串内反斜杠换行续行）。 */
function decodeCssEscapes(text, allowLineContinuation = false) {
  return text.replace(/\\(?:([0-9a-fA-F]{1,6})[ \t\n]?|(\n)|(.))/g, (_, hex, nl, ch) => {
    if (nl !== undefined) return allowLineContinuation ? '' : '\n';
    if (ch !== undefined) return ch;
    const code = parseInt(hex, 16);
    if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '\uFFFD';
    return String.fromCodePoint(code);
  });
}

/** 读取 CSS 引号字符串（未转义换行按 CSS §4.3.5 终止为非法字符串），返回解码后的内容与结束位置。 */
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

/** 字符串感知的 CSS 注释剥离与非字符串区转义解码，防止 "/*" / bad-string 吞注释、非字符串 \" 伪造引号或 \" 截断 data:image/svg+xml。 */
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

/** 提取 <style> 文本：外来命名空间（SVG/MathML）按 HTML5 规则使用已解码的文本子节点，防止 HTML 实体绕过。 */
function styleElementCss(el, rawHtml, where) {
  if (el.foreign) {
    if (el.children.some((child) => child.type !== 'text')) {
      throw new Error(`${where}不允许在外来命名空间 <style> 内嵌套标签或注释`);
    }
    return el.children.map((child) => child.value).join('');
  }
  return el.contentStart !== null && el.contentEnd !== null ? rawHtml.slice(el.contentStart, el.contentEnd) : '';
}

/** 校验图件内嵌 CSS 与行内 style：禁止 </style、@import（含转义/CRLF）以及非 # / data:(image|font) 的外部 url()。 */
function validateVisualCss(css, where = '图件样式') {
  if (/<\/style/i.test(css)) throw new Error(`${where}含结束标记 </style`);
  const stripped = normalizeCssForScan(css);
  if (/<\/style/i.test(stripped)) throw new Error(`${where}含结束标记 </style`);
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
  if (/@import(?![a-z0-9_-])/i.test(unquoted)) throw new Error(`${where}不支持 @import`);
  for (const match of unquoted.matchAll(/(?<![a-z0-9_-])(?:url|src)\s*\(/gi)) {
    let i = match.index + match[0].length;
    while (i < stripped.length && /\s/.test(stripped[i])) i += 1;
    let target;
    if (stripped[i] === "'" || stripped[i] === '"') {
      const q = readCssQuoted(stripped, i);
      if (!q) throw new Error(`${where}存在未闭合的 url() 引号`);
      target = q.value.trim();
      let rest = q.end;
      while (rest < stripped.length && /\s/.test(stripped[rest])) rest += 1;
      if (stripped[rest] !== ')') {
        throw new Error(`${where}的 url() 不允许附加修饰符或缺少右括号`);
      }
    } else {
      const close = stripped.indexOf(')', i);
      if (close === -1) throw new Error(`${where}存在未闭合的 url()`);
      target = stripped.slice(i, close).trim();
      if (/['"(\s]/.test(target)) {
        throw new Error(`${where}的 url() 语法非法`);
      }
    }
    if (!target || target.startsWith('#') || SAFE_CSS_URL_DATA.test(target)) continue;
    throw new Error(`${where}不允许引用外部或未内嵌地址：${target.slice(0, 60)}`);
  }
  for (const match of unquoted.matchAll(/(?<![a-z0-9_-])(?:-webkit-)?image-set\s*\(/gi)) {
    const open = match.index + match[0].length - 1;
    const close = readBalancedParen(stripped, open);
    if (close === -1) throw new Error(`${where}存在未闭合的 image-set()`);
    const body = stripped.slice(open + 1, close);
    let i = 0;
    while (i < body.length) {
      if (/^type\s*\(/i.test(body.slice(i)) && (i === 0 || !/[a-z0-9_-]/i.test(body[i - 1]))) {
        const tOpen = body.indexOf('(', i);
        const tClose = readBalancedParen(body, tOpen);
        if (tClose === -1) throw new Error(`${where}的 image-set() 含未闭合 type()`);
        i = tClose + 1;
        continue;
      }
      if (body[i] === "'" || body[i] === '"') {
        const q = readCssQuoted(body, i);
        if (!q) throw new Error(`${where}的 image-set() 含未闭合引号`);
        const target = q.value.trim();
        if (!SAFE_IMAGE_DATA.test(target)) {
          throw new Error(`${where}的 image-set 只允许 data:image/ 地址`);
        }
        i = q.end;
        continue;
      }
      i += 1;
    }
  }
}

/** 校验 CSP 策略是否满足知序图件严格离线约束。 */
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

/** 静态校验解码后的图件 HTML 是否符合离线沙箱边界（供 zx check 与打包复用）。 */
function validateVisualHtml(html, expectedLibs = null) {
  if (typeof html !== 'string' || !html.trim()) return '图件内容为空';
  if (Buffer.byteLength(html) > MAX_VISUAL_BYTES) return '图件解码后超过 2 MiB 上限';
  if (/<!-->|<!--->|--!>/.test(html)) return '图件含有不规范的 HTML 注释结束符';
  const parsed = parse(html);
  if (parsed.problems.length) {
    const problem = parsed.problems[0];
    return `图件 HTML 第 ${problem.line} 行 · ${problem.message}`;
  }
  const all = [...descendants(parsed.root)];
  const htmlNodes = all.filter((node) => node.name.toLowerCase() === 'html');
  const headNodes = all.filter((node) => node.name.toLowerCase() === 'head');
  const bodyNodes = all.filter((node) => node.name.toLowerCase() === 'body');
  if (htmlNodes.length !== 1 || headNodes.length !== 1 || bodyNodes.length !== 1) {
    return '图件必须且只能包含一个 html、head 与 body';
  }
  const [htmlEl] = htmlNodes;
  const [head] = headNodes;
  const [body] = bodyNodes;
  if (htmlEl.parent !== parsed.root || head.parent !== htmlEl || body.parent !== htmlEl || head.offset > body.offset) {
    return '图件缺少规范的 html > head 与 html > body 结构';
  }

  let hasStrictCsp = false;
  let seenScript = false;
  const libPlaceholders = new Set();
  for (const el of all) {
    const at = `图件第 ${el.line} 行`;
    const lowerName = el.name.toLowerCase();
    if (FORBIDDEN_ELEMENTS.has(lowerName)) return `${at}含有禁止的元素 <${el.name}>`;
    if (el.foreign && lowerName === 'textarea') {
      return `${at}不允许在 SVG/MathML 命名空间中使用 <${el.name}>`;
    }
    if (el.foreign && lowerName === 'title' && el.children.some((child) => child.type !== 'text')) {
      return `${at}不允许在 SVG/MathML 的 <title> 内嵌套标签或注释`;
    }
    if (el.parent === head && !HEAD_ALLOWED_ELEMENTS.has(lowerName)) {
      return `${at}的 <${el.name}> 不允许直接放入 <head>`;
    }
    for (const forbidden of FORBIDDEN_ATTRS) {
      if (getAttrCI(el, forbidden)) return `${at}含有禁止的属性 ${forbidden}`;
    }
    const httpEquiv = getAttrCI(el, 'http-equiv');
    if (httpEquiv) {
      if (
        lowerName !== 'meta' ||
        el.foreign ||
        el.parent !== head ||
        httpEquiv.value.trim().toLowerCase() !== 'content-security-policy'
      ) {
        return `${at}不允许设置 http-equiv="${httpEquiv.value}"`;
      }
      if (seenScript) return `${at}的 Content-Security-Policy 必须位于所有脚本之前`;
      if (!isStrictVisualCsp(getAttrCI(el, 'content')?.value || '')) {
        return `${at}的 Content-Security-Policy 未达到严格离线要求`;
      }
      hasStrictCsp = true;
    }
    const styleAttr = getAttrCI(el, 'style');
    if (styleAttr) {
      try {
        validateVisualCss(styleAttr.value, `${at}行内样式`);
      } catch (error) {
        return error.message;
      }
    }
    if (lowerName === 'style') {
      const lib = getAttrCI(el, 'data-zx-lib')?.value;
      if (lib) {
        const base = lib === 'katex-css' ? 'katex' : lib;
        if (!SHARED_LIB_SET.has(base)) return `${at}引用了未知共享样式库 ${lib}`;
        libPlaceholders.add(base);
      }
      try {
        const css = styleElementCss(el, html, `${at}样式`);
        validateVisualCss(css, `${at}样式`);
      } catch (error) {
        return error.message;
      }
    }
    if (lowerName === 'script') {
      seenScript = true;
      if (el.foreign) return `${at}不允许在 SVG/MathML 命名空间中使用 <script>`;
      const scriptType = (getAttrCI(el, 'type')?.value || '').trim().toLowerCase();
      if (scriptType === 'module' || ['async', 'defer', 'nomodule'].some((name) => getAttrCI(el, name))) {
        return `${at}脚本不允许使用 module / async / defer / nomodule`;
      }
      if (
        getAttrCI(el, 'src') ||
        getAttrCI(el, 'href') ||
        el.attrs.some((item) => item.name.toLowerCase().endsWith(':href'))
      ) {
        return `${at}脚本必须内嵌或通过受控共享库占位，不能带 src/href`;
      }
      const jsText =
        el.contentStart !== null && el.contentEnd !== null ? html.slice(el.contentStart, el.contentEnd) : '';
      if (/<!--[\s\S]*?<\s*script\b/i.test(jsText)) {
        return `${at}脚本含不安全的 HTML 注释与 <script 嵌套序列`;
      }
      const lib = getAttrCI(el, 'data-zx-lib')?.value;
      if (lib) {
        if (!SHARED_LIB_SET.has(lib)) return `${at}引用了未知共享脚本库 ${lib}`;
        libPlaceholders.add(lib);
      }
      continue;
    }
    const src = getAttrCI(el, 'src');
    const href = getAttrCI(el, 'href');
    if (lowerName === 'img' && src) {
      if (!SAFE_IMAGE_DATA.test(src.value.trim())) {
        return `${at}的 <img> 必须使用内嵌 data:image/ 地址`;
      }
    } else if (src) {
      return `${at}不允许带外部或未内嵌的 src`;
    }
    if (href && !href.value.trim().startsWith('#')) {
      return `${at}的 href 只能指向图件内部锚点（#...）`;
    }
    for (const item of el.attrs) {
      const attrLower = item.name.toLowerCase();
      if (
        attrLower === 'xlink:href' ||
        attrLower.endsWith(':href') ||
        ['action', 'poster', 'data'].includes(attrLower)
      ) {
        const value = item.value.trim();
        if (value && !value.startsWith('#')) return `${at}发现不允许的资源属性 ${item.name}`;
      }
    }
  }
  if (!hasStrictCsp) return '图件 <head> 缺少严格的离线 Content-Security-Policy <meta>';
  if (expectedLibs) {
    for (const lib of libPlaceholders) {
      if (!expectedLibs.has(lib)) return `图件包含未在 data-visual-libs 中声明的共享库占位：${lib}`;
    }
  }
  return null;
}

/** 读取随母版分发的共享图件库源码（字体已内联为 data:）。 */
function readSharedLibSource(id, templateDir = path.resolve(VENDOR_DIR, '../..')) {
  const visualDir = path.join(templateDir, 'vendor', 'visual');
  const katexDir = path.join(templateDir, 'vendor', 'katex');
  if (id === 'd3') {
    return {
      js: fs.readFileSync(path.join(visualDir, 'd3.min.js'), 'utf8'),
      license: { label: 'D3', file: path.join(visualDir, 'D3-LICENSE.txt') }
    };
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
  throw new Error(`未知共享图件库：${id}`);
}

/** 把含 data-zx-lib 占位的图件 HTML 展开为可直接放入 srcdoc 的完整独立 HTML。 */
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
function bundleVisual(root, sourceFile, { inlineLibs = false, templateDir = path.resolve(VENDOR_DIR, '../..') } = {}) {
  const source = fs.readFileSync(sourceFile, 'utf8');
  const parsed = parse(source);
  if (parsed.problems.length) {
    const problem = parsed.problems[0];
    throw new Error(`图件 HTML 第 ${problem.line} 行 · ${problem.message}`);
  }
  const all = [...descendants(parsed.root)];
  const head = all.find((node) => node.name === 'head');
  if (!head || !all.some((node) => node.name === 'body')) throw new Error('图件需要完整的 HTML、head 和 body');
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
    const at = `第 ${el.line} 行`;
    if (
      FORBIDDEN_ELEMENTS.has(lowerName) ||
      FORBIDDEN_ATTRS.some((name) => getAttrCI(el, name)) ||
      getAttrCI(el, 'http-equiv')
    ) {
      throw new Error(`${at}含有图件不支持的元素或资源属性`);
    }
    if (el.foreign && lowerName === 'textarea') {
      throw new Error(`${at}不允许在 SVG/MathML 命名空间中使用 <${el.name}>`);
    }
    if (el.foreign && lowerName === 'title' && el.children.some((child) => child.type !== 'text')) {
      throw new Error(`${at}不允许在 SVG/MathML 的 <title> 内嵌套标签或注释`);
    }
    const styleAttr = getAttrCI(el, 'style');
    if (styleAttr) validateVisualCss(styleAttr.value, `${at}行内样式`);
    if (lowerName === 'style') {
      const css = styleElementCss(el, source, `${at}样式`);
      validateVisualCss(css, `${at}样式`);
    }
    if (lowerName === 'script') {
      if (el.foreign) throw new Error(`${at}不允许在 SVG/MathML 命名空间中使用 <script>`);
      if (href || el.attrs.some((item) => item.name.toLowerCase().endsWith(':href'))) {
        throw new Error(`${at}脚本不允许使用 href/xlink:href`);
      }
      if (
        (getAttrCI(el, 'type')?.value || '').trim().toLowerCase() === 'module' ||
        ['async', 'defer', 'nomodule'].some((name) => getAttrCI(el, name))
      ) {
        throw new Error(`${at}请使用普通脚本；依赖正文节点的脚本放在 body 末尾`);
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
      const text = safeAsset(root, base, src.value, '.js');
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
      const css = safeAsset(root, base, href.value, '.css');
      validateVisualCss(css, `${at}样式`);
      edits.push(replaceElement(source, el, `<style${mediaAttr}>${css}</style>`));
      continue;
    }
    if (el.name === 'img' && src) {
      if (/^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml|avif);/i.test(src.value.trim())) continue;
      const imageFile = localVisualFile(root, base, src.value);
      if (!IMAGES.has(path.extname(imageFile).toLowerCase())) throw new Error(`${at}不是受支持的本地图像`);
      const data = fs.readFileSync(imageFile).toString('base64');
      edits.push({ start: src.offset, end: src.end, text: `src="data:${mimeOf(imageFile)};base64,${data}"` });
      continue;
    }
    if (src || (href && !href.value.startsWith('#'))) throw new Error(`${at}图件资源须内嵌，链接可指向图件内部`);
    for (const name of ['xlink:href', 'action', 'poster', 'data']) {
      const value = getAttr(el, name)?.value;
      if (value && !value.startsWith('#')) throw new Error(`${at}发现外部资源属性 ${name}`);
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

  const shared = `<meta http-equiv="Content-Security-Policy" content="${VISUAL_POLICY}"><style>\n${VISUAL_BASE_STYLE}\n</style><script>(${visualBridge})();</script>`;
  edits.push({ start: head.contentStart, end: head.contentStart, text: shared + notice });
  const html = applyEdits(source, edits);
  if (Buffer.byteLength(html) > MAX_VISUAL_BYTES) throw new Error('图件超过 2 MiB，请缩减素材或图形密度');
  const issue = validateVisualHtml(html, inlineLibs ? new Set() : new Set(usedLibs));
  if (issue) throw new Error(issue);
  const legacyNames = usedLibs.map(
    (id) => ({ d3: 'd3.min.js', dagre: 'dagre.min.js', katex: 'katex.min.js', ui: 'ui.css' })[id]
  );
  const standaloneHtml = inlineLibs ? html : hydrateVisualHtml(html, usedLibs, templateDir);
  return { html, standaloneHtml, libs: inlineLibs ? [] : usedLibs, libraries: legacyNames };
}

function readVisual(root, name, options = {}) {
  const realRoot = fs.realpathSync(root);
  const at = localVisualFile(realRoot, realRoot, name);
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
    throw new Error('图件清单需要 version、id、title、entry、fallback 和至少一项功能检查');
  }
  let operates = false;
  for (const sample of checks) {
    if (typeof sample.name !== 'string' || !Array.isArray(sample.steps) || !sample.steps.length) {
      throw new Error('图件检查需要 name 和 steps');
    }
    let observed = false;
    for (const step of sample.steps) {
      if (!step || typeof step.action !== 'string' || !ACTIONS.has(step.action)) {
        throw new Error(`${sample.name} 含无效检查动作`);
      }
      if (step.action === 'wait') {
        if (!Number.isInteger(step.value) || step.value < 0 || step.value > 1500) {
          throw new Error(`${sample.name} 的 wait 需要 0–1500 的整数毫秒`);
        }
        continue;
      }
      if (typeof step.selector !== 'string' || !step.selector) {
        throw new Error(`${sample.name} 含无效检查选择器`);
      }
      if (['text', 'value', 'input', 'keydown'].includes(step.action) && typeof step.value !== 'string') {
        throw new Error(`${sample.name} 要提供文字值`);
      }
      if (step.action === 'count' && (!Number.isInteger(step.value) || step.value < 0)) {
        throw new Error(`${sample.name} 要提供节点数`);
      }
      if (step.action === 'drag') {
        const hasDelta = Number.isFinite(step.dx) || Number.isFinite(step.dy);
        const hasTarget = typeof step.toSelector === 'string' && Boolean(step.toSelector);
        if (!hasDelta && !hasTarget) throw new Error(`${sample.name} 的 drag 需要 dx/dy 或 toSelector`);
      }
      operates ||= OPERATING_ACTIONS.has(step.action);
      observed ||= OBSERVING_ACTIONS.has(step.action);
    }
    if (!observed) throw new Error(`${sample.name} 要有可核对的结果`);
  }
  if (!operates) throw new Error('图件检查需要操作至少一个交互控件');
  const file = localVisualFile(realRoot, path.dirname(at), entry);
  if (!/\.html$/i.test(file)) throw new Error('图件入口必须是 HTML');
  return { id, title, fallback, checks, height, ...bundleVisual(realRoot, file, options) };
}

/** The same error reporting and height signal accompany author tests and reader frames. */
function visualBridge() {
  const errors = [];
  const benign = (message) => /^ResizeObserver loop\b/i.test(String(message ?? ''));
  const reportError = (error) => {
    const text = String(error || '本地资源未加载');
    if (benign(text)) return;
    errors.push(text.slice(0, 300));
    parent.postMessage({ kind: 'zx-visual-error', message: text.slice(0, 200) }, '*');
  };
  addEventListener(
    'error',
    (event) => {
      if (benign(event.message)) return;
      reportError(event.message || '本地资源未加载');
    },
    true
  );
  addEventListener('unhandledrejection', (event) => reportError(String(event.reason)));
  addEventListener('securitypolicyviolation', (event) =>
    reportError(`阻止了资源请求 ${event.blockedURI || event.violatedDirective}`)
  );
  addEventListener(
    'DOMContentLoaded',
    () => {
      const sendHeight = () => parent.postMessage({ kind: 'zx-visual-size', height: document.body.scrollHeight }, '*');
      new ResizeObserver(sendHeight).observe(document.body);
      sendHeight();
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
    if (event.data?.kind !== 'zx-visual-check') return;
    if (event.data.tone) {
      document.documentElement.dataset.tone =
        event.data.tone === 'dark' || event.data.tone === 'sepia' ? event.data.tone : 'light';
    }
    const observed = [];
    const results = [];
    const sync = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const waitMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const text = (value) =>
      String(value ?? '')
        .replace(/\s+/g, ' ')
        .trim();
    const shown = (node) => node && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden';
    const isNumericInput = (el) => el.matches('input[type=range],input[type=number]');
    const sameNumeric = (actual, expected) => {
      const a = Number(actual);
      const b = Number(expected);
      if (
        !Number.isFinite(a) ||
        !Number.isFinite(b) ||
        String(actual).trim() === '' ||
        String(expected).trim() === ''
      ) {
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
      if (typeof el.matches === 'function' && el.matches(':disabled')) throw new Error('控件被禁用');
      if (el.getAttribute('aria-disabled') === 'true') throw new Error('控件被禁用');
      el.scrollIntoView({ block: 'nearest' });
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      if (!hit || !el.contains(hit)) throw new Error('控件中心被遮挡');
      return { rect, cx, cy, hit };
    }
    const visualFingerprint = () => {
      const parts = [];
      for (const svg of document.querySelectorAll('svg')) {
        parts.push(`s:${svg.innerHTML.length}:${text(svg.textContent)}`);
        for (const node of svg.querySelectorAll('circle,rect,path,line,polygon,g[class]')) {
          parts.push(
            [
              node.tagName,
              node.getAttribute('class') || '',
              node.getAttribute('d') || '',
              node.getAttribute('cx') || '',
              node.getAttribute('cy') || '',
              node.getAttribute('r') || '',
              node.getAttribute('x') || '',
              node.getAttribute('y') || '',
              node.getAttribute('width') || '',
              node.getAttribute('height') || '',
              node.getAttribute('points') || '',
              node.getAttribute('x1') || '',
              node.getAttribute('y1') || '',
              node.getAttribute('x2') || '',
              node.getAttribute('y2') || '',
              node.getAttribute('transform') || '',
              node.getAttribute('fill') || '',
              node.getAttribute('stroke') || '',
              node.getAttribute('opacity') || '',
              node.getAttribute('visibility') || ''
            ].join('|')
          );
          if (parts.length > 160) break;
        }
      }
      for (const canvas of document.querySelectorAll('canvas')) {
        try {
          parts.push(`c:${canvas.width}x${canvas.height}:${canvas.toDataURL().slice(-64)}`);
        } catch {
          parts.push(`c:${canvas.width}x${canvas.height}`);
        }
      }
      return parts.join(';');
    };
    const inspectLayout = () => {
      const issues = [];
      const range = document.createRange();
      const lineCount = (el) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const tops = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          range.selectNodeContents(node);
          for (const rect of range.getClientRects()) if (rect.width > 1 && rect.height > 1) tops.push(rect.top);
        }
        tops.sort((a, b) => a - b);
        const size = parseFloat(getComputedStyle(el).fontSize) || 12;
        return tops.reduce(
          (count, top, index) => (index === 0 || top - tops[index - 1] > size * 0.6 ? count + 1 : count),
          0
        );
      };
      for (const control of document.querySelectorAll('button')) {
        if (!shown(control) || !control.textContent.trim()) continue;
        const lines = lineCount(control);
        if (lines > 1)
          issues.push({
            rule: 'control/wrap',
            message: `按钮“${text(control.textContent).slice(0, 14)}”折成了 ${lines} 行`
          });
      }
      for (const table of document.querySelectorAll('table')) {
        if (!shown(table)) continue;
        const crushed = [...table.querySelectorAll('th, td')].filter((cell) => {
          const style = getComputedStyle(cell);
          const inner = cell.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
          return text(cell.textContent).length > 1 && inner < parseFloat(style.fontSize) * 1.8;
        });
        if (crushed.length) {
          issues.push({
            rule: 'table/crushed',
            message: `表格有 ${crushed.length} 个单元格过窄（如“${text(crushed[0].textContent).slice(0, 8)}”）`
          });
        }
      }
      const svgCoords = (svg) => {
        const frame = svg.getBoundingClientRect();
        if (frame.width <= 0 || frame.height <= 0) return null;
        const vb = svg.viewBox?.baseVal;
        const hasVb = Boolean(vb && vb.width > 0 && vb.height > 0);
        const scale = hasVb ? Math.min(frame.width / vb.width, frame.height / vb.height) : 1;
        const originX = hasVb ? frame.left + (frame.width - vb.width * scale) / 2 - vb.x * scale : frame.left;
        const originY = hasVb ? frame.top + (frame.height - vb.height * scale) / 2 - vb.y * scale : frame.top;
        const view = hasVb
          ? { left: vb.x, right: vb.x + vb.width, top: vb.y, bottom: vb.y + vb.height }
          : { left: 0, right: frame.width, top: 0, bottom: frame.height };
        return {
          view,
          scale,
          boxOf: (el) => {
            const rect = el.getBoundingClientRect();
            return {
              left: (rect.left - originX) / scale,
              right: (rect.right - originX) / scale,
              top: (rect.top - originY) / scale,
              bottom: (rect.bottom - originY) / scale,
              width: rect.width / scale,
              height: rect.height / scale
            };
          }
        };
      };
      const localBoundsIn = (el, target) => {
        const box = el.getBBox();
        if (box.width <= 0 && box.height <= 0) return null;
        const from = el.getScreenCTM();
        const to = target.getScreenCTM();
        if (!from || !to || Math.abs(to.a * to.d - to.b * to.c) < 1e-9) return null;
        const rel = to.inverse().multiply(from);
        const xs = [];
        const ys = [];
        for (const [x, y] of [
          [box.x, box.y],
          [box.x + box.width, box.y],
          [box.x, box.y + box.height],
          [box.x + box.width, box.y + box.height]
        ]) {
          const point = new DOMPoint(x, y).matrixTransform(rel);
          xs.push(point.x);
          ys.push(point.y);
        }
        return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
      };
      for (const svg of document.querySelectorAll('svg')) {
        if (!shown(svg) || svg.getAttribute('aria-hidden') === 'true') continue;
        const coords = svgCoords(svg);
        if (!coords) continue;
        const frame = coords.view;
        const visibleTexts = [];
        for (const t of svg.querySelectorAll('text')) {
          if (!shown(t) || !text(t.textContent)) continue;
          const box = coords.boxOf(t);
          if (box.width <= 0 || box.height <= 0) continue;
          const words = text(t.textContent).slice(0, 12);
          visibleTexts.push({ words, box });
          const out = Math.max(
            frame.left - box.left,
            box.right - frame.right,
            frame.top - box.top,
            box.bottom - frame.bottom
          );
          if (out > 1.5) {
            issues.push({ rule: 'svg/text-out', message: `SVG 文字“${words}”超出画面 ${Math.round(out)} 单位` });
          }
        }
        for (let i = 0; i < visibleTexts.length; i += 1) {
          for (let j = i + 1; j < visibleTexts.length; j += 1) {
            const a = visibleTexts[i];
            const b = visibleTexts[j];
            const overlapW = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
            const overlapH = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
            if (overlapW > 2 && overlapH > Math.min(a.box.height, b.box.height) / 2) {
              issues.push({ rule: 'svg/text-overlap', message: `SVG 文字“${a.words}”与“${b.words}”重叠` });
            }
          }
        }
        for (const node of svg.querySelectorAll('g[data-node]')) {
          if (node.parentElement?.closest('g[data-node]')) continue;
          const rects = [...node.querySelectorAll('rect')].filter((el) => el.closest('g[data-node]') === node);
          if (rects.length !== 1) continue;
          const rect = rects[0];
          const rbox = rect.getBBox();
          const ctm = rect.getScreenCTM();
          if (rbox.width <= 0 || rbox.height <= 0 || !ctm) continue;
          const sx = Math.hypot(ctm.a, ctm.b) / coords.scale || 1;
          const sy = Math.hypot(ctm.c, ctm.d) / coords.scale || 1;
          for (const t of [...node.querySelectorAll('text')].filter((el) => el.closest('g[data-node]') === node)) {
            const box = localBoundsIn(t, rect);
            if (!box || box.right - box.left <= 0) continue;
            const over = Math.max(
              (rbox.x - box.left) * sx,
              (box.right - (rbox.x + rbox.width)) * sx,
              (rbox.y - box.top) * sy,
              (box.bottom - (rbox.y + rbox.height)) * sy
            );
            if (over > 1.5) {
              issues.push({
                rule: 'svg/text-box',
                message: `SVG 节点文字“${text(t.textContent).slice(0, 12)}”超出节点框 ${Math.round(over)} 单位`
              });
            }
          }
        }
      }
      for (const img of document.querySelectorAll('img')) {
        if (img.complete && img.naturalWidth === 0) {
          issues.push({ rule: 'media/broken', message: '图件内嵌图片未能加载' });
        }
      }
      return issues;
    };

    await sync();
    const initialHeight = Math.ceil(document.body.scrollHeight);
    const beforeFingerprint = visualFingerprint();
    let operated = false;

    for (const step of event.data.steps) {
      const { action, selector, value } = step;
      try {
        if (action === 'wait') {
          await waitMs(value);
          await sync();
          continue;
        }
        const nodes = [...document.querySelectorAll(selector)];
        const el = nodes[0];
        if (action === 'count') {
          if (nodes.length !== value) throw new Error(`预期 ${value}，实际 ${nodes.length}`);
        } else {
          if (!shown(el)) throw new Error('找不到可见控件或输出');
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
              if (!shown(target)) throw new Error(`找不到拖拽目标 ${step.toSelector}`);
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
                  fail(new Error(`可信按键 ${value} 超时`));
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
              throw new Error('目标须为可编辑输入、滑块、文本区或选择器');
            }
            operable(el);
            operated = true;
            el.value = value;
            const accepted = isNumericInput(el) ? sameNumeric(el.value, value) : el.value === value;
            if (!accepted) throw new Error(`控件无法接受 ${value}，实际值是 ${el.value}`);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }
          if (action === 'text' || action === 'value') {
            const actual = action === 'text' ? text(el.textContent) : el.value;
            observed.push({ selector, actual });
            const matched =
              action === 'value' && isNumericInput(el) ? sameNumeric(actual, value) : text(actual) === text(value);
            if (!matched) throw new Error(`预期 ${value}，实际 ${actual}`);
          }
        }
        await sync();
        if (document.documentElement.scrollWidth > innerWidth + 2) throw new Error('图件超出视口宽度');
        if (document.body.scrollHeight > innerHeight + 2) throw new Error('图件高于支持的版面上限');
      } catch (error) {
        results.push({ action, selector, message: String(error.message).slice(0, 400) });
      }
    }
    const afterFingerprint = visualFingerprint();
    const layoutIssues = inspectLayout();
    const contentHeight = Math.ceil(document.body.scrollHeight);
    if (document.fonts?.ready) {
      try {
        await document.fonts.ready;
      } catch {
        // Ignore font readiness errors inside restricted frames.
      }
    }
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
    parent.postMessage(
      {
        kind: 'zx-visual-report',
        checks: results,
        layoutIssues,
        observed,
        initialHeight,
        contentHeight,
        hasVectorOrCanvas: Boolean(document.querySelector('svg, canvas')),
        stateVisualChanged: operated ? beforeFingerprint !== afterFingerprint : false,
        errors: errors.slice(0, 10)
      },
      '*'
    );
  });
}

const CHECK_NO_TRANSITION_STYLE =
  '<style data-zx-check-notrans>*,*::before,*::after{transition:none!important;animation:none!important}</style>';

/** 诊断截图专用 HTML 预处理：预先写入 data-tone 并禁用 CSS 过渡/动画，消除暗色切换与点击后的半截灰块。 */
function prepareCheckHtml(docHtml, tone) {
  const safeTone = tone === 'dark' || tone === 'sepia' ? tone : 'light';
  let out = docHtml.replace(/<html\b([^>]*)>/i, (full, attrs) => {
    const cleaned = attrs.replace(/\sdata-tone=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    return `<html${cleaned} data-tone="${safeTone}">`;
  });
  out = out.replace(/<\/head>/i, `${CHECK_NO_TRANSITION_STYLE}</head>`);
  return out;
}

/** 等待父页合成器提交 iframe 绘制帧，并对疑似白屏的小体积 JPEG 自动重试一次。 */
async function captureSettledShot(page, width, height) {
  const waitParentPaint = (extraMs) =>
    page.evaluate(
      (ms) =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => requestAnimationFrame(resolve), ms)))
        ),
      extraMs
    );
  await waitParentPaint(45);
  let buf = await page.screenshot({ x: 0, y: 0, width, height, scale: 1 });
  if (buf.length < 4800) {
    await waitParentPaint(180);
    const retry = await page.screenshot({ x: 0, y: 0, width, height, scale: 1 });
    if (retry.length > buf.length) buf = retry;
  }
  return buf;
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
          const timeout = setTimeout(() => reject(new Error('图件诊断未收到响应')), 8000);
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
              reject(new Error('图件诊断未收到响应'));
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
    const runs = [];
    const shotRecords = [];
    let snapshotDataUri = null;
    let initialHeight663 = null;

    if (captureSnapshot || shots) {
      await page.setView({ width: 663, height: 1000 });
      await page.goto('about:blank');
      const init = await runFrameCheck(page, renderHtml, [], 'light');
      initialHeight663 = init.contentHeight;
      const clipH = Math.min(960, Math.max(260, init.contentHeight || artifact.height || 480));
      const jpeg = await captureSettledShot(page, 663, clipH);
      if (captureSnapshot && jpeg.length <= MAX_SNAPSHOT_BYTES) {
        snapshotDataUri = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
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

    const plan = [];
    if (tones.includes('light')) {
      for (const width of [663, 325, 255]) {
        for (let i = 0; i < artifact.checks.length; i += 1) {
          plan.push({ tone: 'light', width, sample: artifact.checks[i], index: i + 1 });
        }
      }
    }
    if (tones.includes('dark')) {
      for (const width of [663, 325, 255]) {
        const subset = artifact.checks.length <= 3 ? artifact.checks : [artifact.checks[0], artifact.checks.at(-1)];
        for (let i = 0; i < subset.length; i += 1) {
          plan.push({ tone: 'dark', width, sample: subset[i], index: i + 1 });
        }
      }
    }
    if (tones.includes('sepia')) {
      plan.push({ tone: 'sepia', width: 663, sample: artifact.checks[0], index: 1 });
    }

    let currentWidth = null;
    for (const item of plan) {
      if (item.width !== currentWidth) {
        await page.setView({ width: item.width, height: 1000 });
        currentWidth = item.width;
      }
      await page.goto('about:blank');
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
      const pageErrors = page.errors.filter((msg) => !/^ResizeObserver loop\b/i.test(msg));
      runs.push({
        width: item.width,
        tone: item.tone,
        name: item.sample.name,
        ...check,
        errors: [...new Set([...check.errors, ...pageErrors])]
      });
    }

    const warnings = [];
    const hasVectorOrCanvas = runs.some((run) => run.hasVectorOrCanvas);
    const anyVisualChange = runs.some((run) => run.stateVisualChanged);
    if (!hasVectorOrCanvas) warnings.push('未检测到 <svg> 或 <canvas> 图形元素：请确认是否仅为文字卡片');
    if (hasVectorOrCanvas && !anyVisualChange)
      warnings.push('交互操作后 SVG/Canvas 图形签名未发生变化：请检查图形是否联动更新');
    if (initialHeight663 !== null && Math.abs(initialHeight663 - artifact.height) > 80) {
      warnings.push(`清单 height=${artifact.height} 与首屏 663px 实测高度 ${initialHeight663} 相差超过 80px`);
    }

    const layoutBlocking = (issue) => issue.rule !== 'control/wrap';
    const ok = runs.every(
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
    throw new Error(`无效的图件 id：${figId}`);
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

/** 把生成的 figure 写入或替换进讲义 HTML 中对应 id 的 <figure>。 */
function writeVisualIntoLesson(root, lessonRel, figureHtml, figureId) {
  const realRoot = fs.realpathSync(root);
  const file = localVisualFile(realRoot, realRoot, lessonRel);
  const source = fs.readFileSync(file, 'utf8');
  const doc = parse(source);
  const target = [...descendants(doc.root)].find((node) => node.name === 'figure' && attr(node, 'id') === figureId);
  if (!target) {
    throw new Error(`在 ${lessonRel} 中找不到 id="${figureId}" 的 <figure> 占位`);
  }
  const end = source.indexOf('>', target.contentEnd) + 1;
  const updated = applyEdits(source, [{ start: target.offset, end, text: figureHtml }]);
  fs.writeFileSync(file, updated, 'utf8');
  return path.relative(realRoot, file).replace(/\\/g, '/');
}

/** 解码 Base64+gzip 图件载荷，供 rules-media.js 复用。 */
function decodeVisualPayload(raw) {
  if (typeof raw !== 'string') return { error: 'data-zx-visual 缺少内容' };
  const cleaned = raw.replace(/\s+/g, '');
  if (!cleaned || cleaned.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)) {
    return { error: 'data-zx-visual 不是合法的 Base64 编码' };
  }
  const buf = Buffer.from(cleaned, 'base64');
  if (!buf.length || buf.toString('base64') !== cleaned) {
    return { error: 'data-zx-visual Base64 载荷损坏' };
  }
  try {
    const out = gunzipSync(buf, { maxOutputLength: MAX_VISUAL_BYTES + 1 });
    if (out.length > MAX_VISUAL_BYTES) return { error: '图件解码后超过 2 MiB 上限' };
    return { html: out.toString('utf8') };
  } catch (error) {
    return {
      error: `data-zx-visual gzip 解压失败：${error.code === 'ERR_BUFFER_TOO_LARGE' ? '超过 2 MiB 上限' : error.message}`
    };
  }
}

module.exports = {
  ALLOWED_SHARED_LIBS,
  MAX_SNAPSHOT_BYTES,
  decodeVisualPayload,
  inspectVisual,
  readVisual,
  validateVisualHtml,
  visualFigure,
  writeVisualIntoLesson
};
