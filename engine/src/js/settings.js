/* Reader preferences, keyboard shortcuts and local backup management. */

import { download, h, root, today } from './dom.js';
import { course } from './course.js';
import { panel, show } from './dialogs.js';
import { rebuild } from './boot.js';
import { filled, isRecord } from './record-shape.js';
import { record, saveRecord, setPref } from './store.js';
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
  }
];

const COMMAND_KEY = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

const SHORTCUTS = [
  ['/', `搜索（也可以按 ${COMMAND_KEY} K）`],
  ['[', '上一讲'],
  [']', '下一讲'],
  ['n', '本讲笔记'],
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

export function setupSettings() {
  const prefs = ZHIXU.prefs();

  const choices = CHOICES.map(({ name, legend, options }) => {
    const buttons = options.map(([value, label]) => {
      const input = h('input', { type: 'radio', name: `zx-${name}`, value, checked: prefs[name] === value });
      input.addEventListener('change', () => restyle(() => setPref(name, value)));
      return h('label', null, input, label);
    });
    return h('fieldset.zx-field', null, h('legend', null, legend), h('div.zx-seg', null, buttons));
  });

  const size = h('input', {
    type: 'range',
    min: '15',
    max: '21',
    step: '1',
    value: String(prefs.size),
    'aria-label': '正文字号'
  });
  const sizeLabel = h('output', null, `${prefs.size} px`);
  size.addEventListener('input', () => {
    sizeLabel.textContent = `${size.value} px`;
    setPref('size', Number(size.value));
  });

  const status = h('p.zx-status', { role: 'status' });
  const picker = h('input', { type: 'file', accept: 'application/json', hidden: true });
  picker.addEventListener('change', async () => {
    if (picker.files[0]) status.textContent = await restore(await picker.files[0].text());
    picker.value = '';
  });
  const action = (label, onClick) => {
    const button = h('button.zx-btn', { type: 'button' }, label);
    button.addEventListener('click', onClick);
    return button;
  };

  const el = panel(
    'zx-dialog',
    '外观与设置',
    h(
      'div.zx-dialog-body',
      null,
      choices,
      h('fieldset.zx-field', null, h('legend', null, '正文字号'), h('div.zx-size', null, size, sizeLabel)),
      h(
        'fieldset.zx-field',
        null,
        h('legend', null, '学习记录（进度、小测、笔记）'),
        h(
          'div.zx-actions',
          null,
          action('导出备份', backup),
          action('从备份恢复', () => picker.click()),
          action('清除记录', async () => {
            status.textContent = await clear();
          }),
          picker,
          status
        )
      ),
      h(
        'fieldset.zx-field',
        null,
        h('legend', null, '阅读快捷键'),
        h(
          'dl.zx-keys',
          null,
          SHORTCUTS.map(([key, text]) => [h('dt', null, h('kbd', null, key)), h('dd', null, text)])
        )
      ),
      h(
        'fieldset.zx-field',
        null,
        h('legend', null, '笔记编辑器快捷键（即时排版支持输入 / 唤出快速插入）'),
        h(
          'dl.zx-keys',
          null,
          EDITOR_SHORTCUTS.map(([key, text]) => [h('dt', null, h('kbd', null, key)), h('dd', null, text)])
        )
      )
    )
  );
  return () => show(el);
}

const FORMAT = 1;

function backup() {
  const payload = { app: 'zhixu', format: FORMAT, course: course.id, exported: today(), record: record() };
  download(`${course.id}-学习记录-${today()}.json`, JSON.stringify(payload, null, 2), 'application/json');
}

function summarize(data) {
  const answers = Object.values(data.quiz).reduce((sum, lesson) => sum + Object.keys(lesson).length, 0);
  return `已读 ${Object.keys(data.done).length} 讲、笔记 ${Object.keys(data.notes).length} 条、小测记录 ${answers} 条`;
}

async function restore(text) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch (error) {
    return '这不是知序的备份文件。';
  }
  if (payload?.app !== 'zhixu' || typeof payload.exported !== 'string') return '这不是知序的备份文件。';
  if (payload.format !== FORMAT) return '这份备份的格式版本不对，没有恢复。';
  if (payload.course !== course.id) return `这份备份属于另一门课（${payload.course}）。`;
  if (!isRecord(payload.record)) return '备份文件的内容不完整或已损坏，没有恢复。';
  const question = [
    `这份备份导出于 ${payload.exported}，里面有：${summarize(filled(payload.record))}。`,
    `恢复会替换这门课现在的学习记录（${summarize(record())}）。继续吗？`
  ].join('\n');
  if (!confirm(question)) return '没有恢复。';
  if (!(await beforeNoteRecordChange())) return '请先完成笔记输入并处理未保存的草稿。';
  if (!saveRecord(payload.record)) return '写入失败：浏览器不允许保存数据。';
  rebuild();
  return '已恢复，正在刷新页面。';
}

async function clear() {
  if (!confirm('清除这门课的全部学习记录？这一步无法撤销。')) return '';
  if (!(await beforeNoteRecordChange())) return '请先完成笔记输入并处理未保存的草稿。';
  if (!saveRecord(null)) return '写入失败：浏览器不允许保存数据。';
  rebuild();
  return '已清除，正在刷新页面。';
}
