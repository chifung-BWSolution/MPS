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

`#system-dev/dev-rules`（志豐開發規則）只在開發項目。同事可以在這一頁新增、修改和刪除規則。每條規則分開寫要做什麼，以及 AI 怎樣做到，並可標成必備或選用。必備規則每次都會匯出。勾選選用規則後，可以複製安裝提示和下載安裝檔，貼到目標專案的 Cursor 對話。再次安裝只覆蓋這次列出的同名檔，專案裡其他 Cursor 規則保持不變。列表仍按開發類型再按範圍排列。寬螢幕左邊是規則標題，右邊是選中規則的要做什麼和怎樣做到。怎樣使用留在列表上方。規則多時只捲左邊列表或右邊內容，這一頁本身不跟著捲。同一頁可以從 GitHub 加入 Agent Skill：貼上網址後找出 `SKILL.md` 資料夾，按檔案分批譯成繁體中文並顯示進度，預覽後寫入。JSON 結構檔保留原文，避免譯壞 schema。也可以人手新增內部 Skill：填名稱、標題、說明、類型、範圍和 `SKILL.md`，來源記為志豐內部，不存 GitHub 欄位。內部 Skill 可再改內容；GitHub Skill 仍只改類型和範圍。每週 GitHub 更新只處理從 GitHub 加入的 Skill。Skills 與規則分開列出，同樣按開發類型和範圍排列；開發類型最前有「全部」，可一次看所有類型。可標成必備或選用，也可改類型和範圍。下載安裝檔時，規則寫入 `.cursor/rules/`，Skills 寫入 `.cursor/skills/`。不出現在市場項目。登入和金鑰不寫在這一頁。已收錄的規則和 Skills 以資料庫的內容為準。

## 報價與跟進

報價單列表以已上傳的文件為主。洽談及已進入 Project 的記錄由各自分頁管理；涉及收款的資料在應收未收查閱。

## 驗收項目

在兩個模組各選一筆項目，確認其分類、文件及客戶資料。從項目 AR 進入會計財務後核對相關收款記錄。

## 修改紀錄

| 日期 | 摘要 |
| --- | --- |
| 2026-12-23 | `#system-dev/dev-rules` 可人手新增內部 Skill，GitHub 欄位可留空。必備內部 Skill「對抗性安全驗收」會隨安裝包匯出。 |
| 2026-12-22 | `#system-dev/dev-rules` 開發類型篩選最前加上「全部」，可一次看所有類型的規則和 Skills。 |
| 2026-12-22 | `#system-dev/dev-rules` 從 GitHub 加入 Skill 時，JSON 結構檔保留原文，不再因譯文以 `{` 開頭而失敗。 |
| 2026-12-21 | `#system-dev/dev-rules` 的 Skills 也記錄開發類型和範圍，列表可按這兩項篩選。 |
| 2026-12-21 | `#system-dev/dev-rules` 從 GitHub 加入 Skill 時，長檔會分段翻譯，並先用 Gemini 產出繁體中文。 |
| 2026-12-21 | `#system-dev/dev-rules` 可從 GitHub 加入 Skill，譯成繁體中文後安裝到 `.cursor/skills/`。 |
| 2026-12-21 | `#system-dev/dev-rules` 怎樣使用留在列表上方。規則多時只捲左邊列表或右邊內容。 |
| 2026-12-21 | `#system-dev/dev-rules` 頂部篩選列貼齊頂欄，捲動時保持不動，上方不再露出後面的內容。 |
| 2026-12-21 | `#system-dev/dev-rules` 頂部只凍結篩選和匯出，使用說明可收起，寬螢幕用左列表右內容。 |
| 2026-12-18 | `#system-dev/dev-rules` 每條規則加上「怎樣做到」，給 AI 跟著做，並一併放進匯出的規則檔。 |
| 2026-12-18 | `#system-dev/dev-rules` 可把必備和選用規則匯出成 Cursor 安裝提示與規則檔。再次安裝只覆蓋同名的 `chi-fung-` 檔。 |
| 2026-12-18 | `#system-dev/dev-rules` 可新增、修改和刪除規則，內容改存在資料庫。 |
| 2026-12-17 | 開發項目新增 `#system-dev/dev-rules` 志豐開發規則，市場項目沒有這一頁。 |
| 2026-12-01 | 按現行頁面、操作流程及資料範圍更新。 |
