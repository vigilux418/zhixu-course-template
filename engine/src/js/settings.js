import {
  annotationBackup,
  listAnnotations,
  listReaderRevisions,
  parseAnnotationBackup,
  planAnnotationImport,
  planRevisionImport,
  importReaderBackup
} from './annotation-store.js';
import { emptyQuestion, isStudy, readStudy, saveStudy } from './study-data.js';
/* Reader preferences, keyboard shortcuts and local backup management. */

import { $, download, h, root, today } from './dom.js';
import { showWorkingNotes } from './working-view.js';
import { practicePairs } from './practice.js';
import { validRecallBackup } from './recall-state.js';
import { course } from './course.js';
import { panel, show } from './dialogs.js';
import { rebuild } from './boot.js';
import { filled, isRecord, isAttempts } from './record-shape.js';
import { readAttempts, saveAttempts, readCourseRecord, saveRecord, setPref, setPrefs } from './store.js';
import { beforeNoteRecordChange } from './notebook.js';

const CHOICES = [
  {
    name: 'theme',
    legend: '主题',
    options: [
      ['auto', '跟随系统'],
      ['light', '浅色'],
      ['sepia', '纸张'],
      ['dark', '深色']
    ]
  },
  {
    name: 'font',
    legend: '正文字体',
    options: [
      ['serif', '宋体'],
      ['sans', '黑体']
    ]
  },
  {
    name: 'leading',
    legend: '行距',
    options: [
      ['compact', '紧凑'],
      ['normal', '标准'],
      ['relaxed', '宽松']
    ]
  },
  {
    name: 'measure',
    legend: '栏宽上限',
    options: [
      ['narrow', '窄'],
      ['normal', '标准'],
      ['wide', '宽']
    ]
  }
];

const COMMAND_KEY = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

const SHORTCUTS = [
  ['/', `搜索（也可以按 ${COMMAND_KEY} K）`],
  ['[', '上一讲'],
  [']', '下一讲'],
  ['n', '本讲笔记'],
  ['f', '进入或退出专注阅读'],
  ['q', '研读与提问'],
  ['?', '工具'],
  ['Esc', '分层关闭浮层（先关内层菜单再关面板）']
];

const EDITOR_SHORTCUTS = [
  [`${COMMAND_KEY} B / I`, '加粗 / 斜体'],
  ['Alt+Shift+5', '删除线'],
  [`${COMMAND_KEY} K`, '插入链接（支持网页、邮箱与 #锚点 内链）'],
  [`${COMMAND_KEY}+Alt+0–6`, '正文 / 1–6 级标题（浏览器可能占用 Ctrl+数字）'],
  [`${COMMAND_KEY}+Shift+Q`, '引用'],
  [`${COMMAND_KEY}+Shift+[ / ]`, '有序 / 无序列表'],
  [COMMAND_KEY + '+Shift+`', '行内代码'],
  [`${COMMAND_KEY}+Alt+P`, '预览 / 返回编辑'],
  [`${COMMAND_KEY} = / -`, '提升 / 降低标题级别（同 Typora）'],
  ['Alt+Shift+M', '行内公式'],
  ['Alt+Shift+T', `插入表格（避免浏览器占用 ${COMMAND_KEY} T）`],
  [`${COMMAND_KEY}+Shift+K / M`, '代码块 / 公式块'],
  [`${COMMAND_KEY}+Shift+H`, '分隔线'],
  [`${COMMAND_KEY} \\`, '清除行内格式'],
  [`${COMMAND_KEY} /`, '切换即时排版与 Markdown 源码'],
  [`${COMMAND_KEY} S`, '保存笔记 / 应用改写']
];

const THEME_COLORS = [
  '--paper',
  '--wash',
  '--raise',
  '--rule',
  '--rule-strong',
  '--ink',
  '--text',
  '--muted',
  '--accent',
  '--accent-strong',
  '--accent-wash',
  '--on-accent',
  '--mark',
  '--mark-wash',
  '--mark-ink',
  '--lit',
  '--good',
  '--good-wash',
  '--bad',
  '--bad-wash',
  '--seal',
  '--shade',
  '--veil',
  '--code-comment',
  '--code-keyword',
  '--code-string',
  '--code-number',
  '--code-title',
  '--code-type',
  '--code-attr'
];
for (const name of THEME_COLORS) {
  CSS.registerProperty({ name, syntax: '<color>', inherits: true, initialValue: 'transparent' });
}

/* Animate registered theme properties only during reader-initiated changes. */
function restyle(change) {
  root.style.transition = THEME_COLORS.map((name) => `${name} var(--dur-2) var(--ease)`).join(', ');
  change();
  void getComputedStyle(root).color;

  Promise.allSettled(root.getAnimations().map((animation) => animation.finished)).then(() => {
    if (root.getAnimations().length === 0) root.style.transition = '';
  });
}

function appearance() {
  const inputs = [];
  const warning = h('p.zx-pref-warning', { role: 'alert' });
  const widthHint = h('span');
  const reset = h('button.zx-reset-type', { type: 'button' }, '恢复默认外观');
  reset.onclick = () => restyle(() => choose(ZHIXU.appearanceDefaults));
  const choose = (changes) => {
    setPrefs(changes);
    const saved = ZHIXU.prefs();
    warning.textContent = Object.entries(changes).every(([key, value]) => saved[key] === value)
      ? ''
      : '浏览器未能保存偏好。请检查本地存储权限。';
    sync(saved);
  };
  const [theme, font, leading, measure] = CHOICES.map(({ name, legend, options }) => {
    const buttons = options.map(([value, label]) => {
      const input = h('input', { type: 'radio', name: `zx-${name}`, value });
      inputs.push({ name, input });
      input.addEventListener('change', () => {
        if (name === 'theme') restyle(() => choose({ [name]: value }));
        else choose({ [name]: value });
      });
      const swatch = name === 'theme' && h('span.zx-swatch', { 'aria-hidden': 'true', 'data-tone': value });
      return h('label', null, input, swatch, label);
    });
    return h('fieldset.zx-field', { 'data-pref': name }, h('legend', null, legend), h('div.zx-seg', null, buttons));
  });
  const size = h('input', {
    type: 'range',
    min: '15',
    max: '21',
    step: '1',
    'aria-label': '正文字号'
  });
  const sizeLabel = h('output');
  size.addEventListener('input', () => choose({ size: Number(size.value) }));

  function updateWidth() {
    const limit = Number(getComputedStyle(root).getPropertyValue('--line-limit'));
    const actual = $('main > .zx-head')?.clientWidth;
    const fitted = Math.floor(actual / Number(size.value));
    widthHint.textContent =
      `栏宽上限约 ${limit} 字` + (fitted && fitted < limit ? `，当前约 ${fitted} 字` : '，窄屏自动缩短');
  }
  addEventListener('resize', () => {
    if (widthHint.checkVisibility()) updateWidth();
  });
  function sync(prefs = ZHIXU.prefs()) {
    for (const { name, input } of inputs) input.checked = prefs[name] === input.value;
    size.value = String(prefs.size);
    sizeLabel.textContent = `${size.value} px`;
    updateWidth();
  }
  sync();
  addEventListener('storage', (event) => {
    if (event.key === 'zhixu:prefs') sync();
  });
  return {
    updateWidth,
    el: h(
      'div.zx-appearance',
      null,
      theme,
      font,
      h('fieldset.zx-field', null, h('legend', null, '正文字号'), h('div.zx-size', null, size, sizeLabel)),
      leading,
      measure,
      h(
        'div.zx-specimen',
        { role: 'group', 'aria-label': '字体与行距预览' },
        '先观察一个例子，再试着解释它。',
        h('br'),
        h('span', { lang: 'en' }, 'What makes this work?')
      ),
      h('div.zx-type-foot', null, widthHint, reset),
      warning
    )
  };
}

function shortcuts(label, bindings) {
  const entries = bindings.map(([key, text]) => [h('dt', null, h('kbd', null, key)), h('dd', null, text)]);
  return h('fieldset.zx-field', null, h('legend', null, label), h('dl.zx-keys', null, entries));
}

export function setupSettings() {
  const status = h('p.zx-status', { role: 'status' });
  const picker = h('input', { type: 'file', accept: 'application/json', hidden: true });
  let busy = false;
  async function runTransfer(job) {
    if (busy) return;
    busy = true;
    try {
      status.textContent = await job();
    } catch {
      status.textContent =
        '操作未完成。请检查备份格式和存储空间。若本机数据损坏，请在全新的浏览器用户配置中导入完整备份。';
    } finally {
      busy = false;
      picker.value = '';
    }
  }
  picker.addEventListener('change', () => {
    if (picker.files[0]) void runTransfer(async () => restore(await picker.files[0].text()));
  });
  const action = (label, onClick) => {
    const button = h('button.zx-btn', { type: 'button' }, label);
    button.addEventListener('click', onClick);
    return button;
  };

  const data = h(
    'fieldset.zx-field.zx-private',
    null,
    h('legend', null, '学习记录与私人资料'),
    h(
      'div.zx-actions',
      null,
      action('导出备份', () => runTransfer(backup)),
      action('从备份恢复', () => picker.click()),
      action('推理笔记', () => showWorkingNotes(practicePairs)),
      picker,
      status
    ),
    h('p.zx-study-note', null, '备份含本课进度、小测、推理笔记、讲次笔记、批注、个人改写和研读卡。请私密保存。'),
    h(
      'details.zx-record-options',
      null,
      h('summary', null, '管理学习记录'),
      action('清除学习记录', () => runTransfer(clear))
    )
  );
  const look = appearance();
  const single = h('input', { type: 'checkbox' });
  const message = h('p.zx-pref-warning', { role: 'alert' });
  single.onchange = () => {
    const requested = single.checked;
    setPref('singleKeys', requested);
    single.checked = root.dataset.keys !== 'off';
    message.textContent = single.checked === requested ? '' : '浏览器未能保存偏好。';
  };
  addEventListener('storage', (event) => {
    if (event.key === 'zhixu:prefs') single.checked = root.dataset.keys !== 'off';
  });
  const keys = h(
    'div.zx-shortcut-page',
    null,
    h('label', null, single, '启用单键快捷键'),
    h('p', null, `关闭后仍可用 ${COMMAND_KEY} K 搜索，用 Esc 退出。`),
    message,
    shortcuts('阅读快捷键', SHORTCUTS),
    shortcuts('笔记编辑器快捷键（即时排版支持输入 / 唤出快速插入）', EDITOR_SHORTCUTS)
  );
  const panels = [look.el, data, keys].map((part, i) =>
    h(
      'div',
      {
        role: 'tabpanel',
        id: 'zx-prefs-' + i,
        'aria-labelledby': 'zx-pref-tab-' + i,
        hidden: true
      },
      part
    )
  );
  const body = h('div.zx-dialog-body', null, panels);
  const tabs = ['阅读外观', '学习资料', '快捷键'].map((label, i) => {
    const button = action(label, () => activate(i));
    button.id = 'zx-pref-tab-' + i;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', panels[i].id);
    button.onkeydown = (event) => {
      const index = { ArrowLeft: (i + 2) % 3, ArrowRight: (i + 1) % 3, Home: 0, End: 2 }[event.key];
      if (!Number.isInteger(index) || event.ctrlKey || event.altKey || event.metaKey) return;
      event.preventDefault();
      activate(index);
    };
    return button;
  });
  const el = panel(
    'zx-dialog.zx-settings',
    '外观与设置',
    h('div.zx-settings-nav', { role: 'tablist', 'aria-label': '设置分组' }, tabs),
    body
  );
  function activate(index) {
    tabs.forEach((button, i) => {
      panels[i].hidden = i !== index;
      button.tabIndex = i === index ? 0 : -1;
      button.setAttribute('aria-selected', String(i === index));
    });
    body.scrollTop = 0;
    tabs[index].focus({ preventScroll: true });
    if (index === 0) look.updateWidth();
    if (index === 2) single.checked = root.dataset.keys !== 'off';
  }
  return (target) => show(el, () => activate(target === 'data' ? 1 : target === 'keys' ? 2 : 0));
}

const FORMAT = 2;

function learningSnapshot() {
  return { record: readCourseRecord(), attempts: readAttempts(), study: readStudy() };
}

async function backup() {
  if (!(await beforeNoteRecordChange())) return '请先处理未保存的笔记。';
  const [rows, revisions] = await Promise.all([listAnnotations(), listReaderRevisions()]);
  const payload = {
    app: 'zhixu',
    format: FORMAT,
    course: course.id,
    exported: today(),
    ...learningSnapshot(),
    reader: annotationBackup(rows, revisions)
  };
  download(course.id + '-学习记录-' + today() + '.json', JSON.stringify(payload, null, 2), 'application/json');
  return (
    '已生成完整备份，含 ' +
    rows.length +
    ' 条批注、' +
    revisions.length +
    ' 条改写、' +
    payload.study.cards.length +
    ' 张研读卡。'
  );
}

function summarize(data) {
  const count = (items) => Object.values(items).reduce((n, row) => n + Object.keys(row).length, 0);
  return (
    '已读 ' +
    Object.keys(data.record.done).length +
    ' 讲、讲次笔记 ' +
    Object.keys(data.record.notes).length +
    ' 条、作答历史 ' +
    count(data.attempts) +
    ' 题、旧版记录 ' +
    count(data.record.quiz) +
    ' 题、复习卡 ' +
    data.study.cards.length +
    ' 张、推理笔记 ' +
    (data.study.workings || []).filter((note) => note.before || note.after).length +
    ' 条'
  );
}

/* Local and IndexedDB records cannot share a transaction. Compensate failed writes without reverting newer changes. */
async function applyLearning(previous, next, plan) {
  const operations = [
    [readCourseRecord, saveRecord, 'record'],
    [readAttempts, saveAttempts, 'attempts'],
    [readStudy, saveStudy, 'study']
  ];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (!same(previous, learningSnapshot())) return '记录刚刚发生变化，请重新操作。';
  const applied = [];
  try {
    for (const [read, write, key] of operations) {
      if (same(previous[key], next[key])) continue;
      if (!write(next[key])) throw new Error('Cannot persist learning data');
      applied.push(() => same(read(), next[key]) && write(previous[key]));
    }
    if (plan && !(await importReaderBackup(plan.annotations, plan.revisions, false)))
      throw new Error('Concurrent reader update');
  } catch {
    const undone = applied.reverse().map((undo) => undo());
    return undone.includes(false)
      ? '并发更新或存储空间不足，未能完整回滚。请保留备份并核对现有数据。'
      : '未完成写入，已撤回本次学习记录变更。请检查存储空间并重试。';
  }
  rebuild();
  return '已更新，正在刷新。';
}

async function restore(text) {
  const payload = JSON.parse(text);
  if (payload?.app !== 'zhixu' || typeof payload.exported !== 'string' || ![1, FORMAT].includes(payload.format))
    return '不支持的备份格式。';
  if (payload.course !== course.id) return '这份备份属于另一门课。';
  if (!isRecord(payload.record) || !Object.hasOwn(payload.record, 'quiz') || !Object.hasOwn(payload.record, 'notes'))
    return '学习记录不完整，没有恢复。';
  let plan;
  let note = '旧版备份仅替换原有进度、小测旧记录和讲次笔记。新版作答、研读和批注保持不变。';
  if (payload.format === FORMAT) {
    if (
      !Object.keys(filled(null)).every((k) => Object.hasOwn(payload.record, k)) ||
      !isAttempts(payload.attempts) ||
      !validRecallBackup(payload.attempts, practicePairs) ||
      !isStudy(payload.study)
    )
      return '作答或研读记录无效。';
    const parsed = parseAnnotationBackup(JSON.stringify(payload.reader));
    const [rows, revisions] = await Promise.all([listAnnotations(), listReaderRevisions()]);
    plan = {
      annotations: planAnnotationImport(parsed.annotations, rows),
      revisions: planRevisionImport(parsed.revisions, revisions)
    };
    const items = [...plan.annotations, ...plan.revisions];
    note =
      '批注和个人改写仅合并新增 ' +
      items.filter((i) => i.status === 'new').length +
      ' 条，保留本机冲突项 ' +
      items.filter((i) => i.status === 'conflict').length +
      ' 条。';
  }
  if (!(await beforeNoteRecordChange())) return '请先处理未保存的笔记。';
  const previous = learningSnapshot();
  const next = {
    record: filled(payload.record),
    attempts: plan ? payload.attempts : previous.attempts,
    study: plan ? payload.study : previous.study
  };
  if (
    !confirm(
      '将用 ' +
        payload.exported +
        ' 的备份替换本课学习记录。包括研读草稿在内的未备份更改可能丢失。\n恢复后：' +
        summarize(next) +
        '。\n当前：' +
        summarize(previous) +
        '。\n' +
        note +
        '\n继续吗？'
    )
  )
    return '已取消。';
  return applyLearning(previous, next, plan);
}

async function clear() {
  if (!confirm('清除本课进度、小测、推理笔记、讲次笔记和研读记录？批注和个人改写单独保留。操作无法撤销。')) return '';
  if (!(await beforeNoteRecordChange())) return '请先处理未保存的笔记。';
  return applyLearning(learningSnapshot(), {
    record: filled(null),
    attempts: {},
    study: { draft: emptyQuestion(), cards: [] }
  });
}
