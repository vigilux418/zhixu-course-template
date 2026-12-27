import { download, h } from './dom.js';
import { course } from './course.js';
import {
  annotationBackup,
  clearAnnotations,
  clearReaderRevisions,
  importReaderBackup,
  listAnnotations,
  listReaderRevisions,
  parseAnnotationBackup,
  planAnnotationImport,
  planRevisionImport
} from './annotation-store.js';
import { noteButton } from './note-composer.js';
import { noteMarkdownDocument, recoveredNotes, sameNoteTarget } from './note-drafts.js';

export function createAnnotationTransfer({ message, ready, refresh, signal, exportCollection, countOrphans }) {
  const picker = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  const preview = h('p.zx-note-loading', { role: 'status' });
  const add = noteButton('仅导入新增');
  const replace = noteButton('新增并覆盖冲突');
  const cancel = noteButton('取消导入');
  const review = h('div.zx-note-import', { hidden: true }, preview, h('div.zx-note-tools', null, add, replace, cancel));
  let pending;
  let busy = false;

  const run = (action) => async () => {
    if (busy) return;
    busy = true;
    try {
      await action();
    } catch (error) {
      message(`Annotation operation failed. ${error.message || 'Storage is unavailable.'}`);
    } finally {
      busy = false;
    }
  };
  const action = (label, execute) => {
    const button = noteButton(label);
    button.addEventListener('click', run(execute));
    return button;
  };

  async function previewImport(parsed, note = '') {
    const [existingAnnotations, existingRevisions] = await Promise.all([listAnnotations(), listReaderRevisions()]);
    if (signal.aborted) return;
    const annotationPlan = planAnnotationImport(parsed.annotations, existingAnnotations);
    const revisionPlan = planRevisionImport(parsed.revisions, existingRevisions);
    pending = { parsed, annotationPlan, revisionPlan };
    const count = (plan, state) => plan.filter(({ status }) => status === state).length;
    const annSummary = `新增 ${count(annotationPlan, 'new')} 条，已相同 ${count(annotationPlan, 'same')} 条，冲突 ${count(annotationPlan, 'conflict')} 条。`;
    const revSummary = parsed.revisions.length
      ? `个人改写：新增 ${count(revisionPlan, 'new')} 条，已相同 ${count(revisionPlan, 'same')} 条，冲突 ${count(revisionPlan, 'conflict')} 条。`
      : '';
    const orphans = countOrphans?.(parsed) ?? { annotations: 0, revisions: 0 };
    const orphanParts = [];
    if (orphans.annotations) orphanParts.push(`批注 ${orphans.annotations} 条`);
    if (orphans.revisions) orphanParts.push(`改写 ${orphans.revisions} 条`);
    const orphanSummary = orphanParts.length ? `待定位：${orphanParts.join('、')}（仅统计本讲及已删讲次）。` : '';
    preview.textContent = `${note}${annSummary}${revSummary}${orphanSummary}`;
    replace.hidden = !(count(annotationPlan, 'conflict') || count(revisionPlan, 'conflict'));
    review.hidden = false;
  }

  const cancelPreview = () => {
    const hadFocus = review.contains(document.activeElement);
    pending = undefined;
    review.hidden = true;
    if (hadFocus) restoreBtn.focus({ preventScroll: true });
  };

  picker.addEventListener(
    'change',
    run(async () => {
      const file = picker.files[0];
      picker.value = '';
      if (!file) return;
      cancelPreview();
      await previewImport(parseAnnotationBackup(await file.text()));
    })
  );

  function confirmImport(conflicts) {
    return run(async () => {
      const selected = pending;
      if (!selected || !(await ready()) || signal.aborted) return;
      if (!(await importReaderBackup(selected.annotationPlan, selected.revisionPlan, conflicts))) {
        await previewImport(selected.parsed, '批注刚刚有更新，已重新统计。');
        return;
      }
      const hadRevisions = selected.parsed.revisions.length > 0;
      cancelPreview();
      message(hadRevisions ? '已导入批注与个人改写' : '已导入批注');
      await refresh();
    });
  }

  add.addEventListener('click', confirmImport(false));
  replace.addEventListener('click', confirmImport(true));
  cancel.addEventListener('click', cancelPreview);

  const backup = action('备份批注', async () => {
    const [rows, revisions] = await Promise.all([listAnnotations(), listReaderRevisions()]);
    const payload = annotationBackup(rows, revisions);
    const name = revisions.length ? `${course.id}-批注与改写.json` : `${course.id}-段落批注.json`;
    download(name, JSON.stringify(payload, null, 2), 'application/json');
    message(revisions.length ? `已导出 format 2 备份（含 ${revisions.length} 条改写）` : '已导出批注备份');
  });
  const backupV1 = action('纯批注兼容备份', async () => {
    const rows = await listAnnotations();
    download(
      `${course.id}-段落批注-v1.json`,
      JSON.stringify(annotationBackup(rows, [], { pureV1: true }), null, 2),
      'application/json'
    );
    message('已导出纯批注兼容备份（format 1，不含改写）');
  });
  const markdown = action('导出批注 Markdown', async () => {
    await ZHIXU.need('noteEditor').catch(() => {});
    const label = (file, anchor) => `${file} · ${anchor.quote.replace(/\s+/g, ' ').slice(0, 80)}`;
    let rows;
    try {
      rows = await listAnnotations();
    } catch {
      rows = [];
      message('只导出了本标签页的批注草稿');
    }
    const entries = rows.map((row) => ({ label: label(row.file, row.anchor), markdown: row.markdown }));
    for (const { target, markdown } of recoveredNotes()) {
      if (
        target.type !== 'annotation' ||
        rows.some((row) => row.id === target.id && row.markdown === markdown && sameNoteTarget(row, target))
      )
        continue;
      entries.push({ label: `${label(target.file, target.anchor)}（草稿）`, markdown });
    }
    download(`${course.id}-段落批注.md`, noteMarkdownDocument(`${course.title} 段落批注`, entries), 'text/markdown');
  });
  const clear = action('清除批注', async () => {
    const rows = await listAnnotations();
    if (!rows.length) {
      message('当前没有已保存的批注');
      return;
    }
    if (
      !confirm(`清除本浏览器在此打开方式下可读取的 ${rows.length} 条已保存批注？`) ||
      !(await ready()) ||
      signal.aborted
    )
      return;
    if (!(await clearAnnotations(rows))) {
      message('批注刚刚有更新。请重新确认清除范围。');
      await refresh();
      return;
    }
    cancelPreview();
    message('已清除当前可读取的批注');
    await refresh();
  });
  const clearRevs = action('清除改写', async () => {
    const revisions = await listReaderRevisions();
    if (!revisions.length) {
      message('当前没有已保存的个人改写');
      return;
    }
    if (
      !confirm(`清除本浏览器在此打开方式下可读取的 ${revisions.length} 条个人改写？清除后恢复显示作者原文。`) ||
      !(await ready()) ||
      signal.aborted
    )
      return;
    if (!(await clearReaderRevisions(revisions))) {
      message('个人改写刚刚有更新。请重新确认清除范围。');
      await refresh();
      return;
    }
    cancelPreview();
    message('已清除当前可读取的个人改写');
    await refresh();
  });

  const restoreBtn = action('恢复批注', () => picker.click());
  const el = h(
    'details.zx-note-transfer',
    null,
    h('summary', null, '批注备份与导出'),
    h('p.zx-note-context', null, '含个人改写时自动导出为 format 2 JSON；支持恢复旧版 format 1 与 format 2 备份。'),
    h(
      'div.zx-note-tools',
      null,
      backup,
      backupV1,
      restoreBtn,
      markdown,
      action('导出本讲笔记', () => exportCollection(ZHIXU.file)),
      action('导出全部笔记', () => exportCollection()),
      clear,
      clearRevs,
      picker
    ),
    review
  );
  return { el, cancelPreview };
}
