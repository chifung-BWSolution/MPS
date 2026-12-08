# ALT 助手 × GrokBot「同類圖片競品 ALT 對標 × 商業熱搜意圖」設計書（v5.0）

> **文件完整路徑**：`d:\Project\MPS\docs\development_plan\2026-12-08\設計書-ALT助手-競品同類圖ALT與商業熱搜優化引擎-v5.0.md`  
> **配套執行清單**：`d:\Project\MPS\docs\development_plan\2026-12-08\執行清單-ALT助手-競品同類圖ALT與商業熱搜優化引擎-v5.0.md`  
> **建立時間**：2026-12-08  
> **基準代碼**：`main` 最新 Commit `834107b`（含 v4.0 外部 SEO 改造 `91c8034` 與導覽詞過濾 `d25fdc9`）及線上 Supabase 實測數據（Run `e9fa0768-182b-4ab4-b77f-bdb9630b44ca`）

---

## 一、線上最新代碼評估：v4.0 是否按計劃寫完？為什麼產出的仍是「圖片翻譯」？

### 1.1 v4.0 已按計劃落地的部分（工程與交互閉環 ✅ 約 90% 完成）
檢查最新線上代碼與提交紀錄（`91c8034`、`d25fdc9`），以下工程項目已按 v4.0 清單寫完：
- **跨站貼 URL 重置關鍵詞**：[AltPilotPage.tsx](file:///d:/Project/MPS/src/components/tools-center/alt-pilot/AltPilotPage.tsx) 已修復貼網址切站時的舊詞殘留。
- **「全部生成」與按鈕狀態機**：[AltImageTable.tsx](file:///d:/Project/MPS/src/components/tools-center/alt-pilot/AltImageTable.tsx) 與 [altActionState.ts](file:///d:/Project/MPS/src/lib/altActionState.ts) 已補齊「全部生成（N）」、拆開未生成／可填入計數、生成後自動勾選可填入列，並在 [AltSuggestionRow.tsx](file:///d:/Project/MPS/src/components/tools-center/alt-pilot/AltSuggestionRow.tsx) 加入外部詞小藥丸。
- **防假詞污染與佇列輪詢**：已清除 `"seed"` 假快取、阻擋未設定 `SHOPIFY_CLIENT_ID` 時的 503 按鈕、補齊 `queued` 任務輪詢。

### 1.2 為什麼線上實測結果依然是「把圖片翻譯成文字」，而不是「能排名的 SEO 優化詞」？（線上資料庫實證）

查核線上最新一次實測 `https://bwdesign-office.com/office-furniture/custom-office-furniture`（辦公傢俬香港｜訂製傢俬）的 23 張生成紀錄，發現 **22 張圖的 `keyword_candidates` 為空陣列 `[]`（`rationale` 全部寫著「池空」「池無外部詞」）**，生成的 ALT 如下：

| 線上真實圖片場景 | 現況 v4.0 寫出的 ALT（純圖片翻譯 ❌） | 為什麼這不能做 SEO？ | 真正能用的 SEO 優化 ALT（v5.0 目標 ✅） |
|---|---|---|---|
| 茶水間／休閒區實木桌椅 | `木餐桌配溫莎椅吊燈與牆上空調的飯廳一角` | **連商業場景都翻錯成「飯廳」**，且沒人會搜「牆上空調」 | `寫字樓休閒洽談區實木長桌與辦公室茶水間傢俬訂造方案` |
| 女職員在辦公桌用筆電 | `黑西裝女職員於木紋辦公桌用筆記型電腦工作` | 圖庫式看圖說話，買家搜的是辦公桌／卡位，不是「黑西裝女職員」 | `香港訂造木紋職員辦公桌與寫字樓開放式工作位設計` |
| 示範推拉辦公室儲物櫃門 | `手輕推深色辦公室櫃門示範緩衝趟門緩慢自動關閉` | 像監視器畫面逐字旁白，缺少核心產品商業詞 | `辦公室大容量儲物文件櫃訂製・靜音緩衝趟門五金細節` |
| 員工在隔音亭內講電話 | `長髮女士於隔音電話亭內通話提升專注私人空間` | 焦點錯放在「長髮女士」，未覆蓋同行同類圖的靜音艙／電話亭熱搜詞 | `辦公室隔音電話亭訂造・開放式寫字樓私密會議靜音艙` |

#### 造成「池空 + 圖片翻譯」的 4 個技術與架構根因：
1. **根本沒有去抓「同類圖片別人（同行／競品）是怎麼寫 ALT 的」**：
   - v4.0 只嘗試抓搜尋詞清單，完全沒有抽樣**前排同行網站上類似圖片實際使用的 `<img alt>`、圖片標題與產品命名方式**。沒有競品 ALT 對標，模型一旦沒詞就退回「描述像素（黑西裝、長髮、牆上空調）」。
2. **外部採集三條主力通道在生產環境相繼失效，導致 95% 圖片「池空」**：
   - **Browserless 直連 Google**：`googleRelatedSearch.ts` 用 Browserless 機房 IP 打 `google.com.hk/search`，在生產環境極易直接撞上 Google `/sorry/index` 流量攔截，回傳空值。
   - **xAI `/v1/responses` `web_search` 被 8 秒超時直接掐死**：[providers.ts](file:///d:/Project/MPS/supabase/functions/alt-pilot/providers.ts#L668) 將 `AbortSignal.timeout` 設為僅 **8,000ms**，但 xAI Agentic Web Search 執行聯網檢索平均需 12–22 秒，導致請求在回傳前就被強制中斷。
   - **裸查單一詞的 Google Suggest 回傳「論壇／負面垃圾詞」**：資料庫唯一寫入的一筆快取 `開放式辦公室`，抓回來的是 `["開放式辦公室缺點", "開放式辦公室dcard", "開放式辦公室 英文", "開放式辦公室 ptt", "開放式辦公室 風水"]`。沒有商業意圖過濾，這些詞完全不能寫進客戶官網 ALT，Grok 被迫全部棄用，最終等同「池空」。
3. **Step 1 看圖 Prompt 叫模型「描述畫面物件」，把模型鎖死在「像素翻譯模式」**：
   - [altPrompt.ts](file:///d:/Project/MPS/src/lib/altPrompt.ts#L484) 要求輸出 `visual: "<=22字畫面具體物件與場景"`，模型只看像素不看頁面商業賣點，才會把辦公傢俬頁的木桌看成「飯廳一角與牆上空調」，Step 3 再怎麼合成也救不回來。
4. **`altQuality.ts` 存在兩條「懲罰真 SEO 詞、獎勵像素描寫」的反向規則**：
   - [altQuality.ts](file:///d:/Project/MPS/src/lib/altQuality.ts#L320-L333) 的 `off_candidate_keyword`（Hard Block）：當外部池為空時，只要模型主動用了站點詞庫裡的優質 SEO 詞（但該頁前 8 段沒逐字出現），就會被判 **Hard Issue 直接禁止批准**！
   - [altQuality.ts](file:///d:/Project/MPS/src/lib/altQuality.ts#L91) 的 `VISUAL_DETAIL` 硬性要求出現 `男|女|手|紅|橙|木|桌|椅...` 等字眼，變相鼓勵模型塞入「黑西裝女職員」「手輕推」這類無 SEO 價值的路人描寫。

---

## 二、第一性原理重設計（v5.0）：從「圖片翻譯器」升級為「競品同類圖 ALT × 商業搜尋意圖引擎」

### 2.1 一條真正能排名的商業 ALT 的第一性原理公式

Google 圖片搜尋與網頁 SEO 對 `<img alt>` 的核心權重來自**「商業實體精準度 × 搜尋意圖匹配度 × 頁面主題一致性 × 真實視覺錨點」**，而非路人衣著或背景雜物：

$$\text{優質商業 ALT} = \text{商業產品／空間主詞（同行 ALT 共識詞）} + \text{高意圖買家熱搜延伸詞（其他人也在搜）} + \text{視覺材質／工藝賣點}$$

- **三不寫原則（反圖片翻譯鐵律）**：
  1. **不寫路人外貌衣著**（如「黑西裝女職員」「長髮女士」「微笑男士」），改寫該場景服務的**商業主體**（如「職員工作位」「商務洽談區」）。
  2. **不寫無關背景雜物**（如「牆上空調」「桌上筆電與水杯」），只寫**構成產品賣點的材質、結構、工藝或地標**（如「實木長桌」「玻璃隔間」「靜音緩衝趟門」「維港海景」）。
  3. **不脫離頁面商業語境**（在辦公傢俬頁看到木桌椅，必須定位為「寫字樓茶水間／休閒洽談桌椅」，絕不可翻成「飯廳一角」）。

---

### 2.2 v5.0 四步閉環工作流程（高命中、低 Token、不撞 Google 驗證碼）

```mermaid
flowchart TD
    A["點擊「生成 ALT」或「全部生成」"] --> B["Step 0: 裝飾圖 0-Token 旁路"]
    B --> C["Step 1: GrokBot 商業視覺定位 (Commercial Visual Positioning)\n輸入：頁面行業/產品定位 + 批次圖片 (detail='low')\n輸出每張圖的：\n① 商業產品/空間實體 (如：寫字樓隔音電話亭)\n② 視覺材質/工藝賣點 (如：玻璃門靜音艙)\n③ 核心商業搜尋詞 (2-5 字，同批收斂 <=3 組)"]
    C --> D{"Step 2: 查 14 天外部情報快取\n(含競品 ALT 範本 + 商業熱搜詞)"}
    D -- "命中高品質快取\n(0ms / 0 Token)" --> G["Step 4: GrokBot 競品對標合成建議 ALT\n參考同行 ALT 命名結構 + 融入 1-2 個買家熱搜詞\n輸出：建議 ALT + 核心優化詞 + 參考競品靈感來源"]
    D -- "未命中" --> E["Step 2a: 同類圖片『別人怎麼寫 ALT』採集 (0 LLM Token 優先)\n① Bing Images (mkt=zh-HK) 解析同類圖片真實標題/ALT (m.t) 與頂部相關圖片分類 Chips\n② 抽樣前 2-3 個同行公開頁面 HTML，直接提取真實 <img alt> / 產品標題\n③ 備援：xAI /v1/responses web_search (修復為 22s timeout) 檢索同行同類圖命名與熱搜詞"]
    D -- "未命中" --> F["Step 2b: 商業意圖『其他人也在搜』矩陣擴展 (0 LLM Token)\n並行查詢：[核心詞]、[核心詞+香港]、[訂造/設計+核心詞]\n+ Google/Bing 相關搜尋詞抽取"]
    E --> H["Step 3: 商業意圖清洗與評分器 (Commercial Intent Filter)\n✖ 剔除 ptt/dcard/連登/知乎/英文/意思/缺點/風水/免費圖庫 等垃圾詞\n✔ 對商業詞根 (訂造/訂製/設計/香港/寫字樓/工程/方案/規格) 加權排序\n寫入 14 天快取"]
    F --> H
    H --> G
    G --> I["改良版 evaluateAlt 商業品質校驗\n主表格直接顯示：『核心優化詞』與『競品/熱搜靈感詞』"]
```

---

### 2.3 核心技術突破點（為什麼 v5.0 一定拿得到「別人的 ALT」與「真熱搜詞」，且輕量不貴？）

#### 突破 1：直接抓「類似圖片別人怎麼寫 ALT」（Bing Images 結構化元數據 + 同行公開頁 `<img alt>` 抽樣，0 LLM Token！）
為什麼不硬撞 Google `/sorry/index`？
- **Bing 香港圖片搜尋（`https://www.bing.com/images/search?q=<詞>&mkt=zh-HK&setlang=zh-hant`）** 對伺服器 HTTP / Browserless 極為穩定，且它的 HTML 中每個圖片結果 `<a class="iusc" m="{...}">` 原生內嵌了 JSON：
  - `t`：**別人這張類似圖片在網頁上的真實標題／ALT 描述**（例如 `"香港寫字樓會議室玻璃間隔及長木會議桌設計 - XX室內設計"`）！
  - `purl`：**該類似圖片所在的同行網頁 URL**！
  - 頁面頂部 `.suggestion-title` / `aria-label`：**類似圖片的細分搜尋標籤**（例如 `"現代會議室"`、`"小型會議桌"`、`"玻璃隔間辦公室"`）！
- **同行頁面真實 `<img alt>` 二次抽樣（極輕量 HTTP GET）**：
  - 從上述 `purl`（或 `web_search` 找到的前 2–3 個香港同行網址，排除自身網域與 Pinterest/圖庫站），用原生 `fetch`（3.5 秒逾時、只讀前 180KB、**0 LLM Token**）直接提取該頁所有有效 `<img alt="...">`（長度 8–80 字、排除 logo/icon/檔名）。
  - **效果**：我們能以 **0 LLM Token、1–2 秒時間**，真實拿到 5–10 條**同行網站為類似圖片寫的真實 ALT 與標題**！

#### 突破 2：把「別人的 ALT」轉化為「其他人也在搜」的商業關鍵詞矩陣 + 垃圾詞淨化器
1. **從同行 ALT 提煉詞根 → 觸發商業長尾 Suggest 矩陣**：
   - 從 Step 1 的商業實體詞與 Step 2a 抓到的同行 ALT 高頻詞根（例如 `會議桌`、`隔音電話亭`、`文件櫃`），自動組合香港商業買家修飾詞並行打 Google & Bing Autocomplete（每次僅數百 bytes JSON，耗時 <400ms，**0 Token**）：
     - `<核心詞> 香港`、`訂造<核心詞>`、`寫字樓<核心詞>`、`<核心詞> 設計`（依頁面所屬行業自動切換修飾詞：室內設計／傢俬／活動策劃／餐飲到會／紅酒／工程）。
2. **修復 xAI `/v1/responses` `web_search`（22 秒超時 + 正確連網模型）**：
   - 當靜態抽取的競品 ALT + 熱搜詞少於 4 條時，呼叫 `https://api.x.ai/v1/responses`（`tools: [{ type: 'web_search' }]`，timeout 提升至 `22_000ms`），一次把同批 1–3 個種子詞合併在**同一個連網請求**裡查完（比逐詞開 3 個請求再省 66% 時間與成本！）。
3. **硬性商業意圖過濾器（`filterCommercialSeoTerms`）**：
   - **黑名單直接淘汰**：`/\b(ptt|dcard|lihkg|連登|知乎|百度|淘寶|小紅書|維基|wikipedia|youtube|ig|facebook)\b/i`、`/(缺點|壞處|後悔|失敗|投訴|黑店|英文|意思|定義|拼音|讀音|風水|禁忌|免費|下載|桌布|wallpaper|clipart|meme)/i`。
   - **商業意圖評分排序**：命中頁面行業詞、產品規格詞、香港在地商業詞（`香港`、`訂造`、`訂製`、`設計`、`工程`、`安裝`、`規劃`、`方案`、`統籌`、`場地`、`批發`、`報價`、`推薦`、`尺寸`）給予高權重，只保留前 6–8 個真正有 SEO 價值的優化詞！

---

### 2.4 全新設計的 GrokBot Prompt（徹底消滅「圖片翻譯腔」）

#### Prompt V5-1：商業視覺定位（取代原本只看像素的 Prompt A-1）
```text
你是香港商業 SEO 視覺策略師（GrokBot）。
請結合「頁面商業主題」觀察每張圖片，判斷這張圖在商業頁面上要賣什麼產品／服務／空間方案，而不是做圖庫式的看圖說話。

嚴格規則：
1. entity（商業主體，4–12字）：這張圖在該頁面代表的核心產品、服務或商業空間（例如在辦公傢俬頁看到木桌椅，應定位為「寫字樓茶水間休閒桌椅」而非「飯廳餐桌」；看到職員打字應定位為「木紋職員辦公桌工作位」而非「黑西裝女職員」）。
2. selling_point（視覺賣點，4–14字）：畫面中真正對買家有價值的材質、工藝、結構或場景細節（如「玻璃隔間與長木會議枱」「靜音緩衝趟門五金」「維港夜景香檳祝酒」；忽略路人衣著髮型、冷氣機、水杯等無關雜物）。
3. seed（核心搜尋短詞，2–5個中文字，英文頁2–4詞）：香港買家在搜尋引擎找這類產品圖片時會打的最核心短詞（去品牌名；同批相近圖片共用同一 seed，整批最多 3 個不同 seed）。
4. 只輸出單一壓縮 JSON：
{"items":[{"image_key":"","entity":"","selling_point":"","seed":"","decorative":false}]}
```

#### Prompt V5-2：對標同行 ALT + 融合「其他人也在搜」生成最終優化 ALT
```text
你是頂尖香港 SEO 圖片優化專家（GrokBot）。你的目標是寫出「真正能帶來搜尋排名與精準流量的商業優化 ALT」，絕不只是把圖片畫面直譯成文字。

請根據每張圖的：
- 商業主體（entity）與視覺賣點（selling_point）
- 同類圖片「同行網站真實 ALT／標題參考（competitor_alts）」
- 由同類圖聯想出的「買家其他人也在搜關鍵詞池（related_keywords）」
為每張圖寫出最具 SEO 競爭力且自然流暢的建議 ALT。

【反圖片翻譯鐵律（必須嚴格遵守）】：
1. 禁止圖庫式路人與雜物描寫：禁止以人物衣著／性別／髮型（如「黑西裝女職員」「長髮女士」）或無關背景（如「牆上空調」「桌上筆電」）作為主詞；除非人物動作本身就是核心服務（如「師傅上門組裝」「專業侍酒師服務」）。
2. 對標同行命名水準：參考 competitor_alts 的專業行業詞彙與命名結構（但不可抄襲同行品牌名，也不可逐字照抄），將畫面轉化為買家會搜尋的專業產品／空間方案表述。
3. 自然融入 1–2 個高價值優化詞：每張圖必須包含 1 個「核心產品／空間優化主詞」+ 1 個來自 related_keywords 的「高意圖長尾延伸詞」，並扣合該圖真實的 selling_point（材質／規格／工藝／場景），使同頁每張圖切入不同長尾詞、絕不重複。
4. 長度與格式：{{lang_rule}}（繁體中文 22–52 字，硬上限 125 字元）；不可用「圖片／照片／相片／image／photo」開頭；不用逗號堆砌詞串；不含 emoji、引號、句末句號。
5. 只輸出單一壓縮 JSON：
{"items":[{"image_key":"","primary_keyword":"核心優化主詞","picked_keywords":["採用的外部熱搜詞1","熱搜詞2"],"alt":"最終優化建議ALT","short_alt":"<=30字精煉版ALT","alternatives":["不同長尾切入點的備選優化ALT 1","備選 2"],"decorative":false,"confidence":0.92,"rationale":"<=30字：說明對標了哪類同行命名並融入哪個熱搜詞"}]}
```

---

## 三、`altQuality.ts` 與前端展示的配套升級

### 3.1 解除 `altQuality.ts` 對商業 SEO 詞的誤殺
1. **修正 `off_candidate_keyword`（[src/lib/altQuality.ts](file:///d:/Project/MPS/src/lib/altQuality.ts#L306-L334)）**：
   - 當關鍵詞屬於外部採集候選集、模型提煉的 `primary_keyword`、或與本頁標題／H1 共享核心行業詞根時，**不再觸發 `off_candidate_keyword` Hard Block**，避免模型寫出優質行業詞卻被系統鎖死不准批准。
2. **升級 `VISUAL_DETAIL` 商業材質／空間特徵庫（[src/lib/altQuality.ts](file:///d:/Project/MPS/src/lib/altQuality.ts#L90-L91)）**：
   - 加入商業空間與工藝詞（`隔音|靜音|緩衝|趟門|屏風|卡位|工作位|會議|洽談|茶水間|接待處|吧台|展櫃|酒櫃|文件櫃|儲物櫃|吊燈|燈槽|實木|木紋|胡桃木|岩板|大理石|磨砂|落地窗|海景|酒會|晚宴|剪綵|背板|舞台|音響` 等），讓專業商業 ALT 不必硬塞「男／女／手」也能拿滿品質分。

### 3.2 前端一目了然看到「優化詞」與「同行 ALT 靈感」
1. **主表格單列（[AltSuggestionRow.tsx](file:///d:/Project/MPS/src/components/tools-center/alt-pilot/AltSuggestionRow.tsx)）**：
   - 在建議 ALT 輸入框下方，清楚顯示兩類標籤：
     - 🎯 **主優化詞**（深青色標籤，顯示 `primary_keyword`）
     - 🔍 **同類圖熱搜詞**（顯示 `picked_keywords` 與外部採集到的買家熱搜詞，點擊未採用詞可一鍵切換切入點）
2. **詳情抽屜（[AltDetailDrawer.tsx](file:///d:/Project/MPS/src/components/tools-center/alt-pilot/AltDetailDrawer.tsx)）**：
   - 新增 **「同類圖片 · 同行 ALT 參考範本」** 折疊／卡片區塊（展示本次從外部抓到的 3–5 條真實同行 `<img alt>`／圖片標題），讓使用者親眼驗證「別人怎麼寫、我們怎麼寫得比別人更優化」！

---

## 四、系統變更檔案清單

| 層級 | 檔案完整路徑 | 變更重點 |
|---|---|---|
| 競品 ALT 與熱搜採集引擎 | `d:\Project\MPS\supabase\functions\alt-pilot\googleRelatedSearch.ts` | 新增 Bing Images（`mkt=zh-HK`）同類圖真實標題/ALT (`m.t`) 與分類 Chips 解析、同行公開頁 `<img alt>` 輕量抽樣、商業修飾詞 Suggest 矩陣、以及 `filterCommercialSeoTerms` 垃圾詞黑名單與商業加權排序 |
| 連網搜尋修復 | `d:\Project\MPS\supabase\functions\alt-pilot\providers.ts` | 將 `searchViaXaiResponsesOnce` 逾時由 `8_000ms` 修為 `22_000ms`，並支援一次批次查詢同批全部 1–3 個種子詞的同行命名與相關搜尋詞 |
| SEO 閉環編排 | `d:\Project\MPS\supabase\functions\alt-pilot\grokbotSeo.ts` | 升級為 v5.0 四步閉環：商業視覺定位 → 競品 ALT + 商業熱搜採集（含 14 天快取結構升級，同時快取 `competitor_alts` 與淨化後 `related_keywords`）→ 反圖片翻譯合成 |
| Prompt 與商業詞過濾 | `d:\Project\MPS\src\lib\altPrompt.ts`、`d:\Project\MPS\src\lib\altTypes.ts` | 實作 Prompt V5-1 / V5-2、`filterCommercialSeoTerms`（前後端共用可測）、`competitor_alts` 與 `primary_keyword` 欄位支援 |
| 品質規則鬆綁與升級 | `d:\Project\MPS\src\lib\altQuality.ts` | 修正 `off_candidate_keyword` 誤殺優質商業詞的問題；擴充商業材質／空間／工藝特徵詞庫 |
| 前端展示升級 | `d:\Project\MPS\src\components\tools-center\alt-pilot\AltSuggestionRow.tsx`、`AltDetailDrawer.tsx` | 主表格直接展示「🎯 主優化詞 + 🔍 同類圖熱搜詞」；詳情抽屜新增展示「同類圖片 · 同行真實 ALT 參考」 |
| 自動化與實戰回歸測試 | `d:\Project\MPS\scripts\run-alt-grokbot-test.ts` | 新增：垃圾詞過濾測試（剔除 `dcard/ptt/缺點/英文/風水`）、Bing 同類圖 `iusc` ALT 解析與同行 `<img alt>` 抽取測試、反圖片翻譯品質規則測試 |
