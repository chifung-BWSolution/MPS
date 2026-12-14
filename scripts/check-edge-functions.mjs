/**
 * Edge Function 語法／模組圖檢查。
 *
 * 為什麼要這支：`npm run build` 只看得到 src/（Vite 的圖），`tsc` 也只 include src/。
 * `supabase/functions/` 底下完全不在兩者的視野內，所以就算裡面有重複宣告
 * （例如同一個函式裡兩個 `const parts`）也一路綠燈，直到部署上雲端變成
 * `BOOT_ERROR: Function failed to start` 才發現。
 *
 * 這裡用 esbuild 把每一支函式的入口真的打包一次；遠端 scheme（https:／jsr:／npm:）
 * 一律 external，所以只檢查本地模組圖的語法與匯入，不會碰網路。
 *
 * 執行：node scripts/check-edge-functions.mjs
 */

import { readdirSync, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const functionsDir = join(root, 'supabase', 'functions');

const { build } = await import('esbuild');

const entries = readdirSync(functionsDir)
  .filter((name) => !name.startsWith('_') && !name.startsWith('.'))
  .map((name) => join(functionsDir, name, 'index.ts'))
  .filter((path) => existsSync(path) && statSync(path).isFile());

if (entries.length === 0) {
  console.error('找不到任何 Edge Function 入口（supabase/functions/*/index.ts）');
  process.exit(1);
}

let failed = 0;
for (const entry of entries) {
  try {
    await build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'neutral',
      logLevel: 'silent',
      // 裸模組（例如 xlsx）交給執行環境解析，只打包本地相對路徑的檔案。
      packages: 'external',
      external: ['https://*', 'http://*', 'jsr:*', 'npm:*', 'node:*'],
    });
    console.log(`ok    ${entry.slice(root.length + 1)}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL  ${entry.slice(root.length + 1)}`);
    for (const item of error.errors ?? [{ text: error.message }]) {
      const where = item.location ? `${item.location.file}:${item.location.line}: ` : '';
      console.error(`      ${where}${item.text}`);
    }
  }
}

if (failed > 0) {
  console.error(`\n${failed} 支 Edge Function 打包失敗`);
  process.exit(1);
}
console.log(`\n${entries.length} 支 Edge Function 全部可打包`);
