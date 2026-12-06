/* Проверка появления блоков/картинок/каскада + новогоднего слоя.
   node _ny-probe.js <url> <prefix> [reduce|nojs] */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const url = process.argv[2];
const prefix = process.argv[3] || '_ny';
const mode = process.argv[4] || '';
const port = 9500 + Math.floor(Math.random() * 400);
const profile = path.join(process.env.TEMP, 'ny-cdp-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars',
    '--no-first-run', '--no-default-browser-check',
    '--window-size=1280,900',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + profile,
    url
  ], { stdio: 'ignore' });

  let target = null;
  for (let i = 0; i < 120 && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    } catch (e) { /* devtools not up yet */ }
    if (!target) await sleep(150);
  }
  if (!target) throw new Error('no page target on port ' + port);

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let id = 0;
  const pending = new Map();
  const consoleErrors = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(msg.params.exceptionDetails.text + ' ' +
        (msg.params.exceptionDetails.exception && msg.params.exceptionDetails.exception.description || ''));
    }
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      consoleErrors.push(msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
    }
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const myId = ++id;
    pending.set(myId, { res, rej });
    ws.send(JSON.stringify({ id: myId, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' +
      (r.exceptionDetails.exception && r.exceptionDetails.exception.description || ''));
    return r.result.value;
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.resolve(process.cwd(), name), Buffer.from(r.data, 'base64'));
    return name;
  };

  const HIDDEN = `Array.prototype.filter.call(document.querySelectorAll('.reveal, .reveal--fade, .reveal--left, .reveal--right, .reveal--zoom'), function (el) { return getComputedStyle(el).opacity === '0'; }).length`;
  const STATE = `(function () {
    var q = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
    var op = function (el) { return getComputedStyle(el).opacity; };
    return {
      htmlClass: document.documentElement.className,
      jsReveal: document.documentElement.classList.contains('js-reveal'),
      vh: window.innerHeight,
      hidden: ${HIDDEN},
      revealHidden: q('.reveal, .reveal--fade, .reveal--left, .reveal--right, .reveal--zoom')
        .filter(function (el) { return op(el) === '0'; })
        .map(function (el) { return el.className; }),
      imgs: q('img').map(function (im) {
        return { cls: im.className, ok: im.classList.contains('reveal-img') ? im.classList.contains('is-loaded') : null, op: op(im), nat: im.naturalWidth };
      }),
      cascades: q('.grid-cascade').map(function (el) {
        var last = el.children.length ? el.children[el.children.length - 1] : null;
        return { shown: el.classList.contains('is-shown'), kids: el.children.length,
          firstI: el.children[0] ? el.children[0].style.getPropertyValue('--i') : null,
          lastI: last ? last.style.getPropertyValue('--i') : null,
          kidOp: el.children[0] ? op(el.children[0]) : null };
      }),
      ny: { canvas: !!document.querySelector('.ny-snow'), flake: !!document.querySelector('.ny-flake'),
            note: !!document.querySelector('.ny-note'), cls: document.documentElement.classList.contains('ny') }
    };
  })()`;

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  if (mode === 'reduce') {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  }
  if (mode === 'nojs') {
    await send('Emulation.setScriptExecutionDisabled', { value: true });
  }
  await sleep(2200);

  const report = { url, mode };
  report.top = await evaluate(STATE);
  report.topShot = await shot(prefix + '-top.png');

  report.menu = await evaluate(`new Promise(function (resolve) {
    var sec = document.getElementById('menu');
    var grid = document.getElementById('menuGrid');
    var f = [];
    var t0 = performance.now();
    window.scrollTo({ top: Math.round(sec.getBoundingClientRect().top + scrollY - 20), behavior: 'instant' });
    (function tick() {
      f.push([Math.round(performance.now() - t0), getComputedStyle(grid.children[0]).opacity, getComputedStyle(grid.children[grid.children.length - 1]).opacity]);
      if (performance.now() - t0 < 1000) requestAnimationFrame(tick); else resolve(f.filter(function (_, i) { return i % 6 === 0; }));
    })();
  })`);
  report.menuShot = await shot(prefix + '-menu.png');

  report.tabSwitch = await evaluate(`new Promise(function (resolve) {
    var tab = document.querySelector('.menu-tab[data-cat="rolls"]');
    tab.click();
    var grid = document.getElementById('menuGrid');
    var before = getComputedStyle(grid.children[0]).opacity;
    setTimeout(function () {
      resolve({ before: before, after: getComputedStyle(grid.children[0]).opacity,
                shown: grid.classList.contains('is-shown'), names: grid.children[0].querySelector('.dish__name').textContent,
                lastI: grid.children[grid.children.length - 1].style.getPropertyValue('--i') });
    }, 1000);
  })`);

  report.about = await evaluate(`new Promise(function (resolve) {
    var sec = document.getElementById('about');
    window.scrollTo({ top: Math.round(sec.getBoundingClientRect().top + scrollY - 20), behavior: 'instant' });
    setTimeout(function () { resolve({ hidden: ${HIDDEN}, state: ${STATE} }); }, 1300);
  })`);
  report.aboutShot = await shot(prefix + '-about.png');

  report.bottom = await evaluate(`new Promise(function (resolve) {
    window.scrollTo(0, document.documentElement.scrollHeight);
    setTimeout(function () { resolve({ scrollY: Math.round(scrollY), state: ${STATE} }); }, 1500);
  })`);
  report.bottomShot = await shot(prefix + '-bottom.png');

  report.backTop = await evaluate(`new Promise(function (resolve) {
    window.scrollTo(0, 0);
    setTimeout(function () { resolve({ hidden: ${HIDDEN} }); }, 900);
  })`);

  report.consoleErrors = consoleErrors;
  console.log(JSON.stringify(report, null, 1));
  ws.close();
  chrome.kill();
  setTimeout(() => process.exit(0), 300);
})().catch((e) => {
  console.error('FAIL: ' + e.message);
  process.exit(1);
});

