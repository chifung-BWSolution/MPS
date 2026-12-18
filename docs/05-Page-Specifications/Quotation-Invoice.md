# 市場項目管理與系統開發管理

## 現行入口與功能

下表以市場項目管理路徑表示。系統開發管理入口把 `#quotation/` 換成 `#system-dev/`。

| 路徑 | 頁面 | 功能 |
| --- | --- | --- |
| `#quotation/asana-pending` | Asana 待匯入 | 查看待匯入的 Asana 項目，並帶入後續項目流程。 |
| `#quotation/pitching` | Pitching | 查看和管理正在洽談的客戶項目。 |
| `#quotation/projects` | Project | 查看 Project 階段的客戶項目。 |
| `#quotation/list` | 報價單列表 | 查閱及管理已上傳的報價相關文件。 |
| `#quotation/clients` | 客戶列表 | 查看客戶及其關聯項目。 |
| `#quotation/important-dates` | 重要日子 | 查看項目相關的重要日子。 |
| `#finance/receivables` | 項目AR收款 | 跳到會計財務的應收未收頁。 |
| `#quotation/bv-allocation` | BV 分配 | 查看項目 BV 分配。 |

## 已移入「設置」的頁面

文件類型與項目類型由兩個入口共用，現集中在側欄左下角「設置」；舊網址（`#quotation/*`、`#system-dev/*`）自動轉址，功能不變。

| 路徑 | 頁面 | 舊網址 |
| --- | --- | --- |
| `#settings/doc-types` | 文件類型 | `#quotation/doc-types`、`#system-dev/doc-types` |
| `#settings/project-types` | 項目類型 | `#quotation/project-types`、`#system-dev/project-types` |

## 兩個入口的資料範圍

兩個模組使用同一個頁面結構，按入口的項目分類呈現資料。從「市場項目管理」操作市場項目，從「系統開發管理」操作系統開發項目。兩個入口的項目 AR 連到會計財務。

`#system-dev/dev-rules`（志豐開發規則）只在開發項目。它按開發類型再按範圍列出給同事和 AI 讀的規則，不出現在市場項目。登入和金鑰不寫在這一頁。

## 報價與跟進

報價單列表以已上傳的文件為主。洽談及已進入 Project 的記錄由各自分頁管理；涉及收款的資料在應收未收查閱。

## 驗收項目

在兩個模組各選一筆項目，確認其分類、文件及客戶資料。從項目 AR 進入會計財務後核對相關收款記錄。

## 修改紀錄

| 日期 | 摘要 |
| --- | --- |
| 2026-12-17 | 開發項目新增 `#system-dev/dev-rules` 志豐開發規則，市場項目沒有這一頁。 |
| 2026-12-01 | 按現行頁面、操作流程及資料範圍更新。 |
