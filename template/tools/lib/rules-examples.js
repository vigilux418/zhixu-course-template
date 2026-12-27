'use strict';
/* Only complete examples marked with data-file are checked as runnable files. */
const vm = require('vm');
const { spawnSync } = require('child_process');
const { sourceOffset } = require('./html');
const { attr, attrText, childElements, isText } = require('./dom');

const LANGUAGES = {
  json: 'json',
  javascript: 'javascript',
  js: 'javascript',
  mjs: 'javascript',
  python: 'python',
  py: 'python'
};

function examplesIn(lesson) {
  const examples = [];
  for (const pre of lesson.elements) {
    const language = LANGUAGES[attr(pre, 'data-lang')];
    if (pre.name !== 'pre' || !language || attrText(pre, 'data-file') === '') continue;
    const [code] = childElements(pre);

    if (code && code.name === 'code' && code.children.length === 1 && isText(code.children[0])) {
      examples.push({ pre, text: code.children[0], language });
    }
  }
  return examples;
}

function indexAt(source, line, col) {
  const before = source.split('\n').slice(0, line - 1);
  return before.reduce((sum, text) => sum + text.length + 1, 0) + col - 1;
}

function jsonFlaw(source) {
  try {
    JSON.parse(source);
    return null;
  } catch (error) {
    const at = /position (\d+)/.exec(error.message);
    return { message: error.message, index: at ? Number(at[1]) : source.length };
  }
}

function javascriptFlaw(source) {
  try {
    new vm.Script(source);
    return null;
  } catch (error) {}
  const checked = spawnSync(process.execPath, ['--input-type=module', '--check', '-'], {
    input: source,
    encoding: 'utf8'
  });
  if (checked.status === 0) return null;
  const lines = checked.stderr.split('\n');
  const head = lines.findIndex((line) => /^\[stdin\]:\d+$/.test(line.trim()));
  const line = Number(lines[head].trim().slice('[stdin]:'.length));
  const col = lines[head + 2].indexOf('^') + 1;
  return { message: /^SyntaxError: (.*)$/m.exec(checked.stderr)[1], index: indexAt(source, line, col) };
}

const PYTHON_CHECK = [
  'import ast, json, sys',
  'if sys.version_info[0] < 3:',
  '    sys.exit(3)',
  'flaws = []',
  'for source in json.load(sys.stdin):',
  '    try:',
  '        ast.parse(source)',
  '        flaws.append(None)',
  '    except SyntaxError as error:',
  '        flaws.append({"message": error.msg, "line": error.lineno or 1, "col": error.offset or 1})',
  'print(json.dumps(flaws))'
].join('\n');

const asciiJson = (value) =>
  JSON.stringify(value).replace(/[\u0080-\uffff]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);

function pythonFlaws(sources) {
  for (const command of ['python3', 'python', 'py']) {
    const run = spawnSync(command, ['-c', PYTHON_CHECK], { input: asciiJson(sources), encoding: 'utf8' });
    if (run.status !== 0) continue;
    return JSON.parse(run.stdout).map(
      (flaw, order) => flaw && { message: flaw.message, index: indexAt(sources[order], flaw.line, flaw.col) }
    );
  }
  return null;
}

function checkExamples(lessons, reportFor) {
  const all = lessons.flatMap((lesson) => examplesIn(lesson).map((example) => ({ lesson, ...example })));
  const source = (example) => example.text.value;
  const flag = ({ lesson, pre, text }, flaw) => {
    if (!flaw) return;
    const at = lesson.doc.locate(sourceOffset(text, Math.min(flaw.index, text.value.length)));
    reportFor(lesson.file).error(
      at,
      'example/syntax',
      `Syntax error in ${attrText(pre, 'data-file')}: ${flaw.message}. Only use data-file for complete runnable examples.`
    );
  };

  for (const example of all) {
    if (example.language === 'json') flag(example, jsonFlaw(source(example)));
    if (example.language === 'javascript') flag(example, javascriptFlaw(source(example)));
  }
  const python = all.filter((example) => example.language === 'python');
  if (python.length === 0) return [];
  const flaws = pythonFlaws(python.map(source));
  if (!flaws) return [`Skipped syntax checks for ${python.length} Python examples because Python 3 was not found`];
  python.forEach((example, order) => flag(example, flaws[order]));
  return [];
}

module.exports = { checkExamples };
