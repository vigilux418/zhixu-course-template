import { h } from './dom.js';
import { deleteAnnotation, saveAnnotation } from './annotation-store.js';
import { noteButton } from './note-composer.js';
import { dropNoteDraft } from './note-drafts.js';

export function createAnnotationControls(ctx, { current, open, jump, replace, back, info }) {
  const locationLabel = h('p.zx-note-context');
  const locate = noteButton('跳到原文');
  const rebind = noteButton('重新定位');
  const remove = noteButton('删除这条');
  const list = noteButton('返回批注列表');
  const candidates = ctx.groups.flatMap((section) => [section, ...section.items]);
  const choose = h(
    'select',
    { 'aria-label': '重新定位到' },
    h('option', { value: '' }, '选择新的位置'),
    candidates.map(({ anchor }, index) =>
      h('option', { value: index }, `${anchor.kind === 'section' ? '小节' : '段落'} · ${anchor.quote.slice(0, 64)}`)
    )
  );
  const bind = noteButton('绑定到此处', { disabled: true });
  const form = h('div.zx-note-targets', { hidden: true }, choose, bind);
  const el = h(
    'div.zx-note-editor-actions',
    { hidden: true },
    locationLabel,
    h('div.zx-note-tools', null, list, locate, rebind, remove),
    form
  );

  let position;
  list.addEventListener('click', () => back(position));
  locate.addEventListener('click', () => jump(position));
  rebind.addEventListener('click', () => {
    choose.value = '';
    bind.disabled = true;
    form.hidden = !form.hidden;
    if (!form.hidden) choose.focus();
  });
  choose.addEventListener('change', () => {
    bind.disabled = choose.value === '';
  });
  bind.addEventListener('click', () => {
    const match = candidates[Number(choose.value)];
    if (!match || choose.value === '') return;
    void replace(async () => {
      const note = current();
      const next = { ...note.target, file: ctx.file, anchor: match.anchor };
      try {
        const result = note.base
          ? await saveAnnotation(next, note.base, note.markdown)
          : { status: 'saved', base: null };
        if (ctx.signal.aborted || current() !== note) return;
        if (result.status !== 'saved') {
          info('批注已在别处变动，请重新打开后再定位');
          return;
        }
        open({ ...next, markdown: note.markdown, rev: result.base }, match, { discard: true, fresh: false });
        info(result.base ? '已重新定位' : '已选择新的批注位置');
        void ctx.refresh();
      } catch {
        info('浏览器无法保存新的批注位置');
      }
    });
  });
  remove.addEventListener('click', () => {
    if (!confirm('删除这条批注？')) return;
    void replace(async () => {
      const note = current();
      try {
        if (note.base && !(await deleteAnnotation(note.target.id, note.base))) {
          info('批注已在别处变动，请重新打开后再删除');
          return;
        }
        dropNoteDraft(note.key);
        if (!ctx.signal.aborted) {
          // The operation already settled the edit. Returning directly avoids a second guard.
          back(position, true);
          info('已删除批注');
        }
      } catch {
        info('浏览器无法删除批注');
      }
    });
  });

  return {
    el,
    target(row, match) {
      position = match;
      form.hidden = true;
      locationLabel.textContent = match ? match.anchor.quote : `待重新定位 · ${row.file} · ${row.anchor.quote}`;
      locate.hidden = !match;
      rebind.disabled = !candidates.length;
    }
  };
}
