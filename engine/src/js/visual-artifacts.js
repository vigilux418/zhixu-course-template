import { $$, h, root } from './dom.js';
import { pageSignal } from './boot.js';

const VISUAL_MAX_BYTES = 2 * 1024 * 1024;
const VISUAL_ALLOWED_LIBS = new Set(['d3', 'dagre', 'katex', 'ui']);
const VISUAL_RUNTIME_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
const visualLibCache = new Map();

async function visualGunzipBase64(b64) {
  const bytes = Uint8Array.from(atob(b64.replace(/\s+/g, '')), (character) => character.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > VISUAL_MAX_BYTES) {
      await reader.cancel();
      throw new Error('图件超过 2 MiB 上限');
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
}

async function visualLoadLib(id) {
  if (!VISUAL_ALLOWED_LIBS.has(id)) throw new Error(`未知共享图件库：${id}`);
  if (visualLibCache.has(id)) return visualLibCache.get(id);
  const promise = (async () => {
    if (id === 'katex' && ZHIXU.packed && ZHIXU.readFile) {
      const css = ZHIXU.readFile('vendor/katex/katex.min.css');
      const js = ZHIXU.readFile('vendor/katex/katex.min.js');
      if (css && js) return { css, js };
    }
    await ZHIXU.load(`vendor/visual/${id}.js`);
    const entry = ZHIXU.visualLibs?.[id];
    if (!entry) throw new Error(`共享图件库未就绪：${id}`);
    if (id === 'katex') {
      const [css, js] = await Promise.all([visualGunzipBase64(entry.css), visualGunzipBase64(entry.js)]);
      return { css, js };
    }
    const text = await visualGunzipBase64(entry);
    return id === 'ui' ? { css: text } : { js: text };
  })().catch((error) => {
    visualLibCache.delete(id);
    throw error;
  });
  visualLibCache.set(id, promise);
  return promise;
}

function visualSafeScript(text) {
  return text.replace(/<\/script/gi, '<\\/script');
}

function visualSafeStyle(text) {
  return text.replace(/<\/style/gi, '<\\/style');
}

const XHTML_NS = 'http://www.w3.org/1999/xhtml';
const RUNTIME_SHARED_LIBS = new Set(['d3', 'dagre', 'katex', 'ui']);
const RUNTIME_FORBIDDEN_ATTRS = new Set(['srcset', 'imagesrcset', 'imagesizes', 'ping', 'formaction', 'background']);
const RUNTIME_RESOURCE_ATTRS = new Set(['action', 'poster', 'data']);
const SAFE_RUNTIME_CSS_URL =
  /^data:(?:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml|avif)|font\/(?:woff2?|ttf|otf)|application\/font-woff2?);/i;
const SAFE_RUNTIME_IMAGE = /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml|avif);/i;
const RUNTIME_FORBIDDEN_TAGS = new Set([
  'base',
  'template',
  'noscript',
  'noframes',
  'noembed',
  'xmp',
  'plaintext',
  'listing',
  'form',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'audio',
  'video',
  'source',
  'track',
  'portal'
]);
const RUNTIME_HEAD_ALLOWED = new Set(['meta', 'title', 'style', 'script']);

function decodeRuntimeCssEscapes(text, allowCont) {
  return text.replace(/\\(?:([0-9a-fA-F]{1,6})[ \t\n]?|(\n)|(.))/g, (_, hex, nl, ch) => {
    if (nl !== undefined) return allowCont ? '' : '\n';
    if (ch !== undefined) return ch;
    const code = parseInt(hex, 16);
    if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '\uFFFD';
    return String.fromCodePoint(code);
  });
}

function readRuntimeCssQuoted(text, start) {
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
    if (ch === quote) return { value: decodeRuntimeCssEscapes(raw, true), end: i + 1 };
    raw += ch;
    i += 1;
  }
  return null;
}

function skipRuntimeCssBadString(text, start) {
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

function readRuntimeBalancedParen(text, open) {
  let depth = 1;
  let i = open + 1;
  while (i < text.length) {
    if (text[i] === "'" || text[i] === '"') {
      const q = readRuntimeCssQuoted(text, i);
      if (!q) return -1;
      i = q.end;
      continue;
    }
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')' && --depth === 0) return i;
    i += 1;
  }
  return -1;
}

function validateRuntimeCss(css) {
  if (/<\/style/i.test(css)) throw new Error('图件样式含结束标记 </style');
  const pre = String(css ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\f/g, '\n')
    .replace(/\0/g, '\uFFFD');
  let stripped = '';
  for (let i = 0; i < pre.length;) {
    const ch = pre[i];
    if (ch === "'" || ch === '"') {
      const q = readRuntimeCssQuoted(pre, i);
      if (q) {
        stripped += pre.slice(i, q.end);
        i = q.end;
      } else {
        stripped += ' ';
        i = skipRuntimeCssBadString(pre, i);
      }
      continue;
    }
    if (ch === '/' && pre[i + 1] === '*') {
      const end = pre.indexOf('*/', i + 2);
      stripped += ' ';
      i = end === -1 ? pre.length : end + 2;
      continue;
    }
    if (ch === '\\' && i + 1 < pre.length && pre[i + 1] !== '\n') {
      const esc = pre.slice(i).match(/^\\(?:[0-9a-fA-F]{1,6}[ \t\n]?|.)/);
      if (esc) {
        const decoded = decodeRuntimeCssEscapes(esc[0], false);
        stripped += /['"\\()/*#]/.test(decoded) ? '\uFFFD' : decoded;
        i += esc[0].length;
        continue;
      }
    }
    stripped += ch;
    i += 1;
  }
  if (/<\/style/i.test(stripped)) throw new Error('图件样式含结束标记 </style');
  let unquoted = '';
  for (let i = 0; i < stripped.length;) {
    if (stripped[i] === "'" || stripped[i] === '"') {
      const q = readRuntimeCssQuoted(stripped, i);
      if (q) {
        unquoted += ' '.repeat(q.end - i);
        i = q.end;
        continue;
      }
    }
    unquoted += stripped[i];
    i += 1;
  }
  if (/@import(?![a-z0-9_-])/i.test(unquoted)) throw new Error('图件样式不支持 @import');
  for (const match of unquoted.matchAll(/(?<![a-z0-9_-])(?:url|src)\s*\(/gi)) {
    let i = match.index + match[0].length;
    while (i < stripped.length && /\s/.test(stripped[i])) i += 1;
    let target;
    if (stripped[i] === "'" || stripped[i] === '"') {
      const q = readRuntimeCssQuoted(stripped, i);
      if (!q) throw new Error('图件样式含未闭合的 url() 引号');
      target = q.value.trim();
      let rest = q.end;
      while (rest < stripped.length && /\s/.test(stripped[rest])) rest += 1;
      if (stripped[rest] !== ')') throw new Error('图件样式 url() 不允许修饰符或缺少右括号');
    } else {
      const close = stripped.indexOf(')', i);
      if (close === -1) throw new Error('图件样式含未闭合的 url()');
      target = stripped.slice(i, close).trim();
      if (/['"(\s]/.test(target)) throw new Error('图件样式 url() 语法非法');
    }
    if (!target || target.startsWith('#') || SAFE_RUNTIME_CSS_URL.test(target)) continue;
    throw new Error('图件样式不允许外部地址');
  }
  for (const match of unquoted.matchAll(/(?<![a-z0-9_-])(?:-webkit-)?image-set\s*\(/gi)) {
    const open = match.index + match[0].length - 1;
    const close = readRuntimeBalancedParen(stripped, open);
    if (close === -1) throw new Error('图件样式含未闭合的 image-set()');
    const body = stripped.slice(open + 1, close);
    for (let i = 0; i < body.length;) {
      if (/^type\s*\(/i.test(body.slice(i)) && (i === 0 || !/[a-z0-9_-]/i.test(body[i - 1]))) {
        const tOpen = body.indexOf('(', i);
        const tClose = readRuntimeBalancedParen(body, tOpen);
        if (tClose === -1) throw new Error('图件样式 image-set() 含未闭合 type()');
        i = tClose + 1;
        continue;
      }
      if (body[i] === "'" || body[i] === '"') {
        const q = readRuntimeCssQuoted(body, i);
        if (!q || !SAFE_RUNTIME_IMAGE.test(q.value.trim())) {
          throw new Error('图件样式 image-set() 只允许 data:image/ 地址');
        }
        i = q.end;
        continue;
      }
      i += 1;
    }
  }
}

function inspectVisualDoc(doc, stripComments, declaredLibs) {
  const htmlEl = doc.documentElement;
  const head = doc.head;
  const body = doc.body;
  if (!htmlEl || !head || !body || head.parentElement !== htmlEl || body.parentElement !== htmlEl) {
    throw new Error('图件缺少完整的 html > head 或 html > body');
  }
  if (stripComments) {
    const comments = [];
    const walker = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) comments.push(node);
    for (const node of comments) node.remove();
  }
  for (const el of doc.querySelectorAll('*')) {
    const tag = el.localName.toLowerCase();
    const isHtml = el.namespaceURI === XHTML_NS;
    if (RUNTIME_FORBIDDEN_TAGS.has(tag)) throw new Error(`图件不允许包含 <${tag}>`);
    if (!isHtml && tag === 'textarea') throw new Error('图件不允许在 SVG/MathML 中使用 <textarea>');
    if (!isHtml && (tag === 'title' || tag === 'style') && el.children.length > 0) {
      throw new Error(`图件不允许在外来命名空间 <${tag}> 中嵌套标签`);
    }
    if (tag === 'head' && el !== head) throw new Error('图件不允许重复 <head>');
    if (tag === 'body' && el !== body) throw new Error('图件不允许重复 <body>');
    if (el.parentElement === head && (!isHtml || !RUNTIME_HEAD_ALLOWED.has(tag))) {
      throw new Error(`图件 <head> 不允许包含 <${tag}>`);
    }
    if (tag === 'style') {
      const lib = el.getAttribute('data-zx-lib');
      if (lib) {
        const base = lib === 'katex-css' ? 'katex' : lib;
        if (!RUNTIME_SHARED_LIBS.has(base) || (declaredLibs && !declaredLibs.has(base))) {
          throw new Error(`图件含未声明的共享样式库 ${lib}`);
        }
      }
      validateRuntimeCss(el.textContent || '');
    }
    if (tag === 'script') {
      if (!isHtml) throw new Error('图件不允许在 SVG/MathML 中使用 <script>');
      const lib = el.getAttribute('data-zx-lib');
      if (lib && (!RUNTIME_SHARED_LIBS.has(lib) || (declaredLibs && !declaredLibs.has(lib)))) {
        throw new Error(`图件含未声明的共享脚本库 ${lib}`);
      }
      if (/<!--[\s\S]*?<\s*script\b/i.test(el.textContent || '')) {
        throw new Error('图件脚本含不安全的注释与 <script 嵌套序列');
      }
    }
    for (const item of el.attributes) {
      const key = item.name.toLowerCase();
      const local = (item.localName || key).toLowerCase();
      const val = item.value.trim();
      if (RUNTIME_FORBIDDEN_ATTRS.has(key)) throw new Error(`图件不允许属性 ${item.name}`);
      if (key === 'style') validateRuntimeCss(item.value);
      if (key === 'http-equiv') {
        if (!isHtml || tag !== 'meta' || el.parentElement !== head || val.toLowerCase() !== 'content-security-policy') {
          throw new Error('图件不允许非 CSP 或位置非法的 http-equiv');
        }
      }
      if (tag === 'script') {
        if (
          (key === 'type' && val.toLowerCase() === 'module') ||
          key === 'async' ||
          key === 'defer' ||
          key === 'nomodule' ||
          key === 'src' ||
          local === 'href' ||
          key.endsWith(':href')
        ) {
          throw new Error(`图件脚本不允许属性 ${item.name}`);
        }
        continue;
      }
      if (key === 'src') {
        if (tag === 'img') {
          if (!SAFE_RUNTIME_IMAGE.test(val)) throw new Error('图件 <img> 必须使用 data:image/ 地址');
        } else {
          throw new Error(`图件 <${tag}> 不允许带外部 src`);
        }
      } else if (local === 'href' || key.endsWith(':href') || RUNTIME_RESOURCE_ATTRS.has(key)) {
        if (val && !val.startsWith('#')) throw new Error(`图件不允许外部资源属性 ${item.name}`);
      }
    }
  }
  return { htmlEl, head };
}

/** 运行时纵深防御：与静态 validateVisualHtml 对齐全部资源/CSS 校验，经 DOMParser 双次解析不动点校验并在 html > head 首位注入严格离线 CSP。 */
function visualEnforcePolicy(html, rawLibs) {
  if (typeof html !== 'string' || !/<head[\s>]/i.test(html) || !/<body[\s>]/i.test(html)) {
    throw new Error('图件缺少完整的 head 或 body');
  }
  if (/<!-->|<!--->|--!>/.test(html)) {
    throw new Error('图件含有不规范的 HTML 注释结束符');
  }
  const declaredLibs = new Set(
    (rawLibs || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  );
  for (const name of declaredLibs) {
    if (!RUNTIME_SHARED_LIBS.has(name)) throw new Error(`未知共享库：${name}`);
  }
  const parser = new DOMParser();
  const doc1 = parser.parseFromString(html, 'text/html');
  const { htmlEl, head } = inspectVisualDoc(doc1, true, declaredLibs);
  const meta = doc1.createElement('meta');
  meta.setAttribute('http-equiv', 'Content-Security-Policy');
  meta.setAttribute('content', VISUAL_RUNTIME_CSP);
  head.prepend(meta);
  const serialized = htmlEl.outerHTML;
  const out = `<!doctype html>\n${serialized}`;

  // Second-pass fixed-point verification: reject any document whose DOM mutates upon HTML5 re-parsing (mXSS).
  const doc2 = parser.parseFromString(out, 'text/html');
  const second = inspectVisualDoc(doc2, false, declaredLibs);
  const firstMeta = second.head.firstElementChild;
  if (
    !firstMeta ||
    firstMeta.localName.toLowerCase() !== 'meta' ||
    firstMeta.getAttribute('http-equiv') !== 'Content-Security-Policy' ||
    firstMeta.getAttribute('content') !== VISUAL_RUNTIME_CSP ||
    second.htmlEl.outerHTML !== serialized
  ) {
    throw new Error('图件 HTML 重解析不稳定，已拒绝加载');
  }
  return out;
}

async function visualHydrateLibs(html, rawLibs) {
  const names = (rawLibs || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (!names.length) return html;
  const loaded = new Map();
  await Promise.all(
    names.map(async (name) => {
      loaded.set(name, await visualLoadLib(name));
    })
  );
  let out = html;
  out = out.replace(/<style\b([^>]*?)\sdata-zx-lib="([a-z0-9-]+)"([^>]*)><\/style>/gi, (match, pre, id, rest) => {
    const key = id === 'katex-css' ? 'katex' : id;
    const lib = loaded.get(key);
    return lib?.css ? `<style${pre}${rest}>${visualSafeStyle(lib.css)}</style>` : match;
  });
  out = out.replace(/<script\b([^>]*?)\sdata-zx-lib="([a-z0-9-]+)"([^>]*)><\/script>/gi, (match, pre, id, rest) => {
    const lib = loaded.get(id);
    return lib?.js ? `<script${pre}${rest}>${visualSafeScript(lib.js)}</script>` : match;
  });
  return out;
}

export function enhanceVisualArtifacts(main) {
  const items = $$('figure[data-zx-visual]', main);
  if (!items.length) return;
  const signal = pageSignal();
  const frames = new Map();
  const sendTone = (frame) => {
    const raw = root.dataset.theme;
    const tone = raw === 'dark' || raw === 'sepia' ? raw : 'light';
    frame.contentWindow?.postMessage({ kind: 'zx-visual-tone', tone }, '*');
  };
  const allThemes = new MutationObserver(() => frames.forEach(sendTone));
  allThemes.observe(root, { attributeFilter: ['data-theme'] });

  function clearNotice(figure) {
    figure.querySelector(':scope > .zx-visual-notice')?.remove();
  }

  function showRuntimeNotice(figure) {
    if (figure.querySelector(':scope > .zx-visual-notice')) return;
    const reload = h('button.zx-visual-reload', { type: 'button' }, '重新加载图件');
    reload.addEventListener('click', () => {
      const current = frames.get(figure);
      if (current) {
        frames.delete(figure);
        current.remove();
      }
      figure.classList.remove('zx-visual-ready');
      clearNotice(figure);
      void display(figure);
    });
    const bar = h(
      'p.zx-visual-notice',
      { role: 'status' },
      h('span', null, '交互图运行出现异常，可继续查看或刷新。'),
      reload
    );
    const frame = frames.get(figure);
    if (frame) frame.after(bar);
    else figure.append(bar);
  }

  async function display(figure) {
    const text = figure.querySelector('[data-visual-fallback]');
    if (!text) return;
    try {
      const rawHtml = await visualGunzipBase64(figure.dataset.zxVisual || '');
      const enforced = visualEnforcePolicy(rawHtml, figure.dataset.visualLibs);
      const html = await visualHydrateLibs(enforced, figure.dataset.visualLibs);
      if (signal.aborted || !figure.isConnected) return;
      clearNotice(figure);
      const frame = h('iframe.zx-visual-frame', {
        sandbox: 'allow-scripts',
        referrerpolicy: 'no-referrer',
        title: figure.querySelector('figcaption')?.textContent.trim() || '课程交互图',
        srcdoc: html
      });
      frame.style.height = `${Math.min(960, Math.max(260, Number(figure.dataset.visualHeight) || 480))}px`;
      frames.set(figure, frame);
      frame.addEventListener('load', () => sendTone(frame));
      text.after(frame);
    } catch {
      // Malformed/unsafe payloads or missing decompression keep the static snapshot & fallback visible.
    }
  }

  const intersection = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        intersection.unobserve(entry.target);
        void display(entry.target);
      }
    },
    { rootMargin: '300px' }
  );
  items.forEach((item) => intersection.observe(item));

  addEventListener(
    'message',
    (event) => {
      const kind = event.data?.kind;
      if (!['zx-visual-size', 'zx-visual-error'].includes(kind)) return;
      for (const [figure, frame] of frames) {
        if (event.source !== frame.contentWindow) continue;
        if (kind === 'zx-visual-error') {
          if (/^ResizeObserver loop\b/i.test(String(event.data?.message ?? ''))) return;
          if (figure.classList.contains('zx-visual-ready')) {
            showRuntimeNotice(figure);
          } else {
            frames.delete(figure);
            frame.remove();
          }
          return;
        }
        if (!Number.isFinite(event.data.height)) return;
        frame.style.height = `${Math.min(960, Math.max(260, Math.ceil(event.data.height) + 2))}px`;
        figure.classList.add('zx-visual-ready');
        break;
      }
    },
    { signal }
  );
  signal.addEventListener(
    'abort',
    () => {
      intersection.disconnect();
      allThemes.disconnect();
      frames.clear();
    },
    { once: true }
  );
}
