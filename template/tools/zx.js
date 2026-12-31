#!/usr/bin/env node
'use strict';
/* Course authoring CLI. Execute commands from the course root. */
const path = require('path');
const { COURSE_FILE, UsageError, isFile, isInside } = require('./lib/files');
const { checkCourse } = require('./lib/check');
const { build } = require('./lib/build');
const { createLesson, initCourse } = require('./lib/scaffold');
const { startPreview } = require('./lib/preview');
const { formatReport, focusOn, widthOf, padTo } = require('./lib/report');
const { formatOutline } = require('./lib/outline');
const { look, formatLook } = require('./lib/look');
const { pack } = require('./lib/pack');
const {
  drawFigure,
  writeFigureFragment,
  readVisual,
  inspectVisual,
  visualFigure,
  writeVisualIntoLesson
} = require('./lib/visual');

const DEFAULT_PORT = 4173;
const INDENT = ' '.repeat(2);
const COMMAND_HELP = [
  [
    'review [lesson...] [--examples] [--derive | --first | --key]',
    'Use --derive for delayed prompts alone, --first to hide reasons and --key after solving.'
  ],
  ['build [lesson...]', 'Validate lessons, escape code and math, then generate index.html and course/data.js.'],
  ['check [--json]', 'Validate without writing files. Use --json for machine-readable results.'],
  [
    'look [lesson...] [--shots]',
    'Check desktop, mobile and print layouts in Chromium. Use --shots to save screenshots.'
  ],
  [
    'draw <spec.json> [--out fragment.html] [--into lesson.html] [--json]',
    'Render wide and compact inline SVGs. Prints the figure by default.'
  ],
  [
    'audit [lesson...] [--json] [--against previous.json]',
    'Map teaching and review gaps. Compare an earlier audit for lost anchors and quiz keys.'
  ],
  ['outline', 'List lessons, word counts, durations, sections, references and terms.'],
  ['new <slug> "<title>" [--unit N]', 'Create a lesson in the specified unit (default: last unit).'],
  ['pack', 'Export a standalone offline HTML file to export/.'],
  ['export --format zip', 'Export an editable offline course with its reader and build tools to export/.'],
  ['preview [--port N]', 'Serve a local preview and regenerate the index on refresh.'],
  [
    'visual <manifest.json> [--json] [--emit] [--out file] [--into lesson.html [--id ID]] [--shots dir]',
    'Replay and validate an interactive visual before embedding or exporting it.'
  ],
  ['init <directory> "<title>" [--id ID]', 'Create a course with a generated or explicit ID.']
];
const COMMAND_WIDTH = Math.max(...COMMAND_HELP.map(([command]) => widthOf(command))) + 2;
const USAGE = [
  'Usage: node template/tools/zx.js <command> (run from the course root)',
  '',
  ...COMMAND_HELP.map(([command, help]) => INDENT + padTo(command, COMMAND_WIDTH) + help)
].join('\n');

function expectArgCount(args, count) {
  if (args.length !== count) throw new UsageError(USAGE);
}

function takeFlag(args, flag) {
  const at = args.indexOf(flag);
  if (at !== -1) args.splice(at, 1);
  return at !== -1;
}

function takeOption(args, option) {
  const at = args.indexOf(option);
  if (at === -1) return undefined;
  if (at === args.length - 1) throw new UsageError(USAGE);
  return args.splice(at, 2)[1];
}

function courseRoot() {
  const root = process.cwd();
  if (!isFile(path.join(root, COURSE_FILE))) {
    throw new UsageError(`Not a course directory: missing ${COURSE_FILE}`);
  }
  return root;
}

function lessonFiles(root, names) {
  return names.map((name) => {
    const file = name.endsWith('.html') ? name : `${name}.html`;
    if (name.startsWith('-') || !isFile(path.join(root, file))) throw new UsageError(`Lesson not found: ${file}`);
    return file;
  });
}

function exitCode(result) {
  return result.ok ? 0 : 1;
}

function runBuild(args) {
  const root = courseRoot();
  const only = lessonFiles(root, args);
  const { result, generated, escaped } = build(root);
  const done = [];
  if (escaped.length > 0) {
    done.push(
      `Escaped raw < and & in code and math: ${escaped.map(({ file, escaped: count }) => `${file}: ${count}`).join(', ')}`
    );
  }
  if (generated.length > 0) done.push(`Generated ${generated.join(', ')}`);
  console.log([...done, '', formatReport(only.length > 0 ? focusOn(result, only) : result)].join('\n').trimStart());
  return exitCode(result);
}

function runCheck(args) {
  const json = args[0] === '--json';
  expectArgCount(args, json ? 1 : 0);
  const { result } = checkCourse(courseRoot());
  console.log(json ? JSON.stringify(result, null, 2) : formatReport(result));
  return exitCode(result);
}

async function runLook(args) {
  const shots = takeFlag(args, '--shots');
  const root = courseRoot();
  const report = formatLook(await look(root, lessonFiles(root, args), { shots }));
  console.log(report.text);
  return report.ok ? 0 : 1;
}

function selectedLessons(args) {
  const root = courseRoot();
  const names = lessonFiles(root, args);
  const { course, lessons, result } = checkCourse(root);
  if (!result.ok) {
    console.error(formatReport(result));
    return null;
  }
  const selected = names.length ? lessons.filter((l) => names.includes(l.file)) : lessons;
  if (names.length && new Set(names).size !== selected.length)
    throw new UsageError('Review requires registered lessons.');
  return { course, lessons, selected };
}

function runReview(args) {
  const withKey = takeFlag(args, '--key');
  const examples = takeFlag(args, '--examples');
  const first = takeFlag(args, '--first');
  const derive = takeFlag(args, '--derive');
  if ([derive, first, withKey].filter(Boolean).length > 1)
    throw new UsageError('Choose only one of --derive, --first and --key.');
  const scope = selectedLessons(args);
  if (!scope) return 1;
  const packet = require('./lib/review').reviewPacket(scope.selected, withKey, examples);
  if (derive) {
    packet.mode = 'derive';
    packet.questions = packet.questions
      .filter((item) => item.kind === 'recall')
      .map(({ number, kind, prompt, needsContext }) => ({ number, kind, prompt, needsContext }));
  } else if (first) {
    packet.mode = 'first';
    for (const question of packet.questions) delete question.reasons;
  }
  console.log(JSON.stringify(packet, null, 2));
  return 0;
}

function runAudit(args) {
  const json = takeFlag(args, '--json');
  const against = takeOption(args, '--against');
  const scope = selectedLessons(args);
  if (!scope) return 1;
  const { audit, formatAudit } = require('./lib/audit');
  const report = audit(scope, against);
  console.log(json ? JSON.stringify(report, null, 2) : formatAudit(report));
  return report.changes?.lost.length ? 1 : 0;
}

function runOutline(args) {
  expectArgCount(args, 0);
  const { course, lessons, result } = checkCourse(courseRoot());
  if (!course) {
    console.log(formatReport(result));
    return 1;
  }
  console.log(formatOutline(course, lessons));
  return 0;
}

function runNew(args) {
  const unit = takeOption(args, '--unit');
  expectArgCount(args, 2);
  if (unit !== undefined && !/^[1-9]\d*$/.test(unit)) throw new UsageError(USAGE);
  const { file, unitTitle } = createLesson(courseRoot(), args[0], args[1], unit && Number(unit));
  console.log(`Created ${file} and registered it in ${COURSE_FILE}${unitTitle ? ` (unit "${unitTitle}")` : ''}.`);
  console.log('Read template/teaching.md. After editing, run build and audit to plan the reading pass.');
  return 0;
}

function runPack(args) {
  expectArgCount(args, 0);
  const { result, file, summary, large } = pack(courseRoot());
  if (!file) {
    console.log(formatReport(result));
    console.log('Export failed validation. The previous export is unchanged.');
    return 1;
  }
  console.log(`Exported ${file} (${summary})`);
  if (large) {
    console.log(
      'Warning: the export exceeds 20 MB. Compress media to reduce startup time and memory use on mobile devices.'
    );
  }
  console.log('Open the exported HTML file in a Chromium browser to read the course offline.');
  return 0;
}

async function runExport(args) {
  if (takeOption(args, '--format') !== 'zip' || args.length) throw new UsageError(USAGE);
  const root = courseRoot();
  try {
    const { result, file, count, size, warnings } = await require('./lib/export').exportCourse(root);
    if (!result.ok) {
      console.log(formatReport(result));
      console.log('Export failed validation. The previous export is unchanged.');
      return 1;
    }
    for (const warning of warnings) console.log(`Warning: ${warning}`);
    console.log(`Exported ${file} (${count} files, ${(size / 1048576).toFixed(1)} MiB).`);
    console.log('Extract the entire archive and open index.html. See README.md for rebuild instructions.');
    return 0;
  } catch (error) {
    console.error(`ZIP export failed: ${error.message}\nThe previous export is unchanged.`);
    return 1;
  }
}

function readPort(args) {
  if (args.length === 0) return DEFAULT_PORT;
  const port = Number(args[1]);
  if (args.length !== 2 || args[0] !== '--port' || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new UsageError(USAGE);
  }
  return port;
}

async function runPreview(args) {
  const firstPort = readPort(args);
  const { port } = await startPreview(courseRoot(), firstPort, console.log);
  console.log(`Preview: http://127.0.0.1:${port}/`);
  console.log('Refresh after editing a lesson. Press Ctrl+C to stop the preview.');
  return 0;
}

function runInit(args) {
  const id = takeOption(args, '--id');
  expectArgCount(args, 2);
  const directory = path.resolve(args[0]);
  const courseId = initCourse(directory, args[1], id);
  const { result } = build(directory);
  const output = [
    formatReport(result),
    '',
    `Created course: ${directory}`,
    `Course ID: ${courseId} (keep this stable to preserve reading records)`,
    'Next steps:',
    `${INDENT}cd "${args[0]}"`,
    `${INDENT}node template/tools/zx.js preview`,
    'Read AGENTS.md before writing. Use new to add a lesson.'
  ];
  console.log(output.join('\n'));
  return exitCode(result);
}

function runDraw(args) {
  const out = takeOption(args, '--out');
  const into = takeOption(args, '--into');
  const json = takeFlag(args, '--json');
  expectArgCount(args, 1);
  try {
    const result = drawFigure(courseRoot(), args[0], { out, into });
    console.log(!json && result.figure ? result.figure : JSON.stringify(result));
    return 0;
  } catch (error) {
    console.log(JSON.stringify({ ok: false, error: error.message }));
    return 1;
  }
}

async function runVisual(args) {
  const json = takeFlag(args, '--json');
  const emit = takeFlag(args, '--emit');
  const inlineLibs = takeFlag(args, '--inline-libs');
  const noSnapshot = takeFlag(args, '--no-snapshot');
  const shots = takeOption(args, '--shots');
  const out = takeOption(args, '--out');
  const into = takeOption(args, '--into');
  const targetId = takeOption(args, '--id');
  expectArgCount(args, 1);
  const root = courseRoot();
  const images = shots && path.resolve(root, shots);
  if (images && !isInside(root, images))
    throw new UsageError('The screenshot directory must be inside the course directory');
  const outFile = out && path.resolve(root, out);
  if (outFile && !isInside(root, outFile)) throw new UsageError('The output file must be inside the course directory');
  try {
    const item = readVisual(root, args[0], { inlineLibs });
    const wantFigure = emit || Boolean(outFile) || Boolean(into);
    const report = await inspectVisual(item, { shots: images, captureSnapshot: wantFigure && !noSnapshot });
    const { snapshot, ...publicReport } = report;
    const figureId = targetId || `visual-${item.id}`;
    const figure = wantFigure && report.ok ? visualFigure(item, { snapshot, id: figureId }) : null;
    if (figure && outFile) writeFigureFragment(root, out, figure, into);
    if (figure && into) {
      writeVisualIntoLesson(root, into, figure, figureId);
    }
    if (emit && report.ok && !json && !outFile && !into) {
      console.log(figure);
    } else {
      const result = { ...publicReport };
      if (figure && outFile) {
        result.out = path.relative(root, outFile).replace(/\\/g, '/');
        result.figureBytes = Buffer.byteLength(figure);
      }
      if (figure && into) {
        result.into = into;
        result.figureId = targetId || `visual-${item.id}`;
        result.figureBytes = Buffer.byteLength(figure);
      }
      if (figure && emit && !outFile && !into) result.figure = figure;
      console.log(JSON.stringify(result, null, 2));
    }
    return report.ok ? 0 : 1;
  } catch (error) {
    console.log(JSON.stringify({ ok: false, error: error.message }));
    return 1;
  }
}

const COMMANDS = new Map([
  ['build', runBuild],
  ['check', runCheck],
  ['look', runLook],
  ['outline', runOutline],
  ['review', runReview],
  ['audit', runAudit],
  ['new', runNew],
  ['pack', runPack],
  ['export', runExport],
  ['preview', runPreview],
  ['visual', runVisual],
  ['draw', runDraw],
  ['init', runInit]
]);

/* Return 0 on success, 1 on validation failure and 2 for usage or environment errors. */
async function main([command = 'help', ...args]) {
  if (command === 'help') {
    console.log(USAGE);
    return 0;
  }
  const run = COMMANDS.get(command);
  if (!run) throw new UsageError(`Unknown command: ${command}\n\n${USAGE}`);
  return run(args);
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    if (!(error instanceof UsageError)) throw error;
    console.error(error.message);
    process.exitCode = 2;
  }
);
