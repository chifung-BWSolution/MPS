/**
 * ALT Pilot · Edge Function 型別檢查
 *
 * 專案沒有 Deno 工具鏈，而 Edge Functions 用 `https://esm.sh/...` 與
 * `jsr:@supabase/functions-js/edge-runtime.d.ts` 匯入。這支腳本會：
 *   1. 產生最小的型別 stub（Supabase client、Deno 全域）到暫存資料夾
 *   2. 用 TypeScript 檢查 alt-pilot 與它相依的 _shared 模組
 *   3. 結束後刪除暫存資料夾
 *
 * 執行：node scripts/typecheck-alt-edge.mjs
 */

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const temp = join(root, '.tmp-typecheck');

const SUPABASE_STUB = `// 只供本機型別檢查；實際執行用 esm.sh 的 Supabase client。
export type SupabaseClient = any;
export type User = { id: string; email?: string };
export type Session = { access_token?: string };
export function createClient(url?: string, key?: string, options?: any): any;
`;

const DENO_STUB = `export {};
declare global {
  const Deno: {
    env: { get(name: string): string | undefined };
    serve(handler: (req: Request) => Response | Promise<Response>): void;
    resolveDns?: (name: string, type: string) => Promise<string[]>;
  };
}
`;

const TSCONFIG = {
  compilerOptions: {
    target: 'ES2022',
    lib: ['ES2022', 'DOM', 'DOM.Iterable'],
    module: 'ESNext',
    moduleResolution: 'bundler',
    allowImportingTsExtensions: true,
    resolveJsonModule: true,
    isolatedModules: true,
    noEmit: true,
    strict: false,
    skipLibCheck: true,
    types: [],
    baseUrl: '.',
    paths: {
      'https://esm.sh/@supabase/supabase-js@2': ['stubs/supabase-js.d.ts'],
      'jsr:@supabase/functions-js/edge-runtime.d.ts': ['stubs/edge-runtime.d.ts'],
    },
  },
  include: [
    '../supabase/functions/alt-pilot/**/*.ts',
    '../supabase/functions/shopify-oauth/**/*.ts',
    '../supabase/functions/_shared/framer-exec.ts',
    '../supabase/functions/_shared/framer-mcp.ts',
    '../supabase/functions/_shared/contentVault.ts',
    '../supabase/functions/_shared/contentAdapters/shopifyAlt.ts',
  ],
};

try {
  mkdirSync(join(temp, 'stubs'), { recursive: true });
  writeFileSync(join(temp, 'stubs', 'supabase-js.d.ts'), SUPABASE_STUB, 'utf8');
  writeFileSync(join(temp, 'stubs', 'edge-runtime.d.ts'), DENO_STUB, 'utf8');
  writeFileSync(join(temp, 'tsconfig.edge.json'), JSON.stringify(TSCONFIG, null, 2), 'utf8');

  execFileSync(
    process.execPath,
    [resolve('node_modules/typescript/bin/tsc'), '--noEmit', '-p', resolve(temp, 'tsconfig.edge.json')],
    { stdio: 'inherit', cwd: root },
  );
  console.log('alt-pilot edge typecheck passed');
} finally {
  rmSync(temp, { recursive: true, force: true });
}
