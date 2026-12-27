/* Render equations with KaTeX. */

import { $, $$, keyboardScrollable } from './dom.js';

/* Expose MathML to assistive technology without reading the raw formula twice. */
const NAMED_BY_CONTENT = 'a, button, dfn, label, summary, th, caption, figcaption, h1, h2, h3, h4';

const partOfName = (formula) => Boolean(formula.closest(`${NAMED_BY_CONTENT}, .zx-note`)?.matches(NAMED_BY_CONTENT));

export async function enhanceMath(main) {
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
    if (display) keyboardScrollable($('.katex-display', formula));
  }
}
