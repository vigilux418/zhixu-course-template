'use strict';
/* Check local destinations and ensure empty links have numbered targets. */
const { INDEX_FILE } = require('./files');
const { attr, getAttr, childElements, textOf } = require('./dom');
const { schemeOf } = require('./refs');
const { isEngineId } = require('./anatomy');
const { numberedSections } = require('./lesson');

const EXTERNAL_SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);
const ROOT_HTML = /^[^\\/]+\.html$/;
const EMPTY_LINK =
  'Only lessons and numbered sections, figures, tables, examples or equations can have empty link text. Provide a label for other links.';

function hasLabel(page, id) {
  return page.labels.has(id) || numberedSections(page).some((section) => attr(section, 'id') === id);
}

function lessonLinkFlaw(page, sameFile, id, empty) {
  if (id === undefined) return sameFile ? ['link/target', 'Empty link destination'] : null;
  if (isEngineId(id))
    return ['link/target', `Do not link to #${id}. IDs prefixed with zx- are generated and may change.`];
  if (!page.ids.has(id)) return ['link/target', `No element with id="${id}" in ${page.file}`];
  return empty && !hasLabel(page, id) ? ['link/empty', EMPTY_LINK] : null;
}

function linkFlaw(href, empty, lesson, site) {
  const scheme = schemeOf(href);
  if (scheme || href.startsWith('//')) {
    if (!EXTERNAL_SCHEMES.has(scheme))
      return ['link/target', `Unsupported destination ${href}. Use an absolute https:// URL for external links.`];
    return empty ? ['link/empty', EMPTY_LINK] : null;
  }

  const [file, id] = href.split('#');
  const page = file === '' ? lesson : site.lessons.get(file);
  if (page) return lessonLinkFlaw(page, file === '', id, empty);
  if (empty) return ['link/empty', EMPTY_LINK];
  if (file === INDEX_FILE) return id === undefined ? null : ['link/target', 'The course index has no linkable anchors'];
  if (ROOT_HTML.test(file)) return ['link/target', `Unknown lesson ${file}. Match the filename in course.js exactly.`];
  return site.hasFile(file)
    ? null
    : ['link/target', `File not found: ${file}. Local links must point to files inside the course directory.`];
}

function checkLinks(lesson, report, site) {
  for (const element of lesson.elements) {
    const href = element.name === 'a' ? getAttr(element, 'href') : undefined;
    if (href) {
      const empty = textOf(element).trim() === '' && childElements(element).length === 0;
      const flaw = linkFlaw(href.value, empty, lesson, site);
      if (flaw) report.error(href, ...flaw);
    }
  }
}

module.exports = { checkLinks };
