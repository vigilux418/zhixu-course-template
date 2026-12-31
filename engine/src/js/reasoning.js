/* Private working notes use the existing study backup. Their key identifies a task and a
   local writing date. Neither recognition nor writing supplies evidence of an unaided proof. */
const MAX_WORKINGS = 4;
export const WORKING_LIMIT = 1200;

export function validWorkings(rows) {
  if (rows === undefined) return true;
  if (!Array.isArray(rows)) return false;
  const seen = new Map();
  const prose = (v) => typeof v === 'string' && v.length <= WORKING_LIMIT && v.isWellFormed();
  return rows.every((row) => {
    if (!row || Array.isArray(row) || Object.keys(row).length !== 4) return false;
    const { grade, day, before, after } = row;
    if (
      typeof grade !== 'string' ||
      !/^g1-[a-f0-9]{16}$/.test(grade) ||
      typeof day !== 'string' ||
      !/^\d{4}-\d\d-\d\d$/.test(day) ||
      !prose(before) ||
      !prose(after)
    )
      return false;
    const date = new Date(day + 'T00:00Z');
    if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== day) return false;
    if (!seen.has(grade)) seen.set(grade, new Set());
    const days = seen.get(grade);
    if (days.has(day)) return false;
    days.add(day);
    return days.size <= MAX_WORKINGS;
  });
}

export function workingOn(book, grade, day) {
  return book.workings?.find((note) => note.grade === grade && note.day === day);
}

export function writeWorking(book, grade, day, expected, text, revise = false) {
  const prior = workingOn(book, grade, day);
  if (JSON.stringify(prior) !== JSON.stringify(expected)) return false;
  if (prior && !revise) return false;
  const next = { grade, day, before: revise ? (prior?.before ?? '') : text, after: revise ? text : '' };
  const rows = (book.workings ?? []).filter((row) => row !== prior);
  const same = rows.filter((row) => row.grade === grade);
  if (same.length >= MAX_WORKINGS) rows.splice(rows.indexOf(same[0]), 1);
  rows.push(next);
  if (!validWorkings(rows)) return false;
  book.workings = rows;
  return true;
}

export function reasonCheck(item, pick) {
  if (!item.checks) return;
  // For an undecided reader start with the valid rule. Never attribute a distractor to them.
  return item.checks[(pick === '-' ? item.reason : pick).charCodeAt(0) - 97];
}

function noteBlock(value) {
  return value
    .split(/\r\n?|\n/)
    .map((line) => '    ' + line)
    .join('\n');
}

export function personalMarkdown(note, prompt) {
  const parts = ['# 推理笔记', note.day + ' · ' + note.grade];
  if (prompt) parts.push('## 问题', noteBlock(prompt));
  if (note.before) parts.push('## 我的推理', noteBlock(note.before));
  if (note.after) parts.push('## 核对后的想法', noteBlock(note.after));
  return parts.join('\n\n') + '\n';
}

export function workingMarkdown(pair, result, note, packedFile = '') {
  const item = pair.recall;
  const selected = (list, key) => (key === '-' ? '暂时不确定' : list[key.charCodeAt(0) - 97]);
  const parts = ['# 隔日练习', result.at + ' · ' + (result.delayed ? '隔日' : '提前试做') + ' · ' + item.grade];
  function section(title, value) {
    if (value) parts.push('## ' + title, noteBlock(value));
  }
  section('问题', item.prompt);
  if (note?.day && note.day !== result.at) parts.push('起笔日期 · ' + note.day);
  section('我的推理', note?.before);
  section('我的选择', [selected(item.choices, result.answer), selected(item.reasons, result.reason)].join('\n'));
  section('参考结论和理由', [selected(item.choices, item.answer), selected(item.reasons, item.reason)].join('\n'));
  section('核验', reasonCheck(item, result.reason));
  section('讲义原文', item.evidence);
  const source = packedFile ? packedFile + '#' + pair.viaFile + '/' + pair.via : pair.viaFile + '#' + pair.via;
  parts.push('[回到讲义](./' + source + ')');
  section('完整推导', item.explanation);
  section('核对后的想法', note?.after);
  return parts.join('\n\n') + '\n';
}
