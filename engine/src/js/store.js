/* Store one reading record per course ID. */

import { course } from './course.js';
import { h } from './dom.js';
import { filled } from './record-shape.js';

const KEY = `zhixu:course:${course.id}`;

export function record() {
  return filled(ZHIXU.read(KEY));
}

let warned = false;

function persist(data) {
  const saved = ZHIXU.write(KEY, data);
  if (!saved && !warned) {
    warned = true;
    const text = '学习记录无法保存：浏览器不允许这个页面存储数据。阅读不受影响，但进度、小测和笔记不会留下来。';
    document.body.prepend(h('p.zx-alert', { role: 'alert' }, text));
  }
  return saved;
}

export function update(change) {
  const data = record();
  change(data);
  return persist(data);
}

export const saveRecord = persist;

export function saveLectureNote(file, baseline, markdown) {
  const data = record();
  if ((data.notes[file] ?? '') !== baseline) return 'conflict';
  if (markdown) data.notes[file] = markdown;
  else delete data.notes[file];
  return persist(data) ? 'saved' : 'unavailable';
}

export function onRemoteChange(listener, signal) {
  addEventListener(
    'storage',
    (event) => {
      if (event.key === KEY) listener();
    },
    { signal }
  );
}

export function setPref(name, value) {
  ZHIXU.write('zhixu:prefs', { ...ZHIXU.prefs(), [name]: value });
  ZHIXU.applyPrefs();
}
