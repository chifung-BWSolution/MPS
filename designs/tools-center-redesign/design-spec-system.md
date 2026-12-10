# 工具中心｜系統一致版設計

> 第三版 · 2026-12-09  
> 修正前兩版把工具中心當成獨立產品頁的問題。這次完全沿用 MPS 既有的 shell、字體、色彩、圓角、陰影、按鈕與表單語言。  
> 只參考原截圖的卡片佈局，不帶入截圖的紫藍色、圓角比例或「市集」視覺。  
> **此版已落地；實作檔案、路由與驗證結果見 [IMPLEMENTATION.md](./IMPLEMENTATION.md)。**

## 交付物

| 檔案 | 說明 |
|---|---|
| `05-tools-center-system-overview.png` | 系統一致版總覽 1600 × 1320 |
| `06-tools-center-system-category.png` | 系統一致版市場營銷分類頁 1600 × 630 |
| `overview-system.html` / `category-system.html` | 可互動原型 |
| `build-system-mockups.mjs` | 原型重建來源 |

---

## 1. 這次如何修正「獨立頁面感」

第二版用了深海軍藍搜尋 dock、43px 大標題、萊姆綠 accent、漸層 icon、21px 無邊框卡片、深色 active 側欄。這些都只存在於工具中心，會讓它像另一個產品。

第三版把這些全部收回系統設計語言：

| 第二版（獨立頁面感） | 第三版（系統一致） |
|---|---|
| 43px display 標題 | `text-[32px] font-bold tracking-tight`，與儀表板、設定、行銷等頁一致 |
| 14px 副標 | `text-[14px] text-muted-foreground mt-1` |
| 深海軍藍搜尋 dock | 白底、1px border、4px 圓角、34px 高的標準搜尋欄 |
| 萊姆綠 highlight | 只用系統 teal `#0D9488` / `#0F766E` |
| 漸層 app icon | 40px、4px 圓角、Tailwind 50 系 pastel icon tile |
| 21px 無邊框卡片 | `rounded-lg` 6px、`border rgba(13,26,45,.08)`、`shadow-card` |
| 深海軍藍 active 側欄 | `bg-teal-50 text-teal-700 border-teal-100` |
| pill 式 TopNav | 48px 深藍 TopNav、teal 底線 active |
| 236px / 52px shell | 220px 側欄 / 48px TopNav |
| 無襯線 Manrope | Space Grotesk + 系統中文字體 |
| 客製的 editorial 區段編號 | `18px` 粗體分類標題 + 數量 + 描述 + 查看全部 |

### 保留的現代化部分

不是回到舊版，而是把現代感放在**版面與資訊層級**，不是新的品牌 skin：

1. 三欄工具卡片目錄，讓工具從側欄清單變成可掃描的物件。
2. 每個分類有清楚的 18px 標題、數量與一句話說明。
3. 卡片有狀態、更新時間、兩行用途與明確的開啟動作。
4. 卡片 hover 只用系統的 `shadow-card-hover` 與極淡 teal 邊框，不用位移或發光。
5. 頁首保留搜尋工具；寬度、邊框、圓角與其他列表頁一致。
6. 大量留白、整齊的 16px grid gap、統一的 24px page padding。

---

## 2. 系統設計依據

以下數值直接對應現有程式碼，而不是另建一套設計系統：

| 項目 | 現有系統 | 本設計 |
|---|---|---|
| TopNav | 高度 48px、`bg-[#0d1a2d]`、active 2px teal 底線 | 相同 |
| Sidebar | 220px、白底、active `bg-teal-50 text-teal-700 border-teal-100` | 相同 |
| 主內容 padding | `p-6` = 24px | 相同 |
| 頁面標題 | `text-[32px] font-bold tracking-tight` | 相同 |
| 頁面副標 | `text-[14px] text-muted-foreground mt-1` | 相同 |
| 頁面背景 | `#f5f8fc` | 相同 |
| 卡片 | `bg-white rounded-md/lg border border-[rgba(13,26,45,0.08)] shadow-card` | 白卡、6px 圓角、同 border、同陰影 |
| hover | `shadow-card-hover` | 相同，另加 24% teal 邊框 |
| Icon tile | `w-10 h-10 rounded-md bg-*-50 text-*-600` | 40px、4px 圓角、50 系底色 |
| Badge | 小尺寸、圓角、50 系底色 | 19px、4px 圓角、50 系底色 |
| 字體 | Space Grotesk（西文）＋系統中文 fallback | 相同 |
| 間距 | 區塊 `space-y-6`、卡片 `gap-3/4` | 區段 30px、卡片 gap 16px |

### 色彩

只使用現有 Tailwind token：

- 主文字：`#0D1A2D`
- 次要文字：`#64748B`
- 更淡資訊：`#94A3B8`
- 邊框：`rgba(13,26,45,0.08)`
- 主色：teal-600 `#0D9488`
- 連結：teal-700 `#0F766E`
- 卡片：白
- 背景：`#F5F8FC`
- 分類辨識：blue / rose / amber / violet 的 `*-50 + *-600`，只用於小圓點與 icon tile

沒有新增 lime、深色 dock、漸層或自訂陰影。

---

## 3. 版面

### 3.1 總覽頁

- TopNav 48px。
- Sidebar 220px，只保留四個扁平二級分類：`網站營運 / 市場營銷 / 活動策劃 / 影片製作`。
- 主區 `p-6`：
  - 頁首：32px `工具中心` + 14px 副標 + 11px meta（4 分類 / 10 工具 / 3 新上架）。
  - 右上：286 × 34px 搜尋欄 + 34px 篩選按鈕。
  - 下方：四個分類區段，每段一組 3 欄卡片。
- 內容寬度 1332px，三欄各約 433px，gap 16px。
- 卡片高度 204px，比例接近參考截圖，但不使用截圖的 10px 圓角與紫色連結。

### 3.2 分類頁

- 頁首 `市場營銷`，維持同一套 32/14 header。
- 左欄 `市場營銷` 以系統 teal soft active。
- meta 動態計算：`3 個工具 / 2 個 AI 工具 / 1 個 Demo`，不會出現 `0 個新上架`。
- 卡片只顯示該分類的三個工具。
- 底部只有一行「找不到需要的工具？提出工具需求」，不使用第二版的自訂 wish strip。

### 3.3 尺寸

| 項目 | 值 |
|---|---|
| 畫布 | 1600px |
| TopNav | 48px |
| Sidebar | 220px |
| 主內容 padding | 24px |
| 卡片欄數 | 3（≥ 1280） |
| 卡片 gap | 16px |
| 卡片最小高度 | 204px |
| 卡片圓角 | 6px |
| 搜尋欄 | 286 × 34px |

---

## 4. 卡片規格

```text
┌────────────────────────────────────────────┐
│ [40px icon]  Readdy → Framer 轉換   [已上線] │
│              網站建置 · Framer               │
│                                            │
│ 把 Readdy 版面轉成可維護的 Framer 頁面；    │
│ 分析、選頁、預覽與寫入一次完成。             │
│                                            │
│ ◷ 12 月 8 日更新             開啟工具 →     │
└────────────────────────────────────────────┘
```

| 區域 | 規格 |
|---|---|
| Icon | 40 × 40、4px 圓角、`bg-*-50 text-*-600`、19px line icon |
| 標題 | 15.5px / 600，單行省略；沿用系統卡片標題大小 |
| 副標 | 11px / 400，`text-muted-foreground` |
| 狀態 | 右上 19px 高、4px 圓角；NEW / DEMO / AI / 已上線 |
| 描述 | 12.5px / 1.64、最多兩行、`#64748B` |
| Footer | 上分隔線、43px；左更新時間、右 `開啟工具 →` |
| Hover | `shadow-card-hover` + 淡 teal 邊框；不位移、不發光 |
| Focus | 2px teal outline，offset 2px |
| 整卡 | 可點擊；Enter 可開啟 |

### 狀態樣式

- `NEW`：`bg-teal-50 text-teal-700 border-teal-200`
- `DEMO`：`bg-amber-50 text-amber-700 border-amber-200`
- `AI`：`bg-blue-50 text-blue-700 border-blue-200`
- `已上線`：`bg-slate-50 text-slate-500 border-slate-200` + 綠色小點

這些都是現有系統常用的 pastel badge 語言，沒有新的色彩 token。

---

## 5. 頁首與工具列

- 頁首不是 hero，而是所有頁面共用的 `h1 + p` 結構。
- 搜尋欄使用與網站列表、篩選列相同的白底、border、4px 圓角、34px 高。
- 篩選按鈕同樣使用 border + white，不添加自訂 icon button。
- meta 行是可選的：`4 個分類 / 10 個工具 / 3 個新上架`，用 11px muted 文字呈現，不做 KPI 卡。

---

## 6. 互動

1. 左欄分類 → 分類頁；TopNav 的 `工具中心` → 總覽。分類頁不加麵包屑，維持與其他模組相同的單一 H1 header。
2. 分類頁只替換主區，shell 完全不變。
3. `搜尋` 過濾名稱、副標、描述與分類；無結果顯示標準空狀態。
4. Demo 依現有權限過濾，meta 的數量同步更新。
5. 卡片 hover / focus 使用系統陰影與 teal outline。
6. 響應式：
   - ≥ 1280：3 欄。
   - 1024–1279：2 欄。
   - < 768：1 欄；側欄抽屜；四個分類變水平 chips。

---

## 7. 內容對應

| 分類 | 工具 | `subModule` | 狀態 |
|---|---|---|---|
| 網站營運 | Readdy → Framer 轉換 | `readdy-framer` | 已上線 |
| 網站營運 | ALT 助手 | `alt-pilot` | 已上線 |
| 市場營銷 | 社媒自動化營運 | `social-automation` | DEMO |
| 市場營銷 | AI跨平台一稿多發 | `crosspost` | AI |
| 市場營銷 | AI文案工坊 | `tone-rewrite` | AI |
| 活動策劃 | 活動項目清單生成 | `quote-event` | 已上線 |
| 活動策劃 | 開發項目清單生成 | `quote-web` | 已上線 |
| 影片製作 | 腳本分鏡生成 | `script-storyboard` | NEW |
| 影片製作 | 分鏡提示詞生成 | `ai-video-prompt` | NEW |
| 影片製作 | 聲演提示詞生成 | `cantonese-vo-prompt` | NEW |

`retired` 工具不進目錄，Demo 權限照舊。

---

## 8. 落地邊界

- **不改** Supabase、RLS、Edge Function、既有工具頁與工具 ID。
- 側欄仍由 `mainMenuItems` 派生，只保留四個分類；不再渲染 `collapsibleSections` 的第三層。
- 工具卡片 href 指回原有 `#tools-center/<id>`。
- 新增 `toolsCatalogMeta` 只補副標、描述、icon、tint、狀態；名稱與分類仍以 `mainMenuItems` 為單一來源。
- 不新增全站 token、字體、陰影或元件變體；所有樣式可由現有 Tailwind class 組合。
- 第一、二版保留作對照；本文件與 `05 / 06` 為準。

---

## 9. 待確認

1. 是否接受總覽頁作為工具中心預設首頁（目前預設為 `social-automation`）。
2. 卡片 footer 左側要「更新時間」還是「上次使用」？兩者只選一個，避免 footer 過重。
3. 工具 icon 目前是 lucide 佔位；正式版可換成各工具品牌 icon，但仍維持 40px pastel tile，不改成漸層大圖。
