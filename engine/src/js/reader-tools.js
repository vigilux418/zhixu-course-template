/* The index contains actions and public question stems only. Read grades at opening time. */
import { $, $$, composing, h, icon, root } from './dom.js';
import { wordsOf } from './matching.js';
import { lessons, page, terms } from './course.js';
import { panel, show, studyNotice } from './dialogs.js';
import { attempts, record } from './store.js';
import { progressLabel, quizProgress } from './attempts.js';
import { practicePairs } from './practice.js';
import { showWorkingNotes } from './working-view.js';
import { onClear } from './boot.js';
import { arrive } from './find.js';

const hasExercises = lessons.some((lesson) => lesson.quizzes > 0);
const homeLink = (id) => ZHIXU.url('index.html', id);

function openIndex(title, groups, filter = false, keyboard = false) {
  const list = h('div.zx-index-list');
  const modal = panel('zx-dialog.zx-index', title);
  modal.onclose = () => modal.remove();
  modal.classList.toggle('zx-command', filter);
  const shortcuts = { search: '/', study: 'Q', focus: 'F' };
  const items = [];
  for (const [name, rows] of groups) {
    const group = h('div.zx-index-group', null, h('h3', null, name));
    for (const [symbol, label, detail, action, alias = ''] of rows.filter(Boolean)) {
      const hint = !filter || symbol === 'note' || symbol === 'review';
      const shortcut = label === '本讲笔记' ? 'N' : shortcuts[symbol];
      const body = h('span', null, h('b', null, label), detail && h('small', { hidden: !hint }, detail));
      const suffix = filter ? shortcut && h('kbd', null, shortcut) : icon('next');
      const node =
        typeof action === 'string'
          ? h('a', { href: action }, filter && icon(symbol), body, suffix)
          : h('button', { type: 'button' }, filter && icon(symbol), body, suffix);
      node.onclick = (event) => {
        if (node.href && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) return;
        modal.close();
        if (!node.href) action();
        else if (node.href === location.href) arrive();
      };
      group.append(node);
      items.push({ node, hint, text: [label, detail, alias].join(' ').toLowerCase() });
    }
    if (group.childElementCount > 1) list.append(group);
  }
  const scroller = h('div.zx-dialog-body', null, list);
  let input;
  if (filter) {
    input = h('input', {
      type: 'search',
      placeholder: '查工具、批注或备份',
      'aria-label': '查找工具'
    });
    const empty = h('p', { role: 'status', hidden: true }, '没有匹配的工具。试试更短的词。');
    input.oninput = () => {
      const words = wordsOf(input.value);
      for (const { node, text, hint } of items) {
        node.hidden = !words.every((word) => text.includes(word));
        const detail = $('small', node);
        if (detail) detail.hidden = !hint && !words.length;
      }
      for (const group of list.children) group.hidden = !group.querySelector(':is(button,a):not([hidden])');
      empty.hidden = items.some(({ node }) => !node.hidden);
      scroller.scrollTop = 0;
    };
    list.onkeydown = (event) => {
      if (
        composing(event) ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        !['ArrowUp', 'ArrowDown'].includes(event.key)
      )
        return;
      const visible = items.filter((item) => !item.node.hidden);
      const index = visible.findIndex((item) => item.node === event.target);
      if (index < 0) return;
      event.preventDefault();
      const next = visible[index + (event.key === 'ArrowDown' ? 1 : -1)];
      (next?.node || input).focus();
    };
    input.onkeydown = (event) => {
      if (composing(event)) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        items
          .filter((item) => !item.node.hidden)
          .at(event.key === 'ArrowDown' ? 0 : -1)
          ?.node.focus();
      }
      if (event.key === 'Enter' && input.value.trim()) {
        const hits = items.filter(({ node }) => !node.hidden);
        if (hits.length === 1) {
          event.preventDefault();
          hits[0].node.click();
        }
      }
    };
    modal.append(h('div.zx-search-box', null, icon('search'), input));
    scroller.append(empty);
  }
  modal.append(scroller);
  show(modal, () => {
    if (keyboard || !matchMedia('(pointer:coarse)').matches) input?.focus();
  });
}

export function openQuizIndex() {
  const state = record(),
    history = attempts();
  const rows = $$('main .quiz[data-key]').map(({ id, dataset }) => {
    const key = dataset.key;
    const item = quizProgress(state, history, page.file, key, page.lesson?.quizVersions?.[key]);
    return [
      'practice',
      dataset.label + ' · ' + (progressLabel(item) || '未作答'),
      dataset.stem.length >= 80 ? Array.from(dataset.stem).slice(0, 74).join('') + '…' : dataset.stem,
      ZHIXU.url(page.file, id)
    ];
  });
  openIndex('本讲小测', [['选择题目，回到讲义中作答', rows]]);
}

function markParagraphs() {
  const active = root.classList.toggle('zx-markers');
  if (!active) return studyNotice('段落操作已恢复自动显示。');
  const handles = $$('main p > .zx-paragraph-action, main li > .zx-paragraph-action');
  const top = $('.zx-header').getBoundingClientRect().bottom;
  const next = handles.find((el) => {
    const r = el.getBoundingClientRect();
    return (
      r.height &&
      r.top >= top &&
      r.bottom <= innerHeight &&
      el.checkVisibility() &&
      el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
    );
  });
  if (next) next.focus({ preventScroll: true });
  else studyNotice('已显示段落操作。滚动到正文，点段旁的 ··· 写批注。');
}

function openTools({ settings, study, notes, search }, keyboard) {
  const last = record().last;
  const current = lessons.find((item) => item.file === last) || lessons[0];
  const marking = root.classList.contains('zx-markers');
  const quiz = $('main .quiz[data-key]');
  openIndex(
    '阅读工具',
    [
      [
        '查阅与练习',
        [
          page.home && ['book', '课程目录', '选择讲次', homeLink('zx-outline'), '全部课程'],
          ['search', '搜索讲义', '按关键词查找讲义或本讲', search, '查找 全文'],
          quiz && ['practice', '本讲小测', '按题目与作答记录跳转', openQuizIndex, '答题 测验 习题'],
          terms.length > 0 && ['book', '术语表', '查定义，回到出处', homeLink('zx-glossary'), '词典 名词'],
          hasExercises && [
            'review',
            '练习与回顾',
            practicePairs.some((pair) => pair.recall)
              ? '错题、变式与隔日练习'
              : practicePairs.length
                ? '错题与变式'
                : '回顾需要再做的小测',
            homeLink('zx-exercises'),
            '复习 错题本 重做'
          ]
        ]
      ],
      [
        '阅读与笔记',
        [
          ['reason', '推理笔记', '回看初稿与订正，导出 Markdown', () => showWorkingNotes(practicePairs), '记录'],
          ['study', '研读与提问', '选中正文可摘录，在这里查看研读卡', study.open, '问答 AI 疑问'],
          notes && ['note', '本讲笔记', '查看批注、导出 Markdown', notes, '编辑 记录'],
          page.home &&
            current && [
              'note',
              '进入讲义写笔记',
              '打开《' + current.title + '》，点段旁的 ··· 写批注',
              ZHIXU.url(current.file),
              '段落 改写'
            ],
          !page.home &&
            $('main .zx-paragraph-action') && [
              'note',
              marking ? '恢复自动显示' : '显示段落操作',
              '批注、改写或摘录',
              markParagraphs,
              '编辑段落 摘录 小节 段落批注'
            ],
          !page.home && [
            'focus',
            root.classList.contains('zx-focus') ? '退出专注' : '专注阅读',
            '收起目录与工具栏',
            () => $('.zx-focus-tool').click(),
            '全屏 沉浸'
          ]
        ]
      ],
      [
        '设置与导出',
        [
          ['type', '阅读外观', '主题、字体、字号与行距', () => settings(), '深色 黑体 纸张 夜间 栏宽 宽度 紧凑'],
          ['save', '学习资料与备份', '导出或恢复本课记录', () => settings('data'), '导入 进度 清除 私人资料'],
          ['keys', '快捷键', '阅读与笔记编辑', () => settings('keys'), '帮助 键盘 单键 关闭'],
          ['print', page.home ? '打印目录' : '打印本讲', '可在打印窗口另存为 PDF', () => print(), '导出']
        ]
      ]
    ],
    true,
    keyboard
  );
}

export function setupTools(actions) {
  onClear(() => {
    root.classList.remove('zx-markers');
    for (const el of $$('.zx-index')) el.remove();
  });
  return (event) => openTools(actions, event.detail === 0);
}
