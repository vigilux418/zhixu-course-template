let diagramFrame;
let serial = 0;
let previewSerial = 0;
let queue = Promise.resolve();
const debounceTimers = new WeakMap();

export const isMermaidLanguage = (language) => /^(?:mermaid|mmd)$/i.test(String(language ?? '').trim());

const SAFE_FRONTMATTER_KEY = /^(?:title|accTitle|accDescr|displayMode)\s*:/i;
const DANGEROUS_HTML_TAG =
  /<\s*\/?\s*(?:script|iframe|portal|object|embed|applet|img|image|svg|foreignObject|link|style|meta|base|form|input|textarea|button|video|audio|source|use|animate|animateTransform|animateMotion|set|feImage|maction)(?=[\s/>])|<(?:a(?=\/[a-z_:-]|\s*\/?>|\s+(?:[^\n>]*\s)?(?:(?:[a-z_:-]+:)?href|target|rel|id|class|style|title|on[a-z]+|download|ping|data-)(?=[\s=/>]|$))|\/a\s*>)/iu;
const DANGEROUS_ATTR =
  /\bon(?:abort|afterprint|animation[a-z]+|auxclick|before[a-z]+|begin|blur|cancel|canplay[a-z]*|change|click|close|command|contentvisibilityautostatechange|contextmenu|copy|cuechange|cut|dblclick|drag[a-z]*|durationchange|emptied|end|ended|error|focus[a-z]*|formdata|fullscreen[a-z]*|gotpointercapture|hashchange|input|invalid|key[a-z]+|load[a-z]*|lostpointercapture|message[a-z]*|mouse[a-z]+|offline|online|page[a-z]*|paste|pause|play[a-z]*|pointer[a-z]+|popstate|progress|ratechange|repeat|reset|resize|scroll[a-z]*|search|securitypolicyviolation|seek[a-z]*|select[a-z]*|slotchange|stalled|start|storage|submit|suspend|timeupdate|toggle|touch[a-z]+|transition[a-z]+|unload|volumechange|waiting|webkit[a-z]+|wheel)\s*=|(?:javascript|vbscript)\s*:|data\s*:\s*text\/html/iu;

/* Permit only presentational metadata in Mermaid front matter. */
function validateFrontmatter(source) {
  const match = /^\s*---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source);
  if (!match) return !/^\s*---[ \t]*(?:\r?\n|$)/.test(source);
  const lines = match[1].split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (!SAFE_FRONTMATTER_KEY.test(line)) return false;
  }
  return true;
}

export function isSafeMermaidSource(value) {
  if (typeof value !== 'string' || value.length > 20000) return false;
  if (!validateFrontmatter(value)) return false;
  if (/%%\s*\{/u.test(value)) return false;
  if (DANGEROUS_HTML_TAG.test(value)) return false;
  if (DANGEROUS_ATTR.test(value)) return false;
  return true;
}

function worker() {
  document.body.style.fontFamily = 'system-ui, -apple-system, sans-serif';
  const BLOCKED_TAGS = new Set([
    'script',
    'iframe',
    'object',
    'embed',
    'applet',
    'img',
    'image',
    'audio',
    'video',
    'form',
    'input',
    'link',
    'meta',
    'base',
    'animate',
    'animatetransform',
    'animatemotion',
    'set',
    'feimage',
    'maction'
  ]);
  const URL_ATTRS = new Set([
    'style',
    'fill',
    'stroke',
    'filter',
    'clip-path',
    'mask',
    'cursor',
    'marker',
    'marker-start',
    'marker-mid',
    'marker-end'
  ]);
  const decodeEsc = (text, allowCont = false) =>
    text.replace(/\\(?:([0-9a-fA-F]{1,6})[ \t\n]?|(\n)|(.))/g, (_, hex, nl, ch) => {
      if (nl !== undefined) return allowCont ? '' : '\n';
      if (ch !== undefined) return ch;
      const code = parseInt(hex, 16);
      return !code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? '\uFFFD' : String.fromCodePoint(code);
    });
  const readQuoted = (text, start) => {
    const q = text[start];
    let raw = '';
    let i = start + 1;
    while (i < text.length) {
      const ch = text[i];
      if (ch === '\n') return null;
      if (ch === '\\') {
        if (i + 1 >= text.length) return null;
        const m = text.slice(i).match(/^\\(?:[0-9a-fA-F]{1,6}[ \t\n]?|[\s\S])/);
        raw += m[0];
        i += m[0].length;
        continue;
      }
      if (ch === q) return { value: decodeEsc(raw, true), end: i + 1 };
      raw += ch;
      i += 1;
    }
    return null;
  };
  const readParen = (text, open) => {
    let depth = 1;
    let i = open + 1;
    while (i < text.length) {
      if (text[i] === "'" || text[i] === '"') {
        const q = readQuoted(text, i);
        if (!q) return -1;
        i = q.end;
        continue;
      }
      if (text[i] === '(') depth += 1;
      else if (text[i] === ')' && --depth === 0) return i;
      i += 1;
    }
    return -1;
  };
  const skipBadString = (text, start) => {
    let i = start + 1;
    while (i < text.length) {
      if (text[i] === '\n') return i;
      if (text[i] === '\\' && i + 1 < text.length) {
        const m = text.slice(i).match(/^\\(?:[0-9a-fA-F]{1,6}[ \t\n]?|[\s\S])/);
        i += m[0].length;
        continue;
      }
      i += 1;
    }
    return text.length;
  };
  const normCss = (css) => {
    const pre = String(css ?? '')
      .replace(/\r\n?/g, '\n')
      .replace(/\f/g, '\n')
      .replace(/\0/g, '\uFFFD');
    let out = '';
    for (let i = 0; i < pre.length;) {
      const ch = pre[i];
      if (ch === "'" || ch === '"') {
        const q = readQuoted(pre, i);
        if (q) {
          out += pre.slice(i, q.end);
          i = q.end;
        } else {
          out += ' ';
          i = skipBadString(pre, i);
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
        const m = pre.slice(i).match(/^\\(?:[0-9a-fA-F]{1,6}[ \t\n]?|.)/);
        if (m) {
          const decoded = decodeEsc(m[0], false);
          out += /['"\\()/*#]/.test(decoded) ? '\uFFFD' : decoded;
          i += m[0].length;
          continue;
        }
      }
      out += ch;
      i += 1;
    }
    return out;
  };
  const scrubCss = (css) => {
    const clean = normCss(css);
    let dirty = false;
    let out = '';
    for (let i = 0; i < clean.length;) {
      if (clean[i] === "'" || clean[i] === '"') {
        const q = readQuoted(clean, i);
        if (q) {
          out += clean.slice(i, q.end);
          i = q.end;
          continue;
        }
      }
      const rest = clean.slice(i);
      const prevOk = i === 0 || !/[a-z0-9_-]/i.test(clean[i - 1]);
      if (prevOk && /^@import(?![a-z0-9_-])/i.test(rest)) {
        dirty = true;
        const semi = clean.indexOf(';', i);
        i = semi === -1 ? clean.length : semi + 1;
        continue;
      }
      const fn = prevOk && rest.match(/^(?:url|src|(?:-webkit-)?image-set)\s*\(/i);
      if (fn) {
        const open = i + fn[0].length - 1;
        const close = readParen(clean, open);
        if (close === -1) {
          dirty = true;
          out += 'none';
          break;
        }
        const isImgSet = /image-set/i.test(fn[0]);
        let keep = false;
        if (!isImgSet) {
          let p = open + 1;
          while (p < close && /\s/.test(clean[p])) p += 1;
          if (clean[p] === "'" || clean[p] === '"') {
            const q = readQuoted(clean, p);
            keep = Boolean(
              q && !clean.slice(q.end, close).trim() && (!q.value.trim() || q.value.trim().startsWith('#'))
            );
          } else {
            const rawTarget = clean.slice(p, close).trim();
            keep = !rawTarget || rawTarget.startsWith('#');
          }
        }
        if (keep) out += clean.slice(i, close + 1);
        else {
          dirty = true;
          out += 'none';
        }
        i = close + 1;
        continue;
      }
      out += clean[i];
      i += 1;
    }
    return { dirty, out };
  };
  function sanitizeSvg(svgRoot, dark) {
    for (const node of [...svgRoot.querySelectorAll('*')]) {
      const name = node.localName?.toLowerCase() || '';
      if (BLOCKED_TAGS.has(name)) {
        node.remove();
        continue;
      }
      if (name === 'style') {
        const res = scrubCss(node.textContent || '');
        if (res.dirty) node.textContent = res.out;
        continue;
      }
      if (name === 'a') {
        for (const attr of [...node.attributes]) {
          if (attr.localName?.toLowerCase() === 'href') node.removeAttribute(attr.name);
        }
      }
      for (const attr of [...node.attributes]) {
        const key = attr.name.toLowerCase();
        const local = attr.localName?.toLowerCase() || key;
        const val = attr.value.trim();
        if (key.startsWith('on')) {
          node.removeAttribute(attr.name);
        } else if ((local === 'href' || key === 'src' || key.endsWith(':href')) && val && !val.startsWith('#')) {
          if (name === 'use') {
            node.remove();
            break;
          }
          node.removeAttribute(attr.name);
        } else if (URL_ATTRS.has(key) && scrubCss(val).dirty) {
          node.removeAttribute(attr.name);
        }
      }
    }
    for (const frac of svgRoot.querySelectorAll('mfrac')) {
      if (!frac.hasAttribute('linethickness')) frac.setAttribute('linethickness', '0');
    }
    const ink = dark ? '#eef1f5' : '#14181f';
    const patch = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    patch.textContent = [
      `foreignObject math,foreignObject math *{color:${ink};fill:${ink}}`,
      `foreignObject mfrac{display:inline-flex;flex-direction:column;align-items:stretch;vertical-align:middle;text-align:center;line-height:1.15;font-size:0.88em}`,
      `foreignObject mfrac>:first-child{border-bottom:2px solid ${ink};padding:0 2px 1px}`,
      `foreignObject mfrac>:last-child{padding:1px 2px 0}`,
      `foreignObject .nodeLabel,foreignObject .edgeLabel,foreignObject .label{color:${ink}}`
    ].join('');
    svgRoot.append(patch);
  }

  addEventListener('message', async (event) => {
    if (event.source !== parent || event.data?.kind !== 'zx-mermaid-render') return;
    const { id, value, dark } = event.data;
    try {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        htmlLabels: true,
        theme: dark ? 'dark' : 'default',
        suppressErrorRendering: true,
        themeVariables: dark
          ? {
              darkMode: true,
              background: '#15181d',
              primaryColor: '#1c2940',
              primaryTextColor: '#eef1f5',
              primaryBorderColor: '#8ab0fb',
              lineColor: '#949eac',
              textColor: '#eef1f5',
              edgeLabelBackground: '#262b35',
              secondaryColor: '#21262e',
              tertiaryColor: '#1d2128'
            }
          : {
              darkMode: false,
              background: '#fcfcfa',
              primaryColor: '#eaf0fc',
              primaryTextColor: '#14181f',
              primaryBorderColor: '#2757c6',
              lineColor: '#5f6875',
              textColor: '#14181f'
            }
      });
      const { svg } = await mermaid.render('diagram-' + id, value);
      const markup = document.createElement('template');
      markup.innerHTML = svg;
      const element = markup.content.firstElementChild;
      if (!element || element.localName?.toLowerCase() !== 'svg')
        throw new Error('The renderer did not produce a valid SVG');
      sanitizeSvg(element, dark);
      const [, , width, height] =
        element
          .getAttribute('viewBox')
          ?.trim()
          .split(/[\s,]+/)
          .map(Number) ?? [];
      // Older Gecko decodes SVG images without dimensions but reports zero intrinsic size.
      if (width > 0 && height > 0) {
        element.setAttribute('width', String(Math.ceil(width)));
        element.setAttribute('height', String(Math.ceil(height)));
      }
      const rendered = new XMLSerializer().serializeToString(element);
      parent.postMessage({ kind: 'zx-mermaid-result', id, svg: rendered }, '*');
    } catch (error) {
      parent.postMessage({ kind: 'zx-mermaid-result', id, error: String(error?.message ?? error).split('\n')[0] }, '*');
    }
  });
}

function resetDiagramFrame(frame) {
  diagramFrame = undefined;
  frame?.remove();
}

async function startDiagramFrame() {
  await ZHIXU.load('vendor/notes/mermaid.js');
  if (!ZHIXU.mermaidPayload) throw new Error('The offline Mermaid engine is unavailable');
  const zip = Uint8Array.from(atob(ZHIXU.mermaidPayload), (byte) => byte.charCodeAt(0));
  const file = new Blob([zip]).stream().pipeThrough(new DecompressionStream('gzip'));
  const code = (await new Response(file).text()).replace(/<\/script/gi, '<\\/script');
  const frame = document.createElement('iframe');
  frame.className = 'zx-diagram-runtime';
  frame.sandbox = 'allow-scripts';
  frame.referrerPolicy = 'no-referrer';
  frame.title = 'Mermaid rendering';
  frame.tabIndex = -1;
  frame.setAttribute('aria-hidden', 'true');
  frame.srcdoc = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'"><body><script>${code}\n</script><script>(${worker})();</script>`;
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out while starting the Mermaid renderer')), 8000);
    frame.addEventListener(
      'load',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });
  document.body.append(frame);
  try {
    await ready;
  } catch (error) {
    frame.remove();
    throw error;
  }
  return frame;
}

function getDiagramFrame() {
  if (!diagramFrame) {
    diagramFrame = startDiagramFrame().catch((error) => {
      diagramFrame = undefined;
      throw error;
    });
  }
  return diagramFrame;
}

function requestDiagram(frame, value, dark) {
  const id = ++serial;
  return new Promise((resolve, reject) => {
    const receive = (event) => {
      if (event.source !== frame.contentWindow || event.data?.kind !== 'zx-mermaid-result' || event.data.id !== id)
        return;
      clearTimeout(timeout);
      removeEventListener('message', receive);
      if (event.data.error) reject(new Error(event.data.error));
      else resolve(event.data.svg);
    };
    const timeout = setTimeout(() => {
      removeEventListener('message', receive);
      resetDiagramFrame(frame);
      reject(new Error('Rendering timed out'));
    }, 6000);
    addEventListener('message', receive);
    frame.contentWindow.postMessage({ kind: 'zx-mermaid-render', id, value, dark }, '*');
  });
}

function enqueueRender(box, id, value, area) {
  const mounted = () => (box.isConnected ? box : area.querySelector(`[data-diagram-preview="${id}"]`));
  queue = queue
    .then(async () => {
      await new Promise(requestAnimationFrame);
      if (!mounted()) return;
      const theme = area.closest('.zx-notebook')?.dataset.noteTheme;
      const dark = theme === 'latex-dark' || (theme !== 'latex' && document.documentElement.dataset.theme === 'dark');
      const frame = await getDiagramFrame();
      const svg = await requestDiagram(frame, value, dark);
      const current = mounted();
      if (!current || current.dataset.diagramPreview !== id) return;
      const image = document.createElement('img');
      image.alt = value.match(/^\s*(?:accTitle|title):\s*(.+)$/m)?.[1]?.trim() || 'Mermaid 图表';
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      current.dataset.diagramTone = dark ? 'dark' : 'light';
      current.replaceChildren(image);
    })
    .catch((error) => {
      const current = mounted();
      if (current?.dataset.diagramPreview === id)
        current.textContent = `Could not render the diagram. ${error.message}`;
    });
}

function fillDiagram(box, value, area, delay = 0) {
  const id = `zx-mermaid-${++previewSerial}`;
  box.dataset.diagramPreview = id;
  box.dataset.diagramSource = value;
  box.textContent = '正在绘制图表…';
  const prev = debounceTimers.get(box);
  if (prev) clearTimeout(prev);
  if (delay > 0) {
    debounceTimers.set(
      box,
      setTimeout(() => {
        debounceTimers.delete(box);
        if (box.dataset.diagramPreview === id) enqueueRender(box, id, value, area);
      }, delay)
    );
  } else {
    enqueueRender(box, id, value, area);
  }
}

export function refreshMermaid(area) {
  for (const box of area.querySelectorAll('.zx-note-diagram[data-diagram-source]')) {
    fillDiagram(box, box.dataset.diagramSource, area, 0);
  }
}

export function mermaidPreview(value, area, { debounce = 0 } = {}) {
  const box = document.createElement('div');
  box.className = 'zx-note-diagram';
  if (!value.trim()) {
    box.textContent = '输入 Mermaid 定义后显示图表。';
    return box;
  }
  if (!isSafeMermaidSource(value)) {
    box.textContent = '图表过长或含有预览不支持的配置或标签。可继续编辑源码。';
    return box;
  }
  fillDiagram(box, value, area, debounce);
  return box;
}
