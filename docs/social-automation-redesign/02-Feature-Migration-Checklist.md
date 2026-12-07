# MPS 社媒自動化營運重構 · 功能遷移與改造清單

> **配合文件**：[01-UI-UX-Design-Spec.md](./01-UI-UX-Design-Spec.md)  
> **建立日期**：2026-12-07  
> **用途**：供產品與工程團隊逐項核對舊功能去向、檔案重構範圍、路由相容規則與分階段驗收，確保合併重構過程中**零功能遺失、零壞連結**。

---

## 一、舊頁面 → 新去向全量對照表（16 頁 → 6 主菜單 + 1 詳情 + 1 管理區）

| 舊分區 (`zone`) | 舊頁面 (`page`) | 舊名稱 | 新歸屬位置 | 改造方式 |
|---|---|---|---|---|
| `social` | `overview` | 今日工作 | **今日待辦** (`today`) | 大改：拆成「待審核 / 待我發佈 / 異常處理 / 全部內容」4 步驟分頁，同時納入網站文章 |
| `social` | `radar` | 內容熱點 | **內容熱點** (`radar`) | **保留不動**，僅將「查看已生成」連結導向新版內容審核室 |
| `social` | `queue` | 進度看板 | **今日待辦 > 全部內容（看板視圖）** | 合併降級：不再佔獨立二級菜單，作為全部內容的「清單/看板」切換視圖 |
| `social` | `studio` | 審核工作室 | **內容審核室** (`studio`) | 大改合併：與 `seo/studio` 合一為雙欄自適應審核室，不佔頂部菜單 |
| `social` | `calendar` | 發佈日曆 | **內容排期 > 週日曆** (`calendar`) | 升級合併：同時呈現社媒熱點批次與網站專文，支援拖拉改期 |
| `social` | `library` | 素材庫 | **素材庫** (`library`) | 輕度簡化：優化卡片視覺，並與內容審核室換圖流程打通 |
| `social` | `accounts` (組管理) | 品牌與帳號 | **賬號分組** (`groups`) | 改名拆分：獨立為最右側二級菜單，專注分組、綁定主站、推廣連結、每日上限 |
| `social` | `accounts` (編輯帳號) | 品牌與帳號 | **賬號管理 > 社媒賬號** (`accounts&tab=social`) | 拆分遷移：移至「賬號管理」Tab 2，集中管理所有社媒賬號與 OAuth |
| `seo` | `sites` | 站點清單 | **賬號管理 > 官網站點** (`accounts&tab=sites`) | 合併改造：移至「賬號管理」Tab 1，白話化卡片與操作 |
| `seo` | `site` (新建) | 接入精靈 | **賬號管理 > 官網站點 > 接入新網站** | 簡化：由 5 步精簡為 3 步，進階 SEO 欄位自動套用預設值 |
| `seo` | `site` (詳情) | 站點詳情 | **賬號管理 > 官網站點 > 站點詳情** | 簡化：5 個 Tab 縮減為 3 個 Tab，技術欄位折疊進「進階技術設定」 |
| `seo` | `keywords` | 關鍵字庫 | （已搬至 SEO 雷達） | 維持既有 redirect 至 `#tools-center/seo-radar` 關鍵字庫 |
| `seo` | `plan` | 排程表 | **內容排期 > 站點排程表** (`calendar&tab=plan`) | 合併簡化：整合進「內容排期」次級視圖，強化「只看缺關鍵字」一鍵篩選 |
| `seo` | `articles` | 文章佇列 | **今日待辦**（各狀態分頁 + 全部內容） | 合併吸收：網站文章與社媒批次共列，可用「來源類型」篩選純網站文 |
| `seo` | `studio` | 文章審核工作室 | **內容審核室** (`studio`) | 合併統一：與社媒審核室合一，保留預覽/編輯/SEO 檢查/手動發佈/批准排定 |
| `seo` | `publish` (待回填) | 發佈回執 | **今日待辦 > 待我發佈** | 合併改造：與社媒手動發佈統一成「複製內容 + 開後台 + 回填連結」流程 |
| `seo` | `publish` (回執紀錄) | 發佈回執 | **內容排期 > 發佈紀錄** (`calendar&tab=logs`) | 合併簡化：表格精簡為 5 欄白話狀態，技術 JSON 折疊進彈窗 |
| `seo` | `digest` | 每日日報 | **右上角 ⚙️ 管理設定 > 每日日報** (`admin&tab=digest`) | 收納隱藏：僅管理員可見 |
| `seo` | `usage` | 用量看板 | **右上角 ⚙️ 管理設定 > AI 用量與費用** (`admin&tab=usage`) | 收納隱藏：僅管理員可見 |
| `seo` | `settings` | 設定 | **右上角 ⚙️ 管理設定 > AI 與安全上限** (`admin&tab=settings`) | 收納隱藏：僅管理員可見，術語全面白話化 |

---

## 二、現有程式碼檔案處置清單（`src/components/tools-center/content/`）

> 以下為未來進入開發階段時的檔案異動藍圖（本次僅作設計規劃，尚未修改程式碼）。

### 1. 殼層與路由（核心改動）
- [ ] `src/lib/contentTypes.ts` — 簡化路由型別（移除 `ContentZone` 雙區依賴或標為 deprecated，定義統一 `ContentPage` 與 sub-tab）。
- [ ] `src/lib/contentNavigation.ts` — 重寫 `parseContentRoute` / `buildContentHash`，實作舊 URL 自動轉址相容表（見第三節）。
- [ ] `src/components/tools-center/content/ContentAutomationCenter.tsx` — 移除 `ContentZoneTabs` 與 SEO 專用 `ContentMetricBar`，改為單一統一殼層（6 格菜單 + 右上角自動營運開關 + 管理員設定入口 + 條件式全域異常條）。
- [ ] `src/components/tools-center/content/shell/ContentZoneTabs.tsx` — **標記廢棄並移除引用**。
- [ ] `src/components/tools-center/content/social/SocialSubNav.tsx` — 重構為新版 6 格導航列（含待辦角標數字與賬號異常小點），順序固定為：`今日待辦 → 內容熱點 → 內容排期 → 素材庫 → 賬號管理 → 賬號分組`。

### 2. 保留不動的模塊
- [ ] `src/components/tools-center/content/social/RadarView.tsx` — **保留原有介面與功能**，僅更新生成後跳轉的 `navigate` 目標至新版 `studio`。
- [ ] `src/components/tools-center/content/social/RadarCsvImportDialog.tsx` — **保留不動**。

### 3. 重構與合併的模塊
- [ ] **今日待辦**：重構 `SocialDeskView.tsx`，吸收 `QueueView.tsx`（作為全部內容的看板切換）、`ArticleQueueView.tsx`（網站文章清單）與 `PublishLogView.tsx` 中的「待回填」手動發佈功能。
- [ ] **內容審核室**：整合 `social/StudioView.tsx` 與 `seo/ArticleStudioView.tsx`（複用 `ArticleEditor.tsx`、`SeoQaPanel.tsx`、`ImagePickerPanel.tsx`、`ImagePromptRewrite.tsx`、`RegenerateContentDialog.tsx`），提供統一的兩欄審核介面。
- [ ] **內容排期**：重構 `social/CalendarView.tsx`，內嵌「週日曆（合併網站與社媒）」、「站點排程表（複用簡化後的 `seo/PlanBoardView.tsx`）」與「發佈紀錄（複用簡化後的 `seo/PublishLogView.tsx` 日誌分頁）」。
- [ ] **素材庫**：輕度優化 `social/LibraryView.tsx` 文案與審核室選圖連動。
- [ ] **賬號管理**：新建統一容器 `AccountsHubView.tsx`，內含兩個 Tab：
  - Tab 1（官網站點）：收編並簡化 `seo/SiteListView.tsx`、`seo/SiteWizard.tsx`（5 步縮為 3 步）、`seo/SiteDetailView.tsx`（5 Tab 縮為 3 Tab + 進階設定折疊）。
  - Tab 2（社媒賬號）：從 `social/accounts/SocialAccountsView.tsx` 抽出「編輯帳號」列表與 `AccountEditorDialog.tsx`、`CreateAccountsDialog.tsx`、`SocialOAuthCallbackPage.tsx`。
- [ ] **賬號分組**：將 `social/accounts/SocialAccountsView.tsx` 的「組管理」獨立為 `AccountGroupsView.tsx`（搭配簡化後的 `GroupEditorDialog.tsx`、`GroupDialogs.tsx`），顯示目標官網、社媒成員、推廣連結與今日產量進度。
- [ ] **管理設定（僅管理員）**：新建 `AdminSettingsView.tsx`，以 3 個 Tab 收納 `seo/ContentSettingsView.tsx`、`seo/UsageView.tsx`、`seo/DigestView.tsx`。

---

## 三、路由重構與舊連結相容清單

為避免日報 Email、書籤或既有提示連結失效，所有舊版 `#tools-center/social-automation?zone=...&page=...` 均需自動無縫轉向：

| 舊版 URL 參數 | 新版目標頁面 |
|---|---|
| `?zone=social&page=overview`（或無參數） | `?page=today`（今日待辦 > 待審核） |
| `?zone=social&page=radar` | `?page=radar`（內容熱點） |
| `?zone=social&page=queue` | `?page=today&tab=all&view=board`（今日待辦 > 全部內容看板） |
| `?zone=social&page=studio&id=XXX` | `?page=studio&type=social&id=XXX` |
| `?zone=social&page=calendar` | `?page=calendar`（內容排期 > 週日曆） |
| `?zone=social&page=library` | `?page=library`（素材庫） |
| `?zone=social&page=accounts` | `?page=groups`（賬號分組） |
| `?zone=seo&page=sites` | `?page=accounts&tab=sites`（賬號管理 > 官網站點） |
| `?zone=seo&page=site`（無 id） | `?page=accounts&tab=sites&action=new`（接入新網站） |
| `?zone=seo&page=site&id=XXX` | `?page=accounts&tab=sites&id=XXX`（網站詳情） |
| `?zone=seo&page=plan` | `?page=calendar&tab=plan`（內容排期 > 站點排程表） |
| `?zone=seo&page=articles` | `?page=today&tab=all&source=seo`（依舊 `focus` 對應至待審/異常分頁） |
| `?zone=seo&page=studio&id=XXX` | `?page=studio&type=article&id=XXX` |
| `?zone=seo&page=publish` | `?page=today&tab=publish`（若有待回填）或 `?page=calendar&tab=logs` |
| `?zone=seo&page=settings` | `?page=admin&tab=settings`（非管理員導回 `today` 並提示權限） |
| `?zone=seo&page=usage` | `?page=admin&tab=usage` |
| `?zone=seo&page=digest` | `?page=admin&tab=digest` |
| `?zone=seo&page=keywords` | 維持跳轉至 `#tools-center/seo-radar` 關鍵字庫 |

---

## 四、文案白話化改造檢核清單

開發完成前需逐頁檢查，確保畫面上不再出現以下對運營不友善的字眼：

- [ ] 移除「網站內容自動化」作為獨立分區名稱，統一稱為「社媒自動化營運」。
- [ ] 「品牌與帳號」全面改名為「賬號分組」。
- [ ] 站點卡片移除 `Tier A1/A2/B`、`adapter` 原始英文值，改為「自動發佈 / 手動複製發佈 / 自動存草稿」與中文系統名稱。
- [ ] `SiteDetailView` 中的 `slugRule`、`canonicalBase`、`jsonLdType`、`robotsDraft`、`fingerprint` 全部移入預設折疊的「進階技術設定」。
- [ ] `ContentSettingsView` 中的「熔斷模式（full / single_score / vector_only / fetch_only）」改為「省錢保護模式（完整模式 / 精簡檢查 / 僅用圖卡 / 暫停 AI 生成）」。
- [ ] 「發佈回執（待回填）」全面改為「待我發佈（複製貼上並回填連結）」。
- [ ] 所有紅燈異常訊息均符合「**白話問題原因 + 一鍵處理按鈕**」格式，不直接把後端英文錯誤碼或 stack 丟給運營看。

---

## 五、分階段開發與驗收 Checklist

### Phase 1：導航殼層與路由（骨架先通）
- [ ] 移除頂部「社媒營運 / 網站內容自動化」雙區 Tab。
- [ ] 建立新版 6 格二級菜單：`今日待辦`、`內容熱點`、`內容排期`、`素材庫`、`賬號管理`、`賬號分組`。
- [ ] 實作右上角「自動營運開關」與「⚙️ 管理設定（僅管理員可見）」。
- [ ] 驗證所有舊版 Hash 連結皆能正確轉址不報錯。

### Phase 2：賬號管理與賬號分組（資產解耦）
- [ ] 上線「賬號管理」雙 Tab（官網站點 + 社媒賬號），置於「賬號分組」左側。
- [ ] 完成官網站點「3 步接入精靈」與「3 Tab 站點詳情 + 進階設定折疊」。
- [ ] 驗證 Beauty100 專用卡保護機制（無移除接入按鈕、連線測試正常）。
- [ ] 上線獨立的「賬號分組」頁，確認選擇主站、勾選社媒成員、分析推廣連結、每日上限皆正常運作。

### Phase 3：今日待辦與內容審核室（核心提效）
- [ ] 上線「今日待辦」4 步驟分頁（待審核 / 待我發佈 / 異常處理 / 全部內容），同時呈現熱點全平台包與網站關鍵字文章。
- [ ] 上線統一的「內容審核室」，支援熱點雙欄審核、網站專文單欄審核、品質檢查膠囊、素材庫換圖、手動發佈 3 步流程與管理員一鍵批准排期。
- [ ] 確認「內容熱點」維持原樣且生成後可順暢進入新版審核室。

### Phase 4：內容排期、管理設定與權限驗收
- [ ] 上線「內容排期」3 視圖（週日曆合併顯示 / 站點排程表 / 白話化發佈紀錄）。
- [ ] 上線右上角「管理設定」3 Tab（AI 與安全上限 / 用量與費用 / 每日日報），並驗證普通運營帳號登入時完全看不到此入口。
- [ ] 邀請 1～2 位實際運營人員進行無引導盲測（完成「看待辦 → 審核 → 複製發佈 → 建分組」），確認無卡點即可上線。
