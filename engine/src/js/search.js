/* Keyboard navigation and result selection for course search. */

import { $, $$, composing, h, icon, tool } from './dom.js';
import { lessonByFile, lessonName, searchIndex } from './course.js';
import { dialog, show } from './dialogs.js';
import { arrive } from './find.js';
import { carryFind } from './search-state.js';
import { excerptOf, searchHits, splitHits, wordsOf } from './matching.js';

export function setupSearch() {
  const input = h('input', {
    type: 'text',
    role: 'combobox',
    'aria-controls': 'zx-results',
    'aria-expanded': 'false',
    'aria-autocomplete': 'list',
    enterkeyhint: 'search',
    placeholder: '搜索全部讲义',
    'aria-label': '搜索',
    autocomplete: 'off',
    spellcheck: 'false'
  });
  const note = h('p.zx-search-note', null, '输入关键词，在全部讲义里查找');
  const results = h('ul.zx-results', { id: 'zx-results', role: 'listbox', 'aria-label': '搜索结果' });
  const el = dialog(
    'zx-dialog.zx-dialog--search',
    h(
      'div.zx-search-box',
      null,
      icon('search'),
      input,
      tool('close', '关闭搜索', () => el.close())
    ),
    note,
    results
  );
  el.setAttribute('aria-label', '搜索全部讲义');

  const select = (item) => {
    for (const other of $$('.zx-result', results)) other.setAttribute('aria-selected', String(other === item));
    input.setAttribute('aria-activedescendant', item.id);
    item.scrollIntoView({ block: 'nearest' });
  };

  input.addEventListener('input', () => {
    const words = wordsOf(input.value);
    const hits = searchHits(searchIndex, words);
    results.replaceChildren(
      ...hits.map((hit, index) => h('li', { role: 'presentation' }, resultLink(hit, words, `zx-hit-${index + 1}`)))
    );
    input.setAttribute('aria-expanded', String(hits.length > 0));
    input.removeAttribute('aria-activedescendant');
    note.hidden = hits.length > 0;
    note.textContent = words.length ? '没有找到。换一个更短的词试试' : '输入关键词，在全部讲义里查找';
    if (hits.length) select($('.zx-result', results));
  });

  input.addEventListener('keydown', (event) => {
    const items = $$('.zx-result', results);
    const index = items.findIndex((item) => item.getAttribute('aria-selected') === 'true');
    if (!items.length || composing(event)) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      items[index].click();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    select(items[(index + step + items.length) % items.length]);
  });

  results.addEventListener('click', (event) => {
    const link = event.target.closest('a');
    if (!link) return;
    el.close();
    if (link.href === location.href && !event.ctrlKey && !event.shiftKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      if (!ZHIXU.anchor()) scrollTo({ top: 0 });
      arrive();
    }
  });

  return () => show(el, () => input.select());
}

function resultLink(entry, words, id) {
  const lesson = lessonByFile(entry.file);
  const where = entry.id ? `${lessonName(lesson)} ${lesson.title}` : lessonName(lesson);
  const link = h(
    'a.zx-result',
    { id, href: ZHIXU.url(entry.file, entry.id), role: 'option', 'aria-selected': 'false' },
    h('b', null, highlight(entry.title, words)),
    h('span', null, where, '　', highlight(excerptOf(entry.text, words), words))
  );

  link.addEventListener('click', (event) => {
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey) carryFind(words, entry.file, entry.id);
  });
  return link;
}

function highlight(text, words) {
  return splitHits(text, words).map(([piece, hit]) => (hit ? h('mark', null, piece) : piece));
}
