# 系統設定

## 版面主題：經典／現代

側欄左下角（賬號分割線上方）固定有「設置」入口（`#settings/home`），集中各模組原本散落在二級菜單的設定頁。點擊後以仿工具中心的卡片牆呈現，按業務分類分組，可按關鍵字搜尋；卡片按權限過濾。進入設置情境後，側欄改列「設置總覽」與 11 個設定頁，頂部導覽的「系統設定」不受影響。

版面主題分兩種：

- **經典（目前生效）**：保留原本的導航 — 各模組側欄仍有自己的「設置／設定」項，設置頁住在原模組路由（例如 `#video/channels`）。
- **現代**：各模組設置集中到左下角「設置」入口與卡片牆，路由搬到 `#settings/*`；舊網址自動轉址。

切換入口目前**暫時關閉**（`src/lib/layoutTheme.ts` 的 `LAYOUT_THEME_SWITCH_ENABLED = false`）：一律使用經典版面，右上角不顯示切換按鈕，第一次進入也不顯示提示浮窗。之後把常數改成 `true` 即恢復切換：預設經典、顯示提示浮窗（內文會指出切換按鈕在右上角搜尋框右邊），選擇記在瀏覽器 localStorage。

| 路徑 | 頁面 | 原入口（經典） | 功能 |
|---|---|---|---|
| `#settings/work-categories` | 工作類型 | `#day-report/work-categories` | 管理匯報工作類別的必填／選填與關聯來源 |
| `#settings/doc-types` | 文件類型 | `#quotation/doc-types`、`#system-dev/doc-types` | 管理項目文件可選用的類型 |
| `#settings/project-types` | 項目類型 | `#quotation/project-types`、`#system-dev/project-types` | 管理項目類型及 Pitching 編號前綴 |
| `#settings/channels` | 頻道設定 | `#video/channels` | 管理 Vchannel 基本資料及平台資訊 |
| `#settings/accounts` | 平台帳號 | `#video/accounts` | 管理 Vchannel 對應的平台帳號 |
| `#settings/login-methods` | 登入方式 | `#video/login-methods` | 管理帳號登入方式、聯絡資料與雙重驗證 |
| `#settings/ads-data-sync` | 廣告數據同步 | `#marketing/ads-data-sync` | 觸發並監控 Google Ads、Facebook Ads、GA4 與 Search Console 同步 |
| `#settings/ads-tags` | 廣告標籤 | `#marketing/ads-tags` | 管理 Campaign 共用標籤及啟用狀態 |
| `#settings/ads-email-alert` | 電郵預警通知 | `#marketing/ads-email-alert` | 檢視成效變化並寄出 CPC／CPA 上升預警 |
| `#settings/form-settings` | 表格設定 | `#website/form-settings` | 設定網站查詢表單 |
| `#settings/analytics-connections` | 分析工具連接 | `#website/analytics-connections` | 查看網站與分析工具帳戶的連接 |

舊網址由 `resolveRoute` 自動轉到新路徑，書籤與分享連結不會失效。設定目錄的單一來源是 `src/lib/settingsCatalog.ts`；主題選擇由 `src/lib/layoutTheme.ts` 管理。

## 系統設定入口與功能

| 路徑 | 頁面 | 功能 |
|---|---|---|
| `#settings/profile` | 個人設定 | 查閱登入員工資料。員工資料由 OTC2 同步，此處供查閱 |
| `#settings/staff-directory` | 員工列表 | 查看員工及職位等資料，按介面權限管理用戶身份標籤 |
| `#settings/companies` | 公司管理 | 管理公司資料及銀行帳戶 |
| `#settings/brands` | 品牌管理 | 管理品牌與所屬公司 |
| `#settings/options` | 選項設定 | 以列表管理網站與系統表單的開發平台選項；可拖曳調整排序，並按編輯圖示開啟彈窗修改名稱與排序數字 |
| `#settings/credit-cards` | 信用卡管理 | 以列表管理公司付款信用卡；可切換啟用／停用，並按編輯圖示開啟彈窗修改 |
| `#settings/quotation-settings` | 客戶報價設定 | 以列表查閱及配置報價類型；可切換啟用／停用。此頁目前以本次會話的資料呈現 |
| `#settings/terms-conditions` | 條款及細則管理 | 以列表管理對應報價類型的條款範本；按編輯圖示開啟彈窗修改 |
| `#settings/users` | 用戶管理 | 由員工列表選擇用戶並管理登入資料 |
| `#settings/system-notifications` | 電郵通知紀錄 | 查看已設定的系統電郵及其預覽 |
| `#settings/login-logs` | 登入紀錄 | 查看用戶登入記錄 |
| `#settings/ai-usage` | AI 用量統計 | 按功能、供應商及模型查看調用、Token 及估算成本 |

## 存取

個人設定可由登入員工使用。其餘設定按系統設定的管理層規則開放。身份標籤在「員工列表」或「用戶管理」指派，頁面進出在「權限矩陣」設定。左下角「設置」入口所有登入員工可見，卡片按權限過濾；集中過來的 11 個模組設定頁沿用它們原本在各自模組的開放程度。

## 開發管理

- 開發成本不再有設定頁。舊網址 `#settings/development-cost` 回到系統設定首頁。
- 頁面規格與歷史開發需求不再有設定頁。目錄見 [PRD 功能描述](./PRD-功能描述.md)。

## 驗收項目

- 從左下角「設置」進入設置總覽（需先開啟 `LAYOUT_THEME_SWITCH_ENABLED` 並切到現代版面），核對分類卡片、搜尋與卡片數量；點擊卡片後側欄維持在設置情境，頂部導覽仍為原本模組。
- 目前暫時關閉主題切換：確認右上角沒有切換按鈕、第一次進入沒有提示浮窗，外觀與舊版一致。
- 以舊網址（例如 `#video/channels`）在現代版面直接開啟，確認自動轉到 `#settings/channels`；切回經典後 `#settings/channels` 會回到 `#video/channels`。
- 從個人設定查閱本人資料。改用已獲授權的管理帳戶後，核對管理頁面的入口和可執行動作。
- 直接開啟 `#settings/prd`，確認回到系統設定首頁，側欄不再出現「PRD功能描述」。
- 直接開啟 `#settings/development-cost`，確認回到系統設定首頁，側欄不再出現「開發成本」。

## 修改紀錄

| 日期 | 摘要 |
|---|---|
| 2026-12-21 | `#settings/options` 可拖曳調整開發平台選項排序；編輯彈窗可修改排序數字。 |
| 2026-12-21 | `#settings` 選項設定四頁（信用卡管理、客戶報價設定、條款及細則管理、選項設定）改為與文件類型／項目類型相同的列表版面：欄位列表、搜尋、編輯圖示彈窗；有啟用狀態的項目以開關切換。 |
| 2026-12-16 | 移除 `#settings/development-cost`。時薪版本、成本匯總與 Excel 匯出一併撤下；舊網址回到系統設定首頁。 |
| 2026-12-16 | 移除 `#settings/prd`。頁面規格與歷史開發需求改由 [PRD 功能描述](./PRD-功能描述.md) 索引；舊網址回到系統設定首頁。 |
| 2026-12-16 | 移除 `#settings/roles`。身份標籤在員工列表或用戶管理指派，頁面進出在權限矩陣設定；舊網址轉到 `#settings/permissions-matrix`。 |
| 2026-12-16 | 移除 `#settings/email-connection`。Resend 是否已設定改在「整合連接與憑證」查看；舊網址轉到 `#settings/integrations`。 |
| 2026-12-10 | 新增左下角「設置」入口與仿工具中心的設置總覽；五個模組的 11 個設定頁集中至 `#settings/*`，舊網址自動轉址。同一批改動以「現代」版面提供，原版面保留為「經典」；主題切換按鈕與首次提示目前暫時關閉（`LAYOUT_THEME_SWITCH_ENABLED = false`），線上維持經典版面。 |
| 2026-12-01 | 核對設定選單與個人資料模式，補充三個開發管理入口及 PRD 清單的固定捲動行為。 |
