/**
 * ALT Pilot · 本機 Chrome "Login" Bridge（Tier 2）
 *
 * 只做三件事：心跳、認領 alt_grokbot_tasks、用已開的遠端偵錯 Chrome 填一次 ALT。
 * 啟動方式見同目錄 README.md。
 */

import { spawn, execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decideChromeAttach, selectChromeProfile } from './chromeProfile.mjs';

const execFileAsync = promisify(execFile);

const HEARTBEAT_MS = 30_000;
const POLL_MS = 2_500;
const NAVIGATION_TIMEOUT_MS = 25_000;

function loadDotEnv(filePath) {
  let text = '';
  try {
    text = readFileSync(filePath, 'utf8');
  } catch {
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    if (!/^[A-Z0-9_]+$/.test(key) || process.env[key]) continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

function readConfig() {
  const here = dirname(fileURLToPath(import.meta.url));
  loadDotEnv(join(here, '..', '..', '.env'));
  loadDotEnv(join(process.cwd(), '.env'));
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const cdpUrl = (process.env.CHROME_CDP_URL || 'http://127.0.0.1:9222').trim().replace(/\/+$/, '');
  const profileName = (process.env.CHROME_PROFILE_NAME || 'Login').trim() || 'Login';
  return { supabaseUrl, serviceKey, cdpUrl, profileName };
}

function workerIdFor(profileName) {
  const host = hostname().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'local';
  const profile = profileName.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'login';
  return `grokbot-${host}-${profile}`.slice(0, 80);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function rest(config, path, { method = 'GET', body, prefer } = {}) {
  const response = await fetch(`${config.supabaseUrl}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: config.serviceKey,
      Authorization: `Bearer ${config.serviceKey}`,
      'Content-Type': 'application/json',
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body == null ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!response.ok) {
    const message =
      data && typeof data === 'object'
        ? data.message || data.error || data.hint || text
        : text;
    throw new Error(`Supabase ${method} ${path.split('?')[0]} HTTP ${response.status}: ${message}`);
  }
  return data;
}

function isAltControl(el) {
  const blob = [
    el.id,
    el.name,
    el.getAttribute?.('aria-label'),
    el.getAttribute?.('placeholder'),
    el.getAttribute?.('data-testid'),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return (
    el.id === 'attachment-details-alt-text' ||
    /alt|替代文字|替代文本|image.?alt/.test(blob)
  );
}

function filenameOf(item) {
  const named = String(item.filename || '').trim();
  if (named) return named.split('?')[0].split('/').pop().toLowerCase();
  const url = String(item.image_url || '');
  try {
    return decodeURIComponent(new URL(url).pathname.split('/').pop() || '').toLowerCase();
  } catch {
    return url.split('?')[0].split('/').pop().toLowerCase();
  }
}

function readControlValue(el) {
  if (el.isContentEditable) return String(el.textContent || '').trim();
  return String(el.value ?? el.textContent ?? '').trim();
}

function writeControlValue(el, value) {
  const tag = String(el.tagName || '').toLowerCase();
  if (el.isContentEditable) {
    el.textContent = value;
  } else {
    const proto =
      tag === 'textarea' && typeof HTMLTextAreaElement !== 'undefined'
        ? HTMLTextAreaElement.prototype
        : typeof HTMLInputElement !== 'undefined'
          ? HTMLInputElement.prototype
          : null;
    const setter = proto ? Object.getOwnPropertyDescriptor(proto, 'value')?.set : null;
    if (setter) setter.call(el, value);
    else el.value = value;
  }
  if (typeof el.dispatchEvent === 'function' && typeof Event !== 'undefined') {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

function controlsIn(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  return Array.from(root.querySelectorAll('input, textarea, [contenteditable="true"]')).filter(isAltControl);
}

function ancestorsOf(node, limit = 8) {
  const list = [];
  let current = node;
  while (current && list.length < limit) {
    list.push(current);
    current = current.parentElement || current.parentNode || null;
  }
  return list;
}

function clickNode(node) {
  if (!node) return false;
  if (typeof node.click === 'function') {
    node.click();
    return true;
  }
  const parent = node.parentElement || node.parentNode || null;
  if (parent && typeof parent.click === 'function') {
    parent.click();
    return true;
  }
  return false;
}

/** Shopify Files / WordPress 媒體庫要先點縮圖，詳情抽屜裡的 ALT 欄才會出現。 */
function openMediaDetail(doc, filename) {
  if (!filename || typeof doc.querySelectorAll !== 'function') return false;
  const nodes = Array.from(doc.querySelectorAll('img, button, a, [role="button"]'));
  const thumb = nodes.find((node) => {
    const blob = [
      node.textContent,
      node.src,
      node.getAttribute?.('src'),
      node.getAttribute?.('aria-label'),
      node.getAttribute?.('title'),
      node.getAttribute?.('alt'),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return blob.includes(filename);
  });
  return clickNode(thumb);
}

function clickSave(doc) {
  if (typeof doc.querySelectorAll !== 'function') return false;
  const nodes = Array.from(doc.querySelectorAll('button, [role="button"], input'));
  const save = nodes.find((node) => {
    const text = String(node.textContent || node.value || node.getAttribute?.('aria-label') || '')
      .replace(/\s+/g, ' ')
      .trim();
    return /^(save|save changes|儲存|保存|更新|update)$/i.test(text);
  });
  return clickNode(save);
}

function locateAltField(doc, item) {
  const filename = filenameOf(item);
  const images = typeof doc.querySelectorAll === 'function' ? Array.from(doc.querySelectorAll('img')) : [];
  const pageControls = controlsIn(doc);
  let field = null;
  const domPath = String(item.dom_path || '').trim();
  if (domPath && typeof doc.querySelector === 'function') {
    try {
      const located = doc.querySelector(domPath);
      if (located && isAltControl(located)) field = located;
      else if (located) {
        for (const ancestor of ancestorsOf(located)) {
          const found = controlsIn(ancestor)[0];
          if (found) {
            field = found;
            break;
          }
        }
      }
    } catch {
      field = null;
    }
  }

  if (!field && filename) {
    const known = typeof doc.querySelector === 'function'
      ? doc.querySelector('#attachment-details-alt-text, #attachment-details-two-column-alt-text')
      : null;
    if (known && isAltControl(known)) field = known;
  }

  if (!field && filename) {
    const image = images.find((img) => {
      const src = String(img.currentSrc || img.src || img.getAttribute?.('src') || '').toLowerCase();
      return src.includes(filename);
    });
    if (image) {
      for (const ancestor of ancestorsOf(image)) {
        const found = controlsIn(ancestor)[0];
        if (found) {
          field = found;
          break;
        }
      }
    }
  }

  if (!field && pageControls.length === 1 && filename) {
    const bodyText = String(doc.body?.textContent || doc.documentElement?.textContent || '').toLowerCase();
    if (!filename || bodyText.includes(filename) || images.length <= 1) field = pageControls[0];
  }
  return field;
}

/**
 * 在已開啟的後台文件裡填入一批 ALT。
 * 靜態欄位找不到時，會點開 Shopify / WordPress 媒體詳情再填，並按 Save。
 * 寫入前比對 before_alt；已是目標值視為成功；現值被改過則標 conflict，不覆蓋。
 */
export function fillAltItems(doc, items) {
  const list = Array.isArray(items) ? items : [];

  return list.map((item) => {
    const suggestionId = String(item.suggestion_id || '');
    const imageKey = String(item.image_key || suggestionId);
    const filename = filenameOf(item);
    const before = String(item.before_alt || '').trim();
    const after = item.decorative ? '' : String(item.after_alt || '').trim();

    let field = locateAltField(doc, item);
    if (!field && openMediaDetail(doc, filename)) field = locateAltField(doc, item);

    if (!field) {
      return {
        suggestion_id: suggestionId,
        image_key: imageKey,
        status: 'failed',
        note: '找不到對應的 ALT 欄位',
      };
    }

    const current = readControlValue(field);
    if (current === after) {
      return {
        suggestion_id: suggestionId,
        image_key: imageKey,
        status: 'synced',
        note: '頁面 ALT 已是目標值',
      };
    }
    if (current !== before) {
      return {
        suggestion_id: suggestionId,
        image_key: imageKey,
        status: 'conflict',
        note: '寫入前 ALT 與 before_alt 不一致，已跳過',
      };
    }

    writeControlValue(field, after);
    const saved = clickSave(doc);
    return {
      suggestion_id: suggestionId,
      image_key: imageKey,
      status: 'synced',
      note: saved ? '已填入 ALT 並已按儲存' : '已填入 ALT',
    };
  });
}

function taskStatusOf(results) {
  if (results.length === 0) return 'succeeded';
  const synced = results.filter((item) => item.status === 'synced').length;
  if (synced === results.length) return 'succeeded';
  if (synced === 0) return 'failed';
  return 'partial';
}

class CdpSession {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    this.waiters = [];
    ws.addEventListener('message', (event) => {
      const raw = typeof event.data === 'string' ? event.data : String(event.data || '');
      let message;
      try {
        message = JSON.parse(raw);
      } catch {
        return;
      }
      if (message.id && this.pending.has(message.id)) {
        const pending = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message || 'CDP error'));
        else pending.resolve(message.result || {});
        return;
      }
      if (message.method) {
        this.waiters = this.waiters.filter((waiter) => {
          if (waiter.method !== message.method) return true;
          if (waiter.sessionId && waiter.sessionId !== message.sessionId) return true;
          waiter.resolve(message);
          return false;
        });
      }
    });
  }

  send(method, params = {}, sessionId) {
    const id = ++this.nextId;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  waitFor(method, sessionId, timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((waiter) => waiter.resolve !== resolve);
        reject(new Error(`等待 ${method} 逾時`));
      }, timeoutMs);
      this.waiters.push({
        method,
        sessionId,
        resolve: (message) => {
          clearTimeout(timer);
          resolve(message);
        },
      });
    });
  }
}

async function connectCdp(cdpUrl) {
  const versionResponse = await fetch(`${cdpUrl}/json/version`);
  if (!versionResponse.ok) {
    throw new Error(`無法讀取 Chrome 偵錯端點 ${cdpUrl}/json/version（HTTP ${versionResponse.status}）`);
  }
  const version = await versionResponse.json();
  const browserWs = version.webSocketDebuggerUrl;
  if (!browserWs) throw new Error('Chrome 沒有回傳 webSocketDebuggerUrl，請確認已加上 --remote-debugging-port');
  if (typeof WebSocket !== 'function') {
    throw new Error('目前的 Node 沒有全域 WebSocket，請使用 Node 22 或以上執行 grokbot:bridge');
  }
  const ws = new WebSocket(browserWs);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('連接 Chrome CDP 逾時')), 8_000);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve();
    });
    ws.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error(`無法連接 Chrome CDP：${browserWs}`));
    });
  });
  return new CdpSession(ws);
}

async function fillTaskInChrome(config, payload) {
  const adminUrl = String(payload?.admin_url || '').trim();
  if (!/^https?:\/\//i.test(adminUrl)) {
    throw new Error('任務缺少可開啟的 http(s) admin_url');
  }
  const items = Array.isArray(payload?.items) ? payload.items : [];
  const cdp = await connectCdp(config.cdpUrl);
  try {
    const created = await cdp.send('Target.createTarget', { url: adminUrl });
    const targetId = created.targetId;
    if (!targetId) throw new Error('Chrome 沒有建立新分頁');
    const attached = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const sessionId = attached.sessionId;
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    const ready = await cdp.send(
      'Runtime.evaluate',
      { expression: 'document.readyState', returnByValue: true },
      sessionId,
    );
    if (ready.result?.value !== 'complete') {
      await cdp.waitFor('Page.loadEventFired', sessionId, NAVIGATION_TIMEOUT_MS).catch(() => null);
    }
    const expression = `(() => {
      const fill = ${fillAltItems.toString()};
      return fill(document, ${JSON.stringify(items)});
    })()`;
    const evaluated = await cdp.send(
      'Runtime.evaluate',
      { expression, returnByValue: true },
      sessionId,
    );
    if (evaluated.exceptionDetails) {
      const text = evaluated.exceptionDetails.text || evaluated.exceptionDetails.exception?.description || '頁面腳本失敗';
      throw new Error(text);
    }
    const results = Array.isArray(evaluated.result?.value) ? evaluated.result.value : [];
    return { results, targetId };
  } finally {
    try {
      cdp.ws.close();
    } catch {
      // 連線關閉失敗不影響任務回寫
    }
  }
}

async function writeSuggestionStatus(config, result) {
  if (!result?.suggestion_id) return;
  const syncStatus =
    result.status === 'synced' || result.status === 'conflict' || result.status === 'failed'
      ? result.status
      : 'failed';
  await rest(
    config,
    `alt_suggestions?id=eq.${encodeURIComponent(result.suggestion_id)}`,
    {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: {
        sync_status: syncStatus,
        synced_at: syncStatus === 'synced' ? new Date().toISOString() : null,
      },
    },
  );
}

async function finishTask(config, taskId, results, errorMessage) {
  const status = errorMessage && results.length === 0 ? 'failed' : taskStatusOf(results);
  await rest(config, `alt_grokbot_tasks?id=eq.${encodeURIComponent(taskId)}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: {
      status,
      result: { results },
      progress: {
        done: results.filter((item) => item.status === 'synced' || item.status === 'conflict').length,
        total: results.length,
      },
      error: errorMessage || null,
      completed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  });
}

async function upsertHeartbeat(config, workerId, status) {
  await rest(config, 'alt_grokbot_workers?on_conflict=worker_id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: {
      worker_id: workerId,
      profile_name: config.profileName,
      capabilities: ['wordpress', 'shopify', 'framer'],
      status,
      last_seen_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  });
}

async function claimNextTask(config, workerId) {
  const rows = await rest(
    config,
    'alt_grokbot_tasks?status=eq.pending&kind=eq.fill_alt&order=created_at.asc&limit=1',
  );
  const task = Array.isArray(rows) ? rows[0] : null;
  if (!task?.id) return null;
  const claimed = await rest(
    config,
    `alt_grokbot_tasks?id=eq.${encodeURIComponent(task.id)}&status=eq.pending`,
    {
      method: 'PATCH',
      prefer: 'return=representation',
      body: {
        status: 'running',
        claimed_at: new Date().toISOString(),
        worker_id: workerId,
        updated_at: new Date().toISOString(),
      },
    },
  );
  const locked = Array.isArray(claimed) ? claimed[0] : null;
  return locked?.id ? locked : null;
}

async function runTask(config, task) {
  const payload = task.payload && typeof task.payload === 'object' ? task.payload : {};
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (items.length === 0) {
    await finishTask(config, task.id, [], '任務沒有可填入的圖片');
    console.error(`[grokbot-bridge] 任務 ${task.id} 沒有可填入的圖片`);
    return;
  }
  let results = [];
  try {
    const filled = await fillTaskInChrome(config, payload);
    results = filled.results;
    for (const result of results) {
      await writeSuggestionStatus(config, result);
    }
    await finishTask(config, task.id, results, null);
    const synced = results.filter((item) => item.status === 'synced').length;
    console.log(`[grokbot-bridge] 任務 ${task.id} 完成：${synced}/${results.length} 張已填入`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[grokbot-bridge] 任務 ${task.id} 失敗：${message}`);
    try {
      await finishTask(config, task.id, results, message);
    } catch (writeError) {
      console.error(
        `[grokbot-bridge] 無法回寫任務狀態：${writeError instanceof Error ? writeError.message : String(writeError)}`,
      );
    }
  }
}

async function cdpReady(cdpUrl) {
  try {
    const response = await fetch(`${cdpUrl}/json/version`);
    return response.ok;
  } catch {
    return false;
  }
}

async function chromeIsRunning() {
  if (process.platform !== 'win32') return false;
  try {
    const { stdout } = await execFileAsync('tasklist', ['/FI', 'IMAGENAME eq chrome.exe', '/FO', 'CSV', '/NH']);
    return /chrome\.exe/i.test(stdout);
  } catch {
    return false;
  }
}

function chromeExecutable() {
  return process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
}

function readLoginProfile(profileName) {
  const localStatePath = join(
    process.env.LOCALAPPDATA || '',
    'Google',
    'Chrome',
    'User Data',
    'Local State',
  );
  const localState = JSON.parse(readFileSync(localStatePath, 'utf8'));
  return selectChromeProfile(localState, profileName);
}

async function ensureLoginChrome(config) {
  const profile = readLoginProfile(config.profileName);
  const decision = decideChromeAttach({
    portOpen: await cdpReady(config.cdpUrl),
    chromeRunning: await chromeIsRunning(),
    profile,
  });
  if (decision.action === 'fail') throw new Error(decision.reason);
  if (decision.action === 'launch') {
    const port = new URL(config.cdpUrl).port || '9222';
    const child = spawn(
      chromeExecutable(),
      [
        `--remote-debugging-port=${port}`,
        `--profile-directory=${profile.directory}`,
        '--remote-allow-origins=*',
        '--no-first-run',
        '--no-default-browser-check',
        'about:blank',
      ],
      { detached: true, stdio: 'ignore' },
    );
    child.unref();
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      if (await cdpReady(config.cdpUrl)) break;
      await sleep(400);
    }
    if (!(await cdpReady(config.cdpUrl))) {
      throw new Error(
        `已嘗試開啟 Chrome 設定檔 ${profile.name}（目錄 ${profile.directory}），但 ${config.cdpUrl} 沒有聽候。`,
      );
    }
  }
  return profile;
}

export async function startBridge(config = readConfig()) {
  const profile = await ensureLoginChrome(config);
  if (!config.supabaseUrl || !config.serviceKey) {
    throw new Error('缺少 SUPABASE_URL（或 VITE_SUPABASE_URL）或 SUPABASE_SERVICE_ROLE_KEY');
  }
  config.profileName = `${profile.name} ${profile.directory}`;
  const workerId = workerIdFor(config.profileName);
  let stopped = false;
  let presence = 'online';
  const beat = () => upsertHeartbeat(config, workerId, stopped ? 'offline' : presence);
  await beat();
  console.log(
    `[grokbot-bridge] 在線 worker=${workerId} profile=${config.profileName} cdp=${config.cdpUrl}`,
  );
  const timer = setInterval(() => {
    void beat().catch((error) => {
      console.error(`[grokbot-bridge] 心跳失敗：${error instanceof Error ? error.message : String(error)}`);
    });
  }, HEARTBEAT_MS);

  const stop = async () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    try {
      await upsertHeartbeat(config, workerId, 'offline');
    } catch (error) {
      console.error(`[grokbot-bridge] 離線標記失敗：${error instanceof Error ? error.message : String(error)}`);
    }
  };

  process.once('SIGINT', () => {
    void stop().finally(() => process.exit(0));
  });
  process.once('SIGTERM', () => {
    void stop().finally(() => process.exit(0));
  });

  while (!stopped) {
    try {
      const task = await claimNextTask(config, workerId);
      if (task) {
        presence = 'busy';
        await beat();
        await runTask(config, task);
        if (!stopped) {
          presence = 'online';
          await beat();
        }
      }
    } catch (error) {
      console.error(`[grokbot-bridge] 輪詢失敗：${error instanceof Error ? error.message : String(error)}`);
    }
    await sleep(POLL_MS);
  }
}

const invokedDirectly =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  startBridge().catch((error) => {
    console.error(`[grokbot-bridge] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
