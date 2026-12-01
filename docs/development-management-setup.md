# MPS 開發管理設定

## 權限與資料來源

- 啟用兩個開發管理 migration，以及 Edge Functions `mps-development-command-logs`、`mps-development-cost`。
- PRD 檢視器沿用系統設定的頁面權限。指令及成本資料另要求 Auth 電郵已驗證、帳戶未封鎖，並對應一名仍然在職的 MPS 員工。使用可信任的 Admin API，在該 Auth 帳戶的 `app_metadata.mps_development_role` 設定 `viewer`（查看／匯出）或 `super_admin`（另可新增時薪）。移除該欄位即可撤銷資料權限。指定的獲授權操作帳戶 `cfb.system@chifung.net` 可刪除指令。
- 匯入 API 使用 `x-mps-dev-log-secret`。Edge Function 與本機匯入工作使用同一個 `MPS_DEV_COMMAND_LOG_SECRET`，並以專屬 MPS 資料庫保存資料。匯入前確認日誌內容可以向具開發管理權限的同事提供，並移除憑證等不應分享的資料。
- 人工成本依香港開始日期和有效時薪計算。首次啟用後，可在頁面預覽並設定首個生效日；如需補計舊記錄，生效日可設定為歷史日期。

## 匯入及每日同步

本機使用 Node.js 22.13 或以上。把以下變數存放於本機未受 Git 追蹤的環境檔，並限制檔案存取權限。

| 變數 | 用途 |
|---|---|
| `MPS_DEV_COMMAND_LOG_URL` | MPS Supabase 專案的 `/functions/v1/mps-development-command-logs` 完整網址 |
| `MPS_DEV_COMMAND_LOG_APIKEY` | 同一專案的 publishable key |
| `MPS_DEV_COMMAND_LOG_SECRET` | 同一專案的匯入密鑰 |
| `MPS_DEV_COMMAND_LOG_EMAIL` | 本機日誌所屬的在職 MPS Auth 電郵 |

先用 `--dry-run` 檢查可匯入筆數。以下以只同步 Codex 為例。

```powershell
node --env-file=.env.development-logs.local scripts/sync-development-command-logs.mjs --sources codex --dry-run
node --env-file=.env.development-logs.local scripts/sync-development-command-logs.mjs --sources codex
./scripts/register-mps-development-log-sync.ps1 -EnvFile .env.development-logs.local -Sources codex
```

來源可選 `codex,cursor,opencode`。同步只處理目前 MPS 倉庫目錄內的記錄，按香港日期回看七天至昨天，補捉上次尚未完成或未成功上傳的記錄。歷史回補可增加 `--lookback-days`，或執行個別來源腳本並指定 `--project`、`--since` 及 `--until`。Windows 排程每日按香港時間 09:00 執行。由於讀取本機檔案，排程需建立於存放日誌的機器及使用者帳戶。

經覆核的 CSV、JSON 或 JSONL 亦可用 `scripts/upload-command-logs.mjs --file <path>` 批次匯入。須提供真實開始時間，完成時間缺失會保留為空白。重送相同的來源 ID 會略過已有及已刪除的記錄。
