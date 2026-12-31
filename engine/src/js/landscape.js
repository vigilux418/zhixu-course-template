/* An ornamental woodcut, shared by the cover and the chapter margin. Each family
   interpolates between two ridgelines. Closed silhouettes mask the more distant lines. */
import { parse } from './dom.js';

export function landscape() {
  function ridge(top, bottom, count, color) {
    const lines = [];
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const coords = top.map((v, j) => Math.round(v + (bottom[j] - v) * t));
      const line = 'M0 ' + coords[0] + 'C' + coords.slice(1).join(' ');
      lines.push(i ? `<path d="${line}"/>` : `<path d="${line}V241H0Z" fill="var(--sky)"/>`);
    }
    return `<g stroke="${color}" stroke-width="1.2" fill="none">${lines.join('')}</g>`;
  }
  return parse(`<svg aria-hidden="true" class="zx-landscape" viewBox="0 0 640 240" fill="none">
    <circle cx="454" cy="66" r="42" fill="var(--sun)"/>
    <path d="M295 49q10-2 16 7 5-12 17-12M340 29q8 0 12 5 5-8 12-8M271 76q6-2 10 3 2-6 10-8" stroke="var(--flight)" stroke-width="2.2"/>
    ${ridge(
      [
        99, 59, 84, 76, 60, 132, 89, 173, 105, 203, 62, 278, 102, 374, 159, 393, 70, 518, 100, 577, 119, 608, 88, 640,
        77
      ],
      [
        188, 70, 173, 77, 197, 133, 171, 197, 157, 212, 189, 291, 170, 406, 150, 452, 184, 529, 180, 596, 174, 626, 179,
        640, 182
      ],
      18,
      'var(--far)'
    )}
    ${ridge(
      [171, 102, 175, 209, 111, 335, 159, 455, 202, 511, 70, 640, 38],
      [227, 115, 237, 197, 187, 336, 202, 457, 223, 582, 113, 640, 149],
      22,
      'var(--middle)'
    )}
    ${ridge(
      [40, 114, 51, 151, 171, 276, 177, 395, 181, 506, 237, 640, 143],
      [200, 103, 249, 223, 246, 318, 262, 422, 289, 574, 247, 640, 226],
      29,
      'var(--near)'
    )}
    ${ridge(
      [197, 104, 122, 174, 152, 273, 201, 370, 247, 474, 255, 640, 205],
      [255, 83, 228, 155, 285, 270, 273, 376, 260, 535, 274, 640, 267],
      18,
      'var(--middle)'
    )}
  </svg>`);
}
