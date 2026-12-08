# 社媒自動營運 V3｜分階段執行清單（定稿 Checklist）

> 版本：v3.0（已依產品拍板鎖定範圍；目前不寫代碼）
> 日期：2026-12-08
> 配套設計書：`D:\Project\MPS\docs\social-autopilot-v3\01-assessment-and-design.md`
> 鎖定範圍：每組 L0–L2（不做 L3）｜暫不做社媒 API 代發｜保留「賬號分組」名稱、拆出「官網站點／社媒賬號」｜待審核整合進「內容排期」｜每日 09:00 & 15:00 HKT 窗口（72h 時效）｜新增 Sitemap 監控（不做 RSSHub／Apify）｜官網支援立即發佈｜繁體中文（香港）、每組 1–3 篇/日

---

## Phase 0｜現況清理與基礎修復（低風險、先做）

- [ ] **P0-01｜盤點線上站點與預算參數**
  - 檢查線上 `content_sites`、`content_social_groups`、`content_sources`、`cron.job`，確認各官網 adapter 與管理設定中的每日 AI 預算上限（USD）。
- [x] **P0-02｜修正過期文件矛盾**
  - 檔案：`D:\Project\MPS\docs\content-social-group-generation.md`
  - 動作：修正 §3 與 §7 關於「同站多組各自產文」的過期描述，對齊單一主文＋多分流架構。
- [x] **P0-03｜解除「沒有社媒賬號就不跑自動營運」的硬限制**
  - 檔案：`D:\Project\MPS\supabase\functions\content-social\index.ts`（`handleAutoTick` L3594–L3598）
  - 動作：改為檢查「是否有 active 主站或已啟用（L1/L2）的賬號分組」，讓只綁主站、不綁社媒賬號的分組也能正常產主文；並對齊 `AUTO_EVENT_WINDOW_DAYS` 與 72 小時時效規則。
- [x] **P0-04｜移除「沒命中標籤就退回全部 active 站」的離題兜底**
  - 檔案：`D:\Project\MPS\supabase\functions\_shared\contentSocialPipeline.ts`（`resolveTargetSites` L214–L257）
  - 動作：沒命中時回傳空陣列並寫入跳過原因，不再將離題熱點硬塞給全部主站。

---

## Phase 1｜來源層升級（RSS 管理 ＋ 競品／媒體網站 Sitemap 監控）

### 資料庫
- [x] **DB-101｜擴充 `content_sources` 結構**
  - 新增 migration：`D:\Project\MPS\supabase\migrations\<timestamp>_content_sources_v3.sql`
  - 動作：
    - 放寬 `kind` 約束至 `rss | sitemap | hotlist | manual`
    - 新增欄位：`scope_tags text[] NOT NULL DEFAULT '{}'`、`scope_group_ids uuid[] NOT NULL DEFAULT '{}'`、`config jsonb NOT NULL DEFAULT '{}'`、`created_by uuid`

### 後端（Edge Functions）
- [x] **BE-101｜`content-sources` 新增來源 CRUD 與「立即測試抓取」動作**
  - 檔案：`D:\Project\MPS\supabase\functions\content-sources\index.ts`
  - 動作：新增 `list_sources`、`upsert_source`、`delete_source`、`test_source`（含 SSRF 防護：阻擋內網／localhost／metadata IP、timeout 15 秒、回應大小上限）。
- [x] **BE-102｜實作競品／媒體網站 Sitemap 監控抓取器**
  - 檔案：`D:\Project\MPS\supabase\functions\content-sources\index.ts`
  - 動作：解析 `sitemap.xml` 與 `sitemapindex`，篩出 72 小時內新發 URL，擷取頁面 `title / meta description / og:title / og:description / published_time`，走既有去重與聚簇寫入 `content_hot_events`。
- [x] **BE-103｜升級 `heat` 計分加入多源佐證**
  - 檔案：`D:\Project\MPS\supabase\functions\content-sources\index.ts`、`D:\Project\MPS\src\lib\contentSocialCluster.ts`
  - 動作：同事件聚簇附加不同來源報導時同步提升佐證分數。

### 前端（UI）
- [x] **FE-101｜新增「來源設定」抽屜**
  - 入口：`D:\Project\MPS\src\components\tools-center\content\social\RadarView.tsx` 右上角按鈕
  - 功能：管理 RSS 與 Sitemap 來源、顯示健康狀態（最後抓取／收錄數／連續空抓／錯誤）、一鍵測試抓取、設定來源綁定標籤或賬號分組。

---

## Phase 2｜選題引擎核心（按賬號分組主題畫像擇優，先影子模式再切換）

### 資料庫
- [x] **DB-201｜擴充 `content_social_groups` 主題畫像與自動化等級（L0–L2）**
  - 新增 migration：`D:\Project\MPS\supabase\migrations\<timestamp>_content_groups_profile_and_level.sql`
  - 欄位：`autopilot_level smallint NOT NULL DEFAULT 2 CHECK (autopilot_level BETWEEN 0 AND 2)`、`include_keywords text[] NOT NULL DEFAULT '{}'`、`exclude_keywords text[] NOT NULL DEFAULT '{}'`、`relevance_threshold integer NOT NULL DEFAULT 60 CHECK (relevance_threshold BETWEEN 0 AND 100)`、`example_urls text[] NOT NULL DEFAULT '{}'`
- [x] **DB-202｜建立選題決策表 `content_event_matches` 與運行日誌表 `content_autopilot_runs`**
  - 新增 migration：`D:\Project\MPS\supabase\migrations\<timestamp>_content_event_matches_and_runs.sql`
  - `content_event_matches`：`UNIQUE (event_id, group_id)`、`score`、`factors jsonb`、`reason text`、`status`（`selected | pending_confirm | rejected | generated | generation_failed | skipped`）、`reject_code text`、`window_id uuid`、`article_id uuid`、`post_id uuid`
  - `content_autopilot_runs`：`window_at`、`mode`（`shadow | live`）、`scanned`、`rejected_by jsonb`、`selected`、`generated`、`failed`、`notes text`
- [x] **DB-203｜為 `content_social_posts` 補上結構化駁回碼 `reject_code`**
  - 允許值：`off_topic | fact_issue | duplicate | low_quality | other`。

### 純函式庫
- [x] **LIB-201｜選題硬門檻與綜合評分純函式**
  - 新增：`D:\Project\MPS\src\lib\contentSocialScoring.ts`
  - 動作：實作 72 小時時效過濾、排除詞／必含詞匹配、多源佐證分、新穎度計算、加權公式 `0.45R + 0.20H + 0.15F + 0.10C + 0.10N`、每組 1–3 篇 Top-K 分配（同步遵守站點 `daily_article_limit` 與分組 `daily_distribution_limit`）。

### 後端（Edge Functions）
- [x] **BE-201｜批次相關度評分 LLM 函式（繁體中文香港口徑）**
  - 檔案：`D:\Project\MPS\supabase\functions\_shared\contentSocialLlm.ts`
  - 動作：新增 `scoreEventsForGroups(events, groups)`，取代寫死「香港美妝時尚媒體」的通用評分；一次批次輸入最多 20 個熱點 × 分組主題畫像，輸出每格 `relevance (0–100)` 與一句繁體中文推薦／淘汰理由。
- [x] **BE-202｜新增「每日選題窗口」動作 `select_window` 與排程 cron（09:00 / 15:00 HKT）**
  - 檔案：`D:\Project\MPS\supabase\functions\content-social\index.ts`、新增 cron migration（UTC `0 1,7 * * *` = HKT `09:00 / 15:00`）
  - 動作：
    1. 撈 72 小時內候選熱點 → 硬門檻過濾 → 批次評分 → 寫入 `content_event_matches`
    2. 依每組 `autopilot_level`：`L0` 跳過、`L1` 標為 `pending_confirm`、`L2` 標為 `selected` 並進入生成流水線
    3. 寫入 `content_autopilot_runs` 運行日誌
    4. 先以 `mode = 'shadow'` 試跑 3–7 天對比，確認後切 `live`
- [x] **BE-203｜升級生成流水線：只對選中且有賬號的分組派發分流**
  - 檔案：`D:\Project\MPS\supabase\functions\_shared\contentSocialPipeline.ts`、`D:\Project\MPS\supabase\functions\_shared\contentSocialDerive.ts`
  - 動作：支援傳入 `selectedGroupIds`；同站多組選中同一熱點只產 1 篇主文；無社媒賬號分組照常產主文、Stage 2 正常略過；結果回寫 `content_event_matches`。
- [x] **BE-204｜新增「主題畫像近 3 天試算預覽」API（`preview_group_profile`）**
  - 檔案：`D:\Project\MPS\supabase\functions\content-social\index.ts`

---

## Phase 3｜發佈時段佇列、官網立即發佈與社媒發佈助手優化

- [x] **BE-301｜發佈時段自動入格（Slot Queue）**
  - 檔案：`D:\Project\MPS\src\lib\contentPlanner.ts`、`D:\Project\MPS\supabase\functions\content-social\index.ts`、`D:\Project\MPS\supabase\functions\content-publish\index.ts`
  - 動作：依站點 `cadence`（更新頻率）自動計算下一個未被佔用的發佈時段，批准時預設帶入該時段。
- [x] **BE-302｜新增官網「立即發佈」動作 `publish_now`**
  - 檔案：`D:\Project\MPS\supabase\functions\content-publish\index.ts`、`D:\Project\MPS\supabase\functions\content-worker\index.ts`
  - 動作：有 adapter 且 `publish_mode = direct` 的站，先跑 `preflight`，通過後立即建立 `run_at = now()` 的 publish job 並主動喚醒 worker；未通過回 409 與原因清單。
- [ ] **FE-301｜社媒發佈助手與手機交付頁體驗強化（不做 API 代發）**
  - 檔案：`D:\Project\MPS\src\components\tools-center\content\social\PublishAssistantSheet.tsx`、`D:\Project\MPS\src\components\tools-center\content\social\accounts\SocialDeliveryPage.tsx`
  - 動作：強化分組 Pill 切換、文案＋圖片一鍵打包／複製、主文上線後網址自動同步提示、批量標記已發佈與貼文連結回填。

---

## Phase 4｜UX 重構（審核與排期合一 ＋ 資產三格順序）

- [x] **FE-401｜頂部 6 格導航重組與路由相容**
  - 檔案：`D:\Project\MPS\src\components\tools-center\content\social\SocialSubNav.tsx`、`D:\Project\MPS\src\lib\contentShell.ts`、`D:\Project\MPS\src\components\tools-center\content\ContentAutomationCenter.tsx`
  - 動作：
    - 頂部改為：`內容排期`（預設首頁）、`內容熱點`、`素材庫`、`官網站點`、`社媒賬號`、`賬號分組`
    - 舊 `today` 路由平滑重定向至 `內容排期 → 待審核`，確保所有既有連結不失效
- [ ] **FE-402｜「內容排期」升級為主審核＋排期工作台**
  - 檔案：`D:\Project\MPS\src\components\tools-center\content\social\CalendarView.tsx`、`D:\Project\MPS\src\components\tools-center\content\social\TodayWorkbench.tsx`、`D:\Project\MPS\src\hooks\useContentWorkbench.ts`
  - 動作：
    - 整合分頁：`選題待確認 (L1)`、`待審核`、`週曆排期`、`待我發佈`、`異常`、`發佈紀錄`
    - 頂部加入收合式「開始使用 5 步導引條」（缺主站／缺畫像／缺來源時提醒）
    - 待審核卡片顯示選題分數、命中分組、預計入格時段，支援批量批准入格與「立即發佈」
    - 週曆顯示空白發佈時段格，卡片點擊直達內容審核室並支援拖曳改期
- [x] **FE-403｜自動營運膠囊升級（運行日誌＋緊急停止）**
  - 檔案：`D:\Project\MPS\src\components\tools-center\content\social\SocialAutopilotSwitch.tsx`、`D:\Project\MPS\src\hooks\useSocialAutopilot.ts`
  - 動作：展開顯示 09:00 / 15:00 最近窗口摘要、下次窗口倒數、完整運行日誌與管理員緊急停止開關。
- [ ] **FE-404｜賬號分組抽屜升級（L0–L2 等級＋主題畫像＋近 3 天試算預覽）**
  - 檔案：`D:\Project\MPS\src\components\tools-center\content\social\accounts\GroupManagerSheet.tsx`、`D:\Project\MPS\src\components\tools-center\content\social\accounts\SocialAccountsView.tsx`
  - 動作：明確標示「主站必填，社媒賬號可選」；加入 L0–L2 選擇、必含／排除詞、門檻、範例好文、右側近 3 天試算預覽；卡片呈現今日配額進度與最近窗口命中數。
- [ ] **FE-405｜內容熱點頁加入選題匹配狀態、理由展開與來源設定入口**
  - 檔案：`D:\Project\MPS\src\components\tools-center\content\social\RadarView.tsx`
  - 動作：新增篩選（已入選／待確認／落選／未匹配），每張卡顯示各分組分數與「為什麼？」理由，支援手動派給指定賬號分組。
- [ ] **FE-406｜內容審核室升級（入選理由＋AI 快捷編輯＋駁回碼＋立即發佈）**
  - 檔案：`D:\Project\MPS\src\components\tools-center\content\social\ContentStudioView.tsx`
  - 動作：頂部顯示「為什麼選這篇」；加入 AI 快捷指令（更口語／縮短／加本地例子／改清單）；駁回新增結構化原因碼；底部支援「批准並排入下一時段」與「立即發佈」。

---

## Phase 5｜成效回饋閉環（後段）

- [ ] **BE-501｜串接已同步的 GSC／GA4 數據至文章成效**
  - 動作：每週彙總已發佈主文的 7／30 天曝光、點擊與瀏覽，按「賬號分組 × 來源 × 標籤」統計。
- [ ] **BE-502｜駁回碼與成效回饋至選題權重**
  - 動作：高離題駁回率的來源／關鍵詞降權，高點擊題材加權。
- [ ] **FE-501｜來源排行與分組表現看板**
  - 動作：在來源設定與賬號分組頁呈現近 30 天「產文數／批准率／平均點擊」。

---

## Phase 6｜測試與上線驗收

- [x] **QA-01｜純函式單元測試**
  - 檔案：`D:\Project\MPS\scripts\content-selftest.mjs`（擴充）＋新增選題評分與時段入格自測
  - 覆蓋：72h 過濾、排除詞／必含詞、同站多組 1 主文合併、無社媒賬號分組只產主文、時段排隊不撞車。
- [ ] **QA-02｜型別檢查與打包**
  - 指令：`npx tsc --noEmit`、`npm run build`
- [ ] **QA-03｜影子模式對比驗收（3–7 天）**
  - 核對 `content_autopilot_runs` 與 `content_event_matches`，確認離題率顯著下降且未漏掉重要熱點後，切為 `live`。
- [ ] **QA-04｜端到端業務驗收**
  - [ ] 新建只綁主站、不綁社媒賬號的賬號分組 → 09:00 / 15:00 窗口命中熱點 → 產出 1 篇主文、0 份分流、無報錯。
  - [ ] 同主站 2 個不同畫像分組 → 只命中 1 組時僅對該組產分流；同時命中 2 組時只產 1 篇主文＋2 份差異化分流。
  - [ ] 新增競品／媒體 Sitemap 來源 → 測試抓取成功並收錄 72h 內新文章。
  - [ ] L1 分組入選進「內容排期 → 選題待確認」，人點「寫這篇」才觸發生成。
  - [ ] 在「內容排期」完成審核 → 「批准」自動入下一空白時段；點「立即發佈」→ 有 adapter 的官網立即推送發佈任務。
