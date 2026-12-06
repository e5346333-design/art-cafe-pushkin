/* Лёгкий скриншот первого экрана (уменьшенный, чтобы файл читался).
   node _ny-shot.js <url> <out.png> [width] */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const url = process.argv[2];
const out = process.argv[3] || '_shot-small.png';
const W = parseInt(process.argv[4] || '1280', 10);
const port = 9100 + Math.floor(Math.random() * 400);
const profile = path.join(process.env.TEMP, 'ny-shot-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars',
    '--no-first-run', '--no-default-browser-check', '--window-size=' + W + ',820',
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
  await sleep(3000);

  const r = await send('Page.captureScreenshot', {
    format: 'jpeg', quality: 82,
    clip: { x: 0, y: 0, width: W, height: 800, scale: 0.72 }
  });
  fs.writeFileSync(path.resolve(process.cwd(), out), Buffer.from(r.data, 'base64'));
  console.log('saved ' + out + ' ' + fs.statSync(out).size + ' bytes');
  ws.close();
  chrome.kill();
  setTimeout(() => process.exit(0), 300);
})().catch((e) => { console.error('FAIL: ' + e.message); process.exit(1); });
