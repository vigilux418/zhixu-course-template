'use strict';
/* Validate formulas, images, SVG nodes and media playback controls. */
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

function loadKatex(templateDir) {
  const file = path.join(templateDir, 'vendor', 'katex', 'katex.min.js');
  const bytes = fs.readFileSync(file);
  if (bytes.equals(REPO_KATEX_BYTES)) return katex;
  return loadCjsModule(file, bytes.toString('utf8'));
}

function mathFlaw(error, source) {
  if (!error.rawMessage.startsWith('Unexpected character') || error.position === undefined) return error.rawMessage;
  const char = String.fromCodePoint(source.codePointAt(error.position));
  const code = `U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
  return `Unsupported KaTeX character ${code}${/\p{L}|\p{N}|\p{P}|\p{S}/u.test(char) ? ` ${char}` : ' (invisible)'}. Replace full-width punctuation and remove invisible characters.`;
}

function checkMath(math, lesson, report, katexLib = katex) {
  if (math.name !== 'span' && math.name !== 'div') {
    report.error(math, 'math/markup', 'Use <span class="math"> for inline math or <div class="math"> for display math');
    return;
  }
  const intruder = firstNonText(math);
  if (intruder) {
    report.error(intruder, 'math/markup', 'Equations may contain only text. Check for a missing closing tag.');
    return;
  }
  try {
    katexLib.renderToString(textOf(math), { displayMode: math.name === 'div', throwOnError: true, strict: 'ignore' });
  } catch (error) {
    if (!(error instanceof katexLib.ParseError)) throw error;

    const [text] = math.children;
    const position = error.position === undefined ? math : lesson.doc.locate(sourceOffset(text, error.position));
    report.error(position, 'math/syntax', `Invalid math syntax: ${mathFlaw(error, textOf(math))}`);
  }
}

function localFileFlaw(reference, site, what) {
  if (isExternal(reference)) return null;
  if (schemeOf(reference)) return `${what} must be a local file in the course directory. Data URLs are not supported.`;
  return site.hasFile(reference) ? null : `File not found: ${reference}. Store ${what} inside the course directory.`;
}

function checkImage(image, report, site) {
  if (!attrText(image, 'alt')) {
    report.error(image, 'img/alt', 'Provide nonempty alt text describing the image');
  }
  const src = attrText(image, 'src');
  if (getAttr(image, 'data-visual-snapshot') !== undefined) {
    const figure = closest(image, (node) => node.name === 'figure' && getAttr(node, 'data-zx-visual') !== undefined);
    if (!figure) {
      report.error(
        image,
        'visual/snapshot',
        'Use data-visual-snapshot only on an <img> inside a <figure data-zx-visual>'
      );
      return;
    }
    const match = SNAPSHOT_DATA_RE.exec(src);
    if (!match) {
      report.error(
        image,
        'visual/snapshot',
        'Use a Base64 data URL with a JPEG, PNG, WebP or SVG image for a visual snapshot'
      );
      return;
    }
    if (Buffer.from(match[1], 'base64').length > MAX_SNAPSHOT_BYTES) {
      report.error(
        image,
        'visual/snapshot',
        `Snapshot exceeds ${MAX_SNAPSHOT_BYTES / 1024} KiB. Reduce its dimensions or compression quality.`
      );
    }
    return;
  }
  const flaw = src === '' ? 'Missing src on <img>' : localFileFlaw(src, site, 'image');
  if (flaw) report.error(image, 'img/src', flaw);
}

function checkVisualFigure(element, report) {
  const payloadAttr = getAttr(element, 'data-zx-visual');
  if (element.name !== 'figure') {
    report.error(payloadAttr || element, 'visual/markup', 'Only <figure> can declare data-zx-visual');
    return;
  }
  const heightAttr = getAttr(element, 'data-visual-height');
  if (heightAttr !== undefined) {
    const rawHeight = heightAttr.value.trim();
    const height = Number(rawHeight);
    if (!/^\d+$/.test(rawHeight) || !Number.isInteger(height) || height < 260 || height > 960) {
      report.error(heightAttr, 'visual/height', 'data-visual-height must be an integer between 260 and 960');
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
      report.error(libsAttr, 'visual/libs', 'Omit data-visual-libs when no shared libraries are used');
    }
    for (const item of items) {
      if (!VISUAL_LIB_SET.has(item)) {
        report.error(
          libsAttr,
          'visual/libs',
          `Unknown library "${item}" in data-visual-libs. Supported libraries: ${ALLOWED_SHARED_LIBS.join(', ')}`
        );
      } else {
        declaredLibs.add(item);
      }
    }
  }
  const fallback = [...descendants(element)].find((node) => getAttr(node, 'data-visual-fallback') !== undefined);
  if (!fallback || !textOf(fallback).trim()) {
    report.error(
      element,
      'visual/fallback',
      'An interactive figure must include a nonempty [data-visual-fallback] summary'
    );
  }
  const caption = childElements(element).find((node) => node.name === 'figcaption');
  if (!caption || !textOf(caption).trim()) {
    report.error(element, 'visual/caption', 'An interactive figure must include a nonempty <figcaption>');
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

function checkPlayer(player, report, site) {
  if (getAttr(player, 'controls') === undefined) {
    report.error(player, 'player/controls', `Add controls to <${player.name}> to enable playback`);
  }
  const src = attrText(player, 'src');
  const poster = attrText(player, 'poster');
  const flaw =
    src === ''
      ? `Specify the file with src on <${player.name}>. Nested <source> elements are not supported.`
      : (localFileFlaw(src, site, 'media') ?? (poster && localFileFlaw(poster, site, 'video poster')));
  if (flaw) report.error(player, 'player/src', flaw);
}

const SVG_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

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
      'Provide a valid viewBox on <svg>: four finite numbers with positive width and height. Attribute names are case-sensitive.'
    );
  }
  const labelled = attr(svg, 'role') === 'img' && attrText(svg, 'aria-label') !== '';
  if (!labelled && attr(svg, 'aria-hidden') !== 'true') {
    report.warn(
      svg,
      'svg/label',
      'Label the SVG with role="img" and aria-label. Use aria-hidden="true" for decorative graphics.'
    );
  }
}

function checkSvgNode(element, report) {
  const inSvg = Boolean(closest(element.parent, (node) => node.name === 'svg'));
  if (element.name !== 'g' || !inSvg) {
    report.error(element, 'svg/node', 'Use data-node only on an SVG <g> containing a rectangle and its labels');
    return;
  }
  if (closest(element.parent, (node) => getAttr(node, 'data-node') !== undefined)) {
    report.error(element, 'svg/node', 'Nested <g data-node> groups are not allowed');
    return;
  }
  const own = [...descendants(element)].filter(
    (node) => closest(node.parent, (ancestor) => getAttr(ancestor, 'data-node') !== undefined) === element
  );
  const rects = own.filter((node) => node.name === 'rect');
  const texts = own.filter((node) => node.name === 'text');
  if (rects.length !== 1 || texts.length < 1) {
    report.error(element, 'svg/node', 'A <g data-node> must contain exactly one <rect> and at least one <text>');
  }
}

const PLAYERS = ['audio', 'video'];

function checkPlacement(media, report) {
  if (!closest(media, (element) => element.name === 'figure')) {
    report.error(media, 'media/figure', `Place <${media.name}> inside a <figure>. See the authoring guide.`);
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
