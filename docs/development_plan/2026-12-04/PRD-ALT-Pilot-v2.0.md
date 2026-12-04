# ALT Pilot v2.0 設計書

| 項目 | 內容 |
|---|---|
| 日期 | 2026-12-04 |
| 狀態 | 設計完成，待實作 |
| 專案根目錄 | `D:/Project/MPS` |
| 功能入口 | `#tools-center/alt-pilot` |
| 執行清單 | `D:/Project/MPS/docs/development_plan/2026-12-04/執行清單-ALT-Pilot-v2.0.md` |

> 本設計來自 2026-12-04 對倉庫與公開站點的唯讀檢查。設計階段沒有修改程式、資料庫、Shopify、Framer 或線上頁面。

## 1. 原則與目標

ALT 的第一目的，是讓看不到圖片的人理解畫面內容及其在目前頁面的作用；SEO 是第二目的。關鍵詞只能作為有來源的語義證據，不能強行插入每張圖。

自動同步必須把正確的 ALT 寫到正確的平台圖片實例，而不是只按圖片 URL 大量覆寫。所有寫入都要能預檢、追溯、重試、讀回及驗證。

```text
站點診斷 → 頁面／渲染後 DOM 分析
→ 每張圖前後各最多 200 字局部上下文（高置信）
→ 全頁一次語義分析，每張圖引用（中置信）
→ 頁面熱門關鍵詞候選與來源 → Vision 生成 ALT
→ 人工批准 → 平台物件映射與同步前預檢
→ Shopify／Framer 寫入 → Framer Publish（每頁一次）
→ 平台讀回 → 公開頁驗證
```

驗收目標：

1. 可達且平台正常的網站，分析成功率至少 95%。
2. 可見 `<img>` 建檔覆蓋率至少 98%，不得再靜默截斷於第 40 張。
3. 每張圖有前後文、全文證據，或明確標示局部上下文不足。
4. 30 張盲測至少 24 張免修改可批准。
5. 自動寫入的平台讀回一致率 100%。
6. 重複同步冪等，不得覆寫分析後由他人新增的最新修改。
7. 憑證不得出現在前端回應、log、CSV、localStorage 或 ALT 新表。

## 2. 實測基線與根因

以倉庫實際 `guard.ts` 的 10 秒逾時、最多 2 次轉址、2MB HTML 上限與網域白名單，對站點資料中的 76 個首頁做唯讀測試：

- 62 站可通過現行抓取與基本內容解析。
- 12 站在抓取階段失敗，另有 2 站 HTTP 成功但只有 JavaScript 空殼。
- 16 站首頁圖片達到現行 40 張上限，後續圖片被截斷。
- `node scripts/run-alt-pilot-test.ts` 及 `node scripts/run-alt-pilot-contract-test.ts` 通過。
- 尚未以正式登入 JWT 跑 production authenticated E2E，本機結果不是 production 全量驗收。

### 2.1 連線故障分類

| 類別 | 站點 | 修復方式 |
|---|---|---|
| 跨網域轉址被擋 | `www.bwteam.com` → `bwdesign.asia`；`brandingworks-office.com` → `bwoffice.asia` | 審核後加入站點網域別名 |
| 可疑跨網域轉址 | `www.winecollege.org` → `wine.education` | 先確認是否認可的新站 |
| 異常轉址 | `www.foodchannels-drink.com` → `riccardofranchini.com` | 不可加白名單；先查域名狀態 |
| HTML 約 4MB | `brandingworks-furniture.com` | 有硬上限的串流讀取，建議 8MB |
| HTTP 404／store unavailable | `hkwinefestival.com` | 屬站點本身，不可偽裝成功 |
| HTTP 403 | `beaute100.com` | 診斷 bot 防護；必要時由站方允許服務 UA |
| HTTP 502 | `www.vanillacatering.com` | 記錄上游錯誤並重試，不繞過安全檢查 |
| SPA 空殼 | `bricklanegallery.com`、`bricklane.com.hk` | Playwright／Browserless 渲染後備 |
| DNS／TLS／逾時 | 其餘失敗站 | 分類輸出 DNS、TLS、HTTP、timeout，不可統稱連線失敗 |

只有 BW design office 可用，並非其他站都沒有圖片；主要原因是網域白名單、大小上限、SPA、站點狀態與圖片截斷。平台標記也需重新核實，部分 `framer` 站實際是 Shopify 或 Readdy。

## 3. 連線與解析改造

### 3.1 安全抓取

- 新增 `alt_site_targets`，保存 canonical URL、已審核 allowed hosts、真實平台、同步旗標。
- 每次 redirect 仍執行 host allowlist、DNS 私人 IP 與公開網路檢查；不可為成功率關閉 SSRF 防護。
- HTML 改串流累計位元組，超限即中止；不得先把整頁讀入記憶體。
- 新增 `diagnose_site`，輸出每一跳、最終 URL、HTTP、bytes、耗時、渲染需要及可修復建議。
- 錯誤代碼至少包括 `REDIRECT_HOST_NOT_ALLOWED`、`HTML_TOO_LARGE`、`JS_RENDER_REQUIRED`、`UPSTREAM_HTTP_ERROR`、`DNS_OR_TLS_ERROR`。

### 3.2 Renderer 介面

優先接現有可管理的 Playwright／Browserless；沒有可用 renderer 時回傳明確 `JS_RENDER_REQUIRED`，不可回傳空分析成功。渲染後仍套用相同 URL 安全檢查、DOM 大小、圖片數及逾時限制。

### 3.3 圖片實例與證據

`AltImageCandidate` 增加：

- `image_key`：run/page/image URL/occurrence 的穩定雜湊。
- `occurrence_index`、`dom_path`、`source_attributes`、`resolved_srcset`。
- `context_before`、`context_after`：各最多 200 個 Unicode 字元，按詞邊界截斷，保存實際長度。
- `local_evidence_ids`、`page_evidence_id`、`keyword_candidate_ids`。
- `decorative`、`decorative_reason`、`platform_mapping_status`。

同 URL 在同頁出現多次時，不得合併成不同 DOM 位置的一張圖；可以用 asset URL 群組節省 Vision 成本，但每個 occurrence 要保留獨立上下文與映射。超過 40 張改分頁／分批，不靜默丟棄。

### 3.4 全文分析與關鍵詞

- 清理 nav/footer/script/style，保留語義區塊與位置。
- 每頁只做一次全文語義分析，輸出主題、受眾、頁面意圖、重要實體與段落摘要；各圖引用同一 `page_evidence_id`。
- 高／中置信代表證據來源，不是模型自評分數。局部證據不足時標示 `local_context_limited`。
- 關鍵詞查詢保留 `keyword`、`level`、`search_volume`、`target_page`、`source`；GSC 數值如實標為 impressions，不冒充搜尋量。
- 先以 canonical URL 精確匹配 target page，再考慮站內相關詞；候選詞帶來源與排序原因。
- Prompt 允許不使用關鍵詞。品質規則拒絕不在候選集中的 SEO 詞、堆砌、犧牲可讀性或無障礙的描述。
- 建議輸出 `alt_text`、`used_local_evidence_ids`、`used_page_evidence`、`used_keyword_candidate_ids`、`uncertainties`。

## 4. 自動同步設計

### 4.1 共通工作流

新增 `preflight_sync`、`sync_approved`、`retry_sync_item`、`verify_sync`，全部需要 authenticated JWT。只有已批准建議可同步；preflight 必須顯示目標物件、現有 ALT、新 ALT、衝突與不支援項目，使用者確認後才寫入。

同步前保存 before snapshot、頁面／圖片版本或 hash、外部 object ID。若目前平台內容不同於分析基線，標為 conflict，不自動覆蓋。每項具 idempotency key；部分失敗可逐項重試。寫入後以平台 API 讀回，再檢查公開頁，兩者分開記錄。

### 4.2 Framer

重用 `_shared/framer-mcp.ts` 的 OAuth、refresh、session cache 與上限處理，以及 `framer-mcp-sync` 的 `open_project`／`exec` 模式。抽出共享執行器，不另造授權系統。

- `alt_site_targets` 保存 Framer project ID／URL。
- 透過節點與 background image／ImageAsset 映射，不只靠 URL。
- 寫法使用官方 Plugin API：`imageNode.backgroundImage.cloneWithAttributes({ altText })` 後 `setAttributes`。
- 每頁所有圖片成功後只 Publish 一次；任何未解決衝突時不得整頁宣稱成功。
- session stale／limit、Publish 失敗與部分圖片失敗要分項保存。
- 映射不明的圖片保留 `FramerPasteGuide` 作後備。

### 4.3 Shopify

新增獨立 ALT adapter，不把現有 article 建立 adapter 當成圖片同步功能。沿用 `contentVault.ts` AES-256-GCM 與 `X-Shopify-Access-Token`。

依來源分派：

- Files／媒體庫：Admin GraphQL `fileUpdate`，保存 file ID。
- Blog 圖片：需要時更新 article image 或正文圖片，保存 article ID 與節點定位。
- Page 圖片：需要時更新 page 圖片或正文節點，保存 page ID 與節點定位。
- 商品、theme、CDN 無法唯一映射者先列不支援，不可誤寫其他資源。

### 4.4 Chrome 登入的用途

Chrome「Login」profile 只用於一次性 OAuth／Custom App 設定：

1. 使用者開啟現有 Framer OAuth 授權頁，完成授權；refresh token 留在後端密文／secrets。
2. Shopify 建立最小權限 Custom App，token 透過現有 credential vault 儲存。
3. 後續同步走官方 API，不讀 Cookie、不接 CDP、不靠畫面機器人。

## 5. 資料模型與保留

新增表：

- `alt_site_targets`：站點 canonical URL、allowed hosts、真實平台、Framer project、Shopify shop domain、sync flags。
- `alt_sync_jobs`：run/page、操作人、idempotency、狀態、Framer Publish 狀態、時間。
- `alt_sync_items`：suggestion/image key、external object ID、mapping method、before/after ALT、baseline hash、狀態、錯誤、平台讀回與公開頁驗證。

`alt_suggestions` 增加 image key、occurrence、證據與關鍵詞 JSONB、同步所需映射；`UNIQUE(run_id,image_url)` 改為可表達多實例的唯一鍵。所有新表沿用 tenant/site RLS，service role 只在後端，禁止 anon 寫入。

現有 `ALT_RETENTION_DAYS=7` 不可刪掉仍被同步審計引用的快照；同步審計獨立保存必要 before/after 與外部 ID，並設獨立保留期。不得保存 token。

## 6. UI

- `AltPilotPage`：站點診斷、分批／分頁分析、批准後 preflight、同步、重試、發佈與驗證狀態。
- `AltDetailDrawer`：前文 200、後文 200、全文摘要、證據來源、關鍵詞來源、uncertainties、平台映射與同步結果。
- `AltExportBar`：保留 CSV／手動後備，新增批准後同步入口。
- `FramerPasteGuide`：改為不支援或映射不明確時的後備，不再宣稱 Framer 沒有可用寫入方式。
- 同步按鈕預設停用未完成 preflight、未批准、有衝突或未授權的項目。

## 7. 實作順序與安全閘門

1. P0：站點診斷、網域別名、8MB 串流、renderer 介面、分類錯誤與測試。
2. P1：圖片實例、前後 200 字、全頁證據、關鍵詞候選、品質規則、盲測。
3. P2：migration 與同步資料模型、Framer／Shopify 唯讀 preflight。
4. P3：人工確認的測試站單圖寫入、讀回、Publish、公開頁驗證、冪等與衝突測試。
5. P4：76 站回歸、30 張盲測、正式 authenticated E2E、文件與部署。

倉庫已有 migration drift；任何 migration 都要先審查，不可直接 `supabase db push`。不經使用者明確批准，不部署、不 Publish、不批量寫入、不 `git push`。第一次真實同步只用指定測試站、單頁、單圖，並先出示 preflight。

## 8. 關鍵檔案

- `supabase/functions/alt-pilot/guard.ts`：redirect、SSRF、大小、timeout。
- `supabase/functions/alt-pilot/index.ts`：allowlist、analyze/generate、關鍵詞、run 保留。
- `src/lib/altPageParser.ts`：前文截取、全文摘要、40 張截斷、URL 去重。
- `src/lib/altPrompt.ts`、`altQuality.ts`、`altTypes.ts`：證據 Prompt 與驗證。
- `src/lib/altApi.ts`：關鍵詞與 Edge Function 封裝。
- `supabase/functions/_shared/framer-mcp.ts`、`framer-mcp-sync/index.ts`、`src/lib/framerPublish.ts`：Framer 重用點。
- `supabase/functions/_shared/contentAdapters/shopify.ts`、`contentVault.ts`：Shopify 與憑證重用點。
- `src/components/tools-center/alt-pilot/`：分析、詳情、批准、匯出與同步 UI。
- `supabase/migrations/20261125183000_alt_pilot.sql`：現有資料表基線。

## 9. 非目標

- 不以關鍵詞密度替代無障礙品質。
- 不繞過 403、私人網路保護、站點權限或平台授權。
- 不用 Chrome Cookie／CDP 作長期同步。
- 不在映射不明時猜測外部圖片 ID。
- 不把外部 API 多步操作假裝成單一交易；必須呈現部分成功與可重試狀態。
