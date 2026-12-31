'use strict';
/* Private reading map. Observations point to source locations. Only lost identities fail a comparison. */
const { createHash } = require('node:crypto');
const { UsageError, readText } = require('./files');
const { attr, hasClass, is, closest, textOf, collapse, childElements } = require('./dom');
const { sectionAnchor, glossary, termOf, isRecap, quizParts } = require('./anatomy');
const { quizKey, quizVersion } = require('./lesson');
const { reviewItems } = require('./review');

const SCHEMA = 'zhixu-audit/v1';
function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function topic(node, anchor, title) {
  return { anchor, title, line: node.line, points: [] };
}

function mapLesson(lesson, terms, order, numbers) {
  const { file, title, main, source } = lesson;
  const questions = lesson.quizzes.map((node) => ({ id: quizKey(node), grading: quizVersion(node) }));
  const sections = [topic(main, '', title)];
  let current = sections[0];
  for (const el of lesson.elements) {
    if (el.offset <= main.offset || el.offset >= main.contentEnd) continue;
    if (el.name === 'section' && el.parent === main) {
      const heading = childElements(el)[0];
      current = topic(el, sectionAnchor(el), collapse(textOf(heading)));
      if (isRecap(el)) current.recap = true;
      sections.push(current);
    }
    const mark = (kind, note) => current.points.push({ line: el.line, kind, note });
    if (el.name === 'h3') mark('subtopic', collapse(textOf(el)));
    if (el.name === 'dfn') {
      const term = termOf(el);
      const def = terms.get(term);
      if (def && (order.get(def.file) > lesson.number || (def.file === file && def.element.offset > el.offset)))
        mark('later definition', `${term} → ${def.file}:${def.element.line}`);
    }
    if (hasClass(el, 'exam') && hasClass(el, 'callout')) mark('exam', 'Trace the cue, first move and retry.');
    if (el.name === 'figure') mark('figure', attr(el, 'id'));
    if (lesson.recalls?.has(el)) mark('recall', `Q${numbers.get(el).number} for #${attr(el, 'data-for')}`);
    if (el.name === 'details' && !closest(el.parent, (n) => is(n, 'div', 'example') || is(n, 'div', 'quiz')))
      mark('manual disclosure', collapse(textOf(childElements(el)[0])));
    if (is(el, 'div', 'example') || is(el, 'div', 'quiz')) {
      const item = numbers.get(el);
      const type = is(el, 'div', 'quiz') ? 'quiz' : 'example';
      if (item) {
        mark(type, `Q${item.number}`);
        if (item.trailing) mark('manual follow-up', 'Check content after the answer or options.');
      } else mark('manual ' + type, 'Isolate the problem and solution by hand.');
    }
    if (is(el, 'div', 'quiz') && !quizParts(el).explains.length)
      mark('no inline feedback', 'Where can a wrong answer be repaired?');
    if (el.name === 'a' && /^(?:[a-z0-9-]+\.html(?:#|$)|#)/.test(attr(el, 'href'))) mark('route', attr(el, 'href'));
  }
  const anchors = [...lesson.ids.keys()];
  const recap = lesson.sections.find(isRecap);
  if (recap && !attr(recap, 'id')) anchors.push(sectionAnchor(recap));
  return {
    file,
    revision: digest(source),
    anchors,
    questions,
    sections,
    ...(lesson.transfers && { transfers: lesson.transfers })
  };
}

/* Baselines from 6.6 and earlier only had answer and option digests. */
function legacyGrading(node, source) {
  const { options } = quizParts(node);
  const choices = options ? childElements(options).map((li) => source.slice(li.offset, li.contentEnd)) : [];
  return digest([attr(node, 'data-answer'), choices]);
}

function validTransfers(value) {
  return (
    value === undefined ||
    (Array.isArray(value) &&
      value.every(
        (pair) =>
          typeof pair?.from === 'string' &&
          (pair.recall === undefined ||
            (typeof pair.recall?.grade === 'string' && /^g1-[a-f0-9]{16}$/.test(pair.recall.grade)))
      ))
  );
}

function compare(report, filename, sources) {
  let base;
  try {
    base = JSON.parse(readText(filename));
    if (base?.scope === 'selection') throw new Error('Save the full course baseline without lesson filters.');
    if (
      base?.schema !== SCHEMA ||
      base.scope !== 'course' ||
      !Array.isArray(base.lessons) ||
      !base.lessons.length ||
      typeof base.course !== 'string' ||
      base.lessons.some(
        (l) =>
          typeof l?.file !== 'string' ||
          typeof l.revision !== 'string' ||
          !Array.isArray(l.anchors) ||
          !validTransfers(l.transfers) ||
          !Array.isArray(l.questions) ||
          l.questions.some((q) => typeof q?.id !== 'string' || typeof q.grading !== 'string')
      )
    )
      throw new Error('Expected a Zhixu audit generated with --json.');
  } catch (error) {
    throw new UsageError(`Cannot read baseline ${filename}: ${error.message}`);
  }
  const lost = [],
    reread = [],
    regrade = [];
  if (base.course !== report.course) lost.push(`Course ID ${base.course}`);
  const current = new Map(report.lessons.map((l) => [l.file, l]));
  for (const old of base.lessons) {
    const lesson = current.get(old.file);
    if (!lesson) {
      lost.push(old.file);
      continue;
    }
    if (old.revision !== lesson.revision) reread.push(old.file);
    const anchors = new Set(lesson.anchors);
    for (const id of old.anchors) if (!anchors.has(id)) lost.push(`${old.file}#${id}`);
    const grading = new Map(lesson.questions.map((q, index) => [q.id, index]));
    for (const { id, grading: previous } of old.questions) {
      const key = `${old.file} quiz ${id}`;
      const index = grading.get(id);
      if (index === undefined) lost.push(key);
      else {
        const source = sources.get(old.file);
        const now = /^[a-f0-9]{64}$/.test(previous)
          ? legacyGrading(source.quizzes[index], source.source)
          : lesson.questions[index].grading;
        if (now !== previous) regrade.push(key);
      }
    }
    const recalls = new Map(lesson.transfers?.map((pair) => [pair.from, pair.recall?.grade]));
    for (const pair of old.transfers ?? []) {
      if (!pair.recall) continue;
      const key = `${old.file} recall ${pair.from}`;
      const grade = recalls.get(pair.from);
      if (!grade) lost.push(key);
      else if (grade !== pair.recall.grade) regrade.push(key);
    }
    current.delete(old.file);
  }
  return { lost, reread, regrade, added: [...current.keys()] };
}

function audit({ course, lessons, selected = lessons }, against) {
  const terms = glossary(lessons);
  const order = new Map(lessons.map((l) => [l.file, l.number]));
  const numbers = new Map();
  for (const lesson of selected)
    for (const { node, parts } of reviewItems(lesson, true)) {
      if (parts)
        numbers.set(node, { number: numbers.size + 1, trailing: parts.needsContext.includes('trailing content') });
    }
  const report = {
    schema: SCHEMA,
    course: course.id,
    scope: selected.length === lessons.length ? 'course' : 'selection',
    lessons: selected.map((lesson) => mapLesson(lesson, terms, order, numbers))
  };
  if (against) {
    if (report.scope !== 'course') throw new UsageError('Compare from the full course. Omit lesson filters.');
    report.changes = compare(report, against, new Map(lessons.map((lesson) => [lesson.file, lesson])));
  }
  return report;
}

function formatAudit(report) {
  const lines = [
    'Private reading map. Q numbers follow review --examples with the same selection.',
    'Reconstruct each hard step from earlier premises. Check standalone disclosures separately.'
  ];
  if (report.changes)
    for (const [key, values] of Object.entries(report.changes)) lines.push(`${key}: ${values.join(', ') || 'none'}`);
  for (const { file, sections, transfers = [] } of report.lessons) {
    lines.push('');
    for (const { from, toFile, to, viaFile, via, decision, contrast } of transfers) {
      lines.push(
        `Transfer ${file}#${from} → ${toFile}#${to} · revisit ${viaFile}#${via}`,
        `  ${decision} · ${contrast}`
      );
    }
    for (const { line, anchor, title, points } of sections) {
      lines.push(`${file}${anchor ? '#' + anchor : ''} (L${line})  ${title}`);
      for (const p of points) lines.push(`  L${p.line} ${p.kind}${p.note ? '  ' + p.note : ''}`);
    }
  }
  return lines.join('\n');
}
module.exports = { audit, formatAudit };
