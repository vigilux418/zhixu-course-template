'use strict';
/* 公式、图片、SVG，以及音频和视频。 */
const fs = require('fs');
const path = require('path');
const { TEMPLATE_DIR, loadCjsModule } = require('./files');
const { sourceOffset } = require('./html');
const {
  attr,
  attrText,
  childElements,
  closest,
  descendants,
  getAttr,
  hasClass,
  firstNonText,
  textOf
} = require('./dom');
const { isExternal, schemeOf } = require('./refs');
const { ALLOWED_SHARED_LIBS, MAX_SNAPSHOT_BYTES, decodeVisualPayload, validateVisualHtml } = require('./visual');

const VISUAL_LIB_SET = new Set(ALLOWED_SHARED_LIBS);
const SNAPSHOT_DATA_RE = /^data:image\/(?:jpeg|png|webp|svg\+xml);base64,([A-Za-z0-9+/=]+)$/;

const REPO_KATEX_PATH = path.join(TEMPLATE_DIR, 'vendor', 'katex', 'katex.min.js');
const REPO_KATEX_BYTES = fs.readFileSync(REPO_KATEX_PATH);
const katex = require(REPO_KATEX_PATH);

/** 读取夹具自己的 katex.min.js；内容与母版一致时复用已载入实例，改动过则即时求值，避免模块缓存滞留。 */
function loadKatex(templateDir) {
  const file = path.join(templateDir, 'vendor', 'katex', 'katex.min.js');
  const bytes = fs.readFileSync(file);
  if (bytes.equals(REPO_KATEX_BYTES)) return katex;
  return loadCjsModule(file, bytes.toString('utf8'));
}

/** KaTeX 的报错。它遇到不认识的字符时只印出那个字符本身，看不见的字符就什么也看不出来：换成说得清的话。 */
function mathFlaw(error, source) {
  if (!error.rawMessage.startsWith('Unexpected character') || error.position === undefined) return error.rawMessage;
  const char = String.fromCodePoint(source.codePointAt(error.position));
  const code = `U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
  return `这里有一个 KaTeX 不认识的字符（${code}${/\p{L}|\p{N}|\p{P}|\p{S}/u.test(char) ? ` ${char}` : '，看不见'}）。全角的符号换成半角的，看不见的字符删掉`;
}

function checkMath(math, lesson, report, katexLib = katex) {
  if (math.name !== 'span' && math.name !== 'div') {
    report.error(math, 'math/markup', '公式要写成 <span class="math">（行内）或 <div class="math">（独立成行）');
    return;
  }
  const intruder = firstNonText(math);
  if (intruder) {
    report.error(intruder, 'math/markup', '公式里只能有文字。这里多半是前面的公式漏了结束标签');
    return;
  }
  try {
    katexLib.renderToString(textOf(math), { displayMode: math.name === 'div', throwOnError: true, strict: 'ignore' });
  } catch (error) {
    if (!(error instanceof katexLib.ParseError)) throw error;
    // position 是出错处在公式源码（解码后）里的下标；个别错误不带位置。
    const [text] = math.children;
    const position = error.position === undefined ? math : lesson.doc.locate(sourceOffset(text, error.position));
    report.error(position, 'math/syntax', `公式语法错误：${mathFlaw(error, textOf(math))}`);
  }
}

/** 指向本地文件的地址有什么问题；外部地址由 forbidden/external 报告，这里不重复。what 是“图片”“音频和视频”这样的说法。 */
function localFileFlaw(reference, site, what) {
  if (isExternal(reference)) return null;
  if (schemeOf(reference)) return `${what}必须是课程目录里的文件，不能用 data: 这类地址`;
  return site.hasFile(reference) ? null : `找不到 ${reference}：${what}要放在课程目录里`;
}

function checkImage(image, report, site) {
  if (!attrText(image, 'alt')) {
    report.error(image, 'img/alt', '<img> 必须有非空的 alt，说明图里是什么');
  }
  const src = attrText(image, 'src');
  if (getAttr(image, 'data-visual-snapshot') !== undefined) {
    const figure = closest(image, (node) => node.name === 'figure' && getAttr(node, 'data-zx-visual') !== undefined);
    if (!figure) {
      report.error(
        image,
        'visual/snapshot',
        'data-visual-snapshot 只能用在带 data-zx-visual 的 <figure> 里的 <img> 上'
      );
      return;
    }
    const match = SNAPSHOT_DATA_RE.exec(src);
    if (!match) {
      report.error(image, 'visual/snapshot', '交互图静态快照必须使用 data:image/(jpeg|png|webp|svg+xml);base64,...');
      return;
    }
    if (Buffer.from(match[1], 'base64').length > MAX_SNAPSHOT_BYTES) {
      report.error(
        image,
        'visual/snapshot',
        `交互图静态快照超过 ${MAX_SNAPSHOT_BYTES / 1024} KiB 预算，请压缩尺寸或画质`
      );
    }
    return;
  }
  const flaw = src === '' ? '<img> 缺少 src' : localFileFlaw(src, site, '图片');
  if (flaw) report.error(image, 'img/src', flaw);
}

/** 校验内嵌交互图 <figure data-zx-visual> 的元数据与离线沙箱边界。 */
function checkVisualFigure(element, report) {
  const payloadAttr = getAttr(element, 'data-zx-visual');
  if (element.name !== 'figure') {
    report.error(payloadAttr || element, 'visual/markup', 'data-zx-visual 只能写在 <figure> 元素上');
    return;
  }
  const heightAttr = getAttr(element, 'data-visual-height');
  if (heightAttr !== undefined) {
    const rawHeight = heightAttr.value.trim();
    const height = Number(rawHeight);
    if (!/^\d+$/.test(rawHeight) || !Number.isInteger(height) || height < 260 || height > 960) {
      report.error(heightAttr, 'visual/height', 'data-visual-height 必须是 260 到 960 之间的整数');
    }
  }
  const libsAttr = getAttr(element, 'data-visual-libs');
  const declaredLibs = new Set();
  if (libsAttr !== undefined) {
    const items = libsAttr.value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    if (!items.length) {
      report.error(libsAttr, 'visual/libs', 'data-visual-libs 不能为空；未用共享库时请省略该属性');
    }
    for (const item of items) {
      if (!VISUAL_LIB_SET.has(item)) {
        report.error(
          libsAttr,
          'visual/libs',
          `data-visual-libs 含未知库名“${item}”；允许值：${ALLOWED_SHARED_LIBS.join('、')}`
        );
      } else {
        declaredLibs.add(item);
      }
    }
  }
  const fallback = [...descendants(element)].find((node) => getAttr(node, 'data-visual-fallback') !== undefined);
  if (!fallback || !textOf(fallback).trim()) {
    report.error(element, 'visual/fallback', '交互图 <figure> 必须包含非空的 [data-visual-fallback] 降级摘要');
  }
  const caption = childElements(element).find((node) => node.name === 'figcaption');
  if (!caption || !textOf(caption).trim()) {
    report.error(element, 'visual/caption', '交互图 <figure> 必须包含非空的 <figcaption> 图题');
  }
  const decoded = decodeVisualPayload(payloadAttr.value);
  if (decoded.error) {
    report.error(payloadAttr, 'visual/payload', decoded.error);
    return;
  }
  const htmlError = validateVisualHtml(decoded.html, declaredLibs);
  if (htmlError) {
    report.error(payloadAttr, 'visual/policy', htmlError);
  }
}

/** 音频和视频只做最小的支持：课程目录里的一个文件，带着播放控件。 */
function checkPlayer(player, report, site) {
  if (getAttr(player, 'controls') === undefined) {
    report.error(player, 'player/controls', `<${player.name}> 要写上 controls：没有播放控件，读者没法播放`);
  }
  const src = attrText(player, 'src');
  const poster = attrText(player, 'poster');
  const flaw =
    src === ''
      ? `<${player.name}> 要用 src 指明文件，不支持在里面写 <source>`
      : (localFileFlaw(src, site, '音频和视频') ?? (poster && localFileFlaw(poster, site, '视频的封面图')));
  if (flaw) report.error(player, 'player/src', flaw);
}

const SVG_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

/** SVG 2 viewBox：四个有限数，以空白和/或单个逗号分隔；原点可为 0 或负数，宽和高必须大于 0。 */
function isValidViewBox(value) {
  const trimmed = value.trim();
  if (!trimmed || /^,|,$|,\s*,/.test(trimmed)) return false;
  const parts = trimmed.split(/\s*,\s*|\s+/);
  if (parts.length !== 4) return false;
  const numbers = parts.map((part) => (SVG_NUMBER.test(part) ? Number(part) : NaN));
  return numbers.every(Number.isFinite) && numbers[2] > 0 && numbers[3] > 0;
}

function checkSvg(svg, report) {
  const viewBox = getAttr(svg, 'viewBox');
  if (!viewBox || !isValidViewBox(viewBox.value)) {
    report.error(
      viewBox || svg,
      'svg/viewbox',
      '<svg> 必须有合法的 viewBox（四个有限数，且宽、高大于 0；注意大小写），这样图才能随页面缩放'
    );
  }
  const labelled = attr(svg, 'role') === 'img' && attrText(svg, 'aria-label') !== '';
  if (!labelled && attr(svg, 'aria-hidden') !== 'true') {
    report.warn(svg, 'svg/label', '<svg> 要用 role="img" 和 aria-label 说明内容；纯装饰的图写 aria-hidden="true"');
  }
}

/** 显式声明的节点分组：<g data-node> 写在 <svg> 里，不能嵌套，包含恰好一个 <rect> 和至少一个 <text>。 */
function checkSvgNode(element, report) {
  const inSvg = Boolean(closest(element.parent, (node) => node.name === 'svg'));
  if (element.name !== 'g' || !inSvg) {
    report.error(element, 'svg/node', 'data-node 只能写在 <svg> 里的 <g> 上，用来把一个矩形框和它的标签绑成一组');
    return;
  }
  if (closest(element.parent, (node) => getAttr(node, 'data-node') !== undefined)) {
    report.error(element, 'svg/node', '<g data-node> 不能嵌套在另一个 <g data-node> 里');
    return;
  }
  const own = [...descendants(element)].filter(
    (node) => closest(node.parent, (ancestor) => getAttr(ancestor, 'data-node') !== undefined) === element
  );
  const rects = own.filter((node) => node.name === 'rect');
  const texts = own.filter((node) => node.name === 'text');
  if (rects.length !== 1 || texts.length < 1) {
    report.error(element, 'svg/node', '<g data-node> 里要包含恰好一个 <rect> 和至少一个 <text>');
  }
}

const PLAYERS = ['audio', 'video'];

/** 图片、SVG、音频和视频要放在 <figure> 里：样式按“图”来排它（限宽、居中、可加图题），放在别处会把版面撑破。 */
function checkPlacement(media, report) {
  if (!closest(media, (element) => element.name === 'figure')) {
    report.error(media, 'media/figure', `<${media.name}> 要放在 <figure> 里（见契约 5.8），不能直接写在段落或小节里`);
  }
}

function checkMedia(lesson, report, site) {
  const templateDir = site?.templateDir;
  const isCustom = Boolean(templateDir && path.resolve(templateDir) !== TEMPLATE_DIR);
  const katexLib = isCustom ? (site.katex ??= loadKatex(templateDir)) : katex;
  for (const element of lesson.elements) {
    if (hasClass(element, 'math')) checkMath(element, lesson, report, katexLib);
    if (element.name === 'img') checkImage(element, report, site);
    if (getAttr(element, 'data-zx-visual') !== undefined) checkVisualFigure(element, report);
    if (element.name === 'svg') checkSvg(element, report);
    if (getAttr(element, 'data-node') !== undefined) checkSvgNode(element, report);
    if (PLAYERS.includes(element.name)) checkPlayer(element, report, site);
    if (['img', 'svg', ...PLAYERS].includes(element.name)) checkPlacement(element, report);
  }
}

module.exports = { checkMedia };
