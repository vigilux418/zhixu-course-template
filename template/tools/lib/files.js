'use strict';
/* Normalize text to UTF-8 with LF line endings. */
const fs = require('fs');
const { createRequire } = require('module');
const path = require('path');
const vm = require('vm');

const TEMPLATE_DIR = path.resolve(__dirname, '..', '..');
const COURSE_FILE = 'course/course.js';
const DATA_FILE = 'course/data.js';
const INDEX_FILE = 'index.html';

const ENGINE_STYLE = 'template/zhixu.css';
const ENGINE_SCRIPT = 'template/zhixu.js';

class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

const TEXT = '; charset=utf-8';
const MIME_TYPES = new Map([
  ['.html', `text/html${TEXT}`],
  ['.css', `text/css${TEXT}`],
  ['.js', `text/javascript${TEXT}`],
  ['.json', `application/json${TEXT}`],
  ['.txt', `text/plain${TEXT}`],
  ['.md', `text/markdown${TEXT}`],
  ['.csv', `text/csv${TEXT}`],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.avif', 'image/avif'],
  ['.mp3', 'audio/mpeg'],
  ['.m4a', 'audio/mp4'],
  ['.ogg', 'audio/ogg'],
  ['.wav', 'audio/wav'],
  ['.mp4', 'video/mp4'],
  ['.webm', 'video/webm'],
  ['.vtt', 'text/vtt'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.pdf', 'application/pdf'],
  ['.zip', 'application/zip']
]);

function mimeOf(file) {
  return MIME_TYPES.get(path.extname(file).toLowerCase()) || 'application/octet-stream';
}

const BOM = String.fromCharCode(0xfeff);

function normalizeText(text) {
  return (text.startsWith(BOM) ? text.slice(1) : text).replace(/\r\n?/g, '\n');
}

function readText(file) {
  return normalizeText(fs.readFileSync(file, 'utf8'));
}

function writeText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function isFile(file) {
  return fs.existsSync(file) && fs.statSync(file).isFile();
}

function isLessonFile(name) {
  return /^[a-z0-9][a-z0-9-]*\.html$/.test(name) && name !== INDEX_FILE;
}

function isInside(root, file) {
  return file.startsWith(root + path.sep);
}

function rootHtmlFiles(root) {
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html') && entry.name !== INDEX_FILE)
    .map((entry) => entry.name)
    .sort();
}

function loadCjsModule(file, source) {
  const mod = { exports: {} };
  const code = source.startsWith(BOM) ? source.slice(1) : source;
  const fn = vm.runInThisContext(`(function (exports, require, module, __filename, __dirname) {\n${code}\n})`, {
    filename: file
  });
  fn(mod.exports, createRequire(file), mod, file, path.dirname(file));
  return mod.exports;
}

module.exports = {
  TEMPLATE_DIR,
  COURSE_FILE,
  DATA_FILE,
  INDEX_FILE,
  ENGINE_STYLE,
  ENGINE_SCRIPT,
  UsageError,
  readText,
  writeText,
  isFile,
  isLessonFile,
  isInside,
  mimeOf,
  rootHtmlFiles,
  loadCjsModule
};
