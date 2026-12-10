# 工具中心二級目錄：實作與驗證

> 2026-12-09  
> 已按 `05 / 06` 系統一致版落地；只參考原截圖的卡片佈局，沒有帶入獨立視覺。

## 已完成

### 導航

- 左側工具中心只保留四個扁平二級分類：
  - `網站營運` → `#tools-center/website-ops`
  - `市場營銷` → `#tools-center/marketing`
  - `活動策劃` → `#tools-center/event-planning`
  - `影片製作` → `#tools-center/video-production`
- 總覽 → `#tools-center/home`，設為工具中心預設頁。
- 工具仍是原本的 `#tools-center/<tool-id>`；所有舊網址、`linkTo`、歷史紀錄與工具內部頁面不變。
- 開啟工具頁時，左側仍會高亮該工具所屬分類，但不會出現第三層選單。

### 頁面

- `ToolsCenterCatalog`：總覽與分類頁共用同一套卡片牆。
- 規格沿用 MPS 現有設計：
  - 32px 頁首標題、14px 副標、`p-6` 內容區。
  - 220px 側欄、teal active、48px TopNav、teal 底線。
  - 白卡、6px 圓角、`border-[rgba(13,26,45,0.08)]`、`shadow-card`。
  - 40px 的 `bg-*-50 text-*-600` icon tile。
  - 狀態 pill、兩行描述、更新時間、`開啟工具 →`。
- 搜尋：
  - 支援工具名稱、副標、描述、分類名稱。
  - 清除按鈕。
  - 無結果時顯示空狀態與「清除搜尋與篩選」。
- 篩選：
  - `全部狀態 / 新上架 / AI 工具 / Demo / 已上線`。
  - 與搜尋可疊加。
- 權限：
  - `社媒自動化營運` 繼續套用 `adminOnly`，只對管理層顯示。
  - 非管理層的分類計數與 hero meta 會同步扣除。
- 路由兼容：
  - `#tools-center` 自動正規化為 `#tools-center/home`。
  - 已下架工具（例如 `seo-radar`）會回總覽，不會停在空頁。
  - 非管理員直接開 `#tools-center/social-automation`，沿用原本的 ALT 助手 fallback。

## 改動檔案

| 檔案 | 改動 |
|---|---|
| `src/context/AppContext.tsx` | 加入首頁／四個分類路由；tools-center 移除 collapsibleSections；既有工具條目改為 hidden，保留 id 與路由解析 |
| `src/components/layout/Sidebar.tsx` | 工具中心只渲染四個分類；工具頁依所屬分類高亮 |
| `src/components/tools-center/ToolsCenterModule.tsx` | 總覽與分類路由接到新的 catalog |
| `src/components/tools-center/ToolsCenterCatalog.tsx` | 新增總覽／分類卡片牆、搜尋、篩選、空狀態、權限過濾 |
| `src/components/tools-center/toolsCenterCatalogMeta.ts` | 新增卡片副標、描述、icon、狀態與更新標籤 |
| `src/lib/toolsCenterCatalog.ts` | 四個分類、工具分類對應與 route helper |

## 驗證結果

1. `npm.cmd run build`：**exit 0**，Vite production bundle 成功。
2. `npm.cmd run tool-result-route:test`：**passed**。
3. TypeScript：本次新增／修改的檔案沒有 TS error；專案原有 54 個錯誤與本次無關（build wrapper 仍可成功 bundle）。
4. Headless Chrome runtime smoke：
   - 總覽正常載入，非管理員顯示 9 個工具。
   - 左欄只有四個分類；總覽沒有 active，分類頁與工具頁 active 正確。
   - 點「活動策劃」→ `#tools-center/event-planning`，顯示 2 張卡。
   - 點「影片製作」→ 顯示 3 張卡。
   - 點「腳本分鏡生成」→ `#tools-center/script-storyboard`，工具頁正常載入，側欄仍高亮「影片製作」。
   - 搜尋「報價」→ 正確只剩兩個報價工具。
   - 篩選「新上架」→ 正確只剩 3 個影片工具。
   - 搜尋無結果 → 空狀態與清除按鈕可用。
   - 直接開 `#tools-center` → 自動到 `#tools-center/home`。
   - 直接開既有工具 `#tools-center/readdy-framer` → Readdy 正常載入。
   - 直接開已下架 `#tools-center/seo-radar` → 回總覽。
   - 非管理員直接開 `#tools-center/social-automation` → 轉到 ALT 助手。
   - Runtime exceptions：**0**；console errors：**0**；Vite error overlay：**0**。
5. 前端壓力測試（Headless Chrome，React StrictMode）：
   - 閒置 2.5 秒：最大 event-loop gap **64ms**，沒有背景重渲染卡死。
   - 連續輸入 80 次搜尋事件：dispatch **114ms**，完成後恢復 9 張卡。
   - 連續切換 40 次狀態篩選：dispatch **52ms**，重置後恢復 9 張卡。
   - 連續切換 16 次分類：最大 event-loop gap **51ms**，最終停在「影片製作」且 active 正確。
   - 沒有 `Maximum update depth exceeded`、`Uncaught`、React error overlay。
   - 沒有未清除的 timer／interval；catalog 本身沒有背景輪詢或資料請求。

## 預覽截圖

- `07-implemented-home.png`：實際渲染總覽（未登入 harness，因此顯示 9 個工具）。
- `08-implemented-category.png`：實際渲染市場營銷分類頁。
- `09-implemented-1280.png`：1280px 寬度檢查。

> 注意：目前 MPS 的側欄在 768px 以下仍為固定 220px，屬全站既有版面限制；本次沒有改動全站 mobile shell。
