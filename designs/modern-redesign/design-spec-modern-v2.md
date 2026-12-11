# MPS 現代版面 v2（modern theme · 工作區）設計規格

> 版本：v2.0 · 2026-12-10
> 狀態：**已改 `src/`**（`index.css` 的 `.theme-modern`、`PageHero`、殼層、11 個模組的工作區頁）。
> 這是 v1.2「MPS 外觀＋APPstore 佈局」的改版：改成 OTC 的**工作區＋玻璃層次卡片**語言，品牌色不動。

---

## 0. 這版對齊到的決策

| 問題 | 決定 | 對實作的含義 |
|---|---|---|
| 樣式基準 | OTC 的**工作區＋玻璃卡片佈局**，不是 OTC 的配色 | 借版面構成、密度、層次；不搬紫／青漸變、不搬 emoji 導覽 |
| 品牌色 | **保留 teal `#0D9488`＋深藍 `#0B1B2B`** | 主色、頂欄、CTA 全部不動 |
| 玻璃 | **不透明白卡**，只做層次感 | 不用 `backdrop-filter`；靠上緣高光＋極淡縱向漸層＋兩層陰影 |
| 與 v1 的關係 | **整個取代** | v1 的 4 格小白卡、18px 圓角、編號區段全部退場 |
| 範圍 | 11 個模組的**入口頁＋列表頁** | 詳情頁與彈窗只繼承 token，不逐一重排 |
| 深色 | 不做 | 只做淺色 |
| 預設 | `modern` 仍是預設，`classic` 可切回 | 切回經典時 `.theme-modern` 不套用 |

---

## 1. Token

```css
--m-ink:#0b1b2b; --m-ink-soft:#1e3a53; --m-muted:#54708a; --m-muted-2:#8095a8;
--m-page:#f2f7fa; --m-surface:#fff;
--m-line:#e2ebf2; --m-line-2:#cfdde8; --m-line-soft:#eef4f8;
--m-teal:#0d9488; --m-teal-700:#0f766e; --m-teal-soft:#e7f6f4;
--m-r-hero:30px; --m-r-card:8px; --m-r-ctl:8px; --m-r-dialog:14px;
--m-shadow-1:0 1px 2px rgba(11,27,43,.05);
--m-shadow-2:0 1px 2px rgba(11,27,43,.04), 0 18px 38px -26px rgba(11,27,43,.5);
--m-gloss: inset 0 1px 0 rgba(255,255,255,.92);
```

圓角只有四個值：**hero 30 / 卡片與控制項 8 / 對話框 14 / 膠囊 999**。
字級：標題 38（hero）或 30（無 hero 的頁）、區段 15、正文 13、表格內文 13、表頭 11、輔助 10–11.5。

---

## 2. 頁面骨架

```
┌ hero（30px 圓角，白→淺青→淺藍漸層，上緣高光，右上點陣）──────────────┐
│ kicker ／ H1 38px ＋ ● ＋ 徽章            ┌ 搜尋（膠囊） ┐         │
│ 說明 13px                                 ├ 主 CTA ＋ 註記 ┤         │
│──────────────────────────────────────────────────────────────────│
│  KPI 帶：4 格，用髮絲線分格，貼在 hero 底部（不再是 4 張小白卡）      │
└──────────────────────────────────────────────────────────────────┘
  [ 01 分類 ] ── 入口卡 8px ──┬─ 最近動態（右側 320px，sticky）
  [ 02 分類 ] ── 入口卡 ──────┤  快速前往
```

- hero 只在「模組總覽／清單頁」使用；表單頁與詳情頁用同一套 token，但不加大頁頭。
- 沒有 `PageHero` 的舊頁面由 CSS 的 `:has(h1)` 規則自動升級成同一種 30px 面板，不會出現兩套標題。
- 列表頁：hero（Compact）→ 篩選列 → 8px 白卡的密集表格。

---

## 3. 元件對應

| 元件 | class | 規格 |
|---|---|---|
| 工作區頁頭 | `.m-hero` ＋ `.m-stats` | 30px、漸層、行內 KPI 帶 |
| 面板 | `.m-panel` | 8px、標題列 44px、內容區 12/14 padding |
| 分類入口卡 | `.m-entry` `.m-entry-icon` | 34px icon tile、標題 12.8、副標 11 |
| 資料卡 | `.m-card` `.m-tablewrap` | 8px、`--m-shadow-1`＋上緣高光 |
| 表格 | `.m-table` | 表頭 11px `#f5f9fc`、內文 13px、列高 40px |
| 篩選 | `.m-chip` `.m-chips` | 28px、膠囊 |
| 按鈕 | `.m-btn` `.m-btn-ghost` | 34px、8px、主鈕 teal 漸層 |

---

## 4. 模組工作區（新）

每個模組的第一頁是 `overview`（側欄第一項「總覽」，也是模組預設頁）：

| 模組 | 路由 | 說明 |
|---|---|---|
| 工作首頁 | `#dashboard/overview` | 既有儀表板（已是工作區） |
| 工作匯報 | `#day-report/overview` | 新 |
| 市場項目 | `#quotation/overview` | 新 |
| 開發項目 | `#system-dev/overview` | 新 |
| 網站系統 | `#website/overview` | 新 |
| 行銷管理 | `#marketing/overview` | 新 |
| 影片製作 | `#video/overview` | 新 |
| 藝人管理 | `#talent/overview` | 新 |
| 工具中心 | `#tools-center/home` | 既有工具總覽 |
| 會計財務 | `#finance/overview` | 新 |
| 系統設定 | `#settings/home` | 既有設置總覽 |

工作區＝`ModuleWorkspace`（`src/components/workspace/ModuleWorkspace.tsx`）：

- 入口卡**直接由 `mainMenuItems` 推導**（依 `section` 分組、套權限過濾、排除 `classicOnly`），
  不維護第二份選單；新增或下架頁面時工作區自動跟上。
- hero 的搜尋即時過濾入口卡。
- 右側「最近動態」接 `useRecentActivity()`（日報、藝人審核、活動）。

---

## 5. 與 v1 的差異

| | v1 | v2 |
|---|---|---|
| 頁頭圓角 | 18px | 30px |
| 頁頭標題 | 34px | 38px |
| KPI | 4 張小白卡 | 貼底的髮絲線分格帶 |
| 卡片圓角 | 14px | 8px |
| 表格 | 11.9px | 13px（表頭 11px） |
| 區段標題 | 18px＋編號文字 | 15px＋編號 chip |
| 模組首頁 | 各模組第一頁就是功能頁 | 每個模組都有總覽工作區 |
| 氣質 | 柔和 SaaS | 工作區／工作台 |

---

## 6. 進度

已完成：

- token、hero、KPI 帶、面板、入口卡、表格密度、表單圓角（`index.css`）。
- 11 個模組的入口頁：8 個新 `overview` 工作區（工作匯報、市場項目、開發項目、網站系統、行銷管理、影片製作、藝人管理、會計財務）＋工作首頁／工具中心／設置總覽沿用原有總覽並套新皮。
- 會計財務 8 個列表頁的摘要格（`m-stat-cell`）改成 KPI 密度。
- 列表頁摘要列已統一成 `m-stat-cell`：市場項目／Pitching／客戶／Asana 待匯入／自動續訂／影片發佈／月度報告／項目詳情；篩選列統一成 `m-toolbar`（市場項目、Asana、Pitching、應收未收、自動續訂、影片發佈）。
- 彈窗改成 14px 圓角＋兩層陰影，標題 15px。
- 項目詳情頁：頁頭（殘留的 `:has(h1)` 面板）＋三個 KPI 格＋表格與團隊卡改 8px／`shadow-card`。
- 網站詳情（`WebsiteModule` 的 `WebsiteDetail`）：現代版面改用 `PageHero`（站名、域名、平台／品牌／狀態、編輯 CTA、頁面／影片／關鍵字／工時四格 KPI），分頁改成 `m-chip` 膠囊；經典版面保留原本的白色標題卡。
- 影片詳情：頂部資訊帶改 `m-detail-band`（30px 圓角、同一組漸層），分頁改 `m-chip` 膠囊。
- 抽屜：新增 `.m-drawer`（髮絲左界＋向左陰影），套在 KOL 詳情抽屜與報價簽署詳情抽屜；全高側邊抽屜（`[role='dialog']` 且 `inset-y-0`）取消圓角，只有浮在中間的對話框保留 14px。抽屜內的小節標題統一成 10.5px 字距標籤。
- 廣告 campaign 詳情（`AdsCampaignDetailShell`）：凍結列由半透明灰底＋毛玻璃改成不透明白底＋髮絲下界，詳情分頁改 `m-chip`。
- 全站凍結列統一：`.m-page` 內所有舊寫法 `bg-[#f5f8fc]/95` 的列（20+ 頁）一次改成白底、去毛玻璃、換 token 邊界。
- 切換版面主題改為**原地切換**：不改網址、不換頁；經典版面停在 `#…/overview` 時由 `ModuleRouter` 原地換成該模組第一個功能頁，側欄同步高亮。

尚未做（可選，不在本輪範圍）：

- 內容營運的 `SiteDetailView`（117KB）與各表單頁沒有逐一重排，只繼承 token。
- 各列表頁的欄位級排版（欄寬、對齊）沒有重做，只套了密度與卡片。
- 深色模式仍然沒有做（規格本來就只做淺色）。
