# 實作記錄：ALT 助手排隊執行與失敗反饋 v1.0

- **日期**：2026-12-10
- **對應計劃書**：`docs/development_plan/2026-12-10/計劃書-ALT助手-排隊執行與失敗反饋-v1.0.md`

---

## 1. 已完成

### 1.1 DB migration

檔案：`supabase/migrations/20261210120000_alt_grokbot_task_reliability.sql`

已套用到 production：

- `alt_grokbot_tasks` 新增：
  - `dispatched_at`
  - `attempts`
  - `last_error`
  - `deadline_at`
- 新增 index `alt_grokbot_tasks_watchdog_idx`
- 新增 function `public.alt_grokbot_watchdog()`
- 新增 pg_cron job `alt-grokbot-watchdog`（每 2 分鐘，job id 37）

### 1.2 Edge Function（已部署 v59）

檔案：`supabase/functions/alt-pilot/grokbotFill.ts`、`index.ts`

- `dispatchCloudGrokBot()` 改為 **task-first**：
  - 先 insert task（`pending`）
  - 將 `task_id`、`callback_url`、`callback_token` 放入 webhook body
  - webhook 2xx → task `running`、`dispatched_at`、`attempts`、`deadline_at`
  - webhook 失敗 → task `failed`、`last_error`
- 新增 callback action `grokbot_task_result`：
  - 用 `GROK_BOT_FILL_WEBHOOK_TOKEN` 驗證
  - 更新 `alt_suggestions.sync_status`
  - 匯總 task `succeeded/partial/failed`
  - duplicate callback 以 task terminal 狀態避免覆寫
- `index.ts` 在 `authenticate` 前處理 callback，讓 routine 可直接 POST。
- `alt-pilot` 以 `--no-verify-jwt` 部署，callback 不需要用戶 JWT；正常 action 仍由 `authenticate` 保護。

### 1.3 前端（程式已改，未部署）

- `AltPilotPage.tsx`：poll 由 90 秒改為最長 30 分鐘。
- `AltSyncPanel.tsx`：狀態中文 label、`attempts`、`last_error` 顯示。
- `altTypes.ts`：task row 新增欄位型別。

> 前端未部署，production 仍是舊 build；需要部署後才生效。

### 1.4 Routine

Webhook body 已加 `task_id`、`callback_url`、`callback_token`，並在 `context` 明確要求完成後 POST callback。

**未完成**：ALT Fill routine 的「指令」文字本身未更新；目前依賴 webhook `context`。建議下一步用 chat 更新 routine，將 callback 寫入固定指令。

---

## 2. 測試證據

### 2.1 Callback

建立測試 task：

`876185ad-54fb-4fc4-ba4b-4fef985c57c5`

POST `grokbot_task_result`：

```json
{"ok":true,"data":{"task_id":"876185ad-...","status":"succeeded","progress":{"done":1,"total":1},"results":[...]}}
```

DB 驗證：

- `status = succeeded`
- `progress = {done:1,total:1}`
- `claimed_at` / `completed_at` 有值

測試 task 已刪除。

### 2.2 Watchdog

插入兩個 stale task：

- `pending` 11 分鐘前
- `running` 11 分鐘前、`claimed_at is null`

執行 `select public.alt_grokbot_watchdog();` 後：

| task | status | last_error |
|---|---|---|
| pending | failed | dispatch_timeout |
| running | failed | worker_timeout |

測試 task 已刪除。

### 2.3 既有契約測試

`node scripts/run-alt-grokbot-test.ts`：

```
alt grokbot tests passed
```

### 2.4 TypeScript

`tsc --noEmit` 對 ALT 相關檔案零錯誤（全專案仍有既有錯誤，與本功能無關）。

---

## 3. 未完成／待驗證

- [ ] 真實 `grokbot_fill` end-to-end（需要登入的用戶 JWT）：批准 → task pending → webhook → task running → callback → succeeded。
- [ ] ALT Fill routine 固定指令加入 callback（目前靠 context）。
- [ ] 前端部署（poll 30 分鐘、狀態 label）。
- [ ] 1 站 canary（Shopify）與失敗演練（停 worker → worker_timeout）。
- [ ] 頁面重新整理後載入最近 task（計劃 Phase 4，未實作）。

---

## 4. 回滾

- Edge Function：回上一個 version（v56）。
- 停用 watchdog：

```sql
select cron.unschedule('alt-grokbot-watchdog');
```

- Migration 只新增欄位／index／function，不回滾不影響舊版。
- 前端：回上一個 build。

---

## 5. Git 狀態

已修改／新增（未 commit、未 push）：

- `src/components/tools-center/alt-pilot/AltPilotPage.tsx`
- `src/components/tools-center/alt-pilot/AltSyncPanel.tsx`
- `src/lib/altTypes.ts`
- `supabase/functions/alt-pilot/grokbotFill.ts`
- `supabase/functions/alt-pilot/index.ts`
- `supabase/migrations/20261210120000_alt_grokbot_task_reliability.sql`

沒有包含其他人的工作。
