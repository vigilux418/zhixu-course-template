'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const EventEmitter = require('events');
const { PassThrough } = require('stream');
const { lib, fragmentPage, makeCourse } = require('./helpers');

const { connect, openPage, launchBrowser } = lib('browser');
const { look } = lib('look');

function fakeChild(onRequest) {
  const child = new EventEmitter();
  const input = new PassThrough();
  const output = new PassThrough();
  let buf = '';
  input.setEncoding('utf8');
  input.on('data', (chunk) => {
    buf += chunk;
    for (let end = buf.indexOf('\0'); end !== -1; end = buf.indexOf('\0')) {
      const req = JSON.parse(buf.slice(0, end));
      buf = buf.slice(end + 1);
      if (onRequest) onRequest(req, (msg) => output.write(`${JSON.stringify(msg)}\0`));
    }
  });
  child.stdio = [null, null, null, input, output];
  return { child, input, output };
}

test('Close the browser if page creation fails', async () => {
  const root = makeCourse({ 'lesson.html': fragmentPage('<p>正文。</p>') });
  let closeCalls = 0;
  await assert.rejects(
    () =>
      look(root, ['lesson.html'], {
        launch: async () => ({
          name: 'fake-chrome',
          newPage: async () => {
            throw new Error('simulated page creation failure');
          },
          close: async () => {
            closeCalls += 1;
          }
        })
      }),
    /simulated page creation failure/
  );
  assert.equal(closeCalls, 1);
});

test('Cleanup failures preserve the original inspection error', async () => {
  const root = makeCourse({ 'lesson.html': fragmentPage('<p>正文。</p>') });
  let closeCalls = 0;
  await assert.rejects(
    () =>
      look(root, ['lesson.html'], {
        launch: async () => ({
          name: 'fake-chrome',
          newPage: async () => ({
            errors: [],
            setView: async () => {
              throw new Error('simulated page crash');
            }
          }),
          close: async () => {
            closeCalls += 1;
            throw new Error('secondary close failure');
          }
        })
      }),
    /simulated page crash/
  );
  assert.equal(closeCalls, 1);
});

test('Unexpected browser exit rejects pending CDP requests', async () => {
  const { child } = fakeChild();
  const cdp = connect(child);
  const pending = cdp.send('Target.createTarget', { url: 'about:blank' });
  child.emit('exit', 1, null);
  await assert.rejects(() => pending, /Target\.createTarget: Browser exited/);
  await assert.rejects(() => cdp.send('Browser.close'), /Browser\.close: Browser exited/);
});

test('Navigation errors do not wait for a load event', async () => {
  const { child } = fakeChild((req, reply) => {
    if (req.method === 'Target.createTarget') return reply({ id: req.id, result: { targetId: 't1' } });
    if (req.method === 'Target.attachToTarget') return reply({ id: req.id, result: { sessionId: 's1' } });
    if (req.method === 'Page.navigate') return reply({ id: req.id, result: { errorText: 'net::ERR_FILE_NOT_FOUND' } });
    return reply({ id: req.id, result: {} });
  });
  const cdp = connect(child);
  const page = await openPage(cdp);
  await assert.rejects(() => page.goto('file:///missing.html', 2000), /net::ERR_FILE_NOT_FOUND/);
});

test('Navigation fails on timeout or exit', async () => {
  const { child } = fakeChild((req, reply) => {
    if (req.method === 'Target.createTarget') return reply({ id: req.id, result: { targetId: 't1' } });
    if (req.method === 'Target.attachToTarget') return reply({ id: req.id, result: { sessionId: 's1' } });
    return reply({ id: req.id, result: {} });
  });
  const cdp = connect(child);
  const page = await openPage(cdp);

  await assert.rejects(() => page.goto('file:///hang.html', 50), /Navigation timed out/);

  const nav = page.goto('file:///crash.html', 5000);
  setTimeout(() => child.emit('exit', 139, null), 10);
  await assert.rejects(() => nav, /Browser exited/);
});

test('Unanswered navigation commands respect the deadline', { timeout: 1000 }, async () => {
  const { child } = fakeChild((req, reply) => {
    if (req.method === 'Target.createTarget') return reply({ id: req.id, result: { targetId: 't1' } });
    if (req.method === 'Target.attachToTarget') return reply({ id: req.id, result: { sessionId: 's1' } });
    if (req.method !== 'Page.navigate') reply({ id: req.id, result: {} });
  });
  const page = await openPage(connect(child));
  await assert.rejects(() => page.goto('file:///hang.html', 30), /timed out/);
});

test('Browser cleanup waits for the exit event even if the process finished just before termination', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const alreadyExited of [false, true]) {
    const { child } = fakeChild();
    let signal;
    child.kill = (value) => {
      signal = value;
      queueMicrotask(() => child.emit('exit', alreadyExited ? 0 : null, alreadyExited ? null : signal));
      return !alreadyExited;
    };
    let profile;
    const browser = await launchBrowser(process.execPath, (_exe, flags) => {
      const prefix = '--user-data-dir=';
      profile = flags.find((flag) => flag.startsWith(prefix)).slice(prefix.length);
      return child;
    });
    assert.ok(fs.existsSync(profile));
    const closed = browser.close();
    t.mock.timers.tick(3000);
    await closed;
    assert.equal(signal, 'SIGKILL');
    assert.equal(fs.existsSync(profile), false);
  }
});

test('Print inspection always restores screen state', async () => {
  const root = makeCourse({ 'lesson.html': fragmentPage('<p>正文。</p>') });
  const events = [];
  const runFake = async (failCheckup) => {
    events.length = 0;
    return look(root, ['lesson.html'], {
      launch: async () => ({
        name: 'fake-chrome',
        newPage: async () => {
          let inPrint = false;
          return {
            errors: [],
            setView: async (view) => {
              inPrint = view.media === 'print';
            },
            goto: async () => {},
            evaluate: async (fn, ...args) => {
              if (!inPrint) return fn.name === 'settled' ? 'ok' : fn.name === 'markBundledText' ? {} : [];
              events.push(fn.name);
              if (fn.name === 'settled') return 'ok';
              if (fn.name === 'checkup') {
                if (failCheckup) throw new Error('simulated print inspection failure');
                assert.ok(args[0].includes('svg/text-box'), 'Print checks include svg/text-box');
                assert.ok(args[0].includes('svg/text-out'), 'Print checks include svg/text-out');
                assert.ok(args[0].includes('svg/text-overlap'), 'Print checks include svg/text-overlap');
                return [];
              }
              return undefined;
            },
            fontsUsed: async () => [],
            close: async () => {}
          };
        },
        close: async () => {}
      })
    });
  };

  await runFake(false);
  assert.deepEqual(events, ['settled', 'preparePrint', 'checkup', 'restorePrint']);

  await assert.rejects(() => runFake(true), /simulated print inspection failure/);
  assert.deepEqual(events, ['settled', 'preparePrint', 'checkup', 'restorePrint']);
});
