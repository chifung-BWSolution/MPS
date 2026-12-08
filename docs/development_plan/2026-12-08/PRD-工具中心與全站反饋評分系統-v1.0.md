# PRD — 工具中心與全站反饋評分系統（UX/UI 營運設計書 v1.0）

| 項目 | 內容 |
|---|---|
| **文件版本** | v1.0（第一性原理推導與需求對齊定稿版） |
| **撰寫日期** | 2026-12-08 |
| **狀態** | 設計定稿，待排期實作（純規格文檔，未改動任何程式碼或資料庫） |
| **適用範圍** | 全站右下角統一反饋入口（聚焦 `工具中心 #tools-center/*`）＋ 6 個單次 AI 產出工具微反饋 ＋ `系統設定 > 意見反饋`（`#settings/system-feedback`）營運健康看板 |
| **前置關聯文件** | `docs/development_plan/2026-12-08/設計書-全站導航與工具中心重規劃-v3.0.md` |

---

## 一、已確認的業務與 UX 共識（嚴格遵守，禁止自行臆測）

以下 10 項核心決策已與需求方完整對齊，後續開發實作必須 100% 遵循：

1. **共用並升級現有底層**：不另起爐灶拆新表，直接在現有 `public.mps_system_feedback` 基建上無損擴充不可變的 `module_id` 與 `sub_module_id`（工具固定 ID）、分類、微反饋指標與開發者回覆欄位。
2. **全站統一改用右下角常駐懸浮反饋膠囊**：直接移除頂欄 `TopNav.tsx` 右上角原有的「提供意見」小圖示，全站所有模塊與工具中心各子頁（含未來 v3.0 的「規劃中」留位工具頁）統一由右下角懸浮膠囊承接。
3. **停用主動彈窗打擾**：下線舊版僅掛在 `WebsiteModule.tsx` 的隨機評分彈窗 `WorkflowRatingNotice.tsx`；全站不主動彈出評分邀請打斷員工工作。
4. **雙軌採集（宏觀體驗 vs 微觀 AI 產出）**：
   - **軌道 A（右下角懸浮膠囊）**：承接工具／頁面整體報錯、體驗建議、功能許願、選填 1–5 星整體評分，以及查看「我的反饋紀錄」。
   - **軌道 B（AI 結果區 `👍 有用 / 👎 需改進` 微反饋）**：**僅精準覆蓋「單次 AI 產出邊界明確」的 6 個工具**（分鏡提示詞、聲演提示詞、跨平台帖文、港式校對／廣告轉寫、活動報價 AI 拆項、開發報價 AI 拆項）；大型複雜工作台（`Readdy 轉 Framer`、`社媒自動化營運`、`ALT Pilot`）不放微反饋列，保持介面清爽。
5. **1–5 星評分「選填＋純後台可見」**：星級評分整合在右下角懸浮反饋彈窗內作為**選填**（報 Bug 不必硬打分，想評價隨時打）；評分數據**僅在後台供管理層與開發者追蹤工具品質**，前台絕不公開展示星級，消除內部同事人情壓力。
6. **一律強制實名**：不設匿名選項，表單自動帶入當前登入員工姓名／電郵與所在模塊／工具，確保開發者能針對具體業務個案找同事對齊。
7. **結構化分類標籤 ＋ `Ctrl+V` 直接貼截圖**：以直覺分類膠囊（`功能報錯 Bug` / `AI 產出不準` / `介面不順手` / `功能許願`）取代讓人猶豫的三段式緊急程度下拉選單，並支援剪貼簿 `Ctrl+V / Cmd+V` 直接貼入截圖。
8. **零外部推播騷擾**：提交反饋或狀態更新時，**不發送外部 Email、不自動建 Asana Task、不彈全站強通知**，管理層與開發者定期於 `#settings/system-feedback` 巡檢處理。
9. **前台「安靜小圓點」拉取式正向閉環**：當開發者在後台更新了反饋狀態或填寫簡短回覆後，提交員工右下角的懸浮膠囊亮起一顆**安靜的青色小圓點（不彈窗）**；員工點開彈窗切至「我的紀錄」分頁即可查看最新狀態與開發者回覆，建立「提意見真的有用」的正向閉環。
10. **後台升級「工具健康度營運看板」**：`#settings/system-feedback` 頂部新增各工具的**平均星級（★）、AI 產出 👍 滿意率（%）、待處理反饋數**總覽卡與工具排行篩選器。

---

## 二、倉庫現狀實證診斷（Ground Truth Audit）

經遍歷 `src/` 與 `supabase/migrations/`，系統於 `2026-12-07` 已建立初版反饋資料表，但距離工具中心營運需求存在 **5 大結構性斷層**：

| # | 現狀實證檔案 | 現行實作狀態 | 核心斷層與風險 | v1.0 解決方案 |
|---|---|---|---|---|
| **1** | `supabase/migrations/20261207123000_mps_system_feedback.sql` | 僅存純文字 `page_label`（如 `"工具中心 / 分鏡提示詞生成"`） | 一旦按 v3.0 設計書改名為 `"AI 影片提示詞"` 或拆分 `ContentAutomationCenter` / `CopyStudioTool` 為多入口，**新舊反饋與評分將分裂無法聚合**。 | 新增不可變路由鍵 `module_id` 與 `sub_module_id`，統計與篩選以 ID 為準，顯示名對照最新目錄字典。 |
| **2** | `supabase/migrations/20261207200000_mps_system_feedback_images.sql`（L54） | `submit_with_images` 內部硬編碼呼叫 `submit(..., null::smallint)` | **現存 Bug：只要員工附了截圖，星級評分 `rating` 就會被強制洗成 `NULL`**；且檢查約束 `rating is not null or body ~ ...` 不支援 0 秒純 `👍` 微反饋。 | 統一提交 RPC 參數簽名，支援附圖同時帶入 `rating`、`category`、`sentiment` 等全欄位，並擴充 Check 約束。 |
| **3** | `src/components/settings/SystemFeedbackSettings.tsx` | 彈窗無星級、不支援 `Ctrl+V` 貼圖；後台硬寫 `.limit(15)`、無篩選、無回覆欄位；RLS 僅 `is_manager()` 可讀 | 一般員工提交後完全看不到處理進度（黑洞效應）；超過 15 筆舊反饋在後台永遠消失；管理層無法按工具看品質指標。 | 新增 `admin_reply` 與本人安全查詢 RPC；後台升級為「健康度看板＋多維篩選分頁列表＋回覆框」。 |
| **4** | `src/components/layout/TopNav.tsx`（L257）& `WorkflowRatingNotice.tsx` | 頂欄搜尋框旁塞了一個 `16px` 小圖示；`WebsiteModule` 另有 20% 隨機彈窗評分 | 頂欄圖示過於隱蔽，員工不會把「AI 寫得不好」聯想到全站頂欄；隨機彈窗與零打擾原則衝突。 | 移除 `TopNav` 小圖示與 `WorkflowRatingNotice` 隨機彈窗，全站收斂至右下角懸浮膠囊＋AI 結果區微反饋。 |
| **5** | `src/components/tools-center/` 各工具底部佈局 | `ReaddyConversionJobNotice.tsx` 佔用 `fixed bottom-2 right-0`；`AltExportBar` / `ContentStudioView` 有底部 `sticky` 列；`EventAIPanel` 有右側滑出抽屜 | 若在右下角盲目寫死一顆大按鈕，會直接擋住 Readdy 轉換進度或底部「匯出／儲存」按鈕。 | 實作**智能避讓與貼邊收合機制**（Readdy 任務進行時自動上移 `56px`，且支援收合為貼邊窄耳）。 |

---

## 三、整體資訊架構與閉環流轉設計

```text
【一線員工前台】                                    【Supabase 資料層】                  【管理層／開發者後台】
                                                   (mps_system_feedback)               (#settings/system-feedback)
┌─────────────────────────────────┐
│ 軌道 A：右下角常駐懸浮膠囊 (全站)  │
│  ├─ 分頁1 [提交反饋]             │─── 實名 + 工具ID + 分類 + 星級(選填) ───┐
│  │   • 4 大分類膠囊              │    + 文字 + Ctrl+V 截圖(最多3張)        │
│  │   • 1-5 星整體評分 (選填)     │                                         ▼
│  │   • 描述 + Ctrl+V 貼圖        │                                 ┌───────────────┐      ┌──────────────────────────┐
│  └─ 分頁2 [我的紀錄 ●] ◄─────────┼─── 拉取本人紀錄 + 標記已讀 ─────│  同一張主表    │─────►│ 1. 工具健康度營運看板     │
│      • 查看狀態 (待處理/已解決)   │    (消除右下角安靜小圓點)       │  + 附圖表      │      │    • 各工具平均 ★ 星級    │
│      • 查看「開發團隊回覆」       │                                 │  + 狀態歷程表  │      │    • AI 產出 👍 滿意率 %  │
└─────────────────────────────────┘                                 └───────────────┘      │    • 待處理反饋／緊急數    │
                                                                            ▲              ├──────────────────────────┤
┌─────────────────────────────────┐                                         │              │ 2. 多維篩選分頁列表       │
│ 軌道 B：單次 AI 產出微反饋 (6工具)│                                         │              │ 3. 改狀態 + 填寫開發者回覆 │
│  ├─ 點 [👍 有用] ───────────────┼─── 0 秒靜默寫入 sentiment='up' ──────────┤              └─────────────┬────────────┘
│  └─ 點 [👎 需改進] ─────────────┼─── 快選原因 + 補充 + context_meta ───────┘                            │
└─────────────────────────────────┘                                                        寫入 admin_reply / status
                                                                                           (觸發前台懸浮膠囊亮起小圓點)
```

---

## 四、前台 UX/UI 模組詳細規格

### 4.1 軌道 A：全站右下角常駐懸浮反饋膠囊（`FloatingFeedbackDock`）

#### 1. 掛載位置與顯示邊界
- **掛載層級**：掛載於 `src/components/layout/AppLayout.tsx`（取代原有的 `<WorkflowRatingNotice />`），確保僅對已登入且通過 `AuthGuard` 的內部員工顯示；公開路由（`/inquiry/*`、`/talent/invite/*`、`/volunteer/apply/*` 等）絕不渲染。
- **路由自動感知**：即時讀取 `useApp()` 的 `currentModule` 與 `currentSubModule`，並對照 `mainMenuItems` 自動解析當前位置（例如：`module_id = 'tools-center'`、`sub_module_id = 'ai-video-prompt'`、`page_label = '工具中心 / 分鏡提示詞生成'`）。

#### 2. 三種視覺狀態與智能避讓規則

```text
[狀態 1：標準展開態]              [狀態 2：有開發者新回覆／狀態更新]     [狀態 3：貼邊收合態（防擋畫面）]
 ┌───────────────────┬───┐        ┌─────────────────────┬───┐                   ┌────┐
 │ 💬 意見反饋        │ › │        │ 💬 意見反饋  ●       │ › │                   │ ‹💬│ (貼緊螢幕右緣)
 └───────────────────┴───┘        └─────────────────────┴───┘                   └────┘
```

- **配色與尺寸**：白底（`bg-white/95 backdrop-blur`）、深海藍文字（`text-[#0d1a2d]`）、細緻邊框（`border-slate-200/90 shadow-md`），高度 `36px`，Hover 時邊框轉 `border-teal-300`、文字轉 `text-teal-700`。
- **安靜未讀提示點**：當員工本人有任一筆反饋滿足 `updated_or_replied_at > coalesce(staff_seen_at, created_at)` 時，顯示 `8px` 實心青色圓點（`bg-teal-500`），不閃爍、不發聲；Hover 顯示 Tooltip：`「您有 N 則反饋已更新進度」`。
- **貼邊收合記憶**：點擊膠囊右側 `›` 可收合為僅 `32px` 寬的貼邊小耳朵（狀態記於 `localStorage` 的 `mps.feedback.dock-collapsed`）；即便處於收合態，若有未讀更新仍顯示小圓點。
- **動態避讓 `ReaddyConversionJobNotice`**：
  - 預設定位：`fixed right-4 bottom-4 z-[65]`。
  - 當 `useReaddyConversionJob().phase !== 'idle'` 時（右下角 `bottom-2 right-0` 出現 Readdy 轉換進度方塊），懸浮膠囊平滑上移至 `bottom-[68px]`，確保兩者零重疊。

#### 3. 反饋彈窗雙分頁 Wireframe 與欄位邏輯

點擊懸浮膠囊打開置中 `Dialog`（最大寬度 `500px`，開關彈窗絕不重置底下工具正在輸入的表單或生成結果）：

```text
┌──────────────────────────────────────────────────────────────────┐
│  意見反饋與紀錄                                              [✕] │
│  ┌──────────────────────┐  ┌──────────────────────────┐          │
│  │  ● 提交反饋          │  │  我的紀錄 (1 則新更新 ●) │          │
│  └──────────────────────┘  └──────────────────────────┘          │
│──────────────────────────────────────────────────────────────────│
│  📍 當前位置：工具中心 / 分鏡提示詞生成                          │
│  👤 提交同事：陳大文 (chan@company.com)                          │
│                                                                  │
│  反饋類型                                                        │
│  (● 🐛 功能報錯)  (○ 🤖 AI 產出不準)  (○ 🎨 介面不順手)  (○ 💡 功能許願) │
│                                                                  │
│  工具整體評分（選填，僅供內部開發團隊參考）                      │
│   ☆   ☆   ☆   ☆   ☆    [點選星級；再次點擊已選星級可取消]        │
│                                                                  │
│  具體說明                                                        │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │ 請簡述剛才點了哪個按鈕、出現什麼錯誤畫面…                  │  │
│  │                                                            │  │
│  └────────────────────────────────────────────────────────────┘  │
│  [✓] 此問題完全卡住我目前的工作（標為緊急）  ◄── 僅選「功能報錯」時顯示 │
│                                                                  │
│  畫面截圖（選填 · 支援直接按 Ctrl+V 貼上截圖、拖放或點擊上傳）   │
│  ┌──────────┐  ┌──────────┐  ┌──────────────────────────────┐    │
│  │ [縮圖 1]✕│  │ [縮圖 2]✕│  │  + 貼上 / 新增圖片 (2/3)     │    │
│  └──────────┘  └──────────┘  └──────────────────────────────┘    │
│                                                                  │
│                                      [ 取消 ]   [ 提交反饋 ]     │
└──────────────────────────────────────────────────────────────────┘
```

- **分類標籤情境自適應**：
  - 在 `工具中心`（`currentModule === 'tools-center'`）：完整顯示 4 個分類（`🐛 功能報錯` / `🤖 AI 產出不準` / `🎨 介面不順手` / `💡 功能許願`）。若未來進入 v3.0 `badge: '規劃中'` 的留位工具頁，開啟時**自動預選 `💡 功能許願`**，自然引導員工填寫期望場景！
  - 在全站其他模塊（如 `會計財務`、`工作匯報`）：自動隱藏 `🤖 AI 產出不準`，保留其餘 3 個通用分類。
- **必填防呆規則（極致寬容）**：
  - 若**未選星級**：`具體說明` 為必填（去空白後至少 1 字）。
  - 若**已選 1–5 星**：`具體說明` 變為選填（允許員工快速打星評價；當然也可同時填字＋貼圖）。
- **剪貼簿 `Ctrl+V` 貼圖與自動壓縮**：
  - 彈窗開啟時監聽 `paste` 事件，攔截 `clipboardData.items` 中的 `image/*` 檔案直接加入縮圖列（不會誤觸底下頁面）。
  - 若圖片超過後端單張 `2 MB` 上限（例如 Retina 螢幕全屏截圖常達 3–5 MB），前端先自動透過 Canvas 等比縮放／轉碼為高品質 WebP 或 JPEG 壓至 `≤ 1.8 MB`，壓縮仍超限才提示錯誤，徹底消滅員工「貼上截圖卻報檔案太大」的挫敗感。
- **「我的紀錄」分頁規格**：
  - 列出當前登入員工本人提交過的最近 50 筆紀錄（排除無文字的純 `👍` 微反饋打卡，聚焦員工真正寫過內容或打過星的條目）。
  - 每張紀錄卡顯示：`頁面／工具名稱`、`分類標籤`、`星級（若有）`、`提交時間`、`當前狀態膠囊（待處理 / 處理中 / 已解決 / 已關閉）`、`原提交內容摘要`。
  - 若 `admin_reply` 非空，卡片底部渲染青色回覆框：`💬 開發團隊回覆：{admin_reply}（{replied_at}）`。
  - 員工一切換至「我的紀錄」分頁，前端即呼叫 `mps_mark_my_feedback_seen()` 更新 `staff_seen_at = now()`，立即熄滅懸浮膠囊未讀小圓點。

---

### 4.2 軌道 B：單次 AI 產出區微反饋列（`AiOutputFeedbackBar`）

#### 1. 精準覆蓋邊界（6 個單次 AI 產出工具 vs 3 個不掛載的大型工作台）

| 類別 | `sub_module_id` | 工具名稱（現行 → v3.0） | 掛載位置與時機 | 自動擷取之 `context_meta`（JSONB） |
|---|---|---|---|---|
| **✅ 掛載** | `ai-video-prompt` | 分鏡提示詞生成 → AI 影片提示詞 | `VideoPromptResultPage.tsx` 生成完成後，全片摘要／逐鏡列表底部 | `{ generation_id, shot_count, styles, model }` |
| **✅ 掛載** | `cantonese-vo-prompt` | 聲演提示詞生成 → 廣東話 VO 提示詞 | `VoPromptResultPage.tsx` 生成完成後，完整標註稿卡片底部 | `{ generation_id, style, pace, emphasis, char_count }` |
| **✅ 掛載** | `crosspost` | AI跨平台一稿多發 → 社交帖文生成 | `CrosspostResultPage.tsx` 生成完成後，平台結果區底部 | `{ generation_id, platforms, cta_type }` |
| **✅ 掛載** | `tone-rewrite` *(及 v3.0 `meta-ads` / `google-ads`)* | AI文案工坊 → 香港用字校對 ／ Meta·Google 廣告生成 | ① `HkRewritePanel.tsx` 改寫結果卡底部<br>② `AdCreativePanel.tsx` 廣告切角矩陣底部 | ① `{ sub_tool: 'hk_tone', input_len, replacements_count }`<br>② `{ sub_tool: 'ad_creative', platform, angle_count }` |
| **✅ 掛載** | `quote-event` | 活動項目清單生成（BWL） | `EventAIPanel.tsx` AI 生成報價項目清單產出結果下方 | `{ quote_scope: 'event', generated_items_count }` |
| **✅ 掛載** | `quote-web` | 開發項目清單生成（BWT） | `WebQuoteBuilder` / AI 按總價拆項產出結果套用後提示列 | `{ quote_scope: 'web', generated_items_count }` |
| **🚫 不掛載** | `readdy-framer`、`social-automation` *(含 v3.0 拆出之 `seo-articles` / `blog-publishing`)*、`alt-pilot` | 大型多頁工作台 | **不放 `👍/👎` 微反饋列**（避免多列重複按鈕污染表格與編輯器，統一使用右下角常駐懸浮膠囊） | — |

#### 2. 微反饋三態交互 Wireframe

```text
[預設態 — 緊隨每次新生成結果出現，單行輕量不佔位]
  這次 AI 產出結果合用嗎？   [ 👍 有用 ]   [ 👎 需改進 ]

[點擊「👍 有用」後 — 0 秒靜默完成，不展開表單]
  ✓ 已記錄「👍 有用」，感謝幫團隊優化模型！

[點擊「👎 需改進」後 — 原地平滑展開輕量卡片]
  ┌─────────────────────────────────────────────────────────────────┐
  │ 哪裡需要改進？（可多選）                                    [✕] │
  │ [✓ 語氣／港式用字不自然]  [  格式／字數不符]                    │
  │ [  偏離輸入重點]          [  內容太罐頭／不夠準確]              │
  │                                                                 │
  │ 補充一句具體問題（選填）：[____________________________] [送出] │
  └─────────────────────────────────────────────────────────────────┘
```

- 當同一個頁面重新觸發下一次「重新生成」時，微反饋列自動重置回預設態（綁定當次 `generationKey`），允許針對新結果再次評價。

---

## 五、後台「工具健康度看板與反饋治理中心」規格（`#settings/system-feedback`）

將 `src/components/settings/SystemFeedbackSettings.tsx` 全面升級為營運指標與開發處理合一的管理視圖（維持僅管理層／`is_manager()` 可訪問）：

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│  意見反饋與工具品質看板                   範圍：[工具中心 ▾]  時間：[近 30 天 ▾] [↻]│
├──────────────────┬──────────────────┬──────────────────────┬───────────────────────┤
│ 待處理反饋       │ 工具整體平均評分 │ AI 產出 👍 滿意率    │ 已解決閉環數          │
│ 7 則 (含 1 緊急) │ ★ 4.3 / 5.0      │ 86% (👍 43 / 👎 7)   │ 24 則                 │
│                  │ 共 19 筆星級評價 │                      │ 平均回覆率 92%        │
└──────────────────┴──────────────────┴──────────────────────┴───────────────────────┘
│  各工具健康度一覽（點擊任一列可快速篩選下方明細）                                  │
│  工具名稱               │ 平均星級       │ AI 👍 滿意率 │ 待處理 │ 累計反饋        │
│  ▸ 分鏡提示詞生成       │ ★ 4.6 (8)      │ 91% (20/22)  │   0    │   11            │
│  ▸ AI文案工坊           │ ★ 3.8 (5)      │ 73% (11/15)  │   3    │    9            │
│  ▸ Readdy → Framer 轉換 │ ★ 4.2 (6)      │ — (工作台)   │   2    │    8            │
├────────────────────────────────────────────────────────────────────────────────────┤
│  篩選：[全部工具 ▾] [全部分類 ▾] [狀態：待處理+處理中 ▾]  [☐ 顯示純 👍 打卡紀錄]    │
├────────────────────────────────────────────────────────────────────────────────────┤
│  工具／頁面        │ 分類        │ 評價   │ 意見摘要          │ 狀態   │ 提交人 │時間│
│  AI文案工坊        │ 🤖 AI不準   │ 👎     │ [語氣不自然] 改寫…│ 待處理 │ amy@.. │... │
│  Readdy→Framer     │ 🐛 功能報錯 │ ★ 3/5  │ 匯入多頁時卡在…   │ 處理中 │ leo@.. │... │
└────────────────────────────────────────────────────────────────────────────────────┘
```

### 詳情與開發者回覆彈窗（`StatusDialog` 升級要點）
1. **完整排查資訊卡**：顯示提交人姓名＋電郵、固定 `module_id / sub_module_id` 與當時的 `page_label`、分類徽章、緊急標記、星級或 `👍/👎`、提交時間。
2. **AI 上下文摺疊區**：若 `context_meta` 非空，以乾淨的鍵值標籤展示（如 `模型：gemini-2.5-pro`、`鏡頭數：6`、`不滿意標籤：語氣／港式用字不自然`），幫助開發者秒速定位 Prompt 問題。
3. **附圖檢視**：支援點擊放大檢視原圖。
4. **處理狀態 ＋ 開發者回覆（`admin_reply`）**：
   - 新增多行文字框 `回覆提交同事（選填，保存後員工將於反饋紀錄看到此回覆）`，上限 `2000` 字。
   - 點擊「保存變更」時，一併更新 `status` 與 `admin_reply`（利用既有樂觀鎖 `revision` 防併發覆蓋），並由資料庫 Trigger 自動寫入 `mps_system_feedback_history` 及更新 `replied_at`。

---

## 六、資料庫無損升級契約（Supabase Migration 規格）

新建單一 Migration 檔（命名規範：`supabase/migrations/YYYYMMDDHHMMSS_mps_feedback_v2_tools_and_loop.sql`），**嚴禁刪除或重建既有表**：

### 6.1 表結構擴充（`public.mps_system_feedback`）

```sql
alter table public.mps_system_feedback
  add column if not exists module_id text check (char_length(module_id) <= 64),
  add column if not exists sub_module_id text check (char_length(sub_module_id) <= 80),
  add column if not exists category text not null default 'general'
    check (category in ('bug', 'ai_quality', 'ux', 'feature_wish', 'micro_rating', 'general')),
  add column if not exists sentiment text
    check (sentiment in ('up', 'down')),
  add column if not exists context_meta jsonb,
  add column if not exists admin_reply text check (char_length(admin_reply) <= 2000),
  add column if not exists replied_at timestamptz,
  add column if not exists replied_by_email text,
  add column if not exists status_updated_at timestamptz,
  add column if not exists staff_seen_at timestamptz;

-- 擴充內容檢查約束：允許「純打星」、「純 👍/👎 微反饋」或「有填寫文字」任一成立即可提交
alter table public.mps_system_feedback
  drop constraint if exists mps_system_feedback_content_check;
alter table public.mps_system_feedback
  add constraint mps_system_feedback_content_check
  check (rating is not null or sentiment is not null or body ~ '[^[:space:]]');

-- 索引：加速「我的紀錄」未讀查詢與後台按工具聚合統計
create index if not exists mps_system_feedback_submitter_idx
  on public.mps_system_feedback (submitted_by, created_at desc);
create index if not exists mps_system_feedback_module_tool_idx
  on public.mps_system_feedback (module_id, sub_module_id, created_at desc);
```

### 6.2 權限、Trigger 與 RPC 契約

1. **統一提交 RPC（修復附圖漏傳 `rating` 問題並保持舊版參數預設值向後兼容）**：
   - 更新 `public.mps_submit_system_feedback` 與 `public.mps_submit_system_feedback_with_images`，新增帶 `DEFAULT NULL` 的選填參數：`p_rating smallint`、`p_module_id text`、`p_sub_module_id text`、`p_category text`、`p_sentiment text`、`p_context_meta jsonb`。
   - 兩支函式共用同一個 `mps_feedback_private.submit(...)` 核心寫入邏輯，確保**無論是否附圖，星級與分類都能完整落庫**，並寫入初始 `staff_seen_at = now()`（剛提交時不會自己亮未讀點）。
2. **管理員更新權限與回覆時間自動維護**：
   - `grant update (status, admin_reply) on public.mps_system_feedback to authenticated;`（受既有 `mps_system_feedback_manage` RLS Policy 保護，僅 `is_manager()` 可更新）。
   - 擴充 `mps_feedback_private.record_status()` Trigger（改為 `before update of status, admin_reply`）：
     - 當 `new.status is distinct from old.status` 時：寫入 `mps_system_feedback_history` 並設 `new.status_updated_at := now()`、`new.revision := old.revision + 1`。
     - 當 `nullif(trim(coalesce(new.admin_reply, '')), '') is distinct from nullif(trim(coalesce(old.admin_reply, '')), '')` 時：設 `new.replied_at := now()`、`new.replied_by_email := auth.jwt()->>'email'`、`new.revision := case when new.status is distinct from old.status then new.revision else old.revision + 1 end`。
3. **員工本人安全讀取與標記已讀 RPC（最小權限原則）**：
   - **不開放一般員工直接 `SELECT` 整張表**，也不讓一般員工看到其他人的反饋或全站星級。
   - 新增 `public.mps_list_my_system_feedback()`（`security definer`，僅回傳 `where submitted_by = auth.uid() and not (sentiment = 'up' and coalesce(body, '') = '' and rating is null)` 最近 50 筆之安全欄位：`id, module_id, sub_module_id, page_label, category, rating, sentiment, body, status, admin_reply, replied_at, status_updated_at, staff_seen_at, created_at`）。
   - 新增 `public.mps_mark_my_feedback_seen()`（`security definer`，將 `where submitted_by = auth.uid()` 且有未讀狀態／回覆之列的 `staff_seen_at` 更新為 `now()`）。

---

## 七、與《全站導航與工具中心重規劃 v3.0》的演進兼容表

本設計已預先對齊 v3.0 計劃書的所有路由變動，無論**先上線反饋系統**還是**先上線 v3.0 導航重構**，皆零衝突：

| v3.0 規劃變動場景 | 反饋評分系統的自動兼容行為 |
|---|---|
| **已上線工具改中文顯示名**<br>（如 `ai-video-prompt` 由「分鏡提示詞生成」改「AI 影片提示詞」） | 後台聚合以 `sub_module_id = 'ai-video-prompt'` 為單一主鍵，名稱顯示自動讀取最新 `mainMenuItems` 標籤，歷史星級與反饋 100% 連續不斷裂。 |
| **單一元件拆分為多入口**<br>（`CopyStudioTool` 拆為 `tone-rewrite` / `meta-ads` / `google-ads`；`ContentAutomationCenter` 拆為 `social-automation` / `seo-articles` / `blog-publishing`） | 懸浮膠囊自動讀取網址對應的當前 `currentSubModule` 落庫，管理層可分別追蹤「Meta 廣告生成」與「香港用字校對」各自的滿意度。 |
| **新增 14 個 `規劃中` 留位工具頁**<br>（`ComingSoonTool.tsx`，如海報生成提示詞、Sitemap 生成器等） | 右下角懸浮膠囊照常顯示，且偵測到當前子項 `badge === '規劃中'` 時，點開彈窗**自動預選 `💡 功能許願`**，直接收集一線同事對該新工具的需求投票與場景建議，輔助排定開發優先級！ |
| **新增 `工具總覽` 首頁（`#tools-center/home`）** | 員工在總覽目錄找不到想要的工具時，點右下角懸浮膠囊（記錄為 `tools-center / home`）即可提交跨工具的新增建議；且總覽卡片上**不公開顯示星級**，嚴守內部隱私共識。 |

---

## 八、檔案級實施清單與驗收標準（供後續開發執行）

### 8.1 預計新增與修改檔案邊界

- **資料庫 Migration（新建 1 檔）**：
  - `supabase/migrations/<timestamp>_mps_feedback_v2_tools_and_loop.sql`
- **前端共用反饋元件（新建 3 檔）**：
  - `src/components/feedback/FloatingFeedbackDock.tsx`（右下角常駐懸浮膠囊、未讀小圓點、避讓邏輯與雙分頁彈窗）
  - `src/components/feedback/AiOutputFeedbackBar.tsx`（單次 AI 產出 `👍 / 👎` 微反饋共用列）
  - `src/lib/systemFeedback.ts`（RPC 呼叫封裝、剪貼簿圖片貼上與 Canvas `≤ 1.8 MB` 溫和壓縮工具、工具名稱解析字典）
- **殼層與舊入口清理（修改 3 檔、刪除 1 檔）**：
  - 修改 `src/components/layout/AppLayout.tsx`：移除 `<WorkflowRatingNotice />`，掛載 `<FloatingFeedbackDock />`。
  - 修改 `src/components/layout/TopNav.tsx`：移除頂欄右上角 `<SystemFeedbackButton />` import 與渲染。
  - 修改 `src/components/website/WebsiteModule.tsx`：移除 `inviteWorkflowRating` 呼叫。
  - 刪除 `src/components/layout/WorkflowRatingNotice.tsx`。
- **6 個單次 AI 產出工具接入 `<AiOutputFeedbackBar />`（修改 6 處）**：
  - `src/components/tools-center/video-prompt/VideoPromptResultPage.tsx`
  - `src/components/tools-center/vo-prompt/VoPromptResultPage.tsx`
  - `src/components/tools-center/crosspost/CrosspostResultPage.tsx`
  - `src/components/tools-center/tone-rewrite/hk/HkRewritePanel.tsx` & `src/components/tools-center/copy-studio/ad/AdCreativePanel.tsx`
  - `src/components/tools-center/quote-event/EventAIPanel.tsx` & `src/components/tools-center/quote-web/WebItemsEditor.tsx`（或對應 AI 拆項結果區）
- **後台治理中心升級（修改 1 檔）**：
  - `src/components/settings/SystemFeedbackSettings.tsx`（新增工具健康度 KPI 卡、各工具星級／👍滿意率一覽表、多維度篩選分頁列表與開發者回覆輸入框）。

### 8.2 核心驗收檢查點（QA Checklist）

- [ ] **全站入口一致性**：頂欄右上角不再有舊反饋小圖示；登入後各內部頁面右下角穩定顯示懸浮膠囊，公開表單路由（`/inquiry/*` 等）不顯示。
- [ ] **畫面零遮擋**：啟動 `Readdy 轉 Framer` 背景轉換時，右下角懸浮膠囊自動上移避開進度方塊；收合貼邊狀態重新整理後仍可記憶。
- [ ] **表單與貼圖體驗**：不選星級時必填文字，選了 1–5 星時文字可選填；彈窗內按 `Ctrl+V` 可直接貼上剪貼簿截圖（超過 2MB 的大截圖自動前端壓縮成功上傳），且**附圖＋星級能同時寫入資料庫不丟失**。
- [ ] **AI 產出微反饋**：6 個指定 AI 工具產出結果後底部出現 `👍 有用 / 👎 需改進`；點 `👍` 靜默完成，點 `👎` 可勾選原因並自動附帶 `context_meta`；`Readdy`、`社媒工作台`、`ALT Pilot` 無此列。
- [ ] **拉取式正向閉環**：管理員在 `#settings/system-feedback` 更新狀態或填寫 `admin_reply` 後，原提交員工的右下角膠囊亮起青色小圓點（無任何外部郵件或彈窗打擾）；員工切入「我的紀錄」看到回覆後，小圓點即消失；一般員工無法讀取他人反饋或全站星級。
- [ ] **後台健康度看板**：管理層在 `#settings/system-feedback` 可按「工具中心」查看各工具平均星級、AI `👍` 滿意率與待處理數，點擊工具列能聯動篩選下方明細。
