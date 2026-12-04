# Session · Beauty100 風格重新蒸餾（執行規格）

> 修訂：2026-12-04。規格來源是 `.claude/skills/site-style-distill/SKILL.md`。
> 本文件只規定以後**獲使用者明確授權**時怎麼做。撰寫這版時沒有蒸餾 Beauty100、沒有寫入資料庫、沒有部署、沒有推送。
> 不要把單元測試全綠、青色狀態列或一次 SQL 寫入稱為深度蒸餾完成。

## 1. 為什麼要重做

- Beauty100 的 `content_sites.seo_defaults` 仍是建站快照。全域預設已是 1600–3000（`src/lib/contentFormat.ts`），站點列不會自動跟上，必須在蒸餾寫回時一併更新。
- 寫作風格放在 `content_sites.editorial_profile.style`。Beauty100 尚未蒸餾，style 仍空。
- 舊執行單把 12 篇一起量完再挑 holdout，並用「1 封面＋3–5 內文圖」當配圖驗收。那兩件事都不符合現行 skill。

## 2. 授權與產物

| 項目 | 規則 |
|---|---|
| 工作目錄 | `backups/style-distill/beauty100-<日期>/`。`backups/` 已 gitignore。正文、評卷、金鑰不得進會 commit 的文件 |
| 標準語料 | 12 篇完整、已發佈、非列表頁的站內長文。先封存，再切成 **8 train＋4 holdout** |
| 量化 | 只引用 train 的 `report.json`。不得自估字數、圖片數或位置 |
| 質化 | 通讀 8 篇 train 全文。`samples.md` 只是索引 |
| 寫入 | 只有結構檢查與標準盲測通過後的 Phase E。`SUPABASE_ACCESS_TOKEN` 只在那時使用。沒有 token 就交出 `apply.sql`，不另找寫入管道 |
| 不做 | 不 push、不部署、不跑 migration，除非使用者另一次明確授權 |

Beauty100 的 anon key 只從公開前端取得，並驗證 payload 的 `role` 為 `anon`。實際 key、MPS access token、站方管理憑證都不得寫進本文件、skill、log 或 commit。三者不可混用。

目錄必須齊：

```text
backups/style-distill/beauty100-<日期>/
  prior.md
  articles.candidates.json
  articles.train.json
  articles.holdout.json
  manifest.json
  report.json
  samples.md
  suggested-profile.json
  evidence.md
  validation/tasks.json
  validation/pairs/
  validation/blind-key.json
  validation/report.md
  pre-write.json
  apply.sql
  rollback.sql
```

## 3. Phase 0 · 定位與先驗

先唯一定位，多筆結果就停下來問人：

```sql
SELECT s.website_profile_id, w.website_name, w.domain_url, s.adapter,
       s.editorial_profile, s.seo_defaults
FROM public.content_sites s
JOIN public.webandsystem_list w ON w.id = s.website_profile_id
WHERE w.domain_url ILIKE '%beauty100%';
```

把查到的完整 `editorial_profile` 與 `seo_defaults` 原樣存成 `pre-write.json`。不要只抄兩個字數欄。

在讀任何文章之前寫 `prior.md`：五個這類網站的通用寫作特徵、三個可能辨識 Beauty100 的方向、目前不確定的事。不了解就寫「幾乎無站點先驗」，不要補作品牌知識。

## 4. Phase A · 發現、清理、封存

先找到文章 URL（列表、分類、sitemap、公開 REST 或站內連結），再決定抓法。不得在沒有 URL 清單時寫「逐頁抓 12 篇」。

Beauty100 文章頁的 `<title>`／canonical 可能是分類預設值，不要用 HTML meta 當標題。`blog_articles` 的 anon 只能讀 `status='active'`。

1. 收集候選，依 canonical URL 去重，再依內容 hash 去掉轉載與近重複。排除導覽、頁尾、法律頁、列表頁與大量共用文案。
2. 每篇先確認正文非空、結構可解析、不是 JS 空殼。原始 Markdown 要先轉成標題、段落與圖片 HTML，再餵腳本。沒有圖片 URL 或位置時，不得宣稱已量測圖片密度。
3. **在任何量化與風格摘記之前切分。** 以 canonical URL 的 SHA-256 由小到大排序，前 4 篇是 holdout，其餘 8 篇是 train。文類明顯不均時先分層，再在各層用同一規則。把規則、順序與分層寫進 `manifest.json`。
4. holdout 只做可用性檢查。無效時按預先寫下的替補規則處理並記錄，不得看結果換組。
5. 封存後，蒸餾者不得閱讀 holdout 的正文、URL 或引文，直到 profile 凍結。

`--beauty100` 只可當快速草稿。標準流程必須先有完整 candidates，切分後對 **train 檔** 走 `--input`。不得把 12 篇全部量完，再宣稱其中 4 篇是 holdout。

腳本 `--limit` 的技術上限是 30。本流程的標準候選是 12 篇，兩件事不要寫成同一句。

不足 8＋4 時只能標 `provisional` 或 `inconclusive`。train 少於 6 是樣本不足；holdout 少於 4 不能宣稱完成標準盲測。這種草稿不能當正式驗收，也不得在未說明限制、未取得同意時寫回正式站。

## 5. Phase B · 只量測 train

```bash
node scripts/site-style-distill.mjs \
  --input backups/style-distill/beauty100-<日期>/articles.train.json \
  --out backups/style-distill/beauty100-<日期>
```

`report.json.articles_analyzed` 必須等於 manifest 的可用 train 數。標準情況是 8。holdout、被排除與正文不足的文章都不計入。

`source.articlesAnalyzed` 只填這個 train 數。`source.sampleUrls` 只列 train URL。

## 6. Phase C · 證據與凍結

通讀 8 篇 train 全文，在 `evidence.md` 為每條候選規則記下：規則 ID、可執行寫法、train 文章 ID 與短引文或 `report.json` 路徑、支持篇數與反例、適用範圍、信心、採納或拒絕，以及它是推翻、加深、新增還是證實先驗。

至少兩篇獨立 train 支持，才可升為全站強規則。單篇只可當候選或限定情境。沒看到某種寫法，不等於本站禁止。

填現行 schema，不新增欄位。六個內容 key 必須在：`source / length / structure / voice / images / styleCard`。不得留下 `【Agent 填寫】`。

篇幅硬下限：

```text
length.targetMinChars = max(1600, 骨架建議值)
length.targetMaxChars = max(3000, 骨架建議值)
```

骨架若建議更低，必須覆寫，不能照收。除非使用者明確要求還原站點實測長度。

`images.perArticleMin/Max` 維持 4–6。`charsPerImage` 只引用有圖片位置的實測；沒有圖片資料就不得宣稱已量測密度。`coverStyle`／`inlineStyle` 必須看過代表圖；沒有圖像證據就留空並在 evidence 申報。

凍結 `suggested-profile.json`，把 SHA-256 寫進 manifest。之後才可解封 holdout。若依 holdout 改規則，該批變成 development data，下一輪必須用新的 holdout。

## 7. Phase D · 寫回前驗證

### D.1 結構與洩漏

- 六個 key 齊全，沒有佔位文字。
- `articlesAnalyzed` 等於 train 的 `report.json.articles_analyzed`。
- `sampleUrls`、證據、短引文、examples 都不含 holdout。
- 篇幅不低于 1600／3000，且 max ≥ min。
- 候選 SHA-256 與 manifest 凍結值一致。

parser 與 selftest 只能輔助。舊測試全綠不等於這份 candidate 或圖片契約已在線上生效。

### D.2 盲測

用 4 篇 holdout 做中性任務卡（`validation/tasks.json`）。任務卡可有相同主題、讀者、事實包與字數，不得附 holdout 正文或風格示例。

每篇一對答卷：baseline 不讀 profile；candidate 只多讀凍結 profile。同模型、同題、同事實包、同字數、同解碼參數。答卷隨機標成 X／Y，對照表只放 `blind-key.json`。

評分者用新上下文，只看 holdout 原文、盲名答卷與事先寫下的評分規準。不得讀 profile、研究底稿或 blind key。

通過門檻：**至少 3／4 明確偏好 candidate，平手不算贏，且沒有任何事實邊界退步。** 沒有獨立上下文就標「未獨立驗證」，不能寫成盲評通過。風格增量不通過，就不進入正式寫回。

### D.3 圖片與政策分軌

以下各自記錄 `PASS / FAIL / BLOCKED / NOT RUN`，不得用一個「成功」帶過：

- 內文 near／mid 與包含後文的完整 global
- 封面全文主題（開頭沒有額外優先權）
- 失錨可被看見，且不退回文章開頭
- `coverStyle`／`inlineStyle` 有進入 composer
- 非預設 `charsPerImage`（或同等可區分的政策）確實改變規劃。只看到「1 封面＋3–5 內文圖」不能證明站點政策生效，因為全域預設也可能產生同樣張數

程式側的對抗測試在 `scripts/content-selftest.mjs`。那些測試通過，只代表目前原始碼的契約；未部署的函式仍是 `NOT RUN`。

## 8. Phase E · 通過後才寫回

寫回前重新讀取完整 `editorial_profile` 與 `seo_defaults`。若與 Phase 0 不同，先核對並更新 `pre-write.json`。

`apply.sql` 用 `jsonb_set` 只寫 `editorial_profile.style`，用 `||` 只覆蓋 `wordCountMin` 與 `wordCountMax`。`WHERE` 只能是已核對的 `website_profile_id`。style JSON 單行，單引號寫成 `''`。

```bash
node scripts/content-run-sql.mjs backups/style-distill/beauty100-<日期>/apply.sql --dry-run
node scripts/content-run-sql.mjs backups/style-distill/beauty100-<日期>/apply.sql
```

`--dry-run` 只印 SQL 前 1200 字，不是語法或影響列數驗證。執行前要審過完整 SQL。沒有 token 就交付 SQL 路徑，不改走別的寫入方式。

`rollback.sql` 必須從 `pre-write.json` 還原**完整**舊 `editorial_profile` 與 `seo_defaults`。不得寫成 `editorial_profile - 'style'`，也不得寫死 800／1500。

## 9. Phase F · 分軌驗收

讀回後核對六個 key、train 數、URL 與篇幅，不是只看欄位有值。

| 軌道 | 必要證據 | 目前 |
|---|---|---|
| DB | 讀回值與凍結 candidate 一致 | NOT RUN。本輪未寫庫 |
| 前端 | 青色列出現。它只是輔助訊號 | NOT RUN |
| 寫文注入 | 實際 prompt 含這份風格，未蒸餾站不出現該區塊 | 原始碼有注入；Beauty100 線上稿 NOT RUN |
| 部署 | 線上函式版本含配圖政策與圖片契約 | NOT RUN。未部署前，線上仍可能是舊查詢與舊封面行為 |
| 站點配圖政策 | 非預設 `charsPerImage` 改變規劃，且查詢失敗會顯式失敗 | 原始碼已改查 `website_profile_id` 並檢查 error；線上 NOT RUN |
| 圖片 Prompt | near／mid、含後文的 global、封面全文、失錨、視覺風格 | 原始碼與 `content-selftest.mjs` 有契約測試；線上生成 NOT RUN |
| 不破壞 | 淺分析「重新分析」後 style 與蒸餾要求仍在 | 原始碼用 `editorialProfileAfterShallowAnalysis` 保留；線上 NOT RUN |
| 盲測 | 3／4 且無事實退步 | NOT RUN |

社媒熱點長文本體另有自己的篇幅與 prompt。未核對前，不要把它算進「已覆蓋站點風格」。

## 10. 新增站點與淺分析

`analyze_site` 和站點詳情的「重新分析」只更新文章方向與領域。它們不是深度蒸餾。

新接入的站會在 `editorial_profile.styleDistillRequest` 記下 `pending`。站點詳情在沒有 style 時顯示琥珀色「深度蒸餾待執行」，並可用「要求深度蒸餾」補記。這個動作不讀文章、不寫 style。青色「已寫入蒸餾風格」只表示 style 物件在資料裡。

## 11. 已知限制

- 單元測試不代替 Beauty100 的語料、盲測、寫回或部署。
- 配圖模型仍可能不遵守指示。契約測試檢查的是送進模型的上下文與指示，不是某一次線上出圖。
- 若 holdout 盲測未達 3／4，停在 `validation/report.md`，不要寫回。
