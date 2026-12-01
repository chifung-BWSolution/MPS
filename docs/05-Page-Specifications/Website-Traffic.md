# Page Specification — Website Traffic (網站流量)

## Route: `#website/traffic`

### 概述

以 GA4 每日指標彙總網站流量。詳情含 KPI、趨勢圖、渠道分佈、星期分佈、每日表及即時細項。從全站 GA4 列表或已綁定 Property 的網站詳情進入。

### Sub-routes
| Path | Description |
|------|-------------|
| `#website/traffic` | Property / 網站列表 |
| `#website/traffic?property={propertyId}&preset=30d&from=&to=` | 單一網站流量詳情 |

網站詳情 Tab「網站流量」可跳到對應 property 的詳情頁。

### 列表
- 篩選：日期區間、搜尋、GA4 帳戶、關聯網站
- 欄位：網站、Property、帳戶、Users、Sessions、Pageviews、Bounce、Engagement、Avg duration
- 操作：重新載入、Refresh recent (7d)（與 Google Ads 相同）
- 點擊列開啟詳情
- 完整歷史回填：`#marketing/ads-data-sync` → Google Analytics 4

### 詳情（對齊 Ads Campaign 詳情）
- KPI（含前期比較與 sparkline）：Users、Sessions、Pageviews、Bounce rate、Engagement、Avg duration
- Performance over time：Users / Sessions / Pageviews
- Channel mix donut：`sessionDefaultChannelGroup`
- Day of week、Daily metrics
- 即時細項（上限 92 日）：Top pages、Devices、Countries、Sources

### 數據源
| 區塊 | 來源 |
|------|------|
| 列表／KPI／趨勢／每日 | `ga4_property_daily_metrics` + `ga4_property_metrics_range` |
| Channel donut | `ga4_channel_daily_metrics` |
| Property 對應 | `ga4_properties` ↔ `webandsystem_list` |
| 細項 | Edge Function `supabase-functions-ga4-breakdowns`（即時 Data API） |
| 同步 | Edge Function `sync-ga4`（增量 7 日）；歷史回填 `supabase-functions-ga4-backfill-step` |

### 驗收

從已綁定 GA4 的網站詳情進入流量頁，核對 Property 和日期區間。若列表有每日指標而即時細項無資料，分別核查已同步的彙總與外部連線。

## 修改紀錄

| 日期 | 摘要 |
|---|---|
| 2026-12-01 | 核對全站與網站詳情的流量入口及驗收流程。 |
