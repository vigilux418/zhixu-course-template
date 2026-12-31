/* A reader can gather evidence, leave a question, and attempt it again without seeing the prior explanation. */
import { $, h, icon, download } from './dom.js';
import { page, lessonByFile } from './course.js';
import { panel, show, guardPanel, closePanel } from './dialogs.js';
import { pageSignal } from './boot.js';
import { annotationLesson } from './annotation-targets.js';
import { markStudyHelp } from './store.js';
import { enableFigureQuotes, locateExcerpt, readExcerpts, selectionToolbar } from './excerpts.js';
import {
  STUDY_KEY,
  emptyQuestion,
  isStudy,
  questionCard,
  readStudy,
  saveStudy,
  studyMarkdown,
  studyModes,
  studyPrompt
} from './study-data.js';

const PENDING_SOURCE = STUDY_KEY + ':locate';
let noticeTimer;
function studyNotice(text) {
  let el = $('.zx-study-notice');
  if (!el) {
    el = h('div.zx-study-notice', { role: 'status' });
    document.body.append(el);
  }
  el.textContent = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => el.remove(), 4000);
}

function studyButton(label, click, primary = false) {
  const btn = h('button.zx-btn' + (primary ? '.zx-btn--primary' : ''), { type: 'button' }, label);
  btn.onclick = click;
  return btn;
}

const studyRow = (...items) => h('div.zx-study-row', null, items);
const studyNote = (text) => h('p.zx-study-note', null, text);
const studyText = (text) => h('p.zx-study-text', null, text);

/* Render whole, explicitly selected math expressions. The send preview remains exact plain text. */
function excerptView(ref) {
  const el = studyText(ref.text);
  if (/^\$[^$]+\$$/.test(ref.text)) {
    ZHIXU.need('math')
      .then(() => {
        if (el.isConnected)
          katex.render(ref.text.slice(1, -1), el, { throwOnError: false, trust: false, maxExpand: 300, maxSize: 5 });
      })
      .catch(() => {
        el.textContent = ref.text;
      });
  }
  return el;
}

function jumpExcerpt(ref, modal) {
  const file = annotationLesson(ref.file);
  if (!lessonByFile(file)) return studyNotice('讲次已移除，保留原摘录。');
  closePanel(modal);
  if (modal.open) return;
  if (file === page.file) return locateExcerpt(ref, studyNotice);
  if (!ZHIXU.write(PENDING_SOURCE, ref, 'sessionStorage')) return studyNotice('无法保存跳转位置。');
  ZHIXU.go(file, ref.anchor);
}

function excerptList(refs, modal, remove) {
  return refs.map((ref, i) => {
    const lesson = lessonByFile(annotationLesson(ref.file));
    const changed = !ref.version || ref.version !== lesson?.sourceVersion;
    const label = lesson ? '第 ' + lesson.number + ' 讲 · ' + lesson.title : '原讲次已移除';
    const title = h('button.zx-study-link', { type: 'button', disabled: !lesson }, '[' + (i + 1) + '] ' + label);
    title.onclick = () => jumpExcerpt(ref, modal);
    const drop = remove && studyButton('移除', () => remove(i));
    if (drop) drop.setAttribute('aria-label', '移除摘录 ' + (i + 1));
    return h(
      'div.zx-study-quote',
      null,
      studyRow(title, drop),
      excerptView(ref),
      changed && studyNote('旧版摘录 · 请回到原处核对'),
      ref.figure && studyNote('摘录时的图中状态')
    );
  });
}

function studyConnection() {
  const label = $('meta[name="zhixu-tutor"]')?.content;
  return label && location.hostname === '127.0.0.1' && /^\/[a-f0-9]{48}\/$/.test(location.pathname) ? label : null;
}

function studyDialog(data, commit, paintBadge) {
  $('.zx-study-notice')?.remove();
  const body = h('div.zx-dialog-body.zx-study-body');
  const status = h('p.zx-study-status', { role: 'status' });
  const modal = panel('zx-dialog.zx-study', '研读', body, status);
  modal.setAttribute('aria-label', '研读');
  const say = (text) => {
    status.textContent = text;
  };
  let pending;
  let dirty = false;
  const persist = () => {
    if (!commit(data)) {
      dirty = true;
      say('保存失败或另一页已更新。请先导出 Markdown，关闭后重新打开。');
      return false;
    }
    dirty = false;
    paintBadge();
    return true;
  };
  const stop = () => {
    pending?.abort();
    pending = null;
  };
  guardPanel(modal, (close) => {
    if (dirty && !confirm('还有未保存的变更，仍要关闭吗？')) return;
    stop();
    close();
  });
  modal.addEventListener(
    'close',
    () => {
      stop();
      modal.remove();
    },
    { once: true }
  );
  const downloadCard = (c) => download('zhixu-' + c.id + '.md', studyMarkdown(c), 'text/markdown');
  const resetBody = (...children) => {
    body.replaceChildren(...children.flat().filter(Boolean));
    body.scrollTop = 0;
    say('');
  };
  const toCards = () => {
    const list = data.cards.map((c) => {
      const title = c.question.trim() || c.refs[0].text;
      const view = studyButton(title.slice(0, 75) + (title.length > 75 ? '…' : ''), () => review(c));
      return h(
        'div.zx-card-item',
        null,
        studyNote(c.day + ' · ' + c.refs.length + ' 处摘录 · ' + (c.retry ? '已写重做' : '待重做')),
        view
      );
    });
    resetBody(
      studyRow(studyButton('返回提问', draftView), h('strong', null, '复习卡 · ' + data.cards.length)),
      list.length ? list : studyNote('保存问题后可以先独立作答，再回看摘录和原来的解释。')
    );
  };
  const review = (c) => {
    const field = h('textarea', {
      rows: 4,
      maxlength: 2000,
      'aria-label': '我的重做',
      placeholder: '先独立写下理由，再核对原文。'
    });
    field.value = c.retry;
    field.oninput = () => {
      c.retry = field.value;
      persist();
    };
    const answer = h(
      'details',
      null,
      h('summary', null, '核对原文与参考回复'),
      excerptList(c.refs, modal),
      c.reply && studyText(c.reply)
    );
    resetBody(
      studyRow(
        studyButton('全部复习卡', toCards),
        studyButton('导出 Markdown', () => downloadCard(c)),
        studyButton('删除', () => {
          if (!confirm('删除这张复习卡及重做记录？')) return;
          const old = data.cards;
          data.cards = old.filter((item) => item.id !== c.id);
          if (persist()) toCards();
          else data.cards = old;
        })
      ),
      h('h3', null, c.question || '试着复述当时的疑问'),
      studyNote(c.day + ' · ' + studyModes[c.mode] + ' · 自由练习，不计入小测成绩'),
      field,
      answer
    );
  };
  function draftView() {
    const draft = data.draft;
    const modes = h(
      'select',
      { 'aria-label': '求助方式' },
      Object.entries(studyModes).map(([value, label]) => h('option', { value }, label))
    );
    modes.value = draft.mode;
    const question = h('textarea', {
      rows: 3,
      maxlength: 2000,
      'aria-label': '我的疑问',
      placeholder: '例如，为什么这一步可以排除中点？'
    });
    question.value = draft.question;
    const revise = () => {
      draft.question = question.value;
      draft.mode = modes.value;
      if (draft.reply) {
        draft.reply = '';
        reply.replaceChildren();
      }
      persist();
    };
    question.oninput = revise;
    modes.onchange = revise;
    const reply = h('div.zx-study-reply');
    function showReply() {
      if (draft.reply)
        reply.replaceChildren(
          h('strong', null, 'AI 参考回复'),
          studyText(draft.reply),
          studyNote('请点上方编号核对依据。模型可能出错。')
        );
    }
    showReply();
    const list = excerptList(draft.refs, modal, (i) => {
      draft.refs.splice(i, 1);
      draft.reply = '';
      draftView();
      persist();
    });
    const next = studyButton('预览提问', preview, true);
    const save = studyButton('存为复习卡', () => {
      if (!draft.question.trim()) {
        question.focus();
        return say('写下一个问题，方便下次独立作答。');
      }
      const c = questionCard(draft);
      data.cards.unshift(c);
      data.draft = emptyQuestion();
      if (!persist()) {
        data.draft = draft;
        data.cards.shift();
        return;
      }
      draftView();
      say('已存入复习卡，下次可先答后看。');
    });
    next.disabled = save.disabled = !draft.refs.length;
    const help = studyButton('继续阅读', () => closePanel(modal));
    const actions = studyRow(
      next,
      save,
      draft.refs.length ? studyButton('导出 Markdown', () => downloadCard(questionCard(draft))) : null
    );
    resetBody(
      studyRow(modes, studyButton('复习卡（' + data.cards.length + '）', toCards)),
      question,
      studyRow(h('strong', null, '摘录 · ' + draft.refs.length + ' / 8'), help),
      list,
      !list.length && studyNote('选中正文后点「摘录」，可跨讲累积。也可在段落菜单或支持的交互图中添加。'),
      reply,
      actions
    );
  }
  function preview() {
    const draft = data.draft;
    const message = studyPrompt(draft);
    const provider = studyConnection();
    const back = studyButton('返回编辑', () => {
      stop();
      draftView();
    });
    const copy = studyButton('复制提问', async () => {
      try {
        await navigator.clipboard.writeText(message);
        say('已复制提问。');
      } catch {
        say('浏览器未允许复制，请手动选择上方文字。');
      }
    });
    const send = studyButton(
      '发送给 AI',
      async () => {
        if (pending) return;
        if (!persist()) return;
        if (!markStudyHelp(draft.refs.map((r) => ({ ...r, file: annotationLesson(r.file) }))))
          return say('题目已更新或无法记录求助，请回原题重新摘录。');
        const controller = new AbortController();
        pending = controller;
        send.disabled = true;
        back.textContent = '取消请求';
        say('正在等待回复…');
        try {
          const res = await fetch(location.pathname + 'ask', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Zhixu-Study': '1' },
            body: JSON.stringify({ message }),
            signal: controller.signal,
            redirect: 'error',
            cache: 'no-store'
          });
          const payload = await res.json();
          if (!res.ok || typeof payload.text !== 'string' || !payload.text.trim() || payload.text.length > 8000)
            throw new Error(payload.error || 'Invalid provider response');
          if (pending !== controller || !modal.open) return;
          draft.reply = payload.text;
          const invalid = [...draft.reply.matchAll(/\[(\d+)\]/g)].some(
            ([, n]) => Number(n) < 1 || Number(n) > draft.refs.length
          );
          draftView();
          if (persist()) say(invalid ? '回复中含不存在的引用编号，请核对。' : '回复已保存到本机。');
          $('.zx-study-reply', body).scrollIntoView({ block: 'nearest' });
        } catch (err) {
          if (!controller.signal.aborted) say('请求没有完成。' + err.message);
        } finally {
          if (pending === controller) pending = null;
          send.disabled = false;
          back.textContent = '返回编辑';
        }
      },
      true
    );
    const hasQuiz = draft.refs.some((r) => r.quiz);
    const guide = h(
      'details',
      null,
      h('summary', null, '如何连接自己的模型？'),
      studyNote(
        '在可信课程目录中配置模型，运行 node template/tools/tutor.js 指定单文件，打开终端显示的本机地址。详见 template/TUTOR.md。密钥无需填入页面。'
      )
    );
    resetBody(
      h('strong', null, '核对提问内容'),
      studyText(message),
      studyNote(
        provider
          ? '将发送至 ' + provider + '。仅发送以上内容与固定教学指令。'
          : '离线阅读 · 内容只在本机。可以复制提问或连接自己的模型。'
      ),
      provider && hasQuiz && studyNote('发送前将为引用的小测记一次求助，取消或请求失败也会保留。'),
      studyRow(provider && send, copy, back),
      !provider && guide
    );
  }
  draftView();
  show(modal);
}

export function studyTool() {
  const badge = h('span.zx-study-count', { hidden: true });
  const name = '研读与提问';
  const tool = h(
    'button.zx-tool.zx-study-tool',
    { type: 'button', 'aria-label': name, title: name + ' · Q' },
    icon('study'),
    h('span.zx-study-label', null, '研读'),
    badge
  );
  const refresh = () => {
    try {
      const doc = readStudy();
      badge.textContent = String(doc.draft.refs.length);
      badge.hidden = !doc.draft.refs.length;
    } catch {
      badge.hidden = true;
    }
  };
  function open(refs, ask = true) {
    let data;
    try {
      data = readStudy();
    } catch {
      return studyNotice('研读记录无法读取。请检查本地备份。');
    }
    let snapshot = JSON.stringify(data);
    const commit = (state) => {
      try {
        if (!isStudy(state) || snapshot !== JSON.stringify(readStudy()) || !saveStudy(state)) return false;
        snapshot = JSON.stringify(state);
        return true;
      } catch {
        return false;
      }
    };
    if (refs) {
      if (!refs.length) return studyNotice('请只选择讲义正文或题干。');
      const seen = new Set(data.draft.refs.map((r) => JSON.stringify(r)));
      const fresh = refs.filter((r) => !seen.has(JSON.stringify(r)));
      if (fresh.some((r) => r.text.length > 2000) || fresh.length + data.draft.refs.length > 8)
        return studyNotice('最多摘录 8 处，每处不超过 2,000 字。请缩小选区。');
      if (fresh.length) {
        data.draft.refs.push(...fresh);
        data.draft.reply = '';
        if (!commit(data)) return studyNotice('摘录未保存，请检查存储空间或刷新页面。');
        refresh();
      }
      if (!ask) return studyNotice('研读 · 已摘录 ' + data.draft.refs.length + ' 处，按 Q 查看。');
    }
    studyDialog(data, commit, refresh);
  }
  tool.onclick = () => {
    const selection = getSelection();
    const refs = selection?.rangeCount && !selection.isCollapsed ? readExcerpts(selection.getRangeAt(0)) : [];
    open(refs.length ? refs : null);
  };
  refresh();
  addEventListener(
    'storage',
    (e) => {
      if (e.key === STUDY_KEY) refresh();
    },
    { signal: pageSignal() }
  );
  if (!page.home) {
    selectionToolbar(open);
    enableFigureQuotes(open);
    document.addEventListener(
      'zx-quote-paragraph',
      (event) => {
        const range = document.createRange();
        range.selectNodeContents(event.target);
        open(readExcerpts(range));
      },
      { signal: pageSignal() }
    );
  }
  return tool;
}

export function settleStudy() {
  const ref = ZHIXU.read(PENDING_SOURCE, 'sessionStorage');
  if (ref && annotationLesson(ref.file) === page.file && !page.home) {
    ZHIXU.write(PENDING_SOURCE, null, 'sessionStorage');
    if (isStudy({ draft: { ...emptyQuestion(), refs: [ref] }, cards: [] })) locateExcerpt(ref, studyNotice);
  }
}
