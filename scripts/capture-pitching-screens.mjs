#!/usr/bin/env node
/**
 * 用 CDP 在無頭 Chrome 截圖，驗證本次 Pitching → 報價單改動。
 *
 * 先注入本機 Chrome 已登入的 Supabase session 到 localhost dev server，
 * 再逐頁導航截圖。只讀前端畫面，不改任何資料。
 *
 * 用法：node scripts/capture-pitching-screens.mjs [--port 9333] [--base http://127.0.0.1:5174]
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i === -1 ? fallback : args[i + 1];
};

const CDP_PORT = argOf('--port', '9333');
const BASE = argOf('--base', 'http://127.0.0.1:5174');
const OUT = argOf('--out', join(process.cwd(), 'backups', 'pitching-quotation-fields-20261212-100730', 'screenshots'));
const SESSION_FILE = join(tmpdir(), 'mps-dev-session.json');

mkdirSync(OUT, { recursive: true });
const session = readFileSync(SESSION_FILE, 'utf8');

const runtimeSession = JSON.parse(session);
const USER_JSON = JSON.stringify(runtimeSession.user || {});

/** 最小 CDP 客戶端：一個 target 一條 WebSocket。 */
class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }
      }, 30_000);
    });
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function listTargets() {
  const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
  return res.json();
}

async function connect() {
  const targets = await listTargets();
  const page = targets.find((t) => t.type === 'page');
  if (!page) throw new Error('找不到可用的 page target');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  return new Cdp(ws);
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(`evaluate 失敗：${result.exceptionDetails.text}`);
  }
  return result.result?.value;
}

async function waitFor(cdp, expression, timeoutMs = 25_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const ok = await evaluate(cdp, expression).catch(() => false);
    if (ok) return true;
    await sleep(500);
  }
  return false;
}

async function shot(cdp, name) {
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  const file = join(OUT, `${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  console.log(`  ✓ ${name}.png`);
  return file;
}

async function main() {
  const cdp = await connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1600,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });

  console.log(`開啟 ${BASE}`);
  await cdp.send('Page.navigate', { url: `${BASE}/` });
  await sleep(4000);

  console.log('注入登入態');
  await evaluate(
    cdp,
    `(() => {
      localStorage.setItem('sb-kwcevjcmdjadhrygjyfp-auth-token', ${JSON.stringify(session)});
      localStorage.setItem('mps_dev_bypass_session', JSON.stringify({ kind: 'google', systemUser: ${USER_JSON}, userInfo: null }));
      return true;
    })()`,
  );

  await cdp.send('Page.reload', { ignoreCache: false });
  const ready = await waitFor(
    cdp,
    `!!document.querySelector('nav, [class*="sidebar"], header, [class*="app"]') && !document.body.innerText.includes('登入')`,
    30_000,
  );
  console.log(`應用載入：${ready ? 'OK' : '可能仍在登入頁'}`);
  await sleep(3000);

  const pages = [
    ['01-pitching-list', '#quotation/pitching'],
    ['02-pitching-detail', '#quotation/pitching?id=pitch_1796986030484'],
  ];

  for (const [name, hash] of pages) {
    console.log(`導航 ${hash}`);
    await evaluate(cdp, `location.hash = ${JSON.stringify(hash)}`);
    await sleep(3500);
    await shot(cdp, name);
  }

  // 詳情頁切到「提案項目」
  console.log('切到提案項目 tab');
  const clicked = await evaluate(
    cdp,
    `(() => {
      const el = [...document.querySelectorAll('button[role="tab"]')].find((b) => b.textContent.includes('提案項目'));
      if (!el) return false;
      el.click();
      return true;
    })()`,
  );
  console.log(`  點擊：${clicked ? 'OK' : '找不到分頁按鈕'}`);
  await sleep(2500);
  await shot(cdp, '03-pitching-quote-items');

  // 報價工具（確認 AI 助手已移除）
  for (const [name, hash, wait] of [
    ['04-quote-event-tool', '#tools-center/quote-event', 4000],
    ['05-quote-esign', '#tools-center/quote-esign', 4000],
    ['06-tools-center', '#tools-center', 3500],
  ]) {
    console.log(`導航 ${hash}`);
    await evaluate(cdp, `location.hash = ${JSON.stringify(hash)}`);
    await sleep(wait);
    await shot(cdp, name);
  }

  // 報價編輯器（AI 助手應該不在工具列）
  console.log('開啟報價單編輯器');
  const opened = await evaluate(
    cdp,
    `(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '新增報價單');
      if (!btn) return false;
      btn.click();
      return true;
    })()`,
  );
  console.log(`  點擊新增報價單：${opened ? 'OK' : '找不到按鈕'}`);
  await sleep(3500);
  await shot(cdp, '07-quote-editor-no-ai');

  console.log(`\n截圖輸出：${OUT}`);
}

main().catch((err) => {
  console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
