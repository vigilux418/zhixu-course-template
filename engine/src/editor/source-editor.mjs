import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, drawSelection, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { bracketMatching, indentOnInput } from '@codemirror/language';
import { codeHighlightStyle, markdownSourceLanguage } from './code-languages.mjs';

const sourceTheme = EditorView.theme({
  '&': {
    flex: '1',
    minHeight: '0',
    height: '100%',
    backgroundColor: 'var(--note-paper)',
    color: 'var(--note-ink)',
    fontFamily: 'var(--font-mono)',
    fontSize: 'var(--ui-md)',
    lineHeight: '1.7'
  },
  '&.cm-focused': {
    outline: '2px solid var(--note-accent)',
    outlineOffset: '-2px'
  },
  '.cm-scroller': {
    overflow: 'auto',
    fontFamily: 'inherit',
    lineHeight: 'inherit',
    padding: 'var(--s-2) 0'
  },
  '.cm-content': {
    position: 'relative',
    minHeight: '100%',
    padding: 'var(--s-2) var(--s-4) var(--s-4) var(--s-2)',
    caretColor: 'var(--note-accent)'
  },
  '.cm-content::before': {
    content: 'none'
  },
  '&[data-empty="true"] .cm-content::before': {
    content: '"写下要点、疑问或推导。"',
    position: 'absolute',
    insetBlockStart: 'var(--s-2)',
    insetInlineStart: 'calc(var(--s-2) + var(--s-1))',
    color: 'var(--note-muted)',
    pointerEvents: 'none',
    userSelect: 'none'
  },
  '.cm-line': {
    padding: '0 var(--s-1)'
  },
  '.cm-gutters': {
    borderRight: '1px solid var(--note-rule)',
    backgroundColor: 'var(--note-wash)',
    color: 'var(--note-muted)',
    userSelect: 'none'
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--note-rule)',
    color: 'var(--note-ink)'
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--note-accent)'
  },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'color-mix(in srgb, var(--note-accent) 24%, transparent)'
  }
});

/** 挂载 CodeMirror 6 Markdown 源码编辑器；使用 Compartment 动态切换折行与行号，未改动时不触发 changed，保留 CRLF。 */
export function mountSourceEditor(host, source, { caret, changed, codeWrap = true, codeNumbers = true } = {}) {
  const pureCrlf = source.includes('\r\n') && !/(^|[^\r])\n/.test(source);
  const normalized = source.replace(/\r\n?/g, '\n');
  const pos =
    caret !== undefined
      ? Math.max(0, Math.min(normalized.length, source.slice(0, caret).replace(/\r\n?/g, '\n').length))
      : undefined;
  const wrapCompartment = new Compartment();
  const gutterCompartment = new Compartment();

  const extensions = [
    gutterCompartment.of(codeNumbers ? lineNumbers() : []),
    drawSelection(),
    history(),
    indentOnInput(),
    bracketMatching(),
    wrapCompartment.of(codeWrap ? EditorView.lineWrapping : []),
    markdownSourceLanguage,
    codeHighlightStyle,
    sourceTheme,
    keymap.of([...defaultKeymap, ...historyKeymap]),
    EditorView.contentAttributes.of({
      'aria-label': '笔记 Markdown 源码',
      'aria-placeholder': '写下要点、疑问或推导。',
      role: 'textbox',
      'aria-multiline': 'true',
      'data-zx-source': 'cm6'
    }),
    EditorView.updateListener.of((update) => {
      if (!update.docChanged) return;
      const value = update.state.doc.toString();
      update.view.dom.dataset.empty = value ? 'false' : 'true';
      changed?.(pureCrlf ? value.replace(/\n/g, '\r\n') : value);
    })
  ];

  const state = EditorState.create({
    doc: normalized,
    selection: pos !== undefined ? { anchor: pos } : undefined,
    extensions
  });
  host.replaceChildren();
  const view = new EditorView({ state, parent: host });
  view.dom.dataset.empty = normalized ? 'false' : 'true';
  if (pos !== undefined) view.dispatch({ scrollIntoView: true });

  return {
    focus() {
      view.focus();
    },
    read() {
      const value = view.state.doc.toString();
      return pureCrlf ? value.replace(/\n/g, '\r\n') : value;
    },
    selection() {
      const { from, to } = view.state.selection.main;
      return { value: view.state.doc.toString(), from, to };
    },
    replace(from, to, text) {
      view.dispatch({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length },
        scrollIntoView: true
      });
      view.focus();
    },
    setPrefs({ codeWrap: nextWrap, codeNumbers: nextNumbers } = {}) {
      const effects = [];
      if (typeof nextWrap === 'boolean')
        effects.push(wrapCompartment.reconfigure(nextWrap ? EditorView.lineWrapping : []));
      if (typeof nextNumbers === 'boolean')
        effects.push(gutterCompartment.reconfigure(nextNumbers ? lineNumbers() : []));
      if (effects.length) {
        view.dispatch({ effects });
        view.requestMeasure();
      }
    },
    retheme() {
      view.requestMeasure();
    },
    destroy() {
      view.destroy();
      host.replaceChildren();
    }
  };
}
