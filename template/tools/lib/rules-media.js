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

// The two layouts may use different scales, labels and routes. Compare only declared invariants.
function checkDrawing(figure, report) {
  const images = childElements(figure).filter((node) => node.name === 'svg');
  const keys = images.map((svg) => attr(svg, 'data-drawing'));
  if (getAttr(figure, 'data-drawing') === undefined && !keys.some((key) => ['wide', 'compact'].includes(key))) return;
  if (
    getAttr(figure, 'data-drawing') === undefined ||
    keys.length !== 2 ||
    keys[0] !== 'wide' ||
    keys[1] !== 'compact'
  ) {
    report.error(
      figure,
      'svg/pair',
      'A responsive <figure data-drawing> needs exactly two direct SVG children, wide then compact'
    );
    return;
  }
  const [wide, compact] = images.map((image) => {
    const facts = new Map();
    for (const mark of descendants(image)) {
      const arrow = attrText(mark, 'data-arrow').replace(/\s+/g, ' ');
      if (arrow) facts.set('arrow ' + arrow, (facts.get('arrow ' + arrow) || 0) + 1);
      const key = attrText(mark, 'data-fact');
      if (getAttr(mark, 'data-fact') !== undefined) {
        const value = textOf(mark).trim().replace(/\s+/g, ' ');
        const owner = closest(mark, (element) => element.name === 'g' && !!attrText(element, 'data-node'));
        if (!key || mark.name !== 'text' || !value || facts.has('label ' + key)) {
          report.error(mark, 'svg/fact', 'Use a unique data-fact name on a nonempty <text> in each layout');
        }
        facts.set('label ' + key, owner ? attrText(owner, 'data-node') + ' / ' + value : value);
      }
      if (getAttr(mark, 'data-span') && getAttr(mark, 'data-start') && getAttr(mark, 'data-end'))
        facts.set('interval ' + attr(mark, 'data-span'), attr(mark, 'data-start') + ' to ' + attr(mark, 'data-end'));
      if (getAttr(mark, 'data-vector') && getAttr(mark, 'data-x') && getAttr(mark, 'data-y'))
        facts.set('vector ' + attr(mark, 'data-vector'), attr(mark, 'data-x') + ', ' + attr(mark, 'data-y'));
      if (getAttr(mark, 'data-state') && mark.name === 'g') {
        const rings = childElements(mark)
          .map((el) => attrText(el, 'data-ring'))
          .filter(Boolean);
        if (rings.length) facts.set('state ' + attr(mark, 'data-state'), rings.join(', '));
      }
      if (getAttr(mark, 'data-from') && getAttr(mark, 'data-to') && mark.name === 'g') {
        const label = childElements(mark)
          .filter((el) => attr(el, 'data-type') === 'label')
          .map(textOf)
          .join('')
          .replace(/\s/g, '');
        facts.set(
          'transition ' + attr(mark, 'data-from') + ' to ' + attr(mark, 'data-to'),
          label + ' (' + attrText(mark, 'data-tone') + ')'
        );
      }
    }
    return facts;
  });
  for (const key of new Set([...wide.keys(), ...compact.keys()])) {
    if (wide.get(key) !== compact.get(key))
      report.error(
        images[1],
        'svg/mismatch',
        'Check ' +
          key +
          ' in both layouts. Wide: ' +
          (wide.get(key) ?? 'missing') +
          ', compact: ' +
          (compact.get(key) ?? 'missing')
      );
  }
}

function checkSvg(svg, report, ids) {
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
  const marks = [...descendants(svg)];
  for (const mark of marks) {
    const reference = attrText(mark, 'marker-end');
    const end = reference.match(/^url\(\s*['"]?#([^'"\s)]+)['"]?\s*\)$/)?.[1];
    if (end && ids.get(end)?.name !== 'marker') report.error(mark, 'svg/reference', 'Missing marker #' + end);
    if (getAttr(mark, 'data-arrow') === undefined) continue;
    if (end && ids.has(end) && closest(ids.get(end), (node) => node.name === 'svg') !== svg)
      report.error(
        mark,
        'svg/reference',
        'Define marker #' + end + ' inside this SVG so hiding another layout cannot remove its arrowhead'
      );
    const route = attrText(mark, 'data-arrow').split(/\s+/);
    if (
      !['path', 'line', 'polyline'].includes(mark.name) ||
      !end ||
      route.length !== 2 ||
      (mark.name === 'path' && attrText(mark, 'd').split(/[Mm]/).length !== 2)
    ) {
      report.error(
        mark,
        'svg/arrow',
        'Use data-arrow="source destination" on a path, line or polyline with marker-end="url(#id)"'
      );
      continue;
    }
    for (const key of new Set(route)) {
      if (marks.filter((item) => item.name === 'g' && attr(item, 'data-node') === key).length !== 1) {
        report.error(mark, 'svg/arrow', 'Expected exactly one g[data-node="' + key + '"] in this SVG');
      }
    }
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
    if (element.name === 'figure') checkDrawing(element, report);
    if (element.name === 'svg') checkSvg(element, report, lesson.ids);
    if (getAttr(element, 'data-node') !== undefined) checkSvgNode(element, report);
    if (PLAYERS.includes(element.name)) checkPlayer(element, report, site);
    if (['img', 'svg', ...PLAYERS].includes(element.name)) checkPlacement(element, report);
  }
}

module.exports = { checkMedia };
