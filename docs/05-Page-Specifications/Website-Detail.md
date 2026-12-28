# 網站與系統

## 現行入口與功能

| 路徑 | 頁面 | 功能 |
| --- | --- | --- |
| `#website/list` | 網站列表 | 查看網站及系統記錄，從列表或卡片進入詳情。列表顯示已連結託管專案的近 30 天費用，預設 HKD。 |
| `#website/traffic` | 網站流量 | 按 GA4 Property 和日期查看網站流量。 |
| `#website/gsc` | Search Console | 查看 Google Search Console 數據。 |
| `#website/usage` | 用量管理 | 查看已同步的公司 Vercel 實際費用，以及 Supabase Compute 估算與 API 請求數；可切換 HKD / USD，預設 HKD，固定匯率 1 USD = 7.8 HKD。已登入同事都可查看與同步。 |
| `#website/asana-inquiries` | Asana 查詢 | 查看 Asana 查詢；入口限 Super Admin。 |
| `#website/inquiry-stats` | 查詢統計 | 按網站列出查詢數量。快選 30日、60日、90日、180日、360日。入口限 Super Admin。 |
| `#website/inquiry-ads-impact` | 廣告查詢比較 | 按香港時間比較一日入面唔同時段的 Google Ads 總費用和查詢量。可快選 30日、60日、90日、180日、360日，並自訂由幾點至幾點。入口限 Super Admin。 |

## 已移入「設置」的頁面

分析工具連接與表格設定集中在側欄左下角「設置」（`#settings/home`）；舊網址自動轉址，功能不變：

| 路徑 | 頁面 | 舊網址 |
| --- | --- | --- |
| `#settings/analytics-connections` | 分析工具連接 | `#website/analytics-connections` |
| `#settings/form-settings` | 表格設定 | `#website/form-settings` |

## 網站詳情

從「網站列表」選取記錄。詳情提供概覽、工作時數、影片列表、付費廣告、SEO 關鍵字、Search Console、網站流量、用量、工具支出、反向連結、Google Business 和內容日曆。

用量分頁顯示該網站或系統已連結的託管專案費用。託管專案是 Vercel 或 Supabase 專案，不是網站列表本身的記錄。一個網站或系統可連結多個託管專案；同一個託管專案也可連結到多個網站或系統。共用時，各網站都顯示該專案的全部費用。

新增或編輯網站/系統時，可多選託管專案。

## 跨模組資料

工作時數、影片、廣告、關鍵字、流量及支出都以所選網站為上下文。流量需對應 GA4 Property，可由詳情前往全站流量頁。網站、品牌與外部資源的對應出現差異時，先核對分析工具連接。

用量管理、網站列表近 30 天費用、網站詳情用量分頁，以及已連結託管專案的客戶項目詳情，都讀取 `hosting_projects`、`hosting_project_daily_costs` 與 `webandsystem_hosting_projects`。客戶項目詳情只在關聯網站或系統已有託管專案時顯示用量分頁。每日 cron、用量管理的手動同步，以及用量管理頁在上次成功同步超過 6 小時後的載入，會呼叫 `sync-hosting-usage` 更新倉庫。Vercel 寫入帳單實際金額；Supabase 在 v2 發票開放前寫入 Compute / Add-on 估算。

## 驗收項目

在列表選取一個網站及一個系統，核對概覽資料。選有 GA4 或 Search Console 連接的網站，確認詳情所顯示的外部資源與網站一致。為一個網站連結託管專案後，確認列表近 30 天費用與詳情用量分頁一致。

## 修改紀錄

| 日期 | 摘要 |
| --- | --- |
| 2026-12-28 | 查詢統計拿走上方差總，表格放大。廣告查詢比較改為按香港時間的鐘點和早晚時段，對照 Google Ads 總費用和查詢量。 |
| 2026-12-23 | 用量改讀託管用量倉。網站/系統可連結多個託管專案；列表顯示近 30 天費用；詳情新增用量分頁。用量管理改為已登入同事都可查看。 |
| 2026-12-23 | 新增 `#website/usage` 用量管理。Vercel 顯示帳單實際金額；Supabase 在 v2 發票開放前顯示 Compute / Add-on 估算與近 7 日 API 請求數。 |
| 2026-12-01 | 按現行頁面、操作流程及資料範圍更新。 |
