/* Keep the active option in the input. Only a window of the ranked index enters the DOM. */
import { $, $$, composing, h, icon, tool } from './dom.js';
import { lessonByFile, lessonName, page, searchIndex } from './course.js';
import { dialog, show } from './dialogs.js';
import { arrive } from './find.js';
import { carryFind, FIND_KEY } from './search-state.js';
import { excerptOf, searchHits, splitHits, wordsOf } from './matching.js';

export function setupSearch() {
  const batch = 10;
  const input = h('input', {
    type: 'text',
    role: 'combobox',
    'aria-controls': 'zx-results',
    'aria-expanded': 'false',
    'aria-autocomplete': 'list',
    enterkeyhint: 'search',
    'aria-label': '搜索',
    autocomplete: 'off',
    spellcheck: 'false'
  });
  const scope = h('div.zx-scope', { role: 'group', 'aria-label': '搜索范围' });
  const count = h('span', { role: 'status' });
  const note = h('p.zx-search-note', null);
  const results = h('ul.zx-results', { id: 'zx-results', role: 'listbox', tabindex: -1, 'aria-label': '搜索结果' });
  const previous = tool('prev', '上一页结果', () => move(-batch));
  const next = tool('next', '下一页结果', () => move(batch));
  const pages = h('span');
  const footer = h('div.zx-result-pages', null, previous, pages, next);
  const el = dialog(
    'zx-dialog.zx-dialog--search',
    h(
      'div.zx-search-box',
      null,
      icon('search'),
      input,
      tool('close', '关闭搜索', () => el.close())
    ),
    h('div.zx-search-filters', null, scope, count),
    note,
    results,
    footer
  );
  el.setAttribute('aria-label', '搜索讲义');

  let localFile;
  let hits = [];
  let cursor = 0;
  let words = [];
  const scopes = ['全部讲义', '本讲'].map((label, index) => {
    const button = h('button', { type: 'button' }, label);
    button.onclick = () => {
      localFile = index ? page.file : undefined;
      refresh();
      input.focus();
    };
    scope.append(button);
    return button;
  });

  function select(index) {
    cursor = index;
    for (const link of $$('.zx-result', results)) {
      const active = Number(link.dataset.index) === index;
      link.setAttribute('aria-selected', String(active));
      if (active) {
        input.setAttribute('aria-activedescendant', link.id);
        link.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  function display(index) {
    const start = Math.floor(index / batch) * batch;
    const end = Math.min(start + batch, hits.length);
    input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-expanded', String(!!hits.length));
    results.hidden = !hits.length;
    note.hidden = !!hits.length;
    note.textContent = words.length
      ? localFile
        ? '本讲没有匹配，试试「全部讲义」。'
        : '没有找到，换一个更短的词试试。'
      : '输入关键词，用空格组合多个词。';
    count.textContent = words.length ? hits.length + ' 条结果' : '';
    results.replaceChildren(
      ...hits
        .slice(start, end)
        .map((hit, i) => h('li', { role: 'presentation' }, resultLink(hit, words, start + i, hits.length)))
    );
    footer.hidden = hits.length <= batch;
    pages.textContent = `${start + 1}–${end} / ${hits.length}`;
    previous.disabled = start === 0;
    next.disabled = end === hits.length;
    results.scrollTop = 0;
    select(index);
  }

  function refresh(restore) {
    if (localFile !== page.file) localFile = undefined;
    scopes[1].hidden = page.home;
    scopes.forEach((button, i) => button.setAttribute('aria-pressed', String(i === Number(!!localFile))));
    input.placeholder = localFile ? '搜索本讲' : '搜索全部讲义';
    words = wordsOf(input.value);
    hits = searchHits(localFile ? searchIndex.filter((item) => item.file === localFile) : searchIndex, words);
    const index = restore ? hits.findIndex((item) => item.file === restore.file && item.id === restore.id) : -1;
    display(Math.max(0, index));
  }
  function move(step) {
    const index = Math.floor(cursor / batch) * batch + step;
    display(index);
    input.focus();
  }
  input.oninput = () => refresh();
  input.onkeydown = (event) => {
    if (!hits.length || composing(event) || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      $('.zx-result[aria-selected="true"]', results).click();
      return;
    }
    const delta = { ArrowDown: 1, ArrowUp: -1, PageDown: batch, PageUp: -batch }[event.key];
    if (!delta) return;
    event.preventDefault();
    const index =
      Math.abs(delta) === 1
        ? (cursor + delta + hits.length) % hits.length
        : Math.max(0, Math.min(cursor + delta, hits.length - 1));
    if (Math.floor(index / batch) === Math.floor(cursor / batch)) select(index);
    else display(index);
  };

  results.onclick = (event) => {
    const link = event.target.closest('a');
    if (!link || event.ctrlKey || event.shiftKey || event.metaKey || event.altKey) return;
    cursor = Number(link.dataset.index);
    const entry = hits[cursor];
    carryFind(words, entry.file, entry.id, localFile ? 'lesson' : 'course');
    el.close();
    if (link.href === location.href) {
      event.preventDefault();
      if (!ZHIXU.anchor()) scrollTo({ top: 0 });
      arrive();
    }
  };

  // Reuse the existing single-hop navigation record. Never keep a query history.
  let incoming = ZHIXU.read(FIND_KEY, 'sessionStorage');
  if (
    incoming?.scope &&
    incoming.file === page.file &&
    (incoming.id || '') === ZHIXU.anchor() &&
    Array.isArray(incoming.words)
  ) {
    input.value = incoming.words.join(' ');
    if (incoming.scope === 'lesson') localFile = page.file;
  } else incoming = null;
  return () =>
    show(el, () => {
      refresh(incoming || hits[cursor]);
      incoming = null;
      input.select();
    });
}

function resultLink(entry, words, index, total) {
  const lesson = lessonByFile(entry.file);
  const section = lesson.sections.findIndex((item) => item.id === entry.id);
  const where =
    section >= 0
      ? `${lesson.number}.${section + 1} · ${lesson.title}`
      : entry.id
        ? `${lessonName(lesson)} · ${lesson.title}`
        : lessonName(lesson);
  return h(
    'a.zx-result',
    {
      id: `zx-hit-${index + 1}`,
      href: ZHIXU.url(entry.file, entry.id),
      role: 'option',
      tabindex: -1,
      'aria-selected': 'false',
      'aria-setsize': total,
      'aria-posinset': index + 1,
      'data-index': index
    },
    h('small', null, where),
    h('b', null, highlight(entry.title, words)),
    h('span', null, highlight(excerptOf(entry.text, words), words))
  );
}

function highlight(text, words) {
  return splitHits(text, words).map(([piece, hit]) => (hit ? h('mark', null, piece) : piece));
}
