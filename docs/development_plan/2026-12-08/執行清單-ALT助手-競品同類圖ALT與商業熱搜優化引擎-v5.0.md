# ALT 助手 × GrokBot「同類圖片競品 ALT 對標 × 商業熱搜優化引擎」執行清單（v5.0）

> **文件完整路徑**：`d:\Project\MPS\docs\development_plan\2026-12-08\執行清單-ALT助手-競品同類圖ALT與商業熱搜優化引擎-v5.0.md`  
> **對應設計書**：`d:\Project\MPS\docs\development_plan\2026-12-08\設計書-ALT助手-競品同類圖ALT與商業熱搜優化引擎-v5.0.md`  
> **倉庫規則（`AGENTS.md`）**：
> - 禁止開啟瀏覽器或執行 GUI 測試（全數使用 CLI、單元測試、契約測試與線上 Edge Function 實測驗收）。
> - 禁止自動執行 `git push`，除非使用者在對話中明確要求。

---

## Phase 1 · 清理低質快取與實作「商業意圖過濾器」（杜絕 `dcard / ptt / 缺點 / 英文` 垃圾詞）
- [ ] **1.1 清理線上低質快取**：清除 `public.alt_keyword_research_cache` 中含有論壇／負面／字典查詢噪音（如 `開放式辦公室` 舊快取中的 `dcard`、`ptt`、`缺點`、`英文`、`風水`）的舊紀錄
- [ ] **1.2 實作 `filterCommercialSeoTerms` 與行業修飾詞產生器**（`d:\Project\MPS\src\lib\altPrompt.ts`）：
  - [ ] 建立噪音黑名單正規表達式（剔除 `ptt`、`dcard`、`lihkg`、`連登`、`知乎`、`小紅書`、`百度`、`維基`、`缺點`、`後悔`、`黑店`、`英文`、`意思`、`拼音`、`風水`、`免費下載`、`wallpaper`、`meme` 等無商業轉化詞）
  - [ ] 建立香港商業意圖加權評分器（命中 `香港`、`訂造`、`訂製`、`設計`、`工程`、`寫字樓`、`辦公室`、`方案`、`統籌`、`場地`、`安裝`、`尺寸`、`報價`、`推薦` 等商業詞優先排序）
  - [ ] 實作 `buildCommercialSuggestQueries(seed, page)`：對核心短詞自動展開 3–4 組高意圖查詢（如 `seed`、`seed 香港`、`訂造 seed`、`seed 設計`），確保 Suggest 通道 100% 產出買家搜尋詞而非論壇八卦詞

---

## Phase 2 · 實作「同類圖片別人怎麼寫 ALT」採集與修復連網搜尋超時
- [ ] **2.1 新增同類圖片競品 ALT 與分類標籤採集**（`d:\Project\MPS\supabase\functions\alt-pilot\googleRelatedSearch.ts`）：
  - [ ] 實作 `parseBingImagesSimilarHtml(html, seed)`：解析 Bing 香港圖片搜尋（`mkt=zh-HK`）中 `a.iusc` `m="{...}"` 內的同類圖片標題／ALT（`t`）、來源網址（`purl`），以及頂部類似圖片細分搜尋 Chips
  - [ ] 實作 `sampleCompetitorPageAlts(urls, selfHost, fetchFn)`：對前 2–3 個非自身網域、非圖庫（排除 pinterest/istock/shutterstock/freepik）的同行公開頁面，以輕量 `fetch`（3.5s timeout，限讀前 180KB，0 LLM Token）提取真實 `<img alt="...">`（過濾空白、純檔名、純 logo/icon，保留 8–80 字高品質同行 ALT 範本）
  - [ ] 整合商業修飾詞 Suggest 矩陣 + Serper（若配 Key）+ Browserless（Google/Bing 雙路容錯）
- [ ] **2.2 修復 xAI `/v1/responses` `web_search` 8 秒超時與批次合併查詢**（`d:\Project\MPS\supabase\functions\alt-pilot\providers.ts`）：
  - [ ] 將 `searchViaXaiResponsesOnce` 的 timeout 由 `8_000ms` 提升至 `22_000ms`
  - [ ] 支援單次請求合併查詢同批 1–3 個 `seeds` 在香港同行網站的同類圖片常用 ALT 詞彙與買家相關搜尋詞（仍強制驗證 `web_search_call` 存在才採信）
- [ ] **2.3 全部外部詞統一過 `filterCommercialSeoTerms` 後再寫入 14 天快取**（`grokbotSeo.ts`）：
  - [ ] 在 `alt_keyword_research_cache.related_keywords` 一併保存清洗後的商業熱搜詞與抽樣到的 `competitor_alts` 範本

---

## Phase 3 · 升級「反圖片翻譯」雙段式 Prompt 與鬆綁 `altQuality.ts` 反 SEO 規則
- [ ] **3.1 升級商業視覺定位與對標合成 Prompt**（`d:\Project\MPS\src\lib\altPrompt.ts`）：
  - [ ] 將 Prompt A-1 升級為 **Prompt V5-1（商業視覺定位）**：結合頁面標題／H1 輸出 `entity`（商業產品／空間定位）、`selling_point`（材質／工藝／規格賣點，忽略路人衣著與冷氣機等背景雜物）、`seed`（2–5 字核心商業短詞）
  - [ ] 將 Prompt A-2 升級為 **Prompt V5-2（競品 ALT 對標 × 熱搜詞合成）**：傳入 `competitor_alts` + 淨化後 `related_keywords`，強制輸出 `primary_keyword`（核心優化主詞）、`picked_keywords`（聯想熱搜詞）與自然融合商業賣點的 `alt`（明確禁止路人外貌／無關背景直譯）
- [ ] **3.2 修正 `altQuality.ts` 對商業優化詞的誤判**（`d:\Project\MPS\src\lib\altQuality.ts`）：
  - [ ] 修正 `off_candidate_keyword`：允許與頁面主題同領域的商業詞與 `primary_keyword` 通過，不再因前 8 段未逐字出現而觸發 Hard Block
  - [ ] 擴充 `VISUAL_DETAIL` 正規詞表：納入商業空間、傢俬材質、工程工藝與活動場景詞彙（如 `隔音`、`緩衝`、`趟門`、`屏風`、`工作位`、`會議`、`洽談`、`茶水間`、`實木`、`木紋`、`酒會`、`晚宴` 等）

---

## Phase 4 · 前端直觀展示「核心優化詞」與「同行類似圖片 ALT 參考」
- [ ] **4.1 主表格單列優化詞可視化**（`d:\Project\MPS\src\components\tools-center\alt-pilot\AltSuggestionRow.tsx`）：
  - [ ] 在建議 ALT 輸入框下方醒目區分顯示 `🎯 主優化詞` 與 `🔍 同類圖熱搜詞` 標籤（點擊備選熱搜詞可一鍵切換／融入）
- [ ] **4.2 詳情抽屜展示同行 ALT 範本**（`d:\Project\MPS\src\components\tools-center\alt-pilot\AltDetailDrawer.tsx`）：
  - [ ] 新增「同類圖片 · 同行網站 ALT 參考」區塊，列出外部抽樣到的真實同行 ALT 寫法，方便營運對照驗收 SEO 品質

---

## Phase 5 · 自動化測試、部署與真實頁面品質驗收
- [ ] **5.1 新增並通過 v5.0 專項測試**（`d:\Project\MPS\scripts\run-alt-grokbot-test.ts`）：
  - [ ] `filterCommercialSeoTerms` 測試：輸入 `["開放式辦公室缺點", "開放式辦公室dcard", "開放式辦公室 ptt", "開放式辦公室 英文", "開放式辦公室設計香港", "訂造開放式辦公桌"]`，斷言前 4 個垃圾詞 100% 被剔除、後 2 個商業詞保留並排最前
  - [ ] `parseBingImagesSimilarHtml` 與 `sampleCompetitorPageAlts` 測試：能從真實結構 HTML 抽出同類圖片標題／ALT 與同行頁面 `<img alt>`，並排除自身網域與空白／亂碼 ALT
  - [ ] `altQuality.ts` 回歸測試：驗證商業優化 ALT（如 `寫字樓休閒洽談區實木長桌與辦公室茶水間傢俬訂造方案`、`辦公室隔音電話亭訂造・開放式寫字樓私密會議靜音艙`）評分為 `low` 風險、零 Hard Issue
- [ ] **5.2 全套編譯與契約測試（全數 Exit Code 0）**：
  - [ ] `npm.cmd run build`
  - [ ] `node scripts/typecheck-alt-edge.mjs`
  - [ ] `node scripts/run-alt-grokbot-test.ts`
  - [ ] `node scripts/run-alt-pilot-test.ts`
  - [ ] `node scripts/run-alt-pilot-contract-test.ts`
  - [ ] `node scripts/run-alt-fill-target-test.ts`
- [ ] **5.3 部署線上 Edge Function 並以真實頁面驗收 ALT 品質**：
  - [ ] 執行 `npx.cmd supabase functions deploy alt-pilot --no-verify-jwt`
  - [ ] 以 `bwdesign-office.com/office-furniture/custom-office-furniture` 重新驗證：確認不再出現「池空」「飯廳一角」「黑西裝女職員」等直譯句，每張非裝飾圖皆產出真實商業優化關鍵詞與可排名的建議 ALT
