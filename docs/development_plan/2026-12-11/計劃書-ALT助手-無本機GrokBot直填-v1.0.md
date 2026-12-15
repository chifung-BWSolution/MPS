# 計劃書：ALT 助手「本機不開 GrokBot，批准即雲端直填」v1.0

- **日期**：2026-12-11
- **範圍**：工具中心 → ALT 助手 → 批准後自動填入
- **核心要求**：本機完全不開 Grok Bot，也不依賴本機開機；在 MPS 按「批准」後，由雲端直接寫入網站 ALT
- **結論先講**：以目前的 Grok Bot webhook + 雲端電腦架構，**做不到穩定保證**；要達到要求，必須把執行改成 **server-side direct API**（Shopify Admin API／Framer OAuth MCP）或 **24/7 worker**

---

## 一、為什麼現在的架構做不到

### 1.1 現況流程

```
MPS 按批准
  → Supabase Edge Function `grokbot_fill`
  → POST Grok Bot webhook
  → Grok Bot 雲端電腦排隊
  → 雲端電腦甦醒後用瀏覽器操作後台
  → callback 回寫 task
```

### 1.2 實測結果

- task `cdf6baba-4a85-4de5-96c2-427b17adcea9`：
  - webhook `200`
  - `status = running`
  - `claimed_at = 空`
  - `progress = 0/1`
  - 即使本機 Grok Bot 開著、Shopify 已登入，5 分鐘後仍未 claim
- 70 個 `alt_probe` 大量卡住；Bot 回報因系統限制被中途停止
- 本機 Grok Bot 是實際喚醒雲端電腦的手段；關掉後佇列不會自動穩定執行

### 1.3 結論

> **webhook 只保證「排隊」，不保證「執行」。**
> 本機不開 Grok Bot 時，無法承諾按批准就會填入。

---

## 二、目標與非目標

### 2.1 目標

1. 本機不開 Grok Bot、不開 Chrome，按批准後由雲端直接寫入 ALT。
2. 單張、全選批量、逐個勾選三種操作同一條 direct API 路徑。
3. 每張圖有明確結果：`succeeded / conflict / failed`。
4. 失敗有原因（401／403／找不到圖／branch 未合併／rate limit）。
5. 不需要喚醒任何桌面 app 或雲端電腦。

### 2.2 非目標

- 不保證 101 站全部可填；無 CMS／死站仍然不能填。
- 不在本計劃處理 Readdy API 的完整實作（先列為 worker fallback）。
- 不改變 ALT 生成（GrokBot 生成仍可保留）。

---

## 三、方案比較

| 方案 | 本機不開 app | 穩定執行 | 成本 | 建議 |
|---|---|---|---|---|
| A. 現有 Grok Bot webhook + 雲端電腦 | ❌ 不保證 | ❌ 會休眠／排隊 | 低 | 只作 fallback |
| B. Grok Bot 雲端電腦 always-on | ⚠️ 取決於 vendor 方案 | ⚠️ 未證實 | 中 | 不建議 |
| C. **Server-side direct API** | ✅ | ✅ | 中（一次性 OAuth） | **建議** |
| D. 24/7 VPS browser worker | ✅ | ✅ | 中高（維運） | API 不可用時的 fallback |

**建議：C 為主，D 為 Readdy 等無 API 平台的 fallback，A 只作最後備援。**

---

## 四、Direct API 架構

```mermaid
sequenceDiagram
    participant U as 用戶
    participant UI as ALT 助手
    participant EF as Edge Function alt-pilot
    participant DB as Supabase
    participant SH as Shopify Admin API
    participant FR as Framer OAuth MCP

    U->>UI: 按批准（單張／批量）
    UI->>EF: grokbot_fill(ids, publish)
    EF->>DB: 讀 site_target／credential／suggestion
    alt Shopify 有 token
        EF->>SH: GraphQL 更新 ALT
        SH-->>EF: 每張結果
    else Framer 有 OAuth
        EF->>FR: open project → set alt → publish
        FR-->>EF: 每張結果
    end
    EF->>DB: 更新 alt_suggestions.sync_status
    EF-->>UI: succeeded / partial / failed
    UI-->>U: 即時結果（不需要 task queue）
```

### 4.1 路由優先級

```
Shopify 有 credential → Shopify Admin API
Framer 有 OAuth + project id → Framer MCP
Readdy 有 API → Readdy API
以上失敗 → 可選 fallback：Grok Bot queue（標示「已排隊」）
無 CMS／死站 → 直接禁用批准
```

### 4.2 Shopify

- 使用 `shopify-oauth` 取得每店 Admin API token，存 `content_site_credentials`；
- 用現有 `_shared/contentAdapters/shopifyAlt.ts` 與 `syncService.ts` 的 ALT 寫入邏輯；
- 資源類型：
  - `article` → `articleUpdate`
  - `page` → `pageUpdate`
  - `file` → `fileUpdate`
- 寫入前核對 `before_alt`；不一致 → `conflict`，不覆蓋；
- Shopify 儲存即生效，不需要額外 publish；
- Rate limit：批量時逐張／小批次，遇到 429 指數退避。

**前置缺口**：

- production 目前只有 **1 個 `shopify_admin` credential**；
- secrets 未見 `SHOPIFY_CLIENT_ID/SECRET`；
- 47 間店需要一次性 OAuth 授權。

### 4.3 Framer

- 使用現有 Framer OAuth connection（access + refresh）；
- 用 `_shared/framer-mcp.ts` / `framer-exec.ts` / `framer-mcp-sync`：
  - refresh token；
  - `open_project`；
  - 找 image node；
  - 更新 ALT；
  - `publish:true` 時按 Publish。
- 專案 id 來自 `alt_site_targets.framer_project_id`（25 站已配對）；
- **active branch 未合併**：preflight 檢查；未合併 → 回 `framer_branch_conflict`，不強行寫入。

### 4.4 Readdy

- 6 站；目前只有公開 `project-id`，無確認 API；
- 先實作 **24/7 worker**（VPS + Playwright/Chrome persistent session）作 fallback；
- 或確認 Readdy 是否有官方 API 後再接。

---

## 五、實作階段

### Phase 0：前置盤點（0.5 天）

- [ ] 確認 Shopify app credentials（`SHOPIFY_CLIENT_ID/SECRET`）是否可用
- [ ] 盤點 47 間 Shopify 店，準備一次性 OAuth 清單
- [ ] 確認 Framer OAuth refresh 可用、25 個 project id 正確
- [ ] 確認 Readdy 6 站有無 API
- [ ] 建立站點能力表：`shopify_api` / `framer_mcp` / `readdy_worker` / `no_cms` / `dead`

### Phase 1：Shopify direct canary（1–2 天）

- [ ] 用現有 1 個 `shopify_admin` credential
- [ ] Edge Function 新增 `shopify_direct` 分支
- [ ] 選 1 張圖，Admin API 寫入 ALT
- [ ] 公開頁驗證
- [ ] 失敗回傳 401／403／429／conflict
- [ ] 成功後才批量 OAuth 其餘 46 店

### Phase 2：Framer direct canary（1 天）

- [ ] 用現有 OAuth connection；refresh token
- [ ] 選 1 個 project，寫 1 張圖 ALT
- [ ] `publish:true` 驗證公開頁
- [ ] 處理 active branch／session limit
- [ ] 成功後擴到 25 個 project

### Phase 3：路由與 UI（1 天）

- [ ] `executeGrokbotFill` 先試 direct API，再 fallback queue
- [ ] 站點卡片顯示：
  - `API 已連接`
  - `需要 OAuth`
  - `Framer branch 未合併`
  - `無 CMS`
- [ ] 批准按鈕 disabled 條件：無 credential／無 CMS／死站
- [ ] 每張圖即時結果；不再依賴 task poll

### Phase 4：批量與失敗演練（1 天）

- [ ] 全選批量（Shopify 多店、Framer 多 project）
- [ ] 401／403／429／conflict／branch 五種失敗
- [ ] 部分成功（partial）與重試
- [ ] 本機 Grok Bot **完全關閉** 下測試

### Phase 5：Readdy／24/7 worker（1–3 天，視 API）

- [ ] 確認 Readdy API；無 API 則建 VPS worker
- [ ] worker 用 persistent session，不依賴本機
- [ ] 任務 queue 只作 fallback

---

## 六、資料與憑證

| 平台 | 憑證 | 現況 | 需要 |
|---|---|---|---|
| Shopify | OAuth token（`content_site_credentials.kind='shopify_admin'`） | **1 個** | 47 店逐店 OAuth |
| Shopify app | `SHOPIFY_CLIENT_ID/SECRET` | production secrets 未見 | 先配置 |
| Framer | `framer_oauth_connections` access/refresh | 1 個 connection | refresh 測試 |
| Readdy | project id（公開 HTML） | 6 個 | API 或 worker session |

所有 token 只存 server-side；不進前端、不進 log。

---

## 七、測試計劃

### 7.1 單元／契約

- Shopify mutation payload 正確；
- `before_alt` 不一致 → conflict，不呼叫 update；
- 401／429 → 回傳可讀錯誤；
- Framer branch 未合併 → 不寫入；
- 批量部分成功 → partial。

### 7.2 Canary

| 測試 | 條件 | 成功標準 |
|---|---|---|
| Shopify 1 店 | **本機 Grok Bot 關閉** | 批准 → 公開頁 ALT 改變，無 task queue |
| Framer 1 project | 本機關閉 | 批准 → 公開頁 ALT 改變 |
| 全選批量 | 3 Shopify + 2 Framer | 每張結果正確，partial 可重試 |
| 失敗 | 錯誤 token／rate limit／branch | 頁面顯示原因，不假成功 |

### 7.3 回歸

- `node scripts/run-alt-grokbot-test.ts`
- `tsc --noEmit`（ALT 檔案零錯）
- 既有 ALT 生成不受影響

---

## 八、上線與回滾

### 上線順序

1. Shopify app credentials；
2. 1 店 OAuth + direct canary；
3. Framer direct canary；
4. Edge Function 路由 + UI；
5. 批量 OAuth；
6. 全量 canary。

### 回滾

- Edge Function 回上一個 version；
- feature flag `ALT_DIRECT_FILL_ENABLED=false` 可即時切回 Grok queue；
- 不刪除既有 Grok Bot fallback。

---

## 九、風險

| 風險 | 影響 | 對策 |
|---|---|---|
| Shopify app credentials 未配置 | 47 店不能 direct | 先配置；未配置前只能 Grok queue |
| 47 店 OAuth 需人手 | onboarding 慢 | 分批，先 1 店 canary |
| Framer token 過期／session limit | 無法寫入 | refresh + preflight + 錯誤回報 |
| Framer active branch | publish 失敗 | preflight 檢查，要求先合併 |
| Readdy 無 API | 6 站不能 direct | 24/7 worker |
| 無 CMS／死站 21 個 | 永遠不能填 | 從批准清單排除 |

---

## 十、工作量估算

| 階段 | 估時 |
|---|---:|
| Phase 0 盤點 | 0.5 天 |
| Shopify direct canary | 1–2 天 |
| Framer direct canary | 1 天 |
| 路由 + UI | 1 天 |
| 批量 + 失敗演練 | 1 天 |
| Readdy / worker | 1–3 天 |
| **合計** | **約 5.5–8.5 天** |

---

## 十一、驗收標準

- [ ] 本機 Grok Bot **完全關閉**，按批准仍能寫入 Shopify
- [ ] 本機 Grok Bot 完全關閉，按批准仍能寫入 Framer
- [ ] 單張、全選批量、逐個勾選三條路徑都走 direct API
- [ ] 每張圖有 `succeeded / conflict / failed` 與原因
- [ ] 失敗不會卡 `running`
- [ ] 無 CMS／死站批准按鈕 disabled
- [ ] 不需要 task queue 即可完成
- [ ] Grok Bot queue 只作 fallback，可 feature flag 關閉

---

## 十二、結論

- **現有 Grok Bot webhook：不能承諾「本機不開 app 都穩定填入」。**
- **要達到你的要求，必須做 server-side direct API。**
- 先做 **Shopify 1 店 + Framer 1 project** 兩個 canary；兩個都通過，才可講「本機不開 Grok Bot，按批准即填」。
- 47 間 Shopify 的 OAuth 與 Readdy worker 是主要前置工作。
