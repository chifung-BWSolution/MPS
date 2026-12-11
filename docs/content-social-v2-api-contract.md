# 社媒自動化營運 V2 · 後端 API 契約與實作約定

> 對應設計書：`docs/content-social-v2-design.md`
> 對應清單：`docs/content-social-v2-checklist.md`
> 狀態：DB Migration **已套用至遠端**（20261208090000–20261208094000）
> 本文件是前後端對接的唯一契約；型別以 `src/lib/contentWorkbench.ts` 為準。

---

## 0. 現況與紅線

- 遠端 DB 已具備：`content_tags`、`content_sites.primary_tag/daily_article_limit/site_fit_rules/default_promotion_url`、`content_social_groups.group_tags/group_angle_note/daily_distribution_limit/default_delay_minutes`、`content_articles.origin/event_id/primary_tag_snapshot/media_manifest/generation_meta`、`content_social_posts.tags_snapshot/is_stale/rejection_reason/derive_generation_meta`、`content_hot_events.matched_tags`，以及兩個部分唯一索引。
- 遠端是 **正式站**，不要手動改 DB，不要 `db push`，不要部署 Edge Function（由 Lead 統一部署）。
- 既有資料：2 個站（都 `primary_tag = 美妝`）、3 個組、49 篇待審主文、51 篇已關聯分流包、4 篇歷史重複稿已 `cancelled`。
- 舊版流程（生成社媒稿 → 反寫官網文章）保留給歷史資料讀取；**新流程一律走 Stage 1 主文 → Stage 2 分組分流**。
- 不得破壞既有 action：`list / create_event / generate_now / review / mark / schedule_post / regenerate_content / generate_media / update_post / update_target / social_package / delivery / import_events / auto_tick …`。

---

## 1. 新增 action（`content-social`）

所有回應沿用 `{ ok: true, data }` / `{ ok: false, code, error }`。
權限沿用 `ACTION_PERMISSIONS`：讀取類 `view`，寫入類 `write`，審核類 `approve`。

| action | 權限 | 用途 |
|---|---|---|
| `workbench_list` | view | 今日待辦單一聚合查詢（唯一資料源） |
| `studio_detail` | view | 統一審核工作室完整資料（主文＋全部分組） |
| `review_package` | approve | 主文＋分組的批准／駁回／一鍵排期 |
| `reschedule_package` | approve | 主文與分組排期同步平移（日曆拖曳） |
| `derive_for_article` | write | 依主文與分組標籤生成／重寫分流包 |
| `update_group` | write | 分組標籤與規則的防呆寫入（可選，前端可沿用直連） |

### 1.1 `workbench_list`

請求：

```json
{
  "action": "workbench_list",
  "tab": "review | publish | published | issues | all",
  "site_id": "all | <site_id>",
  "primary_tag": "all | 美妝",
  "origin": "all | hotspot | seo_keyword | manual",
  "overdue_only": false,
  "search": "",
  "page": 1,
  "page_size": 20
}
```

回傳 `data: WorkbenchListResponse`（見 `src/lib/contentWorkbench.ts`）：

```ts
{
  items: WorkbenchPackage[],          // 1 筆 = 1 個「主文內容包」
  legacy_posts: WorkbenchLegacyPost[],// article_id 為空的舊社媒稿（只放在 tab=all）
  counts: { review, publish, published, issues, overdue48h }, // 精確、去重、不受分頁影響
  total, page, page_size, has_more, generated_at,
  filters: { tab, site_id, primary_tag, origin, overdue_only, search }
}
```

`WorkbenchPackage` 重點：

- `article_id / title / excerpt / status / scheduled_publish_at / live_url / rejection_reason`
- `site: { id, name, primary_tag, primary_tag_color, channel_mode, channel_label, daily_article_limit, bound_group_count }`
- `cover_url`：只簽**封面 1 張**（批次 `createSignedUrls`），不得逐張簽；`cover_generating` 由 `media_manifest` 的 cover slot 推導。
- `event: { id, title, url } | null`（`origin = hotspot` 時必有）
- `keyword: { id, text } | null`
- `distributions[]`：該主文底下所有 `content_social_posts`（`article_id = 主文 id`，依組名排序），每筆：
  `post_id, group_id, group_name, locked_tag, group_tags, status, is_stale, scheduled_at, rejection_reason, platforms[]`；
  `platforms[] = { platform, done, total, failed }`（由 `content_social_targets` 聚合）。
- **不得回傳 `body_md / body_html`**；不得對 300 篇逐篇簽圖。

計數規則（唯一口徑）：

- `review` = 主文 `status ∈ {pending_review, changes_requested}` 且 `deleted_at IS NULL`
- `publish` = 主文 `status ∈ {approved, scheduled, publishing}`
- `published` = 主文 `status ∈ {published, manual_done, draft_published}`
- `issues` = 主文 `status ∈ {publish_failed, verify_failed}` **＋** 有 `failed` 分流包的主文（不重複計同一主文）
- `overdue48h` = 主文 `status ∈ {pending_review, changes_requested}` 且 `created_at < now() - interval '48 hours'`
- `tab` 過濾套用在 `items`；`counts` 永遠是**全站全量**（不受 tab/site/tag 篩選影響），避免切換頁籤數字亂跳。
- 分頁以主文為單位（`page_size` 預設 20、上限 50）。
- `origin` 篩選：`seo_keyword`／`manual` 主文原則上沒有 `distributions`，卡片顯示「＋ 派發到社媒分組」。
- `legacy_posts` 只查 `content_social_posts.article_id IS NULL` 且 `group_id IS NULL` 的舊稿，上限 10 筆，附 `account_count/published_count`。

### 1.2 `studio_detail`

請求：`{ "action": "studio_detail", "article_id": "...", "post_id": "..." }`（二擇一；`post_id` 用於舊深連結，後端以 `posts.article_id` 反查主文，查不到再走 `content_social_site_articles` 橋接）。

回傳 `data: StudioDetail`（見 `src/lib/contentWorkbench.ts`）：

- `article`：完整 `content_articles` 資料列（含 `body_md/body_html/meta_*/canonical/checks/version/...`）。
- `site`：`{ id, name, primary_tag, primary_tag_color, publish_mode, adapter, channel_mode, channel_label, manual_publish_url, default_promotion_url }`。
- `event`、`keyword`。
- `media_manifest`：主文配圖 manifest，所有 slot 補 `signed_url`（`attachSignedMedia` 同款邏輯，但對象是 `article.media_manifest`）；`cover_url` 直接給 UI。
- `distributions[]`：主文底下**全部**分組分流包（含未就緒），每筆附 `locked_tag`（以站點當下 `primary_tag` 為準）、`group_tags`（以分組當下 `group_tags` 為準，非 snapshot）、`group_angle_note`、`promotion_url`、`promotion_status`（`none|pending|ready|failed`，由 `promotion_plan`/`promotion_analysis_error` 推導）、`targets[]` 完整平台文案與帳號。
- `revisions`：最近 10 筆版本摘要（`content_article_revisions`，只回 `id/version/actor_id/created_at`）。
- `publish_logs`：最近 20 筆（沿用 `ContentPublishLog`）。
- `can: { write, approve }`：依目前使用者權限。
- 查無主文 → 404 `article_not_found`。

### 1.3 `review_package`

請求：

```json
{
  "action": "review_package",
  "article_id": "uuid",
  "decision": "approve | reject",
  "scheduled_at": "ISO | null",
  "include_distributions": true,
  "post_ids": ["可選，只處理指定分組"],
  "reason": "reject 時必填"
}
```

行為：

- **approve**：
  1. 沿用既有 `content-publish` 流程做 preflight（`callContentPublish({ action: 'preflight' })`）並批准主文 `T`；`T` = 請求 `scheduled_at` → 文章既有 `scheduled_publish_at` → `now + 1h`。
  2. 同步 approve + 排期主文：`pending_review/changes_requested → approved`，再 `approved → confirm`（沿用 `callContentPublish` 與 `scheduleAutoArticles` 的 req 轉發）。
  3. `include_distributions !== false` 時，對每個就緒分組（`pending_review / changes_requested`，`post_ids` 有帶則只處理指定者）：
     - 排期 = `computeGroupScheduledAt(T, group.default_delay_minutes)`
     - 狀態 → `approved`（`scheduled_at` 有值則 `scheduled`），寫 `approved_at/reviewer_id`，清空 `rejection_reason`
  4. 呼叫 `syncSocialCopiesForArticle(articleId)` 把主文預定／真實網址同步到全部分組。
  5. 回傳 `ReviewPackageResult`；任何分組失敗只進 `warnings[]`，**不得**讓已批准的主文回滾成未知狀態。
- **reject**：主文 `status → changes_requested`、`reason = reason`；分組 `status → changes_requested`、`rejection_reason = reason`；不呼叫 content-publish 的 reject（主文在 content_articles）。
- 需要具名 reviewer（沿用 `requireActor` 規則）；service_role 不能代替總編輯。

### 1.4 `reschedule_package`

請求：

```json
{
  "action": "reschedule_package",
  "article_id": "uuid | null",
  "post_id": "uuid | null",
  "scheduled_at": "ISO | null",
  "sync_distributions": true
}
```

- 只傳 `post_id`：維持舊行為（只改該分流包排期，但檢核 `scheduled_at >= article.scheduled_publish_at`，違反回 409 `before_article`）。
- 傳 `article_id`：用 `content-publish:reschedule`（先 preflight 取 version）改主文排期；`sync_distributions` 為 true 時，把每個**未發佈**分組排期平移到 `新主文時間 + default_delay_minutes`（保留錯峰差值），已發佈／發佈中的分組不動並寫 warning。
- 回傳 `ReschedulePackageResult`。

### 1.5 `derive_for_article`

請求：`{ "action": "derive_for_article", "article_id": "...", "group_ids": ["可選"], "stale_only": false }`

- 主文狀態限制：`draft / pending_review / changes_requested / approved / scheduled`；`published` 後仍允許（用於補派發），但不得改寫已 `published` 的分組。
- 目標分組：`content_social_groups.target_site_id = article.site_id AND archived = false`；`group_ids` 有帶則只處理指定組。
- 每組：
  - 已有分流包且 `is_stale = false` 且 `stale_only` → skip（原因 `up_to_date`）。
  - 已有分流包 → Stage 2 重寫平台文案（沿用既有 `insertTargetsForAccounts` 的 upsert 規則：`published` target 不動），`is_stale = false`，更新 `tags_snapshot`。
  - 沒有分流包 → 新建：`article_id/group_id/event_id/title/status='pending_review'/tags_snapshot/generator/media_manifest 空槽`；`status='pending_review'`；排期為 null（等主文排期）。
  - 該組沒有可用帳號 → skip（原因 `no_accounts`）。
- Stage 2 文案來自新函式 `deriveGroupSocialCopies`（見 §3），**不再產生第二篇長文**；`content_social_posts.body_md` 留空（或存 Stage 2 的簡短摘要），長文／配圖一律讀主文。
- 完成後 `syncSocialCopiesForArticle(article.id)`。
- 回傳 `DeriveForArticleResult`。

### 1.6 `update_group`

請求：`{ "action": "update_group", "group_id": "...", ...UpdateGroupInput }`

- `group_tags` 以 `sanitizeGroupTags(site.primary_tag, group_tags)` 清洗；不可包含主站固定標籤（自動剔除，不算錯誤）。
- `target_site_id` 若要改，必須是 active 且設有 `primary_tag` 的站點；改站點時同時從 `group_tags` 剔除新主站標籤。
- `daily_distribution_limit` 夾在 0–100；`default_delay_minutes` 夾在 0–1440。
- `promotion_url` 沿用 `normalizePromotionUrl`；變更時清空 `promotion_plan/analyzed_at/error`。
- 可選參數 `mark_stale`：true 時把該組待審分流包 `is_stale = true`。
- 回傳清洗後的分組資料。

---

## 2. 生成流水線（Stage 1 → Stage 2）

`create_event` / `generate_now` / `auto_tick` 改走 `generateForEventV2`（新檔 `supabase/functions/_shared/contentSocialPipeline.ts` 或 index.ts 內新函式；不要改壞舊 action 契約）：

1. **主站選擇**
   - 手動：請求可帶 `site_ids: string[]`（新）或舊 `site_id`（單一）。
   - 自動：讀 `event.matched_tags`；空陣列時呼叫新 `classifyEventPrimaryTags(event, activePrimaryTags)` 並回寫 `content_hot_events.matched_tags`。
   - 候選站點 = `status='active'` 且 `primary_tag ∈ matched_tags`（`matched_tags` 仍偏空時退回全部 active 站）。
   - `daily_article_limit > 0` 時，計算該站今日已建主文數（`origin='hotspot'`，HKT 當日），滿額跳過。
   - 同主標籤多站（例如兩個美妝站）或有 `site_fit_rules` 時，先用 `checkSiteAudienceFit(event, site)` 判斷；不適配跳過並記錄。只有 1 站且無 fit rules 時不呼叫，省 Token。
2. **Stage 1 主文**
   - 若 `(event_id, site_id)` 已有有效主文 → 直接複用。
   - 否則組 `ContentBrief`（沿用 `contentSocialEnrich.enrichSocialPost` 的 brief 組法：`editorial_profile.style`、`brand_voice`、`seo_defaults`、`site.primary_tag`、來源熱點題材）→ 呼叫 `generateSocialSiteArticle`。
   - 插入 `content_articles`：`origin='hotspot' / event_id / primary_tag_snapshot=site.primary_tag / status='pending_review' / media_manifest=空槽 / generation_meta={source:'hotspot_stage1', model, fit, event_title, site_primary_tag}`。
   - 主文配圖：`generate_media` 支援 `article_id`（見 §4），非同步 kick（`queue_missing: true`）；失敗不擋主文。
   - **不要**把分組 `promotion_url` 注入主文。
3. **Stage 2 分組分流**
   - 該主站下 `archived=false`、`target_site_id=site`、有可用帳號的組；`daily_distribution_limit > 0` 時控制今日承接數（以 `content_social_posts.created_at` HKT 當日、`article_id IS NOT NULL` 計）。
   - 每組呼叫 `deriveGroupSocialCopies`，寫 `content_social_posts(article_id, group_id, event_id, tags_snapshot, is_stale=false)` + `content_social_targets`。
   - 同時最多處理 1 個事件（沿用 auto_tick 現行節流）；`create_event` 同步等待全程，總時限 110 秒，超時未完成的分組留給 `derive_for_article` 或下次 tick，不得拋出半套錯誤。
   - 主文建立／複用後 enqueue `content_jobs(type='derive_social_distributions', payload={article_id, dedupe_key:'derive:{articleId}', only_missing:true})`；worker 只補缺的組，inline Stage 2 已建立的組不重寫。
4. **回傳**：`create_event` / `generate_now` 仍回 `{ event, posts[] }`（posts 為新分流包的 `SocialPostView`，`article_id` 有值）；新增 `articles[]` 方便前端提示，可選。
5. **舊 `enrich_social_post`**：新流程不再排入；`content-worker` 既有 handler 保留讀舊 job，不刪。

---

## 3. 新 LLM 函式（`_shared/contentSocialLlm.ts`）

```ts
export async function classifyEventPrimaryTags(
  event: { title: string; summary: string | null; url?: string | null },
  activePrimaryTags: string[],
): Promise<string[]>; // 只回傳標籤池內的值，空輸入回 []

export async function checkSiteAudienceFit(
  event: { title: string; summary: string | null },
  site: { name: string; primary_tag: string; site_fit_rules: string | null; audience: string; tone: string; summary?: string | null },
): Promise<{ fit: boolean; reason: string }>;

export interface DeriveGroupSocialCopiesInput {
  article: { title: string; excerpt: string | null; body_md: string; primary_tag: string };
  site: { id: string; name: string };
  group: { id: string; name: string; group_tags: string[]; group_angle_note: string | null };
  promotion: { url: string; plan: SocialPromotionPlan | null } | null;
  platforms: string[]; // instagram / threads / facebook / xiaohongshu / youtube
  eventTitle?: string | null;
  timeoutMs?: number;
}

export interface DeriveGroupSocialCopiesResult {
  copies: Record<string, string>;   // platform -> 文案（含 hashtags，可多段）
  usage: ContentLlmUsageInfo | null;
  model: string;
}

export async function deriveGroupSocialCopies(
  input: DeriveGroupSocialCopiesInput,
): Promise<DeriveGroupSocialCopiesResult>;
```

要求：

- 用既有 `postGemini`/Gemini 路徑（參考 `composeWithGrok` 的呼叫方式），不要引入新供應商。
- Prompt 必須包含：主文標題／摘要／正文精華、`鎖定主站標籤`、`分組自訂標籤`、`group_angle_note`、平台清單、推廣連結（只可出現在社媒文案，`appendPromotionLinkToCopy` 可複用）。
- 每個平台文案必須有明顯差異化（切角／語氣／受眾／結構），不得整段照抄主文，不得重複同一句開場；用香港書面語。
- 輸出 JSON：`{ "copies": { "instagram": "...", "threads": "..." } }`；缺平台時該平台退回 `article.excerpt`＋連結（前端要能渲染），不得整體失敗。
- 單次 timeout 45s；失敗拋 `SocialLlmError`，由呼叫端把該組 skip 並記錄，不影響其他組。

---

## 4. 主文配圖（`generate_media` 擴充）

- 請求新增 `article_id`（與 `post_id` 二擇一；兩個都有時以 `article_id` 為準）。
- 讀寫 `content_articles.media_manifest`；封面完成時同步 `content_articles.cover_asset_id`。
- `placeSlotInDocuments` 對 article 模式：把 `mps-asset:` 標記寫入該主文 `body_md`，並重算 `body_html`；**不再**同步寫入 post（post 不再存長文）。
- `queue_missing / resume_queue / failed_only / slot_id / prompt` 語義與舊版一致。
- 簽名 URL 邏輯不變（TTL 1h，bucket `content-assets`）。

---

## 5. 站點 API（`content-sites`）

- `upsert_settings` 接受的 patch 加入：`primary_tag`（必填、長度 1–20；須存在於 `content_tags(kind='site_primary')`；active 站不得清空）、`daily_article_limit`（0–50）、`site_fit_rules`（≤1000）、`default_promotion_url`（http(s)）。
- 解除 `domains` 僅允許 `beauty/fashion` 的驗證；`domains` 仍可讀寫但不再要求。
- 新 action：
  - `list_tags`：`{ action: "list_tags" }` → `{ tags: ContentTag[] }`（未歸檔，依 kind + label 排序）
  - `create_tag`：`{ action: "create_tag", label, kind, color_token?, prompt_hint? }` → `{ tag }`；label 重複回 `409 tag_exists`（同 kind）。權限 `manage_sites`。
- `analyze_site` 等既有 action 不動。

## 6. 文章編輯連動（`content-publish`）

- `save_draft` / `regenerate`（content-social）成功更新主文後：把該主文底下 `status NOT IN ('published','publishing','cancelled')` 的分流包設 `is_stale = true`（`content_social_posts`）。
- `syncSocialCopiesForArticle`：改查 `content_social_posts WHERE article_id = ?`（加 fallback 橋接），把主文 `live_url` 或預定網址寫入所有 target 的 `copy_text`（沿用現有替換邏輯），不再依賴 `content_social_site_articles`。
- `manual_publish` 成功後同樣觸發同步。
- `reschedule` 只改主文；分組同步由 `reschedule_package` 負責（content-publish 不需知道分組）。

## 7. Worker / 健康告警 / 日報

- `content-worker` 新增 `derive_social_distributions`：payload `{ article_id, group_ids?, stale_only?, dedupe_key }` → 直接呼叫與 `derive_for_article` 相同的服務函式（抽成 `_shared/contentSocialDerive.ts` 供 index 與 worker 共用）。
- `content-sources:health`：`review_overdue` 改算「逾期未審主文包」（`content_articles` pending_review/changes_requested 且 >48h，`deleted_at IS NULL`），另加 `overdue_group_posts`（`content_social_posts` pending_review 且 >48h）；不再用不存在的 `publish_failed` 社媒狀態。
- `content-digest`：統計加入 `master_articles_created / master_articles_published / social_derivations`，舊欄位保留。

## 8. 驗收指令

- `npx tsc --noEmit` 零錯誤
- `npm run build` 成功
- `node scripts/content-selftest.mjs` 全綠
- `node scripts/content-v2-selftest.mjs`（Lead 建立）
- 遠端只讀審計：`node scripts/content-remote-audit.mjs`
