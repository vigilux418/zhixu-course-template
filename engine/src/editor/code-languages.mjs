import {
  HighlightStyle,
  LanguageDescription,
  LanguageSupport,
  StreamLanguage,
  syntaxHighlighting
} from '@codemirror/language';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { json } from '@codemirror/lang-json';
import { sql } from '@codemirror/lang-sql';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { yaml } from '@codemirror/lang-yaml';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { rust } from '@codemirror/legacy-modes/mode/rust';
import { go } from '@codemirror/legacy-modes/mode/go';
import { csharp } from '@codemirror/legacy-modes/mode/clike';
import { diff } from '@codemirror/legacy-modes/mode/diff';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { highlightTree, tags } from '@lezer/highlight';

const stream = (mode) => new LanguageSupport(StreamLanguage.define(mode));

export const noteHighlightStyle = HighlightStyle.define([
  {
    tag: [tags.keyword, tags.operatorKeyword, tags.controlKeyword, tags.moduleKeyword, tags.meta],
    class: 'zx-code-keyword'
  },
  { tag: [tags.string, tags.special(tags.string), tags.regexp, tags.inserted], class: 'zx-code-string' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom, tags.integer, tags.float], class: 'zx-code-number' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment, tags.quote], class: 'zx-code-comment' },
  { tag: [tags.typeName, tags.className, tags.namespace, tags.tagName], class: 'zx-code-type' },
  {
    tag: [
      tags.function(tags.variableName),
      tags.function(tags.propertyName),
      tags.definition(tags.variableName),
      tags.heading,
      tags.labelName
    ],
    class: 'zx-code-title'
  },
  { tag: [tags.attributeName, tags.propertyName, tags.link, tags.url], class: 'zx-code-attr' },
  { tag: [tags.deleted], class: 'zx-code-deleted' },
  { tag: [tags.strong], class: 'zx-code-strong' },
  { tag: [tags.emphasis], class: 'zx-code-emphasis' }
]);

export const codeHighlightStyle = syntaxHighlighting(noteHighlightStyle);

const mermaidMode = stream({
  token: (s) => {
    if (s.match(/^\s*%%.*/)) return 'comment';
    if (
      s.match(
        /^(?:flowchart|graph|sequenceDiagram|stateDiagram(?:-v2)?|classDiagram|erDiagram|journey|gantt|pie|mindmap|timeline|gitGraph|architecture-beta|xychart-beta|quadrantChart|sankey-beta|block-beta|subgraph|end|participant|actor|service|group|classDef|style|title|accTitle|accDescr)\b/
      )
    ) {
      return 'keyword';
    }
    if (s.match(/^"[^"]*"/)) return 'string';
    if (s.match(/^(?:-->|==>|-.->|--|---|->>|-->>)/)) return 'operatorKeyword';
    s.next();
    return null;
  }
});

const baseLanguages = [
  ['JavaScript', ['js', 'mjs', 'cjs', 'jsx'], javascript({ jsx: true })],
  ['TypeScript', ['ts', 'tsx'], javascript({ typescript: true, jsx: true })],
  ['Python', ['py'], python()],
  ['C++', ['c', 'h', 'cpp', 'cxx', 'cc', 'hpp'], cpp()],
  ['C#', ['cs', 'csharp'], stream(csharp)],
  ['Java', [], java()],
  ['JSON', ['jsonc'], json()],
  ['SQL', [], sql()],
  ['HTML', ['htm', 'xml', 'svg'], html()],
  ['CSS', ['scss'], css()],
  ['YAML', ['yml'], yaml()],
  ['Shell', ['sh', 'bash', 'zsh'], stream(shell)],
  ['Rust', ['rs'], stream(rust)],
  ['Go', ['golang'], stream(go)],
  ['Diff', ['patch'], stream(diff)],
  ['LaTeX', ['tex', 'math'], stream(stex)],
  ['Mermaid', ['mmd'], mermaidMode]
].map(([name, alias, support]) => LanguageDescription.of({ name, alias, support }));

export const noteLanguages = [
  ...baseLanguages,
  LanguageDescription.of({
    name: 'Markdown',
    alias: ['md', 'markdown'],
    support: markdown({ base: markdownLanguage, codeLanguages: baseLanguages })
  })
];

export const markdownSourceLanguage = markdown({ base: markdownLanguage, codeLanguages: noteLanguages });

export function colorNoteCode(code, source, language) {
  const grammar = LanguageDescription.matchLanguageName(noteLanguages, language ?? '', false)?.support.language;
  if (!grammar) {
    code.textContent = source;
    return;
  }
  let end = 0;
  highlightTree(grammar.parser.parse(source), noteHighlightStyle, (from, to, classes) => {
    if (from > end) code.append(source.slice(end, from));
    const span = document.createElement('span');
    span.className = classes;
    span.textContent = source.slice(from, to);
    code.append(span);
    end = to;
  });
  code.append(source.slice(end));
}
