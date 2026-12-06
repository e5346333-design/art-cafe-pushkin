/* Упрощённая проверка без JS: контент должен быть виден всегда.
   node _ny-nojs-check.js <url> <prefix> */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const url = process.argv[2];
const prefix = process.argv[3] || '_nojs';
const port = 9950 + Math.floor(Math.random() * 40);
const profile = path.join(process.env.TEMP, 'ny-nojs-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars',
    '--no-first-run', '--no-default-browser-check', '--window-size=1280,900',
    '--remote-debugging-port=' + port, '--user-data-dir=' + profile, url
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
  const send = (m, p = {}) => new Promise((res, rej) => {
    const myId = ++id;
    pending.set(myId, { res, rej });
    ws.send(JSON.stringify({ id: myId, method: m, params: p }));
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setScriptExecutionDisabled', { value: true });
  await send('Page.reload', { ignoreCache: true });
  await sleep(2500);

  const r = await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(function () {
      var sel = '.reveal, .reveal--fade, .reveal--left, .reveal--right, .reveal--zoom';
      var all = document.querySelectorAll(sel);
      var hidden = Array.prototype.filter.call(all, function (el) { return getComputedStyle(el).opacity === '0'; });
      var imgs = Array.prototype.filter.call(document.querySelectorAll('img'), function (im) { return parseFloat(getComputedStyle(im).opacity) < 0.99; });
      return { htmlClass: document.documentElement.className, total: all.length,
               hidden: hidden.length, hiddenImgs: imgs.length,
               bodyText: document.body.innerText.length };
    })()`
  });
  const value = r.result && r.result.value;
  const shotRes = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.resolve(process.cwd(), prefix + '-nojs.png'), Buffer.from(shotRes.data, 'base64'));
  console.log(JSON.stringify(value));
  ws.close();
  chrome.kill();
  setTimeout(() => process.exit(0), 300);
})().catch((e) => { console.error('FAIL: ' + e.message); process.exit(1); });
