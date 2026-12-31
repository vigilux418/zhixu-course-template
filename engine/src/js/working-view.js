/* Only the author-selected items start with a blank page. A personal explanation is
   committed before any alternatives and can be compared with a later revision. */
import { download, h, today } from './dom.js';
import { panel, show, guardPanel } from './dialogs.js';
import { course } from './course.js';
import { readAttempts } from './store.js';
import { recallState } from './recall-state.js';
import { readStudy, saveStudy } from './study-data.js';
import { personalMarkdown, workingOn, writeWorking, workingMarkdown, WORKING_LIMIT, reasonCheck } from './reasoning.js';

export function recallLock(action) {
  return navigator.locks ? navigator.locks.request('zhixu:recall:' + course.id, action) : action();
}

export function recallNote(pair, day) {
  if (!pair.recall.checks || !day) return;
  try {
    return workingOn(readStudy(), pair.recall.grade, day);
  } catch {
    return null;
  }
}

export function workingText(note, history = false) {
  if (!note) return;
  const block = (label, text) =>
    text && h('div.zx-working-text', null, h('strong', null, label, ' · ', note.day), h('p', { dir: 'auto' }, text));
  const first = block('我的推理', note.before);
  return history ? [first, block('核对后的想法', note.after)] : first;
}

export function observation(item, pick) {
  const check = reasonCheck(item, pick);
  if (!check) return;
  return h(
    'div.zx-observation',
    null,
    h('strong', null, pick === '-' ? '从这一步试起' : pick === item.reason ? '再验一遍' : '这条理由经得住检验吗？'),
    h('p', null, check)
  );
}

export function unsavedWorking(container) {
  const field = container?.querySelector('.zx-working textarea');
  return field && field.value !== field.defaultValue;
}

export function workingForm(pair, state, note, advance) {
  const { grade } = pair.recall;
  const revise = state.step === 'report';
  const field = h('textarea', {
    id: 'zx-own-words',
    dir: 'auto',
    rows: revise ? 3 : 5,

    autocomplete: 'off',
    'aria-describedby': 'zx-working-info',
    spellcheck: 'false',
    placeholder: revise ? '哪一步可以保留？哪一步需要改？' : '我认为……因为……可以用这个例子检验……'
  });
  field.defaultValue = note?.after ?? '';
  const info = h(
    'p.zx-recall-info',
    { id: 'zx-working-info' },
    revise
      ? '可在设置的“推理笔记”中回看。补充不计分。'
      : '可以跳过。推理只存本机，随备份导出，不发送、不计分。每题保留最近四次，含跳过。'
  );
  const save = h('button.zx-btn.zx-btn--primary', { type: 'submit' }, revise ? '保存补充' : '保存推理，看选项');
  const secondary = h('button.zx-btn', { type: 'button' }, revise ? '导出 Markdown' : '直接看选项');
  const status = h('div', { role: 'status' });
  const actions = h('div.zx-recall-actions', null, save, secondary);
  const form = h(
    'form.zx-working',
    null,
    h('label', { for: 'zx-own-words' }, revise ? '核对后的想法' : '先写下你的结论和依据'),
    field,
    info,
    actions,
    status
  );
  let baseline = note;
  function changed() {
    const tooLong = field.value.length > WORKING_LIMIT;
    save.disabled = tooLong || (revise ? !unsavedWorking(form) : !field.value.trim());
    if (!revise) secondary.disabled = Boolean(field.value.trim());
    status.textContent = tooLong ? '超过 1,200 个字符。请缩短后再保存，部分符号占两个字符。' : '';
  }
  field.oninput = changed;
  changed();

  async function commit(skip) {
    if (field.readOnly || (skip ? secondary.disabled : save.disabled)) return;
    const text = skip ? '' : field.value;
    save.disabled = secondary.disabled = field.readOnly = true;
    let saved;
    try {
      saved = await recallLock(() => {
        if (!form.closest('dialog')?.open || recallState(pair, readAttempts(), today())?.stamp !== state.stamp)
          return false;
        const book = readStudy();
        if (!writeWorking(book, grade, state.writtenOn, baseline, text, revise) || !saveStudy(book)) return false;
        baseline = workingOn(book, grade, state.writtenOn);
        return true;
      });
    } catch {
      saved = false;
    }
    if (!form.isConnected) return;
    if (saved && !revise) return advance();
    field.readOnly = secondary.disabled = false;
    if (saved) field.defaultValue = text;
    changed();
    status.textContent = saved ? '已经保存。' : '未保存。请先保留文字，检查存储空间或重新打开以同步记录。';
    status.scrollIntoView({ block: 'nearest' });
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    if (!save.disabled) void commit(false);
  };
  secondary.onclick = () => {
    if (!revise) return void commit(true);
    const snapshot = { ...baseline, day: state.writtenOn, after: field.value };
    // Never export a local absolute path or a companion's private URL.
    const filename =
      ZHIXU.packed && location.protocol === 'file:'
        ? location.pathname.split('/').at(-1).replaceAll('(', '%28').replaceAll(')', '%29')
        : '';
    download(
      'zhixu-' + grade + '-' + state.writtenOn + '.md',
      workingMarkdown(pair, state.last, snapshot, filename),
      'text/markdown'
    );
    status.textContent = '已导出这道题的个人记录，含当前补充。';
  };
  return form;
}

/* Packed history can change the lesson without unloading the document. A cancelled
   traversal leaves the original dialog and all unsaved text in place. */
export function protectWorking(modal) {
  const controller = new AbortController();
  const { signal } = controller;
  const dirty = () => modal.open && unsavedWorking(modal);
  const leave = () => !dirty() || confirm('还有未保存的推理，仍要离开吗？');
  guardPanel(modal, (close) => {
    if (leave()) close();
  });
  modal.addEventListener('close', () => controller.abort(), { once: true });
  addEventListener(
    'beforeunload',
    (event) => {
      if (!dirty()) return;
      event.preventDefault();
      event.returnValue = true;
    },
    { signal }
  );
  modal.addEventListener(
    'click',
    (event) => {
      if (!event.target.closest('a') || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      if (!leave()) {
        event.preventDefault();
        event.stopPropagation();
      } else if (dirty()) modal.close();
    },
    true
  );

  if (!ZHIXU.packed) return;
  const original = history.state;
  const entry = window.navigation?.currentEntry;
  const guard = () => {
    if (history.state?.zxEntry === original?.zxEntry || leave()) return true;
    const jump = entry && entry.index - navigation.currentEntry.index;
    if (jump) history.go(jump);
    else history.pushState(original, '', location.href.split('#')[0]);
    return false;
  };
  ZHIXU.allowTraversal = guard;
  signal.addEventListener('abort', () => {
    if (ZHIXU.allowTraversal === guard) ZHIXU.allowTraversal = null;
  });
}

/* Retained personal notes remain available across dates and prompt revisions.
   Only the learner's own text and a matching prompt belong in this view. */
export function showWorkingNotes(pairs) {
  const body = h('div.zx-dialog-body');
  const modal = panel('zx-dialog.zx-recall.zx-workings', '推理笔记', body);
  modal.setAttribute('aria-label', '推理笔记');
  modal.onclose = () => modal.remove();
  const prompts = new Map(pairs.filter((p) => p.recall).map((p) => [p.recall.grade, p.recall.prompt]));
  try {
    const notes =
      readStudy()
        .workings?.filter((n) => n.before || n.after)
        .reverse() || [];
    body.append(
      h(
        'p.zx-recall-info',
        null,
        notes.length
          ? '按最近保存的顺序排列。日期是开始推理的那天。重做前回看可能提示答案。'
          : '在隔日练习里保存推理或补充后，就能在这里回看。'
      )
    );
    for (const note of notes) {
      const prompt = prompts.get(note.grade);
      const save = h('button.zx-btn', { type: 'button' }, '导出这条笔记');
      save.onclick = () =>
        download('zhixu-note-' + note.grade + '-' + note.day + '.md', personalMarkdown(note, prompt), 'text/markdown');
      body.append(
        h(
          'details.zx-recall-previous',
          null,
          h(
            'summary',
            null,
            note.day,
            ' · ',
            prompt
              ? [...prompt].slice(0, 26).join('') + ([...prompt].length > 26 ? '…' : '')
              : '旧版练习 · ' + note.grade
          ),
          prompt && h('p.zx-recall-question', null, prompt),
          workingText(note, true),
          save
        )
      );
    }
  } catch {
    body.replaceChildren(h('p', { role: 'alert' }, '推理笔记无法读取，请检查备份。'));
  }
  show(modal);
}
