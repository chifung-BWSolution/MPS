# ALT 助手（ALT Pilot）× GrokBot 外部 SEO（「其他人也在搜」／類似圖片）與閉環修復計劃書（v4.0）

> **文件路徑**：`d:\Project\MPS\docs\development_plan\2026-12-08\計劃書-ALT助手-GrokBot外部SEO與閉環修復-v4.0.md`  
> **配套執行清單**：`d:\Project\MPS\docs\development_plan\2026-12-08\執行清單-ALT助手-GrokBot外部SEO與閉環修復-v4.0.md`  
> **建立日期**：2026-12-08  
> **基準版本**：線上已部署 `alt-pilot` v44（對應本地 Commit `c8023ba`）與 `origin/main`（Commit `e6b0037`）

---

## 一、線上現況審計結論（為什麼實測沒有抓到真實「其他人也在搜」？）

經直接查核線上程式碼與 Supabase 實測資料（Run `d8cf7ae8-483f-4e72-8595-203018fa214c`，`https://www.bwevent360.com/`），確認 v3 雖然完成了資料表與基礎骨架，但在最核心的外部 SEO 採集與前端閉環存在 **4 個核心斷裂** 與 **6 項遺漏／Bug**：

### 1.1 外部「其他人也在搜（類似圖片）」失效的 4 個根因
1. **順序顛倒（未先看圖抽詞）**：
   - 需求規定「**先調用 GrokBot 分析當前圖片的關鍵詞**，再去 Google 搜索類似圖片的『其他人也在搜』」。
   - 現有 `grokbotSeo.ts` 在看圖前就用 `deriveImageSeedQueries` 拿頁面預設 `primaryKeyword`（實測中還因跨站殘留 Bug 帶入英文 `"b2b hosted event services"`）硬拼區塊長標題。遇到 Framer 雜湊檔名（如 `elnkxU379eBQ5lsVcRAqdfMtSM`）完全不知道畫面主體，無法搜出類似圖片關鍵詞。
2. **搜錯接口（前綴補全 ≠「其他人也搜尋了以下項目」）**：
   - 現有 Layer 3 僅呼叫 `suggestqueries.google.com`（搜尋框打字前綴補全，傳入長標題時 99% 回傳空陣列 `[]`）以及未配置 Key 的 `Serper`（永遠回傳 `[]`），根本沒有抓取 Google 搜尋結果頁的 **「其他人也搜尋了以下項目（People Also Searched For / Related Searches）」**，也沒有抓 Google 圖片搜尋（`udm=2`）類似圖片的延伸主題標籤。實測該層回傳 **0 個詞**。
3. **連網搜尋被砍後退化成「離線瞎編」並污染快取**：
   - Commit `c8023ba` 停用了 xAI `/v1/chat/completions` 已下線的 `search_parameters`，卻未改接真實 Google SERP 抽取或 xAI `/v1/responses` 的 `web_search` 工具。
   - 離線 Grok 收到 `need_search: true` 後憑空捏造 6 個詞，並照抄 Schema 範例鍵名 `"seed"`，導致線上 `alt_keyword_research_cache` 寫入 `seed_query: "seed"` 的假快取，詳情頁顯示 `Google 其他人也在搜（種子詞：seed）`。
4. **主表格不可見**：
   - 主列表 `AltImageTable` 的「建議 ALT」欄完全看不到外部關鍵詞，必須逐張點開抽屜往下滑才能檢查。

### 1.2 盤點出的 6 項功能遺漏與交互 Bug
1. **貼網址切站時 `keyword` 跨站殘留**：`AltPilotPage.tsx` 直接貼另一站 URL 自動切換 `siteId` 時未清空舊 `keyword`，且 `useEffect([siteId])` 寫了 `if (previous) return previous`，導致分析辦公傢俬站時帶入活動站的英文關鍵詞。
2. **缺少單頁「全部生成」一鍵按鈕**：單頁分析預設只勾選前 20 張，僅有「生成 ALT（選取數）」，缺少需求明確要求的「**全部生成**」按鈕。
3. **「GrokBot 填入選取」與「生成 ALT」按鈕狀態錯亂／鎖死**：
   - `AltImageTable.tsx` 把「未生成空列」與「已生成待審列」混為 `generatableSelected`，導致未生成前「填入選取」就亮起；而生成完成後 `generateImages` 執行 `setSelected(new Set())` 清空勾選，反而讓「GrokBot 填入選取 (0)」立刻鎖死無法點擊。
4. **未設 `SHOPIFY_CLIENT_ID` 時頁首按鈕直接報 503**：`AltPilotHeader.tsx` 未檢查 `grokbotStatus.shopify_oauth_configured` 就顯示「複製 Shopify OAuth」，點擊直接報錯。
5. **Tier 2 本機 Chrome `"Login"` Bridge 缺少前端輪詢與彈窗式後台適配**：
   - 任務排入 `alt_grokbot_tasks`（`queued`）後前端未呼叫 `fetchGrokbotTask` 追蹤完成狀態，`AltSyncPanel.tsx` 也未展示佇列任務紀錄與重試按鈕；
   - `scripts/grokbot-bridge/index.mjs` 僅掃描當前靜態 DOM `<input>`，未支援 Shopify Media / Framer 需點擊圖片開啟詳情抽屜再填寫並點 Save 的真實後台互動。
6. **Git 遠端差 1 個 Commit**：本地 `main` 的 `c8023ba` 已部署線上 Edge Function，但尚未同步（仍遵守不自動 `git push` 原則，由使用者確認後再決定是否推送）。

---

## 二、第一性原理根治架構：真正的「先看圖識詞 → 真實抓 Google 其他人也在搜＆類似圖片 → 合成建議 ALT」

在**不暴增耗時與 Token**的前提下，將 `grokbotSeo.ts` 重構為 **真實三段式輕量閉環**（4–6 張圖為一個批次）：

```mermaid
flowchart TD
    A["點擊「生成 ALT」或「全部生成」"] --> B["Step 0: 裝飾圖 0-Token 旁路\n(decorative=true 直接回 alt='')"]
    B --> C["Step 1: GrokBot 快速看圖抽種子詞 (1 次極短批次 Vision)\n看真實圖片 detail='low' + 局部標題\n每張圖輸出畫面主體 + 去品牌 2-6 字短搜尋詞\n同批收斂為 1-3 個真實圖片主題 Seed"]
    C --> D{"Step 2: 查 Supabase 14 天快取\nalt_keyword_research_cache\n(僅存真實外部搜回結果)"}
    D -- "命中真實快取\n(0ms / 0 Token)" --> F["Step 3: GrokBot 批次合成建議 ALT (方案 A)\n融入 1-2 個真實『其他人也在搜 / 類似圖片』熱搜詞\n嚴禁離線瞎編 discovered_keywords"]
    D -- "未命中" --> E["Step 2b: 多通道真實 Google 外部詞採集 (平行執行，限時 8s)\n① Browserless / Serper 抓 Google HK 搜尋頁『其他人也搜尋了以下項目』\n② 抓 Google 圖片搜尋 (udm=2) 類似圖片頂部細分主題 Chips\n③ xAI /v1/responses 原生 web_search 工具真實連網備援\n④ 短詞 (2-6 字) Google Suggest 補充真實香港長尾詞"]
    E --> E2["僅將『有真實外部來源』的詞寫入 14 天快取\n(標註精確來源：google_pasf / google_images / google_suggest / xai_web_search)"]
    E2 --> F
    F --> G["通過 evaluateAlt 品質校驗\n回填 suggested_alt + 主表格直接顯示『其他人也在搜』熱搜詞標籤"]
```

### 2.1 為什麼這次能 100% 找到真實「其他人也在搜」且依然極度省 Token？
1. **Step 1 先看圖抽「2–6 字真人短搜尋詞」（解決搜不到與亂碼檔名）**：
   - 一次批次把 4–6 張圖（`detail: 'low'`，每張僅約 85–256 視覺 tokens）交給 GrokBot，`max_tokens: 350`，只做一件事：**辨識畫面具體內容 + 給出香港用戶在 Google 搜這類圖片時會打的 2–6 字短詞**（例如看到維港舉杯圖 → 輸出 `"企業酒會策劃"`、`"香檳祝酒儀式"`；看到訂製辦公桌 → 輸出 `"訂造寫字樓傢俬"`）。
   - 強制過濾公司品牌詞（如 `BW Design`、`BW Event 360`）與英文殘留詞，並把同批相似圖合併為 **最多 3 個短 Seed**。
2. **Step 2 0-LLM-Token 真實抓取 Google「其他人也搜尋了以下項目」與「類似圖片延伸詞」**：
   - **主通道（已就緒，零額外費用）**：利用專案已配置的 **`BROWSERLESS_TOKEN`**（`https://production-sfo.browserless.io/content`，與 `hotspot-radar` 相同端點）或選配的 `SERPER_API_KEY`，直接請求：
     - Google 香港網頁搜尋：`https://www.google.com.hk/search?q=<seed>&hl=zh-HK&gl=hk` → 本地 HTML 解析器精準抽取 **「其他人也搜尋了以下項目 / 相關搜尋 / People also search for」** 區塊詞條（不把 HTML 餵給 LLM，**0 LLM Token**！）。
     - Google 香港圖片搜尋：`https://www.google.com.hk/search?q=<seed>&udm=2&hl=zh-HK&gl=hk` → 本地解析器抽取 Google Images 頂部 **類似圖片細分標籤（Related Image Chips）** 與前排同類圖片高頻主題詞（**0 LLM Token**！）。
   - **真實連網備援通道（防 Google 偶發限流）**：當 Browserless 遇 429/驗證碼（絕不破解驗證碼，立即放棄切換）或詞數不足 3 個時，呼叫 **xAI 新版 `https://api.x.ai/v1/responses`** 並掛載官方 `tools: [{ type: "web_search" }]`，由 GrokBot 真實連網搜尋該短詞的相關搜尋詞，且**必須驗明回應內含 `web_search_call` 紀錄**才採信。
   - **短詞 Autocomplete 補充**：對 2–6 字短 Seed 呼叫 `suggestqueries.google.com`（短詞命中率 >90%），作為長尾詞補充。
   - **鐵律**：徹底刪除離線 Prompt 裡的 `discovered_keywords` 欄位，**模型離線自造詞永遠不得混入外部關鍵詞池或寫入快取表**。

---

### 2.2 更新後的 GrokBot 兩段式精簡 Prompt

#### Prompt A-1：Step 1 批次看圖抽「畫面主體 + Google 搜尋短種子詞」（極輕量，約 250 tokens）
```text
你是香港 SEO 視覺分析師（GrokBot）。請依序觀察提供的圖片與局部上下文，為每張圖抽出「畫面具體描述」與「香港用戶在 Google 找類似圖片時會輸入的 1 個核心短搜尋詞（2–6 個中文字，若為英文頁則 2–4 個英文詞）」。

規則：
1. 搜尋詞必須去品牌名（不可含公司名/網址）、不可超過 6 個中文字、必須具體對應畫面（例如：「企業酒會佈置」「寫字樓會議室設計」「訂造辦公桌」）。
2. 同批畫面主題相近的圖片請共用同一個 seed，整批最多不超過 3 個不同 seed。
3. 只輸出單一壓縮 JSON，不要 Markdown 圍欄或解釋：
{"items":[{"image_key":"","visual":"<=22字畫面具體物件與場景","seed":"2-6字短搜尋詞","decorative":false}]}
```

#### Prompt A-2：Step 3 結合真實 Google「其他人也在搜／類似圖片」詞池合成建議 ALT（方案 A）
```text
你是資深 SEO 與無障礙（WCAG）圖片 ALT 編輯（GrokBot）。
任務：將每張圖已辨識的「畫面具體描述（visual）」與下方真實從 Google「其他人也搜尋了以下項目／類似圖片」抓回的外部關鍵詞池自然結合，生成建議 ALT。

嚴格規則：
1. 語言與長度：{{lang_rule}}（繁體中文 20–55 字，硬上限 125 字元）。
2. 方案 A（自然融入真實外部詞）：每張圖從對應 seed 的外部關鍵詞池中，挑選 1–2 個最貼合畫面的真實熱搜詞，自然寫入具體畫面描述句中；picked_keywords 只能填下方外部關鍵詞池實際存在的詞（若池中無合適詞則填 []，嚴禁自行編造外部詞）。
3. 格式禁令：禁止關鍵詞堆砌或逗號詞串；不可用「圖片／照片／圖像／相片／image／photo」開頭；不可含 emoji、引號或句末句號；不可與同頁已有 ALT 重複。
4. 只輸出單一壓縮 JSON：
{"items":[{"image_key":"","picked_keywords":["池中真實詞1"],"alt":"","short_alt":"","alternatives":["備選1"],"decorative":false,"confidence":0.9,"rationale":"<=25字說明融入哪個Google熱搜詞與畫面細節"}]}
```

---

## 三、6 項遺漏功能與交互 Bug 的完整修復設計

### 3.1 修復貼網址自動切站時的 `keyword` 跨站殘留（問題 1 徹底收口）
- **[AltPilotPage.tsx](file:///d:/Project/MPS/src/components/tools-center/alt-pilot/AltPilotPage.tsx)**：
  1. 用 `keywordSiteIdRef` 記錄目前 `keyword` 所屬的 `siteId`；當 `useEffect([siteId])` 發現 `siteId` 切換時，**無條件用新站點的預設關鍵詞覆蓋舊站關鍵詞**（不再因為 `if (previous) return previous` 而卡在舊站英文詞）。
  2. 在 `analyzeUrl` 內，當 `matchedSite && matchedSite.id !== siteId`（貼入另一站網址觸發自動切站）時，**不傳入舊站的 `keyword`**（改傳 `undefined`，讓後端 `handleAnalyze` 自動依新站 `targetSiteId` 與該頁內容挑選正確關鍵詞）。

### 3.2 補齊「全部生成」按鈕 + 修復「填入選取」鎖死與狀態混算
- **[AltImageTable.tsx](file:///d:/Project/MPS/src/components/tools-center/alt-pilot/AltImageTable.tsx) & [AltPilotPage.tsx](file:///d:/Project/MPS/src/components/tools-center/alt-pilot/AltPilotPage.tsx)**：
  1. **精準拆開三組計數**：
     - `allUngeneratedRows`：整頁所有可處理但**尚未生成建議 ALT**（或 `status === 'failed'`）的圖片 → 供給新增的 **「全部生成（N）」** 按鈕（即使未勾選也能一鍵生成全頁；若 `coverage.hasMore` 還有未展開圖片，先自動載入其餘圖片再一併生成，或清楚標示本批全頁數量）。
     - `selectedToGenerateRows`：目前已勾選的圖片（若包含已生成待審圖，則支援批次重新生成；無勾選時按鈕禁用）。
     - `selectedApprovableRows`：目前已勾選、**已經有建議 ALT（或標記為裝飾圖）、尚未批准且無 hard issue** 的圖片 → 供給 **「GrokBot 填入選取（M）」** 按鈕（未生成前 `M = 0` 自動禁用，不會誤導點擊！）。
  2. **生成完自動保留／切換勾選**：
     - `generateImages` 完成後，**不再 `setSelected(new Set())` 清空勾選**！改為自動勾選本次剛生成成功、無 hard issue 的待批准圖片，讓使用者生成完畢後**直接點一下「GrokBot 填入選取（M）」即可無縫完成填入**！

### 3.3 主表格直接顯示 Google「其他人也在搜／類似圖片」熱搜詞標籤
- **[AltSuggestionRow.tsx](file:///d:/Project/MPS/src/components/tools-center/alt-pilot/AltSuggestionRow.tsx)**：
  - 在「建議 ALT」`<Textarea>` 下方直接展示最多 3–4 個該圖關聯的真實外部熱搜詞小標籤（例如 `🔍 其他人也在搜：✓ 企業酒會策劃 · 香檳祝酒香港 · 維港派對場地`，超過顯示 `+N` 點擊開抽屜）。
  - 已融入建議 ALT 的詞標示青色 `✓`；未融入的詞點擊可一鍵交由前端／微調替換，一眼就能驗收外部 SEO 效果。

### 3.4 修復未配置 `SHOPIFY_CLIENT_ID` 時的 OAuth 按鈕體驗
- **[AltPilotHeader.tsx](file:///d:/Project/MPS/src/components/tools-center/alt-pilot/AltPilotHeader.tsx) & [AltFillHandoffDialog.tsx](file:///d:/Project/MPS/src/components/tools-center/alt-pilot/AltFillHandoffDialog.tsx)**：
  - 僅在 `grokbotStatus.shopify_oauth_configured === true` 時顯示「複製 Shopify OAuth」按鈕；
  - 若尚未配置全域 Partner App 且該站未連通 `shopify_admin` 憑證，改顯示清晰的狀態提示（「Shopify 未綁定 API 憑證 · 可走本機 Chrome Bridge 填入或至站點設定填入 Token」），不再觸發 503 錯誤。

### 3.5 補完 Tier 2 本機 Chrome `"Login"` Bridge 前端輪詢、同步面板與真實後台互動
1. **前端任務輪詢（[AltPilotPage.tsx](file:///d:/Project/MPS/src/components/tools-center/alt-pilot/AltPilotPage.tsx)）**：
   - 當 `executeGrokbotFill` 回傳 `status === 'queued'` 且帶有 `task_id` 時，啟動背景輪詢（每 3 秒呼叫 `fetchGrokbotTask(task_id)`，上限 90 秒）：
     - 任務完成（`succeeded` / `partial` / `failed`）時自動呼叫 `refreshRun(run.id)` 更新每列的 `sync_status` 並彈出完成／失敗通知。
2. **底部同步面板整合佇列紀錄（[AltSyncPanel.tsx](file:///d:/Project/MPS/src/components/tools-center/alt-pilot/AltSyncPanel.tsx)）**：
   - 新增顯示當前 `run` 關聯的最新 GrokBot 填入任務狀態（雲端直填或本機 Chrome `"Login"` 佇列進度 `done/total`、失敗項目原因、以及一鍵「重新派發失敗項」與「驗證公開頁」）。
3. **強化本機 Bridge 後台適配（[scripts/grokbot-bridge/index.mjs](file:///d:/Project/MPS/scripts/grokbot-bridge/index.mjs)）**：
   - 除了靜態表單填入外，補齊 **互動式媒體詳情開啟流程**：
     - **Shopify Admin（Products / Content → Files）**：自動以檔名定位縮圖列 → 點擊開啟右側媒體預覽／編輯 ALT 抽屜 → 比對 `before_alt` → 填入 `after_alt` → 點擊 Save 並等待儲存完成。
     - **WordPress Media Library / Gutenberg**：支援點擊附件格開啟 Attachment Details Modal 填寫 `#attachment-details-alt-text` / `#attachment-details-two-column-alt-text`。

---

## 四、變更檔案清單總覽

| 層級 | 檔案完整路徑 | 預計變更內容 |
|---|---|---|
| 資料庫清理 | Supabase 線上 DB（SQL 清理） | 刪除 `public.alt_keyword_research_cache` 中 `normalized_seed = 'seed'` 的髒快取紀錄 |
| 外部 SEO 採集模組（新增） | `d:\Project\MPS\supabase\functions\alt-pilot\googleRelatedSearch.ts` | 封裝真實 Google「其他人也搜尋了以下項目」+ Google Images (`udm=2`) 類似圖片標籤 HTML 解析器（Browserless / Serper）+ xAI `/v1/responses` `web_search` 真實連網備援 + 短詞 Google Suggest |
| GrokBot SEO 引擎 | `d:\Project\MPS\supabase\functions\alt-pilot\grokbotSeo.ts` | 改為三段式閉環：Step 1 看圖抽 2–6 字短 Seed → Step 2 真實外部搜尋與快取 → Step 3 批次合成建議 ALT；禁止寫入無真實來源的模型腦補詞 |
| Provider 層 | `d:\Project\MPS\supabase\functions\alt-pilot\providers.ts` | 新增 `extractGrokbotVisualSeeds`（Step 1 極輕量看圖抽詞）與 `searchViaXaiResponsesWebSearch`（呼叫 `/v1/responses` `tools:[{type:"web_search"}]` 並驗證 `web_search_call`） |
| Prompt 與解析器 | `d:\Project\MPS\src\lib\altPrompt.ts`、`d:\Project\MPS\src\lib\altTypes.ts` | 新增 Prompt A-1 / A-2 組裝與解析器；區分精確外部詞來源標籤（Google 其他人也在搜／Google 類似圖片／Google 熱搜建議）；移除離線 `discovered_keywords` 後門 |
| 前端主頁與跨站修復 | `d:\Project\MPS\src\components\tools-center\alt-pilot\AltPilotPage.tsx` | 修復貼 URL 切站 `keyword` 殘留；新增 `handleGenerateAll`（全部生成）；生成完自動勾選可批准列；新增 `queued` 任務自動輪詢更新 |
| 前端表格與單列展示 | `d:\Project\MPS\src\components\tools-center\alt-pilot\AltImageTable.tsx`、`AltSuggestionRow.tsx` | 新增「全部生成（N）」按鈕；拆分未生成與待批准計數，修復「GrokBot 填入選取」鎖死；在每列建議 ALT 下方直接渲染「其他人也在搜」熱搜詞藥丸 |
| 前端頁首／交接／同步面板 | `d:\Project\MPS\src\components\tools-center\alt-pilot\AltPilotHeader.tsx`、`AltFillHandoffDialog.tsx`、`AltSyncPanel.tsx` | 修正未配置 `SHOPIFY_CLIENT_ID` 時的按鈕顯示；`AltSyncPanel` 展示 `alt_grokbot_tasks` 佇列進度與失敗重試 |
| 本機 Chrome Bridge | `d:\Project\MPS\scripts\grokbot-bridge\index.mjs` | 補齊 Shopify Admin Files/Products 與 WordPress 媒體彈窗點擊開啟 → 填 ALT → 點 Save 互動流程 |
| 自動化測試 | `d:\Project\MPS\scripts\run-alt-grokbot-test.ts` | 新增 Google SERP「其他人也搜尋了以下項目」與 Google Images `udm=2` HTML 解析測試、禁止腦補詞入快取測試、跨站貼 URL 關鍵詞重置測試、按鈕狀態拆分測試 |
