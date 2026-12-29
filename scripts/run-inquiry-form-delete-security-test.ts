/**
 * 未收表刪除：靜態核對 RPC / GRANT / RESTRICT。
 * 執行：npx tsx scripts/run-inquiry-form-delete-security-test.ts
 *
 * 測試矩陣（動態驗證只可打本機；今次只做靜態）：
 * - Anon 呼叫 inquiry_form_ids_with_submissions / delete_unused_inquiry_form → 預期拒絕
 * - Anon 直接 DELETE inquiry_forms → 預期拒絕
 * - Authenticated 直接 DELETE inquiry_forms → 預期拒絕（只可走 RPC）
 * - Authenticated 刪除已有回覆的表 → 預期 RPC 拒絕，FK RESTRICT
 * - Authenticated 刪除未收過表的表 → 預期允許
 * - 表格設定目前所有已登入同事共用，沒有按擁有者隔離
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const migration = readFileSync(join(root, 'supabase/migrations/20261229064000_inquiry_form_unused_delete.sql'), 'utf8');
const page = readFileSync(join(root, 'src/components/website/FormSettingsPage.tsx'), 'utf8');

assert.match(migration, /REVOKE DELETE ON TABLE public\.inquiry_forms FROM PUBLIC, anon, authenticated/);
assert.match(migration, /REVOKE ALL ON FUNCTION public\.inquiry_form_ids_with_submissions\(\) FROM PUBLIC, anon/);
assert.match(migration, /REVOKE ALL ON FUNCTION public\.delete_unused_inquiry_form\(uuid\) FROM PUBLIC, anon/);
assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.inquiry_form_ids_with_submissions\(\) TO authenticated, service_role/);
assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.delete_unused_inquiry_form\(uuid\) TO authenticated, service_role/);
assert.match(migration, /IF auth\.uid\(\) IS NULL THEN/);
assert.match(migration, /SECURITY DEFINER/);
assert.match(migration, /SET search_path = public, pg_temp/);
assert.match(migration, /ON DELETE RESTRICT/);
assert.match(migration, /這張表格已有回覆，不可以刪除/);
assert.doesNotMatch(migration, /GRANT DELETE ON TABLE public\.inquiry_forms/);
assert.doesNotMatch(migration, /TO anon/);
assert.doesNotMatch(migration, /USING \(true\)/);

assert.match(page, /supabase\.rpc\('delete_unused_inquiry_form'/);
assert.match(page, /supabase\.rpc\('inquiry_form_ids_with_submissions'\)/);
assert.doesNotMatch(page, /\.from\('inquiry_forms'\)[\s\S]{0,80}\.delete\(/);
assert.doesNotMatch(page, /from\('inquiry_form_submissions'\)/);

console.log('inquiry form delete security: ok');
