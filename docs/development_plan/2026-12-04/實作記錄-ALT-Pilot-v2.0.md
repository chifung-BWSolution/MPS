# ALT Pilot v2.0 實作記錄

| 項目 | 內容 |
|---|---|
| 日期 | 2026-12-04 |
| 設計書 | `docs/development_plan/2026-12-04/PRD-ALT-Pilot-v2.0.md` |
| 執行清單 | `docs/development_plan/2026-12-04/執行清單-ALT-Pilot-v2.0.md` |
| 狀態 | 程式與測試完成；migration／部署／Publish／批量同步／`git push` 未執行（等待明確批准） |

> 本文件只記錄「實際寫了什麼、怎麼驗、還差什麼」。沒有執行的動作會明確列在
> 「未執行事項」，不把待批准項目寫成已完成。

---

## 1. 這次做了什麼

### P0 · 站點連線與診斷

- `supabase/functions/alt-pilot/guard.ts` 重寫：
  - HTML 改**串流累計位元組**，預設硬上限 **8MB**（`ALT_HTML_BYTE_LIMIT`／`alt_settings` 無關），
    超限立刻中止並關閉 reader，不再先 `arrayBuffer()` 整頁讀入記憶體。
  - `ALT_MAX_HTML_BYTES` 可調（512KB–16MB），預設 8MB；2MB 不再誤殺 4MB 的站。
  - 轉址上限提高到 5，**每一跳**都重做 allowlist、DNS 私人 IP 與公開位址檢查。
  - 錯誤全面改成分類代碼（見 §4）；`fetchPageHtml` 回傳 `hops`、`bytes`、`elapsedMs`。
  - 新增 `diagnoseSite()`：即使失敗也回傳逐跳資料，不再只有一個例外。
- `supabase/functions/alt-pilot/renderer.ts`：Browserless／Playwright 後備介面。
  - `ALT_RENDERER_URL`、`ALT_RENDERER_TOKEN` 設定；沒有 renderer 時明確回
    `RENDERER_NOT_CONFIGURED`，analyze 轉成 `JS_RENDER_REQUIRED`，不會回空的成功分析。
  - 渲染結果仍套用 HTML 大小上限、逾時與內容驗證。
- `src/lib/altDiagnostics.ts`：HTTP／DNS／TLS／逾時／大小／渲染的分類與修復建議；
  JS 空殼偵測（`__NEXT_DATA__`、`#root`、`framerusercontent` 等）與平台特徵判斷。
- 平台中繼資料改由頁面特徵重新核實（`detectPlatformFromHtml`），並在站點診斷面板
  顯示「站點主檔標記 vs 頁面特徵」不一致。
- 新增 `alt_site_targets`（站點 canonical URL、已審核 allowed hosts、真實平台、同步旗標）。
  站點 target 存在時，白名單**只信任它**，不會退回「所有已登記站點」。
- 超過 40 張圖：`analyzePage` 回傳整頁實例總數，analyze 支援 `image_offset`／`image_limit`
  窗口；UI 顯示「已建檔 X/Y」與「載入其餘 N 張」，不再靜默截斷。
  `alt_settings.max_images_per_run` 預設由 40 改為 300（migration 同步調整既有預設列）。

### P1 · ALT 精準度

- `src/lib/altPageParser.ts`：
  - 每張圖是**頁面實例**：`image_key`（`ik_` + 穩定雜湊）、`occurrence_index`、`dom_path`、
    `source_attributes`、`resolved_srcset`。同 URL 出現兩次＝兩個實例，不再被 URL 去重。
  - `context_before`／`context_after`：各最多 200 個 Unicode 字元、按詞邊界截斷，
    並保存實際長度；距離圖片超過 1500 字元的段落不列入局部上下文。
  - 局部證據（`local_evidence`）帶獨立 ID；全頁證據（`page_evidence`）每頁只建一次，
    所有圖片引用同一個 `page_evidence_id`。
  - 局部上下文不足時 `local_context_limited` 明確標示。
  - 裝飾圖原因（`decorative_reason`）與平台線索（`platform_hint`）。
- `src/lib/altEvidence.ts`：確定性（不呼叫模型）的全頁語意摘要：標題、章節、主題、受眾、
  意圖、實體、章節摘要；證據等級 high／medium／local_context_limited 只描述**來源**，
  不是模型自評分數。
- `src/lib/altKeywords.ts`：關鍵詞候選集，保留 `keyword`、`level`、`search_volume`、
  `target_page`、`source`；GSC 數字一律標成 `impressions`；先 canonical 精確匹配，
  再 path 匹配，最後才是站內相關詞；每個候選都有排序原因。
- `src/lib/altPrompt.ts`（Prompt v2）：把全頁證據 ID、局部證據 ID、關鍵詞候選 ID 放進 prompt；
  明確允許「不用關鍵詞」；輸出新增 `used_local_evidence_ids`、`used_page_evidence`、
  `used_keyword_candidate_ids`、`uncertainties`、`decorative_reason`。
- `src/lib/altQuality.ts`：新增非候選 SEO 詞、候選詞堆砌、多詞堆砌、重複詞、依賴視覺的
  指示語、通用詞（logo／banner）、emoji、引用不存在的證據 ID、全頁證據 ID 不符、
  decorative 未經 DOM 佐證等規則；硬規則仍然不可批准。
- UI：
  - `AltDetailDrawer`：前文 200／後文 200（含實際長度）、局部證據與使用標記、全頁證據、
    關鍵詞來源與 impressions、uncertainties、圖片實例與 DOM 路徑、平台映射與同步狀態。
  - `AltSuggestionRow`：顯示實例序號、「上下文不足」「裝飾圖」「可同步／不支援同步」標記。
  - `AltPilotPage` 全面改用 `image_key` 作為選取／詳情／合併的身分；同 URL 多實例不會互相覆蓋。

### P2 · 同步資料模型與唯讀預檢

- 新 migration：`supabase/migrations/20261204190000_alt_pilot_v2_sync.sql`
  （**已撰寫，未執行**）。
  - 新表 `alt_site_targets`、`alt_sync_jobs`、`alt_sync_items`，tenant/site RLS：
    authenticated 只讀、寫入只由 service role、anon 全無權限。
  - `alt_runs` 增加 `image_total`、`image_offset`、`image_limit`、`page_evidence`、
    `keyword_candidates`、`platform`、`site_target_id`、`render_mode`。
  - `alt_suggestions` 增加圖片實例、前後文、證據、關鍵詞、映射與同步欄位。
  - `UNIQUE(run_id, image_url)` 改為 `(run_id, image_key)`；既有列先用 `md5` 補
    `lk_` 開頭的穩定鍵，讓新唯一索引可建立。
  - 同步審計保留期獨立（預設 180 天，`ALT_SYNC_RETENTION_DAYS`），不隨 run 七日清除；
    before/after ALT 與外部 object ID 保存在 `alt_sync_items`，不保存 token。
- `supabase/functions/alt-pilot/siteTargetStore.ts`：站點 target 讀寫與驗證（禁止萬用字元、
  只接受 http/https canonical URL）。
- `supabase/functions/alt-pilot/syncService.ts`：
  - `preflight_sync`：只讀平台，產生目標物件、現有 ALT、新 ALT、mapping method、
    衝突與不支援原因；重複呼叫同一批會重用同一個 job（idempotency key）。
  - `sync_approved`：必須 `confirm: true`；只寫 ready／failed 項目；Framer 每頁最多
    Publish 一次；有任何未解決衝突不宣稱整頁成功。
  - `retry_sync_item`：先重新讀平台 ALT 驗 baseline，再單項重試。
  - `verify_sync`：平台 API 讀回與公開頁驗證**分開記錄**。
  - 一批最多 60 項；Shopify preflight 會共用 article／page 清單與檔名查詢結果。
  - `alt_suggestions` 會同步寫回 external object、mapping method、mapping status、baseline hash。
- Framer：
  - 抽出 `supabase/functions/_shared/framer-exec.ts` 共用執行器（open_project → exec →
    session cache／上限冷卻），`framer-mcp-sync` 已改为呼叫它，`alt-pilot` 使用同一套；
    沒有另造授權系統。
  - `src/lib/altFramerPrograms.ts`：唯讀 inventory、寫入、讀回三支 Plugin API 程式。
    寫入使用 `imageNode.backgroundImage.cloneWithAttributes({ altText })` 後
    `setAttributes({ backgroundImage })`；不支援的節點回 unsupported／ambiguous，不猜節點。
  - Publish 沿用 `src/lib/framerPublish.ts` 的既有程式與結果解析。
- Shopify：
  - 新增獨立 `supabase/functions/_shared/contentAdapters/shopifyAlt.ts`，不把文章建立
    adapter 當成圖片同步。
  - Files／媒體庫 → GraphQL `fileUpdate`；Blog 圖片 → article `body_html` 內對應
    `<img alt>`；Page 圖片 → page `body_html`；商品／theme／外部 CDN → unsupported。
  - token 使用既有 `content_site_credentials.kind = shopify_admin` 與 `contentVault`
    AES-256-GCM 解密，只以 `X-Shopify-Access-Token` 傳送。
- Edge Function 新增 actions：`diagnose_site`、`list_site_targets`、`save_site_target`、
  `preflight_sync`、`sync_approved`、`retry_sync_item`、`verify_sync`、`sync_job`。

### P3 · 受控寫入與驗證（程式完成，未對任何真實站點執行）

- 寫入前 baseline：`platform_current_alt` 與 `before_alt` 不同 → `conflict`，不覆蓋。
- 每個項目有 `idempotency_key`；部分成功可逐項重試；重複點擊由 job 狀態與 idempotency 擋住。
- Framer 寫入程式本身再驗一次 URL + ALT baseline，避免 preflight 後被別人改過。
- 寫入後平台讀回（Framer readback／Shopify API）與公開頁驗證分開保存。
- 映射不明／不支援的項目只出 CSV／手動指引，不自動亂寫。

---

## 2. 未執行事項（需要你明確批准或需要憑證／網路）

### 部署狀態（2026-12-04 21:2x 更新，已獲批准執行方案 A）

| 項目 | 狀態 |
|---|---|
| `20261204190000_alt_pilot_v2_sync.sql` | ✅ 已套用到 production（經 Management API，非 `db push`）；套用前已快照 alt_* 資料 |
| `alt-pilot` Edge Function | ✅ 已部署 v34（2026-12-04 13:34 UTC；含站點歸屬與別名提示修正） |
| 站點 target（BW 網域別名） | ✅ 已建立 2 筆（ws1、ws8），`sync_enabled=false`，只作分析／診斷白名單 |
| 前端 | ✅ 已 push（Vercel 自動部署） |
| Framer Publish／任何平台寫入 | ⛔ 未執行（`sync_enabled=false`，亦未按「確認同步」） |
| 76 站唯讀回歸 | ⏳ 未執行（需要外網與站點清單；本機可逐站診斷） |
| 30 張盲測 | ⏳ 未執行（需要真實 Vision 呼叫與人工標記；評分器已備好，見 §7） |
| production authenticated E2E | ⏳ 未執行（需要正式登入 JWT；請在 UI 用 admin 帳號試一次） |

### 部署順序（已完成的部分）

1. ~~審查並套用 `20261204190000_alt_pilot_v2_sync.sql`~~ ✅
2. ~~部署 `alt-pilot` Edge Function~~ ✅（`framer-mcp-sync` 行為不變，未重新部署）
3. ~~建置／push 前端~~ ✅
4. 第一個真實同步：指定測試站、單頁、單圖 → preflight → 確認 → 讀回 → 公開頁驗證。⏳

> 套用時修正了兩個只在真實 schema 才出現的問題：
> - `pg_attribute.attname` 是 `name` 型別，`array_agg` 要 cast `::text` 才能與 `text[]` 比較；
>   同時先用已知約束名 `alt_suggestions_run_id_image_url_key` 移除舊唯一鍵。
> - v1 的 `alt_settings.max_images_per_run` CHECK 是 1–200，300 會撞 constraint；
>   migration 先放寬成 1–500（只改 ALT 自己的設定表）。

---

## 2.1 生產修正：白名單與「URL → 站點」（2026-12-04）

### 現象

- 選單停在「Food Channels 開幕禮」，貼 `bwdesign-office.com/...` → 「此網域未登記」。
- 兩個頁籤都有大量站點無法分析。

### 根因

1. **白名單被下拉選單限制**：`analyze` 只用「目前選取的 site_id」載入 allowed hosts；
   貼其他已登記站點的 URL 一律被擋，與網域本身是否合法無關。
2. **production 仍是 v1**：`alt-pilot` 部署版本 31（2026-11-30），v2 程式與 migration 都未上線，
   所以「站點 target／allowed hosts」在 UI 根本存不進去。
3. **新網域確實未登記**：`bwdesign-office.com` 不在 `webandsystem_list`；
   `www.bwteam.com` 301 → `www.bwdesign.asia`（新主網域，也未登記）。
   這兩個一定要加入 allowed hosts 才會通，不是程式誤判。

### 修正

- Edge Function：
  - 白名單改成 **`ALT_ALLOWED_HOSTS` ＋ 全部已登記站點 ＋ 已審核 target 別名**，
    與下拉選單脫鉤；逐跳 allowlist／私人 IP 檢查沒有放寬。
  - 新增 **URL 優先的站點解析**（`resolveSiteContext`）：貼任何已登記站點的 URL，
    自動把 run／關鍵詞／target 記到正確站點；子網域取最長匹配。
  - `HOST_NOT_ALLOWED` 訊息會列出目前已登記網域樣本，讓使用者知道要加哪一個。
  - 站點盤點（discover）仍只列「這次選取站點」的頁面，不會因白名單變寬而混入其他站。
- 前端：分析前先以 URL 對應站點並自動切換下拉；對應不到時顯示提示。
- 資料：新增 2 筆已核實的 BW 網域別名（見 §3）。

### 生產驗證（唯讀／部署後）

- migration 後：7 張 `alt_*` 表、`alt_runs` 8 個新欄位、`alt_suggestions` 22 個新欄位、
  `(run_id,image_key)` 唯一索引、舊 `(run_id,image_url)` 約束已移除、
  206 筆舊資料 `image_key` 全部回填且無重複、`alt_settings.max_images_per_run=300`。
- 3 張新表 RLS 已啟用、只有 authenticated SELECT、anon 權限 0。
- `alt-pilot` v34 已包含 `diagnose_site`／`resolveSiteContext`／`loadRegisteredSites`；未登記但已加入 target 的新網域會歸屬到該 target 的站點，提示文字亦會說明「已用 allowed hosts 處理」。

### 回滾

- 程式：重新部署上一版 `alt-pilot`（v31）即可回到舊白名單邏輯。
- 資料：新增的 3 張表與欄位可保留（不影響 v1 程式）；如要完全回滾，見 §8。
- 站點 target：`update public.alt_site_targets set sync_enabled=false;` 已預設關閉；
  亦可刪除新增的 2 筆（不影響 `webandsystem_list`）。

---

## 2.2 其他未執行事項

| 項目 | 為什麼沒有做 |
|---|---|
| Framer Publish／任何平台寫入 | 未經批准不 Publish、不批量同步（站點 target 亦保持 `sync_enabled=false`） |
| 76 站唯讀回歸 | 需要外網與正式站點清單；本機可逐站診斷 |
| 30 張盲測 | 需要真實 Vision 呼叫與人工標記；評分器已備好（見 §7） |
| production authenticated E2E | 需要正式登入 JWT |
| 站點資料人工審核（Wine College、Foodchannels、其餘平台更正） | 屬資料審核；程式已支援 allowed hosts 與平台覆寫，但沒有替你核准任何網域 |

---

## 2.3 生成 ALT 的上下文鏈路（2026-12-04 稽核）

生成時實際送給模型的上下文：

1. **頁面**：URL／title／H1／H2／語言。
2. **全頁證據**：`page_evidence`（意圖、受眾、主題、實體、章節摘要）。
3. **頁面正文節錄**（最多 2400 字）。
4. **關鍵詞候選**：`source`、`search_volume`、GSC `impressions`、排序原因；可以完全不用。
5. **這張圖**：URL、檔名、頁首/主文/頁尾、第 N 個實例＋DOM path、現有 alt、
   最近標題、caption、前一段文字、前後各最多 200 字。
6. **局部證據**（有 ID）＋同頁其他圖片 ALT（避免重複）。
7. **圖片本身**：base64 送 Gemini `inline_data`／Grok `image_url`。

稽核發現並修正：

- v2 prompt 曾漏掉頁面正文摘要（只剩章節摘要，長文或無 H2 的頁面上下文變薄）
  → 已加回「頁面文字摘要」2400 字。
- 由歷史紀錄／重新載入後生成會丟失 heading／caption 證據：`alt_suggestions` 沒有
  獨立欄位存 `nearbyHeading`／`nearbyCaption`，而 Edge 每次都重建 evidence
  → 改為優先採用呼叫端帶回的 `local_evidence`，只在沒有時重建；`regenerate`
  亦由 evidence 補回 label。
- **舊 run 限制**：v2 之前建立的 run 沒有 `page_evidence`／`keyword_candidates`，
  舊 suggestions 也沒有 `context_before`／`context_after`；對舊 run 生成只有
  title／H1／H2 與 `context_excerpt`。請先「重新分析」該頁再生成。

部署：`alt-pilot` v35（純 Edge Function，無 DB 變更）。

---

## 3. 站點資料審核清單（需要在 UI 或 SQL 人工決定）

在「ALT Pilot → 站點連線與診斷 → 站點 target」逐站處理：

| 站點 | 建議 |
|---|---|
| `www.bwteam.com` → `www.bwdesign.asia` | ✅ 2026-12-04 已核實（301，`primary_domain_redirection`），已加入 ws1 的 allowed hosts |
| `brandingworks-office.com` → `www.bwoffice.asia` | ✅ 已核實（301，`primary_domain_redirection`），已加入 ws8 的 allowed hosts |
| `bwdesign-office.com` | ✅ live Framer 站（200）；已作為 ws8 的 allowed host（辦公室傢俬系列） |
| `www.winecollege.org` → `wine.education` | **先確認**是否認可的新站；未確認前不要加白名單 |
| `www.foodchannels-drink.com` → `riccardofranchini.com` | 異常轉址；**不可**加白名單，先查域名狀態 |
| `brandingworks-furniture.com`（HTML 約 4MB） | 8MB 串流上限已可處理；若仍超限再調 `ALT_MAX_HTML_BYTES` |
| `hkwinefestival.com`（404／store unavailable）、`beaute100.com`（403）、`www.vanillacatering.com`（502） | 屬站點本身狀態；診斷面板會分類，不會偽裝成功 |
| `bricklanegallery.com`、`bricklane.com.hk`（SPA） | 設定 `ALT_RENDERER_URL` 後重試 |
| 76 站平台標記 | 診斷面板會顯示頁面特徵；把 `framer`／`shopify`／`reedy` 更正到站點 target |

---

## 4. 錯誤碼

抓取與診斷（`AltFetchErrorCode`，顯示於站點診斷面板）：

| 代碼 | 分類 | 意義／處理 |
|---|---|---|
| `HOST_NOT_ALLOWED` | 網域白名單 | 站點未登記；先加 allowed hosts（或 `ALT_ALLOWED_HOSTS`） |
| `REDIRECT_HOST_NOT_ALLOWED` | 轉址 | 轉址終點未在白名單；確認是新網域後才加入 |
| `TOO_MANY_REDIRECTS` | 轉址 | 超過 5 跳；檢查 http→https／www 設定 |
| `HTML_TOO_LARGE` | 大小 | 超過 8MB；必要時調 `ALT_MAX_HTML_BYTES`（仍受硬上限） |
| `JS_RENDER_REQUIRED` | 渲染 | SPA 空殼；設定 `ALT_RENDERER_URL` |
| `RENDERER_NOT_CONFIGURED`／`RENDERER_FAILED` | 渲染 | 沒有設定或渲染服務失敗 |
| `UPSTREAM_HTTP_ERROR`／`UPSTREAM_FORBIDDEN`／`UPSTREAM_NOT_FOUND`／`UPSTREAM_RATE_LIMITED`／`UPSTREAM_UNAVAILABLE` | 上游 HTTP | 站方 4xx／5xx；403 不可繞過 |
| `DNS_OR_TLS_ERROR` | 網路 | DNS 或憑證失敗 |
| `TIMEOUT` | 網路 | 10 秒逾時 |
| `NOT_HTML` | 上游 HTTP | 目標不是 HTML |
| `INVALID_URL`／`INVALID_HOST`／`INVALID_IMAGE_URL` | URL | 使用者輸入錯誤 |
| `IMAGE_FETCH_FAILED`／`IMAGE_TOO_LARGE`／`IMAGE_UNSUPPORTED` | 圖片 | 圖片下載、6MB 上限、SVG／GIF 不處理 |

同步（API `code`）：

| 代碼 | 意義 |
|---|---|
| `sync_schema_missing` | 同步資料表／欄位尚未建立（跑 v2 migration） |
| `no_site_target`／`site_target_not_ready` | 站點 target 未建立或未開啟同步 |
| `nothing_to_sync`／`too_many_sync_items` | 沒有已批准項目／超過 60 項 |
| `framer_project_missing`／`shopify_shop_missing`／`shopify_credential_missing` | 平台設定不足 |
| `confirm_required` | 未帶 `confirm: true`，拒絕寫入 |
| `sync_in_progress` | 同一個 job 正在同步 |
| `item_conflict`／`item_unsupported` | 單項衝突或映射不支援，不自動覆蓋 |
| `platform_unsupported` | 平台暫不支援自動寫入（請用 CSV） |

---

## 5. Framer 設定（一次性）

1. 用既有「Framer OAuth」流程完成授權（`framer-oauth` function；token 存在
   `framer_oauth_connections` 並由既有 refresh／session cache 管理）。
2. 在「站點連線」把 `platform` 設為 `framer`，填 `framer_project_id`（或 project URL）。
3. 需要自動發佈時才開 `framer_publish_enabled`；每次同步**每頁最多 Publish 一次**。
4. 寫入方式：Plugin API `imageNode.backgroundImage.cloneWithAttributes({ altText })`
   → `setAttributes({ backgroundImage })`；節點沒有 `cloneWithAttributes` 或
   `setAttributes` 會被標為 ambiguous／unsupported，不會硬寫。
5. 第一次真實同步請只用指定測試站、單頁、單圖，並先看 preflight。

## 6. Shopify 設定（一次性）

1. 在 Shopify 後台建一個最小權限 Custom App，scopes 至少：
   `read_files, write_files, read_content, write_content`（依實際要更新的資源調整）。
2. 取得 Admin API access token，存到 `content_site_credentials`
   （`kind = shopify_admin`，以現有 content vault `CONTENT_VAULT_KEY` 加密），
   `site_id` 對應站點的 `website_profile_id`。
3. 站點 target 填 `shopify_shop_domain`（例如 `your-shop.myshopify.com`）。
4. 只支援：Files／媒體庫（GraphQL `fileUpdate`）、Blog article `body_html` 圖片、
   Page `body_html` 圖片。商品圖、theme、外部 CDN 一律 unsupported。
5. 同步後以 Admin API 讀回；公開頁驗證是另一個獨立步驟。

**Chrome 的用途**：只用於一次性 OAuth／Custom App 設定（開啟授權頁、建立 app）。
後續同步全部走官方 API；不讀 Cookie、不接 CDP、不靠畫面機器人。

---

## 7. 測試與指令

```bash
# 型別（src）
node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json

# 型別（Edge Functions；自動產生 Supabase／Deno stub，跑完刪除）
node scripts/typecheck-alt-edge.mjs

# 建置
node node_modules/vite/bin/vite.js build

# 單元測試（parser v2、證據、關鍵詞、品質、Framer 映射、Shopify adapter、同步判斷）
node scripts/run-alt-pilot-test.ts

# Edge Function 契約測試（8MB 串流、轉址鏈、錯誤分類、renderer、provider fallback）
node scripts/run-alt-pilot-contract-test.ts

# migration 靜態安全審查（v1 + v2）
node scripts/alt-sql-audit.mjs

# 30 張盲測評分（需要先產生 ALT 並整理 blind set；沒有檔案時會明確顯示「尚未執行」）
node scripts/run-alt-blind-test.ts path/to/blind-set.json

# production smoke（需要 JWT；預設只 analyze，不呼叫 LLM）
SUPABASE_URL=... SUPABASE_ANON_KEY=... ALT_USER_JWT=... node scripts/alt-pilot-production-smoke.mjs
```

盲測流程：在 ALT Pilot 產生 30 張 ALT → 匯出 JSON → 整理成 blind set（格式見
`scripts/run-alt-blind-test.ts` 開頭註解）→ 執行評分器；門檻是 30 張至少 24 張
免修改可批准。評分規則與 App 內完全一致，避免「測試很寬、上線很嚴」。

---

## 8. 回滾方式

| 情況 | 做法 |
|---|---|
| 功能要停用 | `update public.alt_settings set enabled = false where id = 'default';`（歷史保留） |
| 同步要停用（單站） | 站點 target `sync_enabled = false`；analytics／generate 不受影響 |
| Edge Function 回滾 | 重新部署上一版 `alt-pilot`／`framer-mcp-sync`；資料表保留不刪 |
| v2 migration 回滾 | 先停用同步，再視需要 drop 三個新表與新欄位。**不建議**直接 drop：`alt_sync_items` 是同步審計，刪掉就失去 before/after 與外部 ID |
| v1 唯一鍵回滾 | 若真的要回到 `UNIQUE(run_id, image_url)`，必須先處理同 URL 多實例（會刪資料），不建議 |
| 憑證問題 | `CONTENT_VAULT_KEY` 輪換會讓既有 Shopify 密文失效，需重新儲存 token（沿用 content vault 既有行為） |

---

## 9. 安全與憑證檢查（本次程式）

- 前端只透過 Edge Function 呼叫平台 API；token 不進前端回應、不進 CSV、
  不寫 localStorage／sessionStorage。
- `alt_sync_items`／`alt_sync_jobs`／`alt_site_targets` 沒有 token 欄位；
  `content_site_credentials` 只存密文。
- log 只記錄錯誤訊息與 object ID，不記錄 token（Shopify adapter 只把 token 放 header）。
- 平台寫入需要管理權限（`canManageAltPilot`）；preflight 只需登入。
- SSRF 防護沒有為了成功率放寬：每一跳都驗 allowlist、私人 IP 與公開位址。

---

## 10. 已知限制

1. **Framer 節點可見性**：inventory 依賴 Plugin API 是否把圖片暴露成 `backgroundImage`
   （亦會嘗試 `image`／`fill`／`getAttributes`）。preflight 會回報 probe（找到幾個節點、
   哪些屬性）與警告；如果專案完全讀不到圖片，所有項目會標 unsupported，不會亂寫。
2. **Shopify 範圍**：只處理 Files／article `body_html`／page `body_html`。商品圖、theme、
   外部 CDN 一律 unsupported；Files 更新需要 `write_files` 權限。
3. **Framer session 限制**：沿用既有 9 個 slot 與上限冷卻；同時大量同步會排隊或收到
   session limit 訊息，介面會顯示原因，不會假裝成功。
4. **公開頁驗證**：需要頁面可被目前機器抓取（同一套 allowlist／SSR 防護）；SPA 站需要
   renderer，否則公開頁驗證會標 failed 而不是 matched。
5. **批准權限**：批准本身是 authenticated 的 RLS update；自動寫入另外要求管理權限，
   且 preflight 會在伺服器端排除有 hard issue 的 ALT，不只靠 UI 停用按鈕。
6. **大量圖片**：`alt_settings.max_images_per_run` 預設 300，analyze 窗口預設 120；
   其餘要按「載入其餘 N 張」才會建檔，UI 會顯示已建檔／總數，避免一次誤觸就把整頁
   送去 Vision。
7. **尚未驗證**：30 張盲測、76 站回歸、production E2E 與任何真實平台寫入都還沒跑；
   第一次真實同步請照 §2 的順序與單頁單圖原則。

---

## 11. 變更檔案
```
supabase/functions/alt-pilot/guard.ts                 8MB 串流／轉址鏈／錯誤碼／diagnoseSite
supabase/functions/alt-pilot/renderer.ts              Browserless／Playwright 後備（新）
supabase/functions/alt-pilot/index.ts                 actions：diagnose／sync／窗口分析
supabase/functions/alt-pilot/siteTargetStore.ts       站點 target 讀寫（新）
supabase/functions/alt-pilot/syncService.ts           preflight／sync／retry／verify（新）
supabase/functions/_shared/framer-exec.ts             共用 Framer 執行器（新）
supabase/functions/_shared/contentAdapters/shopifyAlt.ts  Shopify ALT adapter（新）
supabase/functions/framer-mcp-sync/index.ts           execOnFramerProject 改呼叫共用執行器
supabase/migrations/20261204190000_alt_pilot_v2_sync.sql  v2 資料模型（未執行）

src/lib/altTypes.ts            v2 型別
src/lib/altText.ts             詞邊界上下文截取
src/lib/altUrl.ts              資產 URL 正規化／host 清單
src/lib/altHash.ts             穩定雜湊／image_key／idempotency key（新）
src/lib/altEvidence.ts         全頁／局部證據（新）
src/lib/altKeywords.ts         關鍵詞候選（新）
src/lib/altDiagnostics.ts      錯誤分類／空殼／平台偵測（新）
src/lib/altSiteTargets.ts      站點 target 正規化與驗證（新）
src/lib/altSync.ts             同步判斷（新）
src/lib/altFramerPrograms.ts   Framer Plugin API 程式與映射（新）
src/lib/altPageParser.ts       圖片實例／200 字上下文／窗口
src/lib/altPrompt.ts           Prompt v2／證據 ID／uncertainties
src/lib/altQuality.ts          品質規則 v2
src/lib/altApi.ts              actions／正規化／同步 API
scripts/run-alt-pilot-test.ts  單元測試（擴充）
scripts/run-alt-pilot-contract-test.ts  契約測試（擴充）
scripts/run-alt-blind-test.ts  30 張盲測評分器（新）
scripts/typecheck-alt-edge.mjs Edge Function 型別檢查（新）
scripts/alt-sql-audit.mjs      migration 靜態審查（v1 + v2）
scripts/alt-pilot-production-smoke.mjs  smoke（加 diagnose／覆蓋資訊）
scripts/fixtures/alt-page-instances.html  多實例／長頁 fixture（新）
scripts/fixtures/alt-page-js-shell.html   SPA 空殼 fixture（新）

src/components/tools-center/alt-pilot/AltDiagnosticsPanel.tsx  診斷與站點 target（新）
src/components/tools-center/alt-pilot/AltSyncPanel.tsx         preflight／同步／重試／驗證（新）
src/components/tools-center/alt-pilot/AltDetailDrawer.tsx      證據、關鍵詞、映射
src/components/tools-center/alt-pilot/AltExportBar.tsx         同步入口
src/components/tools-center/alt-pilot/AltImageTable.tsx        實例身分
src/components/tools-center/alt-pilot/AltSuggestionRow.tsx     實例與上下文標記
src/components/tools-center/alt-pilot/AltPilotPage.tsx         窗口、站點 target、同步面板
src/components/tools-center/alt-pilot/AltPilotUtils.ts         實例身分／同步欄位
src/components/tools-center/alt-pilot/PageSummaryCard.tsx      覆蓋率與載入其餘
src/components/tools-center/alt-pilot/FramerPasteGuide.tsx     改為後備指引
src/components/tools-center/alt-pilot/altDemoData.ts           示範資料補 v2 欄位
```
