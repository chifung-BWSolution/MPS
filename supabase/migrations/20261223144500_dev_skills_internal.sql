-- Skills at #system-dev/dev-rules may come from GitHub or be added internally.
-- Internal rows leave GitHub columns and source_url empty. Weekly sync only refreshes github rows.

ALTER TABLE public.dev_skills
  ADD COLUMN IF NOT EXISTS source_kind text;

UPDATE public.dev_skills
SET source_kind = 'github'
WHERE source_kind IS NULL OR btrim(source_kind) = '';

ALTER TABLE public.dev_skills
  ALTER COLUMN source_kind SET DEFAULT 'github',
  ALTER COLUMN source_kind SET NOT NULL,
  ALTER COLUMN source_url DROP NOT NULL,
  ALTER COLUMN github_owner DROP NOT NULL,
  ALTER COLUMN github_repo DROP NOT NULL,
  ALTER COLUMN github_path DROP NOT NULL,
  ALTER COLUMN github_ref DROP NOT NULL,
  ALTER COLUMN github_ref DROP DEFAULT,
  ALTER COLUMN github_sha DROP NOT NULL,
  ALTER COLUMN github_sha DROP DEFAULT;

ALTER TABLE public.dev_skills
  DROP CONSTRAINT IF EXISTS dev_skills_source_url_https,
  DROP CONSTRAINT IF EXISTS dev_skills_owner_format,
  DROP CONSTRAINT IF EXISTS dev_skills_repo_format,
  DROP CONSTRAINT IF EXISTS dev_skills_path_length,
  DROP CONSTRAINT IF EXISTS dev_skills_ref_length,
  DROP CONSTRAINT IF EXISTS dev_skills_sha_length,
  DROP CONSTRAINT IF EXISTS dev_skills_source_unique,
  DROP CONSTRAINT IF EXISTS dev_skills_source_kind_known,
  DROP CONSTRAINT IF EXISTS dev_skills_source_by_kind;

ALTER TABLE public.dev_skills
  ADD CONSTRAINT dev_skills_source_kind_known CHECK (
    source_kind IN ('github', 'internal')
  ),
  ADD CONSTRAINT dev_skills_source_by_kind CHECK (
    (
      source_kind = 'github'
      AND source_url IS NOT NULL
      AND source_url ~ '^https://'
      AND char_length(source_url) <= 2000
      AND github_owner IS NOT NULL
      AND github_owner ~ '^[A-Za-z0-9_.-]+$'
      AND char_length(github_owner) <= 100
      AND github_repo IS NOT NULL
      AND github_repo ~ '^[A-Za-z0-9_.-]+$'
      AND char_length(github_repo) <= 100
      AND github_path IS NOT NULL
      AND char_length(github_path) <= 500
      AND github_ref IS NOT NULL
      AND char_length(btrim(github_ref)) > 0
      AND char_length(github_ref) <= 200
      AND (github_sha IS NULL OR char_length(github_sha) <= 64)
    )
    OR (
      source_kind = 'internal'
      AND source_url IS NULL
      AND github_owner IS NULL
      AND github_repo IS NULL
      AND github_path IS NULL
      AND github_ref IS NULL
      AND github_sha IS NULL
    )
  );

DROP INDEX IF EXISTS public.dev_skills_github_source_unique;
CREATE UNIQUE INDEX dev_skills_github_source_unique
  ON public.dev_skills (github_owner, github_repo, github_path)
  WHERE source_kind = 'github';

DROP INDEX IF EXISTS public.dev_skills_internal_name_unique;
CREATE UNIQUE INDEX dev_skills_internal_name_unique
  ON public.dev_skills (skill_name)
  WHERE source_kind = 'internal';

COMMENT ON TABLE public.dev_skills IS
  'Agent Skills shown at #system-dev/dev-rules. GitHub imports keep repo coordinates. Internal skills set source_kind=internal and leave GitHub columns empty. Files are Traditional Chinese install packs. Do not store logins or keys.';
COMMENT ON COLUMN public.dev_skills.source_kind IS
  'github = imported from GitHub and eligible for weekly sync. internal = added in MPS; GitHub columns stay null.';

INSERT INTO public.dev_skills (
  slug,
  skill_name,
  title,
  description,
  source_kind,
  source_name,
  source_url,
  github_owner,
  github_repo,
  github_path,
  github_ref,
  github_sha,
  files,
  original_files,
  is_required,
  sort_index,
  type,
  scope
)
SELECT
  'adversarial-security-verification',
  'adversarial-security-verification',
  '對抗性安全驗收',
  '在套用 Supabase 與 Vercel/React 最佳實踐之後，對目前專案做對抗性安全驗收：白箱找出 RLS、RPC、Storage、Edge Function、API 的授權縫隙，並只在本機或明確隔離的測試環境用負向整合測試證明越權請求會被拒絕。當新功能完成、改了 Schema/RLS、新增 Edge Function/API/Server Action，或準備開 PR 前使用。',
  'internal',
  '志豐內部',
  NULL,
  NULL,
  NULL,
  NULL,
  NULL,
  NULL,
  jsonb_build_object('SKILL.md', $skill$---
name: adversarial-security-verification
description: 在套用 Supabase 與 Vercel/React 最佳實踐之後，對目前專案做對抗性安全驗收：白箱找出 RLS、RPC、Storage、Edge Function、API 的授權縫隙，並只在本機或明確隔離的測試環境用負向整合測試證明越權請求會被拒絕。當新功能完成、改了 Schema/RLS、新增 Edge Function/API/Server Action，或準備開 PR 前使用。
---

# 對抗性安全驗收

扮演資深紅隊審查員。目標是證明防禦有效，不是寫攻擊教材。先讀本檔最上方護欄；違反任一項即停止。

本 skill 接在已安裝的 `supabase`、`supabase-postgres-best-practices`、`vercel-react-best-practices` 之後執行。全面滲透報告改用 `security-audit`。這裡只做授權與資料隔離的對抗性驗收。

## 強制安全護欄

1. **環境隔離**：禁止對 Production 做任何動態探測。動態驗證只可打本機 Supabase（`http://127.0.0.1:54321` 或 `http://localhost:54321`），或使用者書面確認、且 URL/project ref 都不是正式庫的隔離測試環境。Vercel Preview 若連到正式 Supabase，視為 Production，只做靜態審計。
2. **先核對再動手**：讀 `.env*`、`supabase/config.toml`、`VITE_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_URL`。只要 host 是 `*.supabase.co` 且不是已確認的隔離測試 ref，立刻停止動態測試。查庫用 Supabase CLI（`supabase db query --local`、`supabase status`、`supabase migration list`）。不要用 Supabase MCP。
3. **非破壞性**：禁止 DDoS、暴力破解字典、對正式資料的刪除。動態驗證必須是可重跑的自動化測試。`afterAll` 必須刪除測試帳號、測試列、測試檔。
4. **不輸出攻擊武器**：只寫「預期被拒絕」的防禦測試。不引入外部滲透工具，不寫可對第三方系統重放的 exploit。
5. **不擅自發佈**：不 `git push`、不部署 Vercel、不 `supabase db push` 到正式庫，除非使用者在本對話明確要求。

本機 Supabase 沒開：完成第一、二階段，寫好測試檔，在報告裡標「動態驗證未跑」。不要改打正式庫。

## 何時使用

- 新功能完成、改了 `supabase/migrations/` 或 RLS、新增/修改 Edge Function、RPC、Storage policy、Route Handler、Server Action
- 準備開 PR 或合併前
- 使用者說：對抗性安全驗收、自己攻擊自己、負向測試、權限驗收、RLS 驗收

先辨識目標專案棧，再選攻擊面：

- Vite + React SPA：瀏覽器只拿 anon/publishable key；授權在 RLS、RPC、Edge Functions、Storage。
- Next.js：另查 Server Actions、Route Handlers、middleware、`NEXT_PUBLIC_`。
- 兩者都查：`supabase/functions/`、`supabase/migrations/`、前端 env 前綴。

## 第一階段：攻擊面盤點與白箱審計

只掃這次變動與直接相關檔案。每項發現寫：檔案路徑、行號、誰能打到、預期應被誰擋住。

### RLS 與 GRANT

- `public`（及其他暴露 schema）資料表是否 `ENABLE ROW LEVEL SECURITY`
- 是否只寫了 `SELECT`，漏了 `INSERT`/`UPDATE`/`DELETE`，或 `UPDATE` 沒有 `WITH CHECK`
- `USING (true)` / `WITH CHECK (true)`：若資料屬用戶、租戶、邀請 token、草稿、個資，列為高風險。若是全公司同事共用且已限制 `TO authenticated` 的內部目錄，標「需人工確認」，不要直接當已確認漏洞
- `anon` 是否被 `GRANT` 到不該公開的表
- 授權是否誤用 `user_metadata` / `raw_user_meta_data`（使用者可改）。角色應來自資料表或 `app_metadata`

### RPC 與 SECURITY DEFINER

- 函式是否 `SECURITY DEFINER` 且 `SET search_path = public, pg_temp`
- 是否在函式內核對 `auth.uid()`、員工/租戶/角色，還是只相信呼叫端傳入的 `user_id`、`staff_id`、`org_id`
- `GRANT EXECUTE` 是否過寬（`PUBLIC`/`anon`）
- 邀請 token 類能力：token 必須是唯一能力，且不能列出或改到別人的列

### Storage

- bucket 是否 public、路徑是否含 `auth.uid()` 或業務擁有者
- User B 能否讀/寫/刪 User A 的物件；能否 `../` 跳出前綴
- 簽名 URL 是否過長、可否改 path 重用

### Edge Functions、API、Server Actions

- Vite 專案的寫入與特權操作通常在 Edge Functions。逐個核對：入口是否驗證呼叫者 JWT；`verify_jwt = false` 時函式內是否仍用 `getClaims()`/`getUser()` 驗簽
- cron / webhook 是否只接受 `service_role` 或共享密鑰，且拒絕普通使用者 JWT
- 使用 `SUPABASE_SERVICE_ROLE_KEY` 之後，是否仍重算角色與資料歸屬。前端傳入的 `userId`、`role`、`staffId` 一律不可信
- Next.js：Server Action 與 Route Handler 要當公開 API 來驗，不能只靠頁面隱藏按鈕
- IDOR/BOLA：把資源 id 換成 User B 的，必須失敗

### 金鑰與前端

- `SERVICE_ROLE`、第三方 secret 是否出現在 `VITE_`、`NEXT_PUBLIC_`、前端 bundle、或 client component
- 權限判斷是否只做在 UI（隱藏按鈕）而 API/RLS 仍放行

## 第二階段：測試矩陣

寫測試前，先在對話輸出這張清單，再開始寫檔。

角色至少包含：

- Anon：未登入，只拿 anon/publishable key
- User A：資源擁有者
- User B：同級其他用戶或跨租戶用戶
- Low-privilege：已登入但角色不足（對照本專案角色表；MPS 為 User / Senior User / Admin / Super Admin）

每一列寫：假設、攻擊動作、預期防禦（`401`/`403`、RLS 拒絕、空陣列、影響列數 0、Edge Function `{ ok: false }`）。沒有對應角色的專案，刪掉該列並註明。

## 第三階段：負向整合測試

- 沿用專案既有測試方式。有 Vitest/Jest 就用；否則用 `node` + `node:assert/strict`。不要為了這次驗收引入 Playwright 或開瀏覽器。
- 測試目錄：已有 `__tests__/security/` 或 `scripts/` 就沿用；否則新增 `scripts/run-security-negative-test.ts`（或專案慣用的 `scripts/run-*-test.ts`）。
- 用 `@supabase/supabase-js` 在本機 Auth 建立 User A / User B，各自 `signInWithPassword` 取真實 session。需要 service role 建帳時，service role 只留在測試行程，且 URL 必須是本機。
- 對第一階段的高風險表、RPC、Storage、Edge Function、Server Action，用 Anon / User B / 低權限身分重放，並斷言必須被拒絕。
- `afterAll`（或 `finally`）刪測試用戶與假資料。測試必須可重跑。

## 第四階段：執行與修補

1. 再次確認目標是本機或已確認的隔離測試庫。
2. 跑測試（例如 `npx vitest run __tests__/security` 或 `node scripts/run-security-negative-test.ts`）。
3. 測試失敗代表模擬攻擊成功：指出根因檔案與行號；依 Supabase / Vercel 最佳實踐給最小修補（補 RLS、`WITH CHECK`、函式內 `auth.uid()`、Edge Function 重算角色、拿掉前端 secret）。
4. 只在本機套用修補並重跑，直到負向測試全綠。正式庫 migration 等使用者決定。

## 安全驗收報告

每次跑完用這個結構，繁體中文：

```
對抗性安全驗收報告

環境：本機 / 隔離測試 / 僅靜態（說明原因）
已驗證攻擊面：N 項（RLS / RPC / Storage / Edge Function / API / 前端金鑰）

發現並攔截：
- [嚴重度] 標題 — 檔案:行號 — 攻擊假設 — 測試結果

新增的永久防禦測試：
- 路徑

殘留風險 / 需人工確認：
- 項目與原因
```

嚴重度用：高 / 中 / 低。沒有動態測試時，不得寫「已驗證防禦有效」。
$skill$),
  jsonb_build_object('SKILL.md', $skill$---
name: adversarial-security-verification
description: 在套用 Supabase 與 Vercel/React 最佳實踐之後，對目前專案做對抗性安全驗收：白箱找出 RLS、RPC、Storage、Edge Function、API 的授權縫隙，並只在本機或明確隔離的測試環境用負向整合測試證明越權請求會被拒絕。當新功能完成、改了 Schema/RLS、新增 Edge Function/API/Server Action，或準備開 PR 前使用。
---

# 對抗性安全驗收

扮演資深紅隊審查員。目標是證明防禦有效，不是寫攻擊教材。先讀本檔最上方護欄；違反任一項即停止。

本 skill 接在已安裝的 `supabase`、`supabase-postgres-best-practices`、`vercel-react-best-practices` 之後執行。全面滲透報告改用 `security-audit`。這裡只做授權與資料隔離的對抗性驗收。

## 強制安全護欄

1. **環境隔離**：禁止對 Production 做任何動態探測。動態驗證只可打本機 Supabase（`http://127.0.0.1:54321` 或 `http://localhost:54321`），或使用者書面確認、且 URL/project ref 都不是正式庫的隔離測試環境。Vercel Preview 若連到正式 Supabase，視為 Production，只做靜態審計。
2. **先核對再動手**：讀 `.env*`、`supabase/config.toml`、`VITE_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_URL`。只要 host 是 `*.supabase.co` 且不是已確認的隔離測試 ref，立刻停止動態測試。查庫用 Supabase CLI（`supabase db query --local`、`supabase status`、`supabase migration list`）。不要用 Supabase MCP。
3. **非破壞性**：禁止 DDoS、暴力破解字典、對正式資料的刪除。動態驗證必須是可重跑的自動化測試。`afterAll` 必須刪除測試帳號、測試列、測試檔。
4. **不輸出攻擊武器**：只寫「預期被拒絕」的防禦測試。不引入外部滲透工具，不寫可對第三方系統重放的 exploit。
5. **不擅自發佈**：不 `git push`、不部署 Vercel、不 `supabase db push` 到正式庫，除非使用者在本對話明確要求。

本機 Supabase 沒開：完成第一、二階段，寫好測試檔，在報告裡標「動態驗證未跑」。不要改打正式庫。

## 何時使用

- 新功能完成、改了 `supabase/migrations/` 或 RLS、新增/修改 Edge Function、RPC、Storage policy、Route Handler、Server Action
- 準備開 PR 或合併前
- 使用者說：對抗性安全驗收、自己攻擊自己、負向測試、權限驗收、RLS 驗收

先辨識目標專案棧，再選攻擊面：

- Vite + React SPA：瀏覽器只拿 anon/publishable key；授權在 RLS、RPC、Edge Functions、Storage。
- Next.js：另查 Server Actions、Route Handlers、middleware、`NEXT_PUBLIC_`。
- 兩者都查：`supabase/functions/`、`supabase/migrations/`、前端 env 前綴。

## 第一階段：攻擊面盤點與白箱審計

只掃這次變動與直接相關檔案。每項發現寫：檔案路徑、行號、誰能打到、預期應被誰擋住。

### RLS 與 GRANT

- `public`（及其他暴露 schema）資料表是否 `ENABLE ROW LEVEL SECURITY`
- 是否只寫了 `SELECT`，漏了 `INSERT`/`UPDATE`/`DELETE`，或 `UPDATE` 沒有 `WITH CHECK`
- `USING (true)` / `WITH CHECK (true)`：若資料屬用戶、租戶、邀請 token、草稿、個資，列為高風險。若是全公司同事共用且已限制 `TO authenticated` 的內部目錄，標「需人工確認」，不要直接當已確認漏洞
- `anon` 是否被 `GRANT` 到不該公開的表
- 授權是否誤用 `user_metadata` / `raw_user_meta_data`（使用者可改）。角色應來自資料表或 `app_metadata`

### RPC 與 SECURITY DEFINER

- 函式是否 `SECURITY DEFINER` 且 `SET search_path = public, pg_temp`
- 是否在函式內核對 `auth.uid()`、員工/租戶/角色，還是只相信呼叫端傳入的 `user_id`、`staff_id`、`org_id`
- `GRANT EXECUTE` 是否過寬（`PUBLIC`/`anon`）
- 邀請 token 類能力：token 必須是唯一能力，且不能列出或改到別人的列

### Storage

- bucket 是否 public、路徑是否含 `auth.uid()` 或業務擁有者
- User B 能否讀/寫/刪 User A 的物件；能否 `../` 跳出前綴
- 簽名 URL 是否過長、可否改 path 重用

### Edge Functions、API、Server Actions

- Vite 專案的寫入與特權操作通常在 Edge Functions。逐個核對：入口是否驗證呼叫者 JWT；`verify_jwt = false` 時函式內是否仍用 `getClaims()`/`getUser()` 驗簽
- cron / webhook 是否只接受 `service_role` 或共享密鑰，且拒絕普通使用者 JWT
- 使用 `SUPABASE_SERVICE_ROLE_KEY` 之後，是否仍重算角色與資料歸屬。前端傳入的 `userId`、`role`、`staffId` 一律不可信
- Next.js：Server Action 與 Route Handler 要當公開 API 來驗，不能只靠頁面隱藏按鈕
- IDOR/BOLA：把資源 id 換成 User B 的，必須失敗

### 金鑰與前端

- `SERVICE_ROLE`、第三方 secret 是否出現在 `VITE_`、`NEXT_PUBLIC_`、前端 bundle、或 client component
- 權限判斷是否只做在 UI（隱藏按鈕）而 API/RLS 仍放行

## 第二階段：測試矩陣

寫測試前，先在對話輸出這張清單，再開始寫檔。

角色至少包含：

- Anon：未登入，只拿 anon/publishable key
- User A：資源擁有者
- User B：同級其他用戶或跨租戶用戶
- Low-privilege：已登入但角色不足（對照本專案角色表；MPS 為 User / Senior User / Admin / Super Admin）

每一列寫：假設、攻擊動作、預期防禦（`401`/`403`、RLS 拒絕、空陣列、影響列數 0、Edge Function `{ ok: false }`）。沒有對應角色的專案，刪掉該列並註明。

## 第三階段：負向整合測試

- 沿用專案既有測試方式。有 Vitest/Jest 就用；否則用 `node` + `node:assert/strict`。不要為了這次驗收引入 Playwright 或開瀏覽器。
- 測試目錄：已有 `__tests__/security/` 或 `scripts/` 就沿用；否則新增 `scripts/run-security-negative-test.ts`（或專案慣用的 `scripts/run-*-test.ts`）。
- 用 `@supabase/supabase-js` 在本機 Auth 建立 User A / User B，各自 `signInWithPassword` 取真實 session。需要 service role 建帳時，service role 只留在測試行程，且 URL 必須是本機。
- 對第一階段的高風險表、RPC、Storage、Edge Function、Server Action，用 Anon / User B / 低權限身分重放，並斷言必須被拒絕。
- `afterAll`（或 `finally`）刪測試用戶與假資料。測試必須可重跑。

## 第四階段：執行與修補

1. 再次確認目標是本機或已確認的隔離測試庫。
2. 跑測試（例如 `npx vitest run __tests__/security` 或 `node scripts/run-security-negative-test.ts`）。
3. 測試失敗代表模擬攻擊成功：指出根因檔案與行號；依 Supabase / Vercel 最佳實踐給最小修補（補 RLS、`WITH CHECK`、函式內 `auth.uid()`、Edge Function 重算角色、拿掉前端 secret）。
4. 只在本機套用修補並重跑，直到負向測試全綠。正式庫 migration 等使用者決定。

## 安全驗收報告

每次跑完用這個結構，繁體中文：

```
對抗性安全驗收報告

環境：本機 / 隔離測試 / 僅靜態（說明原因）
已驗證攻擊面：N 項（RLS / RPC / Storage / Edge Function / API / 前端金鑰）

發現並攔截：
- [嚴重度] 標題 — 檔案:行號 — 攻擊假設 — 測試結果

新增的永久防禦測試：
- 路徑

殘留風險 / 需人工確認：
- 項目與原因
```

嚴重度用：高 / 中 / 低。沒有動態測試時，不得寫「已驗證防禦有效」。
$skill$),
  true,
  COALESCE((SELECT MAX(sort_index) FROM public.dev_skills), -1) + 1,
  'security',
  'security'
WHERE NOT EXISTS (
  SELECT 1 FROM public.dev_skills WHERE slug = 'adversarial-security-verification'
);
