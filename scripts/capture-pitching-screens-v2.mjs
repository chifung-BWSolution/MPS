#!/usr/bin/env node
/**
 * 第二輪截圖：關掉首次進入的主題浮窗、解鎖報價工具密碼閘，
 * 補拍活動資料區、提案項目編輯態與報價單編輯器。
 *
 * 只在瀏覽器內操作，不儲存任何報價或 Pitching 資料。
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
const OUT = argOf(
  '--out',
  join(process.cwd(), 'backups', 'pitching-quotation-fields-20261212-100730', 'screenshots'),
);

mkdirSync(OUT, { recursive: true });
const session = readFileSync(join(tmpdir(), 'mps-dev-session.json'), 'utf8');
const USER_JSON = JSON.stringify(JSON.parse(session).user || {});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.method || ''} ${msg.error.message}`));
        else resolve(msg.result);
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

async function connect() {
  const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page');
  if (!page) throw new Error('找不到 page target');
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
    const detail = result.exceptionDetails.exception?.description || result.exceptionDetails.text;
    throw new Error(`evaluate 失敗：${detail}`);
  }
  return result.result?.value;
}

async function waitFor(cdp, expression, timeoutMs = 25_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await evaluate(cdp, expression).catch(() => false)) return true;
    await sleep(400);
  }
  return false;
}

async function shot(cdp, name) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
  console.log(`  ✓ ${name}.png`);
}

/** React 受控 input：用 native setter 寫值再派發 input 事件。 */
const setInput = (finder, value) => `(() => {
  const el = ${finder};
  if (!el) return false;
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
  el.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`;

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

  await cdp.send('Page.navigate', { url: `${BASE}/` });
  await sleep(3000);

  await evaluate(
    cdp,
    `(() => {
      localStorage.setItem('sb-kwcevjcmdjadhrygjyfp-auth-token', ${JSON.stringify(session)});
      localStorage.setItem('mps_dev_bypass_session', JSON.stringify({ kind: 'google', systemUser: ${USER_JSON}, userInfo: null }));
      localStorage.setItem('mps.layout-theme-v2', 'modern');
      localStorage.setItem('mps.quote-event.gate', '1');
      localStorage.setItem('mps.quote-web.gate', '1');
      return true;
    })()`,
  );

  await cdp.send('Page.reload');
  await waitFor(cdp, `!document.body.innerText.includes('請輸入電郵及私人電話')`, 30_000);
  await sleep(2500);

  const go = async (hash, waitMs = 3500) => {
    console.log(`導航 ${hash}`);
    await evaluate(cdp, `location.hash = ${JSON.stringify(hash)}`);
    await sleep(waitMs);
  };

  // 1. Pitching 列表 + 詳情基本資訊
  await go('#quotation/pitching');
  await shot(cdp, '01-pitching-list');

  await go('#quotation/pitching?id=pitch_1796986030484', 4000);
  await shot(cdp, '02-pitching-detail-top');

  // 滾到客戶／活動資料區
  await evaluate(
    cdp,
    `(() => {
      const el = [...document.querySelectorAll('span,div')].find((n) => n.textContent.trim() === '活動時間');
      if (el) el.scrollIntoView({ block: 'center' });
      else window.scrollTo(0, document.body.scrollHeight);
      return true;
    })()`,
  );
  await sleep(1200);
  await shot(cdp, '03-pitching-detail-event-info');

  // 2. 提案項目分頁：新增一列並填值（不儲存）
  await evaluate(
    cdp,
    `(() => {
      const tab = [...document.querySelectorAll('button[role="tab"]')].find((b) => b.textContent.includes('提案項目'));
      if (!tab) return false;
      tab.click();
      window.scrollTo(0, 0);
      return true;
    })()`,
  );
  await sleep(1500);

  await evaluate(
    cdp,
    `(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('新增項目'));
      if (!btn) return false;
      btn.click();
      return true;
    })()`,
  );
  await sleep(1200);

  const byPlaceholder = (text) =>
    `[...document.querySelectorAll('input,textarea')].find((el) => (el.placeholder || '').includes(${JSON.stringify(text)}))`;
  const byLabel = (text) =>
    `(() => { const l = [...document.querySelectorAll('label')].find((n) => n.textContent.includes(${JSON.stringify(text)})); return l ? l.querySelector('input') : null; })()`;

  await evaluate(cdp, setInput(byPlaceholder('分類'), '禮品'));
  await evaluate(cdp, setInput(byPlaceholder('項目名稱'), '客製化燙金硬皮禮品盒（含內托）'));
  await evaluate(cdp, setInput(byPlaceholder('項目描述'), '啞面深藍色特種紙，盒面單色燙金 Logo，附海綿內托'));
  await evaluate(cdp, setInput(byLabel('數量'), '200'));
  await evaluate(cdp, setInput(byPlaceholder('個 / 隻'), '個'));
  await evaluate(cdp, setInput(byLabel('建議單價'), '85'));
  await sleep(1200);

  await evaluate(cdp, `window.scrollTo(0, 0)`);
  await sleep(800);
  await shot(cdp, '04-pitching-quote-items-filled');

  // 3. 報價工具：工具列不應再有 AI 助手
  await go('#tools-center/quote-event', 4000);
  const hasList = await waitFor(
    cdp,
    `!![...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '新增報價單')`,
    20_000,
  );
  console.log(`  報價列表載入：${hasList ? 'OK' : '失敗'}`);
  await shot(cdp, '05-quote-event-list');

  if (hasList) {
    await evaluate(
      cdp,
      `(() => {
        const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '新增報價單');
        btn.click();
        return true;
      })()`,
    );
    await sleep(3500);
    await shot(cdp, '06-quote-editor-no-ai');
  }

  // 4. 報價簽署台（確認時間戳與重新整理已移除）
  await go('#tools-center/quote-esign', 4000);
  await shot(cdp, '07-quote-esign');

  // 5. 工具中心卡片（確認更新日期已移除）
  await go('#tools-center', 3500);
  await shot(cdp, '08-tools-center');

  console.log(`\n輸出：${OUT}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
