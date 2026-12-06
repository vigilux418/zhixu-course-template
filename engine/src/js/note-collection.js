import { download } from './dom.js';
import { course, lessonByFile, lessonName, lessons } from './course.js';
import { annotationLesson, matchAnnotationTarget } from './annotation-targets.js';
import { listAnnotations, listReaderRevisions } from './annotation-store.js';
import { classifyRevision } from './reader-revisions.js';
import { record } from './store.js';
import { isolateMarkdownBody, recoveredNotes, sameNoteTarget } from './note-drafts.js';

const headingText = (text) => text.replace(/\s+/g, ' ').replace(/[\\*_`[\]<>#]/g, '\\$&');
const quoteExcerpt = (text) =>
  text
    .split(/\r\n?|\n/)
    .map((line) => `>${line ? ' ' + line : ''}`)
    .join('\n');

const STATE_TAGS = {
  stale: '（原文已更新）',
  unverified: '（待核对）',
  conflict: '（同段冲突）',
  orphan: '（待定位）'
};

export async function exportNoteCollection(currentFile, currentGroups, message) {
  await ZHIXU.need('noteEditor').catch(() => {});
  const [comments, revisions] = await Promise.allSettled([listAnnotations(), listReaderRevisions()]);
  if (comments.status === 'rejected' || revisions.status === 'rejected') message('已导出此打开方式下可读取的笔记');
  const lectures = record().notes;
  const rows = [
    ...(comments.value ?? []).map((row) => ({ ...row, type: 'annotation' })),
    ...(revisions.value ?? []).map((row) => ({ ...row, type: 'revision' }))
  ];
  const wholeDrafts = new Map();
  for (const { target, markdown } of recoveredNotes()) {
    if (target.type === 'lecture') {
      if (markdown !== lectures[target.file]) wholeDrafts.set(target.file, markdown);
    } else if (
      !rows.some(
        (row) =>
          row.id === target.id && row.type === target.type && row.markdown === markdown && sameNoteTarget(row, target)
      )
    ) {
      rows.push({ ...target, markdown, draft: true });
    }
  }
  const files = currentFile
    ? [currentFile]
    : new Set([
        ...lessons.map(({ file }) => file),
        ...Object.keys(lectures),
        ...wholeDrafts.keys(),
        ...rows.map(({ file }) => annotationLesson(file))
      ]);
  const name = (file) => {
    const lesson = lessonByFile(file);
    return lesson ? `${lessonName(lesson)} ${lesson.title}` : file;
  };
  let entrySerial = 0;
  const nextScope = () => `n${++entrySerial}`;
  const blocks = [`# ${headingText(currentFile ? name(currentFile) : course.title)}`];
  for (const file of files) {
    const items = rows.filter((row) => annotationLesson(row.file) === file);
    if (!items.length && !lectures[file] && !wholeDrafts.has(file)) continue;
    const sectionLevel = currentFile ? 2 : 3;
    const sectionDepth = '#'.repeat(sectionLevel);
    const leafLevel = Math.min(6, sectionLevel + 1);
    const leafDepth = '#'.repeat(leafLevel);
    if (!currentFile) blocks.push(`## ${headingText(name(file))}`);
    if (lectures[file]) {
      blocks.push(`${sectionDepth} 整讲笔记`, isolateMarkdownBody(lectures[file], sectionLevel, nextScope()));
    }
    if (wholeDrafts.has(file)) {
      blocks.push(
        `${sectionDepth} 整讲笔记（草稿）`,
        isolateMarkdownBody(wholeDrafts.get(file), sectionLevel, nextScope())
      );
    }
    const isCurrentPage = currentGroups.file === file;
    const sections = isCurrentPage
      ? currentGroups.groups.map((group) => ({ id: group.anchor.section, title: group.title }))
      : (lessonByFile(file)?.sections ?? []);
    const groups = new Map(sections.map(({ id, title }) => [id, { title, items: [] }]));
    const seenRevisionTargets = new Map();
    for (const row of items) {
      const liveTarget = isCurrentPage ? matchAnnotationTarget(currentGroups.groups, row.anchor) : undefined;
      const liveAnchor = liveTarget?.anchor;
      const id = liveAnchor?.section ?? row.anchor.section;
      if (!groups.has(id)) {
        const title = row.anchor.kind === 'section' ? row.anchor.quote : id;
        groups.set(id, { title: `待定位 · ${title}`, items: [] });
      }
      let stateTag = '';
      if (row.type === 'revision') {
        if (isCurrentPage) {
          let state = classifyRevision(row, liveTarget);
          if (liveTarget) {
            const firstId = seenRevisionTargets.get(liveTarget);
            if (firstId !== undefined && firstId !== row.id) state = 'conflict';
            else if (firstId === undefined) seenRevisionTargets.set(liveTarget, row.id);
          }
          stateTag = STATE_TAGS[state] ?? '';
        } else if (!row.baseSourceHash) {
          stateTag = STATE_TAGS.unverified;
        }
      } else if (isCurrentPage && !liveTarget) {
        stateTag = STATE_TAGS.orphan;
      }
      groups.get(id).items.push({ ...row, ordinal: liveAnchor?.index ?? row.anchor.index, stateTag });
    }
    for (const { title, items: notes } of groups.values()) {
      if (!notes.length) continue;
      blocks.push(`${sectionDepth} ${headingText(title)}`);
      notes.sort(
        (a, b) => Number(a.anchor.kind !== 'section') - Number(b.anchor.kind !== 'section') || a.ordinal - b.ordinal
      );
      for (const row of notes) {
        const label =
          row.type === 'revision'
            ? `第 ${row.ordinal + 1} 段 · 个人改写`
            : row.anchor.kind === 'section'
              ? '小节批注'
              : `第 ${row.ordinal + 1} 段批注`;
        const suffix = `${row.stateTag || ''}${row.draft ? '（草稿）' : ''}`;
        blocks.push(`${leafDepth} ${label}${suffix}`);
        if (row.anchor.kind !== 'section') blocks.push(quoteExcerpt(`原文摘录　${row.anchor.quote}`));
        blocks.push(isolateMarkdownBody(row.markdown, leafLevel, nextScope()));
      }
    }
  }
  const suffix = currentFile ? `-${currentFile.replace(/\.html$/, '')}` : '';
  download(`${course.id}${suffix}-笔记.md`, `${blocks.join('\n\n')}\n`, 'text/markdown');
}
