/* Navigation state is independent of the search dialog and notebook rendering. */
export const FIND_KEY = 'zhixu:find';

export function carryFind(words, file, id, scope) {
  ZHIXU.write(FIND_KEY, { words, file, id, scope }, 'sessionStorage');
}
