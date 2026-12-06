/* Временный скриншот секции с прокруткой (для проверки картинок).
   node _chk-v.js <url> <selector> <out.jpg> [nojs] */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const url = process.argv[2];
const sel = process.argv[3] || '#about';
const out = process.argv[4] || '_v.jpg';
const nojs = process.argv[5] === 'nojs';
const port = 9500 + Math.floor(Math.random() * 80);
const profile = path.join(process.env.TEMP, 'chk-v-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars',
    '--no-first-run', '--no-default-browser-check',
    '--window-size=1280,900', '--remote-debugging-port=' + port,
    '--user-data-dir=' + profile, 'about:blank'
  ], { stdio: 'ignore' });

  let target = null;
  for (let i = 0; i < 120 && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    } catch (e) {}
    if (!target) await sleep(150);
  }
  if (!target) throw new Error('no page target');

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

  await send('Page.enable');
  await send('Runtime.enable');
  if (nojs) await send('Emulation.setScriptExecutionDisabled', { value: true });
  await send('Page.navigate', { url });
  await sleep(2500);

  await send('Runtime.evaluate', {
    expression: `(function () {
      var e = document.querySelector(${JSON.stringify(sel)});
      if (!e) return 'no el';
      window.scrollTo({ top: Math.round(e.getBoundingClientRect().top + scrollY - 10), behavior: 'instant' });
      return Math.round(scrollY);
    })()`
  });
  await sleep(2000);

  const state = await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `Array.prototype.map.call(document.images, function (im) {
      var cs = getComputedStyle(im);
      return { cls: im.className, complete: im.complete, nat: im.naturalWidth, op: cs.opacity,
               vis: cs.visibility, disp: cs.display, h: Math.round(im.getBoundingClientRect().height) };
    })`
  });
  console.log(JSON.stringify(state.result.value, null, 1));

  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 85, captureBeyondViewport: false });
  fs.writeFileSync(path.resolve(process.cwd(), out), Buffer.from(shot.data, 'base64'));
  console.log('saved ' + out);

  ws.close();
  chrome.kill();
  setTimeout(() => process.exit(0), 300);
})().catch((e) => { console.error('FAIL: ' + e.message); process.exit(1); });
