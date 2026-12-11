# MPS 現代版面（modern theme）設計規格

> ⚠️ 這份 v1.2 已被 **v2（工作區版）** 取代，请看 `design-spec-modern-v2.md`。本文件保留作歷史對照。

> 版本：v1.2 · 2026-12-10  
> 狀態：**全站現代皮膚已在本地落地**（`layoutTheme` 開關、殼層、PageHero、儀表板／我的項目／工具中心／Google Ads／設置）。未 commit、未 push、未部署。  
> 目的：把 MPS 的 WebUI 重新設計成「現代」版面，作為 modern theme；classic theme 原樣保留。

---

## 0. 已對齊的決策

| 問題 | 你的決定 | 對設計的含義 |
|---|---|---|
| 樣式基準 | **MPS 的外觀，APPstore 的佈局** | 不照搬 OTC 的白頂欄與彩色漸變 pill；保留 MPS 的深藍頂欄、teal、Space Grotesk；借 APPstore 的頁面構成。 |
| 導航架構 | **保留 MPS 現有 IA**（頂部模組列＋左側子選單），只換視覺 | 不改 `mainMenuItems`、不改 hash 路由；modern 只影響外觀與頁面構成。 |
| 品牌色／字體 | **保留 teal 當品牌主色**，版面／圓角／密度照 OTC | teal 仍是唯一 primary；不引入 APPstore 的紫／青品牌。 |
| 交付形式 | **先 HTML 原型＋spec，確認後才改源碼** | 本輪不動 `src/`、不動 Supabase、不改路由。 |
| 主題機制 | **新樣式就是 modern，設為預設；classic 保留可切換** | `LAYOUT_THEME_SWITCH_ENABLED` 改 `true`、`DEFAULT_LAYOUT_THEME` 改 `'modern'`；classic 的 CSS 與頁面不動。 |
| 深色模式 | **這次只做淺色** | token 預留 dark 變數位置，但不做切換。 |
| 頁頭 | **要有 APPstore 那種「花裡胡哨」的頁頭** | 標準頁頭＝大標題＋徽章＋說明＋搜尋＋主 CTA＋四格數據 tile。 |
| 尺度 | **折中**：12–16px 圓角、13–14px 正文、28–36px 標題 | 見 §2 token。 |
| 原型頁 | 儀表板、工具中心、Google Ads | `01/02/03` 三個 HTML。 |

---

## 1. 與現有 classic / modern 的關係

MPS 目前已經有一個半成品的 `layoutTheme`（`src/lib/layoutTheme.ts`）：

- `classic`（現在的預設）：各模組側欄保留自己的設置頁。
- `modern`：只把設置集中到左下角「設置」，**沒有做視覺**，而且開關是關閉的。

這次的 modern **接在這條軌道上，但補上完整的視覺層**：

1. 保留 modern 已有的「設置集中」IA（`settingsCatalog.ts`、`#settings/*`、`classicOnly` 過濾）——不改。
2. 新增 modern 的視覺 token 與頁面構成（本文件）。
3. 把 modern 設為預設，classic 仍可切換回去比對。
4. 原本 `designs/tools-center-redesign/` 的 soft-tech 版本（大標題＋深海軍藍 dock＋萊姆綠）**不採用**，以本文件為單一方向；那個資料夾保留作歷史對照。

---

## 2. 設計 token

### 2.1 色彩

| Token | 值 | 用途 |
|---|---|---|
| Ink | `#0D1A2D` | 標題、主文字、深色元件（沿用 MPS） |
| Ink soft | `#23344D` | 表格內文、次標題 |
| Muted | `#5A6B80` | 描述、說明 |
| Muted 2 | `#8494A7` | 更新時間、輔助資訊 |
| Page | `#F4F8FB` | 畫布（原 `#F5F8FC`，略降飽和） |
| Surface | `#FFFFFF` | 卡片、側欄、表格 |
| Line | `#E4ECF3` | 邊框、分隔線 |
| Teal | `#0D9488` | 主 CTA、active、進度條 |
| Teal soft | `#E6F6F4` | active 底、icon tile |
| Hero 底 | `#EAF6FB → #E7F1F7 → #E9F5F3` | 頁頭漸變（MPS 冷調，不是 APPstore 的 `#E7F3FC` 純藍） |
| Hero 邊 | `#CFE2EC` | 頁頭 1px 邊框 |
| OK / Warn / Danger / Info | `#0F9D76` / `#B45309` / `#D6455F` / `#2563EB` | 狀態與趨勢 |

分類色沿用工具中心現有語意：藍 `#3B6FF5`、玫瑰 `#E0476F`、琥珀 `#D99119`、紫 `#7C5CFC`、青 `#0E7490`、翡翠 `#10A37F`。

**不用**：APPstore 的紫→青漸變品牌、玻璃 blur 頂欄、深色畫布、萊姆綠 accent。

### 2.2 字體

- 拉丁與數字：**Space Grotesk** 400/500/600/700（沿用 MPS，原型用本地 ttf）。
- 中文：fallback `PingFang TC` → `Microsoft JhengHei` → `Noto Sans HK`。
- 正文 13.5px / 1.5；表格 11.9px；說明 11.5px；微型標籤 9.5–10.5px。
- H1 34px / 700 / `-0.035em`（範圍 28–36px，長標題自動降級）。
- 區段標題 18px / 700 / `-0.02em`。
- 數字一律 `font-variant-numeric: tabular-nums`。

### 2.3 圓角、陰影、間距

| 項目 | 值 |
|---|---|
| Hero 圓角 | 18px |
| 卡片圓角 | 14px |
| 控制項（chip / button / select） | 10–12px；pill = 999px |
| 陰影 1（預設） | `0 1px 2px rgba(13,26,45,.04)` |
| 陰影 2（hover） | `0 10px 28px rgba(13,26,45,.08)` |
| 主內容 padding | `20px 26px 46px`，`max-width: 1560px` 居中 |
| 卡片 gap | 10px |
| 區段間距 | 22px |

---

## 3. 版面骨架（殼層）

```
┌ TopBar 48px ────────────────────────────────────────────────┐
│ M 行銷專案系統 │ 工作首頁 工作匯報 … 系統設定 │ 搜尋 / 通知 / 使用者 │
├ Sidebar 224px ─┬ Main ───────────────────────────────────────┤
│ 模組標題        │  Hero 頁頭（標題＋徽章＋說明＋搜尋＋CTA＋4 tile） │
│ 二級選單        │  Section 01  快捷入口 / 工具分類 …              │
│ …              │  Section 02  …                                │
│ 設置 / 使用者    │  …                                            │
└───────────────┴──────────────────────────────────────────────┘
```

**殼層不變**：仍是一行 48px 深藍頂欄 + 左側二級側欄 + 主內容；不改 IA、不加第二行 header。

modern 只調整殼層的視覺：

- 頂欄：保留 `#0D1A2D`；active 由「白字 + teal 底線」維持，icon 轉 `#5EEAD4`。
- 側欄：寬 224px；模組標題列 54px（icon tile 28px + 模組名 + 頁數）；導航項 34px、10px 圓角；active = `#E6F6F4` 底 + teal 字 + 左側 3px teal bar。
- 側欄底部：`設置` → 分隔線 → 使用者卡（28px 頭像 + 姓名 + 職稱）。**不新增**今日待辦以外的模組。

---

## 4. 標準頁頭（Hero）

這是整個 modern 的核心元件，所有一級頁面共用同一個 `PageHero`。

### 4.1 結構

```
┌ Hero（18px 圓角、淺藍綠漸變、1px #CFE2EC）──────────────────────────┐
│ kicker（10px 字距 .18em）                    ┌ 搜尋（40px，白底） ┐  │
│ H1 34px + ● + 徽章（24px pill）              ├ CTA + 次要 + 註記 ┤  │
│ 說明 13px / 1.65，最寬 720px                 └────────────────────┘  │
│ ┌ stat ┐ ┌ stat ┐ ┌ stat ┐ ┌ stat ┐                                  │
│ │ 標籤  │ │      │ │      │ │      │  ← 4 格白底 tile，gap 10         │
│ │ 數字  │ │      │ │      │ │      │                                  │
│ │ 趨勢  │ │      │ │      │ │      │                                  │
│ └───────┘ └───────┘ └───────┘ └───────┘                              │
└──────────────────────────────────────────────────────────────────────┘
```

- 裝飾（「花裡胡哨」的部分）：右上角 300px 同心圓環、右上 teal 光暈、右下藍光暈、局部 16px 點陣 overlay（`mask` 只在右上角可見）。全部 `pointer-events: none`，不影響點擊。
- 標題後的 teal 圓點（9px + 5px 光環）是 MPS 的識別，三頁一致。
- 徽章：白底 + 1px 邊 + 11px icon，例如「MPS · 行銷專案系統」「11 個工具 · 4 個工作場景」「MCC · 每日指標彙總」。
- 搜尋：40px 高、13px 圓角、白底 + 6/18 陰影，右側 `⌘K`。有搜尋的頁才顯示。
- CTA：主按鈕 teal 漸變 34px；次按鈕白底描邊；右側可放一句註記（例如「本週已提交 4 / 5」「4 小時前同步」）。
- 四格 stat：label 10px（icon 11px）＋數字 25px/700（單位 10px）＋底部趨勢（`+8.6%` 綠／`-2.8%` 紅）。
  - 數字必須是真實 KPI，不是裝飾；每格只講一件事。
  - 第 4 格放「需要行動的數字」（待提交、待簽署、預警數），不要四格都放靜態統計。

### 4.2 三種變體

| 變體 | 用在哪 | 差異 |
|---|---|---|
| **Full**（原型採用） | 模組首頁、清單頁、儀表板 | 搜尋 + CTA + 4 tile 全有 |
| **Compact** | 表單頁、設定子頁、詳情頁 | 無搜尋、無 tile；padding 18px；H1 28px；右側只放主要動作與返回 |
| **Entity** | 單一項目詳情（報價、項目、影片） | 徽章改狀態；tile 改成 4 個事實（客戶、金額、負責人、到期日）；kicker 變成 breadcrumb |

原本的 `h1 text-[32px]` 頁頭全部由 `PageHero` / `PageHeroCompact` 取代，不再各自寫。

---

## 5. 區段與元件

### 5.1 區段標題

```text
01  網站營運  ②    ────── 描述（11.5px muted）──────            查看全部 ↗
```

- 編號 10px / 700 / teal / 字距 .12em；標題 18px / 700。
- 數量 pill：9.5px / 700 / `#E9F1F7` 底。
- 右側連結 11.5px teal + 12px 箭頭；hover 加底線。
- 卡片牆頁（工具中心）每個分類用一個區段；資料頁（Google Ads）只用品質最高的兩個區段。

### 5.2 Chips

- 29px 高、999px 圓角、白底 1px 邊、11.5px/600。
- 選中：teal 實心底 + `0 4px 10px rgba(13,148,136,.22)`。
- 用於日期區間、平台、分類、狀態；一次只允許單選（原型即此行為）。

### 5.3 卡片

| 類型 | 規格 |
|---|---|
| 工具卡 | 最小高 198px；icon 44px / 13px 圓角 / 品牌色漸變；右上狀態 pill；名稱 15px/700；類型 10.5px；用途 11.8px / 最多兩行；頁腳虛線分隔 + 更新日期 + 27px 圓形箭頭。hover：上浮 2px、彩色光暈（`::after` 132px 模糊圓）。 |
| 快捷卡 | 38px icon tile + 標題 12.6px + 副標 10.5px + 右上箭頭；高 64px。 |
| 項目卡 | 標題 13.6px；meta 10.5px；右側百分比 12.5px teal；6px 進度條 teal 漸變；頁腳「我的 h / 總 h」+ 最近匯報日期。 |
| 面板 | padding 15/16；`panel-head` 13.5px 標題 + 右側 hint。 |

### 5.4 表格（資料密集頁）

- 外框 14px 圓角 + 1px 邊；表頭 `#F1F6FA`、10.2px/700、字距 .03em、**不做 uppercase**（中文會散開）。
- 列高 40px；內文 11.9px；數字右對齊 + tabular；`strong` 只用在一列最重要的一個數字（原型用在花費）。
- 狀態 pill 20px（ENABLED 綠點／PAUSED 琥珀點）；標籤 pill 19px。
- 表格頁腳：左邊「顯示 7 / 7 · 合計…」，右邊分頁。
- 表格仍是資料頁的主體，**不要**把表格改成卡片牆；卡片牆只用在瀏覽型頁面（工具中心）。
- 窄螢幕（≤1300）：Campaign 表先隱藏「類型」與「CTR」兩欄，`min-width` 由 1120 降到 980；其餘欄位保留，不出現兩行擠壓。

### 5.5 其他

- `.note`：虛線框 + teal icon 的 11px 說明，用來說明資料口徑／原型限制。
- focus：全站 `:focus-visible` 2px teal outline。
- 動效：hover 160–180ms；卡片上浮 ≤3px；不做進場動畫。

---

## 6. 響應式

| 斷點 | 行為 |
|---|---|
| ≥1360 | 4 格 tile；工具卡 3 欄；主內容 1560 上限 |
| 1300–1359 | 頂欄模組列右緣淡出（提示可捲動）；頁頭右欄縮到 330px；工具卡 2 欄 |
| 1180–1299 | 同上；`split` 疊成單欄；Campaign 表先收起「類型」與「CTR」，保留金額、轉換、標籤（見 §5.4） |
| 960–1179 | tile 2×2；H1 28px；頂欄搜尋收成 icon |
| <760 | 側欄改抽屜（正式站沿用現有 drawer）；卡片 1 欄；表格橫向滾動 |

（原型在 <760 直接隱藏側欄，正式站要接回現有的 `sidebarCollapsed` 抽屜行為。）

---

## 7. 各模組落地映射

| 模組 | 頁面 | 版型 |
|---|---|---|
| 工作首頁 | 儀表板 | Full hero + 快捷卡 + 項目卡 + 待辦/動態 split（原型 01） |
| 工作首頁 | 我的項目 | Full hero（4 tile：參與項目／我的工時／項目工時／近 30 天）+ 篩選 chips + 項目卡 2 欄 |
| 工作匯報 | 提交匯報 / 今日團隊 / 匯報統計 | Full hero（tile = 已提交／待提交／準時率／總工時）+ 表格或名單 |
| 市場項目 / 開發項目 | Asana 待匯入、Pitching、Project、客戶列表、報價單列表 | Entity / Full hero（tile = 進行中／待簽署／本月成交／應收）+ 表格 |
| 網站系統 | 網站列表、流量、GSC | Full hero（tile = 上線網站／本月流量／關鍵字／轉換）+ 表格／圖表 |
| 行銷管理 | Google Ads、Facebook Ads、成本/點擊趨勢、比較、變更記錄、Backlinks | Full hero + 工具列 + 表格（原型 03）；趨勢頁 hero 下直接放圖表卡 |
| 影片製作 | 統籌、排期、製作、審核、發佈 | Full hero + 看板／表格 |
| 藝人管理 | 藝人列表、KOL、面試、申請 | Full hero + 名單卡／表格 |
| 工具中心 | 總覽 + 4 分類 | Full hero + 分類 chips + 分類區段卡片牆（原型 02） |
| 會計財務 | 應收／應付／續訂／供應商 | Full hero（tile = 應收／應付／逾期／本月淨額）+ 表格 |
| 系統設定 | 設置總覽（卡片牆）、個人設定、員工/用戶/角色… | 總覽用 Full hero + 設定卡片牆；各設定頁用 Compact hero |
| 公開頁 | 查詢表單、報價公開頁、藝人邀請、義工申請 | **不套 modern 殼層**，只沿用品牌色與表單元件，避免影響對外轉換 |
| 列印／PDF | 報價 PDF、發票、匯出 XLSX | **不改**，維持現有版面 |

---

## 8. 實作方式（P1 已按此落地）

### 8.1 主題開關

```ts
// src/lib/layoutTheme.ts
export const LAYOUT_THEME_SWITCH_ENABLED = true;
export const DEFAULT_LAYOUT_THEME: LayoutTheme = 'modern';
```

- `resolveInitialLayoutTheme()` 仍讀 localStorage，讓已選 classic 的人留在 classic。
- 首次進入的提示浮窗改成「預設已是現代，可切回經典比對」，文案要重寫。

### 8.2 CSS 作用域

- 在 `<html>` 加 `data-theme="modern"`（由 `AppProvider` 的 `layoutTheme` 同步）。
- `src/index.css` 新增 `.theme-modern { --ink: …; --page: …; --radius-card: … }`，只覆寫變數；classic 不套 class，現有樣式完全不動。
- Tailwind `extend` 新增 `colors.mps.*`、`borderRadius.card/hero`、`boxShadow.card/cardHover`；**不改**現有 `teal`／`slate` 定義，避免 classic 走鐘。

### 8.3 新元件（`src/components/layout/modern/`）

| 元件 | 責任 |
|---|---|
| `PageHero.tsx` | Full / Compact / Entity 三變體；props：kicker、title、badge、description、actions、stats[]、variant |
| `StatTile.tsx` | label + value + unit + trend |
| `SectionHeader.tsx` | index、title、count、description、action |
| `Chips.tsx` | 單選 chips（aria-pressed） |
| `ToolCard.tsx` | 由現有 `ToolsCenterCatalog` 抽出，吃 `toolsCenterCatalogMeta` |
| `DataTable.tsx` | 只做樣式殼（thead/tbody class），不接管排序邏輯 |

**不要**一次改 996 個檔案：先把殼層與 5–6 個高流量頁換成新元件，其餘頁面只換 token（顏色、圓角、陰影會自動跟著 CSS 變數走）。

### 8.4 分階段

| 階段 | 範圍 | 估時 |
|---|---|---|
| P1 殼層＋儀表板＋工具中心＋Google Ads | TopNav/Sidebar token 化、PageHero、三個原型頁落地 | 4–6 工作日 |
| P2 其餘清單／表格頁 | 工作匯報、市場/開發項目、網站系統、會計財務、影片、藝人 | 8–12 工作日 |
| P3 設定頁＋表單＋對話框＋空狀態 | Compact hero、表單密度、Dialog 圓角 | 5–8 工作日 |
| P4 QA | 1440／1280／iPad／手機、classic 回歸、PDF／公開頁不受影響 | 2–3 工作日 |

---

## 9. 驗收標準

1. modern 為預設；classic 可切回，且 classic 的版面與現在**逐像素不變**。
2. 所有一級頁面都有同一個 `PageHero`；不存在第二種頁頭寫法。
3. 同一個數值（例如花費）在 hero tile 與表格合計一致；不得出現兩個口徑。
4. 表格在 1280 寬仍可讀（允許橫向滾動，但不擠壓成兩行）。
5. 所有互動元素有 `:focus-visible`；chip 有 `aria-pressed`；表格排序鈕有 `aria-sort`。
6. 公開頁、PDF、XLSX 匯出、`readdy-framer` 對外網站不吃 modern 樣式。

---

## 10. 風險與待決

### 風險

- **996 個 ts/tsx**：不可能逐頁重寫；靠「token 先行的殼層 + 高流量頁換元件」控制範圍，其餘頁面只換顏色與圓角。
- **兩套主題長期維護**：classic 凍結（只修 bug），不再加新頁；新頁一律 modern。
- **表格頁的資訊密度**：hero 佔去首屏高度。原型已在 1600 與 1280 兩個寬度驗證（見 `shot-*-1280.png`），1280 首屏仍可看到 4–5 行資料；真正落地時要再用實際資料量測一次。
- **CJK 字重**：Space Grotesk 沒有中文字，700 的中文標題會落到 JhengHei Bold；若要求更「重」的標題感，需要引入 Noto Sans HK 700（+1 字體檔）。

### 待你決定（不阻塞原型）

1. 側欄要不要保留原型加的「今日待辦／最近使用」兩個小區塊？正式站的資料源（日報待提交、最近使用工具）目前沒有現成 hook。
2. Google Ads 頁右欄的「品牌花費分佈／帳戶健康」是新增區塊還是只重排現有數據？若要真做，需要新的聚合查詢。
3. 1280 以下表格要固定隱藏哪幾欄（原型未做）？

---

## 11. 交付物

| 檔案 | 說明 |
|---|---|
| `index.html` | 原型入口（三頁預覽 + 決策摘要） |
| `01-dashboard.html` | 工作首頁／儀表板 |
| `02-tools-center.html` | 工具中心（4 分類卡片牆） |
| `03-marketing-google-ads.html` | 行銷管理／Google Ads（表格 + 品牌花費 + 帳戶健康） |
| `modern.css` | 共用 token 與元件樣式 |
| `shot-01/02/03-*.png` | 1600px 全頁截圖 |
| `shot-01/02/03-*-1280.png` | 1280px 響應式檢查截圖 |
| `build-shots.mjs` | 用本機 Chrome headless + CDP 重出截圖（`SHOT_WIDTH` 可指定寬度） |

> 原型內的數字全部是 mock，只為驗證版面與資訊層級；工具名稱、分類、菜單結構則取自現有 `toolsCenterCatalog.ts`、`toolsCenterCatalogMeta.ts`、`mainMenuItems`。

---

## 12. P1 實作狀態（2026-12-10，只在本地）

### 已改動

| 檔案 | 改動 |
|---|---|
| `src/lib/layoutTheme.ts` | `LAYOUT_THEME_SWITCH_ENABLED = true`、預設 `modern`、`applyLayoutThemeToDocument()` 把主題寫到 `<html class="theme-modern">` |
| `src/context/AppContext.tsx` | 主題同步到 `<html>`；提示狀態沿用「未儲存過才顯示」 |
| `src/index.css` | `.theme-modern` token ＋ hero／stats／section／chips／卡片／表格樣式；classic 不套 class，原樣不變 |
| `src/components/layout/AppLayout.tsx` | modern 背景 `#F4F8FB`、內距 `26px`、側欄偏移 224px |
| `src/components/layout/Sidebar.tsx` | modern 寬 224px、模組副標「N 個頁面」、active 改成左側 teal bar |
| `src/components/layout/TopNav.tsx` | 開放切換按鈕與首次提示；文案改成「已套用現代版面／保留現代／切換到經典」 |
| `src/components/layout/modern/PageHero.tsx` | 新增 `PageHero`、`SectionHeader`、`ModernNote` |
| `src/components/dashboard/DashboardModule.tsx` | 現代儀表板：hero＋快捷入口＋項目卡＋近期活動（沿用原本 hooks） |
| `src/components/tools-center/ToolsCenterCatalog.tsx` | 現代工具中心：hero＋狀態 chips＋分類卡片（沿用原本目錄與篩選） |
| `src/components/settings/SettingsHub.tsx` | 設置總覽：hero＋分類段落＋設定卡片 |
| `src/components/dashboard/MyProjects.tsx` | 我的項目：hero＋類型 chips＋項目卡 |
| `src/components/home.tsx` | 模組內容包一層 `.m-page`（只有 modern 才加），承載全站皮膚 |
| `src/components/finance/FinanceListChrome.tsx` | 會計財務的共用頁框：modern 時改用 hero，其餘財務列表頁自動跟隨 |
| `src/components/talent/TalentModule.tsx` | 藝人管理的共用 `PageHeader`：modern 時改用 hero |
| `src/components/marketing/MarketingModule.tsx` | Google Ads 已有自己的 hero，modern 時隱藏外層標題避免重複；其餘分頁改用 hero |
| `src/components/settings/SettingsModule.tsx` | 設定子頁共用頁頭改用 hero（一次覆蓋全部設定頁） |
| `src/components/video/VideoModule.tsx` | 影片製作共用頁頭改用 hero（製作／審核／發佈／列表等） |
| `src/components/tools-center/ToolsCenterModule.tsx` | 工具頁共用頁頭改用 hero（所有工具頁） |
| `src/components/quotation/QuotationDocsList.tsx` | 報價單列表改用 hero |
| `src/components/day-report/DayReportModule.tsx` | 工作匯報（提交、今日團隊等）改用 hero |
| `src/components/day-report/TeamDashboard.tsx` | 匯報統計改用 hero（sticky 列改成非 sticky） |
| `src/components/day-report/ProjectAnalysis.tsx` | 項目分析／工作報表改用 hero |
| `src/components/day-report/PersonalWorkLog.tsx` | 個人工作記錄改用 hero |
| `src/components/website/gsc/GscReportModule.tsx` | Search Console 改用 hero＋4 格數據（結構同 Google Ads） |
| `src/components/website/traffic/Ga4TrafficModule.tsx` | 網站流量改用 hero＋4 格數據 |
| `src/index.css` | 全站皮膚：`h1`／`shadow-card` 卡片／`table`／form 控制項／`[role=dialog]`，全部限定 `.theme-modern .m-page`；另加 `:has()` 自動 hero 帶，覆蓋未逐頁改寫的頁首 |
| `scripts/run-settings-hub-test.mjs` | 契約測試改為「預設現代、切換開放、提示文案、m-page 皮膚」 |

### 覆蓋範圍

- **完整 hero 面板**：儀表板、我的項目、工具中心、Google Ads、設置總覽、會計財務列表（共用 `FinancePageFrame`）、藝人管理（共用 `PageHeader`）、系統設定子頁（共用頁頭）、影片製作（共用頁頭）、所有工具頁（共用頁頭）、行銷其餘分頁（共用頁頭）、報價單列表、工作匯報（提交／今日團隊／匯報統計／項目分析／工作報表／個人工作記錄）、Search Console、網站流量。
- **自動 hero 帶（其餘所有頁）**：`index.css` 用 `:has()` 把「頁首 flex 列內含 h1」升級成同款淺色面板（含右側操作），覆蓋網站列表、Pitching、Project、客戶列表、重要日子、影片各子頁、藝人 KOL、行銷趨勢分頁與工具專用頁。含表格／表單的容器會被排除，避免誤包整頁。
- 瀏覽器不支援 `:has()` 時退回一般標題（仍套 30px 現代字體），不會壞版。
- **全站現代皮膚（其餘 40+ 頁）**：頁面標題（30px／-0.03em）、`shadow-card` 卡片（14px 圓角）、資料表（表頭、列高、hover）、文字輸入／select／textarea（10px 圓角、focus ring）、對話框（16px 圓角）。
- 其餘頁面保留原本的頁頭結構（標題＋說明＋右側操作），只吃皮膚；沒有 hero 面板與數據 tile。

### 未做（不在這次範圍）

- 深色模式。
- 公開頁（查詢表單、報價公開頁、藝人邀請、義工申請）、PDF／XLSX 匯出維持原樣，不套現代殼層。
- 個別頁面若把標題放在非 flex 的容器、或標題列內含表格，只會套用現代標題字體，不會有 hero 面板。
- 深色模式、公開頁、PDF／XLSX 匯出維持原樣。

### 本機驗證

- `node scripts/run-settings-hub-test.mjs` → ok
- `node scripts/run-navigation-restructure-test.mjs` → ok
- `node scripts/test-tools-center-groups.mjs` → ok
- `node node_modules/typescript/bin/tsc --noEmit` → 改動檔案無錯（倉庫原有錯誤仍在）
- `node node_modules/vite/bin/vite.js build` → exit 0
- 另用臨時 Vite 入口截圖驗證 hero／卡片／表格樣式，驗證後已刪除臨時檔
- **未做**：登入後的 end-to-end 視覺檢查（避免用生產帳號登入）；建議你本機 `npm run dev` 開一次確認
