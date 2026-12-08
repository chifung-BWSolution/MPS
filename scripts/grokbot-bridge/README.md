# GrokBot Chrome "Login" Bridge

1. 關閉全部 Chrome。Login 帳號的 Cookies 在 Chrome 開著時會被鎖住，系統不能複製到另一個沒有登入的設定檔。
2. 在專案根目錄的 `.env` 放上 `VITE_SUPABASE_URL` 與 `SUPABASE_SERVICE_ROLE_KEY`。
3. 執行 `npm run grokbot:bridge`。它會從 Chrome Local State 找出顯示名稱為 Login 的設定檔目錄，用該目錄加上遠端偵錯埠 9222 開啟，再每 30 秒寫心跳、每 2.5 秒認領 `fill_alt`。
4. 它只開 `payload.admin_url` 一次，寫入前會核對 `before_alt`，衝突的圖片不會被覆蓋。
5. 用 Ctrl+C 結束；程序會把 `alt_grokbot_workers.status` 標成 `offline`。
