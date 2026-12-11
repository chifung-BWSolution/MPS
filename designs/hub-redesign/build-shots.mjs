/**
 * 把 designs/modern-redesign/*.html 輸出成整頁 PNG。
 *
 * 用法：node designs/modern-redesign/build-shots.mjs
 * 需求：本機安裝 Google Chrome（預設路徑 C:\Program Files\Google\Chrome\Application\chrome.exe）。
 *
 * 做法：起一個本機靜態 server（file:// 會擋 @font-face），再用 headless Chrome
 * 的 CDP 以 1600px 寬、captureBeyondViewport 抓整頁。只依賴 Node 內建模組。
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = __dirname;
const WIDTH = Number(process.env.SHOT_WIDTH) || 1600;
const SUFFIX = process.env.SHOT_SUFFIX || '';
const CHROME = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PAGES = [
  ['01-settings-overview.html', 'shot-01-settings-overview.png'],
  ['02-settings-domain.html', 'shot-02-settings-domain.png'],
  ['03-tools-center.html', 'shot-03-tools-center.png'],
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  const rel = url === '/' ? '/index.html' : url;
  const file = path.join(ROOT, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForChrome(port, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) return await res.json();
    } catch {
      /* chrome 還未起來 */
    }
    await sleep(200);
  }
  throw new Error('Chrome DevTools 沒有在時限內就緒');
}

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      return;
    }
    listeners.forEach((fn) => fn(msg));
  });
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const msgId = ++id;
    pending.set(msgId, { resolve, reject });
    ws.send(JSON.stringify({ id: msgId, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  return { ws, ready, send, on: (fn) => listeners.add(fn) };
}

async function main() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const webPort = server.address().port;
  console.log('static server:', `http://127.0.0.1:${webPort}`);

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mps-modern-shot-'));
  const chromePort = 9333;
  const chrome = spawn(CHROME, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--force-device-scale-factor=1',
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${chromePort}`,
    'about:blank',
  ], { stdio: 'ignore' });

  try {
    const version = await waitForChrome(chromePort);
    const browser = connect(version.webSocketDebuggerUrl);
    await browser.ready;

    for (const [file, out] of PAGES) {
      const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
      const page = (method, params) => browser.send(method, params, sessionId);

      await page('Page.enable');
      await page('Emulation.setDeviceMetricsOverride', {
        width: WIDTH,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await page('Emulation.setEmulatedMedia', { media: 'screen' });

      const loaded = new Promise((resolve) => {
        const onEvent = (msg) => {
          if (msg.method === 'Page.loadEventFired' && msg.sessionId === sessionId) {
            browser.on(() => {});
            resolve();
          }
        };
        browser.on(onEvent);
      });

      await page('Page.navigate', { url: `http://127.0.0.1:${webPort}/${file}` });
      await loaded;
      await page('Runtime.evaluate', {
        expression: `document.fonts.ready.then(() => {
          document.querySelectorAll('.proto-tag').forEach((el) => { el.style.display = 'none'; });
          return true;
        })`,
        awaitPromise: true,
        returnByValue: true,
      });
      await sleep(250);

      const metrics = await page('Page.getLayoutMetrics');
      const height = Math.ceil(metrics.cssContentSize.height);
      const shot = await page('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: WIDTH, height, scale: 1 },
      });
      fs.writeFileSync(path.join(ROOT, out.replace('.png', `${SUFFIX}.png`)), Buffer.from(shot.data, 'base64'));
      console.log(`wrote ${out.replace('.png', `${SUFFIX}.png`)} · ${WIDTH}x${height}`);

      await browser.send('Target.closeTarget', { targetId });
    }

    browser.ws.close();
  } finally {
    chrome.kill();
    server.close();
    await sleep(400);
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
