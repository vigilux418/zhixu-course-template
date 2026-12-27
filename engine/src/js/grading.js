/* Pure grading rules shared by reader and unit tests. */

const tidy = (text) => text.normalize('NFKC').trim().toLowerCase();

export function kindOf(hasOptions, answer) {
  if (hasOptions) return answer.includes(',') ? 'multi' : 'choice';
  return answer ? 'fill' : 'self';
}

function isRight(kind, answer, given) {
  return kind === 'fill' ? answer.split('|').map(tidy).includes(tidy(given)) : given === answer;
}

export function answerText(kind, answer) {
  return kind === 'fill' ? answer.split('|')[0] : answer.toUpperCase().replaceAll(',', '、');
}

/* A first incorrect answer may reveal a hint before the solution. */
export function phaseAfter({ kind, answer, hasHint }, tries, given) {
  if (isRight(kind, answer, given)) return 'right';
  return tries === 1 && hasHint ? 'retry' : 'wrong';
}
