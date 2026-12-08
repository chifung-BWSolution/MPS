# ALT Pilot × GrokBot 交接計劃書與執行清單（供下一位 Agent 直接接手）

> **建立時間**：2026-12-08  
> **倉庫路徑**：`d:\Project\MPS`  
> **重要倉庫規則（來自 `AGENTS.md`）**：
> - **禁止執行 `git push`**，除非使用者在對話中明確要求。
> - **禁止開啟瀏覽器或執行 GUI 測試**；使用 `npm run build`、單元測試、Edge Function 型別檢查與 Mock CLI 契約測試驗證。
> - **PowerShell 注意**：Windows PowerShell 5.1 不支援 `&&`，請用 `;` 並檢查 `$LASTEXITCODE`；執行 `npx` 若遇執行原則封鎖，改用 `npx.cmd`。

---

## 一、使用者真實需求與已確認架構決策

1. **修復站點切換 Bug + 按鈕改名**：
   - 修復 ALT Pilot 下拉選單切換站點後，右側 URL 輸入框不更新導致一直分析同一頁的問題，並將按鈕「分析頁面」改為「開始分析」。
2. **接入 GrokBot — 外部 Google「其他人也在搜」SEO 關鍵詞驅動 ALT 生成（方案 A）**：
   - 點擊「生成 ALT」或「全部生成」時，先分析圖片主題並採集 Google「其他人也在搜（People Also Search For）」外部關鍵詞，以**最輕量、最少時間、低 Token** 的方式自然融入「建議 ALT」（方案 A：自然描述句融入 1–2 個外部高意圖詞，不堆砌，其餘外部詞顯示在詳情抽屜供參考／一鍵套用）。
3. **所有「填入 / 批准」改由 GrokBot 執行（最輕量方式）**：
   - **Tier 1（OAuth 連結一次授權 → 雲端 1–2 秒 API 秒填，覆蓋 Framer 20 站 + Shopify 38 站 = 90%+ 活躍站點）**：ALT Pilot 提供「複製 OAuth 授權連結」按鈕，使用者貼到本機已登入 `"Login"` Profile 的 Chrome 點一次授權即可。
   - **Tier 2（本機 Chrome `"Login"` Bridge 佇列兜底）**：其餘無 API / 尚未 OAuth 的站點，派發到 `alt_grokbot_tasks` 由本機 Bridge 開一次後台批次填入。
4. **已確認雲端環境現況（透過 `npx.cmd supabase secrets list` 唯讀驗證）**：
   - 已存在：`XAI_API_KEY`、`CONTENT_VAULT_KEY`、`BROWSERLESS_TOKEN`、`GEMINI_API_KEY`、`OPENCODE_GO_API_KEY`。
   - 尚未存在：`SHOPIFY_CLIENT_ID`、`SHOPIFY_CLIENT_SECRET`（因此 `syncService.ts` 已升級支援現有 `content_site_credentials` 裡的永久 token 與 Dev Dashboard `client_credentials` 自動換權杖；同時新建了 `shopify-oauth` 等之後補上兩個 Secret 即可啟用 OAuth 連結）。

---

## 二、已完成工作明細（已寫入工作區，尚未 commit）

### Phase 1 · 站點切換 URL Bug 修復與按鈕更名（✅ 100% 完成）
- `src/lib/altUrl.ts`：
  - 修復 `hostOf(rawUrl)`：當 `webandsystem_list.domain_url` 缺少 `https://` scheme 時自動補齊解析，避免 `hostOf()` 回傳空字串導致 `sameHost` 與 `findSiteForUrl` 誤判。
- `src/lib/altSiteTargets.ts`：
  - 新增純函式 `formatSiteDefaultUrl`、`resolveUrlOnSiteChange`、`runMatchesSiteRecord`（已明確綁定其他 `site_id` 的紀錄絕不跨站誤配；`requireDomainMatch: true` 時防止跨站髒歷史紀錄覆蓋新站點 URL）。
- `src/components/tools-center/alt-pilot/PageAnalyzeForm.tsx`：
  - 將按鈕文字 `'分析頁面'` 改為 `'開始分析'`。
- `src/components/tools-center/alt-pilot/AltPilotPage.tsx`：
  - `handleSiteChange` 無條件立即 `setUrl(resolveUrlOnSiteChange(next))`、清空 `error`/`verifyResult` 並 `clearDisplayedRun()`；`showLatestRunForSite` 啟用 `requireDomainMatch: true`。
  - 新增 `handleUrlChange` 並在 `analyzeUrl` 遞增 `latestRequestRef.current`，徹底消除非同步拉取歷史紀錄與使用者輸入／點擊分析的競態條件。
- `src/components/tools-center/alt-pilot/AltBatchPage.tsx`、`AltPilotDemoPage.tsx`：
  - 同步改用 `runMatchesSiteRecord` 與 `resolveUrlOnSiteChange`。

### Phase 2 · 資料庫 Migration 與共用型別（✅ 100% 完成）
- `supabase/migrations/20261208143000_alt_grokbot.sql`（新建）：
  - `public.alt_keyword_research_cache`（14 天外部關鍵詞快取，主鍵 `(normalized_seed, lang, region)`）。
  - `public.alt_grokbot_tasks`（非同步任務佇列，含 `idempotency_key`、`progress`、`payload`、`result`）。
  - `public.alt_grokbot_workers`（本機 Chrome `"Login"` Bridge 心跳狀態表）。
  - 已啟用 RLS 與 `authenticated` 讀取 policy。
- `src/lib/altTypes.ts`：
  - 新增 `ALT_GROKBOT_KEYWORD_SOURCE = 'grokbot_google_related'`、`AltGrokbotFillRoute`、`AltGrokbotFillResponse`、`AltGrokbotFillTaskPayload`、`AltGrokbotTaskRow`、`AltGrokbotStatusResponse` 等完整型別，並在 `AltGenerateResponse` 加上 `external_seo`。

### Phase 3 · GrokBot 4 層輕量外部 SEO 生成引擎（✅ 100% 完成）
- `src/lib/altQuality.ts`：
  - 優化 `keyword_stuffing` 計算邏輯：若較短候選詞完全包含於已命中的較長候選詞內（例如「辦公室設計」包含於「香港辦公室設計」），不重複計數，避免豐富的外部長尾詞庫觸發誤判 hard block。
- `src/lib/altPrompt.ts`：
  - 新增 `normalizeSeedKey`、`deriveImageSeedQueries`（Layer 1 主題聚類，4–6 張圖收斂成 1–3 個 Seed）、`mergeExternalKeywordCandidates`、`buildGrokbotBatchPrompt`（Prompt A，方案 A）、`parseGrokbotBatchJson`、`buildGrokbotFillPrompt`（Prompt B）。
- `supabase/functions/alt-pilot/providers.ts`：
  - 新增 `generateGrokbotBatch`：單次批次支援最多 6 張 `https://` 圖片（`detail: 'low'` 省視覺 Token）+ 可選 `search_parameters` + HTTP 400/422 自動降級純文字上下文重試 + Gemini / DeepSeek 備援。
- `supabase/functions/alt-pilot/grokbotSeo.ts`（新建）：
  - 實作完整 4 層流水線：裝飾圖 0-Token 旁路 → 14 天快取讀寫 → 0-Token Google Suggest + 可選 Serper `relatedSearches` 平行採集 → 單次批次呼叫 GrokBot 合成 + 逐張 `evaluateAlt`（含同批次防重複）+ 漏圖自動補生成。
- `supabase/functions/alt-pilot/index.ts`：
  - `handleGenerate` 與 `handleRegenerate` 已改走 `runGrokbotSeoBatch`（批次異常時自動降級單張容錯重試），並回傳 `external_seo`。
- `src/components/tools-center/alt-pilot/AltDetailDrawer.tsx`、`AltImageTable.tsx`、`AltBatchPage.tsx`：
  - 詳情抽屜已新增「GrokBot 外部 SEO · Google『其他人也在搜』」標籤區塊（標示已採用、點擊可一鍵前置套用或複製）；列表與批次進度文案已更新。

### Phase 4 · 統一填入路由與 Framer/Shopify OAuth（🟡 後端 100% 完成，前端還剩 `AltPilotPage.tsx` 串接）
- ✅ `supabase/functions/alt-pilot/syncService.ts`：
  - 升級 `loadShopifyConfig`：同時支援純 `shpat_xxx`、JSON `{"token","shop"}` 以及 Dev Dashboard `{"client_id","client_secret","shop"}` 自動 `client_credentials` 換權杖。
- ✅ `supabase/functions/shopify-oauth/index.ts`（新建）+ `scripts/typecheck-alt-edge.mjs`（已納入型別檢查）：
  - 實作 `POST action: 'status' | 'start'`（產出可複製到本機 Chrome `"Login"` 的標準 Shopify OAuth 連結）與 `GET` callback（驗 HMAC + 簽名 `state` → 換 token → AES-256-GCM 加密寫入 `content_site_credentials`，自動補建 `content_sites` 避免 FK 23503，並啟用 `alt_site_targets`）。
- ✅ `src/lib/altFillTargets.ts`：新增純函式 `resolveGrokbotFillRoute`。
- ✅ `supabase/functions/alt-pilot/grokbotFill.ts`（新建）+ `supabase/functions/alt-pilot/index.ts`：
  - 已新增 `grokbot_status`、`grokbot_fill`（Tier 1A Framer OAuth MCP → Tier 1B Shopify OAuth API → Tier 2 `alt_grokbot_tasks` 佇列 → Tier 3 OAuth 引導／降級交接）、`grokbot_task` 三個 Edge Function actions。
- ✅ `src/lib/altApi.ts`：已新增 `fetchGrokbotStatus`、`executeGrokbotFill`、`fetchGrokbotTask`、`startShopifyOAuth`。
- ✅ `src/components/tools-center/alt-pilot/AltFillHandoffDialog.tsx`、`AltSuggestionRow.tsx`、`AltImageTable.tsx`：
  - 已加上「複製 Framer / Shopify OAuth 連結」橫幅、「排入 GrokBot 佇列」按鈕與 GrokBot 文案更新。

---

## 三、未完成工作（請下一位 Agent 按順序接手完成）

### 待辦 1：完成 Phase 4 剩餘前端串接（`AltPilotPage.tsx` + `AltPilotHeader.tsx` + `AltSyncPanel.tsx`）
1. **`src/components/tools-center/alt-pilot/AltPilotPage.tsx`**（最後一步收口）：
   - 匯入 `executeGrokbotFill`、`fetchGrokbotStatus`、`startShopifyOAuth`（自 `@/lib/altApi.ts`）與 `startFramerOAuth`（自 `@/lib/readdyFramerApi.ts`）；移除不再使用的 `preflightAltSync`、`runAltSync`、`openAltFillTab`、`previewFillTarget`（避免 `tsc` 報未使用的變數／匯入）。
   - 新增 state：`grokbotStatus: AltGrokbotStatusResponse | null`、`handoffOAuthProvider: 'framer' | 'shopify' | null`、`handoffMessage: string`。
   - `useEffect`：隨 `siteId` 與 `run?.id` 變化背景呼叫 `fetchGrokbotStatus({ site_id: siteId, run_id: run?.id })`。
   - 新增 `handleCopyOAuthLink(provider: 'framer' | 'shopify')`：
     - `framer`：呼叫 `startFramerOAuth()` → 複製 `authorization_url` → `toast.success('已複製 Framer OAuth 連結，請貼到本機 Chrome「Login」完成一次授權')`。
     - `shopify`：取 `effectiveSiteTarget?.shopify_shop_domain || run?.platform_meta?.shopify_shop_domain || grokbotStatus?.shopify_shop_domain` → 呼叫 `startShopifyOAuth({ site_id, shop_domain })` → 複製 `authorization_url` → `toast.success(...)`。
   - 新增統一執行函式 `runGrokbotFillIds(ids, approvedRows, options?: { enqueueOffline?: boolean })`：
     - 呼叫 `executeGrokbotFill({ run_id: run.id, suggestion_ids: ids, site_target_id: effectiveSiteTarget?.id, publish: false, enqueue_offline: options?.enqueueOffline })`。
     - `succeeded` → `toast.success(res.message)` + `refreshRun(run.id)`。
     - `partial` → `toast.warning(res.message)` + `refreshRun(run.id)`。
     - `queued` → `toast.success(res.message)` + `refreshRun(run.id)`。
     - `oauth_required` / `handoff_fallback` / `failed` → 設定 `handoffItems`、`handoffOAuthProvider`、`handoffMessage`、開啟 `AltFillHandoffDialog` 並 `toast.info(res.message)`。
   - **改造 `handleApprove`（單張批准）**：存草稿 + `approveAltSuggestions([id], reviewerId)` → 若 `options?.openFill === false` 只複製 ALT；否則直接呼叫 `runGrokbotFillIds([id], [approved])`（不再開空白 popup）。
   - **改造 `handleApproveSelected`（批次填入選取）**：存草稿 + 跳過 hard issue + `approveAltSuggestions(approvedIds, reviewerId)` → 直接呼叫 `runGrokbotFillIds(approvedIds, updated)` 一次批次交給 GrokBot！
   - **改造 `openFramerFill`（交接視窗／同步面板）**：改為呼叫 `runGrokbotFillIds(ids, matchedRows)`。
   - 將 `oauthProvider={handoffOAuthProvider}`、`oauthMessage={handoffMessage}`、`onCopyOAuthLink={handleCopyOAuthLink}`、`onQueueForBridge={(ids) => void runGrokbotFillIds(ids, ..., { enqueueOffline: true })}` 傳給 `AltFillHandoffDialog`。
2. **`src/components/tools-center/alt-pilot/AltPilotHeader.tsx` & `AltSyncPanel.tsx`**（可選但建議加上）：
   - 在頁首或同步面板顯示精簡的 GrokBot 連線徽章（Framer OAuth 已連線／Shopify 已連線／本機 Chrome Bridge 在線），並提供一鍵「複製 OAuth 連結」入口。

### 待辦 2：Phase 5 — 建立本機輕量 Chrome `"Login"` Bridge（Tier 2 非 API 站點兜底）
- 在 `scripts/grokbot-bridge/` 建立單純、無多餘依賴的 Node.js ESM 模組（並在 `package.json` 加上 `"grokbot:bridge": "node scripts/grokbot-bridge/index.mjs"`）：
  - `scripts/grokbot-bridge/index.mjs`：
    - 讀取環境變數：`SUPABASE_URL`（或 `.env` 內的 `VITE_SUPABASE_URL`）、`SUPABASE_SERVICE_ROLE_KEY`、`CHROME_CDP_URL`（預設 `http://127.0.0.1:9222`）、`CHROME_PROFILE_NAME`（預設 `Login`）。
    - 每 30 秒 upsert 心跳至 `alt_grokbot_workers`（`status: 'online'`），程式結束（`SIGINT`/`SIGTERM`）時標記 `offline`。
    - 每 2.5 秒認領 `alt_grokbot_tasks` 中 `status = 'pending'` 且 `kind = 'fill_alt'` 的任務（樂觀鎖 update `status = 'running', claimed_at = now()`）。
    - 透過 Chrome DevTools Protocol（原生 WebSocket 或檢測已開的 `CHROME_CDP_URL/json`）連接本機 Chrome `"Login"` Profile，開啟 `payload.admin_url` **一次**，依 `payload.items` 執行對應平台的輕量 DOM 填入腳本（包含 WordPress Media/Editor、Shopify Admin、Framer Editor 基礎適配，寫入前驗 `before_alt` 防衝突），最後回寫 `alt_grokbot_tasks`（`status`、`result`、`completed_at`）與逐張更新 `alt_suggestions.sync_status`！
  - `scripts/grokbot-bridge/README.md`：簡明 5 行本機啟動說明（如何以 `--remote-debugging-port=9222 --profile-directory="Login"` 啟動 Chrome 並執行 `npm run grokbot:bridge`）。

### 待辦 3：Phase 6 — 全套型別檢查、打包與自動化契約測試（禁止產生 Bug）
1. 在 `scripts/run-alt-pilot-test.ts` 與 `scripts/run-alt-pilot-contract-test.ts`（或新增 `scripts/run-alt-grokbot-test.ts` 並在 `package.json` 註冊）補齊以下測試：
   - **站點切換 URL 更新測試**：`hostOf` 處理無 scheme 網域、`resolveUrlOnSiteChange` 無條件切到新站、`runMatchesSiteRecord` 攔截跨站髒紀錄。
   - **外部 SEO 關鍵詞快取與聚類測試**：`deriveImageSeedQueries` 將 6 張圖聚成 ≤3 Seed、`runGrokbotSeoBatch` 裝飾圖 0-Token 旁路、快取命中 0 搜尋、快取未命中呼叫 Mock Google Suggest + 寫入快取、批次單次呼叫 Mock GrokBot 回傳 JSON 並通過 `evaluateAlt`。
   - **品質規則重疊詞測試**：外部詞庫含「辦公室設計」與「香港辦公室設計」不誤判為 `keyword_stuffing`，但 3 個真正不同詞仍判為 `keyword_stuffing`。
   - **`resolveGrokbotFillRoute` 路由測試**：覆蓋 Framer OAuth、Shopify OAuth、Chrome Bridge 在線、離線 OAuth 引導、非 API 降級 5 種路徑。
2. 必須全部跑過且 exit code = 0：
   ```powershell
   npm.cmd run build
   node scripts/typecheck-alt-edge.mjs
   node scripts/run-alt-pilot-test.ts
   node scripts/run-alt-pilot-contract-test.ts
   node scripts/run-alt-fill-target-test.ts
   ```
   （若有新增 `scripts/run-alt-grokbot-test.ts`，一併執行通過。）
3. 最後提醒使用者：
   - 套用資料庫 migration（`supabase/migrations/20261208143000_alt_grokbot.sql`）。
   - 部署更新的 Edge Functions（`alt-pilot` 與 `shopify-oauth`）。
   - **不要執行 `git push`**，除非使用者明確要求。
