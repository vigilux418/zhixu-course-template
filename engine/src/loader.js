/* Synchronous entry point for directory and packed courses. Expose readable content even when startup fails. */
(function () {
  'use strict';

  var root = document.documentElement;
  var self = document.currentScript;

  var pack = self.hasAttribute('data-packed') ? JSON.parse(document.getElementById('zx-pack').textContent) : null;
  var base = self.src.replace(/[^/]*$/, '');
  var forcedTheme = new URLSearchParams(location.search).get('theme');
  var systemDark = matchMedia('(prefers-color-scheme: dark)');
  var requested = Object.create(null);
  var settlers = Object.create(null);
  var entrySerial = 0;
  var activeEntry;
  var scrollByEntry = Object.create(null);
  var pendingScroll;
  var FEATURES = {
    code: ['vendor/highlight/highlight.min.js'],
    math: ['vendor/katex/katex.min.css', 'vendor/katex/katex.min.js'],
    noteEditor: ['vendor/notes/editor.css', 'vendor/notes/editor.js']
  };

  var DEFERRED = ' defer blocking="render"';

  /* Browsers may deny access to local or session storage. Fall back to defaults. */
  function read(key, area) {
    try {
      return JSON.parse(window[area || 'localStorage'].getItem(key));
    } catch (error) {
      return null;
    }
  }

  function write(key, value, area) {
    try {
      window[area || 'localStorage'].setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      return false;
    }
  }

  var appearanceDefaults = Object.freeze({
    theme: 'auto',
    font: 'serif',
    size: 18,
    leading: 'normal',
    measure: 'normal'
  });
  function prefs() {
    return Object.assign({ side: true }, appearanceDefaults, read('zhixu:prefs'));
  }

  function applyPrefs() {
    var current = prefs();
    var changed =
      root.dataset.font !== current.font ||
      root.dataset.leading !== current.leading ||
      root.dataset.measure !== current.measure ||
      root.style.getPropertyValue('--read') !== current.size + 'px';
    var restore = changed && window.ZHIXU.keepPlace && window.ZHIXU.keepPlace();
    var theme = forcedTheme || current.theme;
    root.dataset.theme = theme === 'auto' ? (systemDark.matches ? 'dark' : 'light') : theme;
    root.dataset.keys = current.singleKeys === false ? 'off' : 'on';
    root.dataset.font = current.font;
    root.dataset.leading = current.leading;
    root.dataset.measure = current.measure;
    root.style.setProperty('--read', current.size + 'px');
    if (restore) restore();
  }

  function fail(message) {
    function show() {
      var alert = document.createElement('p');
      alert.className = 'zx-alert';
      alert.setAttribute('role', 'alert');
      alert.textContent = 'Zhixu failed to start: ' + message + '. The lesson text is still available.';
      document.body.prepend(alert);
    }
    console.error('[Zhixu] ' + message);
    if (root.classList.contains('zx-failed')) return;
    root.classList.add('zx-failed');
    root.classList.remove('zx-loading');
    if (document.body) show();
    else document.addEventListener('DOMContentLoaded', show);
  }

  /* Store packed routes in history.state so refreshing a local file never requires a URL fragment. */
  function route() {
    if (location.hash) return location.hash.slice(1).split('/');
    return (history.state && history.state.zx) || [];
  }

  function settleRoute() {
    var state = history.state;
    if (location.hash || !state || !state.zxEntry) {
      state = { zx: route(), zxEntry: performance.timeOrigin + ':' + ++entrySerial };
      var address = location.hash ? location.href.split('#')[0] : undefined;
      history.replaceState(state, '', address);
    }
    activeEntry = state.zxEntry;
    history.scrollRestoration = 'manual';
  }

  function rememberScroll() {
    if (!root.classList.contains('zx-ready')) return;
    var top = scrollY;
    scrollByEntry[activeEntry] = top;
    write('zhixu:scroll:' + activeEntry, top, 'sessionStorage');
  }

  function savedScroll() {
    var top = scrollByEntry[activeEntry];
    if (top === undefined) top = read('zhixu:scroll:' + activeEntry, 'sessionStorage');
    if (typeof top === 'number') return top;
    if (!anchor()) return 0;
  }

  function takeHistoryScroll() {
    if (pendingScroll === undefined || pageFile() !== ZHIXU.file) return;
    var top = pendingScroll;
    pendingScroll = undefined;
    return top;
  }

  function pagePart(name, part) {
    return pack.pages[name][part];
  }

  function pageFile() {
    if (!pack) return location.pathname.split('/').pop() || 'index.html';
    var name = route()[0] || 'index.html';
    return pack.pages[name] ? name : 'index.html';
  }

  var file = pageFile();

  function url(page, id) {
    if (pack) return '#' + page + (id ? '/' + id : '');

    if (page === file && id) return '#' + id;
    return page + (id ? '#' + id : '');
  }

  function anchor() {
    return pack ? route()[1] || '' : location.hash.slice(1);
  }

  function go(page, id) {
    var navigate = function () {
      location.href = url(page, id);
    };
    if (page !== ZHIXU.file && ZHIXU.beforeNavigate) ZHIXU.beforeNavigate(navigate);
    else navigate();
  }

  /* Notify the runtime when navigating within a packed course. */
  function turnTo(name) {
    if (ZHIXU.onTurn) ZHIXU.onTurn(name);
    else location.reload();
  }

  function mountRoute() {
    var name = pageFile();
    if (name === ZHIXU.file && (!ZHIXU.onTurn || root.classList.contains('zx-ready'))) return false;
    turnTo(name);
    return true;
  }

  function isStyle(path) {
    return /\.css$/.test(path);
  }

  function embed(path) {
    var el = document.createElement(isStyle(path) ? 'style' : 'script');
    el.textContent = pack.files[path];
    document.head.appendChild(el);
  }

  function fetched(path) {
    return new Promise(function (resolve, reject) {
      var el = document.createElement(isStyle(path) ? 'link' : 'script');
      if (isStyle(path)) el.rel = 'stylesheet';
      el[isStyle(path) ? 'href' : 'src'] = base + path;
      el.onload = resolve;
      el.onerror = function () {
        reject(new Error('Failed to load ' + path));
      };
      document.head.appendChild(el);
    });
  }

  function load(path) {
    if (!requested[path]) requested[path] = pack ? Promise.resolve(embed(path)) : fetched(path);
    return requested[path];
  }

  function need(feature) {
    if (feature === 'noteEditor') {
      return need('math')
        .then(function () {
          return Promise.all(FEATURES.noteEditor.map(load));
        })
        .then(function () {
          return window.ZHIXU.editorReady;
        });
    }
    return Promise.all(FEATURES[feature].map(load));
  }

  function written(path, attributes) {
    if (isStyle(path)) {
      requested[path] = Promise.resolve();
      return '<link rel="stylesheet" href="' + base + path + '">';
    }
    requested[path] = new Promise(function (resolve, reject) {
      settlers[path] = [resolve, reject];
    });

    requested[path].catch(function () {
      return null;
    });
    var handlers = ' data-path="' + path + '" onload="ZHIXU.arrived(this)" onerror="ZHIXU.missing(this)"';
    return '<script src="' + base + path + '"' + attributes + handlers + '></' + 'script>';
  }

  function checkStarted() {
    if (!window.ZHIXU.started) fail('Cannot start template/app.js. Check the file and use a recent Chromium browser.');
  }

  function arrived(script) {
    settlers[script.dataset.path][0]();
    if (script.dataset.path === 'app.js') checkStarted();
  }

  function missing(script) {
    var path = script.dataset.path.replace('../', '');
    var hint = path === 'course/data.js' ? ' (generated by node template/tools/zx.js build)' : '';
    settlers[script.dataset.path][1](new Error('Failed to load ' + path));
    fail('Failed to load ' + path + hint);
  }

  function next() {
    if (!window.ZHIXU_COURSE) {
      fail('Syntax error in course/course.js. Run node template/tools/zx.js build at the course root for details.');
      return;
    }
    if (!window.ZHIXU_DATA) {
      fail('Empty course/data.js. Run node template/tools/zx.js build at the course root.');
      return;
    }
    if (pack) {
      document.title = pack.pages[file].title;
      document.write('<body>' + pack.pages[file].body);
      load('app.js');
      checkStarted();
      return;
    }

    var lesson = window.ZHIXU_DATA.lessons[file];
    var tags = Object.keys(FEATURES)
      .filter(function (feature) {
        return lesson && lesson[feature];
      })
      .map(function (feature) {
        return FEATURES[feature]
          .map(function (path) {
            return written(path, DEFERRED);
          })
          .join('');
      });
    document.write(tags.join('') + written('app.js', DEFERRED));
  }

  window.ZHIXU = {
    file: file,
    packed: Boolean(pack),
    body: function (name) {
      return pagePart(name, 'body');
    },
    title: function (name) {
      return pagePart(name, 'title');
    },
    read: read,
    write: write,
    prefs: prefs,
    appearanceDefaults: appearanceDefaults,
    applyPrefs: applyPrefs,
    fail: fail,
    url: url,
    anchor: anchor,
    takeHistoryScroll: takeHistoryScroll,
    go: go,
    load: load,
    readFile: function (name) {
      return pack ? pack.files[name] : undefined;
    },
    need: need,
    next: next,
    onTurn: null,
    allowTraversal: null,
    arrived: arrived,
    missing: missing
  };
  root.classList.add('zx-js', 'zx-loading');
  applyPrefs();
  systemDark.addEventListener('change', applyPrefs);

  addEventListener('storage', function (event) {
    if (event.key === 'zhixu:prefs') applyPrefs();
  });

  document.fonts.forEach(function (face) {
    face.load();
  });

  if (pack) {
    settleRoute();
    var navigation = performance.getEntriesByType('navigation')[0];
    if (navigation && navigation.type === 'back_forward') pendingScroll = savedScroll();

    addEventListener('hashchange', function (event) {
      if (!location.hash) return;
      rememberScroll();
      settleRoute();
      pendingScroll = undefined;
      if (mountRoute()) event.stopImmediatePropagation();
    });

    addEventListener('popstate', function () {
      if (location.hash || (ZHIXU.allowTraversal && !ZHIXU.allowTraversal())) return;
      rememberScroll();
      settleRoute();
      pendingScroll = savedScroll();
      if (!mountRoute()) dispatchEvent(new HashChangeEvent('hashchange'));
    });
    load('../course/course.js');
    load('../course/data.js');
    next();
  } else {
    document.write(
      '<meta http-equiv="Content-Security-Policy" content="frame-src \'none\'">' +
        written('../course/course.js', '') +
        written('../course/data.js', '') +
        '<script>ZHIXU.next()</' +
        'script>'
    );
  }
})();
