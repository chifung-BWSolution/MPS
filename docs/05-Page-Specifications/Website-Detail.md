# 網站與系統

## 現行入口與功能

| 路徑 | 頁面 | 功能 |
| --- | --- | --- |
| `#website/list` | 網站列表 | 查看網站及系統記錄，從列表或卡片進入詳情。列表顯示已連結託管專案的近 30 天費用，預設 HKD。 |
| `#website/traffic` | 網站流量 | 按 GA4 Property 和日期查看網站流量。 |
| `#website/gsc` | Search Console | 查看 Google Search Console 數據。 |
| `#website/usage` | 用量管理 | 查看已同步的公司 Vercel 實際費用、Supabase Compute 估算與 API 請求數，以及 Resend 方案估算與發送量；可切換 HKD / USD，預設 HKD，固定匯率 1 USD = 7.8 HKD。篩到單一平台時，每日圖表只顯示該平台；並可切換費用或用量。用量方面，Vercel 顯示帳單服務用量，Supabase 顯示 Compute 小時與 API 請求，Resend 顯示 Transactional 與 Marketing 發送量。已登入同事都可查看與同步。 |
| `#website/asana-inquiries` | Asana 查詢 | 查看 Asana 查詢；入口限 Super Admin。 |
| `#website/inquiry-stats` | 查詢統計 | 按網站列出查詢數量。EmailMeForm 計 BW 匯出的歷史提交，以及其後收到的郵件；自己的表格計 MPS 表格提交。快選 30日、60日、90日、180日、360日。入口限 Super Admin。 |
| `#website/inquiry-ads-impact` | 廣告查詢比較 | 按香港時間比較一日入面唔同時段的 Google Ads 總費用和查詢量。可快選 30日、60日、90日、180日、360日，並自訂由幾點至幾點。入口限 Super Admin。 |

## 已移入「設置」的頁面

分析工具連接與表格設定集中在側欄左下角「設置」（`#settings/home`）；舊網址自動轉址，功能不變：

| 路徑 | 頁面 | 舊網址 |
| --- | --- | --- |
| `#settings/analytics-connections` | 分析工具連接 | `#website/analytics-connections` |
| `#settings/form-settings` | 表格設定 | `#website/form-settings` |

## 網站詳情

從「網站列表」選取記錄。詳情提供概覽、工作時數、影片列表、付費廣告、SEO 關鍵字、Search Console、網站流量、用量、工具支出、反向連結、Google Business 和內容日曆。

用量分頁顯示該網站或系統已連結的託管專案費用。託管專案是 Vercel 或 Supabase 專案，或 Resend 發送網域，不是網站列表本身的記錄。一個網站或系統可連結多個託管專案；同一個託管專案也可連結到多個網站或系統。共用時，各網站都顯示該專案的全部費用。每日圖表與用量管理相同：可篩平台；篩到單一平台時只顯示該平台，並可切換費用或用量。

新增或編輯網站/系統時，可多選託管專案。同步時會以 `webandsystem_list.domain_url` 自動連結 Resend 發送網域：主機完全相同優先；若發送網域是網站主機的子網域，例如 `form.example.com` 對 `example.com`，也會連到該網站或系統。同一個網域對上多筆記錄時不自動連結。

## 跨模組資料

工作時數、影片、廣告、關鍵字、流量及支出都以所選網站為上下文。流量需對應 GA4 Property，可由詳情前往全站流量頁。網站、品牌與外部資源的對應出現差異時，先核對分析工具連接。

用量管理、網站列表近 30 天費用、網站詳情用量分頁，以及已連結託管專案的客戶項目詳情，都讀取 `hosting_projects`、`hosting_project_daily_costs` 與 `webandsystem_hosting_projects`。客戶項目詳情只在關聯網站或系統已有託管專案時顯示用量分頁。每日 cron、用量管理的手動同步，以及用量管理頁在上次成功同步超過 6 小時後的載入，會呼叫 `sync-hosting-usage` 更新倉庫。Vercel 寫入帳單實際金額；Supabase 在 v2 發票開放前寫入 Compute / Add-on 估算；Resend 按每月 USD 20 Transactional 與 USD 40 Marketing 方案，以各網域當日發送比例寫入估算，每日發送量記在 `hosting_project_daily_costs` 的 `transactional_sent`、`marketing_sent` 與 `received_count`。

## 驗收項目

在列表選取一個網站及一個系統，核對概覽資料。選有 GA4 或 Search Console 連接的網站，確認詳情所顯示的外部資源與網站一致。為一個網站連結託管專案後，確認列表近 30 天費用與詳情用量分頁一致。

## 修改紀錄

| 日期 | 摘要 |
| --- | --- |
| 2026-12-29 | 查詢統計的 EmailMeForm 改計 BW 匯出的歷史提交，並接上其後的郵件，避免同一日重複計算。 |
| 2026-12-28 | 查詢統計拿走上方差總，表格放大。廣告查詢比較改為按香港時間的鐘點和早晚時段，對照 Google Ads 總費用和查詢量。 |
| 2026-12-24 | 網站/系統詳情與客戶項目詳情的用量分頁，每日圖表與用量管理相同：篩到單一平台時只顯示該平台，並可切換費用或用量。 |
| 2026-12-24 | 用量管理篩到單一平台時，每日圖表只顯示該平台，並可切換費用或用量。Vercel 用量按帳單服務；Supabase 用量按 Compute 小時與 API 請求；Resend 用量按 Transactional 與 Marketing 發送量。 |
| 2026-12-24 | 用量倉加入 Resend 網域。費用按每月 USD 60 方案與各網域 Transactional / Marketing 發送比例估算。同步會按 `domain_url` 自動連結 Resend 網域，發送子網域可對上主網域網站。 |
| 2026-12-23 | 用量改讀託管用量倉。網站/系統可連結多個託管專案；列表顯示近 30 天費用；詳情新增用量分頁。用量管理改為已登入同事都可查看。 |
| 2026-12-23 | 新增 `#website/usage` 用量管理。Vercel 顯示帳單實際金額；Supabase 在 v2 發票開放前顯示 Compute / Add-on 估算與近 7 日 API 請求數。 |
| 2026-12-01 | 按現行頁面、操作流程及資料範圍更新。 |
