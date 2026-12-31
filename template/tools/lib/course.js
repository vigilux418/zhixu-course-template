'use strict';
/* Load and validate course/course.js. */
const path = require('path');
const vm = require('vm');
const { COURSE_FILE, INDEX_FILE, UsageError, readText, writeText, isFile, isLessonFile } = require('./files');
const { FILE_START } = require('./report');

const COURSE_ID = /^[a-z0-9][a-z0-9-]*$/;

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value) => typeof value === 'string';
const trimmed = (value) => (isString(value) ? value.trim() : '');

function evaluate(source) {
  const window = Object.create(null);
  vm.runInNewContext(source, { window }, { filename: COURSE_FILE, timeout: 1000 });
  return window.ZHIXU_COURSE === undefined ? undefined : JSON.parse(JSON.stringify(window.ZHIXU_COURSE));
}

function courseSource(course) {
  return `window.ZHIXU_COURSE = ${JSON.stringify(course, null, 2).replace(/^(\s*)"(\w+)":/gm, '$1$2:')};\n`;
}

function firstComment(source) {
  let quote = null;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quote) {
      if (char === '\\') index += 1;
      else if (char === quote) quote = null;
    } else if (char === '"' || char === "'" || char === '`') {
      quote = char;
    } else if (char === '/' && '/*'.includes(source[index + 1])) {
      return index;
    }
  }
  return -1;
}

function positionAt(source, index) {
  if (index === -1) return FILE_START;
  const before = source.slice(0, index).split('\n');
  return { line: before.length, col: before[before.length - 1].length + 1 };
}

function errorPosition(error) {
  const found = /course\.js:(\d+)(?::(\d+))?/.exec(error.stack);
  return found ? { line: Number(found[1]), col: Number(found[2] || 1) } : FILE_START;
}

function readUnit(unit, index, unitCount, expect) {
  const label = `Unit ${index + 1}`;
  if (!isRecord(unit)) {
    expect(false, `${label} must be an object`);
    return { title: '', lessons: [] };
  }
  const titled = unit.title === undefined ? unitCount === 1 : trimmed(unit.title) !== '';
  expect(titled, `${label} requires a title unless it is the only unit`);
  expect(unit.description === undefined || isString(unit.description), `${label}.description must be a string`);
  const listed = Array.isArray(unit.lessons) ? unit.lessons : [];
  const lessons = listed.filter((name) => isString(name) && isLessonFile(name));
  expect(listed.length > 0, `${label}.lessons must be a nonempty array`);
  expect(
    lessons.length === listed.length,
    `${label}.lessons contains an invalid filename. Use lowercase letters, digits and hyphens followed by .html. The name ${INDEX_FILE} is reserved.`
  );
  return { title: trimmed(unit.title) || undefined, description: trimmed(unit.description) || undefined, lessons };
}

function readCourse(source, report) {
  const comment = firstComment(source);
  if (comment !== -1) {
    report(
      'course/comment',
      'Remove comments from course.js. Adding lessons rewrites the manifest and discards comments.',
      positionAt(source, comment)
    );
  }
  let raw;
  try {
    raw = evaluate(source);
  } catch (error) {
    report('course/shape', `Failed to evaluate course.js: ${error.message}`, errorPosition(error));
    return null;
  }
  if (!isRecord(raw)) {
    report('course/shape', 'Assign the course manifest object to window.ZHIXU_COURSE in course.js', FILE_START);
    return null;
  }
  const expect = (ok, message) => {
    if (!ok) report('course/shape', message, FILE_START);
  };
  expect(
    isString(raw.id) && COURSE_ID.test(raw.id),
    'A course ID is required. Use only lowercase letters, digits and hyphens.'
  );
  expect(trimmed(raw.title) !== '', 'A course title is required');
  for (const key of ['subtitle', 'description', 'author']) {
    expect(raw[key] === undefined || isString(raw[key]), `${key} must be a string`);
  }
  const units = Array.isArray(raw.units) ? raw.units : [];
  expect(units.length > 0, 'units must be a nonempty array');
  return {
    id: raw.id,
    title: trimmed(raw.title),
    subtitle: trimmed(raw.subtitle),
    description: trimmed(raw.description),
    author: trimmed(raw.author) || undefined,
    units: units.map((unit, index) => readUnit(unit, index, units.length, expect))
  };
}

function listLessons(course, source, root, report) {
  const files = [];
  const missing = [];
  for (const name of course.units.flatMap((unit) => unit.lessons)) {
    if (files.includes(name)) {
      report(
        'course/duplicate-lesson',
        `Duplicate lesson entry: ${name}`,
        positionAt(source, source.lastIndexOf(name))
      );
      continue;
    }
    files.push(name);
    if (!isFile(path.join(root, name))) {
      missing.push(name);
      report(
        'course/missing-file',
        `No file found for registered lesson ${name}`,
        positionAt(source, source.indexOf(name))
      );
    }
  }
  return { files, missing };
}

function loadCourse(root) {
  const source = readText(path.join(root, COURSE_FILE));
  const problems = [];
  const report = (rule, message, position) => {
    problems.push({ file: COURSE_FILE, ...position, level: 'error', rule, message });
  };
  const course = readCourse(source, report);
  const { files, missing } = course ? listLessons(course, source, root, report) : { files: [], missing: [] };
  return { course, files, missing, problems };
}

function editableCourse(root, unit) {
  const { course, problems } = loadCourse(root);
  const flaw = problems.find((problem) => ['course/shape', 'course/comment'].includes(problem.rule));
  if (!course || flaw) throw new UsageError(`Fix ${COURSE_FILE} first: ${problems[0].message}`);
  const raw = evaluate(readText(path.join(root, COURSE_FILE)));
  const index = (unit ?? raw.units.length) - 1;
  if (!raw.units[index])
    throw new UsageError(`Unit ${unit} does not exist. This course has ${raw.units.length} units.`);
  return { raw, index };
}

function registerLesson(root, file, unit) {
  const { raw, index } = editableCourse(root, unit);
  raw.units[index].lessons.push(file);
  writeText(path.join(root, COURSE_FILE), courseSource(raw));
  return raw.units[index].title || '';
}

module.exports = { COURSE_ID, courseSource, loadCourse, editableCourse, registerLesson };
