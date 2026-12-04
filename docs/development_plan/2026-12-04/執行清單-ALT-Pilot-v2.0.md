# ALT Pilot v2.0 執行清單

設計書：`D:/Project/MPS/docs/development_plan/2026-12-04/PRD-ALT-Pilot-v2.0.md`
實作記錄：`D:/Project/MPS/docs/development_plan/2026-12-04/實作記錄-ALT-Pilot-v2.0.md`

> 狀態標記：`[x]` 已完成（含 production 部署）；`[ ]` 未完成或仍需要你批准
> （Publish、批量同步、需要外網或正式 JWT 的驗收）。
> 2026-12-04 21:2x：已按方案 A 套用 v2 migration、部署 `alt-pilot` v32、push 前端。

## P0：站點連線與診斷

- [x] 為 `alt-pilot` 增加 `diagnose_site`，輸出 redirect 鏈、HTTP、DNS／TLS、bytes、timeout、renderer 需求與錯誤代碼。
- [x] 新增站點 target／網域別名設定；逐跳保留 host allowlist、公開 IP 與 SSRF 檢查。（`alt_site_targets` + allowlist 逐跳驗證）
- [x] 白名單改為「全部已登記站點 + 已審核別名 + env」，與下拉選單脫鉤；URL 優先解析站點。（修正「貼其他已登記站點 URL 被擋」）
- [x] 審核 BW 兩個正式新網域。（已核實 301：bwteam→bwdesign.asia、brandingworks-office→bwoffice.asia；已加入 ws1／ws8 的 allowed hosts）
- [ ] 調查 Wine College 轉址；確認 Foodchannels 異常轉址不加入白名單。（需域名狀態確認，見實作記錄 §3）
- [x] HTML 改有硬上限的串流讀取，預設 8MB，補 2MB／8MB／超限測試。（contract test 覆蓋 declared length、串流累計、8MB 通過）
- [x] 接 Playwright／Browserless renderer 介面；無 renderer 時明確回傳 `JS_RENDER_REQUIRED`。
- [x] 修正 76 站真實平台中繼資料；403、404、502、DNS、TLS 各自分類，不偽裝成功。（`detectPlatformFromHtml` + 診斷面板；實際 76 站更正需人工逐站確認）
- [x] 16 個超過 40 張圖的站改分頁／分批，顯示總數與已處理數，不靜默截斷。（窗口 analyze + 「已建檔 X/Y」+「載入其餘 N 張」）
- [x] 跑現有 ALT unit／contract tests 與 migration 靜態審查，保存結果。（`run-alt-pilot-test.ts`、`run-alt-pilot-contract-test.ts`、`alt-sql-audit.mjs` 全部通過）
- [ ] 76 站唯讀回歸，保存結果。（需要外網與正式站點清單，待批准）

## P1：ALT 精準度

- [x] `AltImageCandidate` 增加 `image_key`、occurrence、DOM path、srcset／lazy-load 來源與裝飾圖原因。
- [x] 同 URL 多實例保留各自位置與上下文；可以共享 Vision asset，但不可合併同步目標。（generate 以 URL 快取圖片，suggestions 以 `(run_id, image_key)` 為鍵）
- [x] 每張圖截取前、後各最多 200 Unicode 字元，保存 evidence IDs 與實際長度。
- [x] 每頁只做一次全文語意分析，各圖引用 `page_evidence_id`；局部不足明確標記。
- [x] 關鍵詞查詢加入 `source`；GSC impressions 不冒充 search volume。
- [x] 按 canonical target page 匹配熱門詞，保存候選集與排序原因。
- [x] Prompt 輸出 ALT、使用的證據／關鍵詞 IDs、uncertainties；允許不用關鍵詞。
- [x] 品質規則檢查非候選 SEO 詞、堆砌、重複、caption copy、語言、長度與無障礙品質。
- [x] 更新 Drawer，顯示前文 200、後文 200、全文摘要、證據與關鍵詞來源。
- [ ] 30 張盲測，至少 24 張免修改可批准；記錄失敗類型並修正。（評分器 `scripts/run-alt-blind-test.ts` 已完成；需真實 Vision 呼叫與人工標記）

## P2：同步資料模型與唯讀預檢

- [x] 審查現有 migration drift，再新增 migration；不可直接 `supabase db push`。（v2 migration 已於 2026-12-04 以 Management API 套用；套用前已快照 alt_* 資料）
- [x] 新增 `alt_site_targets`、`alt_sync_jobs`、`alt_sync_items` 與 tenant/site RLS。（production 已建立，RLS／policy／anon 權限已驗證）
- [x] 擴充 `alt_suggestions` 的 image key、occurrence、證據、關鍵詞與映射欄位，修正唯一鍵。（舊 `(run_id,image_url)` 已移除，206 筆舊資料 image_key 已回填）
- [x] 同步審計獨立保存 before/after、baseline hash、external object ID，不受 run 七日清除影響。
- [x] 新增 authenticated `preflight_sync`，只批准項目可進入；預設不寫入。
- [x] Framer 重用 OAuth／MCP client、`open_project`／`exec` 與 Publish 模組。（`_shared/framer-exec.ts` 共用執行器）
- [x] Shopify 新增 ALT adapter，沿用 credential vault，區分 Files、article、page 與不支援來源。
- [x] preflight 顯示外部目標、before/after、mapping method、衝突與不支援原因。
- [x] Chrome 僅用於一次性 OAuth／Custom App 設定，不使用 Cookie／CDP 長期同步。（設定指引見實作記錄 §5–6）

## P3：受控寫入與驗證

- [ ] 由使用者指定測試站、單頁、單圖，先出示 preflight，獲明確批准後才寫入。（程式已完成，尚未對任何真實站點執行；站點 target 目前 `sync_enabled=false`）
- [x] Framer 使用 `cloneWithAttributes({ altText })`；每頁完成後最多 Publish 一次。
- [x] Shopify 按正確 adapter 更新，不猜測外部圖片 ID。
- [x] 實作 idempotency、baseline conflict、逐項錯誤、部分成功與單項重試。
- [x] 寫入後平台 API 讀回，再獨立驗證公開頁；兩者不可混為一談。
- [x] 測試重複點擊、token refresh、session stale／limit、Publish 失敗、平台內容被他人修改。（純函式與 adapter 契約測試；仍需一次真實測試站驗證）
- [x] 映射不明項目回退 CSV／手動指南，不自動亂寫。

## P4：正式驗收

- [x] TypeScript、build、unit、contract tests 全部通過。（ALT 相關型別 0 error；既有非 ALT 錯誤見下方註記；build 成功）
- [ ] 76 站回歸：可達且正常站成功率至少 95%，可見圖片建檔覆蓋率至少 98%。（需外網，待批准）
- [ ] 正式登入 JWT 跑 production authenticated E2E。（需正式 JWT；可在 UI 用 admin 帳號試一次）
- [ ] 測試站同步讀回一致率 100%，重複同步不產生重複寫入或覆蓋新內容。（需真實測試站與批准）
- [x] 確認前端、log、CSV、localStorage、ALT 表均無 token。（程式審查；新增表無 token 欄位、token 只放 header）
- [x] 更新功能文件、錯誤碼、OAuth／Custom App 設定指南及回滾方式。（`實作記錄-ALT-Pilot-v2.0.md`）
- [x] 部署、push 已取得批准並完成：migration 已套用、`alt-pilot` v32 已部署、前端已 push。
- [ ] Publish、批量同步仍須逐次批准；站點 target 保持 `sync_enabled=false`。

## 註記

- 本機 `tsc` 仍有既有、與 ALT 無關的型別錯誤（`CrosspostModule`、`useQuotationExpenses` 等），
  不是本次改動造成，也沒有被本次改動增加。
- v2 migration 已套用；若看到 `schema_missing`，代表部署到了錯的 project。
- 第一個真實同步請只用指定測試站、單頁、單圖，先看 preflight，再按「確認同步」。
