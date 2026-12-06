/* Временная диагностика картинок: сетевые ответы + состояние <img>.
   node _chk-img.js <url> */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const url = process.argv[2];
const out = process.argv[3] || '_chk-img.png';
const port = 9100 + Math.floor(Math.random() * 90);
const profile = path.join(process.env.TEMP, 'chk-img-' + Date.now());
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
  const requests = new Map();
  const failures = [];
  const consoleMsgs = [];

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.method === 'Network.requestWillBeSent') {
      const r = msg.params.request;
      if (/\.(jpg|jpeg|png|webp|svg|gif)$/i.test(r.url) || r.url.startsWith('data:image')) {
        requests.set(msg.params.requestId, r.url);
      }
    }
    if (msg.method === 'Network.responseReceived') {
      const u = requests.get(msg.params.requestId);
      if (u) requests.set(msg.params.requestId, u + ' -> ' + msg.params.response.status + ' ' + (msg.params.response.mimeType || ''));
    }
    if (msg.method === 'Network.loadingFailed') {
      const u = requests.get(msg.params.requestId);
      if (u) failures.push(u + ' :: ' + msg.params.errorText + (msg.params.blockedReason ? ' (' + msg.params.blockedReason + ')' : ''));
    }
    if (msg.method === 'Log.entryAdded') {
      consoleMsgs.push(msg.params.entry.level + ': ' + msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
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
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Log.enable');
  await send('Page.navigate', { url });
  await sleep(3500);

  const report = { url };
  report.imgs = await evaluate(`Array.prototype.map.call(document.images, function (im) {
    var r = im.getBoundingClientRect();
    var cs = getComputedStyle(im);
    return {
      src: im.currentSrc ? im.currentSrc.slice(-40) : null,
      complete: im.complete,
      nat: im.naturalWidth + 'x' + im.naturalHeight,
      shown: Math.round(r.width) + 'x' + Math.round(r.height),
      opacity: cs.opacity,
      display: cs.display,
      loading: im.loading,
      cls: im.className
    };
  })`);
  report.requests = Array.from(requests.values()).map((u) => u.slice(-80));
  report.failures = failures;
  report.console = consoleMsgs.slice(0, 20);

  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80, captureBeyondViewport: false });
  fs.writeFileSync(path.resolve(process.cwd(), out), Buffer.from(shot.data, 'base64'));
  report.shot = out;

  console.log(JSON.stringify(report, null, 1));
  ws.close();
  chrome.kill();
  setTimeout(() => process.exit(0), 300);
})().catch((e) => { console.error('FAIL: ' + e.message); process.exit(1); });
