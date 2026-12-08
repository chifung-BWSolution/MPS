# 社媒自動化營運 · 每組獨立生成、推廣連結與自動／手動發佈

> 2026-12-07。範圍只改 `D:\Project\MPS`；不改 Beauty100 站方程式碼。
> 本文對應 migration：
> - `20261207150000_content_social_group_promotion.sql`
> - `20261207160000_content_social_per_group_posts.sql`

---

## 1. 品牌組多了什麼

`content_social_groups` 新增：

| 欄位 | 用途 |
|---|---|
| `target_site_id` | 這組產稿要發佈的主站（`content_sites.website_profile_id`）。留空沿用舊的 domain／Framer 主站比對 |
| `promotion_url` | 選填。每篇文章與社媒文案要帶入的推廣連結（只接受 http(s)） |
| `promotion_plan` | 落地頁分析結果（anchor／angle／key_points／placement／avoid） |
| `promotion_analyzed_at` | 最近一次成功分析時間 |
| `promotion_analysis_error` | 最近一次分析失敗原因（成功後清空） |
| `daily_distribution_limit` | 每組每日最多承接幾篇主文改寫分流；`0` = 跟隨主站全部，預設 2，上限 100 |
| `default_delay_minutes` | 分組排期相對主文的預設錯峰分鐘數 |

組管理卡片會顯示：目標主站、推廣連結分析狀態、每日生成分流篇數、今日已承接篇數。

### 舊資料過渡

- 一個組若只有一個未歸檔的 Framer 主站帳號，migration 會自動把該 `site_id` 補成 `target_site_id`。
- 有多個不同主站的組不猜，留給營運人員在「編輯組」選。

---

## 2. 推廣連結：落地頁分析

1. 在「編輯組」填入推廣連結，儲存。
2. 前端呼叫 `content-social` 的 `analyze_promotion`：
   - 只讀取資料庫內該組的 `promotion_url`（前端不能傳任意 URL，避免 SSRF）。
   - 安全抓取：只接受 http(s)、阻擋 localhost／內網／雲端 metadata、最多 3 次 redirect、15 秒 timeout、1.5 MB 上限。
   - 抽出 title／meta description／h1-h3／p／li 文字。
   - 用 Gemini 產生 `promotion_plan`，寫回組。
3. 之後每組生成時：
   - 網站文章 brief 會帶 `promotion`，prompt 要求自然插入一次。
   - 生成後再用 `ensurePromotionLinkInMarkdown` 保證正文一定有連結（模型漏了就補在 CTA／建議位置）。
   - 社媒文案用 `appendPromotionLinkToCopy` 保證每個平台文案都帶連結。
4. 連結被清空或改掉時，舊 `promotion_plan` 會一併作廢，避免用錯的 anchor／角度。

---

## 3. 每組獨立生成

### 生成單位

- 以前：一個熱點只有一篇稿，品牌組只是「誰會收到」的名單。
- 現在（V2／V3）：**一個熱點 × 一個主站只產一篇主文**；同站多個賬號分組若都選中該熱點，共用這篇主文，再各自產出一份社媒分流。
- 分流唯一鍵仍是 `(event_id, group_id)`（只對兩欄都有值的 row）。沒有社媒賬號的分組只參與選題與主文，不產分流。
- 舊的 `group_id = null` 稿件保留為 legacy：仍視為「服務所有組」，只補導流，不再參與新生成。

### 每日上限（V2 兩層）

- 主站層 `content_sites.daily_article_limit`：每個主站每日最多從熱點生成幾篇**主文**；`0` = 不限。
- 分組層 `content_social_groups.daily_distribution_limit`：每個分組每日最多承接幾篇主文改寫**分流**；`0` = 跟隨主站全部。
- 舊的 `daily_generation_limit` 已移除；它不再控制產量，也不應在 UI 出現。
- 全域安全上限 `DAILY_AUTO_POST_LIMIT = 30`（HKT 日界）；只防止失控爆量，不是每組的主要控制。
- 手動「貼上熱點／立即生成」也計入今日篇數，但不檢查全域上限。
- 手動生成有 100 秒時間預算；用不完的組別留待下一輪。

### 文章與文案

- 組有 `target_site_id` 時，Stage 1 為該主站生成一篇主文；同一熱點不會因多個分組再複製一篇主文。
- 沒有命中主站標籤時不再退回全部 active 站。
- 同一個站被多個組選中時，只產 1 篇主文，再按組別寫差異化分流。

---

## 4. 自動發佈與手動發佈

### 今日工作：一起排程

管理員在「今日工作」按「通過並排期」：

1. 選香港時間。
2. 後端對同批關聯的**自動發佈站**（`publish_mode=direct` 且 adapter 支援）逐篇 `preflight`。
3. 任何一篇有 blocker（站點非 active、缺封面、SEO 硬檢查未過、狀態不可排程）→ **整批不批准**，回 `409 site_article_blocked` 並列出原因。
4. 全部通過 → 依狀態呼叫 `approve`＋`confirm` 或 `reschedule`，把網站文章排到同一時間。
5. 更新社媒稿，並把預定網址寫進 IG／FB／Threads 文案。
6. 到點：Beauty100 由 worker 自動發佈；社交目標同時轉「待手動發佈」，文案已帶連結。

### Stage 2 保險 job

主文建立／複用後，`contentSocialPipeline` 會 enqueue 一筆
`derive_social_distributions`（30 秒後執行，`only_missing: true`）。
inline Stage 2 若因 95 秒預算或單組 LLM 失敗而漏掉分組，worker 會只補缺的組；
已存在的分流包不會被重寫，避免重複收費與覆蓋人工修改。

手動／草稿站的網站文章不會被自動批准；UI 會標示「仍需人手處理」。

### 文章工作室按鈕

| 角色 | 看到什麼 |
|---|---|
| 寫手（copywriter／marketing／PM） | 只有「送審」；待審時顯示「已送審，等待管理層批准」 |
| 總編輯／管理層 | 「批准並排定」＋左邊「手動發佈」；待審可「駁回」 |

- 管理員在草稿／需修改／已保留時按「批准並排定」會自動完成送審 → 批准 → 排程。
- 已排程文章的主按鈕變成「重新排定」。
- 「送審」變暗的原因會寫在 tooltip：沒權限／有未保存變更／目前狀態不可送審。

### 手動發佈（不直接發佈）

管理員按「手動發佈」：

1. 開啟站點設定的 `manual_publish_url`（留空按 adapter／平台推斷：WordPress `/wp-admin`、Shopify `/admin`、Framer 專案 dashboard）。
2. 複製標題／Markdown／HTML／摘要，貼到平台發佈。
3. 回 MPS 貼上實際 URL → `content-publish:manual_publish`：
   - 文章轉 `manual_done`，寫 reviewer／approved／published。
   - 取消 queued 的自動 publish job；worker 另有 terminal 狀態 guard，不會重複發。
   - 同步社媒文案連結。
   - 排 `verify_publish`。

Framer／Shopify 沒有可靠的文章預填網址，所以是「複製內容＋開後台」，不是假裝預填。

---

## 5. 權限與入口

- `contentPermissions.ts` 的 `MANAGEMENT_ROLES` 加入 `admin`／`company_admin`／`superadmin`，避免 role 字串是 `admin` 時被誤判成沒有權限。
- 側欄「社媒自動化營運」不再 `adminOnly`；所有登入者可檢視，寫入仍由後端 `content-social`／`content-publish` 重算角色。
- 批准／手動發佈 = `approve`（總編輯／管理層）；送審／編輯 = `write`。

---

## 6. 部署

1. 先部署 Edge Functions 與前端（**不要先 drop 舊欄位**）：
   - `content-social`（Stage 2 保險 job、移除 `daily_generation_limit` select）
   - `content-worker`（`derive_social_distributions` 的 `only_missing`）
   - 前端 build／部署（不再 select／寫入 `daily_generation_limit`）
2. 套 migration（依序）：
   - 既有：`20261204100000_social_framer_and_asset_ttl.sql`、`20261207150000_content_social_group_promotion.sql`、`20261207160000_content_social_per_group_posts.sql`、`20261207170000_content_site_manual_publish_url.sql`、`20261207180000_content_social_group_daily_default.sql`
   - 最後：`20261208170000_drop_content_social_group_daily_generation_limit.sql`（先回填舊值，再 drop 欄位；**必須在舊 content-social／前端下線後才套**）。預設 `content-apply-migrations` 不會跑這支，需明示 `--only=20261208170000` 或 `--include-destructive`。
4. 站點設定：
   - Beauty100：`adapter=beauty100`、`publish_mode=direct`、`status=active`、憑證已存、測試連線通過、至少一個欄目。
   - 選填「手動發佈後台網址」。
5. 品牌組：
   - 選目標主站。
   - 填推廣連結 → 儲存 → 等分析完成。
   - 設每日生成分流篇數（`daily_distribution_limit`）。
6. 跑：
   - `node scripts/content-selftest.mjs`
   - `node scripts/run-social-copy-test.ts`
   - `node scripts/content-adapter-contract.mjs`
   - `node scripts/beauty100-selftest.mjs`
   - `npx tsc --noEmit`、`npm run build`
   - Beauty100 真實環境：`node scripts/beauty100-smoke.mjs --test-connection`；`--full` 需明確同意。

---

## 7. 已知限制／風險

- **同站多組**：多個組指定同一個主站時，共用一篇主文，各自一份分流；不會各寫一篇主文。
- **模型成本**：主文每站一篇；分流仍是每組一次改寫。用 `daily_distribution_limit` 與主站 `daily_article_limit` 控制。
- **IG／FB／Threads 仍手動**：沒有發佈 API；「一起發佈」定義為同一排程時間＋文案預帶連結＋同時轉待手動。
- **Framer 沒有文章 adapter**：只能手動複製＋開後台。
- **推廣連結抓取**：已做基本 SSRF 防護與大小／timeout 限制，但沒有 DNS rebinding 防護；不要開放給不受信任的 URL 來源。
- **手動發佈繞過 SEO 硬檢查**：這是管理員的明確選擇；UI 會顯示未過項目。
- **改期同步**：今日工作的批准會同步網站文章；日曆拖動改期目前只改社媒稿，網站文章需在文章工作室「重新排定」。
