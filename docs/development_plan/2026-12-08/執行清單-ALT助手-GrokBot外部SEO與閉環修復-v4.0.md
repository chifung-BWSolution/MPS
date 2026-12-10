# ALT 助手（ALT Pilot）× GrokBot 外部 SEO 與閉環修復執行清單（v4.0）

> **文件路徑**：`d:\Project\MPS\docs\development_plan\2026-12-08\執行清單-ALT助手-GrokBot外部SEO與閉環修復-v4.0.md`  
> **對應計劃書**：`d:\Project\MPS\docs\development_plan\2026-12-08\計劃書-ALT助手-GrokBot外部SEO與閉環修復-v4.0.md`  
> **倉庫規則提醒（`AGENTS.md`）**：
> - 禁止開啟瀏覽器或執行 GUI 測試（全數以 CLI、單元測試、契約測試與型別檢查驗收）。
> - 禁止自動執行 `git push`，除非使用者在對話中明確要求。

---

## Phase 1 · 清理線上髒快取與修復跨站 `keyword` 殘留 Bug
- [ ] **1.1 清理線上假快取**：執行 SQL 清除 `public.alt_keyword_research_cache` 中 `normalized_seed = 'seed'` 或無真實來源的髒資料
- [ ] **1.2 修復貼 URL 切站 `keyword` 殘留**（`d:\Project\MPS\src\components\tools-center\alt-pilot\AltPilotPage.tsx`）：
  - [ ] 新增 `keywordSiteIdRef` 追蹤目前 `keyword` 所屬站點；`siteId` 變更時自動載入新站點預設關鍵詞，不再保留舊站非空 `keyword`
  - [ ] `analyzeUrl` 偵測到貼入 URL 屬於另一個 `matchedSite`（`matchedSite.id !== siteId`）時，立即清空舊 `keyword` 並不將舊站關鍵詞送進 `analyze` API
- [ ] **1.3 單元測試**：驗證從站點 A 貼上站點 B 的網址分析時，不會將站點 A 的英文／舊關鍵詞帶入站點 B

---

## Phase 2 · 重構 GrokBot 真實外部 SEO 引擎（先看圖識詞 → 真實抓 Google「其他人也在搜／類似圖片」）
- [ ] **2.1 新增真實外部關鍵詞採集模組**（`d:\Project\MPS\supabase\functions\alt-pilot\googleRelatedSearch.ts`）：
  - [ ] 實作 `parseGoogleSerpRelatedHtml(html, seed)`：解析 Google 香港搜尋頁（`hl=zh-HK&gl=hk`）中的「**其他人也搜尋了以下項目 / 相關搜尋 / People also search for**」區塊詞條
  - [ ] 實作 `parseGoogleImagesRelatedHtml(html, seed)`：解析 Google 圖片搜尋頁（`udm=2`）頂部**類似圖片細分標籤（Chips）**與同類圖片高頻主題短詞
  - [ ] 實作 `fetchRealGoogleRelatedKeywords({ seed, lang, region })` 多通道採集器：
    1. `SERPER_API_KEY`（若已設）→ 原生 `relatedSearches` + `images`
    2. `BROWSERLESS_TOKEN`（線上已設，`https://production-sfo.browserless.io/content`）→ 平行抓 Google SERP + Google Images (`udm=2`) 並以本地解析器抽詞（0 LLM Token；遇 429/驗證碼立即放棄不硬闖，無縫切下一通道）
    3. `XAI_API_KEY` 新版 `https://api.x.ai/v1/responses` + `tools: [{ type: 'web_search' }]` 真實連網搜尋備援（嚴格檢查回應包含 `web_search_call` 才採信）
    4. 短詞（2–6 字）`suggestqueries.google.com` 補充真實長尾搜尋建議
- [ ] **2.2 新增 Step 1 看圖抽短種子詞**（`d:\Project\MPS\src\lib\altPrompt.ts` + `d:\Project\MPS\supabase\functions\alt-pilot\providers.ts`）：
  - [ ] 實作 `buildGrokbotVisualSeedPrompt`（Prompt A-1）與 `parseGrokbotVisualSeedJson`：批次看圖（`detail: 'low'`，`max_tokens: 350`）輸出每張圖的具體畫面描述 `visual` 與去品牌 **2–6 字短搜尋詞 `seed`**（同批最多收斂為 3 個 Seed）
  - [ ] 實作 `extractGrokbotVisualSeeds`（`providers.ts`）：支援圖片 URL 被擋時自動轉 inline base64 data URL 重試
- [ ] **2.3 重構三段式流水線與防假詞鐵律**（`d:\Project\MPS\supabase\functions\alt-pilot\grokbotSeo.ts`）：
  - [ ] 串接 Step 0（裝飾圖 0-Token 旁路）→ Step 1（GrokBot 看圖抽 2–6 字短 Seed）→ Step 2（查 14 天快取 / 呼叫 `fetchRealGoogleRelatedKeywords` 並寫入快取）→ Step 3（Prompt A-2 批次合成建議 ALT + `evaluateAlt` 校驗）
  - [ ] 移除 Prompt A-2 的 `discovered_keywords` 離線造詞欄位；**只有真實外部通道抓回的關鍵詞才可寫入 `alt_keyword_research_cache` 與標記為外部熱搜詞**
  - [ ] 在 `AltKeywordCandidate.reason` 精確標示來源（例如 `Google 其他人也在搜（圖片主題：企業酒會）`、`Google 類似圖片熱搜（圖片主題：香檳祝酒）`）

---

## Phase 3 · 前端「全部生成」、按鈕防鎖死與主表格外部熱搜詞直顯
- [ ] **3.1 新增「全部生成」與拆分按鈕狀態**（`d:\Project\MPS\src\components\tools-center\alt-pilot\AltImageTable.tsx`、`AltPilotPage.tsx`）：
  - [ ] 新增 **「全部生成（N）」** 按鈕：一鍵對當前頁面全部尚未生成（或失敗）的可處理圖片執行 GrokBot 生成（若該頁尚有未載入分頁圖片 `coverage.hasMore`，自動先載入完整清單再批次生成）
  - [ ] 嚴格拆分 `selectedToGenerateRows` 與 `selectedApprovableRows`（必須已有 `suggested_alt` 或 `decorative=true` 且無 hard issue）：修復未生成前「填入選取」誤亮、以及生成完後被清空勾選鎖死的問題
  - [ ] `generateImages` 完成後，自動將 `selected` 更新為本次剛生成成功且可批准的圖片集合，支援「生成完 → 直接點一次『GrokBot 填入選取』」流暢二連擊
- [ ] **3.2 主表格直接顯示「其他人也在搜」關鍵詞藥丸**（`d:\Project\MPS\src\components\tools-center\alt-pilot\AltSuggestionRow.tsx`）：
  - [ ] 在每列「建議 ALT」輸入框下方直接渲染該圖匹配到的外部熱搜詞標籤（最多顯示 3–4 個，`✓` 標示已融入建議 ALT 的詞，點擊未採用詞可一鍵融入，點擊 `+N` 開啟詳情抽屜看完整清單）

---

## Phase 4 · OAuth 按鈕防呆與 Tier 2 本機 Chrome `"Login"` Bridge 閉環補完
- [ ] **4.1 Shopify OAuth 未配置防呆**（`AltPilotHeader.tsx`、`AltFillHandoffDialog.tsx`、`AltSyncPanel.tsx`）：
  - [ ] 僅當 `grokbotStatus.shopify_oauth_configured === true` 時才顯示「複製 Shopify OAuth」按鈕；未設 `SHOPIFY_CLIENT_ID` 時改顯示明確的憑證狀態／Bridge 引導，杜絕點擊彈 503 錯誤
- [ ] **4.2 前端自動輪詢 `queued` 填入任務**（`AltPilotPage.tsx`、`AltSyncPanel.tsx`）：
  - [ ] `runGrokbotFillIds` 收到 `status === 'queued'` 與 `task_id` 後，自動背景每 3 秒呼叫 `fetchGrokbotTask(task_id)` 追蹤進度，完成時自動 `refreshRun(run.id)` 並彈 Toast
  - [ ] `AltSyncPanel.tsx` 新增顯示最近一筆 `alt_grokbot_tasks` 佇列執行狀態、逐項結果與失敗重試按鈕
- [ ] **4.3 強化本機 Bridge 真實後台填入互動**（`d:\Project\MPS\scripts\grokbot-bridge\index.mjs`）：
  - [ ] 新增 Shopify Admin（Files / Product Media）與 WordPress Media 彈窗互動適配：自動依檔名點擊圖片縮圖 → 等待詳情抽屜／Modal 的 ALT 輸入框出現 → 驗 `before_alt` 防衝突 → 寫入 `after_alt` → 自動點擊 Save 並確認儲存成功

---

## Phase 5 · 全套測試、部署與驗收
- [ ] **5.1 補齊自動化測試**（`d:\Project\MPS\scripts\run-alt-grokbot-test.ts`）：
  - [ ] 測試 `parseGoogleSerpRelatedHtml` 能從真實結構 HTML 抽出「其他人也搜尋了以下項目」詞條
  - [ ] 測試 `parseGoogleImagesRelatedHtml` 能抽出 Google 圖片搜尋 `udm=2` 類似圖片標籤詞
  - [ ] 測試當所有外部通道皆無結果時，**絕不把模型自造詞寫入 `alt_keyword_research_cache`**
  - [ ] 測試貼跨站 URL 時舊站 `keyword` 不會殘留污染新站分析
  - [ ] 測試表格「全部生成」與「GrokBot 填入選取」的按鈕啟用／勾選保留狀態機
- [ ] **5.2 執行全套本地驗證（必須全數 Exit Code 0）**：
  - [ ] `npm.cmd run build`
  - [ ] `node scripts/typecheck-alt-edge.mjs`
  - [ ] `node scripts/run-alt-grokbot-test.ts`
  - [ ] `node scripts/run-alt-pilot-test.ts`
  - [ ] `node scripts/run-alt-pilot-contract-test.ts`
  - [ ] `node scripts/run-alt-fill-target-test.ts`
- [ ] **5.3 部署更新後的 Supabase Edge Function**：
  - [ ] `npx.cmd supabase functions deploy alt-pilot --no-verify-jwt`
  - [ ] 線上實測驗證 `alt_keyword_research_cache` 寫入的為真實圖片短種子詞（如 `企業酒會策劃`）與真實 Google「其他人也在搜」詞條，且主表格直接可見外部熱搜詞標籤
