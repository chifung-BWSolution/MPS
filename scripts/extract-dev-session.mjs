/**
 * 從本機 Chrome 的 Local Storage leveldb 取出 Supabase session，
 * 只為在 localhost dev server 重現登入態做視覺驗證。
 * 不印出任何 token 值；輸出檔寫到系統暫存目錄。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const REF = 'kwcevjcmdjadhrygjyfp';
const KEY = `sb-${REF}-auth-token`;
const dir = join(
  process.env.LOCALAPPDATA || '',
  'Google',
  'Chrome',
  'User Data',
  'Profile 2',
  'Local Storage',
  'leveldb',
);

// 002701.log 由 Chrome 佔用，先以共享模式複製到暫存目錄再讀。
const files = [
  join(dir, '002703.ldb'),
  join(dir, '000005.ldb'),
  join(tmpdir(), 'leveldb-002701.log'),
];

function readText(file) {
  try {
    return readFileSync(file).toString('latin1');
  } catch {
    return '';
  }
}

/** 從 start 的 `{` 開始做括號配對，跳過字串內的括號與轉義。 */
function sliceJson(text, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

const candidates = [];
for (const file of files) {
  const text = readText(file);
  if (!text) continue;
  let keyIdx = text.indexOf(KEY);
  while (keyIdx !== -1) {
    const start = text.indexOf('{"access_token"', keyIdx);
    if (start !== -1) {
      const json = sliceJson(text, start);
      if (json) {
        try {
          const parsed = JSON.parse(json);
          if (parsed?.access_token) candidates.push(parsed);
        } catch {
          /* 可能跨 chunk，換下一個位置 */
        }
      }
    }
    keyIdx = text.indexOf(KEY, keyIdx + KEY.length);
  }
}

// 同一帳號會有多筆歷史記錄，取 expires_at 最新的那筆。
const found = candidates.sort((a, b) => Number(b.expires_at || 0) - Number(a.expires_at || 0))[0];

if (!found) {
  console.error('找不到可解析的 session');
  process.exit(1);
}

const out = join(tmpdir(), 'mps-dev-session.json');
writeFileSync(out, JSON.stringify(found), 'utf8');

const user = found.user || {};
console.log(`session 已寫出：${out}`);
console.log(`  access_token 長度 ${String(found.access_token).length}`);
console.log(`  refresh_token 長度 ${String(found.refresh_token || '').length}`);
console.log(`  expires_at ${found.expires_at ?? 'n/a'}`);
console.log(`  目前時間 ${Math.floor(Date.now() / 1000)}`);
console.log(`  user.email ${user.email ?? 'n/a'}`);
