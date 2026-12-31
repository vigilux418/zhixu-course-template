'use strict';
/* Scaffold a new lesson or a complete course directory. */
const fs = require('fs');
const path = require('path');
const { randomInt } = require('crypto');
const { COURSE_ID, courseSource, editableCourse, registerLesson } = require('./course');
const { TEMPLATE_DIR, COURSE_FILE, UsageError, isLessonFile, readText, writeText } = require('./files');
const { parse, applyEdits, escapeHtml } = require('./html');
const { descendants } = require('./dom');
const { templateFiles } = require('./release');

const FIRST_LESSON = '01-first-lesson';

function writeLesson(root, file, title) {
  const skeleton = readText(path.join(TEMPLATE_DIR, 'lesson.html'));
  const titled = [...descendants(parse(skeleton).root)].filter((element) => ['title', 'h1'].includes(element.name));
  const edits = titled.map((element) => ({
    start: element.contentStart,
    end: element.contentEnd,
    text: escapeHtml(title)
  }));
  writeText(path.join(root, file), applyEdits(skeleton, edits));
}

/* Roll back the new file if manifest registration fails. */
function createLesson(root, stem, title, unit) {
  const file = `${stem}.html`;
  const target = path.join(root, file);
  if (!isLessonFile(file)) {
    throw new UsageError(
      `Invalid filename "${stem}". Use lowercase letters, digits and hyphens. The name index is reserved.`
    );
  }
  if (fs.existsSync(target)) throw new UsageError(`Refusing to overwrite existing file ${file}`);
  editableCourse(root, unit);
  const listFile = path.join(root, COURSE_FILE);
  const before = readText(listFile);
  try {
    writeLesson(root, file, title);
    return { file, unitTitle: registerLesson(root, file, unit) };
  } catch (error) {
    fs.rmSync(target, { force: true });

    let changed = true;
    try {
      changed = readText(listFile) !== before;
      if (changed) writeText(listFile, before);
      changed = readText(listFile) !== before;
    } catch (rollbackError) {
      changed = true;
    }
    throw new UsageError(
      `Failed to register ${file}. Could not write ${COURSE_FILE} (${error.code ?? error.message}). ` +
        (changed
          ? `Check ${COURSE_FILE} for partial changes.`
          : `Removed the new lesson. ${COURSE_FILE} is unchanged. Fix the problem and retry.`)
    );
  }
}

function freshId(directory) {
  const name = path
    .basename(directory)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const suffix = randomInt(36 ** 6)
    .toString(36)
    .padStart(6, '0');
  return `${name || 'course'}-${suffix}`;
}

function isFreeDirectory(directory) {
  if (!fs.existsSync(directory)) return true;
  return fs.statSync(directory).isDirectory() && fs.readdirSync(directory).length === 0;
}

function initCourse(directory, title, id = freshId(directory)) {
  if (!COURSE_ID.test(id))
    throw new UsageError(`Invalid course ID "${id}". Use lowercase letters, digits and hyphens.`);
  if (!isFreeDirectory(directory)) throw new UsageError(`Destination is not an empty directory: ${directory}`);
  for (const [name, file] of templateFiles()) {
    const output = path.join(directory, name);
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.copyFileSync(file, output);
  }
  writeText(path.join(directory, 'AGENTS.md'), readText(path.join(TEMPLATE_DIR, 'course-guide.md')));
  const first = `${FIRST_LESSON}.html`;
  writeText(path.join(directory, COURSE_FILE), courseSource({ id, title, units: [{ lessons: [first] }] }));
  writeLesson(directory, first, '第一讲');
  return id;
}

module.exports = { createLesson, initCourse };
