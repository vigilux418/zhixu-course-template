import { $, h, icon } from './dom.js';
import { pageSignal } from './boot.js';

export function installParagraphActions(main, groups, begin) {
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
      ...(!section
        ? [
            ['编辑段落', 'revision'],
            ['摘录并提问', 'study']
          ]
        : [])
    ];
    const choices = entries.map(([label, mode], index) => {
      const button = h('button', { type: 'button', role: 'menuitem', tabindex: index ? '-1' : '0' }, label);
      button.addEventListener('click', () => {
        close();
        if (mode === 'study') target.element.dispatchEvent(new Event('zx-quote-paragraph', { bubbles: true }));
        else begin(target, mode, control);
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
