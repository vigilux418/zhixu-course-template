'use strict';
/* Check headings, section structure and identifier uniqueness. */
const { getAttr, hasClass, childElements, significantChildren } = require('./dom');
const { isEngineId, isRecap, sectionHeading } = require('./anatomy');
const { FILE_START } = require('./report');

const ID_FORMAT = /^[a-z][a-z0-9-]*$/;

const INTRO_PARTS = [
  ['lead', 'p', 'lead/position', 'Introduction'],
  ['goals', 'ul', 'goals/position', 'Learning objectives']
];

function checkMain(lesson, report) {
  const { body, main } = lesson;
  if (!main) {
    report.error(body || FILE_START, 'main/one', 'Missing <main>. Place it directly under <body>.');
    return;
  }
  for (const element of lesson.elements) {
    if (element.name === 'main' && (element !== main || element.parent !== body)) {
      report.error(element, 'main/one', 'Use exactly one <main> as a direct child of <body>');
    }
  }
  for (const node of body ? significantChildren(body) : []) {
    if (node.name !== 'main')
      report.error(node, 'main/one', 'Move all lesson content into <main>, the only child of <body>');
  }
}

function checkHeading(lesson, report) {
  const headings = lesson.elements.filter((element) => element.name === 'h1');
  const [first] = childElements(lesson.main);
  if (headings.length === 0) report.error(lesson.main, 'main/h1', 'The first element in <main> must be <h1>');
  for (const heading of headings) {
    if (heading !== first) report.error(heading, 'main/h1', 'Use exactly one <h1> as the first element in <main>');
  }
}

function checkIntroParts(lesson, report) {
  const { main } = lesson;
  const firstSection = main.children.indexOf(lesson.sections[0]);
  const beforeSections = (element) => firstSection === -1 || main.children.indexOf(element) < firstSection;
  for (const [className, tag, rule, label] of INTRO_PARTS) {
    const found = lesson.elements.filter((element) => hasClass(element, className));
    found.forEach((element, index) => {
      const ok = index === 0 && element.name === tag && element.parent === main && beforeSections(element);
      if (!ok) {
        report.error(
          element,
          rule,
          `${label}: use at most one <${tag} class="${className}"> directly under <main> before the first section`
        );
      }
    });
  }
}

function checkRecap(lesson, report) {
  const last = childElements(lesson.main).pop();
  const recaps = lesson.elements.filter((element) => hasClass(element, 'recap'));
  recaps.forEach((element, index) => {
    if (index > 0 || element.name !== 'section' || element !== last) {
      report.error(element, 'recap/position', 'Use at most one <section class="recap"> as the last element of <main>');
    }
  });
}

function checkSections(lesson, report) {
  const { main, sections } = lesson;
  for (const section of sections) {
    if (!isRecap(section) && getAttr(section, 'id') === undefined) {
      report.error(section, 'section/id', 'Each section needs an ID, e.g. <section id="idea">');
    }
    if (!sectionHeading(section)) report.error(section, 'section/h2', 'Start each section with <h2>');
  }
  for (const element of lesson.elements) {
    const isHeading = sections.includes(element.parent) && sectionHeading(element.parent) === element;
    if (element.name === 'h2' && !isHeading) {
      report.error(element, 'section/h2', 'Use <h2> only at the start of a section. Use <h3> for subsections.');
    }
    if (element.name === 'section' && element.parent !== main) {
      report.error(
        element,
        'section/nested',
        'Place each <section> directly under <main>. Nested sections are not supported.'
      );
    }
  }
}

function checkIds(lesson, report) {
  for (const element of lesson.elements) {
    const id = getAttr(element, 'id');
    if (!id) continue;
    const first = lesson.ids.get(id.value);
    if (!ID_FORMAT.test(id.value)) {
      report.error(
        id,
        'id/format',
        `Invalid id="${id.value}". Start with a lowercase letter and use only lowercase letters, digits and hyphens.`
      );
    } else if (isEngineId(id.value)) {
      report.error(id, 'id/reserved', `Reserved id="${id.value}". The zx- prefix belongs to the reader.`);
    }
    if (first !== element) {
      report.error(id, 'id/duplicate', `Duplicate id="${id.value}", first used on line ${first.line}`);
    }
  }
}

function checkStructure(lesson, report) {
  checkMain(lesson, report);
  checkIds(lesson, report);
  if (!lesson.main) return;
  checkHeading(lesson, report);
  checkIntroParts(lesson, report);
  checkRecap(lesson, report);
  checkSections(lesson, report);
}

module.exports = { checkStructure };
