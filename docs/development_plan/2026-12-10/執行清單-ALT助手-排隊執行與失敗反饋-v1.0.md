# 執行清單：ALT 助手「批准後排隊 → 執行 → 失敗反饋」v1.0

- **對應計劃書**：`docs/development_plan/2026-12-10/計劃書-ALT助手-排隊執行與失敗反饋-v1.0.md`
- **原則**：先建 task、再派發；所有結果經 callback 回寫；watchdog 清理卡死任務；前端 poll 到 terminal。

---

## Phase 0 · 前置確認

- [ ] 確認 `alt_grokbot_tasks` 現有欄位與 status check（`20261208143000_alt_grokbot.sql`）
- [ ] 確認 production 已設定 `GROK_BOT_FILL_WEBHOOK_URL/TOKEN`
- [ ] 確認 ALT Fill routine 已啟用、可取得 POST URL
- [ ] 備份 `alt_grokbot_tasks` schema 與最近 100 筆 task（如已有資料）
- [ ] 建立測試站清單：1 個 Shopify、1 個 Framer

---

## Phase 1 · DB migration 與 watchdog

- [ ] 新增 `supabase/migrations/20261210120000_alt_grokbot_task_reliability.sql`
  - `dispatched_at`、`attempts`、`last_error`、`deadline_at`
  - watchdog index
- [ ] 新增 `public.alt_grokbot_watchdog()` SQL function
- [ ] `cron.schedule('alt-grokbot-watchdog', '*/2 * * * *', ...)`
- [ ] 本地／staging 驗證：
  - 插入 stale `pending` / `running` row
  - 執行 watchdog
  - 斷言 status=`failed`、`last_error` 正確

**驗收**：watchdog 可重複執行、不影響 terminal task。

---

## Phase 2 · Edge Function

### 2.1 `dispatchCloudGrokBot` 改為 task-first

- [ ] 先 insert `alt_grokbot_tasks`（`pending`）
- [ ] 將 `task_id` 放入 webhook body
- [ ] webhook 2xx → `running`、`dispatched_at`、`attempts+1`、`deadline_at`
- [ ] webhook 非 2xx／timeout → `failed`、`last_error='dispatch_failed: ...'`
- [ ] 回傳 `{status, task_id, message}`，前端可即時顯示

### 2.2 新增 `grokbot_task_result` action

- [ ] token 驗證（`GROK_BOT_FILL_WEBHOOK_TOKEN`）
- [ ] 驗證 task_id / kind
- [ ] 逐項更新 `alt_suggestions.sync_status`
- [ ] 匯總 task：`succeeded` / `partial` / `failed`
- [ ] `progress`、`result`、`completed_at`、`last_error`
- [ ] duplicate callback：以 `suggestion_id` 去重、terminal 不覆寫

### 2.3 `getGrokbotTask`

- [ ] 回傳新增欄位（dispatched_at / attempts / deadline_at / last_error）

**驗收**：mock webhook 200/500/timeout 三種情境，task 狀態正確。

---

## Phase 3 · Routine 指令

- [ ] 更新 ALT Fill routine：
  - 讀 payload `task_id`、`callback_token`
  - 完成後 curl callback（results 陣列）
  - callback 失敗時 chat 回報 `callback_failed`
  - `publish=true` 按平台 Publish；`false` 只儲存
- [ ] 用 1 張圖測試 routine：callback 成功寫入 task
- [ ] 確認 routine 不把 token 寫死在文字中（由 payload 傳入）

**驗收**：routine 完成後，`alt_grokbot_tasks` 由 `running` 變 terminal。

---

## Phase 4 · 前端

### 4.1 `AltPilotPage.tsx`

- [ ] `pollGrokbotFillTask` 由 90 秒改為最長 30 分鐘
- [ ] terminal 即停；失敗 toast 顯示 `last_error`
- [ ] 頁面載入時載入最近一筆 `fill_alt` task
- [ ] `runGrokbotFillIds` 收到 `failed` 顯示錯誤，不開 handoff

### 4.2 `AltSyncPanel.tsx`

- [ ] 狀態中文 label：已排隊／已派發／執行中／成功／部分成功／失敗／超時
- [ ] 顯示 `dispatched_at`、`attempts`、`last_error`
- [ ] 失敗項重試（只重派 failed/conflict）
- [ ] 逐張結果列表（沿用現有 `result.results`）

### 4.3 列上狀態

- [ ] `sync_status` 由 callback 更新
- [ ] `pending` 顯示「排隊中」
- [ ] `failed` 顯示原因
- [ ] 成功顯示「已同步」

**驗收**：重新整理頁面仍可看到最近 task 與逐張結果。

---

## Phase 5 · 測試

### 5.1 契約／單元（0 Token）

- [ ] `node scripts/run-alt-grokbot-test.ts`
- [ ] 新增測試：
  - task-first：webhook body 有 task_id
  - webhook 500 → failed
  - callback 全 synced → succeeded
  - callback partial → partial
  - callback duplicate → 不重複
  - watchdog stale → failed
- [ ] `npx tsc --noEmit`（ALT 檔案零錯）

### 5.2 Canary（production，1 站）

- [ ] Shopify 1 站：批准 1 張圖
- [ ] 頁面 1 秒內「已排隊」
- [ ] webhook 2xx 後「已派發」
- [ ] worker 接手後「執行中」
- [ ] callback 後「成功」或失敗原因
- [ ] 公開頁 ALT 正確（Shopify 儲存即生效）

### 5.3 失敗演練

- [ ] 停 worker／關 Grok Bot → 批准 → 10 分鐘後 `worker_timeout`，頁面顯示
- [ ] webhook 改 500 → 批准 → 即時 `dispatch_failed`
- [ ] callback 1 張 failed → 頁面 partial + 原因

**驗收**：三種失敗都能在頁面看到，不再永遠 running。

---

## Phase 6 · 上線

- [ ] 套 migration
- [ ] 部署 `alt-pilot` Edge Function
- [ ] 更新 routine
- [ ] 部署前端
- [ ] 1 站 canary
- [ ] 分批開放
- [ ] 監看 `alt_grokbot_tasks` 錯誤率與 `worker_timeout` 數量

---

## 回滾

- [ ] Edge Function 回上一個 version
- [ ] `cron.unschedule('alt-grokbot-watchdog')`
- [ ] 前端回上一個 build
- [ ] migration 只新增欄位，不回滾不影響舊版；必要時保留欄位

---

## 完成定義（DoD）

- [ ] 每次批准都有持久化 task
- [ ] 成功／部分成功／失敗／超時都有頁面反饋
- [ ] watchdog 可清理卡死任務
- [ ] callback 可重送且 idempotent
- [ ] 1 站 canary 與 3 種失敗演練通過
- [ ] 文件與 runbook 更新
