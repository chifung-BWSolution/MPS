# 計劃書：ALT 助手「批准後排隊 → 執行 → 失敗反饋」可靠化 v1.0

- **日期**：2026-12-10
- **範圍**：工具中心 → ALT 助手 → 批准後 Grok Bot 自動填入
- **目標**：每次按「批准」都可靠地建立持久化任務；任務排隊後由 worker 執行；無論成功、部分成功、失敗、超時，頁面都要有明確反饋
- **非目標**：本文不處理「完全不需要 worker」的 direct API 改造；Grok Bot 仍是 worker，但排隊與反饋不再依賴 webhook 的即時 200

---

## 一、問題定義

### 1.1 現況

按「批准」後：

1. `AltPilotPage.runGrokbotFillIds()` 呼叫 Edge Function `grokbot_fill`；
2. `dispatchCloudGrokBot()` 先 POST webhook，**之後才 insert `alt_grokbot_tasks`**；
3. webhook 回 `HTTP 200` 後，task 被寫成 `running`；
4. 頁面 `pollGrokbotFillTask()` 每 3 秒 poll 一次，但 **90 秒後就停止**；
5. 之後沒有任何 callback、watchdog 或狀態更新，task 永遠停在 `running`。

### 1.2 根因

| # | 根因 | 影響 |
|---|---|---|
| R1 | webhook 的 `200` 只代表「已排入 Grok Bot」，不代表已執行 | 頁面會誤以為任務已開始，但實際可能仍在隊列 |
| R2 | task 在 webhook 之後才建立，`task_id` 沒有傳給 routine | routine 無法回報結果到正確任務 |
| R3 | 沒有 callback action | task 與 `alt_suggestions.sync_status` 永遠不會完成 |
| R4 | 沒有 watchdog | worker 休眠／離線時，task 永遠 `running` |
| R5 | 前端 poll 只有 90 秒 | 用戶看不到後續失敗／超時 |
| R6 | 沒有「已排隊／已派發／執行中」的區分 | 用戶無法知道任務卡在哪一步 |

### 1.3 實際觀察

- 70 個 `alt_probe` webhook 全部回 `HTTP 200`，但 7 分鐘後 callback 仍是 0 筆；
- Grok Bot profile 顯示「Bot的电脑：休眠中」；
- 證明：**webhook 接受 ≠ 執行**。

### 1.4 目前工作區狀態（2026-12-10）

- `src/components/tools-center/alt-pilot/AltPilotPage.tsx`：`publish: false` 已改為 `true`（未提交）；
- `supabase/functions/alt-pilot/grokbotFill.ts`：6 個派發點已改為 `publish: true`（未提交）；
- Edge Function `alt-pilot` 已部署 **version 56**（強制 publish）；
- `alt_probe_results` 表與 `alt-probe-callback` 是唯讀 probe 測試基礎設施，與本計劃的 fill queue 無關；probe 沒有改任何 ALT。

本計劃 Phase 2 會把上述改動整理成正式、可回滾的 commit 範圍，不混入其他人的工作。

---

## 二、目標與驗收

### 2.1 目標

1. **排隊可靠**：每次批准都先在 DB 建立 task，再派發；webhook 失敗也要留下 `failed` task。
2. **狀態可追蹤**：`pending → running → succeeded / partial / failed / cancelled`，並區分「已派發但未接手」。
3. **執行可回報**：worker 完成後 callback 更新 task 與 suggestion。
4. **失敗可見**：worker 離線／超時／HTTP 錯誤／個別圖片失敗，頁面都要顯示原因。
5. **可重試**：失敗項可一鍵重新派發，不重複寫入已成功項。
6. **可維運**：watchdog 自動清理卡死任務；有 logs／metrics。

### 2.2 驗收標準

- [ ] 批准後 1 秒內頁面顯示「已排隊」，並有 `task_id`
- [ ] webhook 回 500／timeout：task 立即 `failed`，頁面顯示 HTTP 錯誤
- [ ] webhook 200 但 worker 10 分鐘未接手：watchdog 標 `failed: worker_timeout`，頁面顯示
- [ ] worker 完成：task `succeeded/partial/failed`，逐張 `sync_status` 更新
- [ ] 同一 callback 重送兩次：不重複寫入（idempotent）
- [ ] 重新整理頁面：仍可看到最近一次 task 狀態
- [ ] 失敗項可重試，成功項不會被重派

---

## 三、方案總覽

```mermaid
sequenceDiagram
    participant U as 用戶
    participant UI as ALT 助手
    participant EF as Edge Function alt-pilot
    participant DB as Supabase
    participant WH as Grok Bot Webhook
    participant BOT as Grok Bot 雲端電腦
    participant CB as callback action

    U->>UI: 按「批准」
    UI->>EF: grokbot_fill(ids, publish)
    EF->>DB: insert task(status=pending)
    EF->>WH: POST webhook {task_id, items...}
    alt webhook 2xx
        EF->>DB: update task(status=running, dispatched_at=now())
        EF-->>UI: {status:"queued", task_id}
    else webhook 失敗
        EF->>DB: update task(status=failed, error=...)
        EF-->>UI: {status:"failed", error}
    end
    UI->>UI: poll task，顯示「已排隊／已派發／執行中」
    BOT->>BOT: 喚醒、開後台、逐張填入
    BOT->>CB: POST {task_id, results[]}
    CB->>DB: update task(status, progress, result)
    CB->>DB: update alt_suggestions.sync_status
    UI->>DB: poll 到 terminal
    UI-->>U: 成功／部分成功／失敗（逐張原因）
```

---

## 四、詳細設計

### 4.1 任務狀態機

| 狀態 | 意義 | 進入條件 |
|---|---|---|
| `pending` | 已建立、未派發 | 批准後 insert |
| `running` | 已派發、等待／正在執行 | webhook 2xx 或 bridge 認領 |
| `succeeded` | 全部圖片成功 | callback 全部 synced |
| `partial` | 部分成功 | callback 有 synced + conflict/failed |
| `failed` | 全部失敗或派發失敗 | webhook 非 2xx、worker timeout、callback 全 failed |
| `cancelled` | 用戶取消 | 手動取消 |

補充欄位（不新增狀態）：

- `dispatched_at`：webhook 成功時間；
- `claimed_at`：worker 真正接手時間（bridge 已有；callback 可帶）；
- `attempts`：派發次數；
- `last_error`：最後錯誤碼；
- `deadline_at`：watchdog 判定超時時間。

UI 文案：

- `pending` → **已排隊，等待 worker**
- `running` + `claimed_at is null` → **已派發，等待 Bot 接手**
- `running` + `claimed_at` → **執行中（done/total）**
- `failed` + `worker_timeout` → **Worker 10 分鐘未接手，已標記失敗**
- `failed` + `dispatch_failed` → **Webhook 派發失敗（HTTP xxx）**

### 4.2 DB migration

新增 migration：`20261210120000_alt_grokbot_task_reliability.sql`

```sql
alter table public.alt_grokbot_tasks
  add column if not exists dispatched_at timestamptz,
  add column if not exists attempts integer not null default 0,
  add column if not exists last_error text,
  add column if not exists deadline_at timestamptz;

create index if not exists alt_grokbot_tasks_watchdog_idx
  on public.alt_grokbot_tasks (status, coalesce(dispatched_at, created_at))
  where kind = 'fill_alt';
```

不改現有 status check，避免影響既有資料。

### 4.3 Edge Function 改動（`supabase/functions/alt-pilot/grokbotFill.ts`）

#### 4.3.1 `dispatchCloudGrokBot`

現在：

```ts
const body = buildGrokBotCloudFillBody({...});
const response = await fetch(webhookUrl, ...);
const accepted = response.status === 200;
// 之後才 insert task
```

改為：

1. 先 insert task（`status='pending'`，`payload=body` 佔位）；
2. 把 `task_id` 加入 webhook body；
3. POST webhook；
4. 2xx：update task `status='running'`, `dispatched_at=now()`, `attempts=attempts+1`, `deadline_at=now()+10min`；
5. 非 2xx／網絡錯誤：update task `status='failed'`, `last_error='dispatch_failed: HTTP xxx'`；
6. 回傳 `{status:'queued'|'failed', task_id, ...}`。

#### 4.3.2 新增 callback action

`action: 'grokbot_task_result'`

```json
{
  "task_id": "uuid",
  "token": "GROK_BOT_FILL_WEBHOOK_TOKEN",
  "results": [
    {
      "suggestion_id": "uuid",
      "image_key": "ik_...",
      "status": "synced|conflict|failed",
      "note": "<=200 chars"
    }
  ]
}
```

規則：

- token 必須等於 `GROK_BOT_FILL_WEBHOOK_TOKEN`（constant-time compare）；
- `task_id` 必須存在且 `kind='fill_alt'`；
- 逐項 upsert 到 `alt_suggestions.sync_status`：
  - `synced` → `synced`
  - `conflict` → `conflict`
  - `failed` → `failed`
- 匯總 task：
  - 全部 synced → `succeeded`
  - 有 synced 且有其他 → `partial`
  - 全部失敗 → `failed`
- 設定 `progress={done,total}`、`result={results}`、`completed_at`、`last_error`（第一個失敗原因）。
- 重複 callback：以 `suggestion_id` 去重，只更新未 terminal 的項目，保持 idempotent。

#### 4.3.3 `getGrokbotTask`

保持現有，新增回傳 `dispatched_at`、`attempts`、`deadline_at`、`last_error`。

### 4.4 Routine 指令更新

ALT Fill routine 的指令要加：

1. 讀取 payload 的 `task_id`；
2. 逐張處理後，用 terminal curl callback：

```bash
curl -s -X POST "https://<project>.supabase.co/functions/v1/alt-pilot" \
  -H "Content-Type: application/json" \
  -d '{"action":"grokbot_task_result","task_id":"<task_id>","token":"<GROK_BOT_FILL_WEBHOOK_TOKEN>","results":[{"suggestion_id":"...","image_key":"...","status":"synced|conflict|failed","note":"..."}]}'
```

3. callback 失敗時，在 chat 明確回報 `callback_failed`，不要靜默成功；
4. `publish=true` 時按平台 Publish；`publish=false` 只儲存。

> Token 不要寫死在 routine 文字；由 webhook body 傳入 `callback_token`，routine 只用本次 payload 的 token。

### 4.5 Watchdog

用 pg_cron + SQL function，每 2 分鐘：

```sql
create or replace function public.alt_grokbot_watchdog()
returns void language sql security definer as $$
  update public.alt_grokbot_tasks
  set status='failed',
      last_error='worker_timeout',
      completed_at=now(),
      updated_at=now()
  where kind='fill_alt'
    and status in ('pending','running')
    and coalesce(dispatched_at, created_at) < now() - interval '10 minutes'
    and (claimed_at is null or claimed_at < now() - interval '30 minutes');
$$;

select cron.schedule('alt-grokbot-watchdog', '*/2 * * * *', 'select public.alt_grokbot_watchdog();');
```

- `pending` 超過 10 分鐘未派發 → `dispatch_timeout`；
- `running` 且 `claimed_at` 為空超過 10 分鐘 → `worker_timeout`；
- `running` 且 `claimed_at` 超過 30 分鐘 → `worker_timeout`。
- watchdog 同時把對應 `alt_suggestions.sync_status` 從 `pending` 改 `failed`（可選，第二階段）。

### 4.6 UI 改動

#### `AltPilotPage.tsx`

- `pollGrokbotFillTask`：
  - 由 90 秒改為 **最長 30 分鐘**；
  - 每 3 秒 poll，terminal 即停；
  - 每次 poll 更新 `grokbotTask`；
  - 失敗／超時 toast 顯示 `last_error`；
  - 頁面重新載入時，載入最近一筆 `fill_alt` task。
- `runGrokbotFillIds`：
  - 收到 `queued` 立即 set task（已存在）；
  - 收到 `failed` 顯示錯誤，不再開 handoff。

#### `AltSyncPanel.tsx`

已有 task 區塊，補：

- 狀態中文 label；
- `dispatched_at` 顯示「已派發時間」；
- `attempts` 顯示重試次數；
- `last_error` 顯示錯誤碼與原因；
- 「重新派發失敗項」只重派 `failed/conflict`，不重派 `synced`；
- 逐張結果列表（已有）。

#### 列上狀態

- `sync_status` 由 callback 更新；
- `pending` 顯示「排隊中」；
- `failed` 顯示失敗原因；
- 成功後顯示「已同步」。

### 4.7 Fallback / worker 策略

- Tier 1：Grok Bot webhook（雲端）；
- Tier 2：若 webhook 失敗或 10 分鐘未接手，且本機 Bridge 在線 → 轉 `chrome_login_bridge`；
- Tier 3：兩者都無 → task `failed: worker_unavailable`，頁面明確顯示「沒有 worker 在線」。
- 不在本文實現 direct API；但架構保留 `grok_bot_cloud`、`chrome_login_bridge` 以外的 route。

---

## 五、測試計劃

### 5.1 單元／契約測試（不連網）

新增到 `scripts/run-alt-grokbot-test.ts` 或新檔：

- webhook 200 → task 先 insert、body 有 `task_id`、update running；
- webhook 500 → task failed、error 含 HTTP；
- webhook timeout → task failed；
- callback 全部 synced → task succeeded、suggestion synced；
- callback 部分 conflict → task partial；
- callback 全 failed → task failed；
- callback 重送 → 不重複更新；
- watchdog：插入 stale pending/running → 執行 SQL → failed。

### 5.2 Canary（production，1 站）

1. 選 1 個 Shopify 站（已有 shopify_admin credential）；
2. 批准 1 張圖；
3. 驗證：
   - 頁面 1 秒內顯示「已排隊」；
   - webhook 2xx 後顯示「已派發」；
   - worker 接手後顯示「執行中」；
   - callback 後顯示「成功」或失敗原因；
   - 公開頁 ALT 正確（Shopify 儲存即生效）。

### 5.3 失敗演練

- 停用 worker／關閉 Grok Bot → 批准 → 10 分鐘後 watchdog 標 `worker_timeout`，頁面顯示；
- 把 webhook URL 改成 500 → 批准 → 即時 `dispatch_failed`；
- callback 回 1 張 failed → 頁面顯示 partial + 原因。

### 5.4 回歸

- `node scripts/run-alt-grokbot-test.ts`
- `npx tsc --noEmit`（ALT 檔案零錯）
- `npm run build`（或 isolated build）
- 既有 `grokbot_task` / `grokbot_status` 不受影響

---

## 六、上線與回滾

### 6.1 上線順序

1. 套 migration（新增欄位／index／watchdog function）；
2. 部署 `alt-pilot` Edge Function；
3. 更新 ALT Fill routine 指令（加 `task_id` + callback）；
4. 部署前端（poll / UI）；
5. 1 站 canary；
6. 分批開放。

### 6.2 回滾

- Edge Function 回上一個 version；
- migration 只新增欄位，不回滾也不影響舊版；
- watchdog 可 `cron.unschedule('alt-grokbot-watchdog')` 停用；
- routine 指令保留舊版備份。

---

## 七、風險與限制

| 風險 | 影響 | 對策 |
|---|---|---|
| Grok Bot 雲端電腦休眠 | 任務排隊但不執行 | watchdog 10 分鐘標失敗；頁面顯示 `worker_timeout`；可重試 |
| 本機 app 關閉 | 同上 | 保持 app 開啟／常開 worker；或轉 direct API |
| Callback token 洩漏 | 偽造結果 | token 只放 Edge env，routine 由 payload 取得；限制 payload 大小；可加 HMAC |
| Framer active branch 未合併 | 寫入／發佈失敗 | Preflight 檢查；失敗回 `framer_branch_conflict`，頁面提示合併 |
| 重複 callback | 重複寫入 | 以 `suggestion_id` 去重、terminal 不再更新 |
| 47 Shopify 只有 1 credential | 大部分站不能直填 | 本文用 Grok Bot；direct API 另案 |

---

## 八、工作量估算

| 項目 | 估時 |
|---|---:|
| Migration + watchdog | 0.5 天 |
| Edge Function（task 先行、callback、idempotency） | 1 天 |
| Routine 指令更新 + canary | 0.5 天 |
| UI（poll、狀態、錯誤、重試） | 1 天 |
| 測試（unit + failure drills） | 0.5 天 |
| **合計** | **約 3.5 天** |

---

## 九、驗收清單

- [ ] 每次批准都有 `task_id`，task 先於 webhook 建立
- [ ] webhook 失敗即時 `failed`，頁面顯示 HTTP 錯誤
- [ ] worker 10 分鐘未接手 → `worker_timeout`
- [ ] callback 更新 task 與逐張 `sync_status`
- [ ] 重複 callback 不重複寫入
- [ ] 頁面 poll 到 terminal，重新整理仍可看到最近 task
- [ ] 失敗項可重試，成功項不重派
- [ ] 1 站 canary 成功，公開頁 ALT 正確
- [ ] 停 worker 演練：頁面顯示失敗，不再永遠 running
- [ ] 無 CMS／死站不進入排隊

---

## 十、結論

- **排隊可以做到可靠**：DB 持久化 task，不依賴 webhook 200。
- **執行不保證**：取決於 worker（Grok Bot 雲端電腦或本機 Bridge）在線；但 watchdog + callback 會讓失敗可見。
- **反饋可以做到**：成功／部分成功／失敗／超時／逐張原因都會回到頁面。
- 若要求「排隊後一定執行」，最終仍需 direct API 或 24/7 worker；本計劃先把「可靠排隊 + 可見失敗」落地。
