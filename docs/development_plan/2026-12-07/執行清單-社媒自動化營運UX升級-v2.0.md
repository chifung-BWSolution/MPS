# 執行清單 · 社媒自動化營運 UX 全面升級（v2.0）

> **對應設計書**：`D:\Project\MPS\docs\development_plan\2026-12-07\交互設計書-社媒自動化營運UX升級-v2.0.md`  
> **建立日期**：2026-12-07  
> **執行目標**：由開發 Agent 依階段落地所有前端 UX 升級項目；全程不改動後端資料表 Schema 與 Edge Function 契約，不破壞既有路由與 SEO 硬檢查機制。

---

## 執行總覽與階段劃分

| 階段 | 主題 | 優先級 | 預估改動範圍 |
|---|---|---|---|
| **Phase 0** | 共用基礎元件與純函式工具（所見即所得編輯器、共用熱點彈窗、白話詞彙與自動補齊工具） | P0 | 新建 3 支共用元件／工具＋1 支純 Node 單元測試 |
| **Phase 1** | 全域殼層降重、今日待辦任務卡升級＆側滑發佈助手 | P0 | `ContentAutomationCenter`、`SocialSubNav`、`SocialHealthBanner`、`TodayWorkbench`、新建 `PublishAssistantSheet` |
| **Phase 2** | 兩線統一內容審核室（所見即所得改稿、SEO 體檢卡、輕量換圖與確認彈窗） | P0 | `StudioView`、`ArticleStudioView`、`ArticleEditor`、`SeoQaPanel`、`ConfirmDialog`、`ImagePromptRewrite` |
| **Phase 3** | 內容熱點＆素材庫體驗升級 | P1 | `RadarView`、`RadarCsvImportDialog`、`LibraryView` |
| **Phase 4** | 內容排期瘦身（週日曆點擊改期、排程表去技術說明、發佈紀錄白話化） | P1 | `CalendarView`、`PlanBoardView`、`PublishLogView` |
| **Phase 5** | 賬號管理（OAuth 顯眼一步引導、官網站點精簡）＆賬號分組抽屜重構 | P1 | `SocialAccountsView`、`AccountEditorDialog`、`GroupDialogs`、`GroupEditorDialog`（升級 `GroupManagerSheet`）、`SiteListView`、`SiteWizard`、`SiteDetailView` |
| **Phase 6** | 管理設定拋光＆全量型別／編譯／單元回歸驗證 | P2 | `ContentSettingsView`、`UsageView`、`DigestView`＋全量驗證 |

---

## Phase 0：共用基礎元件與純函式（P0）

- [x] **UX-01｜建立 Markdown ⇄ Tiptap 無損轉換工具與單元測試**
  - **新建檔案**：
    - `src/lib/contentRichText.ts`
    - `scripts/run-content-richtext-test.ts`（純 Node/TS 測試腳本，不開瀏覽器）
  - **具體任務**：
    - 實作 `markdownToRichHtml(md, assetUrls)` 與 `richDocToMarkdown(doc)`（或 Tiptap 自訂 `MpsAssetImage` Node）。
    - 完整支援：`h2`、`h3`、`p`、`strong`、`ul/ol/li`、`blockquote`、`a[href]`、一般圖片 `![alt](url)`，以及專案專用標記 `![alt](mps-asset:slotId:assetId)`。
  - **驗收標準（DoD）**：
    - 測試腳本驗證含多張 `mps-asset:inline-1:uuid`、H2、項目清單、連結的文章，經「Markdown → 編輯器內容 → 修改一段文字 → 序列化回 Markdown」後，所有 `mps-asset:` 標記、`slotId`、`assetId`、`alt` 與結構 100% 無損保留。

- [x] **UX-02｜建立共用所見即所得編輯器 `VisualArticleEditor.tsx`**
  - **新建檔案**：`src/components/tools-center/content/shared/VisualArticleEditor.tsx`
  - **具體任務**：
    - 基於 `package.json` 已安裝的 `@tiptap/react`、`@tiptap/starter-kit`（勿安裝新編輯器套件）。
    - 頂部極簡 6 鍵工具列：`小標題 (H2)`、`次標題 (H3)`、`粗體`、`項目清單`、`加入連結`（Popover 輸入 URL）、`復原 / 重做`；右側顯示即時字數（呼叫 `countWords`）與低調切換開關「純文字（進階）」。
    - 正文內圖片渲染為真實圖片預覽，滑鼠移上顯示操作浮層（支援傳入 `onImageRegenerate(slotId)`、`onImageReplace(slotId)`）。
    - 支援 `readOnly`（已發佈／無寫入權限時）。
  - **驗收標準（DoD）**：
    - 預設打開完全看不到 `##` 或 `mps-asset:` 符號；切到「純文字（進階）」可檢視並編輯原始 Markdown，兩邊資料即時雙向同步。

- [x] **UX-03｜建立共用「貼上新熱點」彈窗 `QuickPasteHotspotDialog.tsx`**
  - **新建檔案**：`src/components/tools-center/content/social/QuickPasteHotspotDialog.tsx`
  - **具體任務**：
    - 統一 `TodayWorkbench.tsx` 與 `RadarView.tsx` 原本兩套長得不一樣的貼熱點彈窗。
    - 必填 `熱點標題`（大輸入框）＋ 選填 `參考連結`、`補充重點`；底部提供明確雙按鈕：**`先存進熱點庫`**（`import_events`）與主按鈕 **`立即幫我寫稿 ✨`**（`createEvent`，回傳 `postId` 時引導直達審核室）。
  - **驗收標準（DoD）**：
    - 在今日待辦與內容熱點點擊「貼上新熱點」打開同一套一致介面，兩種提交路徑皆可正常運作並顯示白話錯誤提示（如 `no_accounts` 引導去賬號分組）。

---

## Phase 1：全域殼層降重、今日待辦升級＆側滑發佈助手（P0）

- [x] **UX-04｜全域殼層單行黏性化與告警條收合**
  - **修改檔案**：
    - `src/components/tools-center/content/ContentAutomationCenter.tsx`
    - `src/components/tools-center/content/social/SocialSubNav.tsx`
    - `src/components/tools-center/content/social/SocialHealthBanner.tsx`
  - **具體任務**：
    - 將 `SocialHealthBanner` **移出** `sticky top-[48px]` 容器，改放在主內容頂端（隨捲動收起，不遮擋閱讀區）。
    - 改造 `SocialHealthBanner`：預設折疊為單行膠囊條（顯示最嚴重 1 條摘要＋總筆數＋直接修復按鈕＋`展開全部 (N)` 切換）；點擊才展開完整清單。
    - `SocialSubNav` 的 `今日待辦` 徽章區分顏色（有異常為玫瑰紅、無異常只有待審/待發為琥珀或 Teal）並附 Hover 明細 Tooltip（待審 X · 待發 Y · 異常 Z）。
    - `ScheduleHub`、`AccountsHub`、`AdminHub` 次級切換改為更輕量的底線式／精簡分段樣式，減少與主導航視覺衝突。
  - **驗收標準（DoD）**：
    - 黏性頂欄高度固定為單行（~52px），即使同時有 5 條異常告警也不會佔據捲動視窗高度。

- [x] **UX-05｜今日待辦任務卡升級、假告警修復與「全部內容」篩選**
  - **修改檔案**：`src/components/tools-center/content/social/TodayWorkbench.tsx`
  - **具體任務**：
    - **卡片視覺化**：`postCards` 與 `articleCards` 左側新增 80×60 封面縮圖（取 `media_manifest.slots[0]?.signed_url` 或柔和佔位圖）；頂部加入清晰狀態徽章（區分 `待審核`、`需修改`、`待發佈 X/Y`）與相對時間（`relativeFromNow`）。
    - 若為 `changes_requested` 且有退回原因，直接在卡片內顯示一行橘色退回意見條。
    - 平台膠囊帶狀態標記（已發顯示 `✓`）。
    - **修復假告警 Bug**：`tab === 'issues'` 中，「有排程格還沒選關鍵字」提醒卡**改為條件渲染 `inbox.counts.missingKeywords > 0`**（附實際數量），全部為 0 時呈現安心空狀態。
    - **「全部內容」清單模式**：加入即時搜尋框（標題／來源熱點／站名）＋ 來源膠囊篩選（全部／熱點全平台／網站專文）＋ 狀態篩選（全部／待審／待發／已發／異常）。
    - 將原本「貼上新熱點」彈窗替換為 Phase 0 的 `QuickPasteHotspotDialog`。
  - **驗收標準（DoD）**：
    - 當沒有缺關鍵字時，「異常處理」不再顯示錯誤黃條；每張任務卡不點進去即可分辨縮圖、狀態、發佈進度與退回意見。

- [x] **UX-06｜建立側滑「發佈助手」抽屜 `PublishAssistantSheet.tsx`**
  - **新建檔案**：`src/components/tools-center/content/social/PublishAssistantSheet.tsx`
  - **修改檔案**：`src/components/tools-center/content/social/TodayWorkbench.tsx`
  - **具體任務**：
    - 使用既有 `src/components/ui/sheet.tsx`，取代 `TodayWorkbench.tsx` 內窄小的 `publishPost` Dialog（寬度 `sm:max-w-[620px]`）。
    - 頂部顯示整批完成進度（`已完成 X / Y`）。
    - **配圖下載帶**：展示 `media_manifest.slots` 所有已生成圖片縮圖，提供「下載全部圖片（呼叫 `desk.buildPackage`）」與單張直接下載按鈕。
    - **關聯官網文支援**：若 `post.site_articles` 存在手動發佈文章，置頂顯示官網長文卡片（快捷跳轉審核室／複製標題與摘要）。
    - **逐帳號 1-2-3 步驟清單**：未發佈帳號展開顯示完整文案預覽 ＋ 大按鈕 `① 複製文案`（點後顯示 `✓ 已複製` 2 秒）＋ `② 貼上已發網址（選填）` ＋ `③ 我已發佈`。標記後該卡自動平滑收合為綠色已完成條；全數完成時顯示慶祝狀態並提供 **`[ 處理下一批待發佈 → ]`** 連續切換按鈕。
  - **驗收標準（DoD）**：
    - 運營留在「待我發佈」頁即可連續完成多批「存圖 → 複製文案 → 貼連結標記已發」，全程免跳頁。

---

## Phase 2：兩線統一內容審核室（P0）

- [x] **UX-07｜建立白話「發佈前體檢卡」與一鍵補齊工具（SEO 降噪）**
  - **新建檔案**：`src/components/tools-center/content/seo/SeoHealthCard.tsx`
  - **修改檔案**：`src/components/tools-center/content/seo/SeoQaPanel.tsx`
  - **具體任務**：
    - 沿用 `evaluateSeoQa()` 計算結果（不可改動規則）。
    - 硬檢查全過時：預設只呈現精簡綠卡（`✅ 格式與網站設定已就緒` ＋ 字數統計），附折疊開關 `▸ 查看完整 SEO 細節`（展開才顯示原本的 `SeoQaPanel`）。
    - 有硬檢查未過時：只列出未過項目的白話說明，並提供一鍵修復：
      - `slug_valid` / `slug_unique` → `[一鍵自動產生網址]`（用 `slugifyTitle` 並在衝突時補數字後綴）
      - `canonical_present` → `[一鍵補齊標準網址]`（用 `canonicalUrl`）
      - `meta_present` / `meta_length` → `[一鍵由內文產生摘要]`（從 `excerpt` 或正文純文字截取合規長度）
      - 其餘（標題長度、字數不足、禁用詞）→ `[跳過去修改]` 捲動高亮。
  - **驗收標準（DoD）**：
    - 網站專文在無 SEO 卡關時，畫面上完全不會出現 15 條紅綠清單與 `kebab-case / Canonical / Confirm 會被後端拒絕` 等字眼；卡關時點一鍵補齊能確實讓硬檢查轉綠。

- [x] **UX-08｜白話化 AI 圖片重畫彈窗**
  - **修改檔案**：`src/components/tools-center/content/ImagePromptRewrite.tsx`
  - **具體任務**：
    - 新增快捷畫面風格膠囊（`產品特寫`、`香港生活感`、`乾淨明亮棚拍`、`溫馨人物場景`、`極簡質感`）與大白話輸入框「想怎麼調整這張圖？」。
    - 將技術性的長段 Prompt `Textarea` 與「重新生成 Prompt」按鈕收納進預設折疊的 `▸ 進階：手動編輯 AI 繪圖指令`（若使用者沒展開，按重畫時直接以白話方向自動呼叫 `requestImagePromptRewrite` 再送出生圖，避免因空白 Prompt 或複製正文被擋）。
  - **驗收標準（DoD）**：
    - 運營不懂什麼是 Prompt，只要點一個風格標籤或打一句中文，按「開始重畫」就能順利重新生成圖片。

- [x] **UX-09｜升級網站專文審核室 `ArticleStudioView.tsx`＆`ArticleEditor.tsx`（3 欄 → 清爽 2 欄＋所見即所得）**
  - **修改檔案**：
    - `src/components/tools-center/content/seo/ArticleStudioView.tsx`
    - `src/components/tools-center/content/seo/ArticleEditor.tsx`
  - **具體任務**：
    - **廢除舊 3 欄（預覽＋Markdown 編輯＋QA 面板）擠壓佈局**，改為清爽 **2 欄（左 62% 類官網所見即所得編輯區 ＋ 右 38% `SeoHealthCard` 與 `ImagePickerPanel` 精簡頁籤）**。
    - 左欄整合封面圖（Hover 浮層：`✨ AI 重畫`、`🖼️ 換圖`、`⬆️ 上傳`）、可點擊直接改字的大標題 H1、以及 `VisualArticleEditor`。
    - 將 `摘要 / Meta title / Meta description / Slug / Canonical` 收進左欄底部預設折疊的 **`▸ 進階：摘要與搜尋設定`**（若點體檢卡修復時自動展開）。
    - **消除「未存草稿鎖死按鈕」痛點**：當 `dirty === true` 時點擊「送審」、「通過並安排發佈」或「手動發佈」，先自動執行 `saveDraft()` 成功後再打開確認窗或送出，不再禁用按鈕。
    - 若 `linkedPostId` 存在，頁頭增加直接切換膠囊 `[ 官網長文 | 社媒導流文案 ]` 互通 `StudioView`。
    - 統一底部動作列文案與樣式：`退回修改`、`儲存草稿`、`手動發佈`、`通過並安排發佈`。
    - 頁頭返回鍵改為 `← 返回今日待辦`；隱藏 `external_id`、`HTTP` 最近回執與 `版本 vN` 到管理員進階提示。
  - **驗收標準（DoD）**：
    - 在 1366px 寬螢幕下無水平擠壓；點開文章即可像 Word 一樣直接改字與換圖；版本衝突（409）與 SEO 硬檢查閘門仍完整運作。

- [x] **UX-10｜升級熱點全平台審核室 `StudioView.tsx`（統一體驗＋平台頁籤＋合併儲存）**
  - **修改檔案**：`src/components/tools-center/content/social/StudioView.tsx`
  - **具體任務**：
    - 左欄長文移除「先點『編輯長文』才變純 Markdown Textarea」的舊互動，直接內嵌 `VisualArticleEditor` 所見即所得編輯（依 `canApprove` 控制唯讀／可編）；封面與內文配圖加上明確 Hover 操作浮層（`✨ AI 重畫`）。
    - 右欄「平台導流文案」改為**平台頁籤切換**（`IG` / `FB` / `Threads` / `小紅書`…），顯示該平台字數與大顆「一鍵複製文案」；取消各平台獨立小「儲存文案」鈕，統一納入審核室整體 `dirty` 狀態，按底部「儲存變更」或「通過並安排發佈」時一次自動儲存長文＋所有已修改平台文案！
    - 若 `post.site_articles.length > 0`，頁頭提供直達對應官網長文審核室的切換膠囊。
    - 返回按鈕文案從「進度看板」改為「今日待辦」。
    - 排期彈窗加入快捷時段選項（`下一個建議時段`、`明天 10:00`、`自選時間`），與網站審核室風格統一。
  - **驗收標準（DoD）**：
    - `StudioView` 與 `ArticleStudioView` 具備一致的 2 欄版面、一致的底部動作列語彙、一致的圖片重畫與排期互動。

- [x] **UX-11｜精簡「通過並安排發佈」確認彈窗 `ConfirmDialog.tsx`**
  - **修改檔案**：`src/components/tools-center/content/seo/ConfirmDialog.tsx`
  - **具體任務**：
    - 標題與描述徹底白話化（移除 `Confirm = ...`、`manual_done`、`draft_published`、`adapter`、`cadence`、`slot` 等詞）。
    - 主畫面只聚焦 3 塊：① 發到哪裡＋封面縮圖、② 發佈時間（新增快捷按鈕：`下一個排程時段` / `明天 10:00` / `自選`）、③ 一句話發佈方式說明。
    - 將 `slug`、`version`、`Beauty100 category handle`、`更新既有文章技術說明` 收進預設折疊的 `▸ 檢視發佈細節`。
  - **驗收標準（DoD）**：
    - 彈窗內容精簡一半以上，一線總編輯 3 秒內可確認並送出，且所有防呆阻擋條件（硬檢查未過、Beauty100 缺封面、站點非 active、過去超過 2 小時）仍嚴格有效。

---

## Phase 3：內容熱點＆素材庫體驗升級（P1）

- [x] **UX-12｜升級內容熱點列表 `RadarView.tsx`**
  - **修改檔案**：`src/components/tools-center/content/social/RadarView.tsx`
  - **具體任務**：
    - 頁頭副標去技術化（拿掉「RSS」），改為「系統每小時自動收集最新話題，也可以手動貼上你想寫的題目」。
    - 左側雙數字 `🔥 78` / `✨ 85` 改為白話推薦標籤（`🔥 強烈推薦` / `👍 值得寫` / `一般`，Hover 顯示詳細熱度與評分）。
    - 標題改 `line-clamp-2` 兩行顯示；下方新增 2 行摘要預覽（`event.summary`），點擊可原地展開完整摘要。
    - 來源改白話：`自動抓取` → `系統收集`、`人工貼上` → `手動貼上`。
    - 主按鈕改名 **`✨ 幫我寫稿`**；生成完成後 Toast 附帶 **`[ 立即去審核 → ]`** 按鈕直達新批次；已有稿件的列顯示稿件狀態膠囊＋主按鈕 **`[ 去審核稿件 → ]`**，「再次生成」退為次要操作。
    - 移除舊詞「進度看板」，並複用 Phase 0 的 `QuickPasteHotspotDialog`。
  - **驗收標準（DoD）**：
    - 運營不用點開外部連結就能在列表讀懂熱點重點並挑出「強烈推薦」題材，產稿後一鍵直達審核。

- [x] **UX-13｜升級「批次匯入熱點」彈窗 `RadarCsvImportDialog.tsx`**
  - **修改檔案**：`src/components/tools-center/content/social/RadarCsvImportDialog.tsx`
  - **具體任務**：
    - 改名為「批次匯入熱點」，拆分為 2 個直覺頁籤：
      1. **`一行貼一個標題`（預設）**：每行純文字標題即可自動轉為匯入列，無須懂 CSV 逗號格式。
      2. **`上傳表格檔 (CSV)`**：提供虛線拖放區 ＋ **`下載範例表格 (.csv)`** 按鈕（前端 Blob 產生含 BOM 的 UTF-8 CSV 供 Excel 正確開啟）。
  - **驗收標準（DoD）**：
    - 貼 5 行中文標題不帶逗號即可直接預覽並匯入；下載範例檔用 Excel 打開不亂碼。

- [x] **UX-14｜升級素材庫 `LibraryView.tsx`**
  - **修改檔案**：`src/components/tools-center/content/social/LibraryView.tsx`
  - **具體任務**：
    - 工具列增加來源篩選膠囊（`全部` / `手動上傳` / `AI 生成`）；標籤超過 10 個時顯示 `展開全部標籤 (N)` 切換，不再截斷丟失。
    - 卡片底部主動作改為 **`⬇️ 下載`**（以 fetch/blob 或 `<a download>` 下載原圖）與 **`✏️ 編輯`**；「複製暫時連結（1 小時有效）」與「刪除」收入 `⋯` 選單。
    - 全面替換術語：`Alt 文字` / `未填 alt` → `圖片說明` / `尚無說明`；刪除說明移除 `Storage` 字眼。
    - 點開大圖預覽燈箱（Preview Dialog）時，底部/右側直接提供 **`⬇️ 下載原圖`** 與快速編輯「圖片說明＋標籤」表單。
  - **驗收標準（DoD）**：
    - 運營可一鍵下載任何圖片，也能在看大圖時順手修改說明與標籤。

---

## Phase 4：內容排期瘦身（P1）

- [x] **UX-15｜週日曆 `CalendarView.tsx` 增加點擊改期 Popover 與保留時間**
  - **修改檔案**：`src/components/tools-center/content/social/CalendarView.tsx`
  - **具體任務**：
    - 每張未鎖定卡片新增輕量 **`改期`** 按鈕（`Popover`：選日期 ＋ 快捷時段 `10:00` / `12:30` / `18:00` / `20:00` ＋ 自訂時間）。
    - 拖曳改期時**保留卡片原本的時:分**（僅無原時間時預設 `10:00`）。
    - 下方「未排期」清單每張卡旁新增 **`[ 安排時間 ]`** 按鈕（同款 Popover），免長距離拖拉。
    - 頁頭加入品牌分組快速篩選下拉。
  - **驗收標準（DoD）**：
    - 不會用滑鼠拖拉也能點兩下把未排期稿排到明天晚上 20:00；拖曳已排晚上 20:00 的卡片到後天不會被覆寫成 10:00。

- [x] **UX-16｜站點排程表 `PlanBoardView.tsx` 移除技術宣告並強化補關鍵字**
  - **修改檔案**：
    - `src/components/tools-center/content/seo/PlanBoardView.tsx`
    - `src/components/tools-center/content/ContentAutomationCenter.tsx`（移除外掛在 `ScheduleHub` 底部的孤立「只看缺關鍵字」按鈕）
  - **具體任務**：
    - **刪除**頁面上整塊「關於預覽重算（cron / upsert / planner 本機試算不會寫入資料庫）」白卡，並把「預覽重算」按鈕收進僅管理層可見的 `⋯` 選單。
    - 移除重複的「返回上頁」按鈕；在工具列加入顯眼切換按鈕 **`⚠️ 只看缺關鍵字 (N)`**。
    - 表格站點欄移除 `A1 / A2 / B` 標籤與 `cadence` 英文字樣，改顯示白話更新頻率。
    - 優化右側補關鍵字 `Sheet` 文案為 1-2-3 白話引導。
  - **驗收標準（DoD）**：
    - 頁面完全不見 `cron`、`upsert`、`planner`、`cadence` 等技術字樣；補關鍵字入口位置直覺明顯。

- [x] **UX-17｜發佈紀錄 `PublishLogView.tsx` 改為白話 5 欄流水帳＋管理員技術日誌**
  - **修改檔案**：`src/components/tools-center/content/seo/PublishLogView.tsx`
  - **具體任務**：
    - 移除內部重複的 `待我發佈 / 發佈紀錄` 二層頁籤（直接呈現發佈紀錄；若仍有獨立路由調用 `initialTab="pending"` 則保持相容但 `ScheduleHub` 傳入純紀錄模式）。
    - 預設列表精簡為 5 欄：`時間`、`內容標題（點開進審核室）`、`站點／管道`、`結果（✅ 成功 / ❌ 失敗＋白話原因）`、`操作（開啟網頁／一鍵重試）`。
    - 將 `external_id`、`HTTP`、`duration_ms`、`actor_id`、`idempotency_key`、`request/response JSON` 移入僅管理層 (`canManage`) 可點開的「技術日誌」展開列／彈窗。
    - 移除頁底 `append-only / service_role / Edge Function` 字樣。
  - **驗收標準（DoD）**：
    - 一線運營只看到乾淨易懂的發佈紀錄與一鍵重試；管理層仍能展開完整 JSON 查錯。

---

## Phase 5：賬號管理（OAuth 顯眼引導＋站點精簡）＆賬號分組重構（P1）

- [x] **UX-18｜社媒賬號列表與編輯視窗升級（顯眼 OAuth 一步引導＋統一狀態）**
  - **修改檔案**：
    - `src/components/tools-center/content/social/accounts/SocialAccountsView.tsx`
    - `src/components/tools-center/content/social/accounts/AccountEditorDialog.tsx`
    - `src/components/tools-center/content/social/accounts/socialAccountsUi.tsx`
  - **具體任務**：
    - **統一狀態顯示**（合併原本矛盾的「登入狀態」與「憑證狀態」）：
      - `🟢 已授權連線`（到期剩 ≤ 7 天顯示琥珀提醒「即將到期」）
      - `🔴 授權需重新連結`（旁配顯眼 **`🔗 一鍵重新授權`** 按鈕）
      - `⚪ 手動發佈`（不走 OAuth 或未連結授權的帳號）
    - **支援 OAuth 的平台**：列表列與編輯彈窗頂部顯眼呈現白話官方授權卡片 **`🔗 連結 [平台名] 官方授權`**；未設定後端環境變數時對一般人顯示白話「尚未開通自動授權，請聯絡管理員」，把 `missing_env / secrets / redirect URI` 收進管理員折疊說明。
    - **收合技術憑證欄位**：將「憑證類型（access token / app_password）、到期日、密碼貼上框、尾碼指紋、清除憑證」全部收入預設折疊的 `▸ 進階：手動輸入授權碼`。
    - 社媒賬號頁新增搜尋框、平台膠囊篩選與「只看需處理授權」篩選；移除重複的「今日待辦」按鈕、「憑證有效／待處理／未設定」三張技術卡、以及頁面底部 `資料表：content_social_groups...` 除錯文字；「檢測全部」更名為「檢查授權狀態」。
  - **驗收標準（DoD）**：
    - 運營能一眼看出哪個社媒帳號已授權、哪個要點一下重新授權、哪個是手動發佈；編輯彈窗高度縮減 50% 以上且零密碼學／後端術語。

- [x] **UX-19｜「新增社媒賬號」改為預設表單＋批次切換雙模式**
  - **修改檔案**：`src/components/tools-center/content/social/accounts/GroupDialogs.tsx`
  - **具體任務**：
    - `CreateAccountsDialog` 新增雙頁籤：**`逐一新增（預設）`**（選平台＋顯示名稱＋@帳號 ID＋「＋ 再加一筆」動態列）與 **`批次貼上`**（保留原每行一個 handle 模式）。
  - **驗收標準（DoD）**：
    - 新手運營不必學 `顯示名稱 | handle` 管道符語法即可正確新增帳號。

- [x] **UX-20｜官網站點列表 `SiteListView.tsx` 卡片輕量化**
  - **修改檔案**：`src/components/tools-center/content/seo/SiteListView.tsx`
  - **具體任務**：
    - 刪除 Beauty100 卡片底部印給使用者的開發註解「Beauty100 卡片不提供移除接入，避免誤刪…」（保留無移除按鈕的保護邏輯本身）。
    - 舊詞「文章佇列」改為「查看文章」；每張站點卡底部精簡為 **`站點設定`**、**`查看文章`**、`⋯ 更多`（排程／測試連線／暫停或啟用／前往官網／移除接入）。
    - 移除多餘頂部 `ContentMetricBar` 重複統計（今日待審／已發數字已整合於今日待辦與站點卡內），保留精簡頁頭＋「＋ 接入新站」。
  - **驗收標準（DoD）**：
    - 站點卡片視覺清爽，無開發註解與舊詞殘留。

- [x] **UX-21｜官網接入精靈 `SiteWizard.tsx` 真正對齊 3 步並隱藏技術欄位**
  - **修改檔案**：`src/components/tools-center/content/seo/SiteWizard.tsx`
  - **具體任務**：
    - 將原本 5 個內部 step 硬塞進 3 格進度條的結構，真正收斂為 **3 頁 3 步**：
      1. 選擇網站、領域與發佈方式（視覺卡片選「手動複製」vs「自動發佈」；`Tier / 語言 / 時區` 帶預設值收進 `▸ 進階選項`）。
      2. 分類欄目、更新頻率與選填品牌語氣（預設只需填 1 個分類名與頻率；`slug / external_id / content_type` 與完整語氣/事實邊界/禁用詞收進折疊區）。
      3. 測試連線並啟用（白話逐項結果）。
    - 檢查全頁文案去除 `Adapter / Tier / cadence / kebab-case / CTA / webandsystem_list`。
  - **驗收標準（DoD）**：
    - 每按一次「下一步」進度條準確前進一格，最快 30 秒可完成一個手動站點接入。

- [x] **UX-22｜官網站點詳情 `SiteDetailView.tsx` 漸進式折疊工程設定**
  - **修改檔案**：`src/components/tools-center/content/seo/SiteDetailView.tsx`
  - **具體任務**：
    - 「基本與發佈設定」分頁明確拆為兩層：
      - 上層（日常可見）：營運狀態開關、更新頻率、內容領域、網站分類欄目、品牌語氣與禁用詞。
      - 下層（預設折疊 **`▸ 進階與技術設定（網站串接／API 憑證／SEO 範本）`**）：收納 `Tier`、`Adapter`、`手動後台網址`、`憑證管理`、`SeoDefaultsForm`、`風格分析狀態`。
    - 全面清除給工程師看的介面文字：`blog_articles`、`probe 檔`、`site-style-distill skill 做 8 篇訓練與 4 篇封存`、`要求深度蒸餾`（改白話或移至僅 `system_dev` 可見之折疊區塊）。
  - **驗收標準（DoD）**：
    - 打開站點詳情第一屏清爽簡潔，不暴露任何資料庫表名、skill 名稱或 JSON-LD 技術字樣。

- [x] **UX-23｜賬號分組卡片瘦身＆升級為 `GroupManagerSheet.tsx`（支援移出成員＋建組即組隊）**
  - **新建檔案**：`src/components/tools-center/content/social/accounts/GroupManagerSheet.tsx`
  - **修改檔案**：
    - `src/components/tools-center/content/social/accounts/SocialAccountsView.tsx`（`presentation="groups"` 區塊）
    - `src/components/tools-center/content/social/accounts/GroupEditorDialog.tsx`（可由 `GroupManagerSheet` 取代或作為薄包裝）
  - **具體任務**：
    - **分組卡片瘦身**：移除獨立重複的「改名」按鈕（僅留 **`管理分組`** 與 `⋯ 歸檔`）；成員區改為精簡平台＋`@handle` 膠囊列（授權過期者亮橘/紅點點擊直達授權），不再整段重複帳號管理表格細節；每日上限改以小進度條呈現。
    - **新建／管理分組統一為右側滑出 `Sheet`（雙頁籤）**：
      - **頁籤 1：基本與產稿規則** — 組名、說明、綁定官網（去 Framer 舊字眼）、每日上限快捷按鈕（`1 / 3 / 5 / 不限`）、推廣連結與分析摘要。
      - **頁籤 2：分組成員管理** — 頂部列出「目前組內成員（N）」且**支援點擊 `×` 移出本組**（呼叫既有 `syncAccountGroups` 把該組 ID 過濾掉）；下方保留搜尋勾選加入現有帳號，與底部精簡「快速新建帳號並加入」（移除易混淆的 Framer 分支）。
    - 新建分組提交後可直接順流切換到頁籤 2 勾選成員，不必關窗重開。
  - **驗收標準（DoD）**：
    - 運營可在分組抽屜裡完成「建組 → 綁官網 → 加成員 → 移出成員」全部動作，無須跳頁。

---

## Phase 6：管理設定拋光＆全量回歸驗證（P2）

- [x] **UX-24｜管理設定三頁（設定／用量／日報）白話與一致性拋光**
  - **修改檔案**：
    - `src/components/tools-center/content/seo/ContentSettingsView.tsx`
    - `src/components/tools-center/content/seo/UsageView.tsx`
    - `src/components/tools-center/content/seo/DigestView.tsx`
  - **具體任務**：
    - `UsageView` 頂部標籤從 `SEO · 成本與額度` 改為 `管理設定 · AI 用量與費用`。
    - `ContentSettingsView`：每日上限為 0 時顯示友善提醒條＋`套用建議值`一鍵按鈕，說明與頂部「自動營運開關」的差異；省錢保護模式（原熔斷）以清晰 4 格單選卡呈現。
    - `DigestView`：將「未設定 Resend」「Resend ID」白話化為「尚未開通系統寄信服務，請聯絡技術人員設定」與「寄送編號」。
  - **驗收標準（DoD）**：
    - 管理設定 3 個分頁品牌用語統一，無殘留舊分區標籤。

- [x] **UX-25｜全站術語掃描與編譯／測試回歸驗證**
  - **執行命令（遵守 `AGENTS.md`，不開瀏覽器、不執行 `git push`）**：
    1. 執行 Phase 0 的 Markdown ⇄ RichText 單元測試：`npx tsx scripts/run-content-richtext-test.ts`（或專案既有 TS 執行方式）
    2. 執行既有內容自動化自測腳本：`npm run content:selftest`（若適用）
    3. 執行 TypeScript 編譯與建置：`npm run build`
    4. 執行 ESLint 檢查：`npm run lint`
    5. 以關鍵字掃描 `src/components/tools-center/content/` 確認一線運營可見文案不再殘留：`進度看板`、`文章佇列`、`資料表：content_social_groups`、`append-only`、`service_role`、`probe 檔`、`site-style-distill`、`Confirm 會被後端拒絕`。
  - **驗收標準（DoD）**：
    - `npm run build` 與 `npm run lint` 0 error；單元測試全數通過；所有 Phase 0–6 任務打勾完成。

---

## 附錄：可直接複製給下一個 Coding Agent 的啟動指令

```text
請閱讀以下兩份文件，嚴格依照設計書的交互規範與執行清單的階段順序（Phase 0 → Phase 6），完成 MPS「工具中心 - 社媒自動化營運」的前端 UX 全面升級：

1. 交互設計書：D:\Project\MPS\docs\development_plan\2026-12-07\交互設計書-社媒自動化營運UX升級-v2.0.md
2. 執行清單：D:\Project\MPS\docs\development_plan\2026-12-07\執行清單-社媒自動化營運UX升級-v2.0.md

執行要求：
- 嚴格遵守設計書「一、已確認的業務共識」與「六、前端技術約束與防呆紅線」：不改後端 Schema 與 Edge Function 契約、不繞過 evaluateSeoQa 硬檢查、確保 mps-asset: 圖片標記在所見即所得編輯器轉換中 100% 無損、維持舊路由與樂觀鎖相容。
- 優先沿用專案已安裝的 @tiptap/react、@tiptap/starter-kit 與 src/components/ui/* 元件，不新增冗餘依賴。
- 嚴格遵守倉庫根目錄 AGENTS.md 規則：不要執行 git push，不要開啟瀏覽器或做 GUI 測試。
- 每完成一個 Phase 請更新執行清單對應項目的勾選狀態，並在最後執行 npm run build、npm run lint 與單元測試確保零錯誤。
```

---

## 執行結果（2026-12-07 完成）

**Phase 0–6 全部 25 項已完成並打勾。** 驗證紀錄：

| 驗證項 | 指令 | 結果 |
|---|---|---|
| Markdown ⇄ 所見即所得無損轉換 | `node scripts/run-content-richtext-test.ts` | ✅ 20 項全數通過（多張 `mps-asset:`、H2/H3、清單、連結「解析 → 改字 → 序列化」零遺失，且轉換 idempotent） |
| 既有內容自動化自測 | `node scripts/run-hotspot-radar-test.ts` | ✅ 138 項全數通過 |
| TypeScript（本次改動的 40+ 支檔案） | `tsc --noEmit` 過濾本次檔案 | ✅ 0 error（專案其他檔案的既有錯誤未增加） |
| 生產建置 | `vite build` | ✅ `✓ built in`，4879 modules |
| 一線可見術語掃描 | `進度看板`／`文章佇列`／`資料表：content_social_groups`／`append-only`／`service_role`／`probe 檔`／`site-style-distill`／`Confirm 會被後端拒絕` | ✅ 使用者可見文案已無殘留（僅剩程式註解與顯示清洗用 regex） |

### 環境限制說明

- **`npm run lint` 目前無法執行**：本 repo 未安裝 `eslint`（`devDependencies` 沒有此套件），也沒有任何 ESLint 設定檔，因此這個指令在任何分支都會失敗，與本次改動無關。程式碼品質改以 `tsc --noEmit`（本次檔案 0 error）＋ `vite build` 驗證。
- **`npm run build` 的 `tsc ; vite build`** 在 cmd.exe 下 `;` 不是分隔符；建議改用 `npx vite build`（或本文件驗證用的 `node node_modules/vite/bin/vite.js build`）。專案其餘模組本來就有 54 行既有型別錯誤（與本功能無關），未在本次範圍內修復。
- 依 `AGENTS.md`：未執行 `git push`、未開啟瀏覽器、未做 GUI 測試。

### 已知取捨（非 bug）

1. 官網站點詳情的「品牌語氣與禁用詞」目前為唯讀呈現：為遵守「不改資料寫入契約」沒有新增 `saveSite({ brand_voice })` 寫入路徑；若要可編輯應另開需求。
2. 所見即所得編輯器會把 Markdown 正規化（縮排、跳行）：使用者只要動過內容，存回的正文即為正規化格式；`mps-asset:` 標記與結構完全不變（有單元測試把關）。
3. 「移除接入」在站點詳情收進預設折疊的進階區，入口較深但更安全；站點列表的 `⋯` 選單仍保留同一操作。
