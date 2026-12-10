# ALT 助手 × GrokBot 全站點自動填入測試報告

- **日期**：2026-12-09
- **範圍**：工具中心 → ALT 助手 → 站點下拉選單全部 76 個站點（`webandsystem_list` 主檔）
- **說明**：訊息中未附上截圖；本測試以「站點下拉選單的實際資料來源」76 站為準，涵蓋任何截圖子集。
- **測試方式**：唯讀。沒有真實填寫、沒有呼叫 Grok、沒有寫入任何站點或資料庫
- **測試指令**：
  - `node scripts/run-alt-grokbot-test.ts`（既有契約測試，全綠）
  - `node scripts/run-alt-grokbot-site-matrix.ts`（76 站路由／編輯器 URL 矩陣）
  - `node scripts/probe-alt-sites.ts`（76 站首頁即時可達性與平台特徵）
  - `node scripts/estimate-alt-grokbot-tokens.ts`（Token／成本估算）

---

## 一、結論（先講重點）

1. **程式路由層面：76/76 都會毫不例外交給雲端 GrokBot**。
   `resolveGrokbotFillRoute()` 目前對任何平台（Shopify／Framer／WordPress／Readdy／未知）都回傳 `grok_bot_cloud`，所以在 UI 上每個站點都會出現「填入 ALT」的路由，不會被平台擋掉。

2. **實際可填入層面：不是 76 站全部都可以，也不是「61 個存活站全部都能填」**。
   - **39 站**：Shopify，公開 HTML 的 `Shopify.shop` 可直接抽到店域名，能組出確定的 `https://<shop>.myshopify.com/admin`。
   - **22 站**：可達、有後台，但**沒有確定的編輯器 deep link**——21 個 Framer 只有公開 HTML 的 **site id（不是 project id）**，1 個 Readdy 只開 `readdy.ai` 首頁；需要 `alt_site_targets` 逐站設定或 GrokBot 自己搜尋。
   - **7 站**：沒有可寫 ALT 的 CMS（靜態／SPA／GoDaddy），GrokBot 開了公開頁也無處可填。
   - **8 站**：站點本身已死或域名被劫持，任何自動填入都必然失敗。

3. **本次測試消耗：0 credit、0 Token**（完全唯讀、沒有任何模型呼叫）。

4. **全量測試不會消耗「大量」Token**：76 站 × 每站 6 張圖約 **41 萬 Token／US$2.27**；每站 20 張圖約 **159 萬 Token／US$8.27**。真正的瓶頸不是 Token，而是 **39 個 Shopify 後台的 GrokBot 登入狀態、21 個 Framer 缺 project id、以及 15 個站點本身不可填**。

---

## 二、76 站實測結果

即時首頁探測（2026-12-09）：**69 站可達、4 站 Shopify 404 已關閉、3 站 TLS 失敗**。
與 12-07 盤點相比，**ws21、ws24 已恢復**（ws21 為 Framer、ws24 為 Shopify），已納入下方矩陣。

| 分類 | 數量 | 說明 |
|---|---|---|
| `ready` 有確定後台 deep link | 39 | 全部是 Shopify：`https://<shop>.myshopify.com/admin` |
| `fallback` 可達但無確定 deep link | 22 | 21 個 Framer 只有 site id、1 個 Readdy 只開首頁 |
| `no_cms` 無後台可填 | 7 | 靜態 HTML／Vite SPA／GoDaddy |
| `blocked` 站點已死 | 8 | 4 站 Shopify 已關閉、3 站 TLS 失敗、1 站域名劫持 |

### 需要處理的 37 站

**A. 22 個 fallback：站點活著，但沒有確定的編輯器 deep link**

| ID | 站點 | 平台 | 阻斷原因 |
|---|---|---|---|
| ws15 | BW Furniture 香港商業傢私設計工程中心 | Framer | 只有 site id `5NdkaER2fNTWMVv8PXGrJo` |
| ws16 | BW Plan 樓層主題規劃及設計工程 | Framer | 只有 site id `U3fz4PajQeO85NaWnb40H` |
| ws17 | HK Pet Design 香港寵物設計工程 | Framer | 只有 site id `4MU3RkuTBCJQe2rRS4jzDS` |
| ws18 | HK Web Design 香港品牌及網頁設計情報 | Framer | 只有 site id `2eE8l4K5DnBgw73T1PAPs1` |
| ws19 | BW System 中小企業系統開發中心 | Framer | 只有 site id `414JeZYmp8dh65cG8FFuhK` |
| ws20 | BW Solution 香港品牌設計中心 | Framer | 只有 site id `28iePu5deaL5B8QmZzTWUC` |
| ws21 | HK Garden Design 香港園藝設計工程 | Framer | 實測已恢復；只有 site id `2zb7ZbPjj3zZ8oxxNLHP5r` |
| ws22 | BW Event 360 專業活動策劃 | Framer | 只有 site id `2ElQZsfK1piRcaCwdQlSxC` |
| ws25 | BW Retail Interiors 零售店設計工程 | Framer | 只有 site id `1TRRohoByFuAQBxDgHcnBL` |
| ws32 | School Design and Build 學校工程及設計中心 | Framer | 只有 site id `19a9vNmEjSduRqwOLYxDel` |
| ws33 | Clean Room Design and Build 無塵空間工程 | Framer | 只有 site id `6eALdmmXyCeSn5t5J8b2cN` |
| ws34 | Floor Design and Build 地板設計工程 | Framer | 只有 site id `4R066p84WaIjh4G5gf5PNz` |
| ws36 | Science Park Office Design 香港創科辦公室設計 | Framer | 只有 site id `DE3pz2iCxBy6F1hksqBq5` |
| ws38 | BW Display 商業LED 顯示屏工程 | Framer | 只有 site id `67G9q5s9I3uE9mHOvItniA` |
| ws39 | BW Club House 私人會所設計工程 | Framer | 只有 site id `5UGd2EbvTBqUO8JspZwnKR` |
| ws40 | BW Design Macau 澳門商業設計工程 | Framer | 只有 site id `6IHTnKVhSjdqBp5Xr0sKDf` |
| ws41 | BW Project Connect 設計裝修工程報價易 | Framer | 只有 site id `5rO9mZPTLGYFmUDsJTeMk2` |
| ws42 | BW Design Community 香港社區設計工程 | Framer | 只有 site id `5PW6wXbNASagqKequ17Zmm` |
| ws43 | BW Design Airport 機場商業設計工程 | Framer | 只有 site id `ZikhTVCzgUUxRl05GHTO2` |
| ws57 | Wine Magazine 世界美酒雜誌 | Framer | 只有 site id `2ICPWlVl8iy6oMcP6d1ENw` |
| ws74 | Artdimensions 維度文化創意設計工程 | Framer | 只有 site id `5CQGO9JikGSjOCRugZFa5m` |
| ws68 | Cafe B+BC 桂花小幸 | Readdy | 只開 `https://readdy.ai/` 首頁 |

**B. 7 個 no_cms：站點活著，但沒有可寫 ALT 的後台**

ws9、ws11、ws23、ws54、ws55、ws65、ws69。

**C. 8 個 blocked：站點本身故障**

| ID | 站點 | 平台 | 狀態 | 阻斷原因 |
|---|---|---|---|---|
| ws37 | BW Green Power | ? | blocked | TLS alert（`ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR`） |
| ws47 | HK Wine Festival | Shopify | blocked | Store 404 已關閉 |
| ws49 | Barolo | Shopify | blocked | Store 404 已關閉 |
| ws50 | Wine Passions Shop | ? | blocked | TLS handshake failure |
| ws56 | Wine Awards Asia | Shopify | blocked | Store 404 已關閉 |
| ws62 | Food Channels Cuisine | Shopify | blocked | Store 404 已關閉 |
| ws66 | Food Channels Drinks | 劫持 | blocked | 域名轉到不相關的 `anan.restaurant` |
| ws70 | Tea Mikoo | ? | blocked | TLS handshake failure |

> ws7 已由公開 HTML 抽到店域名 `office-works-360.myshopify.com`，所以由原本的 fallback 升為 ready。
> ws24 實測恢復後抽到 `brandingworks-clinic-com.myshopify.com`，同樣列為 ready。

> 完整 76 站逐站路由與編輯器 URL：`backups/alt-grokbot-site-matrix.json`
> 即時探測原始結果：`backups/alt-grokbot-live-probe-all.json`

---

## 三、第一性原理：GrokBot 填入其實要過五道閘

ALT 生成與 ALT 填入是兩件完全不同的事。生成只花 Token；填入是「雲端電腦用已登入的瀏覽器操作後台」，任何一道閘不通都會失敗：

1. **雲端 webhook 已設定**
   `GROK_BOT_FILL_WEBHOOK_URL` / `GROK_BOT_FILL_WEBHOOK_TOKEN` 必須存在，否則 `dispatchCloudGrokBot()` 直接回 `failed`。
2. **GrokBot 雲端電腦已登入該站後台**
   每個 Shopify 店、每個 Framer 專案、Readdy 專案都要有各自的工作階段。程式無法從我們的 Supabase 驗證這件事。
3. **站點本身活著**
   4 個已關閉 Shopify＋3 個 TLS 失敗＝7 站必然失敗；再加 1 個劫持站。
4. **有真實的編輯器 deep link**
   Shopify 可由公開 HTML 的 `Shopify.shop` 自動得到；**Framer 的公開 HTML 只有 site id，必須靠 `alt_site_targets.framer_project_id` 人工設定**，否則只會開 `framer.com/projects` 列表。
5. **該站有可寫 ALT 的欄位**
   7 個靜態／SPA／GoDaddy 站沒有 ALT 欄位，GrokBot 再強也無處可寫。

### 特別發現：UI 的「已可雲端直填」不代表逐站已登入

`AltPilotPage` 的綠燈條件是：

```ts
Boolean(grokbotStatus?.worker_online || grokbotStatus?.cloud_configured)
```

也就是「**有任何一條雲端 webhook 或本機 Bridge 在線**」就會亮綠燈，而不是「這個站點的 GrokBot session 已登入」。
所以 61 個存活 CMS 站點在 UI 上會全部顯示可填，但實際只有 GrokBot 真的登入過的店才會成功。這是目前最大的體驗落差，也是「看起來全部可用、實際不一定」的根因。

---

## 四、Credit／Token 成本

### 4.1 本次測試

| 項目 | 數量 |
|---|---|
| Grok／xAI 模型呼叫 | **0** |
| Token | **0** |
| Credit | **0** |
| 對外網絡請求 | 76 站首頁 GET＋16 次抽樣／複查（唯讀） |
| 資料庫／站點寫入 | **0** |

### 4.2 如果做「真實小規模測試」

以 3 個站點、每站 6 張圖（一批）計算：

- 每站 2 次 Grok 呼叫（1 次看圖抽 seed＋1 次批次合成 ALT）
- 3 站共 **6 次呼叫**
- 約 **12,800 input＋3,400 output ≈ 16,200 Token**
- 以 `grok-4.5` US$3／US$15 per 1M 計：**約 US$0.09**
- 若 `alt_settings.daily_call_limit` 被設成 100，佔 6／100 次；正式預設 `0`＝不限

> 若「1 credit = 1 次 Grok 呼叫」，小規模測試約 **6 credits**；若 credit 指 xAI 預付美元，則約 **US$0.09**。

### 4.3 全量 76 站

| 情境 | Grok 呼叫 | Input Token | Output Token | 合計 Token | 估算成本 | 若日限 100 次 |
|---|---:|---:|---:|---:|---:|---:|
| 76 站 × 6 圖 | 152 | 324k | 87k | **411k** | **US$2.27** | 需 2 天 |
| 76 站 × 12 圖 | 304 | 648k | 173k | **821k** | **US$4.54** | 需 4 天 |
| 76 站 × 20 圖 | 608 | 1.30M | 292k | **1.59M** | **US$8.27** | 需 7 天 |

> `alt_settings.daily_call_limit` 正式預設是 `0`（不限），只有被人工設成正整數（例如 100）時，「需 N 天」那一欄才成立。上表以 100 作壓力測試上限。

估算假設：
- 圖像以 `detail: 'low'` 送入，每張約 256 Token（與現有設計文件「每張 85–256 Token」一致）
- 中文 1.2 Token／字、ASCII 4 字元／Token
- 每張圖輸出約 180 Token
- 不計入 Step 2 的 xAI `web_search` 備援（只在外部詞不足 4 個時觸發，且目前未寫入 `alt_llm_usage`）

**結論：全量 76 站不是「大量 Token」等級，US$2–8 的生成成本很低。真正會卡住的是 39 個 Shopify 後台的 GrokBot 逐站登入、21 個 Framer 缺 project id、7 個無 CMS 站與 8 個死站；每日呼叫上限只有在被人工設成正整數時才需要分批。**

### 4.4 填入階段另計

GrokBot 雲端電腦操作瀏覽器（截圖、讀 DOM、多輪點擊）如果是按 Token 計費，粗估每站 1–3 萬 Token，76 站約 76 萬–230 萬 Token。但這一段走的是 Grok Bot routine／已登入瀏覽器，**不是本專案的 `XAI_API_KEY` 呼叫**，實際計費方式要以 GrokBot 方案為準，程式內無法量測。

---

## 五、測試限制（必須如實說明）

1. **沒有登入 production，無法讀取 `grokbot_status`**
   用 anon key 呼叫 Edge Function 回 `401 unauthorized`。因此：
   - 無法確認 `GROK_BOT_FILL_WEBHOOK_URL` / `TOKEN` 是否已設定；
   - 無法確認 GrokBot 雲端電腦是否已登入 39 個 Shopify＋21 個 Framer＋1 個 Readdy；
   - 無法確認 `alt_site_targets` 是否已逐站填入真實的 Framer `project_id`；
   - 無法確認 `alt_settings.enabled` 與 `daily_call_limit` 的線上實際值。
   本報告的「可填」是**程式路由與編輯器 URL 層面**的可填，不等於實際寫入成功。
2. **沒有真實填寫**（按你的要求），所以沒有任何一站被寫入 ALT。
3. **平台以公開 HTML 特徵判斷**。ws53 公開首頁同時有 Framer 殘留標記，矩陣採用 12-07 人工盤點的 Shopify 判定。
4. **Framer 的 `framer: <id>` 已證實是 site id，不是 project id**
   我逐站比對 20 個有 ID 的 Framer 站：它們的 `framer: <id>` 與公開 HTML 的 `framerusercontent.com/sites/<id>` **20/20 完全一致**（ws21 連 ID 都沒有，只有即時抽到的 site id `2zb7ZbPjj3zZ8oxxNLHP5r`）。程式註解也明講「公開 HTML 的 site id 不是 project id，不可拿去組 `framer.com/projects/<id>`」。因此 21 個 Framer 站全部只能算 fallback，除非 `alt_site_targets` 另有真實 project id。
5. **Token 是估算值**，不是帳單：以 CJK 1.2 Token／字、ASCII 4 字元／Token、圖片 low detail 256 Token／張計算，實際以 xAI 帳單為準。

---

## 六、建議（按優先級）

1. **P0：把「可填」判斷改成逐站 preflight**
   在「填入 ALT」前檢查：站點可達、平台有編輯器、該站 GrokBot session 在線。不要把 `cloud_configured` 當成逐站已登入。
2. **P0：補 21 個 Framer 的真實 `project_id`**
   公開 HTML 的 site id 不能用來組編輯器連結。請在站點連線面板逐站填 `framer_project_id`（或 project URL）；在此之前，這 21 站只能算 fallback。ws7 的 shop domain 已可由公開 HTML 自動取得，不用手填。
3. **P1：把 7 個 no_cms 站從「GrokBot 填入」分流**
   靜態／SPA 站只能走「複製 ALT／手動改原始碼」，不應出現在自動填入清單。
4. **P1：下架 8 個死站**
   ws37、47、49、50、56、62、66、70 不應再派工，避免 GrokBot 每次空跑。
5. **P2：全量測試排程**
   先確認 `alt_settings.daily_call_limit` 的實際值：`0`＝不限，可一次跑完；若是 100，76 站 × 6 圖要分 2 天。建議先跑 3 站小規模，確認 GrokBot 登入與寫入無誤後再分批全量。

---

## 七、可重現的測試入口

```powershell
# 1. 既有 GrokBot 契約測試（0 Token）
node scripts/run-alt-grokbot-test.ts

# 2. 76 站路由／編輯器矩陣（0 Token）
node scripts/run-alt-grokbot-site-matrix.ts

# 3. 76 站首頁即時探測（0 Token，約 20–40 秒）
node scripts/probe-alt-sites.ts

# 4. Token／成本估算（0 Token）
node scripts/estimate-alt-grokbot-tokens.ts
```
