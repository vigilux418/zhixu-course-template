'use strict';
/* Serve on loopback only. Rebuild on the next request after a source change. */
const fs = require('fs');
const http = require('http');
const path = require('path');
const { COURSE_FILE, DATA_FILE, INDEX_FILE, UsageError, isInside, mimeOf, rootHtmlFiles } = require('./files');
const { localPath } = require('./refs');
const { regenerate } = require('./build');
const { formatReport } = require('./report');

const HOST = '127.0.0.1';
const PORT_ATTEMPTS = 21;

const PORT_TAKEN = new Set(['EADDRINUSE', 'EACCES']);
const PLAIN = 'text/plain; charset=utf-8';

function sourceStamp(root) {
  return [COURSE_FILE, ...rootHtmlFiles(root)]
    .map((file) => `${file}:${fs.statSync(path.join(root, file)).mtimeMs}`)
    .join('|');
}

function createRefresher(root, log, build = regenerate) {
  let builtStamp = null;
  return () => {
    const stamp = sourceStamp(root);
    if (stamp === builtStamp) return;
    const { result } = build(root);
    builtStamp = stamp;
    log(formatReport(result));
  };
}

function resolveRequest(root, url) {
  const pathname = localPath(url.split('?')[0]);
  if (pathname === null || pathname.includes('\0')) return null;
  const file = path.join(root, pathname === '/' ? INDEX_FILE : pathname);
  return isInside(root, file) ? file : null;
}

function respond(response, status, type, body) {
  response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  response.end(body);
}

function createServer(root, refresh, log) {
  const dataFile = path.join(root, DATA_FILE);
  const notFound = (response) => respond(response, 404, PLAIN, '404 File not found');
  return http.createServer((request, response) => {
    const file = resolveRequest(root, request.url);
    if (!file) {
      notFound(response);
      return;
    }
    if (file.endsWith('.html') || file === dataFile) {
      try {
        refresh();
      } catch (error) {
        const message = `Failed to refresh the preview: ${error.code ?? error.message}`;
        log(message);
        respond(response, 503, PLAIN, `${message}. Finish saving the file, then reload.`);
        return;
      }
    }
    fs.readFile(file, (error, body) => {
      if (error) {
        notFound(response);
        return;
      }
      respond(response, 200, mimeOf(file), body);
    });
  });
}

function listenOn(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => {
      server.off('error', reject);
      resolve();
    });
  });
}

async function listen(server, firstPort) {
  for (let attempt = 0; attempt < PORT_ATTEMPTS; attempt += 1) {
    try {
      await listenOn(server, firstPort + attempt);
      return server.address().port;
    } catch (error) {
      if (!PORT_TAKEN.has(error.code)) throw error;
    }
  }
  throw new UsageError(
    `Ports ${firstPort}–${firstPort + PORT_ATTEMPTS - 1} are unavailable. Select another port with --port.`
  );
}

async function startPreview(root, firstPort, log, options = {}) {
  const refresh = createRefresher(root, log, options.regenerate);
  refresh();
  const server = createServer(root, refresh, log);
  const port = await listen(server, firstPort);
  return { server, port };
}

module.exports = { startPreview };
