import { dropNoteDraft, keepNoteDraft, recoverNote, sameNoteTarget } from './note-drafts.js';

/** One editor, with its save operations bound to the immutable target they started on. */
export function createNoteSave(onStatus, onSaved) {
  let state;
  let timer;
  let paused = false;
  const dirty = (note = state) =>
    Boolean(
      note &&
      (note.blocked ||
        note.targetChanged ||
        note.markdown !== note.baseline ||
        (note.saving !== undefined && note.saving !== note.markdown))
    );

  function select(key, target, { base, markdown }, commit, discard = false) {
    clearTimeout(timer);
    if (discard) dropNoteDraft(key);
    const recovered = recoverNote(key);
    const targetChanged = Boolean(recovered && !sameNoteTarget(recovered.target, target));
    const draft = targetChanged || recovered?.blocked || recovered?.markdown !== markdown ? recovered : undefined;
    if (recovered && !draft) dropNoteDraft(key);
    const blocked = Boolean(draft?.blocked);
    paused = blocked;
    state = {
      key,
      target: draft?.target ?? target,
      targetChanged,
      base: draft ? draft.base : base,
      baseline: markdown,
      markdown: draft?.markdown ?? markdown,
      blocked,
      commit
    };
    onStatus(blocked ? 'paused' : dirty() ? (targetChanged || draft.base !== base ? 'conflict' : 'draft') : '');
    return state.markdown;
  }

  function save({ force = false, commit } = {}) {
    clearTimeout(timer);
    if (state?.blocked) return false;
    if (state?.pending) return state.pending;
    if (!force && !dirty()) return true;
    const note = state;
    if (!note) return false;
    const markdown = note.markdown;

    function finish(outcome) {
      const { status, base } = outcome;
      note.pending = undefined;
      note.saving = undefined;
      if (status === 'saved') {
        note.base = base;
        note.baseline = markdown;
        note.targetChanged = false;
        if (dirty(note)) keepNoteDraft(note);
        else dropNoteDraft(note.key);
        onSaved?.(note.target, outcome, note);
      } else if (dirty(note)) {
        keepNoteDraft(note);
      } else {
        dropNoteDraft(note.key);
      }
      if (note === state) {
        onStatus(note.blocked ? 'paused' : dirty(note) && status === 'saved' ? 'draft' : status);
        if (status === 'saved' && dirty(note) && !paused && !note.blocked) schedule();
      }
      return status === 'saved';
    }

    const run = commit ?? note.commit;
    let result;
    try {
      result = run(note.target, note.base, markdown);
    } catch {
      return finish({ status: 'unavailable' });
    }
    if (typeof result.then !== 'function') return finish(result);
    note.saving = markdown;
    note.pending = result.then(finish, () => finish({ status: 'unavailable' }));
    return note.pending;
  }

  function schedule() {
    clearTimeout(timer);
    if (state?.blocked) return;
    paused = false;
    if (dirty() && state.target.type !== 'revision') timer = setTimeout(save, 160);
  }

  function edit(markdown, composing) {
    if (state.blocked) {
      hold(markdown);
      return;
    }
    state.markdown = markdown;
    clearTimeout(timer);
    onStatus(dirty() ? 'draft' : '');
    if (!dirty()) {
      dropNoteDraft(state.key);
    } else if (!composing) {
      schedule();
    }
  }

  /** 序列化来源失配时暂停自动保存：保留当前现稿供继续编辑/切源码/导出，不覆盖已存记录。 */
  function hold(markdown) {
    if (!state) return;
    state.markdown = markdown;
    state.blocked = true;
    clearTimeout(timer);
    paused = true;
    keepNoteDraft(state);
    onStatus('paused');
  }

  /** 用户在 Markdown 源码中核对并显式确认后解除暂停标记，不改写现稿内容。 */
  function confirm() {
    if (!state?.blocked) return;
    state.blocked = false;
    paused = false;
    if (dirty()) keepNoteDraft(state);
    else dropNoteDraft(state.key);
    onStatus(dirty() ? (state.targetChanged ? 'conflict' : 'draft') : '');
  }

  function pause() {
    clearTimeout(timer);
    paused = true;
  }

  function remember() {
    return !dirty() || keepNoteDraft(state);
  }

  function reset() {
    pause();
    state = undefined;
    onStatus('');
  }

  return { select, save, edit, hold, confirm, schedule, pause, remember, reset, dirty, get: () => state };
}
