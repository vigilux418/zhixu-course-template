'use strict';
/* Launch local Chromium over a private CDP pipe without a server or a third-party dependency. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { UsageError } = require('./files');

const PROGRAM_DIRS = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(
  Boolean
);
const CANDIDATES = {
  win32: PROGRAM_DIRS.flatMap((dir) => [
    path.join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(dir, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
  ]),
  darwin: ['Google Chrome', 'Microsoft Edge', 'Chromium'].flatMap((name) =>
    ['/Applications', path.join(os.homedir(), 'Applications')].map((dir) =>
      path.join(dir, `${name}.app`, 'Contents', 'MacOS', name)
    )
  ),

  default: (process.env.PATH || '')
    .split(path.delimiter)
    .flatMap((dir) =>
      ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].map((name) =>
        path.join(dir, name)
      )
    )
};

function findBrowser() {
  const candidates = [process.env.ZX_BROWSER, ...(CANDIDATES[process.platform] || CANDIDATES.default)];
  const found = candidates.find((candidate) => candidate && fs.existsSync(candidate));
  if (!found) {
    throw new UsageError('Chromium not found. Install Chrome or Edge, or set ZX_BROWSER to the executable path.');
  }
  return found;
}

const NAV_TIMEOUT = 15000;
const COMMAND_TIMEOUT = 30000;
const CLOSE_TIMEOUT = 3000;

function connect(child) {
  const [, , , input, output] = child.stdio;
  const waiting = new Map();
  const listeners = new Set();
  const closeListeners = new Set();
  let lastId = 0;
  let pending = '';
  let closedError = null;

  const failAll = (error) => {
    if (closedError) return;
    closedError = error;
    for (const call of waiting.values()) {
      clearTimeout(call.timer);
      call.reject(new Error(`${call.method}: ${error.message}`));
    }
    waiting.clear();
    for (const onClose of [...closeListeners]) onClose(error);
    closeListeners.clear();
  };

  child.once('error', (error) => failAll(new Error(`Failed to launch the browser: ${error.message}`)));
  child.once('exit', (code, signal) => failAll(new Error(`Browser exited (code=${code}, signal=${signal})`)));
  input.on('error', (error) => failAll(new Error(`Failed to write to the browser debugging pipe: ${error.message}`)));
  output.once('close', () => failAll(new Error('The browser debugging pipe closed unexpectedly')));

  output.setEncoding('utf8');
  output.on('data', (chunk) => {
    pending += chunk;
    for (let end = pending.indexOf('\0'); end !== -1; end = pending.indexOf('\0')) {
      const message = JSON.parse(pending.slice(0, end));
      pending = pending.slice(end + 1);
      if (message.id === undefined) {
        for (const listen of listeners) listen(message);
        continue;
      }
      const call = waiting.get(message.id);
      if (!call) continue;
      waiting.delete(message.id);
      clearTimeout(call.timer);
      if (message.error) call.reject(new Error(`${call.method}: ${message.error.message}`));
      else call.resolve(message.result);
    }
  });
  return {
    listeners,
    onClose(listener) {
      if (closedError) {
        listener(closedError);
        return () => {};
      }
      closeListeners.add(listener);
      return () => closeListeners.delete(listener);
    },
    send(method, params, sessionId, timeoutMs = COMMAND_TIMEOUT) {
      if (closedError) return Promise.reject(new Error(`${method}: ${closedError.message}`));
      const id = ++lastId;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(id);
          reject(new Error(`${method}: CDP command timed out after ${timeoutMs} ms`));
        }, timeoutMs);
        waiting.set(id, { resolve, reject, method, timer });
        try {
          input.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
        } catch (error) {
          waiting.delete(id);
          clearTimeout(timer);
          reject(new Error(`${method}: ${error.message}`));
        }
      });
    }
  };
}

const callOf = (fn, args) => `(${fn})(${args.map((arg) => JSON.stringify(arg)).join(', ')})`;

async function openPage(cdp) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params, timeoutMs) => cdp.send(method, params, sessionId, timeoutMs);
  const errors = [];
  let onLoad = null;
  let onFail = null;
  cdp.onClose((error) => {
    const fail = onFail;
    onLoad = null;
    onFail = null;
    if (fail) fail(error);
  });
  cdp.listeners.add(({ method, params, sessionId: from }) => {
    if (from !== sessionId) return;
    if (method === 'Page.loadEventFired' && onLoad) onLoad();
    if (method === 'Runtime.exceptionThrown') {
      const { exception, text } = params.exceptionDetails;
      errors.push(exception?.description?.split('\n')[0] ?? text);
    }
    if (method === 'Log.entryAdded' && params.entry.level === 'error') errors.push(params.entry.text);
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
      errors.push(params.args.map((arg) => arg.value ?? arg.description).join(' '));
    }
  });
  await Promise.all(['Page.enable', 'Runtime.enable', 'Log.enable', 'DOM.enable', 'CSS.enable'].map((m) => send(m)));

  return {
    errors,
    async blockRemoteResources() {
      await send('Network.enable');
      await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*', 'file://*'] });
    },

    async setView({ width, height, media = '' }) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await send('Emulation.setEmulatedMedia', { media });
    },

    async goto(url, timeoutMs = NAV_TIMEOUT) {
      errors.length = 0;
      let timer;
      const loaded = new Promise((resolve, reject) => {
        onLoad = resolve;
        onFail = reject;
        timer = setTimeout(() => reject(new Error(`Navigation timed out after ${timeoutMs} ms: ${url}`)), timeoutMs);
      });
      const navigate = send('Page.navigate', { url }, timeoutMs).then((reply) => {
        if (reply?.errorText) throw new Error(`Navigation failed (${reply.errorText}): ${url}`);
      });
      try {
        await Promise.all([navigate, loaded]);
      } finally {
        clearTimeout(timer);
        onLoad = null;
        onFail = null;
      }
    },

    async evaluate(fn, ...args) {
      const reply = await send('Runtime.evaluate', {
        expression: callOf(fn, args),
        returnByValue: true,
        awaitPromise: true
      });
      if (reply.exceptionDetails) {
        throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text);
      }
      return reply.result.value;
    },

    async fontsUsed(selector) {
      const { root } = await send('DOM.getDocument');
      const { nodeIds } = await send('DOM.querySelectorAll', { nodeId: root.nodeId, selector });
      const used = new Map();
      for (const nodeId of nodeIds) {
        const { fonts } = await send('CSS.getPlatformFontsForNode', { nodeId });
        for (const { familyName, isCustomFont, glyphCount } of fonts) {
          const entry = used.get(familyName) ?? { family: familyName, custom: isCustomFont, glyphs: 0 };
          entry.glyphs += glyphCount;
          used.set(familyName, entry);
        }
      }
      return [...used.values()];
    },

    async contentHeight() {
      const { cssContentSize } = await send('Page.getLayoutMetrics');
      return cssContentSize.height;
    },

    async dispatchKey(rawKey) {
      const special = {
        Enter: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
        Space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
        ' ': { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
        Tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
        Escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
        Backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
        Delete: { key: 'Delete', code: 'Delete', keyCode: 46 },
        Home: { key: 'Home', code: 'Home', keyCode: 36 },
        End: { key: 'End', code: 'End', keyCode: 35 },
        PageUp: { key: 'PageUp', code: 'PageUp', keyCode: 33 },
        PageDown: { key: 'PageDown', code: 'PageDown', keyCode: 34 },
        ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
        ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
        ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
        ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 }
      };
      const mapped = Object.hasOwn(special, rawKey) ? special[rawKey] : null;
      const key = mapped ? mapped.key : String(rawKey);
      const code =
        mapped?.code ||
        (/^[a-zA-Z]$/.test(key) ? `Key${key.toUpperCase()}` : /^[0-9]$/.test(key) ? `Digit${key}` : undefined);
      const keyCode = mapped?.keyCode ?? (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0);
      const text = mapped?.text ?? (key.length === 1 ? key : undefined);
      await send('Page.bringToFront').catch(() => null);
      const base = {
        key,
        ...(code ? { code } : {}),
        windowsVirtualKeyCode: keyCode,
        nativeVirtualKeyCode: keyCode
      };
      await send('Input.dispatchKeyEvent', {
        ...base,
        type: text ? 'keyDown' : 'rawKeyDown',
        ...(text ? { text, unmodifiedText: text } : {})
      });
      await send('Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
    },

    async screenshot(clip) {
      const { data } = await send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 72,
        clip,
        captureBeyondViewport: true
      });
      return Buffer.from(data, 'base64');
    }
  };
}

async function launchBrowser(exe = findBrowser(), start = spawn) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'zx-look-'));
  const flags = [
    '--headless=new',
    '--remote-debugging-pipe',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--hide-scrollbars'
  ];
  const child = start(exe, flags, { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  let exitedFlag = false;
  const exited = new Promise((resolve) => {
    const done = () => {
      exitedFlag = true;
      resolve();
    };
    child.once('exit', done);
    child.on('error', () => {
      // A failed spawn has no exit event. A failed signal does not establish that a running child exited.
      if (!child.pid) done();
    });
  });
  const cdp = connect(child);
  async function waitForExit() {
    let timer;
    try {
      return await Promise.race([
        exited.then(() => true),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(false), CLOSE_TIMEOUT);
        })
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    name: path.basename(exe),
    newPage: () => openPage(cdp),
    async close() {
      try {
        if (exitedFlag) return;

        cdp.send('Browser.close', undefined, undefined, CLOSE_TIMEOUT).catch(() => null);
        if ((await waitForExit()) || exitedFlag) return;
        // The process can finish between the graceful timeout and kill(). Its exit event may still be queued.
        child.kill('SIGKILL');
        if (!(await waitForExit())) {
          throw new Error(`Browser did not exit. Temporary profile retained at ${profile}`);
        }
      } finally {
        if (exitedFlag) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      }
    }
  };
}

module.exports = { launchBrowser, connect, openPage };
