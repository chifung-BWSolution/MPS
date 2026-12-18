/**
 * In-app alert / confirm / prompt host.
 * Run: node scripts/run-app-dialog-test.ts
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appAlert,
  appConfirm,
  appDialogTitle,
  isDestructiveDialogMessage,
  registerAppDialogHost,
  type AppDialogRequest,
} from '../src/lib/appDialog.ts';

assert.equal(appDialogTitle('alert', '請輸入姓名'), '提示');
assert.equal(appDialogTitle('alert', '保存失敗：連線中斷'), '無法完成');
assert.equal(
  appDialogTitle('confirm', '確定要刪除此筆未填寫紀錄嗎？已同步的填寫內容會一併刪除。'),
  '確認刪除',
);
assert.equal(isDestructiveDialogMessage('確定要刪除此筆未填寫紀錄嗎？已同步的填寫內容會一併刪除。'), true);
assert.equal(isDestructiveDialogMessage('請輸入姓名'), false);
assert.equal(appDialogTitle('prompt', '請輸入星級藝人收費標準（可留空稍後補）'), '請輸入');

const queued: AppDialogRequest[] = [];
const confirmResult = appConfirm('確定刪除「未命名任務」？');
const unregister = registerAppDialogHost((request) => {
  queued.push(request);
});
assert.equal(queued.length, 1);
assert.equal(queued[0]?.kind, 'confirm');
if (queued[0]?.kind === 'confirm') queued[0].resolve(false);
assert.equal(await confirmResult, false);

const alertResult = appAlert('請填寫匯報工時（必須大於 0）');
assert.equal(queued.length, 2);
assert.equal(queued[1]?.kind, 'alert');
if (queued[1]?.kind === 'alert') queued[1].resolve();
await alertResult;
unregister();

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const offenders: string[] = [];

function walk(dir: string) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walk(full);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry)) continue;
    const text = readFileSync(full, 'utf8');
    const declaresConfirm = /\b(?:function|const|let)\s+confirm\b/.test(text);
    const lines = text.split('\n');
    lines.forEach((line, index) => {
      const native =
        /\balert\s*\(/.test(line) ||
        /\bwindow\.confirm\s*\(/.test(line) ||
        /\bwindow\.prompt\s*\(/.test(line) ||
        (!declaresConfirm && /(?<![\w.])confirm\s*\(/.test(line)) ||
        (!declaresConfirm && /(?<![\w.])prompt\s*\(/.test(line));
      if (native) offenders.push(`${full}:${index + 1}: ${line.trim()}`);
    });
  }
}

walk(root);
assert.deepEqual(offenders, []);

console.log('app dialog: ok');
