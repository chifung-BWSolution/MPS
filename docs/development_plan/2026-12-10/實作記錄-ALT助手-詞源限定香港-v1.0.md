# 實作記錄：ALT 助手 GrokBot 詞源限定香港 v1.0

- **日期**：2026-12-10
- **起因**：使用者反映 GrokBot 產出的 ALT 似「抓了國際上的詞」，要求若屬實就限定抓香港地區。

---

## 1. 先查清楚：地區參數本來已是香港

| 通道 | 參數 | 位置 |
| --- | --- | --- |
| Google 網頁／圖片（Browserless） | `google.com.hk` + `gl=hk` + `hl=zh-HK` | `googleRelatedSearch.ts` `collectRealGoogleRelatedKeywords()` |
| Google Suggest | `gl=HK` | `googleSuggestUrl()` |
| Serper | `gl=hk` | `fetchSerperTerms()` |
| Bing Suggest | `mkt=zh-HK` | `fetchBingSuggestTerms()` |
| Bing 圖片 | `mkt=zh-HK` | `bingImagesSearchUrl()` |

**實測（2026-12-10）**：`suggestqueries.google.com` 對 `corporate lobby interior` 用 `hl=en&gl=HK` 與 `hl=en&gl=US` 回傳**完全相同的 10 條建議**；`timber slat wall` 更回傳 `timber slat wall bunnings`（澳洲零售商）。
→ 英文查詢本身沒有「香港版」語料，所以單加 `gl=hk` 不會改變結果。

真正的成因有兩個：

1. 那批頁面是英文頁（`page.lang = en`），整條流程的 seed、Suggest、Bing、ALT 語言都跟著英文走；而且英文 seed 仍被套上中文修飾詞（`訂造…`／`…設計`／`… 香港`），產生中英混合查詢。
2. 結果層沒有鎖網域：Bing 圖片的 `mkt` 不限制來源站，同行頁抽樣對任何網域都抓；Grok 網搜備援（`/v1/responses` + `web_search`）亦無 location 參數，只有 prompt 寫「香港同行」。

## 2. 本次改動（方案 A：詞源鎖香港網域）

### 2.1 `supabase/functions/alt-pilot/googleRelatedSearch.ts`

- 新增 `bingImagesSearchUrl()`：Bing 圖片加 `cc=HK`（`mkt` 只影響介面語言，`cc` 才真正限制國家）。
- 新增 `googleSuggestUrl()`：香港站 Suggest 由 `hl=zh-TW` 改為 `hl=zh-HK`（原本會混入台灣用語）。
- 新增 `mentionsHongKong()` 與網域白名單：
  - `.hk`（含 `.com.hk`、`.org.hk`）直接收；
  - 其他 ccTLD（uk／au／us／ca／jp／cn／tw／sg…）直接跳過，不發請求；
  - gTLD 需頁面內容有「香港／Hong Kong」或 `lang`／`hreflang` 為 `zh-HK`／`en-HK` 才收。
- `sampleCompetitorPageAlts()` 套用上述過濾，並在抓取後再以內容覆核一次。

### 2.2 `supabase/functions/alt-pilot/providers.ts`

- `webSearchPrompt()` 改為硬性限制：只准 `.hk` 或明確以香港市場為主的公司網站；不得引用英／美／澳／加／內地／台灣網站與外國零售商（Bunnings、IKEA 全球站、Houzz）用語。

### 2.3 `src/lib/altPrompt.ts`

- `buildCommercialSuggestQueries()` 分語言處理：
  - 拉丁 seed：只查 `seed` 與 `seed + " Hong Kong"`，不再套中文修飾詞（修掉中英混合查詢）。
  - 中文 seed：原行為不變（`香港`／`訂造`／`設計` 等行業修飾詞）。

### 2.4 測試

`scripts/run-alt-grokbot-test.ts` 新增：

- 英文 seed 產出 `office fit out Hong Kong`，且不含「訂造／設計／香港」；
- `googleSuggestUrl()` 中文為 `hl=zh-HK`、英文為 `hl=en`；
- `bingImagesSearchUrl()` 含 `cc=HK`；
- `mentionsHongKong()` 對 `lang="zh-HK"` 與普通英文頁的分辨；
- 同行頁抽樣：`.co.uk` 不發請求、無香港字樣的 gTLD 被丟棄、`.com.hk` 保留。

## 3. 明確不改的部分

- 英文頁仍然輸出英文 ALT（依 `page.lang`），不改回繁中；否則會觸發 `language_mismatch` 硬規則。
- Serper 的 `hl` 維持 `zh-tw`（Serper 未支援 `zh-hk`），只保留 `gl=hk`。

## 4. 已知代價

英文頁的詞池會明顯變薄：實測 `corporate lobby interior Hong Kong`、`timber slat wall Hong Kong` 在 Google Suggest 都是空陣列，英文頁只能靠 `.hk` 同行網站與 HK 限定的 Grok 網搜補詞。
因此上線後應觀察 `alt_keyword_research_cache` 的新寫入量與 `externalSeo.relatedKeywords` 長度；若某些英文頁長期 0 詞，屬預期行為（寧缺勿濫），不是抓取失敗。

## 5. 驗證

```powershell
node scripts/run-alt-grokbot-test.ts
node scripts/run-alt-pilot-contract-test.ts
node scripts/run-alt-fill-target-test.ts
node scripts/typecheck-alt-edge.mjs
```

全部通過（2026-12-10）。
