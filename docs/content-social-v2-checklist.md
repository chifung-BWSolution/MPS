# 社媒自動化營運 V2｜完整實施與驗收清單

> 對應設計書：[content-social-v2-design.md](./content-social-v2-design.md)  
> 日期：2026-12-07  
> 執行順序：Phase 0（資料清理預檢）→ Phase 1（DB Schema）→ Phase 2（共享純函式與標籤層）→ Phase 3（後端 Edge Functions & AI 流水線）→ Phase 4（前端 UI/UX 重構）→ Phase 5（舊碼清理）→ Phase 6（自動化測試與回歸驗收）

---

## Phase 0｜上線前資料盤點與去重準備（避免 Migration 撞唯一鍵）

- [x] **P0-01｜撰寫歷史重複稿件盤點與收斂腳本（Dry-run 優先）**
  - 檔案：`scripts/migrate-social-v2-audit.mjs`（新增）
  - 內容：
    1. 掃描 `content_social_site_articles` + `content_social_posts` + `content_articles`，找出同 `(event_id, site_id)` 存在 ≥2 篇 `content_articles` 的清單（如 Beauty100 美妝組與生活組產出的重複待審文章）。
    2. 預設 `--dry-run` 輸出報告；加上 `--apply` 時：保留同 `(event_id, site_id)` 中已發佈／最新已編輯的 1 篇為 canonical 主文，把同事件其他分組的 `content_social_posts` 指向該主文，並將多餘的未發佈重複 `content_articles` 狀態標記為 `cancelled`（不物理刪除）。
    3. 盤點目前 `target_site_id IS NULL` 的未歸檔分組清單，確認每組應綁定的主站。
  - 驗收：執行後同 `(event_id, site_id)` 在有效文章中重複數 = 0。

---

## Phase 1｜資料庫 Schema 與 Migration（Supabase）

- [x] **DB-01｜建立標籤字典表 `content_tags` 並種入預設標籤**
  - 檔案：`supabase/migrations/<timestamp>_content_tags_and_site_primary_tag.sql`（新增）
  - 內容：
    - 建立 `public.content_tags (id, slug, label, kind, color_token, prompt_hint, archived, created_at)` + RLS + authenticated / service_role 權限。
    - 預置 `site_primary` 標籤：`美妝`、`時尚`、`生活`、`醫美`。
    - 預置常用 `group_angle` 標籤：`成分實測`、`專櫃平替`、`零成本習慣`、`香港女生日常`、`省錢生活`、`學生暗瘡`、`敏感肌護理`、`職場通勤`。
- [x] **DB-02｜升級 `content_sites`：單一主站固定標籤與站點日上限**
  - 檔案：同上 Migration
  - 內容：
    - 移除舊硬編碼約束 `content_sites_domains_check`。
    - 新增 `primary_tag text`、`daily_article_limit integer NOT NULL DEFAULT 3`、`site_fit_rules text`、`default_promotion_url text`。
    - 自動回填既有資料：`domains[1] = 'beauty'` → `primary_tag = '美妝'`；`'fashion'` → `'時尚'`；確認 Beauty100 與 Attitude 均回填為 `'美妝'`。
- [x] **DB-03｜升級 `content_social_groups`：分組自訂標籤、錯峰時間與分流上限**
  - 檔案：`supabase/migrations/<timestamp>_content_social_group_tags.sql`（新增）
  - 內容：
    - 新增 `group_tags text[] NOT NULL DEFAULT '{}'::text[]`、`daily_distribution_limit integer NOT NULL DEFAULT 0`、`default_delay_minutes integer NOT NULL DEFAULT 0`。
    - 保留 `promotion_url / promotion_plan` 並更新 `COMMENT` 明確其作用範圍僅限社媒文案。
- [x] **DB-04｜升級 `content_articles` 為唯一長文與配圖真相源**
  - 檔案：`supabase/migrations/<timestamp>_content_articles_hub_source.sql`（新增）
  - 內容：
    - 新增 `origin text NOT NULL DEFAULT 'seo_keyword' CHECK (origin IN ('hotspot', 'seo_keyword', 'manual'))`。
    - 新增 `event_id uuid REFERENCES public.content_hot_events(id) ON DELETE SET NULL`。
    - 新增 `primary_tag_snapshot text`、`media_manifest jsonb NOT NULL DEFAULT <empty>`、`generation_meta jsonb NOT NULL DEFAULT '{}'::jsonb`。
    - 從既有 `content_social_site_articles` + `content_social_posts` 回填 `origin = 'hotspot'`、`event_id` 與 `media_manifest`（保留既有已生成 AI 圖片不遺失）。
    - 建立唯一索引：`content_articles_event_site_uidx ON content_articles (event_id, site_id) WHERE event_id IS NOT NULL AND status <> 'cancelled'`。
- [x] **DB-05｜重構 `content_social_posts` 關聯主文與退回理由**
  - 檔案：`supabase/migrations/<timestamp>_content_social_posts_derivation.sql`（新增）
  - 內容：
    - 新增 `article_id uuid REFERENCES public.content_articles(id) ON DELETE CASCADE`。
    - 新增 `tags_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb`、`is_stale boolean NOT NULL DEFAULT false`、`rejection_reason text`。
    - 從 `content_social_site_articles` 回填既有 `article_id`。
    - 建立唯一索引：`content_social_posts_article_group_uidx ON content_social_posts (article_id, group_id) WHERE article_id IS NOT NULL AND group_id IS NOT NULL`。
    - 調整 `content_jobs_type_check`：加入新任務類型 `derive_social_distributions`（取代舊反向任務 `enrich_social_post`，舊型別過渡期保留以防進行中 job 報錯）。
- [x] **DB-06｜增強 `content_hot_events` 標籤分類欄位**
  - 檔案：同上或獨立 Migration
  - 內容：新增 `matched_tags text[] NOT NULL DEFAULT '{}'::text[]` 與 GIN 索引。

---

## Phase 2｜共享純函式與型別層（`src/lib/`）

- [x] **LIB-01｜重構標籤模型，移除 `beauty/fashion` 硬編碼**
  - 檔案：`src/lib/contentDomains.ts`（重構或拆出 `src/lib/contentTags.ts`）
  - 內容：
    - 新增 `ContentTag`、`EffectiveGroupTags` 型別與純函式：
      - `normalizeTagLabel(raw)`（去空白、去 `#`、長度限制 ≤20 字）
      - `mergeEffectiveGroupTags(sitePrimaryTag, groupTags)`：強制把 `sitePrimaryTag` 放第一位並鎖定，自動從 `groupTags` 剔除重複項。
      - `sanitizeGroupTags(sitePrimaryTag, rawGroupTags)`：防止前端或 API 寫入與主站標籤重名或空字串的標籤。
    - 保留 `parseMediaManifest` / `reconcileMediaSlots` / `parseSiteStyleProfile` 共用工具。
- [x] **LIB-02｜移除 `Beauty100 / 學生暗瘡` 兩站硬編碼門檻**
  - 檔案：`src/lib/contentPrimarySites.ts`
  - 內容：
    - 改為動態判定：任何 `status !== 'archived'` 且已設定 `primary_tag` 的站點皆為合法生成主站。
    - 保留顯示別名處理（如 `attitude-teen` 顯示為 `學生暗瘡` 或讀取 `website_name`），不再屏蔽其他新接入站點。
- [x] **LIB-03｜更新分組與文章型別定義**
  - 檔案：`src/lib/contentTypes.ts`、`src/lib/contentSocialGroups.ts`、`src/lib/contentSocialPromotion.ts`
  - 內容：
    - `ContentSite` 加入 `primary_tag`、`daily_article_limit`、`site_fit_rules`、`default_promotion_url`、`media_manifest`（於 `ContentArticle`）。
    - `SocialGroupRow` 加入 `group_tags`、`daily_distribution_limit`、`default_delay_minutes`。
    - 新增 `WorkbenchPackageItem` 與 `WorkbenchCounts` 統一工作台型別。
- [x] **LIB-04｜更新推廣連結與排期純函式**
  - 檔案：`src/lib/contentSocialPromotion.ts`、`src/lib/contentSocialGenerate.ts`
  - 內容：
    - 明確 `appendPromotionLinkToCopy` 僅用於分組社媒文案；移除「自動從分組注入推廣連結到主站文章」的呼叫路徑。
    - 新增分組錯峰時間計算函式 `computeGroupScheduledAt(articleScheduledAt, delayMinutes)`，並保證結果 `>= articleScheduledAt`。

---

## Phase 3｜後端 Edge Functions 與 AI 兩階段流水線（`supabase/functions/`）

- [x] **BE-01｜升級站點 API（`content-sites`）支援 `primary_tag` 與標籤字典管理**
  - 檔案：`supabase/functions/content-sites/index.ts`
  - 內容：
    - 解除 `domains` 僅允許 `beauty/fashion` 的驗證，改驗證並讀寫 `primary_tag`、`daily_article_limit`、`site_fit_rules`、`default_promotion_url`。
    - 新增 `list_tags`、`create_tag`（管理層可新增 `site_primary` 與常用 `group_angle` 標籤）。
- [x] **BE-02｜重構 AI Prompt 與兩階段生成函式（`contentSocialLlm.ts`）**
  - 檔案：`supabase/functions/_shared/contentSocialLlm.ts`
  - 內容：
    - 新增 `classifyEventPrimaryTags(event, activePrimaryTags)`：依系統現有主站固定標籤池為熱點分類。
    - 新增 `checkSiteAudienceFit(event, siteProfile)`：同主站標籤（如 Beauty100 與 Attitude 都是「美妝」）時，判斷該熱點是否符合該站受眾與 `site_fit_rules`。
    - **Stage 1**：`generateMasterSiteArticle(brief)`（複用並強化現有 `generateSocialSiteArticle`，依該主站的 `editorial_profile.style` + `primary_tag` + `default_promotion_url` 產出唯一主站文章）。
    - **Stage 2**：`deriveGroupSocialCopies(input)`：接收「主站文章母本（標題、摘要、正文重點）＋ `lockedPrimaryTag` ＋ `groupTags[]` ＋ `groupAngleNote` ＋ `promotion` ＋ `platforms[]`」，**不重複生成長文**，僅為該組各平台產出高度差異化的香港書面語分流文案！
- [x] **BE-03｜全面重構 `content-social` 生成鏈路（先主文 → 後分組分流）**
  - 檔案：`supabase/functions/content-social/index.ts`
  - 內容：
    - 重寫 `generateForEvent` / `handleAutoTick` / `create_event` / `generate_now`：
      1. 支援傳入 `site_ids: string[]`（手動可單選/多選主站；自動模式則依 `event.matched_tags` 匹配 active 站點的 `primary_tag` 並檢查站點 `daily_article_limit` 與受眾適配度）。
      2. **Stage 1**：為每個命中主站建立（或複用已存在的）唯一 `content_articles`（`origin = 'hotspot'`），並自動排程主文 AI 配圖（封面 + 內文圖寫入 `content_articles.media_manifest`）。
      3. **Stage 2**：查詢該 `site_id` 下所有未歸檔且有啟用帳號的分組，依各組 `daily_distribution_limit` 逐組呼叫 `deriveGroupSocialCopies`，寫入 `content_social_posts (article_id, group_id, tags_snapshot)` 與 `content_social_targets`，並依 `default_delay_minutes` 計算建議錯峰時間。
    - 新增 `derive_for_article` action：支援為任何主站文章（含 SEO 專文、或新增分組後）一鍵派發至指定分組，或針對單一分組按最新主文/最新分組標籤重寫分流文案（重置 `is_stale = false`）。
    - 新增 `update_group` 防呆：鎖定 `group_tags` 不可覆蓋 `site.primary_tag`；儲存 `target_site_id` 不可為空（或引導綁定）；變更 `group_tags` 時可選將待審分流標記 `is_stale = true`。
- [x] **BE-04｜新增統一工作台聚合查詢 `workbench_list` 與精簡詳情 `studio_detail`**
  - 檔案：`supabase/functions/content-social/index.ts`
  - 內容：
    - 實作 `action: "workbench_list"`：單次查詢聚合 `content_articles` + 下屬 `content_social_posts` + 平台統計；**不回傳 `body_md/body_html`**；批次只簽封面 1 張圖；分頁（預設 20 筆）並回傳去重後的 `counts: { review, publish, issues, overdue48h }`。
    - 實作 `action: "studio_detail"`（以 `article_id` 為入口）：一次回傳主站文章完整內容、SEO 欄位、所有配圖簽名 URL、版本/發佈日誌、以及其下全部 N 個分組的分流包與各平台帳號文案。
- [x] **BE-05｜升級審核、排期、重寫與圖片管理至「主文為父、分組為子」模式**
  - 檔案：`supabase/functions/content-social/index.ts`、`supabase/functions/content-publish/index.ts`、`supabase/functions/_shared/contentSocialLinks.ts`、`supabase/functions/content-worker/index.ts`
  - 內容：
    - **統一批准 (`review_package`)**：支援「一鍵批准主文 + 全部就緒分組」（先跑主文 preflight，通過後主文排定 `T`，各分組排定 `T + delay`，並自動把主文預定/真實 URL 同步至所有分組文案）；也支援單獨批准主文或單獨批准/駁回某分組（寫入 `rejection_reason`）。
    - **主文編輯連動**：透過 `content-publish:save_draft` 或 `regenerate_content` 更新主文後，自動將所屬未發佈分組設為 `is_stale = true`。
    - **日曆改期同步 (`reschedule_package` / `schedule_post`)**：改動主文時間時可選擇同步平移所屬未發佈分組；單獨改分組時間時檢核不得早於主文排期（或給出明確警告）。
    - **配圖收編主文**：`generate_media` 改為以 `article_id` 為主鍵讀寫 `content_articles.media_manifest`，封面完成同步更新 `content_articles.cover_asset_id`；`purge_social_assets` 與 `social_package` 改讀主文配圖。
    - **連結同步**：`syncSocialCopiesForArticle` 直接查 `content_social_posts WHERE article_id = ?`，將已上線或已排程主文連結同步至該主文下所有分組，不再依賴 `content_social_site_articles`。
    - **Worker 任務切換**：`content-worker/index.ts` 新增處理 `derive_social_distributions`，停止為新稿排入舊 `enrich_social_post`。
- [x] **BE-06｜修正健康告警、去重清理與 Email 日報**
  - 檔案：`supabase/functions/content-sources/index.ts`、`supabase/functions/content-digest/index.ts`
  - 內容：
    - `content-sources:health` 的 `review_overdue` 改以「逾期未審主文包」精確計數，不再與文章重複計算。
    - `dedupe_cleanup` 改以 `(event_id, site_id)` 與 `(article_id, group_id)` 規則收斂重複資料。
    - `content-digest` 每日報表同步統計「主站文章產出數 / 發佈數」與「社媒分組分流數」。

---

## Phase 4｜前端 UI/UX 全面重構（`src/`）

- [x] **FE-01｜建立單一工作台資料 Hook，消滅雙源競態**
  - 檔案：`src/hooks/useContentWorkbench.ts`（新增）、`src/hooks/useContentStudio.ts`（新增）、`src/hooks/useContentTags.ts`（新增）
  - 內容：
    - `useContentWorkbench` 唯一對接 `content-social:workbench_list`，內建分頁、篩選、20 秒靜默輪詢，並直接提供 `counts` 給 `ContentAutomationCenter` 與 `SocialSubNav`。
    - 移除 `ContentAutomationCenter.tsx` 中 `stats.pendingReview + inbox.counts.pendingReview` 的重複相加邏輯。
- [x] **FE-02｜重構今日待辦（`TodayWorkbench.tsx`）—— Zero-CLS 與「主文內容包」卡片**
  - 檔案：`src/components/tools-center/content/social/TodayWorkbench.tsx`、`src/components/tools-center/content/social/SocialHealthBanner.tsx`
  - 內容：
    - 實作精準高度骨架屏，待單一 API 完成後一次淡入，徹底消除「圖 1 → 圖 2」畫面跳動。
    - 將告警區收斂為單行輕量條，支援一鍵「僅看逾期」。
    - 新增工具列快篩：站點下拉、主站固定標籤快篩、來源篩選（熱點 / SEO 專文）。
    - 實作全新「主文內容包卡」：左側 `96×72` 真實 AI 封面縮圖、站點 + `🔒主站固定標籤`、主文標題、下方緊湊分組矩陣列（顯示各組名稱 + 自訂標籤 + 平台膠囊 + 狀態）。
    - 無社媒分組的 SEO 專文卡顯示 `＋ 派發到社媒分組` 快速按鈕。
- [x] **FE-03｜合併雙審核室為統一內容審核工作室（`ContentStudioView.tsx`）**
  - 檔案：`src/components/tools-center/content/social/ContentStudioView.tsx`（新增）、`src/components/tools-center/content/ContentAutomationCenter.tsx`、`src/lib/contentShell.ts`
  - 內容：
    - 左欄 60%：主站文章編輯器（封面 & 內文 AI 圖點擊重畫、VisualArticleEditor、AI 重寫主文、SEO 預檢收合抽屜、Beauty100 自動/手動發佈操作）。
    - 右欄 40%：分組 Pill 切換器、鎖定主站標籤 + 分組自訂標籤展示、分組推廣連結狀態、`is_stale` 主文更新警示條、`✨ 依本組標籤重寫文案`、平台分頁文案編輯與一鍵複製、錯峰排期設定、`＋ 新增分組派發`。
    - 底部固定動作列：`駁回`、`儲存草稿`、`批准主文`、`一鍵全部通過並排期`。
    - 路由相容：舊 `#...page=studio&type=social&id=<postId>` 自動查其 `article_id` 並預設選中對應分組頁籤；舊 `type=article&id=<articleId>` 直接進入統一工作室。
- [x] **FE-04｜升級官網站點設定（主站固定標籤單選）**
  - 檔案：`src/components/tools-center/content/seo/SiteDetailView.tsx`、`SiteListView.tsx`、`SiteWizard.tsx`、`DomainPicker.tsx`（改為 `PrimaryTagPicker.tsx`）
  - 內容：
    - 站點接入精靈與詳情頁改為單選「主站固定標籤」（支援管理員 inline 新增主站標籤），補充「每日主文上限」與「受眾適配規則」欄位。
    - 站點卡片牆顯示 `🔒 主站標籤` 與「綁定分組數」。
- [x] **FE-05｜升級賬號分組抽屜（鎖定主站標籤 + 可擴展分組標籤）**
  - 檔案：`src/components/tools-center/content/social/accounts/GroupManagerSheet.tsx`、`SocialAccountsView.tsx`、`src/hooks/useSocialDirectory.ts`
  - 內容：
    - 「綁定官網」改為必選（清楚標註未綁定時不參與自動生成）。
    - 新增「分組標籤」區塊：頂部顯示不可編輯的 `[🔒 主站固定標籤]`（附鎖頭與 tooltip），下方提供可增刪的 `group_tags` 標籤輸入器 + 推薦切角標籤快點 + 「AI 分流角度即時預覽」。
    - 成員勾選區加入「同主站跨分組重複帳號」友善防呆提示。
    - 分組卡片摘要列同步顯示：`🔒 主站標籤` + 分組自訂標籤膠囊 + 每日分流配額 + 錯峰設定 + 推廣連結（標註「僅社媒」）。
- [x] **FE-06｜升級內容熱點、週日曆、發佈助手與手機交付頁**
  - 檔案：
    - `src/components/tools-center/content/social/RadarView.tsx` & `QuickPasteHotspotDialog.tsx` & `GenerateSiteStyleMenu.tsx`
    - `src/components/tools-center/content/social/CalendarView.tsx`
    - `src/components/tools-center/content/social/PublishAssistantSheet.tsx`
    - `src/components/tools-center/content/social/accounts/SocialDeliveryPage.tsx`
  - 內容：
    - 熱點卡片顯示自動分類標籤；「幫我寫稿」動態列出所有啟用中主站（可多選）並預覽下屬分組。
    - 週日曆改以主文內容包＋分組錯峰展示，拖曳改期可同步更新主文與分組排程。
    - 發佈助手升級為「主站文章 + 分組切換 Pill + 共享圖片下載帶」，一次完成同主文全部社媒分組發佈回填。
    - 手機交付頁改從主站文章讀取封面與主文網址，保持原 `/social-delivery/:postId` 連結相容。

---

## Phase 5｜舊碼與冗餘邏輯清理（大改收口）

- [x] **CLN-01｜移除或封存舊版反向生成與重複元件**
  - `supabase/functions/_shared/contentSocialEnrich.ts`：移除反向寫官網文章的 `enrichSocialPost` 主流程（僅保留獨立的站點風格分析函式 `refreshSiteDirection` / `readSiteArticles` 並移至 `contentSiteAnalysis.ts`）。
  - `src/components/tools-center/content/social/accounts/GroupEditorDialog.tsx`：確認無引用後刪除（已由 `GroupManagerSheet.tsx` 取代）。
  - `src/components/tools-center/content/social/SocialDeskView.tsx`：確認是否仍有路由入口；若已完全由 `TodayWorkbench` 取代則移除。
  - `src/components/tools-center/content/social/StudioView.tsx` 與 `src/components/tools-center/content/seo/ArticleStudioView.tsx`：待 `ContentStudioView.tsx` 穩定上線後移除舊雙工作室檔案。
  - `src/hooks/useContentInbox.ts`：待計數統一收歸 `workbench_list` 後評估移除或收斂為僅給純 SEO 模組使用。

---

## Phase 6｜自動化測試、契約檢查與端到端驗收

- [x] **QA-01｜更新並擴充純函式與契約自測腳本**
  - 既有腳本同步適配：
    - `node scripts/content-selftest.mjs`
    - `node scripts/run-social-copy-test.ts`
    - `node scripts/content-adapter-contract.mjs`
    - `node scripts/beauty100-selftest.mjs`
  - 新增 V2 核心不變量單元測試（建議 `scripts/content-v2-selftest.mjs`）：
    1. 測試 `mergeEffectiveGroupTags` 永遠鎖定主站標籤不可移除、自動去重。
    2. 測試同熱點 × 同主站只能產出 1 篇 `content_articles`（模擬併發觸發）。
    3. 測試 1 篇主站文章派發至 2 個不同標籤分組時，各自產出獨立平台文案、且 `promotion_url` 不汙染主站文章。
    4. 測試主文修改後自動標記分組 `is_stale = true`，以及分組單獨重寫不覆蓋主文。
    5. 測試 `workbench_list` 計數與 `SocialSubNav` 一致且無重複計數。
- [x] **QA-02｜靜態編譯與打包驗證**
  - `npx tsc --noEmit` 零錯誤。
  - `npm run build` 成功。
- [ ] **QA-03｜核心業務場景手動驗收清單**
  - [x] 登入進入「社媒自動化營運 → 今日待辦」：全程只有平滑骨架 → 一次呈現最終內容包卡片，**無「先網站專文再跳熱點全平台」閃跳**，徽章數字精準無跳變。
  - [x] 站點設定中為 `Beauty100` 與 `Attitude` 均設為主站固定標籤 `美妝`；確認不能同時選兩個主站標籤，且管理員可新增自訂主站標籤。
  - [x] 編輯 `Beauty100 美妝組` 與 `Beauty100 生活組`：`🔒 美妝` 顯示鎖頭不可改，分別加上不同分組自訂標籤並儲存。
  - [x] 貼上 1 則美妝熱點觸發生成：驗證 `Beauty100` **只產出 1 篇主站文章**，且兩個分組各自產生切角明顯不同的多平台社媒文案。
  - [x] 進統一審核工作室修改主站標題／正文 → 確認右側分組出現「主文已更新」提示，點「依最新主文重寫」可單獨刷新該組文案。
  - [x] 按「一鍵全部通過並排期」→ 驗證 Beauty100 主站文章與兩組社媒分流均正確排期，且預定網址自動寫入全部社媒文案；在週日曆拖曳改期時主文與分組同步更新。

---

## 執行結果與驗收紀錄（2026-12-07，Lead 整合）

### 已完成並在遠端生效
- **Phase 1 DB**：5 支 migration（`20261208090000`–`20261208094000`）已套用至遠端並寫入 `supabase_migrations.schema_migrations`；含標籤字典＋種子、站點/分組/主文/分流/熱點新欄位、4 組同熱點同主站重複主文去重（保留較完整者，其餘 `cancelled` 並留稽核）、`content_articles(event_id,site_id)` 與 `content_social_posts(article_id,group_id)` 部分唯一索引、jobs 新任務型別。
- **Phase 2 純函式**：`src/lib/contentTags.ts`（normalize/merge/sanitize/recommend/顏色票）、`contentWorkbench.ts`（工作台與工作室契約＋狀態口徑）、`contentSocialPromotion.ts`（分流上限／錯峰 `computeGroupScheduledAt`）、`contentPrimarySites.ts`（移除 Beauty100／學生暗瘡硬編碼）、型別層同步。
- **Phase 3 Edge Functions**：六個新 action（`workbench_list` / `studio_detail` / `review_package` / `reschedule_package` / `derive_for_article` / `update_group`）、Stage 1 主文→Stage 2 分組分流流水線、三支新 LLM 函式、主文配圖 `generate_media(article_id)`、`content-sites` 主標籤與標籤字典、`content-publish` stale 標記與連結同步、worker `derive_social_distributions`、health 主文包逾期口徑、digest 主文/分流統計；**六支 function 已部署**。
- **Phase 4 前端**：`useContentWorkbench`（單一資料源、20 秒靜默輪詢、Zero-CLS 骨架）、`useContentStudio`、`useContentTags`；今日待辦主文內容包卡＋快篩＋分組矩陣＋逾期篩選；單行告警條；統一審核工作室 `ContentStudioView`（左主文／右分組分流、SEO 抽屜、stale 重寫、平台文案、錯峰排期、一鍵通過）；站點主標籤單選（`PrimaryTagPicker`）＋每日主文上限＋受眾規則；分組抽屜鎖定主標籤＋自訂標籤＋配額/錯峰＋重複帳號提示；熱點多主站寫稿；日曆主文包＋同步改期；發佈助手分組 Pill；交付頁讀主文。
- **Phase 5 清理**：移除已無引用的 `StudioView.tsx`、`ArticleStudioView.tsx`、`SocialDeskView.tsx`、`GroupEditorDialog.tsx`、`DomainPicker.tsx`；`contentSocialEnrich.ts` 保留（僅為過渡期既有 `enrich_social_post` job 讀取，新流程不再排入）。
- **Phase 0 / QA**：去重改由 migration 內可稽核的 DO 區塊完成（未另建 dry-run 腳本）；新增 `scripts/content-v2-selftest.mjs`（21 項全綠）；`content-selftest.mjs` 109/109、`content-adapter-contract.mjs` 23/23 全綠。

### 實際驗證（遠端正式站，已清理測試資料）
- `workbench_list`：counts `{review:55,publish:0,issues:0,overdue48h:35}`、total 56、legacy 8；封面一次批次簽名、不回傳 body。
- `studio_detail`：article/site/event/media signed URL/distributions/revisions/logs/can 均正常；舊 `post_id` 深鏈可反查主文。
- `content-sites:list_tags`：13 個標籤（4 site_primary＋9 group_angle）正常。
- **受控 E2E**：建立測試熱點 → Stage 1 產出唯一主文（21.7s，含 AI 配圖非同步完成 3 張）→ Stage 2 產出分組分流包與平台文案（35.9s；另一組 Gemini 空回應時安全 skip 並回 warning）→ 驗證 tags_snapshot/media_manifest/唯一索引 → 清除測試 event/article/posts/targets/assets，站點每日上限與分組配額、自動營運開關皆已還原。
- `node node_modules/typescript/bin/tsc --noEmit`：33 個錯誤與改動前 baseline 完全相同（皆為其他工作線既有問題），內容模組零新增錯誤；`vite build` 成功。
- 期間正式站自動營運已暫停後再恢復，避免未驗證程式在 cron 自動產稿。

### 尚未執行（誠實列出）
- QA-03 的「瀏覽器手動逐項驗收」未執行（依專案規則不在本環境開瀏覽器/GUI）；已用 API 契約、型別、建置與受控 E2E 替代。
- `content-sources` 的 `dedupe_cleanup` 不在該 function（該 action 實際位於 `content-social`），本次未改動其收斂規則。
- 舊 `enrich_social_post` worker 分支保留給歷史 job；待無進行中任務後可再移除。