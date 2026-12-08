# GrokBot Chrome "Login" Bridge

1. 關閉佔用 9222 的 Chrome 後，用 Login 設定檔啟動：`chrome --remote-debugging-port=9222 --profile-directory="Login"`
2. 在專案根目錄的 `.env` 放上 `VITE_SUPABASE_URL` 與 `SUPABASE_SERVICE_ROLE_KEY`（也可用同名環境變數）。
3. 執行 `npm run grokbot:bridge`。Bridge 每 30 秒寫入心跳，每 2.5 秒認領 `fill_alt` 任務。
4. 它只開 `payload.admin_url` 一次，寫入前會核對 `before_alt`，衝突的圖片不會被覆蓋。
5. 用 Ctrl+C 結束；程序會把 `alt_grokbot_workers.status` 標成 `offline`。
