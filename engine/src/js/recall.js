/* The shelf is a view of the course journal. It owns neither a schedule nor a separate score. */
import { h, today } from './dom.js';
import {
  protectWorking,
  recallLock,
  recallNote,
  workingForm,
  workingText,
  observation,
  unsavedWorking
} from './working-view.js';
import { panel, show, closePanel } from './dialogs.js';
import { practicePairs, recallSource, takeReportReturn } from './practice.js';
import { chooseRecall, recallState } from './recall-state.js';
import { attempts, readAttempts, saveAttempts } from './store.js';

const recallPairs = practicePairs.filter((pair) => pair.recall);
const pickText = (list, code) => (code === '-' ? '暂时不确定' : list[code.charCodeAt(0) - 97]);
function recallButton(text, action, primary = false) {
  const el = h(primary ? 'button.zx-btn.zx-btn--primary' : 'button.zx-btn', { type: 'button' }, text);
  el.onclick = action;
  return el;
}

function resultLines(label, list, selected, key) {
  const correct = selected === key;
  return h(
    'div.zx-recall-check',
    { 'data-match': String(correct) },
    h('strong', null, label + (correct ? '正确' : selected === '-' ? '未确定' : '需再想想')),
    h('div', null, '你选了「', pickText(list, selected), '」'),
    !correct && h('div', null, '应选「', pickText(list, key), '」')
  );
}

function recallReport(pair, state, note) {
  const { last, previous } = state;
  const item = pair.recall;
  const outcome = last.answer === item.answer;
  const reason = last.reason === item.reason;
  const advice =
    outcome && reason
      ? '结论和理由都对。'
      : outcome
        ? '结论选对了。看看哪条条件能支持它。'
        : reason
          ? '理由选对了。再用它推一次结论。'
          : '先看适用条件，再推结论。';
  return h(
    'div.zx-recall-report',
    null,
    h('p.zx-recall-advice', null, advice),
    resultLines('结论', item.choices, last.answer, item.answer),
    resultLines('理由', item.reasons, last.reason, item.reason),
    observation(item, last.reason),
    workingText(note),
    previous?.reason &&
      h(
        'details.zx-recall-previous',
        null,
        h('summary', null, '对照上次的选择 · ', previous.at, previous.delayed ? ' 隔日' : ' 提前试做'),
        h('p', null, '上次结论「', pickText(item.choices, previous.answer), '」'),
        h('p', null, '上次理由「', pickText(item.reasons, previous.reason), '」'),
        workingText(recallNote(pair, state.previousDay), true)
      ),
    h('p.zx-recall-explain', null, item.explanation),
    item.evidence && h('div.zx-recall-source', null, h('strong', null, '讲义原文'), h('p', null, item.evidence)),
    recallSource(pair, last),
    item.checks &&
      (note === null ? h('p', { role: 'alert' }, '推理笔记无法读取，请检查备份。') : workingForm(pair, state, note)),
    h(
      'p.zx-recall-info',
      null,
      last.at,
      state.done ? ' · 已完成隔日练习' : ' · 改天再试同一题。先来这里，再看原题和变式。'
    )
  );
}

function recallForm(pair, state, submit) {
  const item = pair.recall;
  const second = state.step === 'reason';
  const options = second ? item.reasons : item.choices;
  const group = h('fieldset', null, h('legend', null, second ? '哪条理由成立？' : '你的结论是什么？'));
  for (const [index, text] of [...options, '暂时不确定'].entries()) {
    const value = index === options.length ? '-' : String.fromCharCode(97 + index);
    group.append(
      h(
        'label',
        null,
        h('input', { type: 'radio', name: 'selection', value, autocomplete: 'off', required: true }),
        h('span', null, text)
      )
    );
  }
  const button = h('button.zx-btn.zx-btn--primary', { type: 'submit' }, second ? '核对两步' : '锁定结论，选理由');
  const status = h('div', { role: 'alert' });
  const form = h(
    'form',
    null,
    second && h('p.zx-recall-locked', null, '已锁定「', pickText(item.choices, state.last.answer), '」'),
    group,
    h(
      'p.zx-recall-info',
      null,
      second ? '提交后再看解析，关闭可稍后继续。' : '锁定后本次不能改选，第二步才会显示理由。'
    ),
    button,
    status
  );
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    const pick = new FormData(form).get('selection');
    const commit = () => {
      if (!form.closest('dialog')?.open) return false;
      const journal = readAttempts();
      return chooseRecall(pair, journal, today(), state.stamp, pick) && saveAttempts(journal);
    };
    let saved;
    try {
      saved = await recallLock(commit);
    } catch {
      saved = false;
    }
    if (!form.isConnected) return;
    if (saved) submit();
    else {
      status.textContent = '未保存。请检查存储空间，或关闭后重新打开以同步记录。';
      button.disabled = false;
      status.scrollIntoView({ block: 'nearest' });
    }
  };
  return form;
}

export function recallShelf() {
  const el = h('section.zx-recall-shelf', { id: 'zx-recall', 'aria-label': '隔日练习', hidden: true });
  const title = h('strong');
  const subtitle = h('p');
  const actions = h('div');
  el.append(title, subtitle, actions);
  let active, modal, body, stamp, returnTo;

  function open(pair, opener) {
    returnTo = opener;
    active = pair;
    body = h('div.zx-dialog-body');
    modal = panel('zx-dialog.zx-recall', '隔日练习', body);
    modal.setAttribute('aria-label', '隔日练习');
    const current = modal;
    protectWorking(current);
    current.onclose = () => {
      current.remove();
      if (modal !== current) return;
      active = modal = body = stamp = null;
      if (el.isConnected && !returnTo?.isConnected) actions.querySelector('button')?.focus({ preventScroll: true });
    };
    show(modal, () => refresh(attempts(), true));
  }
  function refresh(history, fromHere = false) {
    const day = today();
    const rows = recallPairs.flatMap((pair) => {
      const state = recallState(pair, history, day);
      return state ? [{ pair, ...state }] : [];
    });
    const resume = rows.filter((x) => x.step === 'reason');
    const due = rows.filter((x) => x.step === 'answer' && x.mode);
    const early = rows.filter((x) => x.step === 'answer' && !x.mode);
    const reports = rows.filter((x) => x.step === 'report');
    const waiting = reports.filter((x) => !x.done).length;
    const queue = [...resume, ...due, ...early];
    const next = queue[0];
    el.hidden = !rows.length;
    title.textContent = resume.length
      ? '继续选理由'
      : due.length
        ? '隔日练习 · ' + due.length + ' 题待做'
        : waiting || early.length
          ? '隔日练习 · 明天再来'
          : '隔日练习 · 两步都答对了';
    subtitle.textContent = resume.length
      ? '结论已锁定，接着完成第二步。'
      : due.length
        ? '先想清依据，再选结论和理由。做过的题会标为重做。'
        : early.length
          ? '今天做过相关小测或看过帮助。提前试做会看到题目，隔天可重做。'
          : waiting
            ? '先来这里重做，再看原题和变式。'
            : '可以回看自己的选择和解析。';
    const buttons = [];
    function launch(entry, text, primary) {
      const button = recallButton(text, () => open(entry.pair, button), primary);
      buttons.push(button);
    }
    if (next)
      launch(
        next,
        resume.length ? '继续作答' : due.length ? '开始练习' : '提前试做',
        Boolean(due.length || resume.length)
      );
    if (reports.length) launch(reports[0], '查看记录（' + reports.length + '）');
    actions.replaceChildren(...buttons);
    if (!modal?.open) return;
    const row = rows.find((x) => x.pair === active);
    if (!row || (!fromHere && stamp !== row.stamp)) {
      if (unsavedWorking(body)) {
        const field = body.querySelector('textarea');
        const alert = h('p', { role: 'alert' }, '日期或作答记录已变化。请复制未保存的文字，关闭后从目录重新进入。');
        field.readOnly = true;
        body.replaceChildren(alert, h('div.zx-working', null, field));
        field.focus();
        field.select();
        return;
      }
      active = null;
      body.replaceChildren(h('p', { role: 'alert' }, '日期或作答记录已变化。请关闭后从目录重新进入。'));
      return;
    }
    if (!fromHere) return;
    stamp = row.stamp;
    const report = row.step === 'report';
    const mode = row.mode ? '隔日' : '提前试做';
    const note = recallNote(active, row.writtenOn);
    const derive = row.step === 'answer' && active.recall.checks && note === undefined;
    const stage = derive ? '独立推理' : report ? '核对两步' : row.step === 'reason' ? '2 / 2　选理由' : '1 / 2　选结论';
    const heading = h('h3', { tabindex: '-1' }, mode, ' · ', stage, row.step === 'answer' && row.last && ' · 重做');
    body.replaceChildren(
      heading,
      h('p.zx-recall-question', null, active.recall.prompt),
      ...(!report && note === null ? [h('p', { role: 'alert' }, '推理笔记无法读取，仍可选择作答。')] : []),
      ...(!report && note?.before ? [workingText(note)] : []),
      report
        ? recallReport(active, row, note)
        : derive
          ? workingForm(active, row, note, () => refresh(attempts(), true))
          : recallForm(active, row, () => refresh(attempts(), true))
    );
    if (report) {
      const index = reports.findIndex((x) => x.pair === active);
      const go = (item) => {
        if (unsavedWorking(body) && !confirm('还有未保存的推理，仍要离开吗？')) return;
        active = item.pair;
        refresh(attempts(), true);
      };
      body.append(
        h(
          'div.zx-recall-actions',
          null,
          index > 0 && recallButton('上一条', () => go(reports[index - 1])),
          index + 1 < reports.length && recallButton('下一条', () => go(reports[index + 1])),
          next &&
            recallButton(
              next.step === 'reason' ? '继续选理由' : next.mode ? '下一题' : '提前试做下一题',
              () => go(next),
              next.mode
            ),
          !next && recallButton('回到目录', () => closePanel(modal))
        )
      );
    }
    body.scrollTop = 0;
    heading.focus({ preventScroll: true });
  }
  function resume() {
    const back = takeReportReturn();
    if (!back) return;
    const pair = recallPairs.find((p) => p.recall.grade === back.report);
    const state = pair && recallState(pair, attempts(), today());
    if (state?.step === 'report' && state.last.at === back.at) open(pair);
  }
  return { el, refresh, resume };
}
