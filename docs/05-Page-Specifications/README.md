# MPS 全站功能描述

現行頁面規格核對日期為 2026-12-09。左側「頁面規格」記錄目前程式提供的入口和操作；「歷史開發需求」保留當時的規劃及驗收背景。

一級菜單為 11 個模塊（一般員工可見 10 個，管理層另見「系統設定」）：

| 模組 | 文件 | 主入口 |
|---|---|---|
| 工作首頁 | [首頁儀表板](./Dashboard.md) | `#dashboard/overview` |
| 工作匯報 | [工作匯報](./Day-Report.md) | `#day-report/submit` |
| 市場項目（BWL） | [項目、客戶與報價文件](./Quotation-Invoice.md) | `#quotation/pitching` |
| 開發項目（BWT） | [項目、客戶與報價文件](./Quotation-Invoice.md) | `#system-dev/pitching` |
| 網站系統 | [網站與系統](./Website-Detail.md)、[網站流量](./Website-Traffic.md) | `#website/list` |
| 行銷管理 | [行銷管理](./Marketing.md) | `#marketing/google-ads` |
| 影片製作 | [影片製作](./Video.md) | `#video/coordination` |
| 藝人管理 | [藝人與 KOL 管理](./Talent-KOL.md) | `#talent/list` |
| 工具中心 | [工具中心](./Tools-Center.md)、[Readdy → Framer 轉換](./Readdy-Framer.md) | `#tools-center/home` |
| 會計財務 | [會計財務](./Finance.md)（含供應商） | `#finance/receivables` |
| 系統設定 | [系統設定](./Settings.md) | `#settings/profile` |

## 閱讀及驗收

- 以上路徑是應用程式的 URL 片段。文件中的操作以頁面目前的輸入、狀態及資料範圍為準。
- 頁面是否顯示及可否操作依登入身份、頁面規則及後端授權。公司與品牌的篩選範圍按各頁功能而定。
- 測試外部平台連動時，應核對所選網站、帳戶、專案或日期範圍。正式環境的憑證及授權狀態需另外確認。
- 「平面設計」頁面已刪除（舊網址回行銷管理首頁）；「供應商」已併入 [會計財務](./Finance.md)，舊網址自動導向新落點，說明見 [供應商](./Supplier.md)。
- 側欄為單層頁面清單：每個一級模塊之下直接列出頁面，不再有分組標題。
- 舊版報表分析頁已移除；現行工作匯報的分析入口請見 [工作匯報](./Day-Report.md)。

## 修改紀錄

| 日期 | 摘要 |
|---|---|
| 2026-12-09 | 刪除平面設計頁面；側欄取消分組，只保留單層頁面清單。 |
| 2026-12-09 | 一級菜單由 13 個精簡為 11 個：撤出平面設計及供應商，分別併入行銷管理及會計財務；移除專案策劃及舊報表文件。 |
| 2026-12-01 | 按目前主選單更新索引，補入系統開發管理、藝人及 KOL、平面設計及 Readdy → Framer，並標示舊報表。 |
