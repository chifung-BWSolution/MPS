# 社媒自動化營運 V2｜主站單源 × 分組標籤分流架構與 UI/UX 設計書

> 版本：v2.0（架構大改設計書）  
> 日期：2026-12-07  
> 適用範圍：`D:\Project\MPS`（前端、Supabase Migrations、Edge Functions）  
> 配套執行清單：[content-social-v2-checklist.md](./content-social-v2-checklist.md)

---

## 一、問題診斷：從第一性原理拆解「圖 1 → 圖 2」的本質缺陷

當前透過「社媒自動化營運」進入預設首頁（`今日待辦`）時，畫面會先顯示**圖 1**（`待審核 53`，全部為 `網站專文 · Beauty 100`），數秒後整頁劇烈跳動並替換為**圖 2**（`待審核 105`、`待我發佈 2`，頂部突然插入大量 `熱點全平台 · Beauty100 美妝組 / 生活組` 卡片）。

這不只是前端載入動畫沒做好，而是**「視覺載入競態」與「內容生成架構倒置」雙重疊加**的結果。

### 1.1 表層 UI 與載入跳變根因（為什麼會先圖 1 再圖 2）

1. **雙資料源嚴重延遲落差**（`src/components/tools-center/content/social/TodayWorkbench.tsx`）：
   - 來源 A：`useContentArticles` 與 `useContentInbox` 直接走 PostgREST 查 `content_articles`（耗時約 100–200ms），立刻回傳 53 篇 `網站專文`。
   - 來源 B：`useSocialDesk` 呼叫 Edge Function `content-social:list`（`post_limit: 300, event_limit: 200`），後端需執行多輪查詢、搬運 300 篇完整 `body_md`，並透過 `attachSignedMedia` 逐張簽發 Storage URL（耗時約 1.5–4 秒）。
2. **骨架提前撤除 + 上方插入引發嚴重位移（CLS）**：
   - 渲染條件 `(desk.loading || articles.loading) && posts.length === 0 && articles.items.length === 0` 在來源 A 返回瞬間即失效，畫面立即畫出「圖 1」。
   - 數秒後來源 B 返回，`postCards(reviewPosts)` 被渲染在 `articleCards(visibleArticles)` **正上方**，導致整個視口被向下推走數千像素，頂部徽章從 `待審核 53` 暴跳為 `105`、`今日待辦` 跳成 `99+`。
3. **視覺層級扁平且資訊雜訊過高**：
   - 頂部導航 + 雙層黃框告警（`需要你處理 (1)` 包著另一張黃色告警框）+ 頁籤列 + 同質化卡片，視覺負擔沉重。
   - `網站專文` 卡片沒有真實封面縮圖（固定顯示藍色佔位圖），與 `熱點全平台` 卡片視覺語言割裂。

### 1.2 底層內容生成架構的結構性缺陷（為什麼會有「兩半」）

現有流程是**倒置的雙軌生成模型**：

```
[舊流程（倒置）]
熱點事件 ─▶ 依每個品牌組各生成 1 篇社媒長文 + 平台文案 (content_social_posts)
               │
               └─▶ 異步排入 content_jobs (enrich_social_post)
                      └─▶ contentSocialEnrich.ts 再呼叫一次 AI，反向寫出網站專文 (content_articles)
```

這種設計造成四大無法修補的結構性矛盾：

| 結構缺陷 | 現場證據（對應圖 1 與圖 2） | 業務代價 |
|---|---|---|
| **1. 同熱點同主站重複產文** | 同一熱點「省下萬元保養費」與「木村拓哉絕版唇膏」，因 `Beauty100 美妝組` 與 `Beauty100 生活組` 均綁定 `Beauty100`，系統對 Beauty100 各產出 **2 篇高度雷同的官網專文**（圖 1 中連續兩對同題文章）。 | SEO 站內自我競爭（Keyword Cannibalization）、內容重複、AI 費用倍增。 |
| **2. 同內容雙重計數與雙重顯示** | `TodayWorkbench` 與 `ContentAutomationCenter` 直接把 `content_social_posts (52)` 與 `content_articles (53)` 相加（`52 + 53 = 105`），且把已掛載在 `熱點全平台` 卡片裡的 `官網·Beauty100` 文章，在列表下半部又當作獨立 `網站專文` 再顯示一次。 | 審核者待辦數字虛高 2 倍，容易重複審核或漏審。 |
| **3. 長文、圖片、狀態機「裂腦」** | `content_social_posts` 存一份 `body_md` 與 `media_manifest`；`content_articles` 另存一份 `body_md`、`cover_asset_id`（常退化成 SVG 佔位圖卡）。存在兩個割裂的審核室（`StudioView` vs `ArticleStudioView`）；日曆拖曳改期只改社媒稿、不改官網文章；退回社媒稿不會退回官網文章。 | 營運人員不知道該改哪一邊，改完一邊另一邊不同步。 |
| **4. 領域標籤過死且語義錯位** | DB 層 `content_sites_domains_check` 硬鎖僅允許 `['beauty', 'fashion']`；`contentPrimarySites.ts` 硬編碼只認 `Beauty100` 與 `學生暗瘡`；品牌組缺乏「內容切角標籤」，只能靠組名讓 AI 猜語氣。 | 難以擴展新網站品類，無法精準控制同主站下不同社媒矩陣的人設與受眾差異。 |

---

## 二、方案可行性評估與 V2 核心架構（第一性原理重構）

### 2.1 可行性結論

**完全可行，且正是內容中台最標準的 Hub-and-Spoke（單一母本 → 多維分發）架構。**

將原本「先分組產社媒 → 再反寫官網」的倒置鏈路，徹底反轉為：
1. **網站層（Hub）**：每個網站設定 **1 個主站固定標籤**（例如 `Beauty100` = `美妝`、`Attitude / 學生暗瘡` = `美妝`）。對同一熱點，每個命中的主站**只生成 1 篇權威主站文章**（含主文、SEO 欄位與統一 AI 配圖）。
2. **分組層（Spoke）**：每個社媒分組綁定所屬主站，**自動繼承並鎖定主站固定標籤（不可刪除或修改）**，並由營運人員**自由增加分組自訂標籤**（例如 `成分實測`、`零成本日常`、`香港女生省錢`、`輕熟肌抗老`）。
3. **分流生成（Derive）**：主站文章生成後，AI 讀取**主站文章母本**＋**鎖定主站標籤**＋**分組自訂標籤**＋**該組推廣連結**，為該分組下各社媒平台（IG、Threads、FB、小紅書、YouTube）各自重寫符合平台語境與分組受眾切角的導流內容。

### 2.2 新舊架構對比

```mermaid
flowchart LR
  subgraph OLD["舊架構（倒置雙軌，導致重複與跳變）"]
    direction TB
    E1["熱點事件"] --> G1["Beauty100 美妝組<br/>產社媒長文 A + 社媒文案"]
    E1 --> G2["Beauty100 生活組<br/>產社媒長文 B + 社媒文案"]
    G1 --> A1["反向生成<br/>Beauty100 官網文章 A"]
    G2 --> A2["反向生成<br/>Beauty100 官網文章 B（重複！）"]
    G1 -.-> UI1["今日待辦：卡片 1"]
    G2 -.-> UI2["今日待辦：卡片 2"]
    A1 -.-> UI3["今日待辦：卡片 3（重複！）"]
    A2 -.-> UI4["今日待辦：卡片 4（重複！）"]
  end

  subgraph NEW["V2 新架構（單一母本 × 分組標籤分流）"]
    direction TB
    E2["熱點事件（自動標記：美妝）"] --> S1["命中主站：Beauty100<br/>主站固定標籤：🔒美妝"]
    E2 --> S2["命中主站：Attitude<br/>主站固定標籤：🔒美妝<br/>（依受眾適配度篩選）"]
    S1 --> M1["生成 1 篇主站文章（唯一母本）<br/>正文 + SEO + AI 封面與內文圖"]
    M1 --> D1["分組 1：Beauty100 美妝組<br/>🔒美妝 + 成分實測 / 專櫃平替<br/>→ IG / Threads / FB / 小紅書"]
    M1 --> D2["分組 2：Beauty100 生活組<br/>🔒美妝 + 零成本習慣 / 省錢日常<br/>→ IG / FB"]
    M1 --> PKG["今日待辦：合併為 1 張主文內容包卡片<br/>（內含 2 個分組與各平台狀態）"]
  end
```

### 2.3 V2 五條系統不變量（Invariants）

所有前後端實作、資料庫約束與 UI 交互都必須遵守以下五條硬規則：

1. **主站單一固定標籤**：每個站點（`content_sites`）擁有且僅有 **1 個** `primary_tag`（如 `美妝`、`時尚`、`生活`、`醫美`），取自可管理的標籤字典，不再硬寫死 `beauty / fashion` 兩項。
2. **同熱點 × 同主站最多 1 篇主文**：資料庫對 `content_articles` 建立 `UNIQUE (event_id, site_id) WHERE event_id IS NOT NULL`，從根源杜絕同站重複文章。
3. **分組標籤 = 鎖定主站標籤 + 可擴展分組標籤**：分組綁定主站後，系統於渲染層與後端邏輯層**強制合併** `[site.primary_tag, ...group.group_tags]`；前端以鎖頭徽章顯示主站固定標籤（不可刪除/編輯），僅允許編輯 `group_tags`。
4. **長文與配圖單一真相源**：`content_articles` 是長文（`title / body_md / body_html / excerpt`）與配圖（`media_manifest`）的**唯一存儲點**。分組分流記錄（`content_social_posts`，語義升級為「分組分流包」）不再獨立保存重複長文與重複圖槽，改以外鍵 `article_id` 關聯主文。
5. **待辦工作台單一聚合讀取**：`今日待辦`、徽章數字與逾期告警全部以「**主文內容包（1 篇主文 + 其下 N 個分組分流）**」為聚合單元，由單一輕量 API 一次返回，徹底消滅雙源競態與重複計數。

---

## 三、跨功能同步修改與邏輯矛盾全盤排雷（10 大連動模組）

> **核心價值**：若只改「主站生成 + 分組標籤改寫」而不調整周邊模組，會在推廣連結、額度、排期、圖片、審核、日曆、去重與告警上產生嚴重的隱性矛盾。以下逐項列出所有矛盾點與對應解法。

| # | 連動模組 | 新架構下的潛在矛盾 | V2 同步修改方案（消除矛盾） |
|---|---|---|---|
| **1** | **推廣連結** (`promotion_url`) | 舊設計中，品牌組的 `promotion_url` 會同時塞進「官網文章」與「社媒文案」。但在新架構下，`美妝組`（連結 A）與 `生活組`（連結 B）共用 **1 篇主站文章**，無法把兩組的推廣連結同時塞進同一篇主文。 | **職責清晰分離**：<br>• **分組層 `promotion_url`**：**只注入該分組的社媒導流文案**（IG/Threads/FB/小紅書）與 CTA，不再汙染主站長文。<br>• **站點層（選填）`default_promotion_url` / 單篇編輯插入**：若主站文章本身需帶商業轉換連結，改於「站點設定」或審核室正文內設定。 |
| **2** | **每日生成上限** (`daily_generation_limit` → `daily_distribution_limit`) | 舊設計把 `daily_generation_limit` 掛在分組上；V2 先產主站文章再分發給分組，必須分開控制「主文量」與「每組承接量」。舊欄位已移除，避免兩個上限語義重疊。 | **兩層配額各司其職**：<br>• **站點層 `daily_article_limit`**（預設 3 篇/日，0=不限）：控制該主站每日從熱點自動生成幾篇**主站文章**。<br>• **分組層 `daily_distribution_limit`**（0=跟隨主站全部，可設上限如 2 篇）：控制該分組每日最多承接幾篇主文來改寫社媒分流（依熱點評分由高到低優先承接）。 |
| **3** | **未綁定官網的純社媒分組** (`target_site_id = null`) | 舊設計允許分組選「不綁定官網（僅產社媒文案）」。在新架構下，沒有主站就沒有「主站固定標籤」，也沒有「主站文章母本」，會迫使系統保留兩套平行生成邏輯。 | **收斂為統一模型**：<br>• V2 規定每個社媒分組**必須綁定 1 個主站**（`target_site_id NOT NULL`）。<br>• 若未來確有無官網的純社媒 IP，則在「官網站點」建立一個 `adapter = none / publish_mode = none` 的**虛擬內容主站**（同樣配 1 個主站固定標籤與寫作風格），依然走同一套「母本 → 分組分流」流程，零特例分支。 |
| **4** | **審核工作室與排期狀態機** (`StudioView` + `ArticleStudioView`) | 舊設計有兩個審核室，且由子級（社媒組）反向控制父級（官網文章）排期。當 1 篇主文對應 2 個分組（如美妝組排 10:00、生活組排 18:00），若仍由分組去改主文排期，兩組會互相覆蓋主文時間！ | **合併為單一審核工作室（`ContentStudioView`），建立父子狀態機**：<br>• **主文（父）**獨立擁有狀態與發佈時間（如 `10:00`）。<br>• **分組（子）**各自擁有獨立狀態與發佈時間，**預設跟隨主文時間**，並允許錯峰延後（約束 `group.scheduled_at >= article.scheduled_publish_at`，避免主文還沒上線社媒就先發無效連結）。<br>• 支援**「一鍵全部通過並排期」**（同時批准主文 + 所有就緒分組），也支援先審主文、再逐組微調。<br>• **主文修改保護**：編輯器儲存或 AI 重寫主文後，自動將未發佈的分組標記 `is_stale = true`（顯示「主文已更新，點此依最新主文重寫本組文案」），絕不靜默覆蓋人工改好的社媒稿。 |
| **5** | **分流文案的生成時機**（即時生成 vs 主文通過後生成） | 若在主文生成後立刻對所有分組呼叫 AI 改寫，好處是審核者進一次審核室就能看完「主文 + 全部社媒」，缺點是若主文被駁回或棄用會多花社媒改寫 Token；若等主文批准才改寫，審核者就得進兩次頁面。 | **預設即時生成（一次審核閉環）+ 可選省費模式**：<br>• **預設模式（推薦）**：`Stage 1` 寫完主文並排圖後，立即非同步（或同流水線）執行 `Stage 2` 產出各分組社媒文案 → 卡片一次呈現完整內容包，審核一次完成。<br>• **管理設定開關（選配）**：`derive_social_on = 'article_created' | 'article_approved'`，讓團隊可依預算切換，但預設維持最流暢的單次審核體驗。 |
| **6** | **SEO 關鍵字專文 vs 熱點文章** | 系統原本還有 `content_slots` + `seo_keywords` 產出的 SEO 專文，過去它們在 `TodayWorkbench` 與社媒稿混在一起，造成「網站專文 vs 熱點全平台」的割裂。 | **統一為「主站文章」的不同來源（`origin`）**：<br>• `content_articles` 新增 `origin`：`hotspot`（熱點自動/手動）、`seo_keyword`（SEO 排程）、`manual`（手動撰寫）。<br>• 全部在同一張工作台呈現一致的「主文內容包卡片」。<br>• SEO 專文預設不自動分發社媒（`0 個分組`），但在卡片與審核室右側提供**「＋ 派發到社媒分組」**按鈕，一鍵把高價值 SEO 長文也透過分組標籤改寫成社媒導流！ |
| **7** | **圖片資產與封面雙軌** (`media_manifest` vs `cover_asset_id`) | 舊設計把 AI 生圖存在 `content_social_posts.media_manifest`，卻給 `content_articles` 補一張靜態 SVG 文字圖卡（`ensureSvgCover`），導致官網文章與社媒縮圖不一致，且 `TodayWorkbench` 網站專文卡完全沒縮圖。 | **圖片收歸主站文章單一管理**：<br>• `media_manifest`（封面 + 內文配圖槽位）遷移至 `content_articles`。<br>• 封面 AI 圖生成完畢自動同步 `content_articles.cover_asset_id`（僅在無圖且手動降級時才用 SVG）。<br>• 該主文下的所有社媒分組、發佈助手（`PublishAssistantSheet`）、內容包 ZIP、手機交付頁、素材庫（`LibraryView`）統一讀取主文圖片資產。 |
| **8** | **內容熱點雷達與主站選擇** (`RadarView`, `QuickPasteHotspotDialog`, `GenerateSiteStyleMenu`) | ① `contentPrimarySites.ts` 硬寫死只允許 Beauty100 與學生暗瘡；② `RadarView` 的「幫我寫稿」沒傳 `site_id` 且無標籤篩選；③ 同一主標籤（如 `美妝`）下有 Beauty100 與 Attitude 兩個站，若熱點是「專櫃抗老面霜」，並不適合「學生暗瘡」站！ | **標籤驅動匹配 + 站點適配度檢查**：<br>• `content_hot_events` 新增 `matched_tags text[]`，熱點入庫/評分時由 LLM 從系統啟用中的「主站固定標籤池」打標。<br>• **多站同標籤去噪（關鍵！）**：當 `Beauty100` 與 `Attitude` 均為 `美妝` 標籤時，自動產稿在 Stage 1 前先做輕量**站點受眾適配判斷（Site Fit Check）**，讀取該站的 `editorial_profile` 與 `brand_voice.audience`（例如 Attitude 僅接「學生/暗瘡/平價控油護膚」相關美妝熱點），避免把成熟抗老話題誤發到學生暗瘡站。<br>• 移除 `contentPrimarySites.ts` 硬編碼，任何 `status = active` 且設有 `primary_tag` 的站點都會動態出現在選單中；手動點「幫我寫稿」可勾選目標主站並即時預覽受影響的分組。 |
| **9** | **一帳號多組的重複發佈衝突** | 舊設計註釋寫「同一帳號在多組只收一份文案」。但在 V2 中，若 `@beauty100.hk`（IG）同時屬於同一個主站底下的 `美妝組`（切角 A）與 `生活組`（切角 B），系統若盲目發兩份到同帳號會造成洗版，若靜默丟掉其中一組又會讓營運困惑。 | **顯性規則 + 編輯期防呆**：<br>• 在 `GroupManagerSheet` 勾選帳號時，若該帳號已存在於**綁定同一主站的另一個分組**，顯示柔和黃色提示：「`@beauty100.hk` 已在同主站的『Beauty100 美妝組』中，同一主文預設會錯開排期或於審核室擇一發佈」。<br>• 在審核室的帳號清單中，若同一帳號於同主文出現 ≥2 次，自動標註 `同帳號多切角` 徽章，營運可選擇「錯峰排期（如隔天發第二切角）」或「一鍵略過此帳號」。 |
| **10** | **日曆、健康告警、收件匣計數、日報與交付頁** | ① `CalendarView` 拖曳改期不同步官網文章；② `content-sources:health` 把社媒逾期與文章分開算；③ `SocialSubNav` 徽章把兩邊相加產生 `99+` 假爆量；④ `content-digest` 日報只統計文章；⑤ `/social-delivery/:id` 與 `PublishAssistantSheet` 需銜接新結構。 | **全鏈路統一收口**：<br>• **週日曆**：預設顯示「主文發佈節點（附帶下屬分組數）」，可展開或篩選至單一分組；拖曳主文時彈出輕量確認「同步順移所屬未發佈分組（保留錯峰間隔）」。<br>• **待辦徽章與健康告警**：廢棄前端 `stats.pendingReview + inbox.counts.pendingReview` 拼接，統一由後端單一聚合查詢輸出精確去重數字；逾期告警改算「逾期未審主文包數」與「逾期未審分組數」。<br>• **發佈助手 & 連結同步**：主文一旦自動/手動發佈取得 `live_url`，`syncSocialCopiesForArticle` 立即將真實網址同步至**該主文底下全部 N 個分組的所有平台文案**；發佈助手右側抽屜支援以分組 Pill 切換處理。 |

---

## 四、資料模型、AI 流程與 API 設計藍圖

### 4.1 資料庫 Schema 變更規劃

> 原則：透過增量 Migration 安全演進，**保留舊欄位向下相容過渡期**，待資料回填與驗證完成後再於後續清理階段移除舊冗餘欄位。

#### 1. 新增標籤字典表：`public.content_tags`
取代硬編碼的 `['beauty', 'fashion']`，統一管理「主站固定標籤」與「常用分組切角標籤」：

| 欄位 | 型別 | 說明 |
|---|---|---|
| `id` | `uuid PK` | 主鍵 |
| `slug` | `text UNIQUE NOT NULL` | 正規化識別碼（如 `beauty`、`fashion`、`lifestyle`、`skincare-science`） |
| `label` | `text UNIQUE NOT NULL` | 顯示名稱（如 `美妝`、`時尚`、`生活`、`成分實測`） |
| `kind` | `text NOT NULL CHECK (kind IN ('site_primary', 'group_angle'))` | 區分「主站固定標籤」與「分組擴展標籤」 |
| `color_token` | `text NOT NULL DEFAULT 'teal'` | UI 視覺色票（`teal / rose / indigo / amber / slate`） |
| `prompt_hint` | `text` | 選填：給 AI 的寫作指引（如「著重香港女生日常生活場景、省錢與實用性」） |
| `archived` | `boolean NOT NULL DEFAULT false` | 軟停用 |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | 建立時間 |

#### 2. 調整站點表：`public.content_sites`
- 移除舊約束 `content_sites_domains_check`（原本硬鎖 `beauty / fashion`）。
- 新增欄位：
  - `primary_tag text`（外鍵概念對應 `content_tags.label` 或 `slug`，**每個啟用中站點必填且唯一 1 個**；舊 `domains[1]` 自動回填遷移）。
  - `daily_article_limit integer NOT NULL DEFAULT 3 CHECK (daily_article_limit BETWEEN 0 AND 50)`（站點每日從熱點自動生成主站文章的上限；0 = 不限）。
  - `site_fit_rules text`（選填：如 Attitude 填寫「聚焦青少年與學生暗瘡、控油、平價溫和護膚，排除高價專櫃抗老與醫美手術」，用於同主站標籤下的多站精準分流）。
  - `default_promotion_url text`（選填：僅在官網長文需帶站內統一商業導流時使用）。

#### 3. 調整分組表：`public.content_social_groups`
- 強化 `target_site_id`：業務層改為**必填**（新建/編輯分組時必選綁定主站；舊未綁定分組在 UI 顯示「請先綁定主站」引導條，不參與自動生成）。
- 新增欄位：
  - `group_tags text[] NOT NULL DEFAULT '{}'::text[]`：分組自訂標籤（僅儲存**主站固定標籤以外**的新增標籤；不可包含或覆蓋主站固定標籤）。
  - `group_angle_note text`（選填，由原 `description` 延伸或沿用）：補充受眾人設與口吻。
  - `daily_distribution_limit integer NOT NULL DEFAULT 0`（`0 = 跟隨所屬主站全部主文`；舊 `daily_generation_limit` 已於 migration `20261208170000` 移除）。
  - `default_delay_minutes integer NOT NULL DEFAULT 0`（選填：分組相對於主文發佈時間的預設錯峰延遲，例如 `美妝組 = 0 分鐘`、`生活組 = 120 分鐘`，避免同主文在多組同時洗版）。
- 保留 `promotion_url` / `promotion_plan` / `promotion_analyzed_at` / `promotion_analysis_error`，明確其作用範圍**僅限該組的社媒導流文案**。

#### 4. 升級主站文章表（單一真相源）：`public.content_articles`
- 新增欄位：
  - `origin text NOT NULL DEFAULT 'seo_keyword' CHECK (origin IN ('hotspot', 'seo_keyword', 'manual'))`
  - `event_id uuid REFERENCES public.content_hot_events(id) ON DELETE SET NULL`
  - `primary_tag_snapshot text`（產文當下的主站固定標籤快照，便於日後檢索與歷史追蹤）
  - `media_manifest jsonb NOT NULL DEFAULT <empty>`（統一收編封面 + 內文 AI 配圖槽位，取代 `content_social_posts.media_manifest`）
  - `generation_meta jsonb NOT NULL DEFAULT '{}'::jsonb`（記錄生成模型、耗時、來源摘要等）
- 新增關鍵唯一索引：
  ```sql
  CREATE UNIQUE INDEX content_articles_event_site_uidx
    ON public.content_articles (event_id, site_id)
    WHERE event_id IS NOT NULL;
  ```
  > 徹底保證：**1 熱點 × 1 主站 = 最多 1 篇主站文章**。

#### 5. 重構社媒分組分流表：`public.content_social_posts`（語義轉型為「分組社媒分流包」）
> 保留原表名可大幅降低既有 RLS、權限與外鍵改動成本（或建立 View 暴露語義名稱），核心結構升級如下：
- 新增欄位：
  - `article_id uuid REFERENCES public.content_articles(id) ON DELETE CASCADE`（新產出的分流包**必填**；指向唯一主站文章）
  - `tags_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb`（記錄生成當下的 `{ "primary_tag": "美妝", "group_tags": ["零成本習慣", "省錢生活"] }`，方便審核者一眼看到 AI 是依據什麼標籤改寫的）
  - `is_stale boolean NOT NULL DEFAULT false`（當主站文章內容更新、或分組標籤變更後自動標記為 `true`，提示可一鍵重寫）
  - `rejection_reason text`（補齊舊版缺失的退回理由欄位！舊程式碼第 3471 行曾註明「沒有退回理由欄位只能寫 console.warn」，本次一併根治）
- 新增唯一索引：
  ```sql
  CREATE UNIQUE INDEX content_social_posts_article_group_uidx
    ON public.content_social_posts (article_id, group_id)
    WHERE article_id IS NOT NULL AND group_id IS NOT NULL;
  ```
  > 徹底保證：**1 篇主站文章 × 1 個分組 = 最多 1 份社媒分流包**。
- **廢棄欄位（過渡期留空，不再生寫）**：
  - `body_md` / `body_html`（新分流包不再重複寫入長文，統一讀 `article_id` 所屬 `content_articles`）
  - `media_manifest`（統一讀主站文章的 `media_manifest`）
  - 橋接表 `content_social_site_articles`（原本是因為「先有社媒稿、後掛多站文章」的 N:M 補丁；新架構為清晰 `1 Article → N Group Posts` 的 `1:N` 外鍵，橋接表僅保留給歷史 legacy 資料唯讀查詢，新資料不再寫入）。

#### 6. 增強熱點表：`public.content_hot_events`
- 新增 `matched_tags text[] NOT NULL DEFAULT '{}'::text[]`（由 LLM 依系統啟用中的 `site_primary` 標籤池自動標記）。

---

### 4.2 兩階段生成流水線設計（Stage 1 → Stage 2）

```mermaid
sequenceDiagram
  autonumber
  participant Radar as 熱點雷達 / 手動貼上
  participant Pipe as content-social / content-worker
  participant AI as Gemini LLM
  participant DB as Supabase DB

  Radar->>Pipe: 觸發產稿（自動 auto_tick 或 手動選主站）
  Pipe->>DB: 1. 事件去重 + 話題評分 + 分類 matched_tags（對應主站固定標籤）
  loop 每個命中 primary_tag 且未達每日上限的 active 主站
    Pipe->>AI: 2. 站點受眾適配檢查（如 Attitude 是否適合該美妝熱點）
    alt 適配通過且 (event_id, site_id) 尚無文章
      Pipe->>AI: 3. Stage 1：依主站蒸餾風格(styleCard) + primary_tag 生成 1 篇主站文章
      Pipe->>DB: 4. 寫入 content_articles（origin='hotspot', event_id, media_manifest）
      Pipe->>Pipe: 5. 異步排入主文 AI 配圖（封面 + 內文圖，只生一次、全組共用）
      loop 該主站下所有 active 分組（未達 daily_distribution_limit）
        Pipe->>AI: 6. Stage 2：輸入「主站文章母本 + 🔒主站標籤 + 分組自訂標籤 + 分組推廣連結」<br/>為該組各平台(IG/Threads/FB/小紅書)重寫差異化分流文案
        Pipe->>DB: 7. 寫入 content_social_posts(article_id, group_id, tags_snapshot) + content_social_targets
      end
    end
  end
```

#### Stage 2 AI 改寫 Prompt 核心差異化機制（實例說明）

假設 `Beauty100`（`🔒 美妝`）產出 1 篇主站文章：《無須依賴高價護膚品！拆解 5 個零成本日常習慣，養成自然透亮肌》：

- **派發至 `Beauty100 美妝組`**（有效標籤：`🔒 美妝` + `護膚原理`、`成分實測`；推廣連結：A 品牌精華落地頁）
  - **AI 改寫指令**：以「美妝編輯／護膚科學切角」從主站文章提煉核心觀點，強調屏障修護與日常保養邏輯，在 IG / Threads / FB / 小紅書分別以各平台原生結構撰寫導流文案，自然帶入主站文章預定連結與 A 品牌推廣連結。
- **派發至 `Beauty100 生活組`**（有效標籤：`🔒 美妝` + `香港女生日常`、`省錢生活`、`生活儀式感`；推廣連結：無或 B 生活選物連結）
  - **AI 改寫指令**：保留美妝主題底色，改以「香港上班族零成本變美與生活習慣」切角改寫，淡化專業術語、強化日常共鳴與行動門檻低，產出截然不同的 IG / FB 導流文案，同樣導流回**同一篇 Beauty100 主站文章**。

> **效果**：官網只有 1 篇高品質主文（無重複內容、SEO 權重集中、AI 配圖只生成一次成本砍半），而多個社媒分組能針對不同受眾人群打出完全不同的角度與人設！

---

### 4.3 單一工作台聚合 API（徹底根治「圖 1 → 圖 2」與效能瓶頸）

新增 / 升級單一端點：`POST /functions/v1/content-social` → `action: "workbench_list"`

- **請求參數**：
  ```json
  {
    "action": "workbench_list",
    "tab": "review | publish | issues | all",
    "site_id": "all | <site_id>",
    "primary_tag": "all | 美妝",
    "origin": "all | hotspot | seo_keyword | manual",
    "overdue_only": false,
    "search": "",
    "page": 1,
    "page_size": 20
  }
  ```
- **核心效能優化（從 2–4 秒壓至 < 300ms）**：
  1. **列表絕不回傳 `body_md` 與 `body_html`**（減少 95% payload 體積）。
  2. **只簽發每篇主文的「封面圖 1 張」**（最多 20 張，批次 `createSignedUrls` 一次 RPC 完成，而非 300 篇 × 4 張 = 1,200 次簽名請求！）。
  3. **一次回傳精確去重的各分頁計數**（`counts: { review, publish, issues, overdue48h }`），`SocialSubNav` 與 `TodayWorkbench` 共用同一份資料源，**永遠不會出現計數從 53 跳成 105**。
- **回傳資料結構（1 筆 = 1 個主文內容包）**：
  ```ts
  interface WorkbenchPackageItem {
    article_id: string;
    origin: 'hotspot' | 'seo_keyword' | 'manual';
    site: {
      id: string;
      name: string;
      primary_tag: string;          // 例如「美妝」
      primary_tag_color: string;
      channel_mode: 'auto' | 'draft' | 'manual';
      channel_label: string;        // 例如「官網自動發佈」
    };
    title: string;
    excerpt: string;
    cover_url: string | null;
    cover_generating: boolean;
    status: ContentArticleStatus;
    scheduled_publish_at: string | null;
    live_url: string | null;
    rejection_reason: string | null;
    is_overdue_48h: boolean;
    event: { id: string; title: string; url: string | null } | null;
    keyword: { id: string; text: string } | null;
    /** 所屬分組的社媒分流摘要（依組名排序，0..N 組） */
    distributions: Array<{
      post_id: string;
      group_id: string;
      group_name: string;
      locked_tag: string;           // 主站固定標籤
      group_tags: string[];         // 分組自訂標籤
      status: string;
      is_stale: boolean;
      scheduled_at: string | null;
      rejection_reason: string | null;
      platforms: Array<{
        platform: string;
        done: number;
        total: number;
        failed: number;
      }>;
    }>;
    created_at: string;
    updated_at: string;
  }
  ```

---

## 五、UI/UX 第一性原理視覺與互動重設計

### 5.1 視覺原則：從「雙系統拼接」升級為「單一編輯部工作台」

1. **Zero-CLS 確定性載入**：
   - 進頁時只發起 **1 個** `workbench_list` 請求；在回傳前顯示與真實卡片等高（112px）的 4 張結構化骨架卡（含縮圖框、元資料條、標題條、分組矩陣條），資料回傳後以 `150ms` 淡入，**零高度跳動、零數字閃跳、零圖 1 變圖 2**。
   - 20 秒靜默輪詢只更新內容，絕不重開骨架。
2. **減少卡片數量 50%–75%**：
   - 過去「1 個熱點 × 2 個分組」會在待辦裡炸出 4 張卡（2 張 `熱點全平台` + 2 張 `網站專文`）；V2 摺疊為 **1 張清晰的「主文內容包卡」**，主站文章是視覺主角，各分組社媒分流是緊湊的結構化矩陣列。
3. **色彩語義克制（沿用並精煉 MPS 視覺語言）**：
   - 底色 `#f5f8fc`、白卡 `#ffffff`、`1px solid rgba(13,26,45,0.08)`、主色深海藍 `#0d1a2d` + 青綠 `teal-600`。
   - 標籤語義分層：
     - **主站固定標籤**：實心淺青或品牌色帶鎖頭圖示（`🔒 美妝`），代表不可變的領域錨點。
     - **分組自訂標籤**：中性淺灰描邊膠囊（`#零成本習慣`、`#成分實測`），代表可變的內容切角。
     - **狀態色**：待審 `amber`、待發 `teal`、異常 `rose`、已發 `emerald`、主文更新需同步 `orange`。

---

### 5.2 頁面 1：今日待辦（`TodayWorkbench`）全新版面設計

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│ [今日待辦 26]  [內容熱點]  [內容排期]  [素材庫]  [賬號管理]  [賬號分組]   [自動營運 ON] [⚙] │
└─────────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────────┐
│ ⚠ 有 12 篇內容包待審超過 48 小時 · 1 個站點連線需檢查       [僅看逾期] [前往處理] │  ◀ 單行精簡告警條（取代原本雙層大黃框）
└─────────────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────┐  ┌─────────────────────────────────┐
│ [待審核 26] [待我發佈 4] [異常 2] [全部內容] │  │ 站點:[全部▾] 標籤:[全部▾] [+貼上熱點] │
└────────────────────────────────────────────┘  └─────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────────┐
│ ┌──────────┐  [● Beauty100] [🔒 美妝] · 熱點 · [待審核] · 2小時前 · ⏰逾期      │
│ │  真實 AI  │  無須依賴高價護膚品！拆解 5 個零成本日常習慣，養成自然透亮肌        │  [ 進入審核 → ]
│ │  封面縮圖 │  來源熱點：省下萬元保養費 Threads瘋傳5個零成本變美習慣 · 官網自動發佈│
│ │  96 × 72 │  ───────────────────────────────────────────────────────────────  │
│ └──────────┘  ▸ 美妝組  #成分實測 #專櫃平替     │ [IG] [Threads] [FB] [小紅書] │ 待審
│               ▸ 生活組  #零成本習慣 #省錢生活   │ [IG] [FB]                   │ 待審
└─────────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────────┐
│ ┌──────────┐  [● 學生暗瘡] [🔒 美妝] · SEO專文 · [待審核] · 5小時前             │
│ │  真實 AI  │  中學生額頭暗瘡點算好？皮膚科常見 4 個溫和控油步驟                │  [ 進入審核 → ]
│ │  封面縮圖 │  SEO 關鍵字：學生暗瘡護理 · 官網手動發佈                           │
│ │  96 × 72 │  ───────────────────────────────────────────────────────────────  │
│ └──────────┘  尚未派發社媒分組  [＋ 依分組標籤生成社媒導流]                      │
└─────────────────────────────────────────────────────────────────────────────────┘
```

**關鍵 UX 改進點**：
- **卡片掃描效率倍增**：營運一眼就能看清「哪個網站 → 什麼主標籤 → 文章標題 → 下面掛了哪幾個分組與切角標籤 → 各平台進度」。
- **零重複卡片**：不會再看到同一篇文章以 `網站專文` 和 `熱點全平台` 兩種身分出現兩次。
- **逾期告警直接聯動篩選**：原本的告警只說「請到審核工作室處理」，點完不知該看哪篇；新版直接點「僅看逾期」就在當前清單過濾出超過 48 小時的內容包。

---

### 5.3 頁面 2：統一內容審核工作室（`ContentStudioView`）

徹底合併原本割裂的 `StudioView.tsx` 與 `ArticleStudioView.tsx`，改為**單一雙欄全工作流工作室**：

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│ ← 返回今日待辦  [Beauty100] [🔒 美妝] [待審核]  [參考原文↗] [SEO 預檢 92分▾] [AI重寫主文] │
├──────────────────────────────────────────┬──────────────────────────────────────┤
│ 【左欄 60%：主站文章（唯一母本）】          │ 【右欄 40%：分組社媒分流工作室】       │
│                                          │                                      │
│  標題（大字號內聯編輯）                     │  分組切換：                           │
│  ┌────────────────────────────────────┐  │  [● 美妝組 (待審)] [生活組 (待審)] [+]│
│  │  AI 封面圖（hover 可點「AI 重畫」） │  │                                      │
│  └────────────────────────────────────┘  │  本組標籤（AI 改寫依據）：             │
│                                          │  [🔒 美妝] [#成分實測] [#專櫃平替]    │
│  VisualArticleEditor                     │  推廣連結：✅ 已就緒（僅注入社媒文案） │
│  （富文本所見即所得編輯，內嵌 AI 配圖，    │                                      │
│   點擊圖可直接重畫提示詞）                 │  [⚠ 主文已更新，點此依最新主文重寫]   │
│                                          │  ──────────────────────────────────  │
│                                          │  [IG (2)] [Threads (1)] [FB] [小紅書] │
│                                          │  ┌────────────────────────────────┐  │
│                                          │  │ 本平台帳號：@b100.hk @b100.edit │  │
│                                          │  │                                │  │
│                                          │  │ （可編輯平台導流文案）           │  │
│                                          │  │                                │  │
│                                          │  │ 312 字         [📋 複製] [✨重寫] │  │
│                                          │  └────────────────────────────────┘  │
│                                          │  排期：◉ 跟隨主文 (10:00)             │
│                                          │       ○ 錯峰延後 [+2h ▾]             │
├──────────────────────────────────────────┴──────────────────────────────────────┤
│ [駁回並填寫理由]        未儲存變更 · 主文自動發佈(Beauty100)  [儲存草稿] [一鍵全部通過並排期 ✓] │
└─────────────────────────────────────────────────────────────────────────────────┘
```

**關鍵 UX 改進點**：
- **單次進入、全盤審完**：總編輯不需要在「社媒審核室」與「官網長文審核室」之間跳來跳去。
- **獨立重寫不互傷**：
  - 按左欄「AI 重寫主文」→ 只重寫主站長文，右欄分組顯示橙色提示條「主文已更新，可一鍵重寫所有分組」，不粗暴洗掉營運已手工微調的社媒稿。
  - 按右欄「✨ 依本組標籤重寫」→ 只針對**目前選中的這一個分組**重新生成各平台文案，完全不影響主站長文與其他分組。
- **SEO 技術細節收進抽屜**：Meta Title / Description / Slug / Canonical / JSON-LD / 版本歷史收合於頂部「SEO 預檢」按鈕抽屜，讓日常編輯區保持純淨。

---

### 5.4 頁面 3：官網站點設定（主站固定標籤配置）

在 `SiteDetailView`（基本與發佈設定）與 `SiteWizard`（接入新站）：
- 取代舊的複選 `DomainPicker`（只能選美妝/時尚），改為**「主站固定標籤（單選，必填）」**：
  - 從 `content_tags (kind='site_primary')` 渲染標籤膠囊（例如 `美妝`、`時尚`、`生活`、`醫美`、`育兒`），管理員可於末尾按 `＋ 新增主站標籤`。
  - 明確提示語：*「每個主站固定配置 1 個主題標籤。所有綁定此站的社媒分組都會自動鎖定繼承此標籤，不可在分組內刪除。」*
- 同步加入站點層控制項：
  - **每日主文自動上限**（預設 `3 篇/日`，0 = 不限）。
  - **選題適配規則**（選填文字欄，例如 Attitude 填「僅接青少年暗瘡、控油與平價溫和保養，排除熟齡專櫃抗老」）。
- 在 `SiteListView` 站點卡片頂部直接顯示主站固定標籤徽章（`🔒 美妝`），以及「已綁定 N 個社媒分組」。

---

### 5.5 頁面 4：賬號分組抽屜（`GroupManagerSheet`）

在「賬號分組 → 管理分組 → 頁籤 1：基本與產稿規則」：

```
┌──────────────────────────────────────────────────────────┐
│ 1. 綁定主站（必填）                                        │
│    [ Beauty100 · beauty100.hk                         ▾ ] │
├──────────────────────────────────────────────────────────┤
│ 2. 分組標籤（決定 AI 改寫社媒分流文案的角度與受眾）           │
│                                                          │
│    主站固定標籤（自動繼承，不可修改）                        │
│    [ 🔒 美妝 · 來自 Beauty100 ]                            │
│                                                          │
│    分組自訂標籤（可增刪，建議 1–4 個）                       │
│    [ #零成本習慣 × ] [ #香港女生日常 × ] [ #省錢生活 × ]     │
│    [ 輸入新標籤按 Enter 加入...              ] [ ＋ 加入 ]  │
│    常用推薦：+ 成分實測  + 專櫃平替  + 敏感肌  + 職場通勤    │
│                                                          │
│    💡 AI 分流預覽：                                        │
│    每當 Beauty100 產出主站文章，AI 會以「美妝 + 零成本習慣   │
│    + 香港女生日常 + 省錢生活」角度，為本組 IG / FB 重寫文案。 │
├──────────────────────────────────────────────────────────┤
│ 3. 每日生成分流篇數：[跟隨主站] [1篇] [2篇] [3篇] [5篇] [自訂]│
│    預設錯峰時間：[與主文同時] [+30分鐘] [+2小時] [自訂]      │
├──────────────────────────────────────────────────────────┤
│ 4. 本組推廣導流連結（選填，僅注入本組社媒文案，不改主站文章） │
│    [ https://...                             ] [重新分析] │
└──────────────────────────────────────────────────────────┘
```

**邊界交互規範**：
- 當切換「綁定主站」時（例如從 `Beauty100` 換成一個 `時尚` 站），鎖定標籤即時變為 `[ 🔒 時尚 ]`，若分組自訂標籤內有與新主站固定標籤重名者自動去重。
- 儲存修改「分組自訂標籤」後，彈出輕量提示：*「新標籤將套用於後續生成；是否要將本組目前待審的 N 篇社媒分流標記為建議重寫？」*（讓營運自行決定，不強制消耗大量 Token）。

---

### 5.6 頁面 5：其他模組同步視覺升級要點

1. **內容熱點（`RadarView`）＆ 貼上熱點（`QuickPasteHotspotDialog`）**：
   - 熱點卡片新增自動分類標籤（如 `美妝`）與「已生成主站：Beauty100（2 組）」徽章。
   - 「✨ 幫我寫稿」改為選取**目標主站（可單選或多選）**，選完主站下方即時顯示「將同步產生分流的分組：Beauty100 美妝組、Beauty100 生活組」，不再出現寫死的兩站下拉選單。
2. **內容排期（`CalendarView`）**：
   - 每張日曆卡片代表「主文 + 分組排程」，左側色條區分站點，卡片內顯示 `官網 10:00` 及各分組時間（若錯峰則分別列出）。
   - 拖曳改期時，呼叫統一 API 同步更新主站文章與所屬未發佈分組的排期（保留原本錯峰差值）。
3. **發佈助手（`PublishAssistantSheet`）**：
   - 頂部顯示「主站文章狀態（自動發佈時間 / 手動回填網址框）」＋ 統一 AI 圖素材帶。
   - 下方新增「分組切換 Pill（`美妝組 2/4`｜`生活組 0/2`）」，讓營運在同一個右側抽屜內，一口氣把同一篇文章底下所有分組的社媒帳號複製、貼上並打勾完成。

---

## 六、舊資料遷移與無痛上線策略

因當前系統已有線上待審資料（如圖 1/2 中累積的 50+ 篇舊稿與已發佈紀錄），大改必須遵守**「歷史資料可讀不炸、新資料走純淨 V2」**原則：

1. **站點標籤遷移（Migration 自動回填）**：
   - 預置 `content_tags` 種子資料：`site_primary`（`美妝`、`時尚`、`生活`、`醫美`）與常用 `group_angle` 標籤。
   - 將既有 `content_sites.domains[1]` 自動轉為 `primary_tag`（`beauty → 美妝`、`fashion → 時尚`；`Beauty100` 與 `Attitude` 均設為 `美妝`）。
2. **歷史稿件去重與關聯回填**：
   - 既有 `content_social_site_articles` 中的 `(post_id, article_id)` 關聯，回填至 `content_social_posts.article_id` 與 `content_articles.event_id`（透過 `post.event_id` 反填），並將對應文章標記 `origin = 'hotspot'`。
   - 針對圖 1/2 已產生的重複待審文章（同 `event_id` 同 `site_id` 已有兩篇以上 `pending_review`）：提供一次性維運腳本（Dry-run 預覽 + 確認執行），保留最新/品質較佳的 1 篇作為主文，把同熱點其他組的 `content_social_posts.article_id` 改指到該保留主文，並將多餘的重複待審 `content_articles` 標為 `cancelled`（不硬刪，保留稽核軌跡），再套上 `UNIQUE (event_id, site_id)` 索引！
3. **舊 `group_id = null` Legacy 稿件**：
   - 僅保留於「全部內容 → 歷史紀錄」可檢視，不再參與 V2 自動生成或合併計算。
4. **分階段灰度驗證**：
   - 先部署 DB Migration（加法相容）與歷史去重預檢 → 再部署 Edge Functions（雙讀、新寫走 V2）→ 再部署前端 V2 UI → 最後執行舊程式碼清理（移除 `GroupEditorDialog.tsx`、`contentSocialEnrich.ts` 舊反向邏輯、`ArticleStudioView.tsx` 獨立路由等）。
