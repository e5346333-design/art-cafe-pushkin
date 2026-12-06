/* Временный CDP-харнесс: реальный рендер в headless Chrome + скриншоты.
   node _cdp.js <url> <prefix> [reduce|nojs] */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const url = process.argv[2];
const prefix = process.argv[3] || '_shot';
const mode = process.argv[4] || '';
const port = 9400 + Math.floor(Math.random() * 400);
const profile = path.join(process.env.TEMP, 'pk-cdp-' + Date.now());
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
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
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
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.resolve(process.cwd(), name), Buffer.from(r.data, 'base64'));
    return name;
  };

  const REVEALS = `Array.prototype.map.call(document.querySelectorAll('.reveal'), function (el) {
      return { cls: el.className.replace(/\\breveal\\b/, '').replace(/\\bis-in\\b/, '').trim(), isIn: el.classList.contains('is-in'), op: getComputedStyle(el).opacity };
    })`;
  const HIDDEN = `Array.prototype.filter.call(document.querySelectorAll('.reveal'), function (el) {
      return getComputedStyle(el).opacity === '0';
    }).length`;

  await send('Page.enable');
  await send('Runtime.enable');
  if (mode === 'reduce') {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  }
  await sleep(3000);

  const report = { url, mode };

  report.atTop = await evaluate(`({
    htmlClass: document.documentElement.className,
    jsReveal: document.documentElement.classList.contains('js-reveal'),
    ready: document.documentElement.hasAttribute('data-reveal-ready'),
    vh: window.innerHeight,
    imgs: Array.prototype.map.call(document.images, function (im) {
      return { src: im.getAttribute('src').slice(0, 30), complete: im.complete, natW: im.naturalWidth };
    }),
    hidden: ${HIDDEN},
    reveals: ${REVEALS}
  })`);
  report.topShot = await shot(prefix + '-top.png');

  report.afterAbout = await evaluate(`new Promise(function (resolve) {
    var about = document.getElementById('about');
    var el = document.querySelector('.about__media');
    var frames = [];
    var t0 = performance.now();
    window.scrollTo({ top: Math.round(about.getBoundingClientRect().top + scrollY - 30), behavior: 'instant' });
    (function tick() {
      frames.push([Math.round(performance.now() - t0), getComputedStyle(el).opacity]);
      if (performance.now() - t0 < 1400) requestAnimationFrame(tick);
      else resolve({ scrollY: Math.round(scrollY), frames: frames, hidden: ${HIDDEN} });
    })();
  })`);
  report.aboutShot = await shot(prefix + '-about.png');

  report.jumpBottom = await evaluate(`new Promise(function (resolve) {
    window.scrollTo(0, document.documentElement.scrollHeight);
    setTimeout(function () { resolve({ scrollY: Math.round(scrollY), hidden: ${HIDDEN}, reveals: ${REVEALS} }); }, 1200);
  })`);
  report.bottomShot = await shot(prefix + '-bottom.png');

  report.backUp = await evaluate(`new Promise(function (resolve) {
    var menu = document.getElementById('menu');
    window.scrollTo({ top: Math.round(menu.getBoundingClientRect().top + scrollY - 80), behavior: 'instant' });
    setTimeout(function () { resolve({ scrollY: Math.round(scrollY), hidden: ${HIDDEN}, reveals: ${REVEALS} }); }, 1200);
  })`);
  report.backUpShot = await shot(prefix + '-backup.png');

  console.log(JSON.stringify(report, null, 1));
  ws.close();
  chrome.kill();
  setTimeout(() => process.exit(0), 300);
})().catch((e) => {
  console.error('FAIL: ' + e.message);
  process.exit(1);
});
