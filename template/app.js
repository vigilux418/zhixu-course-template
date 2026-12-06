/* 知序运行时（由 engine/build.js 生成，请勿直接修改；源码在 engine/src/js） */
(function () {
'use strict';
try {

// —— plain.js ——
/* 不碰页面的小工具：没有依赖，可以直接在 Node 里测试。 */

/** 没有原型的空对象：用作字典。 */
const dict = () => Object.create(null);

/** 键是数据里来的（小测 id、备份里的字段名）时，只认对象自己的键：JSON 读回来的对象没有原型上那些键可用。 */
const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined);

/**
 * 稳定的短哈希（FNV-1a），用来给没有 id 的小测和任务生成键。
 * 键存在读者的学习记录里：算法一改，读者答过的题、勾过的任务就都对不上了。
 */
function hash(text) {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value = Math.imul(value ^ text.charCodeAt(index), 0x01000193);
  }
  return (value >>> 0).toString(36);
}

// —— dom.js ——
/* DOM 小工具：查询、创建元素、图标、下载。 */


const root = document.documentElement;

/** 宽屏：放得下目录栏，页边可以停靠笔记。和样式表里 1280 的断点是同一个数。 */
const wideScreen = matchMedia('(min-width: 1280px)');

const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];

/** 输入法正在选字，这一下按键不是给页面的。Safari 上确认选字的那一下回车 isComposing 已经是 false，keyCode 还是 229。 */
const composing = (event) => event.isComposing || event.keyCode === 229;

/** 创建元素：h('a.zx-row', { href }, '文字', 子元素)。值为 null、undefined、false 的属性和子节点会被跳过。 */
function h(spec, attrs, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag);
  if (classes.length) el.className = classes.join(' ');
  for (const [name, value] of Object.entries(attrs ?? dict())) {
    if (value === null || value === undefined || value === false) continue;
    el.setAttribute(name, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false));
  return el;
}

/** 把一段 HTML 字符串解析成节点（只用于引擎自己拼出的标记）。 */
function parse(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content.firstElementChild;
}

const ICONS = {
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  note: '<path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17z"/><path d="M14.5 7.5l3 3"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3" stroke-linecap="round"/>',
  print: '<path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="8" rx="2"/><path d="M7 14h10v6H7z"/>',
  type: '<path d="M3 18l5-12 5 12M5 14h6"/><circle cx="17.5" cy="14.5" r="3"/><path d="M20.5 11.5V18"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  prev: '<path d="M14.5 6l-6 6 6 6"/>',
  next: '<path d="M9.5 6l6 6-6 6"/>',
  expand: '<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>',
  stairs: '<path d="M3 20h5v-5h5v-5h5V5h3" stroke-width="2.2"/>',
  link: '<path d="M10.5 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M13.5 10.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>'
};

function icon(name) {
  return parse(`<svg class="zx-icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`);
}

/** 图标按钮。 */
function tool(name, label, onClick, extraClass = '') {
  const button = h(`button.zx-tool${extraClass}`, { type: 'button', 'aria-label': label, title: label }, icon(name));
  button.addEventListener('click', onClick);
  return button;
}

/* 能横向滚动的区域（宽表格、长代码行、长公式、一排格子）要能用键盘滚动。
 * 内容放不下的时候才让它接受焦点，免得平白多出一批 Tab 停靠点。
 * 放不放得下会变：窗口变宽变窄时由 ResizeObserver 重看；字体到位之后内容的宽度也会变，启动的最后再看一遍。 */
const scrollers = new Set();

function refreshScrollers() {
  for (const el of scrollers) {
    if (el.scrollWidth > el.clientWidth) el.tabIndex = 0;
    else el.removeAttribute('tabindex');
  }
}

/** 换页时把上一页登记的收回来：换下来的正文不再占版面，也不必再观察它们。 */
function discardScrollers() {
  scrollerWatcher.disconnect();
  scrollers.clear();
}

const scrollerWatcher = new ResizeObserver(refreshScrollers);

function keyboardScrollable(el) {
  scrollers.add(el);
  scrollerWatcher.observe(el);
}

/* 有些内容平时藏着：收起的折叠块、没选中的选项卡、演示里别的帧、窄屏上没展开的旁注。
 * 组件用 revealable 登记“怎么把我亮出来”，reveal 沿着祖先一路亮上去。 */
const revealers = new WeakMap();

const revealable = (el, show) => revealers.set(el, show);

/** 把 el 亮出来：展开它所在的折叠块，切到它所在的选项卡或演示的那一帧。 */
function reveal(el) {
  for (let node = el; node; node = node.parentElement) {
    if (node.tagName === 'DETAILS') node.open = true;
    revealers.get(node)?.();
  }
}

/** 把文字存成文件交给浏览器下载。 */
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  h('a', { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

const today = () => new Date().toLocaleDateString('sv-SE');

// —— course.js ——
/* 课程模型：把手写的课程清单与工具生成的目录数据合成一份只读视图。 */


const source = window.ZHIXU_COURSE;
const data = window.ZHIXU_DATA;

const course = source;
const terms = data.terms;
const searchIndex = data.search;

/** 全部讲次，按阅读顺序排列；number 从 1 开始。目录数据缺失的讲次只有文件名。 */
const lessons = source.units
  .flatMap((unit) => unit.lessons.map((file) => ({ file, unit })))
  .map((entry, index) => ({
    title: entry.file,
    description: '',
    minutes: 0,
    sections: [],
    labels: dict(),
    quizzes: 0,
    ...data.lessons[entry.file],
    ...entry,
    number: index + 1,
    stale: !data.lessons[entry.file]
  }));

/** 文件名为 file 的那一页：首页，或某一讲（未登记到清单的讲次没有 lesson）。 */
function viewOf(file) {
  return {
    file,
    home: file === 'index.html',
    lesson: lessons.find((lesson) => lesson.file === file)
  };
}

/** 当前页面。单文件里换页时由 showPage 换掉它的内容：对象本身不变，别处拿着的还是同一个。 */
const page = viewOf(ZHIXU.file);

/** 换到 file 这一页。 */
function showPage(file) {
  Object.assign(page, viewOf(file));
  ZHIXU.file = file;
}

const lessonByFile = (name) => lessons.find((lesson) => lesson.file === name);

const lessonName = (lesson) => `第 ${lesson.number} 讲`;

function minutesText(minutes) {
  if (minutes < 60) return `约 ${minutes} 分钟`;
  const rest = minutes % 60;
  return `约 ${Math.floor(minutes / 60)} 小时${rest ? ` ${rest} 分钟` : ''}`;
}

// —— dialogs.js ——
/* 浮层：全部用原生 dialog。模态的浮层同一时刻只开一个；停靠在页边的笔记不是模态的，不在此列。 */


/** 创建一个浮层并挂到页面上；classes 形如 'zx-dialog.zx-dialog--search'。点击背景关闭。 */
function dialog(classes, ...children) {
  const el = h(`dialog.${classes}`, null, ...children);
  // 按下和抬起都落在背景上才算点了背景：在面板里拖选文字、拖到外面才松手，不该把面板关掉
  let pressedOnBackdrop = false;
  el.addEventListener('pointerdown', (event) => {
    pressedOnBackdrop = event.target === el;
  });
  el.addEventListener('click', (event) => {
    if (pressedOnBackdrop && event.target === el) closePanel(el);
  });
  document.body.append(el);
  return el;
}

/** 带标题栏和关闭按钮的浮层。 */
function panel(classes, title, ...children) {
  const el = dialog(classes);
  const close = tool('close', '关闭', () => closePanel(el));
  el.append(h('div.zx-dialog-head', null, h('h2', null, title), close), ...children);
  return el;
}

/** 以模态方式打开一个浮层，先关掉正开着的那个。 */
function show(el, opened) {
  const modal = $('dialog:modal');
  if (modal === el) {
    opened?.();
    return;
  }
  if (modal) closePanel(modal, () => openModal(el, opened));
  else openModal(el, opened);
}

const panelGuards = new WeakMap();

function guardPanel(el, guard) {
  panelGuards.set(el, guard);
  el.addEventListener('cancel', (event) => {
    event.preventDefault();
    closePanel(el);
  });
}

function closePanel(el, closed) {
  const close = () => {
    el.close();
    closed?.();
  };
  const guard = panelGuards.get(el);
  if (guard) guard(close);
  else close();
}

function openModal(el, opened) {
  if (!el.isConnected || el.open) return;
  // 模态浮层一开，页面停止滚动，滚动条连同给它留的位置就收起来了。页面因此宽了多少，
  // 样式就垫回去多少，版面不横移（overlays.css）
  const width = () => root.getBoundingClientRect().width;
  const before = width();
  el.showModal();
  root.style.setProperty('--scrollbar', `${width() - before}px`);
  opened?.();
}

const modalOpen = () => Boolean($('dialog:modal'));

// —— boot.js ——
/* 在页面里换页：单文件里换到另一讲时，从已经载入的数据里替换属于“这一页”的部分。
 * 跟着整个会话走的（搜索和设置的浮层、快捷键、打印）只建一次；属于一页的（正文、目录栏、这一页的全局监听、
 * 观察器、根元素上这一页的状态）换页时收拾干净：全局监听带上 pageSignal()，别的由各自的模块用 onClear 登记。
 * 检验的办法是：换页换到的一页，和直接打开的同一页一模一样（packed.e2e.js）。 */


let scope = new AbortController(); // 这一页的全局监听；换页时整批撤掉，下一页换一个新的
const cleanups = []; // 换页之前要做的事，这一页的模块自己登记

/** 属于这一页的全局监听要带上的 signal。 */
const pageSignal = () => scope.signal;

/** 登记换页之前要做的一件事。只对这一页有效：做完就忘掉，下一页要的话自己再登记。 */
const onClear = (cleanup) => cleanups.push(cleanup);

/* 一页的正文：讲页是 <main>，首页是 renderHome 换上去的 .zx-home */
const bodyOf = () => $('main') ?? $('.zx-home');

/** 换到 to 这一页（单文件里：它的正文就在已经读进来的数据里），render 负责把它搭起来。 */
async function turn(to, render) {
  scope.abort();
  scope = new AbortController();
  for (const cleanup of cleanups.splice(0)) cleanup();
  $('dialog:modal')?.close();
  discardScrollers();
  showPage(to);
  const next = document.createElement('template');
  next.innerHTML = ZHIXU.body(to); // 这一段数据就是一整块 <main>
  $('.zx-side')?.remove();
  bodyOf().replaceWith(next.content);
  document.title = ZHIXU.title(to);
  root.classList.add('zx-loading');
  scrollTo(0, 0);
  await render();
}

/** 这一页没能搭起来：和启动失败一样，正文照常显示，顶上说明原因。说明写在正文里，换到下一页就没了。 */
function failed(error) {
  console.error(error);
  root.classList.remove('zx-loading');
  bodyOf().prepend(h('p.zx-alert', { role: 'alert' }, `这一页没有正常显示：${error.message}。正文仍可阅读。`));
}

/** 记录整份换掉了，页面上的进度、小测、笔记都要按存储里最新的重来：文件夹里刷新这一页；
 * 单文件里使用已载入的数据重搭这一页。 */
function rebuild() {
  if (ZHIXU.packed) ZHIXU.onTurn(ZHIXU.file);
  else location.reload();
}

// —— record-shape.js ——
/* 学习记录的形状：只在这里定义一次（FIELDS），空白记录、备份的校验都从它出发。
 * 这里都是纯函数，不碰页面和存储，可以直接在 Node 里测试。 */


const isText = (value) => typeof value === 'string';
const isList = (isItem) => (value) => Array.isArray(value) && value.every(isItem);
const isMap = (isItem) => (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every(isItem);
const isAnswer = (value) =>
  isMap(() => true)(value) && typeof value.ok === 'boolean' && [value.at, value.stem, value.id].every(isText);

/* 字段名 → [空值怎么造, 值合不合格]。
 * 这一讲现在有哪些小测不记在这里：它是课程内容的属性，由 data.js 提供，见 answersOf。 */
const FIELDS = {
  done: [dict, isMap(isText)], // 文件名 → 读完的日期
  place: [dict, isMap(isText)], // 文件名 → 上次读到的小节 id
  quiz: [dict, isMap(isMap(isAnswer))], // 文件名 → { 小测键: { ok, at, stem, id } }
  tasks: [dict, isMap(isList(isText))], // 文件名 → 已勾选的任务键
  notes: [dict, isMap(isText)], // 文件名 → 笔记正文
  tabs: [() => [], isList(isText)], // 最近选过的选项卡名，新的在前
  last: [() => null, (value) => value === null || isText(value)] // 最近打开的一讲
};

/* 早先的版本把每讲的题目清单也存在记录里（data.js 现在自己带着，见 answersOf）。
 * 那时的备份文件里还有这个字段：认得、也照样校验，但恢复时丢掉。格式和 FIELDS 一样，好一起查。 */
const LEGACY = { quizKeys: [dict, isMap(isList(isText))] };

/** 把一份可能缺字段的记录补全（没有记录时给 null）；不认识的旧字段不带走。 */
const filled = (data) => {
  const source = data ?? dict();
  return Object.fromEntries(
    Object.entries(FIELDS).map(([field, [empty, fits]]) => {
      const value = own(source, field);
      return [field, fits(value) ? value : empty()];
    })
  );
};

/** 一份来自外面的数据（备份文件）是不是合格的记录：每个字段都认识，值都合格。 */
const isRecord = (data) => {
  if (!isMap(() => true)(data)) return false;
  return Object.entries(data).every(([field, value]) => {
    const known = own(FIELDS, field) ?? own(LEGACY, field);
    return Boolean(known) && known[1](value);
  });
};

/** 某一讲里仍然有效的小测记录：题目改过或删掉之后，旧记录留在存储里，但不再计入。
 * 这一讲现在有哪些题，看的是当前这一版的 data.js：另一版课打开过，也不会借来它的题目清单。 */
function answersOf(data, file, keys) {
  return Object.entries(data.quiz[file] ?? dict())
    .filter(([key]) => !keys || keys.includes(key))
    .map(([, answer]) => answer);
}

// —— store.js ——
/* 学习记录的读写：每门课一份，存在浏览器本地。记录长什么样，在 record-shape.js 里。
 * 每次修改都先读后写，所以同时开着几个标签页，别的字段也不会丢。 */


const KEY = `zhixu:course:${course.id}`;

function record() {
  return filled(ZHIXU.read(KEY));
}

let warned = false;

/** 写入；浏览器不允许存储时返回 false，并在页面顶部说明一次。 */
function persist(data) {
  const saved = ZHIXU.write(KEY, data);
  if (!saved && !warned) {
    warned = true;
    const text = '学习记录无法保存：浏览器不允许这个页面存储数据。阅读不受影响，但进度、小测和笔记不会留下来。';
    document.body.prepend(h('p.zx-alert', { role: 'alert' }, text));
  }
  return saved;
}

/** 修改记录：先读最新的，改完再写。返回是否写入成功。 */
function update(change) {
  const data = record();
  change(data);
  return persist(data);
}

/** 整份替换（恢复备份）；传入 null 即清空。返回是否写入成功。 */
const saveRecord = persist;

/** 讲级笔记继续用旧格式。先比较底稿，检测到来自另一标签页的更新就不动记录。 */
function saveLectureNote(file, baseline, markdown) {
  const data = record();
  if ((data.notes[file] ?? '') !== baseline) return 'conflict';
  if (markdown) data.notes[file] = markdown;
  else delete data.notes[file];
  return persist(data) ? 'saved' : 'unavailable';
}

/** 别的标签页改了这门课的记录时，调用 listener。signal 跟着调用它的那一页一起失效。 */
function onRemoteChange(listener, signal) {
  addEventListener(
    'storage',
    (event) => {
      if (event.key === KEY) listener();
    },
    { signal }
  );
}

function setPref(name, value) {
  ZHIXU.write('zhixu:prefs', { ...ZHIXU.prefs(), [name]: value });
  ZHIXU.applyPrefs();
}

// —— shell.js ——
/* 外壳：页眉、课程目录（宽屏为侧栏，窄屏为抽屉）、阅读进度。 */


/** 页眉。actions: { search, settings, notes? }；首页没有目录按钮、书眉和打印。每一页都重做一遍。 */
function buildHeader(actions) {
  const find = h(
    'button.zx-tool.zx-find',
    { type: 'button', 'aria-label': '搜索' },
    icon('search'),
    h('span', null, '搜索'),
    h('kbd', null, '/')
  );
  find.addEventListener('click', actions.search);

  const running = h('button.zx-running', { type: 'button', title: '回到顶部' });
  running.addEventListener('click', () => scrollTo({ top: 0 }));

  const header = h(
    'header.zx-header',
    null,
    !page.home && tool('menu', '目录', toggleNav),
    h('a.zx-brand', { href: ZHIXU.url('index.html') }, icon('stairs'), h('span', null, course.title)),
    !page.home && running,
    h(
      'div.zx-tools',
      null,
      find,
      actions.notes && tool('note', '本讲笔记', actions.notes),
      !page.home && tool('print', '打印本讲', () => print(), '.zx-tool--wide'),
      tool('type', '外观与设置', actions.settings)
    )
  );
  const main = $('main') ?? $('.zx-home'); // 首页的正文不是 <main> 而是 .zx-home
  main.id ||= 'zx-main'; // “跳到正文”要有个落点；作者给 <main> 写了 id 就用作者的
  // 它不走地址（单文件里 # 后面写的是“哪一页”，不是页内的 id）：点它，焦点直接交给正文，
  // 接着按 Tab 就从正文里的第一个控件开始。落点到点的时候再找：首页的正文是后来才建的
  const skip = h('a.zx-skip', { href: `#${main.id}` }, '跳到正文');
  skip.addEventListener('click', (event) => {
    event.preventDefault();
    const target = document.getElementById(skip.hash.slice(1));
    target.tabIndex = -1;
    target.focus();
  });
  // 单文件里换页时整组换掉：上一页的目录按钮、书眉、打印都是上一页的
  $('.zx-skip')?.remove();
  $('.zx-header')?.remove();
  $('.zx-progress')?.remove();
  document.body.prepend(skip, header, h('div.zx-progress', { 'aria-hidden': 'true' }));
}

/** 课程目录树。当前这一讲展开，列出本讲小节。 */
function navTree(sections) {
  const done = record().done;
  const groups = course.units.map((unit) => {
    const items = lessons
      .filter((lesson) => lesson.unit === unit)
      .map((lesson) => {
        const current = lesson === page.lesson;
        const link = h(
          `a.zx-nav-link${done[lesson.file] ? '.is-done' : ''}`,
          { href: ZHIXU.url(lesson.file), 'data-file': lesson.file, 'aria-current': current && 'page' },
          h('span.zx-nav-n', null, String(lesson.number)),
          h('span', null, lesson.title)
        );
        const toc = sections.map((section) =>
          h(
            'li',
            null,
            h(
              'a',
              { href: ZHIXU.url(page.file, section.id), 'data-section': section.id },
              `${section.number} ${section.title}`.trim()
            )
          )
        );
        return h('li', null, link, current && h('ol.zx-toc', null, toc));
      });
    return [unit.title && h('p.zx-nav-unit', null, unit.title), h('ol', null, items)];
  });
  return h('div.zx-nav', null, groups);
}

let drawer;
let outline = []; // 当前这一讲的小节；抽屉第一次打开时用它建目录
let activeId; // 正在阅读的小节

function paintActive() {
  for (const link of $$('[data-section]')) link.classList.toggle('is-active', link.dataset.section === activeId);
}

/** 目录按钮：宽屏收起或展开侧栏，窄屏打开抽屉。 */
function toggleNav() {
  if (wideScreen.matches) {
    const on = root.dataset.side !== 'on';
    root.dataset.side = on ? 'on' : 'off';
    setPref('side', on);
    return;
  }
  if (!drawer) {
    drawer = panel('zx-dialog.zx-dialog--drawer', '目录', h('div.zx-dialog-body', null, navTree(outline)));
    drawer.addEventListener('click', (event) => {
      if (event.target.closest('a')) drawer.close();
    });
    paintActive();
    // 抽屉里的目录是这一页的（展开的是这一讲的小节）：单文件里换页时收掉，下一页要用再建
    onClear(() => {
      drawer.remove();
      drawer = undefined;
    });
  }
  show(drawer);
  revealCurrent($('.zx-dialog-body', drawer));
}

/** 把当前这一讲滚到目录里看得见的地方（离顶部三分之一处）。没有登记到课程里的页面，目录里没有它。 */
function revealCurrent(scroller) {
  const current = $('[aria-current="page"]', scroller);
  if (!current) return;
  const offset = current.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  scroller.scrollTop += offset - scroller.clientHeight / 3;
}

/** 在正文左侧放上目录栏，并把当前这一讲滚到栏内可见处。 */
function buildSidebar(main, sections) {
  outline = sections;
  const side = h('nav.zx-side', { 'aria-label': '课程目录' }, navTree(sections));
  main.before(side);
  root.dataset.side = ZHIXU.prefs().side ? 'on' : 'off';
  onClear(() => delete root.dataset.side); // 首页没有目录栏：留着它，首页的版面会按有目录栏来排
  revealCurrent(side);
}

/** 读完或取消读完后，同步目录里的小印。 */
function markDone(file, done) {
  for (const link of $$(`.zx-nav-link[data-file="${file}"]`)) link.classList.toggle('is-done', done);
}

/** 滚动时更新进度线、收放页眉，并报告当前所在的小节（标题之前为 undefined）。 */
function trackReading(sections, onSection) {
  const headerHeight = parseFloat(getComputedStyle(root).getPropertyValue('--header-h'));
  const head = $('.zx-head');
  const progress = $('.zx-progress');
  const marks = sections.map((section) => document.getElementById(section.id));
  let lastY = scrollY;
  let active = -2;
  let queued = false;

  const measure = () => {
    queued = false;
    const y = scrollY;
    const span = root.scrollHeight - innerHeight;
    // 直接写在进度线上。写成根元素上的变量的话，每滚一帧整页的样式都要重算一遍（实测 7 到 29 毫秒）
    progress.style.scale = `${span > 0 ? Math.min(1, y / span) : 0} 1`;
    root.classList.toggle('zx-past', head.getBoundingClientRect().bottom < headerHeight);
    if (Math.abs(y - lastY) > 6) {
      root.classList.toggle('zx-away', y > lastY && y > 240);
      lastY = y;
    }
    // 滚到页面底部时，最后一节就是当前这一节：它可能很短，标题永远到不了视口上沿
    const atEnd = span > 0 && y >= span - 1;
    const index = atEnd
      ? marks.length - 1
      : marks.findLastIndex((mark) => mark.getBoundingClientRect().top < headerHeight + 96);
    if (index === active) return;
    active = index;
    activeId = sections[index]?.id;
    paintActive();
    onSection(sections[index]);
  };

  addEventListener(
    'scroll',
    () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(measure);
    },
    { passive: true, signal: pageSignal() }
  );
  onClear(() => root.classList.remove('zx-past', 'zx-away')); // 下一页从顶上开始：页眉露出来，书眉藏起来
  measure();
}

function setRunningHead(text) {
  $('.zx-running').textContent = text;
}

// —— seal.js ——
/* 印章：读完一讲盖一枚。四个字按传统顺序排成两列，先右后左。
 * 滤镜让边缘略微不齐、印面带一点飞白，像真的按在纸上。 */


function seal(text, fresh = false) {
  const [a, b, c, d] = text;
  return parse(`<svg class="zx-seal${fresh ? ' is-fresh' : ''}" viewBox="0 0 100 100" role="img" aria-label="${text}">
<filter id="zx-ink" x="-10%" y="-10%" width="120%" height="120%">
<feTurbulence type="fractalNoise" baseFrequency="0.07" numOctaves="2" seed="4" result="warp"/>
<feDisplacementMap in="SourceGraphic" in2="warp" scale="3" result="edge"/>
<feTurbulence type="fractalNoise" baseFrequency="1.3" numOctaves="1" seed="9"/>
<feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -8 5.5"/>
<feComposite in="edge" operator="in"/>
</filter>
<g filter="url(#zx-ink)">
<rect x="7" y="7" width="86" height="86" rx="10"/>
<text x="69" y="45">${a}</text><text x="69" y="81">${b}</text><text x="31" y="45">${c}</text><text x="31" y="81">${d}</text>
</g>
</svg>`);
}

// —— stairs.js ——
/* 阶梯的几何：分几段、每段几级、每级多高、哪一级是平台。纯计算，不碰页面，可以直接在 Node 里测试。 */

const FLIGHT_MAX = 16; // 一段阶梯最多这么多级；讲数再多，就平分成几段，一段排一行
const FLIGHT_RISE = 88; // 一段阶梯一共升这么高（像素）：每一级的高度由它平分，取整
const RISE_RANGE = [4, 24]; // 每一级最矮、最高是多少

/**
 * units 是每一讲所属的单元（按讲次的先后）。返回：
 *   flights 分几段；size 每段几级（最后一段可能少几级）；rise 每一级升多高（像素）；
 *   steps 每一讲的 { level: 它是这一段里的第几级（从 0 数）, landing: 是不是平台 }。
 * 平台是一个单元的最后一级；一段的最后一级后面没有台阶了，不算平台。
 */
function stairPlan(units) {
  const flights = Math.ceil(units.length / FLIGHT_MAX);
  const size = Math.ceil(units.length / flights);
  const [lowest, highest] = RISE_RANGE;
  return {
    flights,
    size,
    rise: Math.max(lowest, Math.min(highest, Math.floor(FLIGHT_RISE / size))),
    steps: units.map((unit, index) => {
      const level = index % size;
      const last = level === size - 1 || index === units.length - 1;
      return { level, landing: !last && units[index + 1] !== unit };
    })
  };
}

// —— note-commands.js ——
/** 按本机 Typora 1.14.18 方向计算升降级后的标题级别（0 表示正文段落）。 */
function nextHeadingLevel(current, direction) {
  if (direction === 'heading-up') return current === 0 ? 6 : Math.max(1, current - 1);
  return current === 0 || current === 6 ? 0 : current + 1;
}

/** 允许网页、邮箱与课程内相对/锚点链接（与 noteEditor.linkAllowed 对齐）。 */
function isAllowedNoteLink(address) {
  const raw = String(address ?? '').trim();
  if (!raw || /[\u0000-\u0020\u007f<>]/.test(raw)) return false;
  return (
    /^(?:https?:\/\/|mailto:)/i.test(raw) ||
    /^(?:[a-z0-9][a-z0-9-]*\.html(?:#[a-z][a-z0-9-]*)?|#[a-z][a-z0-9-]*)$/.test(raw)
  );
}

function noteShortcut(event) {
  if (event.isComposing || event.keyCode === 229) return undefined;
  const key = event.key.toLowerCase();
  const mod = event.ctrlKey || event.metaKey;
  if (event.altKey && event.shiftKey && !mod) {
    if (key === 't' || event.code === 'KeyT') return 'table';
    if (key === '5' || event.code === 'Digit5') return 'strike';
    if (key === 'm' || event.code === 'KeyM') return 'inline-math';
    return undefined;
  }
  if (!mod || event.altKey) return undefined;
  if (!event.shiftKey) {
    if (/^[0-6]$/.test(key)) return `heading-${key}`;
    if (event.code === 'Backslash' || key === '\\') return 'clear-format';
    return {
      '/': 'mode',
      k: 'link',
      t: 'table',
      b: 'bold',
      i: 'italic',
      s: 'save',
      '=': 'heading-up',
      '-': 'heading-down'
    }[key];
  }
  return (
    { k: 'code', m: 'math', q: 'quote', h: 'hr' }[key] ??
    { BracketLeft: 'ordered', BracketRight: 'unordered', Backquote: 'inline-code' }[event.code]
  );
}

const insertionCommands = [
  ['link', '链接', 'Ctrl+K', true],
  ['inline-math', '行内公式', 'Alt+Shift+M', true],
  ['strike', '删除线', 'Alt+Shift+5', true],
  ['clear-format', '清除格式', 'Ctrl+\\', true],
  ['table', '表格', 'Alt+Shift+T / Ctrl+T', false],
  ['code', '代码块', 'Ctrl+Shift+K', false],
  ['math', '公式块', 'Ctrl+Shift+M', false],
  ['hr', '分隔线', 'Ctrl+Shift+H', false],
  ['mermaid', 'Mermaid 图', '', false]
];

const prefToggles = [
  ['noteCodeWrap', '代码折行', '代码块与源码自动折行'],
  ['noteCodeNumbers', '代码行号', '显示代码与源码行号']
];

function insertionToolbar(apply, insertLink, restoreFocus, editorPrefs = null) {
  const url = h('input', {
    'aria-label': '链接地址',
    type: 'text',
    required: true,
    placeholder: 'https://…、#锚点 或 02-xxx.html#锚点'
  });
  const cancel = h('button.zx-btn', { type: 'button' }, '取消');
  const linkForm = h(
    'form.zx-note-link-form',
    { hidden: true },
    url,
    h('button.zx-btn', { type: 'submit' }, '插入链接'),
    cancel
  );
  const prefButtons = editorPrefs
    ? prefToggles.map(([key, label, hint]) => {
        const button = h(
          'button.zx-btn',
          {
            type: 'button',
            'data-note-pref': key,
            'aria-pressed': String(editorPrefs.get(key)),
            title: hint
          },
          label
        );
        button.addEventListener('click', () => {
          const next = !editorPrefs.get(key);
          editorPrefs.set(key, next);
          button.setAttribute('aria-pressed', String(next));
        });
        return button;
      })
    : [];
  const summary = h('summary', null, '插入');
  const choices = h(
    'details.zx-note-insert',
    null,
    summary,
    h(
      'div',
      null,
      insertionCommands.map(([command, label, hint, inline]) => {
        const button = h(
          'button.zx-btn',
          {
            type: 'button',
            'data-note-command': command,
            'data-inline-safe': inline ? '1' : '0',
            title: hint || label
          },
          label
        );
        button.addEventListener('click', () => {
          choices.open = false;
          apply(command);
        });
        return button;
      }),
      prefButtons
    )
  );
  function closeLink(refocus = false) {
    if (linkForm.hidden) return false;
    linkForm.hidden = true;
    if (refocus) restoreFocus?.();
    return true;
  }
  cancel.addEventListener('click', () => closeLink(true));
  linkForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (insertLink(url.value.trim())) closeLink(true);
  });
  function openLink() {
    choices.open = false;
    linkForm.hidden = false;
    url.value = '';
    url.focus({ preventScroll: true });
  }
  function inlineOnly(value) {
    for (const button of choices.querySelectorAll('[data-note-command]')) {
      button.hidden = value && button.dataset.inlineSafe !== '1';
    }
  }
  function closeChoices(refocus = false) {
    if (!choices.open) return false;
    choices.open = false;
    if (refocus) summary.focus({ preventScroll: true });
    return true;
  }
  function syncPrefs() {
    if (!editorPrefs) return;
    for (const button of prefButtons) {
      button.setAttribute('aria-pressed', String(editorPrefs.get(button.dataset.notePref)));
    }
  }
  return {
    choices,
    linkForm,
    openLink,
    closeLink,
    closeChoices,
    inlineOnly,
    syncPrefs,
    clear: () => {
      choices.open = false;
      linkForm.hidden = true;
    }
  };
}

function stripInlineFormatting(text) {
  return text.replace(/\[([^\]]+)\]\((?:<[^>]+>|[^)]+)\)/g, '$1').replace(/(\*\*|__|~~|\*|_|`)/g, '');
}

/** 计算源码模式下的替换区间与文本（供 textarea 回退与 CodeMirror 6 源码编辑器共用）。 */
function computeSourceEdit(value, start, end, command, address) {
  const selected = value.slice(start, end);
  const fence = (language, body) => {
    let length = 3;
    for (const [run] of selected.matchAll(/~+/g)) length = Math.max(length, run.length + 1);
    const delimiter = '~'.repeat(length);
    return `\n\n${delimiter}${language}\n${body}\n${delimiter}\n\n`;
  };
  const inline = {
    bold: `**${selected || '文字'}**`,
    italic: `*${selected || '文字'}*`,
    strike: `~~${selected || '文字'}~~`,
    'inline-code': '\x60' + (selected || 'code') + '\x60',
    'inline-math': '$' + (selected || 'x') + '$',
    'clear-format': selected ? stripInlineFormatting(selected) : undefined,
    link: `[${(selected || address || '').replace(/[\\[\]]/g, '\\$&')}](<${address}>)`
  };
  const block = {
    table: '\n\n| 列 1 | 列 2 |\n| --- | --- |\n|  |  |\n\n',
    code: fence('', selected),
    math: `\n\n$$\n${selected}\n$$\n\n`,
    hr: '\n\n---\n\n',
    mermaid: fence('mermaid', 'flowchart LR\n  A[开始] --> B[完成]'),
    quote: selected
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n'),
    ordered: selected
      .split('\n')
      .map((line, index) => `${index + 1}. ${line}`)
      .join('\n'),
    unordered: selected
      .split('\n')
      .map((line) => `- ${line}`)
      .join('\n')
  };
  let from = start;
  let to = end;
  let replacement = inline[command] ?? block[command];
  if (command === 'clear-format' && !selected) {
    from = value.lastIndexOf('\n', start - 1) + 1;
    const lineEnd = value.indexOf('\n', end);
    to = lineEnd < 0 ? value.length : lineEnd;
    replacement = stripInlineFormatting(value.slice(from, to).replace(/^#{1,6} /, ''));
  }
  if (command.startsWith('heading-')) {
    from = value.lastIndexOf('\n', start - 1) + 1;
    const lineEnd = value.indexOf('\n', end);
    to = lineEnd < 0 ? value.length : lineEnd;
    const line = value.slice(from, to);
    const match = line.match(/^(#{1,6}) /);
    const current = match ? match[1].length : 0;
    const level =
      command === 'heading-up' || command === 'heading-down'
        ? nextHeadingLevel(current, command)
        : Number(command.slice(8));
    replacement = (level ? '#'.repeat(level) + ' ' : '') + line.replace(/^#{1,6} /, '');
  }
  return replacement === undefined ? null : { from, to, replacement };
}

function insertSourceCommand(area, command, address) {
  const edit = computeSourceEdit(area.value, area.selectionStart, area.selectionEnd, command, address);
  if (!edit) return false;
  area.focus({ preventScroll: true });
  area.setSelectionRange(edit.from, edit.to);
  if (!document.execCommand('insertText', false, edit.replacement)) {
    area.setRangeText(edit.replacement, edit.from, edit.to, 'end');
    area.dispatchEvent(new Event('input', { bubbles: true }));
  }
  return true;
}

// —— note-composer.js ——
const INLINE_SAFE_COMMANDS = new Set([
  'bold',
  'italic',
  'strike',
  'inline-code',
  'inline-math',
  'link',
  'clear-format'
]);

function noteButton(label, attrs = {}) {
  return h('button.zx-btn', { type: 'button', ...attrs }, label);
}

function noteTheme(value, changed) {
  const select = h('select.zx-note-theme', { 'aria-label': '笔记主题' }, [
    h('option', { value: 'book' }, '跟随正文主题'),
    h('option', { value: 'latex' }, 'LaTeX 浅色'),
    h('option', { value: 'latex-dark' }, 'LaTeX Dark')
  ]);
  select.value = value || 'book';
  select.addEventListener('change', () => changed(select.value));
  return select;
}

function createNoteComposer({ change, mismatch, message, composition, flush, save, editorPrefs }) {
  const richButton = noteButton('即时排版', { 'aria-pressed': 'true' });
  const sourceButton = noteButton('Markdown', { 'aria-pressed': 'false' });
  const previewButton = noteButton('预览', { 'aria-pressed': 'false', hidden: true });
  const area = h('textarea.zx-notes', {
    'aria-label': '笔记 Markdown 源码',
    placeholder: '写下要点、疑问或推导。'
  });
  const cmHost = h('div.zx-note-cm', { hidden: true });
  const preview = h('div.zx-note-preview', { hidden: true, tabindex: '0', 'aria-label': '笔记预览' });
  const pending = h('p.zx-note-loading', { role: 'status', hidden: true }, '正在打开笔记…');
  const rich = h('div.zx-note-rich', { hidden: true });

  let source = '';
  let mode = 'rich';
  let active = false;
  let composingInput = false;
  let currentEditor;
  let currentSourceEditor;
  let editorWork = Promise.resolve();
  let renderSerial = 0;
  let needsFocus = false;
  let sourceCaret;
  let inlineOnly = false;
  let mismatchPaused = false;

  function focusActiveEditor() {
    if (mode === 'rich') currentEditor?.focus();
    else if (mode === 'source') {
      if (currentSourceEditor) currentSourceEditor.focus();
      else area.focus({ preventScroll: true });
    } else preview.focus({ preventScroll: true });
  }

  const inserts = insertionToolbar(
    runCommand,
    (address) => {
      if (!isAllowedNoteLink(address)) {
        message('请输入完整的网页、邮箱或课程内链接（如 #锚点、02-xxx.html#锚点）');
        return false;
      }
      return applyCommand('link', address);
    },
    focusActiveEditor,
    editorPrefs
  );
  const el = h(
    'div.zx-note-composer',
    null,
    h('div.zx-note-tools', null, richButton, sourceButton, previewButton, inserts.choices),
    inserts.linkForm,
    h('div.zx-note-surface', null, area, cmHost, rich, preview, pending)
  );

  function controls() {
    richButton.setAttribute('aria-pressed', String(mode === 'rich'));
    sourceButton.setAttribute('aria-pressed', String(mode === 'source'));
    previewButton.hidden = mode === 'rich';
    inserts.choices.hidden = mode === 'preview';
    previewButton.setAttribute('aria-pressed', String(mode === 'preview'));
  }

  function paintTextareaFallback() {
    cmHost.hidden = true;
    area.value = source;
    area.hidden = false;
    if (sourceCaret !== undefined) {
      const position = source.slice(0, sourceCaret).replace(/\r\n?/g, '\n').length;
      area.setSelectionRange(position, position);
      sourceCaret = undefined;
    }
    if (needsFocus) area.focus({ preventScroll: true });
  }

  function paintSource(current) {
    if (ZHIXU.noteEditor?.mountSource) {
      area.hidden = true;
      cmHost.hidden = false;
      try {
        const cm = ZHIXU.noteEditor.mountSource(cmHost, source, {
          caret: sourceCaret,
          codeWrap: editorPrefs ? editorPrefs.get('noteCodeWrap') : true,
          codeNumbers: editorPrefs ? editorPrefs.get('noteCodeNumbers') : true,
          changed(next) {
            if (current() && currentSourceEditor === cm) changeText(next);
          }
        });
        sourceCaret = undefined;
        currentSourceEditor = cm;
        if (needsFocus) cm.focus();
        return;
      } catch {
        currentSourceEditor = undefined;
      }
    }
    paintTextareaFallback();
  }

  function paint() {
    const serial = ++renderSerial;
    const current = () => active && serial === renderSerial;
    controls();
    area.hidden = cmHost.hidden = rich.hidden = preview.hidden = pending.hidden = true;
    const oldEditor = currentEditor;
    const oldSource = currentSourceEditor;
    currentEditor = undefined;
    currentSourceEditor = undefined;
    editorWork = editorWork
      .then(() => {
        oldSource?.destroy();
        return oldEditor?.destroy();
      })
      .then(async () => {
        if (!current()) return;
        if (mode === 'source') {
          if (!ZHIXU.noteEditor?.mountSource) {
            try {
              await ZHIXU.need('noteEditor');
            } catch {
              // Fall back cleanly to plain <textarea> when editor bundle fails to load.
            }
            if (!current()) return;
          }
          paintSource(current);
          return;
        }
        pending.hidden = false;
        await ZHIXU.need('noteEditor');
        if (!current()) return;
        pending.hidden = true;
        if (mode === 'preview') {
          ZHIXU.noteEditor.preview(preview, source);
          preview.hidden = false;
          if (needsFocus) preview.focus({ preventScroll: true });
          return;
        }

        rich.hidden = false;
        const editor = await ZHIXU.noteEditor.mount(rich, source, {
          inlineOnly,
          codeWrap: editorPrefs ? editorPrefs.get('noteCodeWrap') : true,
          openLink: () => inserts.openLink(),
          changed() {
            if (!current() || !currentEditor) return;
            const res = currentEditor.readSafe
              ? currentEditor.readSafe()
              : { ok: true, markdown: currentEditor.read() };
            if (!res.ok || mismatchPaused) {
              mismatchPaused = true;
              source = res.markdown;
              mismatch?.(res.markdown, res.ok ? 'awaiting-source-review' : res.reason);
              return;
            }
            changeText(res.markdown);
          },
          source(next, caret, holdAutosave = false) {
            if (!current()) return;
            sourceCaret = caret;
            if (holdAutosave || mismatchPaused) {
              mismatchPaused = true;
              source = next;
              mismatch?.(next, 'source-handoff');
              selectMode('source');
              return;
            }
            changeText(next);
            selectMode('source');
            message('已在 Markdown 源码中保留原文');
          },
          message
        });
        if (!current()) {
          await editor?.destroy();
          return;
        }
        if (!editor) {
          mode = 'source';
          controls();
          rich.hidden = true;
          paintSource(current);
          message(
            mismatchPaused
              ? '已保留当前草稿并暂停自动保存，请在 Markdown 源码中核对并确认后保存。'
              : '该笔记含有需在 Markdown 源码中编辑的内容'
          );
          return;
        }
        currentEditor = editor;
        if (needsFocus) editor.focus();
      })
      .catch(() => {
        if (!current()) return;
        mode = 'source';
        controls();
        pending.hidden = rich.hidden = true;
        paintTextareaFallback();
        message(
          mismatchPaused
            ? '已保留当前草稿并暂停自动保存，请在 Markdown 源码中核对并确认后保存。'
            : '即时排版无法打开，仍可编辑 Markdown'
        );
      });
  }

  function changeText(text) {
    if (source === text) return;
    source = text;
    if (mismatchPaused) {
      mismatch?.(text, 'source-edit-pending-confirm');
      return;
    }
    change(text);
  }

  function selectMode(next) {
    if (composingInput) {
      message('请先完成当前输入');
      return;
    }
    if (mode === next) return;
    inserts.clear();
    if (!mismatchPaused) flush();
    mode = next;
    needsFocus = true;
    paint();
    if (mismatchPaused && next === 'source') {
      message('已保留当前草稿并暂停自动保存，核对并点击确认或按 Ctrl+S 后保存。');
    }
  }

  function start(text, preferredMode = mode, focus = false, singleParagraph = false, { blocked = false } = {}) {
    source = text;
    sourceCaret = undefined;
    mismatchPaused = Boolean(blocked);
    active = true;
    mode = preferredMode;
    needsFocus = focus;
    inlineOnly = singleParagraph;
    inserts.inlineOnly(singleParagraph);
    inserts.clear();
    el.hidden = false;
    paint();
  }

  function stop() {
    active = false;
    el.hidden = true;
    composingInput = false;
    inserts.clear();
    paint();
  }

  function applyCommand(command, address) {
    if (mode === 'rich') return currentEditor?.act(command, address) ?? false;
    if (mode === 'source') {
      if (currentSourceEditor) {
        const { value, from, to } = currentSourceEditor.selection();
        const edit = computeSourceEdit(value, from, to, command, address);
        if (!edit) return false;
        currentSourceEditor.replace(edit.from, edit.to, edit.replacement);
        return true;
      }
      return insertSourceCommand(area, command, address);
    }
    return false;
  }

  function runCommand(command) {
    if (composingInput) return message('请先完成当前输入');
    if (command === 'mode') return selectMode(mode === 'rich' ? 'source' : 'rich');
    if (command === 'save') return save();
    if (mode === 'preview') return;
    if (command === 'link') return inserts.openLink();
    if (inlineOnly && !INLINE_SAFE_COMMANDS.has(command)) return message('段落改写支持行内格式');
    if (!applyCommand(command)) message('此处无法插入，请把光标移到正文');
  }

  /** 分层关闭编辑器内部浮层，返回 true 表示本次 Esc 已被内层消费，外层笔记框保持打开。 */
  function dismissLayer() {
    if (inserts.closeLink(true)) return true;
    if (inserts.closeChoices(true)) return true;
    if (mode === 'rich') {
      const visible = (node) =>
        node && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden';
      const slash = rich.querySelector('.milkdown-slash-menu[data-show="true"]');
      if (visible(slash)) {
        if (!currentEditor?.dismiss?.('slash')) slash.setAttribute('data-show', 'false');
        currentEditor?.focus();
        return true;
      }
      const list = rich.querySelector(
        '.milkdown-code-block .language-picker.show, .milkdown-code-block [role="listbox"]'
      );
      if (visible(list)) {
        const trigger = list.closest('.milkdown-code-block')?.querySelector('.language-button');
        if (trigger) {
          trigger.click();
          trigger.focus({ preventScroll: true });
        } else {
          list.classList.remove('show');
          currentEditor?.focus();
        }
        queueMicrotask(() => {
          if (!rich.contains(document.activeElement)) {
            if (trigger?.isConnected) trigger.focus({ preventScroll: true });
            else currentEditor?.focus();
          }
        });
        return true;
      }
      const latexEdit = rich.querySelector(
        '.milkdown-latex-inline-edit[data-show="true"], .milkdown-latex-inline-edit'
      );
      if (visible(latexEdit) && (latexEdit.dataset.show === 'true' || latexEdit.contains(document.activeElement))) {
        const cancelBtn = latexEdit.querySelector('.cancel-button, [data-action="cancel"]');
        if (cancelBtn) cancelBtn.click();
        else latexEdit.setAttribute('data-show', 'false');
        currentEditor?.focus();
        return true;
      }
      const linkEdit = rich.querySelector(
        '.milkdown-link-edit[data-show="true"], .milkdown-link-preview[data-show="true"]'
      );
      if (visible(linkEdit)) {
        linkEdit.setAttribute('data-show', 'false');
        currentEditor?.focus();
        return true;
      }
    }
    return false;
  }

  el.addEventListener(
    'keydown',
    (event) => {
      if (composingInput) return;
      const inLinkForm = inserts.linkForm.contains(event.target);
      if (inLinkForm) return;
      const inToolbar = Boolean(event.target.closest('.zx-note-tools'));
      const fromEditor =
        event.target === area ||
        cmHost.contains(event.target) ||
        rich.contains(event.target) ||
        event.target === preview;
      if (!fromEditor && !inToolbar) return;
      const command = noteShortcut(event);
      if (!command) return;
      if (mode === 'preview' && !['mode', 'save'].includes(command)) return;
      if (inToolbar && !['link', 'mode', 'save'].includes(command)) return;
      // Rich mode's nested CodeMirror owns ordinary edits inside a fenced code block.
      if (
        mode === 'rich' &&
        event.target.closest('.zx-note-rich') &&
        event.target.closest('.cm-editor') &&
        !['mode', 'save'].includes(command)
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      runCommand(command);
    },
    true
  );

  area.addEventListener('input', () => changeText(area.value));
  el.addEventListener(
    'compositionstart',
    () => {
      composingInput = true;
      composition(true);
    },
    true
  );
  el.addEventListener(
    'compositionend',
    () => {
      // The editor gets the final input event before the next task.
      const serial = renderSerial;
      setTimeout(() => {
        if (serial !== renderSerial) return;
        composingInput = false;
        composition(false);
      }, 0);
    },
    true
  );
  richButton.addEventListener('click', () => selectMode('rich'));
  sourceButton.addEventListener('click', () => selectMode('source'));
  previewButton.addEventListener('click', () => selectMode(mode === 'preview' ? 'source' : 'preview'));

  return {
    el,
    start,
    stop,
    focus: focusActiveEditor,
    dismissLayer,
    openSource: () => selectMode('source'),
    clearMismatch() {
      mismatchPaused = false;
    },
    retheme: () => currentSourceEditor?.retheme?.(),
    syncPrefs() {
      inserts.syncPrefs();
      const next = {
        codeWrap: editorPrefs ? editorPrefs.get('noteCodeWrap') : true,
        codeNumbers: editorPrefs ? editorPrefs.get('noteCodeNumbers') : true
      };
      currentSourceEditor?.setPrefs?.(next);
      currentEditor?.setPrefs?.(next);
    },
    editing: () => active && mode !== 'preview',
    mode: () => mode,
    isComposing: () => composingInput
  };
}

// —— note-drafts.js ——
/* Only drafts that need recovery live here. Learning-record and annotation backups contain saved records. */

const draftKey = `zhixu:drafts:${course.id}`;
const sessionDrafts = new Map(ZHIXU.read(draftKey, 'sessionStorage') ?? []);

const recoverNote = (key) => sessionDrafts.get(key);
const recoveredNotes = () => [...sessionDrafts.values()];
const sameNoteTarget = (one, other) =>
  one.file === other.file && JSON.stringify(one.anchor) === JSON.stringify(other.anchor);

function keepNoteDraft(state) {
  const { key, target, base, markdown, blocked } = state;
  const entry = blocked ? { key, target, base, markdown, blocked: true } : { key, target, base, markdown };
  sessionDrafts.set(key, entry);
  return ZHIXU.write(draftKey, [...sessionDrafts], 'sessionStorage');
}

function dropNoteDraft(key) {
  if (sessionDrafts.delete(key)) ZHIXU.write(draftKey, [...sessionDrafts], 'sessionStorage');
}

const FENCE_RE = /^ {0,3}(`{3,}|~{3,}|\${2,})(.*)$/;
const ATX_RE = /^( {0,3})(#{1,6})(?:([ \t]+)(.*)|[ \t]*)$/;
const SETEXT_RE = /^ {0,3}(=+|-+)[ \t]*$/;
const NON_SETEXT_LEADER =
  /^(?:[ \t]*$| {4,}|\t| {0,3}(?:#{1,6}(?![^ \t])|>|[-+*][ \t]|\d{1,9}[.)][ \t]|`{3,}|~{3,}|\${2,}|\[(?:\\.|[^\]\\])+\]:))/;
const DEF_FOOTNOTE_RE = /^( {0,3})\[\^([^\]\s]+)\]:(.*)$/;
const DEF_REF_RE = /^( {0,3})\[((?!\^)(?:\\.|[^\]\\])+)\]:([ \t]*\S.*)$/;
const DEF_REF_HEAD_RE = /^( {0,3})\[((?!\^)(?:\\.|[^\]\\])+)\]:([ \t]*)$/;
/** CommonMark 0.31.2 §4.6 第 1–5 类可跨空行 HTML 块起止规则。 */
const HTML_BLOCK_RULES = [
  { open: /^ {0,3}<(?:pre|script|style|textarea)(?:$|[\t >])/i, close: /<\/(?:pre|script|style|textarea)>/i },
  { open: /^ {0,3}<!--/, close: /-->/ },
  { open: /^ {0,3}<\?/, close: /\?>/ },
  { open: /^ {0,3}<![A-Za-z]/, close: />/ },
  { open: /^ {0,3}<!\[CDATA\[/, close: /\]\]>/ }
];
const normRef = (label) =>
  label
    .replace(/[\t\n\r ]+/g, ' ')
    .replace(/^ | $/g, '')
    .toLowerCase()
    .toUpperCase();
const isEscapedAt = (text, index) => {
  let slashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i -= 1) slashes += 1;
  return slashes % 2 === 1;
};

function findUnescapedDollarRun(text, minLen) {
  for (let i = 0; i < text.length;) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] === '$') {
      let end = i;
      while (end < text.length && text[end] === '$') end += 1;
      if (end - i >= minLen) return end;
      i = end;
      continue;
    }
    i += 1;
  }
  return -1;
}

function replaceOutsideInlineCode(line, transform) {
  let out = '';
  let i = 0;
  let plainStart = 0;
  while (i < line.length) {
    if (line[i] === '`') {
      let tickEnd = i;
      while (tickEnd < line.length && line[tickEnd] === '`') tickEnd += 1;
      const run = line.slice(i, tickEnd);
      const close = line.indexOf(run, tickEnd);
      if (close !== -1) {
        out += transform(line.slice(plainStart, i));
        out += line.slice(i, close + run.length);
        i = close + run.length;
        plainStart = i;
        continue;
      }
      i = tickEnd;
      continue;
    }
    i += 1;
  }
  return out + transform(line.slice(plainStart));
}

/**
 * 隔离单条 Markdown 正文（C5）：
 * 1. 未闭合围栏用更长 ~~~markdown 整条包裹，避免吞掉后续条目；
 * 2. 将正文中的 ATX / Setext 标题整体下移到 baseDepth 之下（封顶 H6）；
 * 3. 当提供 scopeId 时，对条目内定义的引用链接 [id]: 与脚注 [^id]: 做命名空间消歧。
 */
function isolateMarkdownBody(raw, baseDepth = 2, scopeId = '') {
  const astIsolate = globalThis.ZHIXU?.noteEditor?.isolateMarkdown;
  if (typeof astIsolate === 'function') return astIsolate(raw, baseDepth, scopeId);
  const markdown = String(raw ?? '').replace(/\r\n?/g, '\n');
  const lines = markdown.split('\n');
  let open;
  let htmlClose;
  const fencedFlags = [];
  for (const line of lines) {
    if (!open && htmlClose) {
      fencedFlags.push(true);
      if (htmlClose.test(line)) htmlClose = undefined;
      continue;
    }
    if (!open) {
      const rule = HTML_BLOCK_RULES.find((item) => item.open.test(line));
      if (rule) {
        fencedFlags.push(true);
        if (!rule.close.test(line)) htmlClose = rule.close;
        continue;
      }
    }
    const match = line.match(FENCE_RE);
    if (match) {
      if (open) {
        fencedFlags.push(true);
        if (match[1][0] === open[0] && match[1].length >= open.length && !match[2].trim()) open = undefined;
        continue;
      }
      if (match[1][0] === '$') {
        const tail = match[2];
        if (!tail.trim()) {
          open = match[1];
          fencedFlags.push(true);
          continue;
        }
        const closeEnd = findUnescapedDollarRun(tail, match[1].length);
        if (closeEnd !== -1) {
          // Pair any additional unescaped $$ runs on the same line (e.g. "$$x^2$$ and $$y^2" leaves an open fence).
          let pos = closeEnd;
          let unclosedRun;
          while (pos < tail.length) {
            const nextOpen = findUnescapedDollarRun(tail.slice(pos), 2);
            if (nextOpen === -1) break;
            let runStart = pos + nextOpen - 1;
            while (runStart > pos && tail[runStart - 1] === '$') runStart -= 1;
            const run = tail.slice(runStart, pos + nextOpen);
            const afterOpen = pos + nextOpen;
            const nextClose = findUnescapedDollarRun(tail.slice(afterOpen), run.length);
            if (nextClose === -1) {
              if (!/^\d/.test(tail.slice(afterOpen).trim())) unclosedRun = run;
              break;
            }
            pos = afterOpen + nextClose;
          }
          if (unclosedRun) {
            open = unclosedRun;
            fencedFlags.push(true);
            continue;
          }
          const after = tail.slice(closeEnd).trim();
          fencedFlags.push(after.length === 0);
          continue;
        }
        if (/^\d/.test(tail.trim())) {
          fencedFlags.push(false);
          continue;
        }
        open = match[1];
        fencedFlags.push(true);
        continue;
      }
      if (match[1][0] === '~' || !match[2].includes(match[1][0])) {
        open = match[1];
        fencedFlags.push(true);
        continue;
      }
    }
    fencedFlags.push(Boolean(open));
  }
  if (open || htmlClose) {
    let longest = 2;
    for (const match of markdown.matchAll(/~+/g)) longest = Math.max(longest, match[0].length);
    const wrapper = '~'.repeat(longest + 1);
    return `${wrapper}markdown\n${markdown}\n${wrapper}`;
  }

  const shifted = [];
  let afterRefHead = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (fencedFlags[i]) {
      shifted.push({ text: line, code: true, fenced: true });
      afterRefHead = false;
      continue;
    }
    if (afterRefHead && /^\s*\S/.test(line)) {
      // Destination continuation line of a multi-line reference link definition ([id]:\n  https://...).
      shifted.push({ text: line, code: false, fenced: false, refDest: true });
      afterRefHead = false;
      continue;
    }
    afterRefHead = false;
    if (/^(?: {4}|\t)/.test(line)) {
      shifted.push({ text: line, code: true, fenced: false });
      continue;
    }
    if (SETEXT_RE.test(line) && shifted.length > 0) {
      let startIdx = shifted.length;
      while (startIdx > 0) {
        const prev = shifted[startIdx - 1];
        if (prev.code || prev.refDest || prev.heading || prev.setextBreak || NON_SETEXT_LEADER.test(prev.text)) break;
        startIdx -= 1;
      }
      if (startIdx < shifted.length) {
        const level = line.trim().startsWith('=') ? 1 : 2;
        const next = Math.min(6, baseDepth + level);
        const parts = shifted.splice(startIdx).map((item) => item.text.trim());
        const joined = parts.join(' ').replace(/(^|[ \t])(#+)$/, (_, space, hashes) => `${space}\\${hashes}`);
        shifted.push({ text: `${'#'.repeat(next)} ${joined}`, code: false, fenced: false, heading: true });
        continue;
      }
    }
    const atx = line.match(ATX_RE);
    if (atx) {
      const next = Math.min(6, baseDepth + atx[2].length);
      shifted.push({
        text: `${atx[1]}${'#'.repeat(next)}${atx[3] ?? ''}${atx[4] ?? ''}`,
        code: false,
        fenced: false,
        heading: true
      });
      continue;
    }
    if (DEF_REF_HEAD_RE.test(line)) afterRefHead = true;
    const isBreak = NON_SETEXT_LEADER.test(line) || DEF_REF_RE.test(line) || DEF_FOOTNOTE_RE.test(line);
    shifted.push({ text: line, code: false, fenced: false, setextBreak: isBreak });
  }

  if (!scopeId) return shifted.map(({ text }) => text).join('\n');

  const footnotes = new Set();
  const refs = new Map();
  for (let i = 0; i < shifted.length; i += 1) {
    const item = shifted[i];
    if (item.code) continue;
    const fn = item.text.match(DEF_FOOTNOTE_RE);
    if (fn) {
      footnotes.add(normRef(fn[2]));
      continue;
    }
    const rf = item.text.match(DEF_REF_RE);
    if (rf) {
      refs.set(normRef(rf[2]), rf[2].trim());
      continue;
    }
    const rfh = item.text.match(DEF_REF_HEAD_RE);
    if (rfh && i + 1 < shifted.length && !shifted[i + 1].code && /^\s*\S+/.test(shifted[i + 1].text)) {
      refs.set(normRef(rfh[2]), rfh[2].trim());
    }
  }
  if (!footnotes.size && !refs.size) return shifted.map(({ text }) => text).join('\n');

  const rewriteInline = (segment) => {
    let out = segment;
    if (footnotes.size) {
      out = out.replace(/\[\^([^\]\s]+)\]/g, (m, id) => (footnotes.has(normRef(id)) ? `[^${id}-${scopeId}]` : m));
    }
    if (refs.size) {
      out = out.replace(/\[((?:\\.|[^\]\\])+)\]\[((?:\\.|[^\]\\])*)\]/g, (m, text, label, offset, src) => {
        if (isEscapedAt(src, offset)) return m;
        const key = normRef(label || text);
        const rawDef = refs.get(key);
        if (!rawDef) return m;
        return label ? `[${text}][${label.trim()}-${scopeId}]` : `[${text}][${rawDef}-${scopeId}]`;
      });
      out = out.replace(/(?<!\])\[((?!\^)(?:\\.|[^\]\\\n])+)\](?![[(])/g, (m, label, offset, src) => {
        if (isEscapedAt(src, offset)) return m;
        const rawDef = refs.get(normRef(label));
        return rawDef ? `[${label}][${rawDef}-${scopeId}]` : m;
      });
    }
    return out;
  };

  return shifted
    .map((item) => {
      if (item.code || item.refDest) return item.text;
      const fn = item.text.match(DEF_FOOTNOTE_RE);
      if (fn) return `${fn[1]}[^${fn[2]}-${scopeId}]:${replaceOutsideInlineCode(fn[3], rewriteInline)}`;
      const rf = item.text.match(DEF_REF_RE);
      if (rf) return `${rf[1]}[${rf[2].trim()}-${scopeId}]:${rf[3]}`;
      const rfh = item.text.match(DEF_REF_HEAD_RE);
      if (rfh && refs.has(normRef(rfh[2]))) return `${rfh[1]}[${rfh[2].trim()}-${scopeId}]:${rfh[3]}`;
      return replaceOutsideInlineCode(item.text, rewriteInline);
    })
    .join('\n');
}

function noteMarkdownDocument(title, entries) {
  const heading = (text) => text.replace(/[\r\n]+/g, ' ').replace(/[\\*_`[\]<>]/g, '\\$&');
  const sections = entries.map(({ label, markdown }, index) => {
    const body = isolateMarkdownBody(markdown, 2, `e${index + 1}`);
    return `## ${heading(label)}\n\n${body}\n`;
  });
  return `# ${heading(title)}\n\n${sections.join('\n')}`;
}

// —— note-save.js ——
/** One editor, with its save operations bound to the immutable target they started on. */
function createNoteSave(onStatus, onSaved) {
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

// —— annotation-store.js ——
/* Paragraph/section annotations and personal paragraph revisions have transactional stores and format 1/2 backup. */

const readerDatabases = new Map();
const annotationIndex = 'annotations';
const revisionIndex = 'revisions';
const SOURCE_HASH_RE = /^v\d+:[a-z0-9]+x[a-z0-9]+x[a-z0-9]+$/;

function openReaderDatabase(bucket) {
  if (readerDatabases.has(bucket)) return readerDatabases.get(bucket);
  const work = new Promise((resolve, reject) => {
    const request = indexedDB.open(`zhixu-reader-${bucket}`, 1);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error('批注数据库正由其他页面使用'));
    };
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(bucket, { keyPath: ['course', 'id'] });
      store.createIndex('course', 'course');
      store.createIndex('lesson', ['course', 'file']);
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) {
        db.close();
        return;
      }
      db.onversionchange = () => {
        db.close();
        readerDatabases.delete(bucket);
      };
      resolve(db);
    };
  }).catch((error) => {
    readerDatabases.delete(bucket);
    throw error;
  });
  readerDatabases.set(bucket, work);
  return work;
}

async function readerTransaction(bucket, mode, requestFor, apply = (rows) => rows) {
  const db = await openReaderDatabase(bucket);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(bucket, mode);
    const store = tx.objectStore(bucket);
    let result;
    let failure;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('批注事务已取消'));
    const request = requestFor(store);
    request.onsuccess = () => {
      try {
        result = apply(request.result, store);
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
  });
}

const annotationTransaction = (mode, request, apply) => readerTransaction(annotationIndex, mode, request, apply);
const revisionTransaction = (mode, request, apply) => readerTransaction(revisionIndex, mode, request, apply);

const byCourse = (store) => store.index('course').getAll(course.id);
const byAnnotation = (id) => (store) => store.get([course.id, id]);

const listAnnotations = () => annotationTransaction('readonly', byCourse);
const readAnnotation = (id) => annotationTransaction('readonly', byAnnotation(id));
const listReaderRevisions = () => revisionTransaction('readonly', byCourse);

function lessonAnnotations(file) {
  return annotationTransaction('readonly', (store) => store.index('lesson').getAll([course.id, file]));
}

function annotationId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16).padStart(8, '0')).join('');
}

function withAnnotationRevision(row) {
  return { ...row, course: course.id, rev: annotationId() };
}

function saveAnnotation(target, base, markdown) {
  const { id, file, anchor } = target;
  return annotationTransaction('readwrite', byAnnotation(id), (existing, store) => {
    if ((existing?.rev ?? null) !== base) return { status: 'conflict' };
    const row = withAnnotationRevision({ id, file, anchor, markdown });
    store.put(row);
    return { status: 'saved', base: row.rev };
  });
}

function deleteAnnotation(id, base) {
  return annotationTransaction('readwrite', byAnnotation(id), (existing, store) => {
    if (!existing || existing.rev !== base) return false;
    store.delete([course.id, id]);
    return true;
  });
}

function clearAnnotations(snapshot) {
  const versions = new Map(snapshot.map((row) => [row.id, row.rev]));
  return annotationTransaction('readwrite', byCourse, (rows, store) => {
    if (rows.length !== versions.size || rows.some((row) => versions.get(row.id) !== row.rev)) return false;
    for (const row of rows) store.delete([course.id, row.id]);
    return true;
  });
}

function clearReaderRevisions(snapshot) {
  const versions = new Map(snapshot.map((row) => [row.id, row.rev]));
  return revisionTransaction('readwrite', byCourse, (rows, store) => {
    if (rows.length !== versions.size || rows.some((row) => versions.get(row.id) !== row.rev)) return false;
    for (const row of rows) store.delete([course.id, row.id]);
    return true;
  });
}

function annotationContent({ id, file, anchor, markdown }) {
  return { id, file, anchor, markdown };
}

function revisionContent({ id, file, anchor, markdown, baseSourceHash, hashVersion }) {
  const item = { id, file, anchor, markdown };
  if (typeof baseSourceHash === 'string' && baseSourceHash) {
    item.baseSourceHash = baseSourceHash;
    item.hashVersion = Number.isInteger(hashVersion) && hashVersion >= 1 ? hashVersion : 1;
  }
  return item;
}

/** 含个人改写时写出 format: 2，避免旧版导入器静默忽略改写；纯批注或显式降级写出兼容旧版的 format: 1。 */
function annotationBackup(rows, revisions = [], { pureV1 = false } = {}) {
  const annotations = rows.map(annotationContent);
  if (pureV1 || !revisions.length) {
    return { app: 'zhixu-annotations', format: 1, course: course.id, annotations };
  }
  return {
    app: 'zhixu-annotations',
    format: 2,
    course: course.id,
    annotations,
    revisions: revisions.map(revisionContent)
  };
}

function parseAnnotationAnchor(input, allowSection = true) {
  const { section, kind, block, quote, before, after, duplicated, uniqueContext, index, revision } = input ?? {};
  const kinds = allowSection ? ['section', 'p', 'li'] : ['p', 'li'];
  if (
    typeof section !== 'string' ||
    !/^[a-z][a-z0-9-]*$/.test(section) ||
    !kinds.includes(kind) ||
    typeof block !== 'string' ||
    !/^(?:[a-z][a-z0-9-]*)?$/.test(block) ||
    typeof quote !== 'string' ||
    !quote ||
    typeof before !== 'string' ||
    typeof after !== 'string' ||
    typeof duplicated !== 'boolean' ||
    typeof uniqueContext !== 'boolean' ||
    !Number.isSafeInteger(index) ||
    index < 0 ||
    typeof revision !== 'string' ||
    !/^[a-z0-9]+$/.test(revision)
  ) {
    throw new Error('批注或改写的位置不完整或格式无效');
  }
  return { section, kind, block, quote, before, after, duplicated, uniqueContext, index, revision };
}

function parseEntryList(list, label, { allowSection = true, allowHash = false } = {}) {
  const seen = new Set();
  return list.map((row) => {
    const { id, file, anchor, markdown, baseSourceHash, hashVersion } = row ?? {};
    if (
      typeof id !== 'string' ||
      !/^[a-f0-9]{32}$/.test(id) ||
      seen.has(id) ||
      typeof file !== 'string' ||
      !/^[a-z0-9][a-z0-9-]*\.html$/.test(file) ||
      typeof markdown !== 'string'
    ) {
      throw new Error(`备份含有重复或格式无效的${label}`);
    }
    seen.add(id);
    const parsed = { id, file, anchor: parseAnnotationAnchor(anchor, allowSection), markdown };
    if (allowHash && baseSourceHash !== undefined) {
      if (typeof baseSourceHash !== 'string' || !SOURCE_HASH_RE.test(baseSourceHash)) {
        throw new Error(`备份含有格式无效的${label}语义指纹`);
      }
      if (hashVersion !== undefined && (!Number.isSafeInteger(hashVersion) || hashVersion < 1)) {
        throw new Error(`备份含有无效的${label}指纹版本`);
      }
      parsed.baseSourceHash = baseSourceHash;
      parsed.hashVersion = hashVersion ?? 1;
    }
    return parsed;
  });
}

function parseAnnotationBackup(text) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error('这不是合法的 JSON 备份文件');
  }
  if (payload?.app !== 'zhixu-annotations' || !Array.isArray(payload.annotations)) {
    throw new Error('这不是知序的段落批注备份');
  }
  if (payload.format !== 1 && payload.format !== 2) {
    throw new Error(`不支持的批注备份版本（format: ${String(payload.format)}）`);
  }
  if (payload.format === 2 && !Array.isArray(payload.revisions)) {
    throw new Error('format 2 备份缺少有效的 revisions 列表');
  }
  if (payload.course !== course.id) throw new Error('这份批注备份属于另一门课');
  return {
    format: payload.format,
    annotations: parseEntryList(payload.annotations, '批注', { allowSection: true }),
    revisions:
      payload.format === 2
        ? parseEntryList(payload.revisions, '个人改写', { allowSection: false, allowHash: true })
        : []
  };
}

function planBucketImport(incoming, rows, normalize) {
  const previous = new Map(rows.map((row) => [row.id, row]));
  return incoming.map((content) => {
    const existing = previous.get(content.id);
    const same = existing && JSON.stringify(content) === JSON.stringify(normalize(existing));
    const status = same ? 'same' : existing ? 'conflict' : 'new';
    return { content, status, expected: existing?.rev ?? null, prior: existing ? { ...existing } : null };
  });
}

function planAnnotationImport(incoming, rows) {
  return planBucketImport(incoming, rows, annotationContent);
}

function canonicalRevisionFile(file) {
  const aliases = course.annotationAliases;
  return (aliases && Object.hasOwn(aliases, file) && aliases[file]) || file;
}

function revisionTargetKey(row) {
  const file = canonicalRevisionFile(row.file);
  const a = row.anchor;
  if (a.block) return JSON.stringify([file, a.kind, a.block]);
  if (!a.duplicated) return JSON.stringify([file, a.section, a.kind, a.quote]);
  return JSON.stringify([file, a.section, a.kind, a.quote, a.before, a.after, a.index]);
}

function sameRevisionBody(first, second) {
  return (
    first.markdown === second.markdown &&
    (first.baseSourceHash ?? '') === (second.baseSourceHash ?? '') &&
    (first.hashVersion ?? 1) === (second.hashVersion ?? 1)
  );
}

function planRevisionImport(incoming, rows) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const byKey = new Map();
  for (const row of rows) {
    const key = revisionTargetKey(row);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(row);
  }
  const claimed = new Map();
  return incoming.map((content) => {
    const key = revisionTargetKey(content);
    const exact = byId.get(content.id);
    const existingList = byKey.get(key) ?? [];
    const existing = exact ?? existingList[0];
    const priorClaimed = claimed.get(key) ?? [];
    const collectReplaceIds = (ids) => [...new Set(ids.filter((id) => id && id !== content.id))];
    const expectedRevs = existingList.map((row) => [row.id, row.rev]);
    if (exact && !existingList.some((row) => row.id === exact.id)) expectedRevs.push([exact.id, exact.rev]);
    if (existing) {
      const ref = priorClaimed.at(-1) ?? existing;
      const same =
        !priorClaimed.length && exact
          ? JSON.stringify(content) === JSON.stringify(revisionContent(existing))
          : sameRevisionBody(content, ref);
      const status = same ? 'same' : 'conflict';
      const replaceIds = collectReplaceIds([
        ...existingList.map((row) => row.id),
        existing.id,
        ...priorClaimed.map((row) => row.id)
      ]);
      if (!same) claimed.set(key, [...priorClaimed, content]);
      return {
        content,
        status,
        expectedId: existing.id,
        expected: existing.rev,
        expectedRevs,
        prior: { ...existing },
        replaceId: replaceIds[0] ?? null,
        replaceIds
      };
    }
    const duplicate = priorClaimed.at(-1);
    if (duplicate) {
      const same = sameRevisionBody(content, duplicate);
      const replaceIds = collectReplaceIds(priorClaimed.map((row) => row.id));
      if (!same) claimed.set(key, [...priorClaimed, content]);
      return {
        content,
        status: same ? 'same' : 'conflict',
        expectedId: content.id,
        expected: null,
        expectedRevs: [],
        prior: null,
        replaceId: replaceIds[0] ?? null,
        replaceIds
      };
    }
    claimed.set(key, [content]);
    return {
      content,
      status: 'new',
      expectedId: content.id,
      expected: null,
      expectedRevs: [],
      prior: null,
      replaceId: null,
      replaceIds: []
    };
  });
}

async function importReaderBackup(annotationPlan, revisionPlan, replaceConflicts) {
  const annWrites = annotationPlan.filter(
    ({ status }) => status === 'new' || (replaceConflicts && status === 'conflict')
  );
  const revWrites = revisionPlan.filter(
    ({ status }) => status === 'new' || (replaceConflicts && status === 'conflict')
  );
  const revVersionsMatch = (rows) => {
    const versions = new Map(rows.map((row) => [row.id, row.rev]));
    return revisionPlan.every(({ content, expectedId = content.id, expected, expectedRevs = [] }) => {
      if ((versions.get(expectedId) ?? null) !== expected) return false;
      if (expectedId !== content.id && versions.has(content.id)) return false;
      return expectedRevs.every(([id, rev]) => (versions.get(id) ?? null) === rev);
    });
  };

  if (revisionPlan.length && !revVersionsMatch(await listReaderRevisions())) return false;

  let appliedAnnotations = [];
  if (annotationPlan.length) {
    const annResult = await annotationTransaction('readwrite', byCourse, (rows, store) => {
      const versions = new Map(rows.map((row) => [row.id, row.rev]));
      if (annotationPlan.some(({ content, expected }) => (versions.get(content.id) ?? null) !== expected)) {
        return null;
      }
      const snapshot = [];
      for (const item of annWrites) {
        const nextRow = withAnnotationRevision(item.content);
        snapshot.push({ id: item.content.id, prior: item.prior, writtenRev: nextRow.rev });
        store.put(nextRow);
      }
      return snapshot;
    });
    if (annResult === null) return false;
    appliedAnnotations = annResult;
  }

  const rollbackAnnotations = async () => {
    if (!appliedAnnotations.length) return;
    await annotationTransaction('readwrite', byCourse, (rows, store) => {
      const current = new Map(rows.map((row) => [row.id, row.rev]));
      for (const { id, prior, writtenRev } of appliedAnnotations) {
        if (current.get(id) !== writtenRev) continue;
        if (prior) store.put(prior);
        else store.delete([course.id, id]);
      }
    });
  };

  if (revisionPlan.length) {
    let revOk = false;
    try {
      revOk = await revisionTransaction('readwrite', byCourse, (rows, store) => {
        if (!revVersionsMatch(rows)) return false;
        for (const { content, replaceId, replaceIds } of revWrites) {
          const toDelete = replaceIds?.length ? replaceIds : replaceId ? [replaceId] : [];
          for (const oldId of toDelete) {
            if (oldId && oldId !== content.id) store.delete([course.id, oldId]);
          }
          store.put(withAnnotationRevision(content));
        }
        return true;
      });
    } catch (error) {
      await rollbackAnnotations();
      throw error;
    }
    if (!revOk) {
      await rollbackAnnotations();
      return false;
    }
  }
  return true;
}

// —— annotation-targets.js ——
/* Snapshot the author's text before numbering, formula rendering and reader decorations. */

const skippedAnnotationContent = 'figure, table, pre, nav, .note, .answer, .quiz, .code-notes, .stepper, figcaption';
const skippedSemanticBlocks = 'figure, table, pre, nav, .answer, .quiz, .code-notes, .stepper, figcaption';
const PACKED_COURSE_HREF = /^#([a-z0-9][a-z0-9-]*\.html)(?:\/([a-z][a-z0-9-]*))?$/;
const normalizeQuote = (text) => text.replace(/\s+/g, ' ').trim();

/** 把单文件已路由的 #lesson.html/id 还原为规范的相对课程链接，确保双形态语义指纹与改写路由幂等一致。 */
function normalizeCourseHref(raw, currentFile = page.file) {
  const trimmed = (raw || '').trim();
  const packed = PACKED_COURSE_HREF.exec(trimmed);
  if (!packed) return trimmed;
  const [, targetFile, anchor] = packed;
  if (targetFile === currentFile) return anchor ? `#${anchor}` : targetFile;
  return anchor ? `${targetFile}#${anchor}` : targetFile;
}

/** 语义指纹：在自动编号与公式渲染前计算，对链接目标、行内旁注、公式源码与术语标记敏感，对图/节编号漂移不敏感。 */
function semanticSourceHash(element) {
  function encode(node) {
    if (node.nodeType === Node.TEXT_NODE) return `t:${node.nodeValue.replace(/\s+/g, ' ')}`;
    if (!(node instanceof Element) || node.matches(skippedSemanticBlocks)) return '';
    if (node.classList.contains('note')) return `n(${normalizeQuote(node.textContent)})`;
    if (node.classList.contains('math')) return `m(${node.textContent.trim()})`;
    const tag = node.localName;
    if (tag === 'br') return 'br';
    const inner = [...node.childNodes].map(encode).join('');
    if (tag === 'a') return `a(${normalizeCourseHref(node.getAttribute('href'))}):[${inner}]`;
    if (tag === 'dfn') return `dfn(${node.dataset.def || ''}):[${inner}]`;
    if (['mark', 'strong', 'b', 'em', 'i', 'del', 's', 'code', 'sub', 'sup', 'kbd', 'cite'].includes(tag)) {
      return `${tag}:[${inner}]`;
    }
    return inner;
  }
  const serialized = [...element.childNodes].map(encode).join('').trim();
  let h1 = 2166136261;
  let h2 = 2166136261 ^ 0x9e3779b9;
  for (let i = 0; i < serialized.length; i += 1) {
    const cp = serialized.charCodeAt(i);
    h1 = Math.imul(h1 ^ cp, 16777619);
    h2 = Math.imul(h2 ^ (cp + i), 16777619);
  }
  return `v1:${serialized.length.toString(36)}x${(h1 >>> 0).toString(36)}x${(h2 >>> 0).toString(36)}`;
}

function revisionSource(element) {
  const markers = { b: '**', strong: '**', i: '*', em: '*', del: '~~', s: '~~' };
  const escapeText = (text) => text.replace(/[\\`*_{}[\]<>$~#|]/g, '\\$&');
  function contents(node) {
    if (node.nodeType === Node.TEXT_NODE) return escapeText(node.nodeValue.replace(/\s+/g, ' '));
    if (!(node instanceof Element) || node.matches(skippedAnnotationContent)) return '';
    if (node.classList.contains('math')) return `$${node.textContent.trim()}$`;
    if (node.localName === 'br') return '  \n';
    const text = [...node.childNodes].map(contents).join('');
    if (node.localName === 'code') {
      let length = 1;
      for (const [run] of node.textContent.matchAll(/`+/g)) length = Math.max(length, run.length + 1);
      const fence = '`'.repeat(length);
      return `${fence}${length > 1 ? ' ' : ''}${node.textContent}${length > 1 ? ' ' : ''}${fence}`;
    }
    const rawHref = node.localName === 'a' && node.getAttribute('href');
    const href = rawHref ? normalizeCourseHref(rawHref) : '';
    const allowedHref =
      href &&
      (/^(?:https?:\/\/|mailto:)/i.test(href) ||
        /^(?:[a-z0-9-]+\.html(?:#[a-z][a-z0-9-]*)?|#[a-z][a-z0-9-]*)$/.test(href));
    if (allowedHref && !/[\s<>]/.test(href)) return `[${text || escapeText(href)}](<${href}>)`;
    const mark = Object.hasOwn(markers, node.localName) && markers[node.localName];
    if (mark && text.trim()) return text.replace(/\S(?:[\s\S]*\S)?/, (body) => mark + body + mark);
    return node.localName === 'p' ? ` ${text} ` : text;
  }
  return [...element.childNodes]
    .map(contents)
    .join('')
    .trim()
    .replace(/^(\d+)([.)]\s)/, '$1\\$2')
    .replace(/^([-+*]\s)/, '\\$1');
}

/** 自动编号填完空引用链接之后、旁注与公式增强之前调用，让个人改写初始稿直接带出“图 1-1 / 2.1 节”等可读标签。 */
function refreshRevisionSources(groups) {
  for (const group of groups) {
    for (const item of group.items) item.source = revisionSource(item.element);
  }
}

function quoteOf(element) {
  const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement.closest(skippedAnnotationContent) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  });
  let quote = '';
  while (text.nextNode()) quote += text.currentNode.nodeValue;
  return normalizeQuote(quote);
}

function annotationRevision(blocks) {
  const content = JSON.stringify(blocks.map(({ kind, quote, block }) => [kind, quote, block]));
  let hash = 2166136261;
  for (const character of content) hash = Math.imul(hash ^ character.codePointAt(0), 16777619);
  return `${content.length.toString(36)}x${(hash >>> 0).toString(36)}`;
}

function snapshotAnnotationTargets(main) {
  const groups = [];
  for (const section of $$(':scope > section', main)) {
    const id = section.id || (section.classList.contains('recap') ? 'zx-recap' : '');
    const heading = $(':scope > h2', section);
    if (!id || !heading) continue;
    const title = quoteOf(heading);
    if (!title) continue;
    const blocks = $$('p, li', section).flatMap((element) => {
      if (element.closest(skippedAnnotationContent)) return [];
      const kind = element.localName;
      const list = element.closest('li');
      if ((kind === 'li' && $('li', element)) || (kind === 'p' && list && !$('li', list))) return [];
      const quote = quoteOf(element);
      return quote
        ? [
            {
              element,
              kind,
              quote,
              block: element.id,
              source: revisionSource(element),
              sourceHash: semanticSourceHash(element)
            }
          ]
        : [];
    });
    const revision = annotationRevision(blocks);
    const counts = new Map();
    const contexts = new Map();
    const neighbors = (index) => [blocks[index - 1]?.quote ?? '', blocks[index + 1]?.quote ?? ''];
    const contextKey = (kind, quote, index) => JSON.stringify([kind, quote, ...neighbors(index)]);
    for (const [index, { kind, quote }] of blocks.entries()) {
      const key = `${kind}:${quote}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      const keyWithContext = contextKey(kind, quote, index);
      contexts.set(keyWithContext, (contexts.get(keyWithContext) ?? 0) + 1);
    }
    const items = blocks.map(({ element, kind, quote, block, source, sourceHash }, index) => ({
      element,
      source,
      sourceHash,
      anchor: {
        section: id,
        kind,
        block,
        quote,
        before: blocks[index - 1]?.quote ?? '',
        after: blocks[index + 1]?.quote ?? '',
        duplicated: counts.get(`${kind}:${quote}`) > 1,
        uniqueContext: contexts.get(contextKey(kind, quote, index)) === 1,
        index,
        revision
      }
    }));
    const group = {
      element: section,
      title,
      items,
      anchor: {
        section: id,
        kind: 'section',
        block: '',
        quote: title,
        before: '',
        after: '',
        duplicated: false,
        uniqueContext: true,
        index: 0,
        revision
      }
    };
    groups.push(group);
  }
  return groups;
}

function matchAnnotationTarget(groups, anchor) {
  const group = groups.find(({ anchor: current }) => current.section === anchor.section);
  if (anchor.kind === 'section') return group;
  if (anchor.block) {
    const byId = groups.flatMap(({ items }) => items).find(({ anchor: current }) => current.block === anchor.block);
    return byId?.anchor.kind === anchor.kind && byId.anchor.quote === anchor.quote ? byId : undefined;
  }
  if (!group) return undefined;
  const matches = group.items.filter(
    ({ anchor: current }) => current.kind === anchor.kind && current.quote === anchor.quote
  );
  if (!anchor.duplicated && matches.length === 1) return matches[0];
  const context = matches.filter(
    ({ anchor: current }) => current.before === anchor.before && current.after === anchor.after
  );
  if (anchor.revision === group.anchor.revision) {
    const original = context.find(({ anchor: current }) => current.index === anchor.index);
    if (original) return original;
  }
  // Even a sole surviving quote can be the wrong one if the source contained duplicates.
  if (anchor.uniqueContext && context.length === 1 && (!anchor.duplicated || anchor.before || anchor.after)) {
    return context[0];
  }
  return undefined;
}

function annotationLesson(file) {
  if (lessonByFile(file)) return file;
  const aliases = course.annotationAliases;
  const name = aliases && Object.hasOwn(aliases, file) && aliases[file];
  return lessonByFile(name) ? name : file;
}

function revealAnnotationTarget(target) {
  const element = target.element;
  reveal(element);
  const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) + 20;
  scrollBy(0, element.getBoundingClientRect().top - top);
}

// —— annotation-reader.js ——
function startAnnotationReader(file, groups, signal, openMarker) {
  let revision = 0;
  let entries = [];
  let reader;
  let place;
  let unavailable = false;
  const marks = new Map();

  function renderMarkers() {
    const counts = new Map();
    for (const { target, row } of entries) {
      if (!target || target.anchor.kind === 'section') continue;
      if (!counts.has(target)) counts.set(target, []);
      counts.get(target).push(row);
    }
    for (const [target, mark] of marks) {
      if (!counts.has(target)) {
        mark.remove();
        marks.delete(target);
      }
    }
    for (const [target, rows] of counts) {
      if (!marks.has(target)) {
        const button = noteButton('', { class: 'zx-note-marker' });
        button.append(icon('note'));
        button.addEventListener('click', () => openMarker(target));
        target.element.append(button);
        marks.set(target, button);
      }
      const mark = marks.get(target);
      mark.setAttribute('aria-label', `阅读此段的 ${rows.length} 条批注`);
      mark.title = `${rows.length} 条批注`;
    }
  }

  async function refresh() {
    const serial = ++revision;
    const aliases = Object.keys(course.annotationAliases ?? {}).filter(
      (name) => name !== file && annotationLesson(name) === file
    );
    try {
      const rows = (await Promise.all([file, ...aliases].map(lessonAnnotations))).flat();
      if (signal.aborted || serial !== revision) return;
      if (
        !unavailable &&
        rows.length === entries.length &&
        rows.every((row, index) => row.rev === entries[index].row.rev)
      )
        return;
      unavailable = false;
      entries = rows.map((row) => ({ row, target: matchAnnotationTarget(groups, row.anchor) }));
    } catch {
      if (signal.aborted || serial !== revision) return;
      unavailable = true;
    }
    renderMarkers();
    reader?.refresh();
  }

  addEventListener('focus', refresh, { signal });
  return {
    file,
    groups,
    signal,
    refresh,
    attach(view) {
      reader = view;
    },
    reading(section) {
      place = section;
      reader?.queue();
    },
    place: () => place,
    entries: () => entries,
    unavailable: () => unavailable
  };
}

const shortQuote = (quote) => (quote.length > 64 ? `${quote.slice(0, 64)}…` : quote);

const REVISION_STATE_LABEL = {
  applied: '已应用',
  stale: '原文已更新',
  unverified: '待核对',
  conflict: '同段冲突',
  orphan: '待定位'
};

function createAnnotationReader(
  ctx,
  { newNote, edit, editRevision, rebindRevision, deleteRevision, jump, message }
) {
  const follow = noteButton('跟随正文', { 'aria-pressed': 'true' });
  const sections = h(
    'select',
    { 'aria-label': '批注小节' },
    h('option', { value: '' }, '选择小节'),
    ctx.groups.map((group) => h('option', { value: group.anchor.section }, group.title))
  );
  const sectionNote = noteButton('写本节批注');
  const blocks = h('select', { 'aria-label': '选择段落' });
  const blockNote = noteButton('写段落批注');
  const browseLocations = h(
    'details.zx-note-locate',
    null,
    h('summary', null, '按位置浏览'),
    h('div.zx-note-targets', null, sections, sectionNote, blocks, blockNote)
  );
  const targets = h('div.zx-note-targets', null, follow, browseLocations);
  const list = h('div.zx-note-list', { tabindex: '0', 'aria-label': '批注列表' });
  const el = h('div.zx-annotation-reader', { hidden: true }, targets, list);
  const current = new Map();
  let area;
  let selected;
  let following = true;
  let watching;
  let queued = 0;
  let drawings = 0;
  let archived = [];

  function chooseGroup(id) {
    if (area && area.anchor.section === id) return;
    area = ctx.groups.find((group) => group.anchor.section === id);
    sections.value = area?.anchor.section ?? '';
    blocks.replaceChildren(
      h('option', { value: '' }, '选择段落'),
      ...(area?.items ?? []).map(({ anchor }, index) =>
        h('option', { value: index }, `${index + 1}. ${shortQuote(anchor.quote)}`)
      )
    );
    sectionNote.disabled = !area;
    blocks.disabled = !area?.items.length;
    blockNote.disabled = true;
  }

  function align(entry) {
    if (selected === entry) return;
    selected?.removeAttribute('aria-current');
    selected = entry;
    if (!entry) return;
    entry.setAttribute('aria-current', 'true');
    const top = entry.getBoundingClientRect().top - list.getBoundingClientRect().top;
    list.scrollTop += top;
  }

  function followReading() {
    queued = 0;
    if (el.hidden || !following || !wideScreen.matches) return;
    chooseGroup(ctx.place()?.id || ctx.groups[0]?.anchor.section || '');
    const line = parseFloat(getComputedStyle(root).getPropertyValue('--header-h')) + 96;
    let nearest;
    let distance = Infinity;
    for (const [target, entry] of current) {
      if (target.anchor.section !== area?.anchor.section || target === area) continue;
      const bounds = target.element.getBoundingClientRect();
      if (!bounds.height || bounds.bottom < line || bounds.top > innerHeight) continue;
      const offset = Math.max(0, bounds.top - line);
      if (offset < distance) {
        distance = offset;
        nearest = entry;
      }
    }
    align(nearest ?? current.get(area));
  }

  function queue() {
    if (!queued && watching) queued = requestAnimationFrame(followReading);
  }

  function syncFollowing() {
    follow.disabled = !wideScreen.matches;
    follow.setAttribute('aria-pressed', String(following && wideScreen.matches));
    if (!el.hidden && following && wideScreen.matches && !watching) {
      watching = new AbortController();
      for (const event of ['scroll', 'resize'])
        addEventListener(event, queue, { passive: true, signal: watching.signal });
      queue();
    } else if ((el.hidden || !following || !wideScreen.matches) && watching) {
      watching.abort();
      watching = undefined;
      cancelAnimationFrame(queued);
      queued = 0;
    }
  }

  function pauseFollowing() {
    following = false;
    syncFollowing();
  }

  follow.addEventListener('click', () => {
    following = !following;
    if (following) align(undefined);
    syncFollowing();
  });
  for (const event of ['wheel', 'touchmove', 'pointerdown', 'keydown']) {
    list.addEventListener(
      event,
      (input) => {
        if ((input.type === 'pointerdown' || input.type === 'keydown') && input.target.closest('[data-note-jump]'))
          return;
        pauseFollowing();
      },
      { passive: true }
    );
  }
  wideScreen.addEventListener('change', syncFollowing, { signal: ctx.signal });
  sections.addEventListener('change', () => {
    pauseFollowing();
    chooseGroup(sections.value);
    align(current.get(area) ?? area?.items.map((item) => current.get(item)).find(Boolean));
  });
  blocks.addEventListener('change', () => {
    pauseFollowing();
    blockNote.disabled = blocks.value === '';
  });
  sectionNote.addEventListener('click', () => newNote(area));
  blockNote.addEventListener('click', () => newNote(area.items[Number(blocks.value)]));

  function refresh() {
    if (el.hidden) return;
    const draw = ++drawings;
    const rows = [...ctx.entries(), ...archived];
    const position = (target) =>
      target
        ? ctx.groups.findIndex(({ anchor }) => anchor.section === target.anchor.section) * (listBlockCount + 1) +
          (target.anchor.kind === 'section' ? 0 : target.anchor.index + 1)
        : Infinity;
    const listBlockCount = ctx.groups.reduce((max, group) => Math.max(max, group.items.length), 0);
    const ordered = [...rows].sort((a, b) => position(a.target) - position(b.target));
    current.clear();
    const children = [];
    const previews = [];
    for (const { row, target } of ordered) {
      const label =
        target?.anchor.kind === 'section'
          ? `本节 · ${target.title}`
          : target
            ? shortQuote(target.anchor.quote)
            : `待重新定位 · ${row.file === ctx.file ? '' : `${row.file} · `}${shortQuote(row.anchor.quote)}`;
      const entry = h('article.zx-note-entry', { 'data-annotation': row.id }, h('p.zx-note-context', null, label));
      const text = h('div.zx-note-preview', null, row.markdown);
      const open = noteButton('编辑批注');
      open.addEventListener('click', () => edit(row, target));
      const locate = noteButton('跳到原文', { hidden: !target, 'data-note-jump': '' });
      locate.addEventListener('click', () => jump(target));
      entry.append(text, open, locate);
      children.push(entry);
      previews.push({ text, markdown: row.markdown });
      if (target && !current.has(target)) current.set(target, entry);
    }
    for (const draft of recoveredNotes()) {
      const destination = annotationLesson(draft.target.file);
      if (
        draft.target.type !== 'annotation' ||
        (destination !== ctx.file && lessonByFile(destination)) ||
        rows.some(({ row }) => row.id === draft.target.id)
      )
        continue;
      const row = { ...draft.target, markdown: '', rev: null };
      const entry = h(
        'article.zx-note-entry',
        null,
        h('p.zx-note-context', null, `批注草稿 · ${shortQuote(row.anchor.quote)}`)
      );
      const resume = noteButton('继续编辑');
      resume.addEventListener('click', () =>
        edit(row, destination === ctx.file ? matchAnnotationTarget(ctx.groups, row.anchor) : undefined)
      );
      entry.append(resume);
      children.push(entry);
    }
    const revisionItems = ctx.revisions?.entries() ?? [];
    if (revisionItems.length) {
      const candidates = ctx.groups.flatMap((section) => section.items);
      children.push(h('p.zx-note-group-title', null, `个人改写（${revisionItems.length}）`));
      for (const { row, target, state } of revisionItems) {
        const badge = REVISION_STATE_LABEL[state] ?? state;
        const prefix = target
          ? `第 ${target.anchor.index + 1} 段 · `
          : `${row.file === ctx.file ? '' : `${row.file} · `}`;
        const label = `${badge} · ${prefix}${shortQuote(target?.anchor.quote ?? row.anchor.quote)}`;
        const entry = h(
          'article.zx-note-entry',
          { 'data-revision': row.id, 'data-revision-state': state },
          h(
            'p.zx-note-context',
            null,
            h('span.zx-note-badge', { 'data-state': state }, badge),
            ` ${prefix}${shortQuote(target?.anchor.quote ?? row.anchor.quote)}`
          )
        );
        const text = h('div.zx-note-preview', null, row.markdown);
        const actions = h('div.zx-note-actions');
        if (target) {
          const openRev = noteButton(state === 'applied' ? '编辑改写' : '核对改写');
          openRev.addEventListener('click', () => editRevision(target, row));
          const locate = noteButton('跳到原文', { 'data-note-jump': '' });
          locate.addEventListener('click', () => jump(target));
          actions.append(openRev, locate);
        } else if (candidates.length && rebindRevision) {
          const choose = h(
            'select',
            { 'aria-label': `重新定位改写：${label}`, hidden: true },
            h('option', { value: '' }, '选择目标段落'),
            candidates.map((item, idx) =>
              h('option', { value: idx }, `第 ${item.anchor.index + 1} 段 · ${shortQuote(item.anchor.quote)}`)
            )
          );
          const bindBtn = noteButton('绑定改写', { hidden: true, disabled: true });
          const toggleBind = noteButton('重新定位');
          toggleBind.addEventListener('click', () => {
            const next = !choose.hidden;
            choose.hidden = bindBtn.hidden = next;
            if (!next) choose.focus();
          });
          choose.addEventListener('change', () => {
            bindBtn.disabled = choose.value === '';
          });
          bindBtn.addEventListener('click', () => {
            const picked = candidates[Number(choose.value)];
            if (picked) void rebindRevision(row, picked);
          });
          actions.append(toggleBind, choose, bindBtn);
        }
        if (deleteRevision) {
          const del = noteButton('删除改写');
          del.addEventListener('click', () => void deleteRevision(row));
          actions.append(del);
        }
        entry.append(text, actions);
        children.push(entry);
        previews.push({ text, markdown: row.markdown });
      }
    }
    if (ctx.unavailable()) {
      children.unshift(h('p.zx-note-context', null, '浏览器当前无法访问批注存储，仍可写草稿并导出 Markdown。'));
    } else if (!children.length) {
      children.push(h('p.zx-note-context', null, '选择一个小节或段落，写下第一条批注。'));
    }
    const top = list.scrollTop;
    const selectedId = selected?.dataset.annotation;
    list.replaceChildren(...children);
    list.scrollTop = top;
    selected = children.find((entry) => selectedId && entry.dataset.annotation === selectedId);
    selected?.setAttribute('aria-current', 'true');
    if (previews.length) {
      ZHIXU.need('noteEditor')
        .then(() => {
          if (draw !== drawings || ctx.signal.aborted || el.hidden) return;
          for (const { text, markdown } of previews) ZHIXU.noteEditor.preview(text, markdown);
          queue();
        })
        .catch(() => message('预览加载失败，可阅读 Markdown 原文。'));
    }
    if (watching) queue();
  }

  function showReader(target) {
    el.hidden = false;
    browseLocations.open = false;
    const section = target?.anchor.section ?? ctx.place()?.id ?? ctx.groups[0]?.anchor.section ?? '';
    if (target) pauseFollowing();
    if (!area || target || following) chooseGroup(section);
    refresh();
    if (target) align(current.get(target));
    syncFollowing();
  }

  function hideReader() {
    el.hidden = true;
    syncFollowing();
  }

  async function refreshArchived() {
    let rows;
    try {
      rows = (await listAnnotations())
        .filter(({ file }) => !lessonByFile(annotationLesson(file)))
        .map((row) => ({ row }));
    } catch {
      rows = [];
    }
    if (
      ctx.signal.aborted ||
      (rows.length === archived.length && rows.every(({ row }, index) => row.rev === archived[index].row.rev))
    )
      return;
    archived = rows;
    refresh();
  }

  ctx.signal.addEventListener('abort', hideReader, { once: true });
  return { el, activate: showReader, hide: hideReader, refresh, queue, pause: pauseFollowing, refreshArchived };
}

// —— annotation-transfer.js ——
function createAnnotationTransfer({ message, ready, refresh, signal, exportCollection, countOrphans }) {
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
      message(`未完成批注操作。${error.message || '浏览器无法访问批注存储。'}`);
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

// —— annotation-controls.js ——
function createAnnotationControls(ctx, { current, open, jump, replace, back, info }) {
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

// —— paragraph-actions.js ——
function installParagraphActions(main, groups, begin) {
  const targets = new WeakMap();
  const signal = pageSignal();
  let menu;
  let opener;

  function close(restore = false) {
    if (!menu) return;
    menu.remove();
    menu = undefined;
    opener?.setAttribute('aria-expanded', 'false');
    if (restore) opener?.focus({ preventScroll: true });
    opener = undefined;
  }

  function open(target, control, position) {
    close();
    opener = control;
    opener.setAttribute('aria-expanded', 'true');
    const section = target.anchor.kind === 'section';
    const entries = [
      [section ? '小节批注' : '段落批注', 'annotation'],
      ...(!section ? [['编辑段落', 'revision']] : [])
    ];
    const choices = entries.map(([label, mode], index) => {
      const button = h('button', { type: 'button', role: 'menuitem', tabindex: index ? '-1' : '0' }, label);
      button.addEventListener('click', () => {
        close();
        begin(target, mode, control);
      });
      return button;
    });
    menu = h('div.zx-paragraph-menu', { role: 'menu', 'aria-label': section ? '小节操作' : '段落操作' }, choices);
    document.body.append(menu);
    const bounds = menu.getBoundingClientRect();
    const { left, top, bottom } = control.getBoundingClientRect();
    const x = position?.x ?? left;
    const requested = position?.y ?? bottom + 4;
    const y = requested + bounds.height + 8 <= innerHeight ? requested : (position?.y ?? top) - bounds.height - 4;
    menu.style.left = `${Math.max(8, Math.min(x, document.documentElement.clientWidth - bounds.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, innerHeight - bounds.height - 8))}px`;
    choices[0].focus({ preventScroll: true });
    menu.addEventListener('keydown', (event) => {
      const index = choices.indexOf(document.activeElement);
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close(true);
      } else if (event.key === 'Tab') {
        close(true);
      } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        const next =
          event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? choices.length - 1
              : (index + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length;
        event.preventDefault();
        choices[index]?.setAttribute('tabindex', '-1');
        choices[next].setAttribute('tabindex', '0');
        choices[next].focus({ preventScroll: true });
      }
    });
  }

  function add(element, target) {
    const label = target.anchor.kind === 'section' ? '小节操作' : '段落操作';
    const button = h(
      'button.zx-paragraph-action',
      { type: 'button', 'aria-label': label, 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: label },
      icon('more')
    );
    element.classList.add('zx-paragraph-target');
    // Chromium can treat a trailing out-of-flow object as part of the last justified line.
    element.prepend(button);
    targets.set(element, { target, button });
    button.addEventListener('click', () => open(target, button));
    button.addEventListener('keydown', (event) => {
      if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
      event.preventDefault();
      open(target, button);
    });
  }

  for (const group of groups) {
    const heading = $(':scope > h2', group.element);
    if (heading) add(heading, group);
    for (const target of group.items) add(target.element, target);
  }
  main.addEventListener(
    'contextmenu',
    (event) => {
      if (event.target.closest('a, button, input, textarea, [contenteditable]') || !getSelection()?.isCollapsed) return;
      const hit = event.target.closest('.zx-paragraph-target, .zx-revision-blocks');
      let targetEl = hit;
      if (hit?.classList.contains('zx-revision-blocks')) {
        targetEl = hit.closest('.zx-paragraph-target');
        if (!targetEl) {
          let prev = hit.previousElementSibling;
          while (prev?.classList.contains('zx-find-banner')) prev = prev.previousElementSibling;
          targetEl = prev;
        }
      }
      const candidate = targets.get(targetEl);
      if (!candidate) return;
      event.preventDefault();
      open(
        candidate.target,
        candidate.button,
        event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined
      );
    },
    { signal }
  );
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (menu && !menu.contains(event.target) && !opener?.contains(event.target)) close();
    },
    { signal, capture: true }
  );
  addEventListener('scroll', () => close(), { signal, passive: true });
  addEventListener('resize', () => close(), { signal });
  signal.addEventListener('abort', () => close(), { once: true });
}

// —— margin.js ——
/* 旁注与术语。
 * 旁注：正文里的 <span class="note"> 变成“序号 + 注文”。注文是一个浮层，点序号弹出来；
 * 宽屏上，小节里普通段落的旁注不用弹，它一直排在右侧的页边里（样式在 layout.css）。
 * 术语：<dfn> 可以点开看定义；定义来自本页的 data-def，或全课术语表。
 * 两种浮层都是原生的 popover（点外面、按 Esc 会关上），开关和定位是同一套。 */


/* 旁注进不进页边，看它写在哪：小节里的普通段落，或者普通列表（没有类名的 ul、ol，可以嵌套）。
 * 别的地方（提示卡、表格、小测、卡片、折叠块……）会裁剪或限宽，里面的旁注只用浮层。 */
const PLAIN = 'p, li, ul:not([class]), ol:not([class])';

function inPlainText(note) {
  let el = note.closest('p, li');
  while (el?.matches(PLAIN)) el = el.parentElement;
  return Boolean(el?.matches('main > section:not(.recap)'));
}

function enhanceNotes(main) {
  $$('span.note', main).forEach((note, index) => {
    const number = index + 1;
    note.id ||= `zx-note-${number}`; // 作者写了 id 就用作者的
    const button = h(
      'button',
      { type: 'button', 'aria-label': `旁注 ${number}`, 'aria-controls': note.id, 'aria-expanded': 'false' },
      String(number)
    );
    note.className = inPlainText(note) ? 'zx-note zx-note--margin' : 'zx-note';
    note.dataset.n = number;
    note.popover = 'auto';
    note.setAttribute('role', 'note');
    note.before(h('sup.zx-ref', null, button));

    note.addEventListener('beforetoggle', (event) => {
      button.setAttribute('aria-expanded', String(event.newState === 'open'));
    });
    button.addEventListener('click', (event) => {
      // 注文已经排在页边里的时候，它一直看得见，点序号不用再弹
      const inMargin = !note.matches(':popover-open') && note.checkVisibility();
      if (!inMargin) togglePop(button, note, event);
    });
    revealable(note, () => {
      if (!note.checkVisibility()) showPop(button, note);
    });
    // 注文可能写在选项、任务或者折叠块的标题里：在浮层里点一下（点链接除外），不算点了它们
    note.addEventListener('click', (event) => {
      if (!event.target.closest('a')) event.preventDefault();
    });
  });
}

let termPop;
let termGlossary;

function bindTerm(dfn) {
  if (!termPop || !termGlossary || dfn.dataset.zxTermBound) return;
  const term = dfn.textContent.trim();
  const entry = dfn.dataset.def ? { def: dfn.dataset.def, file: page.file } : termGlossary.get(term);
  if (!entry) return;
  const toggle = (event) => {
    const origin = entry.file === page.file ? null : lessonByFile(entry.file);
    const source =
      origin && h('a', { href: ZHIXU.url(origin.file, entry.id) }, `出自${lessonName(origin)}《${origin.title}》`);
    source?.addEventListener('click', () => carryFind([term.toLowerCase()], origin.file, entry.id));
    termPop.replaceChildren(...[h('b', null, term), entry.def, source].filter(Boolean));
    togglePop(dfn, termPop, event);
  };
  dfn.dataset.zxTermBound = '1';
  dfn.tabIndex = 0;
  dfn.setAttribute('role', 'button');
  dfn.addEventListener('click', toggle);
  dfn.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    toggle(event);
  });
}

function enhanceTerms(main) {
  termGlossary = new Map(terms.map((entry) => [entry.term, entry]));
  termPop = h('div.zx-pop', { popover: 'auto' });
  document.body.append(termPop);
  // 术语的浮层挂在正文栏外面，单文件里换页时自己收；记着的“最近打开的浮层”也是这一页的
  onClear(() => {
    termPop?.remove();
    termPop = undefined;
    termGlossary = undefined;
    shown = null;
  });

  for (const dfn of $$('dfn', main)) bindTerm(dfn);
}

/* —— 浮层的开关 ——
 * 浮层开着的时候在它外面点一下，浏览器会在手指松开的那一刻把它关上。点的要是它自己的锚点，
 * 紧跟着的 click 又会把它打开，怎么点都关不掉。所以按下的那一刻先记下：按的是不是正开着的那个浮层的锚点。 */
let shown = null; // 最近打开的浮层：{ anchor, pop, width }，width 是打开时窗口的宽度
let pressed = null; // 最近一次按下时，正开着浮层、又正好被按到的那个锚点

addEventListener(
  'pointerdown',
  (event) => {
    pressed = shown?.pop.matches(':popover-open') && shown.anchor.contains(event.target) ? shown.anchor : null;
  },
  true
);

// 窗口变宽变窄，文字重新折行，锚点不在原处了。只变高矮不算：手机上滚动时地址栏收起来，窗口也会变高
addEventListener('resize', () => {
  if (shown && innerWidth !== shown.width) shown.pop.togglePopover(false);
});

/** 点了锚点（event 是那一下 click 或按键）：浮层没开就打开，开着就关上。 */
function togglePop(anchor, pop, event) {
  // 鼠标和手指的点击，要看按下那一刻它是不是开着；键盘按出来的（detail 是 0），看现在
  const wasOpen = event.detail ? pressed === anchor : shown?.anchor === anchor && pop.matches(':popover-open');
  pop.togglePopover(false);
  if (!wasOpen) showPop(anchor, pop);
}

function showPop(anchor, pop) {
  // 先量锚点和它所在的正文栏：锚点要是在另一个浮层里，下一步那个浮层就关了
  const at = anchor.getBoundingClientRect();
  const column = anchor.closest('main > *').getBoundingClientRect();
  pop.togglePopover(true);
  place(pop, at, column);
  shown = { anchor, pop, width: innerWidth };
}

/** 把浮层放在锚点下方，左边对齐；下方放不下、上方放得下，就放到上方。
 * 左右不伸出正文栏（锚点自己在页边里的话，右边以锚点为界）。
 * at、column 是锚点和正文栏在窗口里的位置；浮层的位置按整个页面来算，它跟着页面一起滚动。 */
function place(pop, at, column) {
  const gap = 8;
  const size = pop.getBoundingClientRect();
  const above = at.bottom + gap + size.height > innerHeight && at.top - gap - size.height >= 0;
  const right = Math.max(column.right, at.right);
  const left = Math.max(column.left, Math.min(at.left, right - size.width));
  pop.style.top = `${scrollY + (above ? at.top - gap - size.height : at.bottom + gap)}px`;
  pop.style.left = `${scrollX + left}px`;
}

// —— reader-revisions.js ——
const revisionBucket = 'revisions';
const revisionCourse = (store) => store.index('course').getAll(course.id);
const BLOCK_MEDIA_SELECTOR = 'figure, table, .zx-table, pre, .zx-code, .callout, .code-notes, .stepper, div.zx-math';
const SKIP_INLINE_WRAP = 'code, pre, .katex, a, dfn, mark, .zx-ref, .zx-note, .zx-note-unplaced, button';
const SKIP_NOTE_ANCHOR = '.zx-ref, .zx-note, .zx-note-unplaced, button, .katex-mathml';
const UNSAFE_NOTE_HOST = 'a, code, pre, button, .katex, dfn, mark';

/** 判定改写相对当前作者正文的状态：applied / stale / unverified / orphan。 */
function classifyRevision(row, match) {
  if (!match) return 'orphan';
  if (typeof row.baseSourceHash !== 'string' || !row.baseSourceHash) return 'unverified';
  if (row.baseSourceHash !== match.sourceHash) return 'stale';
  return 'applied';
}

function routeRevisionLinks(container) {
  for (const link of container.querySelectorAll('a[href]')) {
    const raw = link.getAttribute('href') || '';
    if (/^https?:\/\//i.test(raw)) {
      link.target = '_blank';
      link.rel = 'noopener';
      continue;
    }
    if (/^mailto:/i.test(raw)) continue;
    const href = normalizeCourseHref(raw);
    const [filePart, id] = href.split('#');
    if (!filePart || filePart === 'index.html' || lessonByFile(filePart)) {
      link.href = ZHIXU.url(filePart || page.file, id);
    }
  }
}

function wrapFirstPhrase(container, phrase, createNode) {
  if (!phrase) return;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest(SKIP_INLINE_WRAP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const index = node.data.indexOf(phrase);
    if (index < 0) continue;
    const before = node.data.slice(0, index);
    const after = node.data.slice(index + phrase.length);
    const wrapped = createNode(phrase);
    const parent = node.parentNode;
    if (before) parent.insertBefore(document.createTextNode(before), node);
    parent.insertBefore(wrapped, node);
    if (after) parent.insertBefore(document.createTextNode(after), node);
    parent.removeChild(node);
    return;
  }
}

/** 保留作者原段落里的 <dfn> 术语弹窗与 <mark> 荧光标记（仅对改写后仍出现的精确短语恢复）。 */
function restoreInlineSemantics(original, changed) {
  const seenTerms = new Set();
  for (const dfn of original.querySelectorAll('dfn')) {
    const term = dfn.textContent.trim();
    if (!term || seenTerms.has(term)) continue;
    seenTerms.add(term);
    const def = dfn.dataset.def;
    wrapFirstPhrase(changed, term, (text) => {
      const el = h('dfn', def ? { 'data-def': def } : null, text);
      bindTerm(el);
      return el;
    });
  }
  const seenMarks = new Set();
  for (const mark of original.querySelectorAll('mark')) {
    const phrase = mark.textContent.trim();
    if (!phrase || seenMarks.has(phrase)) continue;
    seenMarks.add(phrase);
    wrapFirstPhrase(changed, phrase, (text) => h('mark', null, text));
  }
}

function buildNoteTextIndex(rootEl, refTargets = null) {
  let text = '';
  const positions = [];
  const refOffsets = new Map();
  let lastSpace = true;
  let lastNode = null;
  function walk(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.data;
      for (let i = 0; i < value.length; i += 1) {
        const ch = value[i];
        if (/\s/.test(ch)) {
          if (!lastSpace) {
            text += ' ';
            positions.push({ node, offset: i });
            lastSpace = true;
          }
        } else {
          text += ch;
          positions.push({ node, offset: i });
          lastSpace = false;
        }
      }
      if (value.length) lastNode = node;
      return;
    }
    if (!(node instanceof Element)) return;
    if (refTargets?.has(node)) {
      refOffsets.set(node, text.length);
      return;
    }
    if (node.matches(SKIP_NOTE_ANCHOR)) return;
    for (const child of node.childNodes) walk(child);
  }
  walk(rootEl);
  while (text.endsWith(' ')) {
    text = text.slice(0, -1);
    positions.pop();
  }
  return { text, positions, refOffsets, lastNode };
}

function uniqueIndexOf(haystack, needle, startAt = 0) {
  if (!needle) return -1;
  const first = haystack.indexOf(needle, startAt);
  if (first < 0) return -1;
  if (haystack.indexOf(needle, first + 1) >= 0) return -1;
  return first;
}

function findNoteOffset(text, before, after, minOffset) {
  const combined = `${before}${after}`;
  if (combined) {
    const exact = uniqueIndexOf(text, combined, minOffset);
    if (exact >= 0) return exact + before.length;
    if (before.length >= 2 && after.length >= 2) {
      for (let bLen = Math.min(before.length, 16); bLen >= 2; bLen -= 1) {
        for (let aLen = Math.min(after.length, 16); aLen >= 2; aLen -= 1) {
          const hit = uniqueIndexOf(text, before.slice(-bLen) + after.slice(0, aLen), minOffset);
          if (hit >= 0) return hit + bLen;
        }
      }
    }
  }
  for (let bLen = Math.min(before.length, 28); bLen >= 4; bLen -= 1) {
    const hit = uniqueIndexOf(text, before.slice(-bLen), minOffset);
    if (hit >= 0) return hit + bLen;
  }
  for (let aLen = Math.min(after.length, 28); aLen >= 4; aLen -= 1) {
    const hit = uniqueIndexOf(text, after.slice(0, aLen), minOffset);
    if (hit >= 0) return hit;
  }
  return -1;
}

function outermostUnsafeHost(node, boundary) {
  let host = null;
  for (let cur = node.parentElement; cur && cur !== boundary; cur = cur.parentElement) {
    if (cur.matches(UNSAFE_NOTE_HOST)) host = cur;
  }
  return host;
}

function insertNodesAtOffset(target, index, normOffset, nodes) {
  if (!index.positions.length) {
    target.append(...nodes);
    return;
  }
  if (normOffset >= index.positions.length) {
    const host = index.lastNode ? outermostUnsafeHost(index.lastNode, target) : null;
    if (host) host.after(...nodes);
    else if (index.lastNode) index.lastNode.after(...nodes);
    else target.append(...nodes);
    return;
  }
  const { node, offset } = index.positions[normOffset];
  const host = outermostUnsafeHost(node, target);
  if (host) {
    if (offset === 0) host.before(...nodes);
    else host.after(...nodes);
    return;
  }
  if (offset === 0) {
    node.before(...nodes);
  } else if (offset >= node.data.length) {
    node.after(...nodes);
  } else {
    const tail = node.splitText(offset);
    tail.before(...nodes);
  }
}

/** 收集作者原段落里的行内旁注（.zx-ref 与对应 .zx-note），记住原注释槽位与前后文锚点以便无损往返迁移。 */
function collectMarginNotes(original) {
  const refs = [...original.querySelectorAll('sup.zx-ref')];
  const refSet = new Set(refs);
  const { text, refOffsets } = buildNoteTextIndex(original, refSet);
  const pairs = [];
  for (const ref of refs) {
    const pos = Math.min(refOffsets.get(ref) ?? text.length, text.length);
    const before = text.slice(Math.max(0, pos - 32), pos);
    const after = text.slice(pos, pos + 32);
    const btn = ref.querySelector('button[aria-controls]');
    const noteId = btn?.getAttribute('aria-controls');
    const note = noteId ? original.querySelector(`#${CSS.escape(noteId)}`) : ref.nextElementSibling;
    const refMarker = document.createComment('zx-ref-slot');
    ref.before(refMarker);
    let noteMarker = null;
    if (note && note.classList.contains('zx-note')) {
      noteMarker = document.createComment('zx-note-slot');
      note.before(noteMarker);
    }
    pairs.push({
      ref,
      note: noteMarker ? note : null,
      refMarker,
      noteMarker,
      before,
      after,
      badge: null
    });
  }
  return pairs;
}

function clearUnplacedBadge(pair) {
  delete pair.ref.dataset.zxUnplaced;
  if (pair.badge) {
    pair.badge.remove();
    pair.badge = null;
  }
}

function attachMarginNotes(pairs, target, isBlock = false) {
  let minOffset = 0;
  for (const pair of pairs) {
    clearUnplacedBadge(pair);
    const index = buildNoteTextIndex(target);
    const hit = findNoteOffset(index.text, pair.before, pair.after, minOffset);
    const payload = pair.note ? [pair.ref, pair.note] : [pair.ref];
    if (hit >= 0) {
      insertNodesAtOffset(target, index, hit, payload);
      minOffset = hit;
    } else {
      pair.ref.dataset.zxUnplaced = '1';
      pair.badge = h(
        'span.zx-note-unplaced',
        { title: '改写后原旁注锚点已变化，可切回作者原文核对原位置' },
        '（原位置待定位）'
      );
      let host = target;
      if (isBlock) {
        host = target.lastElementChild?.localName === 'p' ? target.lastElementChild : target.appendChild(h('p'));
      }
      host.append(pair.ref, pair.badge);
      if (pair.note) host.append(pair.note);
    }
  }
}

function returnMarginNotes(pairs) {
  for (const pair of pairs) {
    clearUnplacedBadge(pair);
    if (pair.refMarker.parentNode) pair.refMarker.after(pair.ref);
    if (pair.note && pair.noteMarker?.parentNode) pair.noteMarker.after(pair.note);
  }
}

function removeNoteMarkers(pairs) {
  for (const pair of pairs) {
    pair.refMarker.remove();
    pair.noteMarker?.remove();
  }
}

function createRevisionLayer(file, groups, signal, onChange) {
  const displayed = new Map();
  const find = (row) => (annotationLesson(row.file) === file ? matchAnnotationTarget(groups, row.anchor) : undefined);
  let rows = [];
  let requested = 0;
  let markFirstDone;
  const firstRefresh = new Promise((resolve) => {
    markFirstDone = resolve;
  });
  signal.addEventListener('abort', () => markFirstDone(), { once: true });
  let lastRefresh = firstRefresh;

  function renderRevisionContent(markdown) {
    if (ZHIXU.noteEditor.revision) return ZHIXU.noteEditor.revision(markdown);
    const inline = ZHIXU.noteEditor.paragraph(markdown);
    return inline ? { mode: 'inline', content: inline } : null;
  }

  function showOriginalNode(target) {
    const item = displayed.get(target);
    if (!item) return;
    returnMarginNotes(item.notes);
    item.original.hidden = false;
    item.changed.hidden = true;
    if (item.blockChanged) item.blockChanged.hidden = true;
    target.element.removeAttribute('data-zx-revised-blocks');
  }

  function showChangedNode(target) {
    const item = displayed.get(target);
    if (!item || !item.hasContent) return;
    item.original.hidden = true;
    if (item.mode === 'blocks' && item.blockChanged) {
      item.changed.hidden = true;
      item.blockChanged.hidden = false;
      if (item.siblingBlock) target.element.dataset.zxRevisedBlocks = '';
      attachMarginNotes(item.notes, item.blockChanged, true);
      const currentTheme = root.dataset.theme ?? '';
      if (item.themed !== currentTheme && item.blockChanged.querySelector('.zx-note-diagram')) {
        item.themed = currentTheme;
        ZHIXU.noteEditor?.retheme(item.blockChanged);
      }
    } else {
      if (item.blockChanged) item.blockChanged.hidden = true;
      target.element.removeAttribute('data-zx-revised-blocks');
      item.changed.hidden = false;
      attachMarginNotes(item.notes, item.changed, false);
    }
  }

  function ensureBlockHost(target, item) {
    if (item.blockChanged) return item.blockChanged;
    const block = h('div.zx-revision-content.zx-revision-blocks', { hidden: true });
    // HTML5 forbids block descendants inside <p> or <span> and <div> directly inside <ul>/<ol>.
    if (item.siblingBlock) target.element.after(block);
    else if (item.host.localName === 'li') item.changed.after(block);
    else item.host.closest('.zx-task')?.after(block);
    item.blockChanged = block;
    return block;
  }

  function ensureShell(target) {
    let item = displayed.get(target);
    if (item) return item;
    const host = target.element.querySelector(':scope > .zx-task > .zx-task-text') ?? target.element;
    const tag = host.localName === 'li' ? 'div' : 'span';
    const siblingBlock = target.element.localName !== 'li';
    const original = h(`${tag}.zx-revision-original`);
    const changed = h('span.zx-revision-content', { hidden: true });
    const preserved = new Set();
    const childList = [...host.childNodes];
    for (const node of childList) {
      if (!(node instanceof Element)) continue;
      if (node.matches('.zx-paragraph-action, .zx-note-marker')) preserved.add(node);
      if (host.localName === 'li' && node.matches(BLOCK_MEDIA_SELECTOR)) preserved.add(node);
    }
    const inlineNodes = [];
    for (const node of childList) {
      if (preserved.has(node)) {
        if (node instanceof Element && node.matches(BLOCK_MEDIA_SELECTOR)) break;
        continue;
      }
      inlineNodes.push(node);
    }
    const firstBlock = childList.find(
      (node) => node instanceof Element && host.localName === 'li' && node.matches(BLOCK_MEDIA_SELECTOR)
    );
    original.append(...inlineNodes);
    const handle = [...host.children].find((node) => node.classList.contains('zx-paragraph-action'));
    if (handle) handle.after(original, changed);
    else if (firstBlock) firstBlock.before(original, changed);
    else host.prepend(original, changed);
    item = {
      host,
      original,
      changed,
      blockChanged: null,
      siblingBlock,
      mode: 'inline',
      notes: collectMarginNotes(original),
      hasContent: false,
      rev: null,
      state: null
    };
    displayed.set(target, item);
    return item;
  }

  function paint(target, row, state) {
    const existing = displayed.get(target);
    if (!existing && !row) return;
    if (!row) {
      returnMarginNotes(existing.notes);
      removeNoteMarkers(existing.notes);
      existing.original.replaceWith(...existing.original.childNodes);
      existing.changed.remove();
      existing.blockChanged?.remove();
      target.element.removeAttribute('data-zx-revised');
      target.element.removeAttribute('data-zx-revised-blocks');
      target.element.removeAttribute('data-zx-revision-state');
      displayed.delete(target);
      return;
    }
    const item = ensureShell(target);
    if (item.rev !== row.rev) {
      returnMarginNotes(item.notes);
      const rendered = renderRevisionContent(row.markdown);
      if (rendered?.mode === 'blocks') {
        const blockHost = ensureBlockHost(target, item);
        item.changed.replaceChildren();
        blockHost.replaceChildren(rendered.content);
        routeRevisionLinks(blockHost);
        restoreInlineSemantics(item.original, blockHost);
        item.mode = 'blocks';
        item.themed = root.dataset.theme ?? '';
        item.hasContent = true;
      } else if (rendered?.content) {
        item.blockChanged?.replaceChildren();
        item.changed.replaceChildren(rendered.content);
        routeRevisionLinks(item.changed);
        restoreInlineSemantics(item.original, item.changed);
        item.mode = 'inline';
        item.hasContent = true;
      } else {
        item.changed.replaceChildren();
        item.blockChanged?.replaceChildren();
        item.hasContent = false;
      }
      item.rev = row.rev;
    }
    item.state = state;
    if (state === 'applied' && item.hasContent) {
      showChangedNode(target);
      target.element.dataset.zxRevised = '';
      target.element.removeAttribute('data-zx-revision-state');
    } else {
      showOriginalNode(target);
      target.element.removeAttribute('data-zx-revised');
      if (state === 'stale' || state === 'unverified') target.element.dataset.zxRevisionState = state;
      else target.element.removeAttribute('data-zx-revision-state');
    }
  }

  async function doRefresh() {
    const turn = ++requested;
    try {
      const all = await listReaderRevisions();
      if (signal.aborted || requested !== turn) return;
      rows = all;
      const matched = new Map();
      for (const row of all) {
        const target = find(row);
        if (target && !matched.has(target)) matched.set(target, { row, state: classifyRevision(row, target) });
      }
      if (matched.size) await ZHIXU.need('noteEditor');
      if (signal.aborted || requested !== turn) return;
      for (const [target] of displayed) {
        if (!matched.has(target)) paint(target);
      }
      for (const [target, info] of matched) paint(target, info.row, info.state);
      onChange?.();
    } catch {
      // The author version stays readable when IndexedDB or the editor renderer is unavailable.
    } finally {
      if (requested === turn || signal.aborted) markFirstDone();
    }
  }

  function refresh() {
    lastRefresh = doRefresh();
    return lastRefresh;
  }

  function at(target, id) {
    if (id) return rows.find((row) => row.id === id && find(row) === target);
    return rows.find((row) => find(row) === target);
  }

  function stateAt(target, id) {
    const primary = at(target);
    const row = id ? at(target, id) : primary;
    if (!row) return null;
    if (primary && row.id !== primary.id) return 'conflict';
    return classifyRevision(row, target);
  }

  function entries() {
    const seenTargets = new Set();
    return rows
      .filter((row) => annotationLesson(row.file) === file || !lessonByFile(annotationLesson(row.file)))
      .map((row) => {
        const target = find(row);
        let state = classifyRevision(row, target);
        if (target) {
          if (seenTargets.has(target)) state = 'conflict';
          else seenTargets.add(target);
        }
        return { row, target, state };
      });
  }

  async function commit(target, match, base, markdown, { replaceSameTarget = false } = {}) {
    if (find({ ...target, file }) !== match) return { status: 'conflict' };
    await ZHIXU.need('noteEditor');
    if (!renderRevisionContent(markdown)) return { status: 'invalid' };
    return readerTransaction(revisionBucket, 'readwrite', revisionCourse, (current, store) => {
      const existing = current.find((row) => row.id === target.id);
      const others = current.filter((row) => row.id !== target.id && find(row) === match);
      if ((existing?.rev ?? null) !== base || (!replaceSameTarget && others.length)) {
        return { status: 'conflict' };
      }
      const removedIds = [];
      if (replaceSameTarget) {
        for (const other of others) {
          store.delete([course.id, other.id]);
          removedIds.push(other.id);
        }
      }
      const row = {
        course: course.id,
        id: target.id,
        file,
        anchor: match.anchor,
        markdown,
        baseSourceHash: match.sourceHash,
        hashVersion: 1,
        rev: annotationId()
      };
      store.put(row);
      return { status: 'saved', base: row.rev, removedIds };
    });
  }

  async function rebind(row, base, match) {
    await ZHIXU.need('noteEditor');
    return readerTransaction(revisionBucket, 'readwrite', revisionCourse, (current, store) => {
      const existing = current.find((item) => item.id === row.id);
      if (!existing || existing.rev !== base || current.some((item) => item.id !== row.id && find(item) === match)) {
        return { status: 'conflict' };
      }
      const updated = {
        course: course.id,
        id: row.id,
        file,
        anchor: match.anchor,
        markdown: existing.markdown,
        baseSourceHash: match.sourceHash,
        hashVersion: 1,
        rev: annotationId()
      };
      store.put(updated);
      return { status: 'saved', base: updated.rev };
    });
  }

  function reset(target, base) {
    return readerTransaction(
      revisionBucket,
      'readwrite',
      (store) => store.get([course.id, target.id]),
      (row, store) => {
        if (!row || row.rev !== base) return false;
        store.delete([course.id, target.id]);
        return true;
      }
    );
  }

  function toggleOriginal(target) {
    const item = displayed.get(target);
    if (!item || !item.hasContent) return;
    if (item.original.hidden) showOriginalNode(target);
    else showChangedNode(target);
  }

  function showOriginalForElement(element) {
    for (const [target, item] of displayed) {
      if (
        target.element === element ||
        target.element.contains(element) ||
        (item.blockChanged && (item.blockChanged === element || item.blockChanged.contains(element)))
      ) {
        if (item.original.hidden) showOriginalNode(target);
        return target;
      }
    }
    return undefined;
  }

  const themeObserver = new MutationObserver(() => {
    const currentTheme = root.dataset.theme ?? '';
    for (const item of displayed.values()) {
      if (item.blockChanged && !item.blockChanged.hidden && item.blockChanged.querySelector('.zx-note-diagram')) {
        item.themed = currentTheme;
        ZHIXU.noteEditor?.retheme(item.blockChanged);
      }
    }
  });
  themeObserver.observe(root, { attributeFilter: ['data-theme'] });
  signal.addEventListener('abort', () => themeObserver.disconnect(), { once: true });

  addEventListener('focus', refresh, { signal });
  return {
    refresh,
    settled: () => lastRefresh,
    at,
    stateAt,
    entries,
    commit,
    rebind,
    reset,
    toggleOriginal,
    showOriginalForElement,
    originalVisible: (target) => !displayed.get(target)?.original.hidden
  };
}

// —— note-collection.js ——
const headingText = (text) => text.replace(/\s+/g, ' ').replace(/[\\*_`[\]<>#]/g, '\\$&');
const quoteExcerpt = (text) =>
  text
    .split(/\r\n?|\n/)
    .map((line) => `>${line ? ' ' + line : ''}`)
    .join('\n');

const STATE_TAGS = {
  stale: '（原文已更新）',
  unverified: '（待核对）',
  conflict: '（同段冲突）',
  orphan: '（待定位）'
};

async function exportNoteCollection(currentFile, currentGroups, message) {
  await ZHIXU.need('noteEditor').catch(() => {});
  const [comments, revisions] = await Promise.allSettled([listAnnotations(), listReaderRevisions()]);
  if (comments.status === 'rejected' || revisions.status === 'rejected') message('已导出此打开方式下可读取的笔记');
  const lectures = record().notes;
  const rows = [
    ...(comments.value ?? []).map((row) => ({ ...row, type: 'annotation' })),
    ...(revisions.value ?? []).map((row) => ({ ...row, type: 'revision' }))
  ];
  const wholeDrafts = new Map();
  for (const { target, markdown } of recoveredNotes()) {
    if (target.type === 'lecture') {
      if (markdown !== lectures[target.file]) wholeDrafts.set(target.file, markdown);
    } else if (
      !rows.some(
        (row) =>
          row.id === target.id && row.type === target.type && row.markdown === markdown && sameNoteTarget(row, target)
      )
    ) {
      rows.push({ ...target, markdown, draft: true });
    }
  }
  const files = currentFile
    ? [currentFile]
    : new Set([
        ...lessons.map(({ file }) => file),
        ...Object.keys(lectures),
        ...wholeDrafts.keys(),
        ...rows.map(({ file }) => annotationLesson(file))
      ]);
  const name = (file) => {
    const lesson = lessonByFile(file);
    return lesson ? `${lessonName(lesson)} ${lesson.title}` : file;
  };
  let entrySerial = 0;
  const nextScope = () => `n${++entrySerial}`;
  const blocks = [`# ${headingText(currentFile ? name(currentFile) : course.title)}`];
  for (const file of files) {
    const items = rows.filter((row) => annotationLesson(row.file) === file);
    if (!items.length && !lectures[file] && !wholeDrafts.has(file)) continue;
    const sectionLevel = currentFile ? 2 : 3;
    const sectionDepth = '#'.repeat(sectionLevel);
    const leafLevel = Math.min(6, sectionLevel + 1);
    const leafDepth = '#'.repeat(leafLevel);
    if (!currentFile) blocks.push(`## ${headingText(name(file))}`);
    if (lectures[file]) {
      blocks.push(`${sectionDepth} 整讲笔记`, isolateMarkdownBody(lectures[file], sectionLevel, nextScope()));
    }
    if (wholeDrafts.has(file)) {
      blocks.push(
        `${sectionDepth} 整讲笔记（草稿）`,
        isolateMarkdownBody(wholeDrafts.get(file), sectionLevel, nextScope())
      );
    }
    const isCurrentPage = currentGroups.file === file;
    const sections = isCurrentPage
      ? currentGroups.groups.map((group) => ({ id: group.anchor.section, title: group.title }))
      : (lessonByFile(file)?.sections ?? []);
    const groups = new Map(sections.map(({ id, title }) => [id, { title, items: [] }]));
    const seenRevisionTargets = new Map();
    for (const row of items) {
      const liveTarget = isCurrentPage ? matchAnnotationTarget(currentGroups.groups, row.anchor) : undefined;
      const liveAnchor = liveTarget?.anchor;
      const id = liveAnchor?.section ?? row.anchor.section;
      if (!groups.has(id)) {
        const title = row.anchor.kind === 'section' ? row.anchor.quote : id;
        groups.set(id, { title: `待定位 · ${title}`, items: [] });
      }
      let stateTag = '';
      if (row.type === 'revision') {
        if (isCurrentPage) {
          let state = classifyRevision(row, liveTarget);
          if (liveTarget) {
            const firstId = seenRevisionTargets.get(liveTarget);
            if (firstId !== undefined && firstId !== row.id) state = 'conflict';
            else if (firstId === undefined) seenRevisionTargets.set(liveTarget, row.id);
          }
          stateTag = STATE_TAGS[state] ?? '';
        } else if (!row.baseSourceHash) {
          stateTag = STATE_TAGS.unverified;
        }
      } else if (isCurrentPage && !liveTarget) {
        stateTag = STATE_TAGS.orphan;
      }
      groups.get(id).items.push({ ...row, ordinal: liveAnchor?.index ?? row.anchor.index, stateTag });
    }
    for (const { title, items: notes } of groups.values()) {
      if (!notes.length) continue;
      blocks.push(`${sectionDepth} ${headingText(title)}`);
      notes.sort(
        (a, b) => Number(a.anchor.kind !== 'section') - Number(b.anchor.kind !== 'section') || a.ordinal - b.ordinal
      );
      for (const row of notes) {
        const label =
          row.type === 'revision'
            ? `第 ${row.ordinal + 1} 段 · 个人改写`
            : row.anchor.kind === 'section'
              ? '小节批注'
              : `第 ${row.ordinal + 1} 段批注`;
        const suffix = `${row.stateTag || ''}${row.draft ? '（草稿）' : ''}`;
        blocks.push(`${leafDepth} ${label}${suffix}`);
        if (row.anchor.kind !== 'section') blocks.push(quoteExcerpt(`原文摘录　${row.anchor.quote}`));
        blocks.push(isolateMarkdownBody(row.markdown, leafLevel, nextScope()));
      }
    }
  }
  const suffix = currentFile ? `-${currentFile.replace(/\.html$/, '')}` : '';
  download(`${course.id}${suffix}-笔记.md`, `${blocks.join('\n\n')}\n`, 'text/markdown');
}

// —— notebook.js ——
/* Reader notes. The active composer is reused for every target in the notebook. */

let notebook;
let noteLesson;

function prepareNoteLesson(file, groups) {
  noteLesson = startAnnotationReader(file, groups, pageSignal(), (target) => {
    openFromParagraph(target, 'annotation', $('.zx-note-marker', target.element));
  });
  noteLesson.revisions = createRevisionLayer(file, groups, pageSignal(), () => {
    noteLesson?.onRevisionsChanged?.();
  });
  onClear(() => {
    noteLesson = undefined;
  });
}

function notesReady() {
  if (!noteLesson) return;
  installParagraphActions($('main'), noteLesson.groups, openFromParagraph);
  void noteLesson.refresh();
  void noteLesson.revisions.refresh();
}

function waitRevisionsSettled() {
  return noteLesson?.revisions ? noteLesson.revisions.settled() : Promise.resolve();
}

function revealRevisionOriginal(element) {
  return noteLesson?.revisions?.showOriginalForElement(element);
}

function notebookEditing() {
  return Boolean(notebook?.editing());
}

function openFromParagraph(target, mode, opener) {
  notebook ??= buildNotebook();
  notebook.openDirect(target, mode, opener);
}

function noteReadingSection(section) {
  noteLesson?.reading(section);
}

function toggleNotes() {
  if (page.home) return;
  notebook ??= buildNotebook();
  notebook.toggle();
}

/** System history has already changed the URL. Retain the last editor draft under its old target. */
function rememberNotebook() {
  notebook?.remember();
}

function beforeNoteRecordChange() {
  return notebook?.settle('replace') ?? true;
}

function setupNoteNavigation() {
  ZHIXU.beforeNavigate = (next) => {
    if (notebook?.open()) void continueFromNotes(next);
    else next();
  };

  document.addEventListener(
    'click',
    (event) => {
      if (
        !notebook?.open() ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link = event.target.closest('a[href]');
      if (!link || link.target || link.hasAttribute('download')) return;
      const url = new URL(link.href);
      if (url.origin !== location.origin || url.protocol !== location.protocol) return;
      const folder = location.pathname.slice(0, location.pathname.lastIndexOf('/') + 1);
      const file = ZHIXU.packed
        ? url.pathname === location.pathname && url.hash.slice(1).split('/')[0]
        : url.pathname.startsWith(folder) && url.pathname.slice(folder.length);
      if (!file || file === page.file || (file !== 'index.html' && !lessonByFile(file))) return;
      event.preventDefault();
      void continueFromNotes(() => {
        location.href = link.href;
      });
    },
    true
  );
}

async function continueFromNotes(next) {
  const from = notebook;
  if ((await from.settle('navigate')) && from === notebook) next();
}

function singleExportSlug(note, mode) {
  const base = note.target.file.replace(/\.html$/, '');
  if (mode === 'lecture') return `${course.id}-${base}-整讲笔记.md`;
  const anchor = note.target.anchor;
  const loc = anchor
    ? anchor.kind === 'section'
      ? `${anchor.section}-节`
      : `${anchor.section}-p${anchor.index + 1}`
    : '';
  const suffix = mode === 'revision' ? '个人改写' : '段落批注';
  return `${course.id}-${base}${loc ? `-${loc}` : ''}-${suffix}.md`;
}

function buildNotebook() {
  const file = page.file;
  const lectureTarget = { type: 'lecture', file };
  const ctx = noteLesson;
  const signal = pageSignal();
  const status = h('span.zx-note-status', { role: 'status' });
  const adopt = noteButton('载入最新内容', { hidden: true });
  const fork = noteButton('另存新批注', { hidden: true });
  const confirmDraft = noteButton('确认保存草稿', { hidden: true });
  const discard = noteButton('放弃草稿', { hidden: true });
  const copy = noteButton('复制 Markdown');
  const currentExport = noteButton('导出本条');
  const lessonExport = noteButton('导出本讲笔记');
  const allExport = noteButton('导出全部笔记');
  const applyRevision = noteButton('应用改写', { hidden: true, class: 'zx-btn zx-btn--primary' });
  const resetRevision = noteButton('撤销改写', { hidden: true });
  const readOriginal = noteButton('查看原文', { hidden: true });
  const contextLine = h('p.zx-direct-context', { hidden: true });
  const listShortcut = noteButton('查看批注列表', { hidden: true });

  // Direct multi-annotation switcher + delete bar (R-04)
  const prevNote = noteButton('上一条', { 'aria-label': '上一条批注' });
  const pagerCount = h('span', null, '');
  const nextNote = noteButton('下一条', { 'aria-label': '下一条批注' });
  const addNoteBtn = noteButton('+ 新建');
  const deleteDirectBtn = noteButton('删除这条');
  const directPager = h(
    'div.zx-direct-pager',
    { hidden: true },
    prevNote,
    pagerCount,
    nextNote,
    addNoteBtn,
    deleteDirectBtn
  );

  // Stale / unverified revision migration banner (R-02b / C4)
  const revBannerText = h('span', null, '');
  const loadAuthorBtn = noteButton('载入作者原文');
  const revBanner = h('div.zx-revision-banner', { hidden: true, role: 'status' }, revBannerText, loadAuthorBtn);

  const footer = h(
    'div.zx-dialog-foot',
    null,
    status,
    h(
      'div',
      null,
      adopt,
      fork,
      confirmDraft,
      discard,
      listShortcut,
      readOriginal,
      resetRevision,
      copy,
      currentExport,
      lessonExport,
      allExport,
      applyRevision
    )
  );
  const lectureTab = noteButton('整讲', { 'aria-pressed': 'true' });
  const nodesTab = noteButton('段落批注', { 'aria-pressed': 'false' });
  const pref = ZHIXU.prefs().noteTheme;
  const syncEditorTheme = () => {
    ZHIXU.noteEditor?.retheme(el);
    composer.retheme();
  };
  const selectTheme = noteTheme(pref, (value) => {
    el.dataset.noteTheme = value;
    setPref('noteTheme', value);
    syncEditorTheme();
  });

  // Auto-retheme Mermaid & CM6 when page theme flips and notebook follows book theme (M-02).
  const pageThemeObserver = new MutationObserver(() => {
    if (el.dataset.noteTheme === 'book') syncEditorTheme();
  });
  pageThemeObserver.observe(root, { attributeFilter: ['data-theme'] });
  signal.addEventListener('abort', () => pageThemeObserver.disconnect(), { once: true });

  const readBoolPref = (key) => ZHIXU.prefs()[key] !== false;
  const syncEditorPrefs = () => {
    el.dataset.codeWrap = String(readBoolPref('noteCodeWrap'));
    el.dataset.codeNumbers = String(readBoolPref('noteCodeNumbers'));
    composer.syncPrefs();
  };
  const editorPrefs = {
    get: readBoolPref,
    set(key, value) {
      setPref(key, Boolean(value));
      syncEditorPrefs();
    }
  };

  const composer = createNoteComposer({
    change: (text) => saves.edit(text, composer.isComposing()),
    mismatch: (text) => saves.hold(text),
    flush: () => (view === 'revision' ? saves.remember() : saves.save()),
    save: () => {
      if (changing) return false;
      if (saves.get()?.blocked) {
        if (composer.mode() !== 'source') {
          composer.openSource();
          info('请先在 Markdown 源码中核对现稿，再按 Ctrl+S 或点击确认按钮。');
          return false;
        }
        composer.clearMismatch();
        saves.confirm();
        syncRevisionBanner();
        if (!saves.dirty() && (view !== 'revision' || !revisionNeedsConfirm())) {
          info('已确认，与已保存内容一致');
          return true;
        }
      }
      return view === 'revision' ? applyRevision.click() : saves.save();
    },
    message: info,
    editorPrefs,
    composition(active) {
      if (active) saves.pause();
      else {
        saves.schedule();
        fitNotebook();
      }
      syncUnloadGuard();
    }
  });
  function info(text) {
    status.textContent = text;
  }

  let clearedAnnotation = false;
  let revisionApplying = 0;

  async function commitAnnotation(target, base, markdown) {
    if (markdown.trim() === '') {
      if (base === null) return { status: 'saved', base: null };
      const removed = await deleteAnnotation(target.id, base);
      if (!removed) return { status: 'conflict' };
      clearedAnnotation = true;
      return { status: 'saved', base: null };
    }
    clearedAnnotation = false;
    return saveAnnotation(target, base, markdown);
  }

  function revisionNeedsConfirm() {
    if (view !== 'revision' || !targetAt) return false;
    const state = ctx.revisions.stateAt(targetAt, revisionId);
    return state === 'stale' || state === 'unverified' || state === 'conflict';
  }

  const saves = createNoteSave(
    (state) => {
      if (state === 'saved' && clearedAnnotation && view === 'annotation') {
        clearedAnnotation = false;
        status.textContent = '内容已清空，已移除该批注';
      } else if (!(state === 'saved' && view === 'revision' && revisionApplying)) {
        status.textContent =
          {
            saved: view === 'revision' ? '已应用改写' : '已保存',
            draft: view === 'revision' ? '改写待应用' : '尚未保存',
            paused:
              '检测到特殊转义位置失配，已暂停自动保存以保护已存内容；可继续编辑，请在 Markdown 源码中核对并确认后保存。',
            invalid: '请输入至少一段受支持的 Markdown 内容（不支持原始 HTML 或远程图片）。',
            conflict: '笔记在别处改过，这里的内容还没保存。可复制草稿或载入最新内容。',
            unavailable: '没有保存。可复制或导出草稿。'
          }[state] ?? '';
      }
      adopt.hidden = state !== 'conflict';
      fork.hidden = state !== 'conflict' || saves.get()?.target.type !== 'annotation';
      confirmDraft.hidden = state !== 'paused';
      confirmDraft.textContent = view === 'revision' ? '确认现稿' : '确认保存草稿';
      discard.hidden = state !== 'unavailable' && state !== 'invalid' && state !== 'paused';
      const revState = view === 'revision' && targetAt ? ctx.revisions.stateAt(targetAt, revisionId) : null;
      const needsConfirm = revisionNeedsConfirm();
      applyRevision.textContent = revState === 'conflict' ? '以此稿替换' : needsConfirm ? '确认并应用' : '应用改写';
      applyRevision.disabled =
        (!saves.dirty() && !needsConfirm) ||
        state === 'conflict' ||
        state === 'paused' ||
        revisionApplying > 0 ||
        Boolean(saves.get()?.targetChanged);
      syncDirectPager();
      syncUnloadGuard();
    },
    (saved, outcome, note) => {
      if (saved.type === 'annotation') void ctx.refresh().then(syncDirectPager);
      if (saved.type === 'revision') {
        for (const id of outcome?.removedIds ?? []) {
          dropNoteDraft(`revision:${file}:${id}`);
        }
        const idKey = `revision:${file}:${saved.id}`;
        if (note?.base && note.key !== idKey) {
          const oldKey = note.key;
          note.key = idKey;
          const hadDraft = Boolean(recoverNote(oldKey));
          dropNoteDraft(oldKey);
          if (hadDraft || saves.dirty(note)) keepNoteDraft(note);
        }
        if (saves.get() === note && note?.base) revisionId = saved.id;
        if (!revisionApplying) void ctx.revisions.refresh().then(syncRevisionBanner);
      }
    }
  );
  const reader = createAnnotationReader(ctx, {
    newNote(target) {
      showAnnotation({ id: annotationId(), file, anchor: target.anchor, markdown: '', rev: null }, target);
    },
    edit: showAnnotation,
    editRevision(target, row) {
      compact(target, $('.zx-paragraph-action', target.element));
      showRevision(target, false, row);
    },
    async rebindRevision(row, match) {
      if (!(await settle('replace')) || signal.aborted) return;
      try {
        const res = await ctx.revisions.rebind(row, row.rev, match);
        if (res.status !== 'saved') {
          info('目标段落已有改写或原改写已变动，未能重新定位');
          return;
        }
        await ctx.revisions.refresh();
        info('已重新定位个人改写');
      } catch {
        info('浏览器无法重新定位改写');
      }
    },
    async deleteRevision(row) {
      if (!confirm('删除这条个人改写？')) return;
      if (!(await settle('replace')) || signal.aborted) return;
      try {
        if (!(await ctx.revisions.reset(row, row.rev))) {
          info('改写在别处变动，请刷新后再删除');
          return;
        }
        dropNoteDraft(`revision:${annotationLesson(row.file)}:${row.id}`);
        await ctx.revisions.refresh();
        info('已删除个人改写');
      } catch {
        info('浏览器无法删除改写');
      }
    },
    jump,
    message: info
  });
  ctx.attach(reader);
  ctx.onRevisionsChanged = () => {
    reader.refresh();
    if (active && view === 'revision') syncRevisionBanner();
  };
  const isOrphanEntry = (row) => {
    const destination = annotationLesson(row.file);
    if (!lessonByFile(destination)) return true;
    return destination === file && !matchAnnotationTarget(ctx.groups, row.anchor);
  };
  const transfer = createAnnotationTransfer({
    message: info,
    ready: () => settle('replace'),
    exportCollection,
    countOrphans: (parsed) => ({
      annotations: parsed.annotations.filter(isOrphanEntry).length,
      revisions: parsed.revisions.filter(isOrphanEntry).length
    }),
    async refresh() {
      await Promise.all([ctx.refresh(), ctx.revisions.refresh(), reader.refreshArchived()]);
    },
    signal
  });
  const controls = createAnnotationControls(ctx, {
    current: saves.get,
    open: showAnnotation,
    jump,
    replace: (action) => switchView(action, 'replace'),
    back(target, settled = false) {
      if (settled) browse(target);
      else void switchView(() => browse(target));
    },
    info
  });
  const tabBar = h('div.zx-note-tabs', null, lectureTab, nodesTab, selectTheme);
  const el = panel(
    'zx-dialog.zx-dialog--sheet.zx-notebook',
    '本讲笔记',
    tabBar,
    contextLine,
    directPager,
    revBanner,
    controls.el,
    composer.el,
    reader.el,
    transfer.el,
    footer
  );
  const headerBar = $('.zx-dialog-head', el);
  const title = $('h2', headerBar);
  title.id = 'zx-notebook-title';
  el.setAttribute('aria-labelledby', title.id);
  el.dataset.noteTheme = selectTheme.value;
  el.dataset.codeWrap = String(readBoolPref('noteCodeWrap'));
  el.dataset.codeNumbers = String(readBoolPref('noteCodeNumbers'));
  addEventListener(
    'storage',
    (event) => {
      if (event.key === 'zhixu:prefs') syncEditorPrefs();
    },
    { signal }
  );
  $('main').append(h('div.zx-dock', null, el));

  let view = 'lecture';
  let targetAt;
  let revisionId = null;
  let active = false;
  let closing = false;
  let changing = false;
  let resizing = false;
  let direct;
  let directRequest = 0;
  let closedDirectly = false;

  function rowsForCurrentTarget() {
    if (!targetAt) return [];
    return ctx
      .entries()
      .filter((entry) => entry.target === targetAt)
      .map((entry) => entry.row);
  }

  function syncDirectPager() {
    const showBar = Boolean(direct && view === 'annotation' && targetAt);
    directPager.hidden = !showBar;
    if (!showBar) return;
    const rows = rowsForCurrentTarget();
    const note = saves.get();
    const idx = note ? rows.findIndex((row) => row.id === note.target.id) : -1;
    const total = rows.length;
    const multi = total > 1;
    prevNote.hidden = nextNote.hidden = !multi;
    if (idx >= 0) {
      pagerCount.textContent = `第 ${idx + 1} / ${total} 条`;
      pagerCount.hidden = false;
    } else if (total > 0) {
      pagerCount.textContent = `新批注（已有 ${total} 条）`;
      pagerCount.hidden = false;
    } else {
      pagerCount.hidden = true;
    }
    deleteDirectBtn.hidden = !note?.base;
  }

  function syncRevisionBanner() {
    if (view !== 'revision' || !targetAt) {
      revBanner.hidden = true;
      return;
    }
    const row = ctx.revisions.at(targetAt, revisionId);
    const state = row ? ctx.revisions.stateAt(targetAt, row.id) : null;
    if (state === 'stale') {
      revBannerText.textContent = '作者已更新此段（链接、公式或旁注等变化），当前默认显示作者原文。核对后可重新应用。';
      revBanner.dataset.state = 'stale';
      revBanner.hidden = false;
    } else if (state === 'unverified') {
      revBannerText.textContent = '旧版个人改写缺少语义指纹（待核对），当前默认显示作者原文。核对无误后可确认应用。';
      revBanner.dataset.state = 'unverified';
      revBanner.hidden = false;
    } else if (state === 'conflict') {
      revBannerText.textContent =
        '此段存在多条个人改写（同段冲突），当前打开的是备用稿。可核对、导出或删除，确认应用将替换当前生效稿。';
      revBanner.dataset.state = 'conflict';
      revBanner.hidden = false;
    } else {
      revBanner.hidden = true;
    }
    const needsConfirm = state === 'stale' || state === 'unverified' || state === 'conflict';
    applyRevision.textContent = state === 'conflict' ? '以此稿替换' : needsConfirm ? '确认并应用' : '应用改写';
    applyRevision.disabled =
      (!saves.dirty() && !needsConfirm) ||
      !adopt.hidden ||
      revisionApplying > 0 ||
      Boolean(saves.get()?.targetChanged) ||
      Boolean(saves.get()?.blocked);
    resetRevision.hidden = !row;
    readOriginal.hidden = !row || state === 'conflict';
    if (row && state !== 'conflict') {
      readOriginal.textContent = ctx.revisions.originalVisible(targetAt)
        ? needsConfirm
          ? '预览旧改写'
          : '查看改写'
        : '查看原文';
    }
  }

  function compact(target, opener) {
    direct?.target?.element?.classList.remove('zx-paragraph-active');
    if (target) {
      if (!direct) {
        direct = { returnFocus: opener, previousScroll: scrollY, target };
      } else {
        direct.target = target;
        if (opener) direct.returnFocus = opener;
      }
      target.element.classList.add('zx-paragraph-active');
      el.classList.add('zx-note-direct');
      if (selectTheme.parentElement !== headerBar) title.after(selectTheme);
      const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h'));
      const box = target.element.getBoundingClientRect();
      el.style.setProperty('--note-direct-top', `${box.top}px`);
      if (!el.open && !wideScreen.matches && box.top > innerHeight * 0.35) {
        scrollBy(0, box.top - header - 16);
      }
      contextLine.textContent = target.anchor.quote;
    } else {
      directRequest += 1;
      el.classList.remove('zx-note-direct');
      el.style.removeProperty('--note-direct-top');
      if (selectTheme.parentElement !== tabBar) tabBar.append(selectTheme);
      direct = undefined;
    }
    contextLine.hidden = !target;
    listShortcut.hidden = !target;
  }

  function showView(next) {
    view = next;
    const editing = next === 'annotation' || next === 'revision';
    if (!editing) compact();
    title.textContent = direct
      ? next === 'revision'
        ? '编辑段落'
        : targetAt?.anchor.kind === 'section'
          ? '小节批注'
          : '段落批注'
      : '本讲笔记';
    lectureTab.setAttribute('aria-pressed', String(next === 'lecture'));
    nodesTab.setAttribute('aria-pressed', String(next !== 'lecture'));
    controls.el.hidden = next !== 'annotation';
    directPager.hidden = true;
    revBanner.hidden = true;
    transfer.el.hidden = next !== 'reader';
    copy.hidden = currentExport.hidden = next === 'reader';
    allExport.hidden = lessonExport.hidden = Boolean(direct) || next !== 'lecture';
    applyRevision.hidden = next !== 'revision';
    resetRevision.hidden = readOriginal.hidden = true;
    if (next !== 'reader') {
      reader.hide();
      transfer.cancelPreview();
    }
  }

  function showLecture({ discard = false, focus = true, fresh = false } = {}) {
    showView('lecture');
    const markdown = record().notes[file] ?? '';
    const text = saves.select(
      `lecture:${file}`,
      lectureTarget,
      { base: markdown, markdown },
      (target, base, draft) => ({
        status: saveLectureNote(target.file, base, draft),
        base: draft
      }),
      discard
    );
    composer.start(text, fresh ? 'rich' : composer.mode(), focus, false, { blocked: Boolean(saves.get()?.blocked) });
  }

  function showAnnotation(row, match, { discard = false, fresh = true, draft } = {}) {
    reader.pause();
    targetAt = match;
    showView('annotation');
    const target = { type: 'annotation', id: row.id, file: row.file, anchor: row.anchor };
    const text = saves.select(
      `annotation:${row.id}`,
      target,
      { base: row.rev, markdown: row.markdown },
      commitAnnotation,
      discard
    );
    const editingTarget = saves.get().target;
    targetAt = editingTarget === target ? match : localTarget(editingTarget);
    controls.target(editingTarget, targetAt);
    if (draft !== undefined) saves.edit(draft, false);
    syncDirectPager();
    composer.start(draft ?? text, fresh ? 'rich' : composer.mode(), Boolean(direct) || wideScreen.matches, false, {
      blocked: Boolean(saves.get()?.blocked)
    });
  }

  function showRevision(match, discard = false, specificRow = null) {
    reader.pause();
    targetAt = match;
    const row = specificRow ?? ctx.revisions.at(match);
    revisionId = row?.id ?? null;
    showView('revision');
    const target = { type: 'revision', id: row?.id ?? annotationId(), file, anchor: match.anchor };
    const identity =
      row?.id ?? (match.anchor.block || `${match.anchor.section}:${match.anchor.index}:${match.anchor.quote}`);
    const draft = saves.select(
      `revision:${file}:${identity}`,
      target,
      { base: row?.rev ?? null, markdown: row?.markdown ?? match.source },
      (where, base, markdown) => ctx.revisions.commit(where, match, base, markdown),
      discard
    );
    if (saves.get().targetChanged) contextLine.textContent = saves.get().target.anchor.quote;
    syncRevisionBanner();
    composer.start(draft, 'rich', true, false, { blocked: Boolean(saves.get()?.blocked) });
  }

  function browse(target) {
    composer.stop();
    saves.reset();
    showView('reader');
    reader.activate(target);
    void Promise.all([ctx.refresh(), ctx.revisions.refresh(), reader.refreshArchived()]);
  }

  async function switchView(next, reason = 'close') {
    if (changing) return;
    changing = true;
    try {
      if (!(await settle(reason)) || !active || signal.aborted) return;
      composer.el.inert = true;
      await next();
    } finally {
      composer.el.inert = false;
      changing = false;
    }
  }

  async function settle(reason) {
    if (composer.isComposing()) {
      status.textContent = '请先完成当前输入';
      return false;
    }
    const save = view === 'revision' ? (saves.get()?.pending ?? true) : saves.save();
    const saved = typeof save === 'boolean' ? save : await save;
    if (composer.isComposing()) {
      info('请先完成当前输入');
      return false;
    }
    if (view === 'revision') {
      if (saves.remember() || reason === 'layout') return true;
      info('浏览器无法暂存改写。可先导出本条。');
      return false;
    }
    if (saved) {
      // A transaction can finish while a later edit is still waiting to be saved.
      if (saves.dirty()) return settle(reason);
      return true;
    }
    const held = saves.remember();
    if (reason === 'layout') return true;
    if (reason === 'close') return held;
    if (reason === 'navigate' && held) return confirm('笔记尚未保存，已在本标签页暂存。继续离开吗？');
    return false;
  }

  function remember() {
    if (!composer.isComposing() && view !== 'revision') saves.save();
    saves.remember();
  }

  const onBeforeUnload = (event) => {
    if (!composer.isComposing() && view !== 'revision' && saves.save() === true) return;
    const held = !composer.isComposing() && saves.remember();
    if (held && !saves.get()?.pending) return;
    event.preventDefault();
    event.returnValue = true;
  };
  function syncUnloadGuard() {
    if (active && (composer.isComposing() || saves.dirty() || Boolean(saves.get()?.pending))) {
      addEventListener('beforeunload', onBeforeUnload);
    } else {
      removeEventListener('beforeunload', onBeforeUnload);
    }
  }

  function close(afterClose) {
    if (closing || changing) return;
    closing = true;
    void settle('close').then((ok) => {
      closing = false;
      if (ok && el.isConnected) afterClose();
    });
  }

  function showNotebook() {
    if (wideScreen.matches) el.show();
    else show(el);
  }

  function toggle() {
    if (el.open) {
      close(() => el.close());
      return;
    }
    showNotebook();
    if (!el.open) return;
    active = true;
    if (closedDirectly) {
      closedDirectly = false;
      showLecture({ fresh: true });
    } else if (view === 'reader') browse();
    else if (view === 'annotation') void resumeAnnotation();
    else if (view === 'revision' && targetAt) {
      compact(targetAt);
      showRevision(targetAt, false, revisionId ? ctx.revisions.at(targetAt, revisionId) : null);
    } else showLecture();
  }

  const localTarget = (row) =>
    annotationLesson(row.file) === file ? matchAnnotationTarget(ctx.groups, row.anchor) : undefined;

  async function resumeAnnotation() {
    const note = saves.get();
    if (!note) {
      browse();
      return;
    }
    try {
      const row = await readAnnotation(note.target.id);
      if (!active || signal.aborted || view !== 'annotation' || saves.get() !== note) return;
      if (row) showAnnotation(row, localTarget(row), { fresh: false });
      else if (note.markdown) showAnnotation({ ...note.target, markdown: '', rev: null }, targetAt, { fresh: false });
      else browse();
    } catch {
      if (active && !signal.aborted && view === 'annotation' && saves.get() === note) {
        showAnnotation({ ...note.target, markdown: note.baseline, rev: note.base }, targetAt, { fresh: false });
      }
    }
  }

  function stop() {
    if (!active) return;
    active = false;
    closedDirectly = Boolean(direct);
    saves.pause();
    reader.hide();
    composer.stop();
    if (direct && !signal.aborted) {
      if (direct.scrolled) scrollTo(0, direct.previousScroll);
      direct.returnFocus?.focus({ preventScroll: true });
    }
    compact();
    removeEventListener('beforeunload', onBeforeUnload);
  }

  guardPanel(el, close);
  el.addEventListener('close', () => {
    if (!el.open) stop();
  });
  // Layered Escape: dismiss only the innermost open popup/popover before closing the notebook (R-05).
  el.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || !el.open || event.isComposing || event.keyCode === 229 || composer.isComposing())
        return;
      if (event.defaultPrevented) {
        event.stopPropagation();
        if (!el.contains(document.activeElement)) composer.focus();
        queueMicrotask(() => {
          if (el.open && !el.contains(document.activeElement)) composer.focus();
        });
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (composer.dismissLayer()) return;
      const openLocate = el.querySelector('.zx-note-locate[open]');
      if (openLocate) {
        openLocate.open = false;
        openLocate.querySelector('summary')?.focus({ preventScroll: true });
        return;
      }
      close(() => el.close());
    },
    true
  );
  function fitNotebook() {
    if (!el.open || el.matches(':modal') !== wideScreen.matches || resizing || closing || composer.isComposing())
      return;
    if (!wideScreen.matches && $('dialog:modal')) return;
    resizing = true;
    void settle('layout').then((ok) => {
      resizing = false;
      if (!ok || !el.open || !el.isConnected || closing || el.matches(':modal') !== wideScreen.matches) return;
      if (!wideScreen.matches && $('dialog:modal')) return;
      const focused = document.activeElement;
      el.close();
      showNotebook();
      if (el.contains(focused)) focused.focus({ preventScroll: true });
    });
  }
  wideScreen.addEventListener('change', fitNotebook, { signal });
  document.addEventListener('close', fitNotebook, { signal, capture: true });
  const viewport = window.visualViewport;
  if (viewport) {
    const fit = () => {
      if (!el.open && viewport.height === innerHeight) return;
      el.style.setProperty('--note-viewport', `${viewport.height}px`);
      el.style.setProperty('--note-keyboard', `${Math.max(0, innerHeight - viewport.height - viewport.offsetTop)}px`);
    };
    viewport.addEventListener('resize', fit, { signal });
    viewport.addEventListener('scroll', fit, { signal });
  }
  onClear(() => {
    stop();
    notebook = undefined;
  });

  // Direct switcher buttons (R-04)
  function stepDirectAnnotation(delta) {
    const rows = rowsForCurrentTarget();
    if (rows.length < 2 || !targetAt) return;
    const note = saves.get();
    const cur = rows.findIndex((row) => row.id === note?.target.id);
    const next = rows[(cur < 0 ? 0 : cur + delta + rows.length) % rows.length];
    void switchView(() => showAnnotation(next, targetAt));
  }
  prevNote.addEventListener('click', () => stepDirectAnnotation(-1));
  nextNote.addEventListener('click', () => stepDirectAnnotation(1));
  addNoteBtn.addEventListener('click', () => {
    if (!targetAt) return;
    void switchView(() =>
      showAnnotation({ id: annotationId(), file, anchor: targetAt.anchor, markdown: '', rev: null }, targetAt)
    );
  });
  deleteDirectBtn.addEventListener('click', () => {
    const note = saves.get();
    if (changing || closing || !note?.base || !confirm('删除这条批注？')) return;
    void switchView(async () => {
      try {
        if (note.base && !(await deleteAnnotation(note.target.id, note.base))) {
          info('批注已在别处变动，请重新打开后再删除');
          return;
        }
        dropNoteDraft(note.key);
        await ctx.refresh();
        if (!active || signal.aborted) return;
        const remaining = rowsForCurrentTarget();
        if (remaining.length) {
          showAnnotation(remaining[0], targetAt);
          info(
            saves.get()?.blocked
              ? '已删除批注；当前批注仍处于已暂停自动保存状态，请在 Markdown 源码中核对并确认后保存。'
              : '已删除批注'
          );
        } else {
          el.close();
        }
      } catch {
        info('浏览器无法删除批注');
      }
    }, 'replace');
  });

  loadAuthorBtn.addEventListener('click', () => {
    if (!targetAt || view !== 'revision' || changing || revisionApplying > 0 || saves.get()?.pending) return;
    if (saves.dirty() && !confirm('用作者最新原文覆盖编辑器里的当前文字？')) return;
    saves.confirm();
    saves.edit(targetAt.source, false);
    composer.start(targetAt.source, composer.mode(), true, false);
    syncRevisionBanner();
    info('已载入作者最新原文，修改后点击确认并应用');
  });

  adopt.addEventListener('click', async () => {
    if (composer.isComposing() || changing || closing || revisionApplying > 0 || saves.get()?.pending) {
      if (composer.isComposing()) info('请先完成当前输入');
      return;
    }
    if (view === 'lecture') {
      showLecture({ discard: true });
      return;
    }
    const note = saves.get();
    const initialMarkdown = note?.markdown;
    if (view === 'revision') {
      const match = targetAt;
      const curId = revisionId;
      await ctx.revisions.refresh();
      if (
        active &&
        match === targetAt &&
        view === 'revision' &&
        saves.get() === note &&
        note?.markdown === initialMarkdown &&
        !composer.isComposing()
      ) {
        dropNoteDraft(note.key);
        const row = curId ? ctx.revisions.at(match, curId) : null;
        showRevision(match, false, row);
      }
      return;
    }
    try {
      const row = await readAnnotation(note.target.id);
      if (
        !active ||
        signal.aborted ||
        saves.get() !== note ||
        note.markdown !== initialMarkdown ||
        composer.isComposing()
      ) {
        return;
      }
      dropNoteDraft(note.key);
      if (row) showAnnotation(row, localTarget(row), { discard: true });
      else browse();
    } catch {
      info('浏览器无法载入已保存的批注');
    }
  });
  fork.addEventListener('click', () => {
    const note = saves.get();
    if (composer.isComposing() || changing || !note) return;
    if (note.blocked) return info('请先在 Markdown 源码中核对并确认当前草稿');
    const row = { ...note.target, id: annotationId(), markdown: '', rev: null };
    showAnnotation(row, targetAt, { draft: note.markdown });
    saves.remember();
    dropNoteDraft(note.key);
  });
  confirmDraft.addEventListener('click', () => {
    if (composer.isComposing() || changing || !saves.get()?.blocked) return;
    if (composer.mode() !== 'source') {
      composer.openSource();
      info('请在 Markdown 源码中核对转义无误后，再次点击确认或按 Ctrl+S。');
      return;
    }
    composer.clearMismatch();
    saves.confirm();
    if (view === 'revision') {
      syncRevisionBanner();
      info(saves.dirty() || revisionNeedsConfirm() ? '已确认现稿，可点击应用改写生效。' : '已确认，与已保存内容一致');
    } else if (saves.dirty()) {
      void saves.save();
    } else {
      info('已确认，与已保存内容一致');
    }
  });
  discard.addEventListener('click', () => {
    if (
      composer.isComposing() ||
      changing ||
      closing ||
      revisionApplying > 0 ||
      saves.get()?.pending ||
      !confirm('放弃这条未保存的草稿？')
    ) {
      return;
    }
    if (view === 'lecture') showLecture({ discard: true });
    else if (view === 'revision') {
      const curKey = saves.get()?.key;
      const curRow = revisionId ? ctx.revisions.at(targetAt, revisionId) : null;
      if (curKey) dropNoteDraft(curKey);
      showRevision(targetAt, false, curRow);
    } else {
      dropNoteDraft(saves.get().key);
      browse(targetAt);
    }
  });
  lectureTab.addEventListener('click', () => {
    if (view !== 'lecture') void switchView(() => showLecture({ fresh: true }));
  });
  nodesTab.addEventListener('click', () => {
    if (view !== 'reader') void switchView(() => browse());
  });
  listShortcut.addEventListener('click', () => void switchView(() => browse(targetAt)));
  applyRevision.addEventListener('click', async () => {
    if (composer.isComposing()) return info('请先完成当前输入');
    const match = targetAt;
    const note = saves.get();
    if (!note || !match || changing || closing || revisionApplying > 0 || note.pending) return;
    if (note.blocked) {
      if (composer.mode() !== 'source') composer.openSource();
      return info('转义位置核对未通过，请先在 Markdown 源码中核对并确认现稿后再应用。');
    }
    const revState = ctx.revisions.stateAt(match, revisionId);
    const replacing = revState === 'conflict';
    const needsConfirm = replacing || revState === 'stale' || revState === 'unverified';
    if (!needsConfirm && !saves.dirty()) return;
    if (replacing) {
      if (!confirm('此段已有另一条个人改写，应用本稿会替换它（建议先导出备份）。继续？')) return;
      if (
        !active ||
        view !== 'revision' ||
        targetAt !== match ||
        changing ||
        closing ||
        revisionApplying > 0 ||
        saves.get() !== note ||
        note.pending ||
        note.blocked
      ) {
        return;
      }
    }
    revisionApplying += 1;
    let applied = false;
    applyRevision.disabled = true;
    try {
      const pending = saves.save(
        replacing
          ? {
              force: true,
              commit: (where, base, markdown) =>
                ctx.revisions.commit(where, match, base, markdown, { replaceSameTarget: true })
            }
          : needsConfirm
            ? { force: true }
            : undefined
      );
      syncUnloadGuard();
      applied = await pending;
      if (applied) await ctx.revisions.refresh();
    } finally {
      revisionApplying -= 1;
      if (active && view === 'revision' && targetAt === match) {
        syncRevisionBanner();
        if (applied && saves.get() === note) {
          const doneLabel = replacing ? '已替换当前个人改写' : '已应用改写';
          if (note.blocked) {
            info(
              `${doneLabel}；检测到特殊转义位置失配，已暂停自动保存以保护已存内容；可继续编辑，请在 Markdown 源码中核对并确认后保存。`
            );
          } else if (saves.dirty()) {
            info(`${doneLabel}；后续编辑尚未应用`);
          } else {
            info(doneLabel);
          }
          if (
            applyRevision.disabled &&
            (!el.contains(document.activeElement) || document.activeElement === applyRevision)
          ) {
            readOriginal.focus({ preventScroll: true });
          }
        }
      }
      syncUnloadGuard();
    }
  });
  readOriginal.addEventListener('click', () => {
    ctx.revisions.toggleOriginal(targetAt);
    syncRevisionBanner();
  });
  resetRevision.addEventListener('click', () => {
    if (composer.isComposing() || changing || closing || revisionApplying > 0 || !confirm('撤销这段个人改写？')) return;
    void switchView(async () => {
      const note = saves.get();
      try {
        if (!(await ctx.revisions.reset(note.target, note.base))) return info('改写在别处变动，请重新打开后再撤销。');
        dropNoteDraft(note.key);
        await ctx.revisions.refresh();
        if (!signal.aborted) showRevision(targetAt, false);
      } catch {
        info('浏览器无法撤销改写');
      }
    });
  });

  function jump(target) {
    if (!target) return;
    if (wideScreen.matches) revealAnnotationTarget(target);
    else
      close(() => {
        if (direct) direct.scrolled = false;
        el.close();
        revealAnnotationTarget(target);
      });
  }

  onRemoteChange(() => {
    const next = record().notes[file] ?? '';
    const note = saves.get();
    if (el.open && view === 'lecture' && note && !composer.isComposing() && !saves.dirty() && note.baseline !== next) {
      showLecture({ focus: false });
    }
  }, signal);

  function withMarkdown(action) {
    if (composer.isComposing()) {
      status.textContent = '请先完成当前输入';
      return;
    }
    action(saves.get()?.markdown ?? '');
  }

  copy.addEventListener('click', () =>
    withMarkdown(async (markdown) => {
      try {
        await navigator.clipboard.writeText(markdown);
        status.textContent = '已复制 Markdown';
      } catch {
        status.textContent = '浏览器无法复制。可导出本条 Markdown。';
      }
    })
  );
  currentExport.addEventListener('click', () =>
    withMarkdown((markdown) => {
      const note = saves.get();
      download(singleExportSlug(note, view), markdown, 'text/markdown');
    })
  );
  function exportCollection(scope) {
    withMarkdown(() => {
      saves.remember();
      void exportNoteCollection(scope, ctx, info);
    });
  }
  lessonExport.addEventListener('click', () => exportCollection(file));
  allExport.addEventListener('click', () => exportCollection());

  return {
    toggle,
    settle,
    remember,
    editing: () => el.open && composer.editing(),
    open: () => el.open,
    openDirect(target, mode, opener) {
      if (changing || closing) return;
      const request = ++directRequest;
      const select = async () => {
        if (mode === 'revision') await ctx.revisions.refresh();
        else await ctx.refresh();
        if (!active || signal.aborted || !el.open || request !== directRequest) return;
        if (mode === 'revision') {
          showRevision(target);
          return;
        }
        const rows = ctx.entries().filter((entry) => entry.target === target);
        const held = recoveredNotes().find(
          ({ target: draft }) => draft.type === 'annotation' && sameNoteTarget(draft, { file, anchor: target.anchor })
        );
        const row = rows.find((entry) => entry.row.id === held?.target.id)?.row ?? rows[0]?.row;
        showAnnotation(
          row ?? { id: held?.target.id ?? annotationId(), file, anchor: target.anchor, markdown: '', rev: null },
          target
        );
      };
      if (el.open) {
        void switchView(() => {
          compact(target, opener);
          return select();
        });
      } else {
        compact(target, opener);
        direct.scrolled = scrollY !== direct.previousScroll;
        showNotebook();
        if (!el.open) return;
        active = true;
        void select();
      }
    }
  };
}

// —— find.js ——
/* 落到命中处：搜索结果和术语表把要找的词带到目标页，目标页把它们标出来、滚到第一处。
 * 词记在 sessionStorage 里，同一个标签页里从这一页带到下一页；标记用 CSS 自定义高亮，不改动页面结构。 */


const FIND_KEY = 'zhixu:find';
/* 这些地方的文字不在作者搜索索引里：答案、排好版的公式、隐藏原文及个人改写副本，以及引擎自己加的按钮和标签 */
const UNSEARCHED =
  '.katex, svg, .hint, .explain, details.answer, .zx-answers, .zx-ref, .zx-quiz-bar, .zx-stepper-bar, .zx-tablist, .zx-code-bar, .zx-revision-original[hidden], .zx-revision-content, button';
const HIDDEN_ORIGINAL_SKIP = '.katex, svg, .zx-ref, button';

/** 记下要找的词（小写），等 file 这一页来取；id 是命中的那一小节，空串表示整讲。 */
function carryFind(words, file, id) {
  ZHIXU.write(FIND_KEY, { words, file, id }, 'sessionStorage');
}

/**
 * 落到该去的地方：前进后退时用历史位置，其余时候用搜索命中或链接里的锚点；目标藏着的话先亮出来。
 * 页面启动完、以及本页的地址变了（点了本页的链接）之后各调用一次。
 */
function arrive() {
  const top = ZHIXU.takeHistoryScroll();
  const anchor = ZHIXU.anchor();
  const carried = ZHIXU.read(FIND_KEY, 'sessionStorage');
  // 搜索词只跟着这次跳转。中途后退时也要取走，避免下次正常进讲时意外跳到旧结果。
  if (carried) ZHIXU.write(FIND_KEY, null, 'sessionStorage');
  if (top === undefined && carried?.file === page.file && (carried.id || '') === anchor) {
    const signal = pageSignal();
    const landedNow = landOnFind(carried);
    void waitRevisionsSettled().then(() => {
      if (signal.aborted) return;
      if (landOnFind(carried)) return;
      if (!landedNow) {
        const target = document.getElementById(anchor);
        if (target) {
          reveal(target);
          target.scrollIntoView();
        }
      }
    });
    if (landedNow) return;
    const fallbackTarget = document.getElementById(anchor);
    if (fallbackTarget) {
      reveal(fallbackTarget);
      fallbackTarget.scrollIntoView();
    }
    return;
  }
  const target = document.getElementById(anchor);
  if (target) reveal(target);
  if (top !== undefined) scrollTo(0, top);
  else target?.scrollIntoView();
}

function paintHighlights(ranges) {
  CSS.highlights.set('zx-find', new Highlight(...ranges));
  const unmark = () => CSS.highlights.delete('zx-find');
  addEventListener('pointerdown', unmark, { once: true, signal: pageSignal() });
  onClear(unmark);
}

function showHiddenHitBanner(paragraph, words) {
  document.querySelector('.zx-find-banner')?.remove();
  const viewBtn = h('button.zx-btn', { type: 'button' }, '查看原文');
  const closeBtn = h('button.zx-btn', { type: 'button', 'aria-label': '关闭提示' }, '知道了');
  const banner = h(
    'p.zx-find-banner',
    { role: 'status' },
    h('span', null, '搜索命中了此段的作者原文（当前显示个人改写）。'),
    viewBtn,
    closeBtn
  );
  viewBtn.addEventListener('click', () => {
    revealRevisionOriginal(paragraph);
    banner.remove();
    const ranges = rangesOf(paragraph, words, UNSEARCHED);
    if (ranges.length) paintHighlights(ranges);
  });
  closeBtn.addEventListener('click', () => banner.remove());
  if (paragraph.localName === 'li') {
    paragraph.append(banner);
  } else if (
    paragraph.hasAttribute('data-zx-revised-blocks') &&
    paragraph.nextElementSibling?.classList.contains('zx-revision-blocks')
  ) {
    paragraph.nextElementSibling.after(banner);
  } else {
    paragraph.after(banner);
  }
  onClear(() => banner.remove());
}

/** 如果有带给这一页的词：标出每一处，滚到第一处，返回 true。若仅命中被个人改写隐藏的原文，定位并提示“查看原文”。 */
function landOnFind({ id, words }) {
  const scope = (id && document.getElementById(id)) || $('main');
  if (!scope) return false;
  const ranges = rangesOf(scope, words, UNSEARCHED);
  if (ranges.length) {
    document.querySelector('.zx-find-banner')?.remove();
    const first = ranges[0].startContainer.parentElement;
    paintHighlights(ranges);
    reveal(first);
    first.scrollIntoView({ block: 'center' });
    return true;
  }
  for (const hidden of scope.querySelectorAll('.zx-revision-original[hidden]')) {
    if (!rangesOf(hidden, words, HIDDEN_ORIGINAL_SKIP).length) continue;
    CSS.highlights.delete('zx-find');
    const paragraph = hidden.closest('[data-zx-revised]') ?? hidden.parentElement;
    reveal(paragraph);
    paragraph.scrollIntoView({ block: 'center' });
    showHiddenHitBanner(paragraph, words);
    return true;
  }
  return false;
}

/** scope 里每个词每一处出现的位置，按先后排列。一个词可以跨好几个文字节点（比如一半在加粗里）。 */
function rangesOf(scope, words, skipSelector) {
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest(skipSelector) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  });
  const pieces = [];
  let text = '';
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    pieces.push({ node, start: text.length });
    text += node.data.toLowerCase();
  }
  if (!pieces.length) return [];
  /* 第 index 个字符在哪个文字节点的第几位 */
  const locate = (index) => {
    const piece = pieces.findLast((item) => item.start <= index);
    return [piece.node, index - piece.start];
  };

  const ranges = [];
  for (const word of words) {
    if (!word) continue;
    for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) {
      const [endNode, endOffset] = locate(at + word.length - 1);
      const range = new Range();
      range.setStart(...locate(at));
      range.setEnd(endNode, endOffset + 1);
      ranges.push(range);
    }
  }
  return ranges.sort((a, b) => a.compareBoundaryPoints(Range.START_TO_START, b));
}

// —— home.js ——
/* 首页：左页封面（课程名、进度、继续阅读），右页目录、错题回顾与术语表。 */


const REVIEW_ID = 'zx-review'; // “错题回顾”这一栏的锚点，封面上的入口指向它

/** 把首页建好，返回“就位”的函数：页面放行之后调用它。 */
function renderHome() {
  const state = record();
  const isDone = (lesson) => Boolean(state.done[lesson.file]);
  const doneCount = lessons.filter(isDone).length;
  const allDone = doneCount === lessons.length;
  const last = lessonByFile(state.last);
  const target = allDone ? lessons[0] : last && !isDone(last) ? last : lessons.find((lesson) => !isDone(lesson));
  const started = doneCount > 0 || Boolean(last);
  // 按钮上的字分成一两截：一行放不下时从两截中间断开
  const goLabel = allDone
    ? ['从头重温']
    : started
      ? ['继续阅读', `${lessonName(target)} ${target.title}`]
      : ['开始阅读'];
  const wrong = wrongAnswers(state);

  const cover = h(
    'section.zx-cover',
    null,
    h('h1', null, course.title),
    course.subtitle && h('p.zx-cover-sub', null, course.subtitle),
    course.description && h('p.zx-cover-desc', null, course.description),
    stairs(isDone, allDone ? null : target),
    h(
      'p.zx-cover-stat',
      null,
      `共 ${lessons.length} 讲，${minutesText(lessons.reduce((sum, lesson) => sum + lesson.minutes, 0))}。`,
      doneCount > 0 && `已读 ${doneCount} 讲。`
    ),
    h(
      'a.zx-btn.zx-btn--primary.zx-cover-go',
      { href: ZHIXU.url(target.file) },
      goLabel.map((part) => h('span', null, part))
    ),
    // 错题回顾排在目录后面，课长了要滚很久才看得到：封面上留一个入口
    wrong.length > 0 &&
      h('a.zx-cover-review', { href: ZHIXU.url(page.file, REVIEW_ID) }, `${wrong.length} 道错题待回顾`),
    allDone && h('div.zx-cover-seal', null, seal('全书读毕')),
    course.author && h('p.zx-cover-author', null, course.author)
  );

  const row = (lesson) =>
    h(
      `a.zx-row${isDone(lesson) ? '.is-done' : ''}${lesson === target && !allDone ? '.is-next' : ''}`,
      { href: ZHIXU.url(lesson.file) },
      h('span.zx-row-n', null, String(lesson.number).padStart(2, '0')),
      h('span.zx-row-t', null, lesson.title),
      h('span.zx-row-m', null, isDone(lesson) ? '已读' : lesson.minutes > 0 && `${lesson.minutes} 分钟`),
      lesson.description && h('span.zx-row-d', null, lesson.description)
    );
  const units = course.units.map((unit) =>
    h(
      'section.zx-unit',
      null,
      unit.title && h('h3', null, unit.title),
      unit.description && h('p', null, unit.description),
      h(
        'ol',
        null,
        lessons.filter((lesson) => lesson.unit === unit).map((lesson) => h('li', null, row(lesson)))
      )
    )
  );

  const stale = lessons.some((lesson) => lesson.stale);
  const home = h(
    'div.zx-home',
    { id: 'zx-main', role: 'main' },
    stale &&
      h('p.zx-alert', { role: 'alert' }, '目录数据不是最新的：请在课程根目录运行 node template/tools/zx.js build'),
    h('div.zx-spread', null, cover, h('div.zx-contents', null, part('目录', units), review(wrong), glossary())),
    h('p.zx-colophon', null, '学习记录只保存在这台设备的浏览器里，可以在“外观与设置”里导出备份。')
  );
  $('main').replaceWith(home);

  // 地址里带着锚点（封面上的错题入口，或者从别处直接点过来）：这一页是现建的，要自己滚过去
  return () => {
    arrive();
    addEventListener('hashchange', arrive, { signal: pageSignal() });
  };
}

const part = (title, ...children) => h('section.zx-part', null, h('h2', null, title), children);

/**
 * 阶梯：每讲一级，点一级就进那一讲。读完的台阶是朱砂色（和印章同色），接下来要读的那一级上立着它的编号；
 * 一个单元的最后一级是个长一点的平台。分几段、每级多高、哪一级是平台，在 stairs.js 里算。
 * 它和旁边的目录是同一组链接，所以对读屏软件和键盘隐藏：同样的入口不必听两遍、多按一轮 Tab。
 */
function stairs(isDone, target) {
  const plan = stairPlan(lessons.map((lesson) => lesson.unit));
  const steps = lessons.map((lesson, index) => {
    const { level, landing } = plan.steps[index];
    const states = [isDone(lesson) && '.is-done', lesson === target && '.is-next', landing && '.is-landing'];
    const step = h(
      `a${states.filter(Boolean).join('')}`,
      { href: ZHIXU.url(lesson.file), tabindex: '-1' },
      h('b', null, String(lesson.number)),
      h('span', null, `${lessonName(lesson)}　${lesson.title}`)
    );
    step.style.setProperty('--n', level);
    return step;
  });
  const map = h(
    'div.zx-stairs',
    { 'aria-hidden': 'true' },
    Array.from({ length: plan.flights }, (unused, order) =>
      h('div.zx-flight', null, steps.slice(order * plan.size, (order + 1) * plan.size))
    )
  );
  map.style.setProperty('--rise', `${plan.rise}px`);
  return map;
}

/** 第一次没答对的小测：[{ lesson, entry }]，按讲次排列。只算这一版的课里现在还写着的题。 */
function wrongAnswers(state) {
  return lessons.flatMap((lesson) =>
    answersOf(state, lesson.file, lesson.quizKeys)
      .filter((entry) => !entry.ok)
      .map((entry) => ({ lesson, entry }))
  );
}

/** 错题回顾：点开回到原题重做。没有错题就没有这一栏。 */
function review(wrong) {
  if (wrong.length === 0) return null;
  const items = wrong.map(({ lesson, entry }) =>
    h(
      'li',
      null,
      h(
        'a',
        { href: ZHIXU.url(lesson.file, entry.id) },
        entry.stem,
        h('span', null, `${lessonName(lesson)}　${lesson.title}`)
      )
    )
  );
  const section = part('错题回顾', h('ul.zx-review', null, items));
  section.id = REVIEW_ID;
  return section;
}

function glossary() {
  const entries = [...terms]
    .sort((a, b) => a.term.localeCompare(b.term, 'zh-Hans-CN'))
    .map((entry) => {
      // 链到定义所在的那一小节，并把术语带过去，落地时标出来
      const link = h('a', { href: ZHIXU.url(entry.file, entry.id) }, entry.term);
      link.addEventListener('click', () => carryFind([entry.term.toLowerCase()], entry.file, entry.id));
      return h('div', null, h('dt', null, link), h('dd', null, entry.def));
    });
  return entries.length > 0 && part('术语表', h('dl.zx-glossary', null, entries));
}

// —— numbering.js ——
/* 自动编号与引用：小节 2.1、图 2-1、表 2-1、例 2-1、式 2-1；
 * 文字留空的链接会被填上目标的编号。编号规则与 tools/zx.js 生成目录数据时一致。 */


/** 给当前页编号。返回 { sections, labels }：小节列表与“id → 编号文字”的对照表。 */
function numberLesson(main, lesson) {
  const prefix = lesson ? `${lesson.number}-` : '';
  const labels = new Map();
  if (lesson) $(':scope > h1', main).dataset.num = lesson.number;

  const sections = $$(':scope > section[id]:not(.recap)', main).map((section, index) => {
    const number = lesson ? `${lesson.number}.${index + 1}` : `${index + 1}`;
    const heading = $(':scope > h2', section);
    heading.dataset.num = number;
    labels.set(section.id, `${number} 节`);
    return { id: section.id, number, title: heading.textContent.trim() };
  });

  const series = [
    ['图', $$('figure', main).filter((figure) => $(':scope > figcaption', figure) && !figure.closest('.stepper'))],
    ['表', $$('table', main).filter((table) => $(':scope > caption', table))],
    ['例', $$('div.example', main)],
    ['式', $$('div.math[id]', main)]
  ];
  for (const [word, elements] of series) {
    elements.forEach((el, index) => {
      const label = `${word} ${prefix}${index + 1}`;
      const target = $(':scope > figcaption, :scope > caption', el) ?? el;
      target.dataset.label = word === '式' ? `(${prefix}${index + 1})` : label;
      if (el.id) labels.set(el.id, label);
    });
  }

  fillReferences(main, labels);
  return { sections, labels };
}

/** 文字留空的链接：填上“图 2-1”“2.1 节”“第 3 讲《标题》”。 */
function fillReferences(main, labels) {
  for (const link of $$('a[href]', main).filter((a) => !a.textContent.trim() && !a.children.length)) {
    const [file, id] = link.getAttribute('href').split('#');
    link.textContent = file ? remoteLabel(lessonByFile(file), id) : labels.get(id);
  }
}

function remoteLabel(lesson, id) {
  if (!id) return `${lessonName(lesson)}《${lesson.title}》`;
  const index = lesson.sections.findIndex((section) => section.id === id);
  return index < 0 ? lesson.labels[id] : `${lesson.number}.${index + 1} 节`;
}

// —— code.js ——
/* 代码块：语法着色、文件名、行号、标亮行、逐行讲解、复制。 */


async function enhanceCode(main) {
  const blocks = $$('pre', main).filter((pre) => pre.firstElementChild?.matches('code'));
  if (!blocks.length) return;

  await ZHIXU.need('code');
  const extra = new Set(blocks.map(languageOf).filter((name) => name && !hljs.getLanguage(name)));
  await Promise.all([...extra].map((name) => ZHIXU.load(`vendor/highlight/languages/${name}.min.js`)));
  blocks.forEach(decorate);
}

const languageOf = (pre) => (pre.dataset.lang === 'text' ? null : pre.dataset.lang);

function decorate(pre) {
  const code = pre.firstElementChild;
  const source = code.textContent.replace(/\n$/, '');
  const language = languageOf(pre);
  const notes = pre.nextElementSibling?.matches('.code-notes') ? pre.nextElementSibling : null;
  const marked = parseMarks(pre.dataset.mark);
  const numbered = 'lines' in pre.dataset || Boolean(notes);
  const lineCount = source.split('\n').length;
  const rawStart = pre.dataset.lines ? Number(pre.dataset.lines) : 1;
  const start =
    Number.isSafeInteger(rawStart) && rawStart >= 1 && Number.isSafeInteger(rawStart + (lineCount - 1)) ? rawStart : 1;

  code.textContent = source;
  if (language) code.innerHTML = hljs.highlight(source, { language }).value;
  if (numbered || marked.length) layLines(code, start, marked, numbered);

  const box = h('div.zx-code');
  pre.replaceWith(box);
  if (pre.dataset.file) {
    box.append(
      h(
        'div.zx-code-bar',
        null,
        h('span.zx-code-file', null, pre.dataset.file),
        language && h('span', null, hljs.getLanguage(language).name)
      )
    );
  }
  box.append(pre);
  keyboardScrollable(pre);
  if (navigator.clipboard) box.append(copyButton(source));
  if (notes) linkNotes(code, notes);
}

/** "3,5-7" → [[3, 3], [5, 7]]；按区间保存，不在用户输入上展开循环。 */
function parseMarks(spec = '') {
  const ranges = [];
  for (const part of spec.split(',').filter(Boolean)) {
    const found = /^(\d+)(?:-(\d+))?$/.exec(part.trim());
    if (!found) continue;
    const from = Number(found[1]);
    const to = found[2] === undefined ? from : Number(found[2]);
    if (Number.isSafeInteger(from) && Number.isSafeInteger(to) && from <= to) ranges.push([from, to]);
  }
  return ranges;
}

/** 把着色后的 HTML 按行拆开，每行一个 span；跨行的着色标签在新行里重新打开。 */
function layLines(code, start, marked, numbered) {
  const open = [];
  const lines = [''];
  for (const [token] of code.innerHTML.matchAll(/<span[^>]*>|<\/span>|\n|[^<\n]+/g)) {
    if (token === '\n') {
      lines[lines.length - 1] += '</span>'.repeat(open.length);
      lines.push(open.join(''));
      continue;
    }
    if (token === '</span>') open.pop();
    else if (token.startsWith('<span')) open.push(token);
    lines[lines.length - 1] += token;
  }
  code.classList.add('zx-lines');
  code.innerHTML = lines
    .map((html, index) => {
      const number = start + index;
      const isMarked = marked.some(([from, to]) => from <= number && number <= to);
      const state = isMarked ? ' is-marked' : '';
      const label = numbered ? ` data-n="${number}"` : '';
      return `<span class="zx-line${state}" data-line="${number}"${label}>${html}</span>`;
    })
    .join('');
}

function copyButton(source) {
  const button = h(
    'button.zx-tool.zx-copy',
    { type: 'button', 'aria-label': '复制代码', title: '复制代码' },
    icon('copy')
  );
  button.addEventListener('click', async () => {
    await navigator.clipboard.writeText(source);
    button.replaceChildren(icon('check'));
    button.classList.add('is-done');
    setTimeout(() => {
      button.replaceChildren(icon('copy'));
      button.classList.remove('is-done');
    }, 1600);
  });
  return button;
}

/** "6-8" → { from: 6, to: 8 }，"011" / "7-7" → 单行对象；不合法或超出安全整数返回 null。 */
function parseNoteRange(spec = '') {
  const found = /^(\d+)(?:-(\d+))?$/.exec(spec.trim());
  if (!found) return null;
  const from = Number(found[1]);
  const to = found[2] === undefined ? from : Number(found[2]);
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from > to) return null;
  return { from, to };
}

/** 讲解与代码行互相点亮：只在实际渲染的代码行里匹配范围；键盘聚焦或按钮激活可接管旧悬停。 */
function linkNotes(code, notes) {
  notes.classList.add('zx-code-notes');
  const renderedLines = $$('.zx-line', code).map((el) => ({ el, number: Number(el.dataset.line) }));
  const notesByLine = new Map();
  const entries = [];

  for (const note of notes.children) {
    const range = parseNoteRange(note.dataset.line);
    const lines = range
      ? renderedLines.filter(({ number }) => number >= range.from && number <= range.to).map(({ el }) => el)
      : [];
    const label = range
      ? range.from === range.to
        ? `第 ${range.from} 行`
        : `第 ${range.from}–${range.to} 行`
      : `第 ${note.dataset.line ?? ''} 行`;
    const button = h('button.zx-code-ref', { type: 'button', 'aria-pressed': 'false' }, label);
    const body = h('div.zx-code-note-body', null, ...note.childNodes);
    note.append(button, body);

    const entry = { note, button, lines };
    entries.push(entry);
    for (const line of lines) {
      let covered = notesByLine.get(line);
      if (!covered) {
        covered = [];
        notesByLine.set(line, covered);
      }
      covered.push(entry);
    }
  }

  let hoveredNote = null;
  let hoveredLine = null;
  let focusedNote = null;
  let pinnedNote = null;

  const sync = () => {
    const litNotes = new Set();
    const litLines = new Set();
    if (hoveredNote) {
      litNotes.add(hoveredNote.note);
      for (const line of hoveredNote.lines) litLines.add(line);
    } else if (hoveredLine) {
      const covered = notesByLine.get(hoveredLine);
      if (covered?.length) {
        litLines.add(hoveredLine);
        for (const entry of covered) litNotes.add(entry.note);
      }
    } else {
      const active = focusedNote ?? pinnedNote;
      if (active) {
        litNotes.add(active.note);
        for (const line of active.lines) litLines.add(line);
      }
    }
    for (const entry of entries) {
      entry.note.classList.toggle('is-lit', litNotes.has(entry.note));
      entry.button.setAttribute('aria-pressed', String(pinnedNote === entry));
    }
    for (const { el } of renderedLines) {
      el.classList.toggle('is-lit', litLines.has(el));
    }
  };

  const revealLine = (target) => {
    if (!target) return;
    const header = document.querySelector('.zx-header');
    const topEdge = header ? header.getBoundingClientRect().bottom : 0;
    const box = target.getBoundingClientRect();
    if (box.top < topEdge || box.bottom > innerHeight) {
      target.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
  };

  const isMouseHover = (event) => event.pointerType === 'mouse' && !matchMedia('(hover: none)').matches;

  for (const entry of entries) {
    entry.note.addEventListener('pointerenter', (event) => {
      if (!isMouseHover(event)) return;
      hoveredNote = entry;
      hoveredLine = null;
      sync();
    });
    entry.note.addEventListener('pointerleave', (event) => {
      if (!isMouseHover(event)) return;
      if (hoveredNote === entry) hoveredNote = null;
      sync();
    });
    entry.button.addEventListener('focus', () => {
      focusedNote = entry;
      hoveredNote = null;
      hoveredLine = null;
      sync();
    });
    entry.button.addEventListener('blur', () => {
      if (focusedNote === entry) focusedNote = null;
      sync();
    });
    entry.button.addEventListener('click', () => {
      hoveredNote = null;
      hoveredLine = null;
      if (pinnedNote === entry) {
        pinnedNote = null;
        if (focusedNote === entry) focusedNote = null;
        sync();
      } else {
        pinnedNote = entry;
        sync();
        revealLine(entry.lines[0]);
      }
    });
  }

  for (const line of notesByLine.keys()) {
    line.addEventListener('pointerenter', (event) => {
      if (!isMouseHover(event)) return;
      hoveredLine = line;
      hoveredNote = null;
      sync();
    });
    line.addEventListener('pointerleave', (event) => {
      if (!isMouseHover(event)) return;
      if (hoveredLine === line) hoveredLine = null;
      sync();
    });
  }
}

// —— math.js ——
/* 公式：用内置的 KaTeX 排版 .math 里的 LaTeX。 */


/* 读屏软件读公式，靠的是 KaTeX 输出里的 MathML。可是元素的“名字”只能是一串文字，MathML 进不去：
 * 选项、表头、链接、折叠标题这些靠自己的内容得名的地方，公式对名字没有贡献，只写了一个公式的选项就成了没有名字的单选框。
 * 这些地方的公式改当“一幅带替代文字的图”，替代文字是作者写的 LaTeX。
 * 旁注的注文不算它所在元素的名字，里面的公式照旧。 */
const NAMED_BY_CONTENT = 'a, button, dfn, label, summary, th, caption, figcaption, h1, h2, h3, h4';

const partOfName = (formula) => Boolean(formula.closest(`${NAMED_BY_CONTENT}, .zx-note`)?.matches(NAMED_BY_CONTENT));

async function enhanceMath(main) {
  const formulas = $$('.math', main);
  if (!formulas.length) return;

  await ZHIXU.need('math');
  for (const formula of formulas) {
    const display = formula.tagName === 'DIV';
    const source = formula.textContent;
    katex.render(source, formula, { displayMode: display, throwOnError: false });
    formula.classList.add('zx-math');
    if (partOfName(formula)) {
      formula.setAttribute('role', 'img');
      formula.setAttribute('aria-label', source.replace(/\s+/g, ' ').trim());
    }
    if (display) keyboardScrollable($('.katex-display', formula)); // 太长的独立公式在这一层里横向滚动
  }
}

// —— keep.js ——
/* 断行的两处修正。
 * 禁则：行内公式和旁注序号在浏览器眼里是“原子”，原子前后一律允许断行，
 * 后面的标点、前面的开引号因此会掉到下一行的行首或留在上一行的行尾。
 * 这里把“开引号 + 公式或旁注序号 + 紧跟的旁注 + 收尾标点”包进一个不折行的容器（.zx-keep）。
 * 旁注序号不和它前面的那个字分开，是样式管的（components.css 的“旁注的序号”），这里不用动页面结构。
 * 长串：很长的网址和标识符中间没有断行点，会整个掉到下一行，把上一行的字距拉开。
 * 允许“随便断”的话，三个内核又各有各的断法，收尾标点常被留在行首。这里只在字符之间放 <wbr>：
 * 一簇是一个字符连着它后面的收尾标点，开引号连着它后面的那个字符，断点因此永远不在禁则的位置。 */


const CLOSERS = /^[，。、；：？！）》」』”’〉】〕］｝,.;:?!)\]%]+/;

const QUOTES = '“”‘’「」『』"\'`';

const OPENERS = `（《〈【〔［｛([{${QUOTES}`;

const OPENERS_ONLY = /^[（《〈【〔［｛“‘「『([{]$/;

const LONG_RUN = /[!-~]{20,}/; // 连续 20 个以上不带空格的西文字符

function tuneBreaks(main) {
  for (const el of $$(':not(pre) > code, a', main)) {
    const only = el.childNodes.length === 1 && el.firstChild;
    if (only?.nodeType !== Node.TEXT_NODE || !LONG_RUN.test(only.data)) continue;
    const parts = clusters(only.data);
    el.replaceChildren(...parts.flatMap((part, index) => (index ? [h('wbr'), part] : [part])));
  }

  for (const atom of $$('span.zx-math, sup.zx-ref', main)) {
    if (atom.parentElement.classList.contains('zx-keep')) continue; // 已经被前一个原子收进去了
    const run = [atom];
    const before = atom.previousSibling;
    if (atom.matches('span.zx-math') && before?.nodeType === Node.TEXT_NODE && OPENERS_ONLY.test(before.data.at(-1))) {
      run.unshift(before.splitText(before.length - 1)); // 开引号跟公式走，不留在上一行的行尾
    }
    for (let next = atom.nextSibling; next; next = run.at(-1).nextSibling) {
      if (next.nodeType === Node.ELEMENT_NODE && next.matches('sup.zx-ref, span.zx-note')) {
        run.push(next);
        continue;
      }
      const tail = next.nodeType === Node.TEXT_NODE && next.data.match(CLOSERS)?.[0];
      if (tail) {
        next.splitText(tail.length);
        run.push(next);
      }
      break;
    }
    if (run.length === 1) continue;
    const keep = h('span.zx-keep');
    run[0].before(keep);
    keep.append(...run);
    if (atom.matches('span.zx-math')) letFormulaBreak(atom);
  }
}

/* 把一串字符分成不许断开的簇：开引号连着后面的那个字符，一个字符连着它后面那串收尾标点，
 * 结尾的空白跟着最后一簇走（下一簇自己带着开头的空白）。簇与簇之间才是可以断的地方。 */
function clusters(text) {
  const parts = [];
  let open = false; // 上一簇以开引号或开括号结尾，这一簇要接上去
  for (const char of text) {
    const sticks = open || (parts.length > 0 && CLOSERS.test(char));
    if (sticks) parts[parts.length - 1] += char;
    else parts.push(char);
    open = OPENERS.includes(char);
  }
  return parts.map((part) => h('span.zx-long', null, part));
}

/** 长公式仍然要能在内部断行：把最后一段单独留在不折行的环境里，前面各段恢复可断。 */
function letFormulaBreak(formula) {
  const pieces = $$('.katex-html > .katex-base', formula);
  if (pieces.length < 2) return;
  const head = pieces[0].parentElement;
  const tail = head.cloneNode(false);
  head.classList.add('zx-wrap');
  head.after(tail);
  tail.append(pieces.at(-1));
}

// —— grading.js ——
/* 小测的判分：纯函数，不碰页面，可以直接在 Node 里测试。
 * 题目有四种：choice 单选、multi 多选、fill 填空、self 自评。 */

const tidy = (text) => text.normalize('NFKC').trim().toLowerCase();

/** 题型：有选项的是选择题（答案里有逗号就是多选）；没有选项而有答案的是填空；都没有的是自评。 */
function kindOf(hasOptions, answer) {
  if (hasOptions) return answer.includes(',') ? 'multi' : 'choice';
  return answer ? 'fill' : 'self';
}

/** 读者给的答案对不对。given：选择题是选中的字母（多个用逗号连起来），填空题是填进去的文字。 */
function isRight(kind, answer, given) {
  return kind === 'fill' ? answer.split('|').map(tidy).includes(tidy(given)) : given === answer;
}

/** 给读者看的正确答案："B"、"A、C"，填空题取第一个写法。 */
function answerText(kind, answer) {
  return kind === 'fill' ? answer.split('|')[0] : answer.toUpperCase().replaceAll(',', '、');
}

/**
 * 作答一次之后题目到了哪一步：right、wrong，或者 retry。
 * retry 是“第一次答错而题目带提示”：先给提示，让读者再试一次。tries 是连这一次在内答了几次。
 */
function phaseAfter({ kind, answer, hasHint }, tries, given) {
  if (isRight(kind, answer, given)) return 'right';
  return tries === 1 && hasHint ? 'retry' : 'wrong';
}

// —— quiz.js ——
/* 小测：单选、多选、填空、自评。
 * 第一次答错先给提示，再错才揭晓；成绩按“第一次是否答对”记录，答错的题进入首页的错题回顾。
 * 判分在 grading.js 里。这里只管页面：每道题有一个 phase，页面照着 phase 画，不从页面读回状态。 */


const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const KIND_NAMES = { choice: '单选', multi: '多选', fill: '填空', self: '自评' };
const optionList = (el) => $$(':scope > ol', el).pop();

/**
 * 读出这一讲的小测：{ el, key, stem }。key 是学习记录里这道题的身份，stem 是作者写下的题干。
 * 要趁页面还是作者写的样子来读：别的组件后来加进去的文字（旁注序号、自动填上的编号）不能混进题干。
 */
function readQuizzes(main) {
  return $$('div.quiz', main).map((el) => {
    const list = optionList(el);
    const stem = [...el.children]
      .filter((child) => child !== list && !child.matches('.hint, .explain'))
      .map((child) => child.textContent)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { el, stem, key: el.id || `q${hash(stem)}` };
  });
}

/** 把读出来的小测变成可以作答的题；成绩变化时调用 onChange。 */
function enhanceQuizzes(main, quizzes, onChange) {
  quizzes.forEach((quiz, index) => setup(quiz, index + 1, onChange));
  if (quizzes.length) main.append(answerSheet(quizzes));
}

/** 本讲小测的成绩：{ total, right }。 */
function quizScore(quizzes) {
  const saved = record().quiz[page.file] ?? dict();
  return { total: quizzes.length, right: quizzes.filter((quiz) => own(saved, quiz.key)?.ok).length };
}

function setup({ el, key, stem }, number, onChange) {
  const list = optionList(el);
  const answer = el.dataset.answer ?? '';
  const kind = kindOf(Boolean(list), answer);
  const hint = $(':scope > .hint', el);
  const explain = $(':scope > .explain', el);
  const question = { kind, answer, hasHint: Boolean(hint) };

  el.id ||= `zx-quiz-${key}`;
  el.dataset.key = key;
  el.dataset.kind = kind;
  el.dataset.label = `小测 ${number} · ${KIND_NAMES[kind]}`;
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', el.dataset.label);

  const options = [...(list?.children ?? [])].map((item, index) => {
    const input = h('input', { type: kind === 'multi' ? 'checkbox' : 'radio', name: el.id, value: LETTERS[index] });
    item.append(h('label.zx-opt', null, input, h('span', null, ...item.childNodes)));
    return { item, input };
  });
  const field =
    kind === 'fill' ? h('input.zx-fill', { type: 'text', autocomplete: 'off', 'aria-label': '你的答案' }) : null;
  const action = h('button.zx-btn', { type: 'button' });
  const verdicts =
    kind === 'self'
      ? [h('button.zx-btn', { type: 'button' }, '我答对了'), h('button.zx-btn', { type: 'button' }, '没答对')]
      : [];
  const status = h('span.zx-quiz-status', { role: 'status' });
  const bar = h('div.zx-quiz-bar', null, field, action, verdicts, status);
  if (explain) explain.before(bar);
  else el.append(bar);

  /* 这道题走到了哪一步：
   * idle 待答 → retry 给了提示、再答一次 → right / wrong 已揭晓；自评题是 idle → reference 对照答案 → right / wrong。 */
  let phase = 'idle';
  let tries = 0;

  /** 照着 phase 把题目画出来；message 是这一步对读者说的话。 */
  function paint(message) {
    const revealed = phase === 'right' || phase === 'wrong';
    el.dataset.state = phase;
    status.textContent = message;
    for (const { item, input } of options) {
      input.disabled = revealed;
      if (!revealed) delete item.dataset.mark;
      else if (answer.split(',').includes(input.value)) item.dataset.mark = 'right';
      else if (input.checked) item.dataset.mark = 'wrong';
    }
    if (field) field.disabled = revealed;
    if (hint) hint.hidden = phase !== 'retry';
    if (explain) explain.hidden = !revealed && phase !== 'reference';
    for (const button of verdicts) button.hidden = phase !== 'reference';
    action.hidden = phase === 'reference';
    action.textContent = revealed ? '重做' : kind === 'self' ? '看参考答案' : '检查答案';
  }

  function restart() {
    for (const { input } of options) input.checked = false;
    if (field) field.value = '';
    phase = 'idle';
    tries = 0;
    paint('');
  }

  /** 这道题答完了：记下成绩（只认第一次），揭晓答案。 */
  function settle(right, message) {
    phase = right ? 'right' : 'wrong';
    update((data) => {
      data.quiz[page.file] ??= dict();
      data.quiz[page.file][key] = { ok: right && tries === 1, at: today(), stem: stem.slice(0, 80), id: el.id };
    });
    paint(message);
    onChange();
  }

  function check() {
    const given = field
      ? field.value
      : options
          .filter(({ input }) => input.checked)
          .map(({ input }) => input.value)
          .join(',');
    if (!given.trim()) {
      paint(field ? '先填写答案' : '先选一个选项');
      return;
    }
    tries += 1;
    const next = phaseAfter(question, tries, given);
    if (next === 'retry') {
      phase = next;
      paint('不对，再想想');
    } else if (next === 'right') {
      settle(true, tries === 1 ? '回答正确' : '这次对了');
    } else {
      settle(false, `正确答案：${answerText(kind, answer)}`);
    }
  }

  action.addEventListener('click', () => {
    if (phase === 'right' || phase === 'wrong') {
      restart();
    } else if (kind === 'self') {
      phase = 'reference';
      paint('对照参考答案，自己判断');
    } else {
      check();
    }
  });
  verdicts.forEach((button, index) => {
    button.addEventListener('click', () => {
      tries = 1;
      settle(index === 0, index === 0 ? '记为答对' : '记为没答对');
    });
  });
  field?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !composing(event)) check();
  });

  // 作者可以给题写 id="constructor" 这样的名字：键只在对象自己的属性里找
  const saved = own(record().quiz[page.file] ?? dict(), key);
  if (saved) phase = saved.ok ? 'right' : 'wrong';
  paint(!saved ? '' : saved.ok ? '上次答对了' : '上次没答对，可以重做');
}

/** 参考答案页：只在打印时出现。 */
function answerSheet(quizzes) {
  const items = quizzes.map(({ el }) => {
    const answer = el.dataset.answer;
    const explain = $(':scope > .explain', el);
    const item = h('li', null, answer && h('strong', null, answerText(el.dataset.kind, answer)));
    if (explain) item.append(...[...explain.cloneNode(true).childNodes]);
    return item;
  });
  return h('section.zx-answers', null, h('h2', null, '参考答案'), h('ol', null, items));
}

// —— widgets.js ——
/* 三个小组件：步进演示、选项卡、任务清单。 */


/** 步进演示：每个 figure 是一帧，按钮在帧之间切换。所有帧叠在同一格里，高度取最高的一帧。 */
function enhanceSteppers(main) {
  for (const el of $$('div.stepper', main)) {
    const frames = $$(':scope > figure', el);
    const prev = h('button.zx-btn', { type: 'button' }, icon('prev'), '上一步');
    const next = h('button.zx-btn', { type: 'button' }, '下一步', icon('next'));
    const count = h('span.zx-stepper-count', { 'aria-live': 'polite' });
    const go = (index) => {
      frames.forEach((frame, position) => frame.classList.toggle('is-current', position === index));
      el.dataset.step = index + 1;
      count.textContent = `${index + 1} / ${frames.length}`;
      prev.disabled = index === 0;
      next.disabled = index === frames.length - 1;
    };
    prev.addEventListener('click', () => go(Number(el.dataset.step) - 2));
    next.addEventListener('click', () => go(Number(el.dataset.step)));
    el.dataset.label = '演示';
    el.append(h('div.zx-stepper-bar', null, prev, count, next));
    frames.forEach((frame, index) => revealable(frame, () => go(index)));
    go(0);
  }
}

/**
 * 选项卡：读者选过的名字会被记住，全课同名的选项卡一起切换。
 * 返回一个函数：把每一组的指示条放到选中的选项卡下面。它要量尺寸，所以留给调用的人在页面改完之后再做。
 */
function enhanceTabs(main) {
  const groups = $$('div.tabs', main).map((el, order) => {
    const panels = $$(':scope > [data-tab]', el);
    const tabs = panels.map((panel, index) => {
      const id = `zx-tab-${order + 1}-${index + 1}`;
      panel.id ||= `zx-tabpanel-${order + 1}-${index + 1}`;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', id);
      return h('button.zx-tab', { type: 'button', role: 'tab', id, 'aria-controls': panel.id }, panel.dataset.tab);
    });
    const list = h('div.zx-tablist', { role: 'tablist' }, tabs);
    el.classList.add('zx-tabs');
    el.prepend(list);
    return { list, panels, tabs, labels: panels.map((panel) => panel.dataset.tab) };
  });

  /** 选中 label 这一个：亮出它的面板。指示条不在这里挪。 */
  const select = (group, label) => {
    group.panels.forEach((panel, index) => {
      const on = panel.dataset.tab === label;
      panel.hidden = !on;
      group.tabs[index].setAttribute('aria-selected', String(on));
      group.tabs[index].tabIndex = on ? 0 : -1;
    });
  };

  /** 指示条挪到选中的那个选项卡下面。 */
  const underline = ({ list, tabs }) => {
    const tab = tabs.find((item) => item.tabIndex === 0);
    list.style.setProperty('--tab-x', `${tab.offsetLeft}px`);
    list.style.setProperty('--tab-w', `${tab.offsetWidth}px`);
  };

  /** 读者换到 label：全课同名的一起换。 */
  const choose = (label) => {
    update((data) => {
      data.tabs = [label, ...data.tabs.filter((name) => name !== label)].slice(0, 12);
    });
    for (const group of groups.filter((item) => item.labels.includes(label))) {
      select(group, label);
      underline(group);
    }
  };

  // 还没显示出来的选项卡量不出宽度（比如写在小测的解析里，揭晓之前不占地方）：这一排的尺寸一变，指示条重新就位
  const resized = new ResizeObserver((entries) => {
    for (const { target } of entries) underline(groups.find((group) => group.list === target));
  });
  onClear(() => resized.disconnect());

  const preferred = record().tabs;
  for (const group of groups) {
    select(group, preferred.find((label) => group.labels.includes(label)) ?? group.labels[0]);
    resized.observe(group.list);
    for (const panel of group.panels) {
      revealable(panel, () => {
        select(group, panel.dataset.tab);
        underline(group);
      });
    }
    group.tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => choose(group.labels[index]));
      tab.addEventListener('keydown', (event) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
        if (!step) return;
        const target = group.tabs[(index + step + group.tabs.length) % group.tabs.length];
        target.focus();
        target.click();
      });
    });
  }
  return () => groups.forEach(underline);
}

/** 读出每项任务的键（任务 → 键）：按作者写下的任务文字算，所以要趁页面还没被改写时读。 */
function readTasks(main) {
  return new Map($$('ul.tasks > li', main).map((item) => [item, hash(item.textContent.trim())]));
}

/** 任务清单：勾选状态按任务的键保存。 */
function enhanceTasks(main, keys) {
  const done = new Set(record().tasks[page.file]);
  for (const list of $$('ul.tasks', main)) {
    list.classList.add('zx-tasks');
    for (const item of list.children) {
      const key = keys.get(item);
      const input = h('input', { type: 'checkbox', checked: done.has(key) });
      input.addEventListener('change', () => {
        update((data) => {
          const keys = new Set(data.tasks[page.file]);
          if (input.checked) keys.add(key);
          else keys.delete(key);
          data.tasks[page.file] = [...keys];
        });
      });
      item.append(h('label.zx-task', null, input, h('span.zx-box'), h('span.zx-task-text', null, ...item.childNodes)));
    }
  }
}

// —— figures.js ——
/* 图与表：宽表格横向滚动；显示得比原图小的图，可以点开看原始大小；
 * 正文栏里放不下的表格、代码和图，宽屏上伸进右侧的页边。 */


/** 图的原始宽度：位图是它的像素宽，内联 SVG 是 viewBox 的宽。 */
const naturalWidth = (media) => media.naturalWidth ?? media.viewBox.baseVal.width;

/** 只有显示得比原图小的图才值得放大：给它所在的 figure 加上 .zx-zoom。 */
function judge(media) {
  const shrunk = naturalWidth(media) > media.getBoundingClientRect().width + 1;
  media.parentElement.classList.toggle('zx-zoom', shrunk);
}

function enhanceFigures(main) {
  for (const table of $$('table', main)) {
    const box = h('div.zx-table');
    table.replaceWith(box);
    box.append(table);
    keyboardScrollable(box);
  }

  const lightbox = dialog('zx-dialog.zx-dialog--lightbox');
  lightbox.addEventListener('click', () => lightbox.close());
  const zoom = (figure) => {
    const copy = figure.cloneNode(true);
    copy.removeAttribute('id');
    copy.classList.remove('zx-zoom');
    $('.zx-zoom-btn', copy).remove();
    lightbox.replaceChildren(copy);
    show(lightbox);
  };

  // 值不值得放大，位图载入、窗口变宽变窄都会改变；页面就位时 fitWide 也看一遍，不等观察器的第一次回报
  const watcher = new ResizeObserver((entries) => entries.forEach(({ target }) => judge(target)));
  // 放大看的浮层和这些图都是这一页的：单文件里换页时一起收掉
  onClear(() => {
    lightbox.remove();
    watcher.disconnect();
  });

  for (const figure of $$('figure', main)) {
    if (figure.hasAttribute('data-zx-visual')) continue;
    const media = $(':scope > svg, :scope > img', figure);
    if (!media) continue;
    // 内联 SVG 默认会撑满栏宽；按 viewBox 的宽度显示，图里的字号才和正文协调
    if (media.viewBox) media.setAttribute('width', media.viewBox.baseVal.width);
    if (figure.closest('.stepper')) continue;
    media.after(tool('expand', '放大查看', () => zoom(figure), '.zx-zoom-btn'));
    media.addEventListener('click', () => {
      if (figure.classList.contains('zx-zoom')) zoom(figure);
    });
    watcher.observe(media);
    media.addEventListener('load', () => {
      judge(media);
      fitWide();
    });
  }
}

/**
 * 放不下的表格、代码和图伸进页边：给它们加上 .zx-wide，怎么伸由样式定（layout.css）。
 * 只看小节里直接放着的那些；别的容器（提示卡、选项卡、例题……）里面的不往外伸。
 * 放不放得下要按正文栏的宽度来量，所以每次都先把它们全收回来，量完再伸出去。
 * 伸出去以后，图显示得有多宽才定下来：值不值得放大，在这里接着看一遍。
 */
function fitWide() {
  const blocks = $$('main > section:not(.recap) > :is(.zx-table, .zx-code, figure)');
  for (const block of blocks) block.classList.remove('zx-wide');
  const cramped = blocks.filter(isCramped); // 到这里才排一次版，一次量完
  for (const block of cramped) block.classList.add('zx-wide');
  $$('main figure:has(> .zx-zoom-btn) > :is(svg, img)').forEach(judge);
}

/** 这一块在正文栏里放不下：图的原始宽度比栏宽，或者表格、代码要横向滚动才看得全。 */
function isCramped(block) {
  if (block.hasAttribute('data-zx-visual')) return false;
  const media = $(':scope > svg, :scope > img', block);
  if (media) return naturalWidth(media) > block.clientWidth;
  const scroller = $(':scope > pre', block) ?? block;
  return scroller.scrollWidth > scroller.clientWidth;
}

/**
 * 正文栏的宽度变了（读者换了字号，或者窗口从很窄变宽），就重新量一遍。column 是任何一个和正文栏等宽的元素。
 * 量的时候会改动版面，不能在观察器的回调里直接做，放到下一帧。
 */
function refitOnResize(column) {
  let width = column.clientWidth;
  const observer = new ResizeObserver(() => {
    if (column.clientWidth === width) return;
    width = column.clientWidth;
    requestAnimationFrame(fitWide);
  });
  observer.observe(column);
  onClear(() => observer.disconnect());
}

// —— visual-artifacts.js ——
const VISUAL_MAX_BYTES = 2 * 1024 * 1024;
const VISUAL_ALLOWED_LIBS = new Set(['d3', 'dagre', 'katex', 'ui']);
const VISUAL_RUNTIME_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
const visualLibCache = new Map();

async function visualGunzipBase64(b64) {
  const bytes = Uint8Array.from(atob(b64.replace(/\s+/g, '')), (character) => character.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > VISUAL_MAX_BYTES) {
      await reader.cancel();
      throw new Error('图件超过 2 MiB 上限');
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
}

async function visualLoadLib(id) {
  if (!VISUAL_ALLOWED_LIBS.has(id)) throw new Error(`未知共享图件库：${id}`);
  if (visualLibCache.has(id)) return visualLibCache.get(id);
  const promise = (async () => {
    if (id === 'katex' && ZHIXU.packed && ZHIXU.readFile) {
      const css = ZHIXU.readFile('vendor/katex/katex.min.css');
      const js = ZHIXU.readFile('vendor/katex/katex.min.js');
      if (css && js) return { css, js };
    }
    await ZHIXU.load(`vendor/visual/${id}.js`);
    const entry = ZHIXU.visualLibs?.[id];
    if (!entry) throw new Error(`共享图件库未就绪：${id}`);
    if (id === 'katex') {
      const [css, js] = await Promise.all([visualGunzipBase64(entry.css), visualGunzipBase64(entry.js)]);
      return { css, js };
    }
    const text = await visualGunzipBase64(entry);
    return id === 'ui' ? { css: text } : { js: text };
  })().catch((error) => {
    visualLibCache.delete(id);
    throw error;
  });
  visualLibCache.set(id, promise);
  return promise;
}

function visualSafeScript(text) {
  return text.replace(/<\/script/gi, '<\\/script');
}

function visualSafeStyle(text) {
  return text.replace(/<\/style/gi, '<\\/style');
}

const XHTML_NS = 'http://www.w3.org/1999/xhtml';
const RUNTIME_SHARED_LIBS = new Set(['d3', 'dagre', 'katex', 'ui']);
const RUNTIME_FORBIDDEN_ATTRS = new Set(['srcset', 'imagesrcset', 'imagesizes', 'ping', 'formaction', 'background']);
const RUNTIME_RESOURCE_ATTRS = new Set(['action', 'poster', 'data']);
const SAFE_RUNTIME_CSS_URL =
  /^data:(?:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml|avif)|font\/(?:woff2?|ttf|otf)|application\/font-woff2?);/i;
const SAFE_RUNTIME_IMAGE = /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml|avif);/i;
const RUNTIME_FORBIDDEN_TAGS = new Set([
  'base',
  'template',
  'noscript',
  'noframes',
  'noembed',
  'xmp',
  'plaintext',
  'listing',
  'form',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'audio',
  'video',
  'source',
  'track',
  'portal'
]);
const RUNTIME_HEAD_ALLOWED = new Set(['meta', 'title', 'style', 'script']);

function decodeRuntimeCssEscapes(text, allowCont) {
  return text.replace(/\\(?:([0-9a-fA-F]{1,6})[ \t\n]?|(\n)|(.))/g, (_, hex, nl, ch) => {
    if (nl !== undefined) return allowCont ? '' : '\n';
    if (ch !== undefined) return ch;
    const code = parseInt(hex, 16);
    if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '\uFFFD';
    return String.fromCodePoint(code);
  });
}

function readRuntimeCssQuoted(text, start) {
  const quote = text[start];
  let raw = '';
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\n') return null;
    if (ch === '\\') {
      if (i + 1 >= text.length) return null;
      const esc = text.slice(i).match(/^\\(?:[0-9a-fA-F]{1,6}[ \t\n]?|[\s\S])/);
      raw += esc[0];
      i += esc[0].length;
      continue;
    }
    if (ch === quote) return { value: decodeRuntimeCssEscapes(raw, true), end: i + 1 };
    raw += ch;
    i += 1;
  }
  return null;
}

function skipRuntimeCssBadString(text, start) {
  let i = start + 1;
  while (i < text.length) {
    if (text[i] === '\n') return i;
    if (text[i] === '\\' && i + 1 < text.length) {
      const esc = text.slice(i).match(/^\\(?:[0-9a-fA-F]{1,6}[ \t\n]?|[\s\S])/);
      i += esc[0].length;
      continue;
    }
    i += 1;
  }
  return text.length;
}

function readRuntimeBalancedParen(text, open) {
  let depth = 1;
  let i = open + 1;
  while (i < text.length) {
    if (text[i] === "'" || text[i] === '"') {
      const q = readRuntimeCssQuoted(text, i);
      if (!q) return -1;
      i = q.end;
      continue;
    }
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')' && --depth === 0) return i;
    i += 1;
  }
  return -1;
}

function validateRuntimeCss(css) {
  if (/<\/style/i.test(css)) throw new Error('图件样式含结束标记 </style');
  const pre = String(css ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\f/g, '\n')
    .replace(/\0/g, '\uFFFD');
  let stripped = '';
  for (let i = 0; i < pre.length;) {
    const ch = pre[i];
    if (ch === "'" || ch === '"') {
      const q = readRuntimeCssQuoted(pre, i);
      if (q) {
        stripped += pre.slice(i, q.end);
        i = q.end;
      } else {
        stripped += ' ';
        i = skipRuntimeCssBadString(pre, i);
      }
      continue;
    }
    if (ch === '/' && pre[i + 1] === '*') {
      const end = pre.indexOf('*/', i + 2);
      stripped += ' ';
      i = end === -1 ? pre.length : end + 2;
      continue;
    }
    if (ch === '\\' && i + 1 < pre.length && pre[i + 1] !== '\n') {
      const esc = pre.slice(i).match(/^\\(?:[0-9a-fA-F]{1,6}[ \t\n]?|.)/);
      if (esc) {
        const decoded = decodeRuntimeCssEscapes(esc[0], false);
        stripped += /['"\\()/*#]/.test(decoded) ? '\uFFFD' : decoded;
        i += esc[0].length;
        continue;
      }
    }
    stripped += ch;
    i += 1;
  }
  if (/<\/style/i.test(stripped)) throw new Error('图件样式含结束标记 </style');
  let unquoted = '';
  for (let i = 0; i < stripped.length;) {
    if (stripped[i] === "'" || stripped[i] === '"') {
      const q = readRuntimeCssQuoted(stripped, i);
      if (q) {
        unquoted += ' '.repeat(q.end - i);
        i = q.end;
        continue;
      }
    }
    unquoted += stripped[i];
    i += 1;
  }
  if (/@import(?![a-z0-9_-])/i.test(unquoted)) throw new Error('图件样式不支持 @import');
  for (const match of unquoted.matchAll(/(?<![a-z0-9_-])(?:url|src)\s*\(/gi)) {
    let i = match.index + match[0].length;
    while (i < stripped.length && /\s/.test(stripped[i])) i += 1;
    let target;
    if (stripped[i] === "'" || stripped[i] === '"') {
      const q = readRuntimeCssQuoted(stripped, i);
      if (!q) throw new Error('图件样式含未闭合的 url() 引号');
      target = q.value.trim();
      let rest = q.end;
      while (rest < stripped.length && /\s/.test(stripped[rest])) rest += 1;
      if (stripped[rest] !== ')') throw new Error('图件样式 url() 不允许修饰符或缺少右括号');
    } else {
      const close = stripped.indexOf(')', i);
      if (close === -1) throw new Error('图件样式含未闭合的 url()');
      target = stripped.slice(i, close).trim();
      if (/['"(\s]/.test(target)) throw new Error('图件样式 url() 语法非法');
    }
    if (!target || target.startsWith('#') || SAFE_RUNTIME_CSS_URL.test(target)) continue;
    throw new Error('图件样式不允许外部地址');
  }
  for (const match of unquoted.matchAll(/(?<![a-z0-9_-])(?:-webkit-)?image-set\s*\(/gi)) {
    const open = match.index + match[0].length - 1;
    const close = readRuntimeBalancedParen(stripped, open);
    if (close === -1) throw new Error('图件样式含未闭合的 image-set()');
    const body = stripped.slice(open + 1, close);
    for (let i = 0; i < body.length;) {
      if (/^type\s*\(/i.test(body.slice(i)) && (i === 0 || !/[a-z0-9_-]/i.test(body[i - 1]))) {
        const tOpen = body.indexOf('(', i);
        const tClose = readRuntimeBalancedParen(body, tOpen);
        if (tClose === -1) throw new Error('图件样式 image-set() 含未闭合 type()');
        i = tClose + 1;
        continue;
      }
      if (body[i] === "'" || body[i] === '"') {
        const q = readRuntimeCssQuoted(body, i);
        if (!q || !SAFE_RUNTIME_IMAGE.test(q.value.trim())) {
          throw new Error('图件样式 image-set() 只允许 data:image/ 地址');
        }
        i = q.end;
        continue;
      }
      i += 1;
    }
  }
}

function inspectVisualDoc(doc, stripComments, declaredLibs) {
  const htmlEl = doc.documentElement;
  const head = doc.head;
  const body = doc.body;
  if (!htmlEl || !head || !body || head.parentElement !== htmlEl || body.parentElement !== htmlEl) {
    throw new Error('图件缺少完整的 html > head 或 html > body');
  }
  if (stripComments) {
    const comments = [];
    const walker = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) comments.push(node);
    for (const node of comments) node.remove();
  }
  for (const el of doc.querySelectorAll('*')) {
    const tag = el.localName.toLowerCase();
    const isHtml = el.namespaceURI === XHTML_NS;
    if (RUNTIME_FORBIDDEN_TAGS.has(tag)) throw new Error(`图件不允许包含 <${tag}>`);
    if (!isHtml && tag === 'textarea') throw new Error('图件不允许在 SVG/MathML 中使用 <textarea>');
    if (!isHtml && (tag === 'title' || tag === 'style') && el.children.length > 0) {
      throw new Error(`图件不允许在外来命名空间 <${tag}> 中嵌套标签`);
    }
    if (tag === 'head' && el !== head) throw new Error('图件不允许重复 <head>');
    if (tag === 'body' && el !== body) throw new Error('图件不允许重复 <body>');
    if (el.parentElement === head && (!isHtml || !RUNTIME_HEAD_ALLOWED.has(tag))) {
      throw new Error(`图件 <head> 不允许包含 <${tag}>`);
    }
    if (tag === 'style') {
      const lib = el.getAttribute('data-zx-lib');
      if (lib) {
        const base = lib === 'katex-css' ? 'katex' : lib;
        if (!RUNTIME_SHARED_LIBS.has(base) || (declaredLibs && !declaredLibs.has(base))) {
          throw new Error(`图件含未声明的共享样式库 ${lib}`);
        }
      }
      validateRuntimeCss(el.textContent || '');
    }
    if (tag === 'script') {
      if (!isHtml) throw new Error('图件不允许在 SVG/MathML 中使用 <script>');
      const lib = el.getAttribute('data-zx-lib');
      if (lib && (!RUNTIME_SHARED_LIBS.has(lib) || (declaredLibs && !declaredLibs.has(lib)))) {
        throw new Error(`图件含未声明的共享脚本库 ${lib}`);
      }
      if (/<!--[\s\S]*?<\s*script\b/i.test(el.textContent || '')) {
        throw new Error('图件脚本含不安全的注释与 <script 嵌套序列');
      }
    }
    for (const item of el.attributes) {
      const key = item.name.toLowerCase();
      const local = (item.localName || key).toLowerCase();
      const val = item.value.trim();
      if (RUNTIME_FORBIDDEN_ATTRS.has(key)) throw new Error(`图件不允许属性 ${item.name}`);
      if (key === 'style') validateRuntimeCss(item.value);
      if (key === 'http-equiv') {
        if (!isHtml || tag !== 'meta' || el.parentElement !== head || val.toLowerCase() !== 'content-security-policy') {
          throw new Error('图件不允许非 CSP 或位置非法的 http-equiv');
        }
      }
      if (tag === 'script') {
        if (
          (key === 'type' && val.toLowerCase() === 'module') ||
          key === 'async' ||
          key === 'defer' ||
          key === 'nomodule' ||
          key === 'src' ||
          local === 'href' ||
          key.endsWith(':href')
        ) {
          throw new Error(`图件脚本不允许属性 ${item.name}`);
        }
        continue;
      }
      if (key === 'src') {
        if (tag === 'img') {
          if (!SAFE_RUNTIME_IMAGE.test(val)) throw new Error('图件 <img> 必须使用 data:image/ 地址');
        } else {
          throw new Error(`图件 <${tag}> 不允许带外部 src`);
        }
      } else if (local === 'href' || key.endsWith(':href') || RUNTIME_RESOURCE_ATTRS.has(key)) {
        if (val && !val.startsWith('#')) throw new Error(`图件不允许外部资源属性 ${item.name}`);
      }
    }
  }
  return { htmlEl, head };
}

/** 运行时纵深防御：与静态 validateVisualHtml 对齐全部资源/CSS 校验，经 DOMParser 双次解析不动点校验并在 html > head 首位注入严格离线 CSP。 */
function visualEnforcePolicy(html, rawLibs) {
  if (typeof html !== 'string' || !/<head[\s>]/i.test(html) || !/<body[\s>]/i.test(html)) {
    throw new Error('图件缺少完整的 head 或 body');
  }
  if (/<!-->|<!--->|--!>/.test(html)) {
    throw new Error('图件含有不规范的 HTML 注释结束符');
  }
  const declaredLibs = new Set(
    (rawLibs || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  );
  for (const name of declaredLibs) {
    if (!RUNTIME_SHARED_LIBS.has(name)) throw new Error(`未知共享库：${name}`);
  }
  const parser = new DOMParser();
  const doc1 = parser.parseFromString(html, 'text/html');
  const { htmlEl, head } = inspectVisualDoc(doc1, true, declaredLibs);
  const meta = doc1.createElement('meta');
  meta.setAttribute('http-equiv', 'Content-Security-Policy');
  meta.setAttribute('content', VISUAL_RUNTIME_CSP);
  head.prepend(meta);
  const serialized = htmlEl.outerHTML;
  const out = `<!doctype html>\n${serialized}`;

  // Second-pass fixed-point verification: reject any document whose DOM mutates upon HTML5 re-parsing (mXSS).
  const doc2 = parser.parseFromString(out, 'text/html');
  const second = inspectVisualDoc(doc2, false, declaredLibs);
  const firstMeta = second.head.firstElementChild;
  if (
    !firstMeta ||
    firstMeta.localName.toLowerCase() !== 'meta' ||
    firstMeta.getAttribute('http-equiv') !== 'Content-Security-Policy' ||
    firstMeta.getAttribute('content') !== VISUAL_RUNTIME_CSP ||
    second.htmlEl.outerHTML !== serialized
  ) {
    throw new Error('图件 HTML 重解析不稳定，已拒绝加载');
  }
  return out;
}

async function visualHydrateLibs(html, rawLibs) {
  const names = (rawLibs || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (!names.length) return html;
  const loaded = new Map();
  await Promise.all(
    names.map(async (name) => {
      loaded.set(name, await visualLoadLib(name));
    })
  );
  let out = html;
  out = out.replace(/<style\b([^>]*?)\sdata-zx-lib="([a-z0-9-]+)"([^>]*)><\/style>/gi, (match, pre, id, rest) => {
    const key = id === 'katex-css' ? 'katex' : id;
    const lib = loaded.get(key);
    return lib?.css ? `<style${pre}${rest}>${visualSafeStyle(lib.css)}</style>` : match;
  });
  out = out.replace(/<script\b([^>]*?)\sdata-zx-lib="([a-z0-9-]+)"([^>]*)><\/script>/gi, (match, pre, id, rest) => {
    const lib = loaded.get(id);
    return lib?.js ? `<script${pre}${rest}>${visualSafeScript(lib.js)}</script>` : match;
  });
  return out;
}

function enhanceVisualArtifacts(main) {
  const items = $$('figure[data-zx-visual]', main);
  if (!items.length) return;
  const signal = pageSignal();
  const frames = new Map();
  const sendTone = (frame) => {
    const raw = root.dataset.theme;
    const tone = raw === 'dark' || raw === 'sepia' ? raw : 'light';
    frame.contentWindow?.postMessage({ kind: 'zx-visual-tone', tone }, '*');
  };
  const allThemes = new MutationObserver(() => frames.forEach(sendTone));
  allThemes.observe(root, { attributeFilter: ['data-theme'] });

  function clearNotice(figure) {
    figure.querySelector(':scope > .zx-visual-notice')?.remove();
  }

  function showRuntimeNotice(figure) {
    if (figure.querySelector(':scope > .zx-visual-notice')) return;
    const reload = h('button.zx-visual-reload', { type: 'button' }, '重新加载图件');
    reload.addEventListener('click', () => {
      const current = frames.get(figure);
      if (current) {
        frames.delete(figure);
        current.remove();
      }
      figure.classList.remove('zx-visual-ready');
      clearNotice(figure);
      void display(figure);
    });
    const bar = h(
      'p.zx-visual-notice',
      { role: 'status' },
      h('span', null, '交互图运行出现异常，可继续查看或刷新。'),
      reload
    );
    const frame = frames.get(figure);
    if (frame) frame.after(bar);
    else figure.append(bar);
  }

  async function display(figure) {
    const text = figure.querySelector('[data-visual-fallback]');
    if (!text) return;
    try {
      const rawHtml = await visualGunzipBase64(figure.dataset.zxVisual || '');
      const enforced = visualEnforcePolicy(rawHtml, figure.dataset.visualLibs);
      const html = await visualHydrateLibs(enforced, figure.dataset.visualLibs);
      if (signal.aborted || !figure.isConnected) return;
      clearNotice(figure);
      const frame = h('iframe.zx-visual-frame', {
        sandbox: 'allow-scripts',
        referrerpolicy: 'no-referrer',
        title: figure.querySelector('figcaption')?.textContent.trim() || '课程交互图',
        srcdoc: html
      });
      frame.style.height = `${Math.min(960, Math.max(260, Number(figure.dataset.visualHeight) || 480))}px`;
      frames.set(figure, frame);
      frame.addEventListener('load', () => sendTone(frame));
      text.after(frame);
    } catch {
      // Malformed/unsafe payloads or missing decompression keep the static snapshot & fallback visible.
    }
  }

  const intersection = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        intersection.unobserve(entry.target);
        void display(entry.target);
      }
    },
    { rootMargin: '300px' }
  );
  items.forEach((item) => intersection.observe(item));

  addEventListener(
    'message',
    (event) => {
      const kind = event.data?.kind;
      if (!['zx-visual-size', 'zx-visual-error'].includes(kind)) return;
      for (const [figure, frame] of frames) {
        if (event.source !== frame.contentWindow) continue;
        if (kind === 'zx-visual-error') {
          if (/^ResizeObserver loop\b/i.test(String(event.data?.message ?? ''))) return;
          if (figure.classList.contains('zx-visual-ready')) {
            showRuntimeNotice(figure);
          } else {
            frames.delete(figure);
            frame.remove();
          }
          return;
        }
        if (!Number.isFinite(event.data.height)) return;
        frame.style.height = `${Math.min(960, Math.max(260, Math.ceil(event.data.height) + 2))}px`;
        figure.classList.add('zx-visual-ready');
        break;
      }
    },
    { signal }
  );
  signal.addEventListener(
    'abort',
    () => {
      intersection.disconnect();
      allThemes.disconnect();
      frames.clear();
    },
    { once: true }
  );
}

// —— lesson.js ——
/* 一讲的页面：讲头、编号、正文组件、讲末盖章与上下讲、阅读位置。
 * renderLesson 分五段把页面改完，先后有讲究，各段开头写明了它依赖什么；最后交回一个“就位”的函数。 */


/** 把这一讲的页面改完，返回“就位”的函数：页面放行之后调用它。 */
async function renderLesson() {
  const main = $('main');
  const lesson = page.lesson;
  const file = page.file;
  const title = document.title;

  // 一、读取。小测和任务的键按作者写下的文字来算，要趁页面还没被改写时读出来。这一段不改动页面
  const quizzes = readQuizzes(main);
  const tasks = readTasks(main);
  const targetGroups = snapshotAnnotationTargets(main);
  prepareNoteLesson(file, targetGroups);

  // 二、编号。小节、图、表、例、式各自编号，留空的链接填上目标的编号；后面的组件会把这些文字搬来搬去
  const { sections } = numberLesson(main, lesson);
  refreshRevisionSources(targetGroups);
  const recap = $(':scope > section.recap', main);
  if (recap) recap.id ||= 'zx-recap';
  const outline = recap
    ? [...sections, { id: recap.id, number: '', title: $('h2', recap).textContent.trim() }]
    : sections;

  // 三、组件。把作者写的标记变成能用的组件；讲头和讲末也在正文栏里，一并在这里建
  enhanceNotes(main);
  enhanceTerms(main);
  enhanceSteppers(main);
  const placeTabs = enhanceTabs(main);
  enhanceTasks(main, tasks);
  enhanceFigures(main);
  enhanceVisualArtifacts(main);
  $$('.cells', main).forEach(keyboardScrollable);
  routeLinks(main);
  linkHeadings(outline); // 引擎自己加的链接排在 routeLinks 之后：它只管作者写的
  const repaintFoot = buildFoot(main, lesson, quizzes);
  enhanceQuizzes(main, quizzes, repaintFoot);
  repaintFoot();
  buildHead(main, lesson, outline, { sections: sections.length, quizzes: quizzes.length });

  // 四、第三方库。代码着色和公式排版；它们排完，每一行有多宽才定下来，断行的调整紧跟其后
  await Promise.all([enhanceCode(main), enhanceMath(main)]);
  tuneBreaks(main);

  // 五、标题与记录。到这里页面改完了
  document.title = `${title} - ${course.title}`;
  update((data) => (data.last = file));

  // 就位。前面五段都不量尺寸：页面放行之前不占版面，量不出来；要量的事全在这里——目录栏滚到当前这一讲、
  // 现在读到哪一节、选项卡的指示条、落到锚点。它们连着做，浏览器排一次版就够，不用改一点排一遍
  const name = lesson ? `${lessonName(lesson)}　${title}` : title;
  return () => {
    buildSidebar(main, outline);
    trackReading(outline, (section) => {
      noteReadingSection(section);
      setRunningHead(section ? `${name}　${`${section.number} ${section.title}`.trim()}` : name);
      if (section) update((data) => (data.place[file] = section.id));
    });
    placeTabs();
    refitOnResize($('.zx-head', main));
    arrive();
    addEventListener('hashchange', arrive, { signal: pageSignal() });
  };
}

/** 作者写的链接：外部链接在新标签页打开；指向课程里某一页的，写法交给加载器。 */
function routeLinks(main) {
  for (const link of $$('a[href]', main)) {
    const href = link.getAttribute('href');
    const [file, id] = href.split('#');
    if (/^https?:\/\//.test(href)) {
      link.target = '_blank';
      link.rel = 'noopener';
    } else if (!file || file === 'index.html' || lessonByFile(file)) {
      // 首页和老式的「不带文件名、只有锚点」写法，都和讲义之间的链接一样交给加载器：单文件里才指得对
      link.href = ZHIXU.url(file || page.file, id);
    }
  }
}

/** 小节标题后面的链接：点击跳到这一节，也可以从链接的菜单复制目标地址。平时不显示。 */
function linkHeadings(outline) {
  for (const section of outline) {
    const label = `${section.number ? `${section.number} 节` : section.title}的链接`;
    const link = h('a.zx-anchor', { href: ZHIXU.url(page.file, section.id), 'aria-label': label }, icon('link'));
    $(':scope > h2', document.getElementById(section.id)).append(link);
  }
}

/** 讲头：讲次与单元、标题、导语、时长、上次读到的位置、学习目标。小节数和小测数是这一页现数的。 */
function buildHead(main, lesson, outline, counts) {
  const kicker =
    lesson &&
    h(
      'p.zx-kicker',
      null,
      h('span.zx-kicker-n', null, lessonName(lesson)),
      lesson.unit.title && h('span', null, lesson.unit.title)
    );
  const meta = h(
    'p.zx-meta',
    null,
    lesson && !lesson.stale && h('span', null, minutesText(lesson.minutes)),
    h('span', null, `${counts.sections} 个小节`),
    counts.quizzes > 0 && h('span', null, `${counts.quizzes} 道小测`)
  );

  const place = outline.findIndex((section) => section.id === record().place[page.file]);
  const resume =
    place > 0 &&
    !ZHIXU.anchor() &&
    h(
      'p.zx-resume',
      null,
      '上次读到 ',
      h(
        'a',
        { href: ZHIXU.url(page.file, outline[place].id) },
        `${outline[place].number} ${outline[place].title}`.trim()
      )
    );

  const head = h(
    'header.zx-head',
    null,
    kicker,
    $(':scope > h1', main),
    $(':scope > .lead', main),
    meta,
    resume,
    $(':scope > .goals', main)
  );
  main.prepend(head);
}

/** 讲末：盖章标记读完，下面是上一讲与下一讲。返回一个重绘函数，小测成绩变化时调用。 */
function buildFoot(main, lesson, quizzes) {
  const slot = h('button.zx-seal-slot', { type: 'button' });
  const heading = h('p.zx-finish-title');
  const detail = h('p.zx-finish-note');

  const paint = (fresh = false) => {
    const date = record().done[page.file];
    const score = quizScore(quizzes);
    slot.setAttribute('aria-pressed', String(Boolean(date)));
    slot.title = date ? '取消盖章' : '盖章，标记这一讲已读完';
    slot.replaceChildren(date ? seal('知序读毕', fresh) : '盖章');
    heading.textContent = date ? '这一讲读完了' : '读完了？盖个章';
    detail.textContent = [
      date ? `${date} 读毕` : '目录里会留下一枚小印',
      score.total && `小测答对 ${score.right} / ${score.total}`
    ]
      .filter(Boolean)
      .join('　');
    markDone(page.file, Boolean(date));
  };

  slot.addEventListener('click', () => {
    const saved = update((data) => {
      if (data.done[page.file]) delete data.done[page.file];
      else data.done[page.file] = today();
    });
    paint(true);
    if (!saved) detail.textContent = '没有记下来：浏览器不允许这个页面存储数据';
  });

  const link = (target, rel, label) =>
    target && h('a', { href: ZHIXU.url(target.file), rel }, h('span', null, label), target.title);
  const pager =
    lesson &&
    h(
      'nav.zx-pager',
      { 'aria-label': '上一讲与下一讲' },
      link(lessons[lesson.number - 2], 'prev', '上一讲'),
      link(lessons[lesson.number], 'next', '下一讲') ??
        link({ file: 'index.html', title: '回到目录' }, 'next', '全部读完')
    );

  main.append(h('footer.zx-foot', null, h('div.zx-finish', null, slot, h('div', null, heading, detail)), pager));
  return paint;
}

// —— matching.js ——
/* 搜索的匹配：在工具生成的索引里做子串匹配（中文没有词边界，子串最可靠）。
 * 都是纯函数，不碰页面，可以直接在 Node 里测试。词一律是小写的；索引里的文字保持原样，比较时再转小写。 */

const LIMIT = 30;
const lower = (text) => text.toLowerCase();

/** 读者输入的一串字 → 要找的词（小写，按空白分开）。 */
const wordsOf = (query) => lower(query).split(/\s+/).filter(Boolean);

/** 命中的条目：每个词都必须出现在标题或正文里；标题里命中的词多的排在前面，其余按索引里的先后。最多 30 条。 */
function searchHits(index, words) {
  if (words.length === 0) return [];
  return index
    .map((entry) => {
      const title = lower(entry.title);
      const text = lower(entry.text);
      if (!words.every((word) => title.includes(word) || text.includes(word))) return null;
      return { entry, score: words.filter((word) => title.includes(word)).length };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, LIMIT)
    .map((hit) => hit.entry);
}

/* 索引里的公式只是一个占位符（U+FFFC）：LaTeX 源码没有人按它来搜，直接去掉又会让前后的标点拼在一起。 */
const FORMULA = '￼';

/** 取第一个命中词前后的一小段正文；正文里没有命中（词只在标题里）就取开头。摘录里公式写成“[公式]”。 */
function excerptOf(text, words) {
  const hits = words.map((word) => lower(text).indexOf(word)).filter((at) => at >= 0);
  const at = hits.length ? Math.min(...hits) : 0;
  const from = Math.max(0, at - 16);
  return ((from > 0 ? '…' : '') + text.slice(from, from + 72)).replaceAll(FORMULA, '[公式]');
}

/** 把一段文字按命中的词切开：[[文字, 是不是命中], …]，各段连起来就是原文。 */
function splitHits(text, words) {
  text = text.replaceAll(FORMULA, '[公式]');
  const pieces = [];
  const haystack = lower(text);
  let cursor = 0;
  while (cursor < text.length) {
    const next = words
      .map((word) => ({ word, at: haystack.indexOf(word, cursor) }))
      .filter((match) => match.at >= 0)
      .sort((a, b) => a.at - b.at)[0];
    if (!next) break;
    if (next.at > cursor) pieces.push([text.slice(cursor, next.at), false]);
    pieces.push([text.slice(next.at, next.at + next.word.length), true]);
    cursor = next.at + next.word.length;
  }
  if (cursor < text.length) pieces.push([text.slice(cursor), false]);
  return pieces;
}

// —— search.js ——
/* 全文搜索的浮层。怎么匹配、摘哪一段，在 matching.js 里。 */


/** 建好搜索浮层，返回“打开搜索”的函数。 */
function setupSearch() {
  // 输入框和结果列表是一个“组合框”：焦点留在输入框里，方向键换的是 aria-activedescendant 指着的那一条
  const input = h('input', {
    type: 'text', // 不用 type="search"：它会先用 Esc 清空文字，而读者按 Esc 是想关掉浮层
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
  const el = dialog('zx-dialog.zx-dialog--search', h('div.zx-search-box', null, icon('search'), input), note, results);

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
      items[index].click();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    select(items[(index + step + items.length) % items.length]);
  });

  // 结果在本页时页面不会重新加载，浮层要自己关。地址变了，会由 hashchange 落到命中处；
  // 地址正好没变（搜到的就是当前这一节），浏览器什么也不做，这里自己落过去
  results.addEventListener('click', (event) => {
    const link = event.target.closest('a');
    if (!link) return;
    el.close();
    if (link.href === location.href) arrive();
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
  // 按住 Ctrl 或 Command 点，是让它在新的标签页里打开：这一页不换页，就不必把词带过去
  link.addEventListener('click', (event) => {
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey) carryFind(words, entry.file, entry.id);
  });
  return link;
}

/** 把命中的词包进 <mark>；全程只创建文本节点，不拼 HTML。 */
function highlight(text, words) {
  return splitHits(text, words).map(([piece, hit]) => (hit ? h('mark', null, piece) : piece));
}

// —— settings.js ——
/* 外观与设置：主题、字体、字号；学习记录的备份、恢复与清除；快捷键一览。 */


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
  [`${COMMAND_KEY} 0–6`, '正文 / 1–6 级标题'],
  [`${COMMAND_KEY} = / -`, '提升 / 降低标题级别（同 Typora）'],
  ['Alt+Shift+M', '行内公式'],
  ['Alt+Shift+T', `插入表格（避免浏览器占用 ${COMMAND_KEY} T）`],
  [`${COMMAND_KEY}+Shift+K / M`, '代码块 / 公式块（Firefox 若占用可用插入菜单或 /）'],
  [`${COMMAND_KEY}+Shift+H`, '分隔线'],
  [`${COMMAND_KEY} \\`, '清除行内格式'],
  [`${COMMAND_KEY} /`, '切换即时排版与 Markdown 源码'],
  [`${COMMAND_KEY} S`, '保存笔记 / 应用改写']
];

/* 换主题时渐变的颜色令牌。自定义属性要先登记成“颜色”，浏览器才知道怎么在两个值之间过渡。
 * 这份名单和 tokens.css 里每套主题定义的颜色一致（css.test.js 核对）。 */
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

/**
 * 读者换主题、换字体：颜色渐变过去。过渡只挂在根元素的这些令牌上，用到令牌的地方自然跟着变。
 * 打印前临时换成浅色、别的标签页改了设置，都不经过这里，直接换。
 * （不用视图过渡：WebKit 里过渡还没放完就开关浮层，页面会崩。）
 */
function restyle(change) {
  root.style.transition = THEME_COLORS.map((name) => `${name} var(--dur-2) var(--ease)`).join(', ');
  change();
  void getComputedStyle(root).color; // 读一下样式，过渡现在就开始，下面才等得到它们
  // 都放完了再把 transition 收回去；中途又换了一次的，留给后面那一次来收
  Promise.allSettled(root.getAnimations().map((animation) => animation.finished)).then(() => {
    if (root.getAnimations().length === 0) root.style.transition = '';
  });
}

/** 建好设置浮层，返回“打开设置”的函数。 */
function setupSettings() {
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

const FORMAT = 1; // 备份文件的格式版本

function backup() {
  const payload = { app: 'zhixu', format: FORMAT, course: course.id, exported: today(), record: record() };
  download(`${course.id}-学习记录-${today()}.json`, JSON.stringify(payload, null, 2), 'application/json');
}

/** 一句话说清一份记录里有什么。 */
function summarize(data) {
  const answers = Object.values(data.quiz).reduce((sum, lesson) => sum + Object.keys(lesson).length, 0);
  return `已读 ${Object.keys(data.done).length} 讲、笔记 ${Object.keys(data.notes).length} 条、小测记录 ${answers} 条`;
}

/** 读入备份文件。文件来自读者，内容不可信：先校验，再请读者确认，最后一次写入。返回给读者看的结果。 */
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

// —— main.js ——
/* 入口：搭外壳、渲染首页或一讲、绑定快捷键和打印，最后放行显示。
 * 它是“解析完再执行、执行完才画第一帧”的脚本：这里同步做完的事，读者在第一帧就能看到。
 * 单文件里换页也从这里走（boot.js）：搜索、设置、快捷键、打印跟着整个会话，只建一次；别的每一页重搭。 */


ZHIXU.started = true;
ZHIXU.onTurn = switchTo;

const FAVICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#2757c6" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20h5v-5h5v-5h5V5h3"/></svg>';

const search = setupSearch();
const settings = setupSettings();
bindKeys();
bindPrint();
setupNoteNavigation();

function boot() {
  document.head.append(h('link', { rel: 'icon', href: `data:image/svg+xml,${encodeURIComponent(FAVICON)}` }));
  return mount(() => turnSerial === 0);
}

/* 装配一次只做一趟。装配期间又换了地址，跳过排队的旧请求，只有最新一趟能就位。 */
let switching;
let turnSerial = 0;

/** 单文件里换到 file 这一页（地址变了，或者记录整份换掉了要重搭）。 */
function switchTo(file) {
  rememberNotebook();
  const serial = ++turnSerial;
  const current = () => serial === turnSerial;
  root.classList.remove('zx-ready');
  switching = switching
    .then(() => {
      if (current()) return turn(file, () => mount(current));
    })
    .catch((error) => {
      if (!current()) return;
      failed(error);
      root.classList.add('zx-ready');
    });
}

/**
 * 把这一页改完，再放行，放行之后才“就位”（滚到该在的地方、量目录栏）：放行之前页面不占版面，量不出东西。
 * 放行和就位是一口气做完的，中间浏览器没有机会把半成品画出来。
 */
async function mount(current) {
  buildHeader({ search, settings, notes: page.home ? null : toggleNotes });
  const settle = page.home ? renderHome() : await renderLesson();
  if (!current()) return;
  root.classList.remove('zx-loading');
  settle();
  await measure();
  if (current()) {
    root.classList.add('zx-ready');
    notesReady();
  }
}

/** 先排一次版，浏览器才知道这一页要用哪些字体；等它们都到了，页面才算最终状态，再量要伸进页边的块。 */
async function measure() {
  void document.body.offsetHeight;
  await document.fonts.ready;
  fitWide();
  refreshScrollers();
}

/** 单键快捷键。输入文字时、浮层打开时都不响应；Ctrl/⌘ K 任何时候都能唤出搜索。 */
function bindKeys() {
  // 首页的 ] 就是“开始阅读 / 继续阅读”。现在是哪一页，要看按下的那一刻：单文件里换页不重新运行这里
  const forward = () => (page.home ? $('.zx-cover-go').click() : go(1));
  const keys = { '/': search, n: toggleNotes, '[': () => go(-1), ']': forward };

  addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      if (event.target.closest('.zx-notebook') && (notebookEditing() || event.target.closest('.zx-note-link-form')))
        return;
      event.preventDefault();
      search();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || modalOpen()) return;
    if (event.target.closest('input, textarea, select, [contenteditable]')) return;
    const action = keys[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  });
}

function go(offset) {
  const target = page.lesson && lessons[page.lesson.number - 1 + offset];
  if (target) ZHIXU.go(target.file);
}

/** 打印：备好页眉的文字；打印前换成浅色并展开所有折叠内容，打印后恢复原样。 */
function bindPrint() {
  let restore;
  addEventListener('beforeprint', () => {
    // 打印稿的页眉（print.css 里的页边框）：课程名，和这一讲的名字。首页和没有登记的页面没有后一样
    const lesson = page.lesson ? `${lessonName(page.lesson)}　${page.lesson.title}` : '';
    root.style.setProperty('--print-course', JSON.stringify(course.title));
    root.style.setProperty('--print-lesson', JSON.stringify(lesson));

    const theme = root.dataset.theme;
    const folds = $$('details').map((details) => ({ details, open: details.open, name: details.getAttribute('name') }));
    root.dataset.theme = 'light';
    for (const { details } of folds) {
      details.removeAttribute('name'); // 同名的一组一次只能开一个：先解除分组，才能全部展开
      details.open = true;
    }
    restore = () => {
      root.dataset.theme = theme;
      for (const { details, open, name } of folds) {
        details.open = open;
        if (name !== null) details.setAttribute('name', name);
      }
    };
  });
  addEventListener('afterprint', () => restore());
}

// 从“后退”的缓存里恢复出来的页面是旧的：别的页面可能已经改过学习记录
addEventListener('pageshow', (event) => {
  if (event.persisted) rebuild();
});

switching = boot().catch((error) => {
  if (turnSerial === 0) ZHIXU.fail(error.message);
});

} catch (error) {
  ZHIXU.fail(error.message);
  throw error;
}
})();
