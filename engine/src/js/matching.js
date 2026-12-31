/* Use substring matching so search works with and without word boundaries. */

const lower = (text) => text.toLowerCase();

export const wordsOf = (query) => lower(query).split(/\s+/).filter(Boolean);

export function searchHits(index, words) {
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
    .map((hit) => hit.entry);
}

const FORMULA = '￼';

export function excerptOf(text, words) {
  const hits = words.map((word) => lower(text).indexOf(word)).filter((at) => at >= 0);
  const at = hits.length ? Math.min(...hits) : 0;
  const from = Math.max(0, at - 16);
  const snippet = text.slice(from, from + 72);
  const more = from + 72 < text.length;
  return ((from > 0 ? '…' : '') + snippet + (more ? '…' : '')).replaceAll(FORMULA, '[公式]');
}

export function splitHits(text, words) {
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
