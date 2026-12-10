# ALT 助手 × GrokBot 生產線審計與修復（2026-12-09 第二版）

> 這一版改用 **Supabase production 實際資料 + 逐站即時探測**，取代第一版以靜態 76 站清單做的估算。
> 第一版的「76 站／61 站」數字不再適用。

## 一、生產線真實站點數：101 站，不是 76 站

查詢 `public.webandsystem_list`：

- 總列數：**121**
- `profile_type = 'website'`：**101**
- ALT 助手下拉選單的程式只過濾 `profileType === 'website'`，**沒有再過濾 status**，所以下拉實際會出現 **101 站**。

第一版的 76 站來自 `docs/ALT-Pilot-站點平台盤點-2026-12-07.md` 的靜態清單，與 production ID／新增站點不完全一致。這是第二版要修正的重點。

## 二、101 站即時探測結果（2026-12-09）

平台分佈：

| 平台 | 數量 |
|---|---:|
| Shopify | 47 |
| Framer | 27 |
| Readdy | 6 |
| 無法識別／無 CMS | 21 |

可填狀態：

| 狀態 | 數量 | 說明 |
|---|---:|---|
| `ready` 有確定後台 deep link | **72** | 47 Shopify（公開 HTML 有 `Shopify.shop`）＋25 Framer（`alt_site_targets` 有真實 project id） |
| `fallback` 可達但缺 deep link | **8** | 6 Readdy（有 project-id，但程式未接編輯器 URL）＋2 Framer（缺 project id） |
| `no_cms` 沒有 ALT 欄位 | **11** | 靜態／SPA／WordPress 無 ALT 欄位等 |
| `blocked` 站點故障 | **10** | 4 個 Shopify 404、4 個 TLS 失敗、1 個無域名、1 個其他 |

即時探測原始結果：`backups/alt-prod-20261209/prod-site-audit.json`。

> 結論：生產線「存活且可填」不是 62 站。精準可填是 **72 站**；再加 8 個 fallback 才是 80 個存活 CMS 站。62 是舊 76 站清單的算法，不適用於現在的下拉選單。

## 三、這次已完成的生產線修正

### 3.1 備份（改任何資料前已做）

`backups/alt-prod-20261209/`：

- `webandsystem_list.json`
- `alt_site_targets.json`
- `alt_settings.json`
- `content_sites.json`（查詢失敗，該表沒有資料；不影響 ALT）

### 3.2 修正 3 個「平台被標錯」的 target

這 3 站實際是 Shopify，但 `alt_site_targets.platform` 被標成 `framer`，會令 `inferAltFillPlatform()` 優先回傳 Framer，GrokBot 便會開錯編輯器：

| 站點 | 修正前 | 修正後 |
|---|---|---|
| ws3 `brandingworks.com.hk` | framer + 錯的 project id | shopify + `hkluxuryoffice.myshopify.com` |
| ws5 `brandingworks-design.com` | framer + 與 ws3 重複的 project id | shopify + `brandingworks-design.myshopify.com` |
| ws29 `brandingworks-network.com` | framer | shopify + `brandingworks-network.myshopify.com` |

同時清空這 3 列的 `framer_project_id` / `framer_project_url`。已用 SQL 驗證。

### 3.3 停用已死站的 target

`ws37 bwgreenpower.com`（TLS alert）已設 `sync_enabled=false`，避免每次派工都空跑。

### 3.4 確認 Framer project id 其實已存在

`alt_site_targets` 已有 25 個 Framer 站的**真實 project id**（例如 ws15 `L6raddRdht8OJG1jGwYB`、ws74 `OlEoO1fwFagkMyNyMc3O`）。第一版把公開 HTML 的 site id 當成 project id，因而誤判「21 個 Framer 全部缺 project id」；生產線資料其實已配對。

## 四、仍然無法自動填的唯一硬阻塞：沒有 GrokBot webhook

用 Supabase Management API 讀取 production secrets，現有 secret 名稱中**沒有**：

- `GROK_BOT_FILL_WEBHOOK_URL`
- `GROK_BOT_FILL_WEBHOOK_TOKEN`

所以 `grokbot_status` 的 `cloud_configured` 會是 `false`，`dispatchCloudGrokBot()` 直接回 failed，UI 顯示「GrokBot 未登入」。**76／101 站都一樣，沒有任何一站能真正自動填。**

這不是改 code 可以補的：Grok Bot 的 webhook trigger 是在 Grok Bot 的 routine 介面建立，每個 trigger 有獨立的 POST URL 與 signing key，只有帳號持有人第一次建立時看得到（[xAI Webhook Triggers 文件](https://docs.x.ai/grok/automations/webhooks)）。我沒有你的 Grok Bot 帳號，無法代為產生。

## 五、Readdy 的具體做法（你問「具體點」）

6 個 Readdy 站的公開 HTML 有 `project-id="<uuid>"`，例如：

- `cafebbc.com` → `300ec426-c0b4-438a-a7c2-0e02b573037c`
- `attitude-eye.com`、`attitude-bridal.com`、`hkpowerwork.com`、`greenrecyclehk.com`、`hkbuildwork.com`

具體接法（不用改 schema）：

1. 在 `alt_site_targets` 為每個 Readdy 站建立一列，`platform='readdy'`、`sync_enabled=true`。
2. 把 `notes` 設成該站的編輯器 URL（`resolveGrokbotEditorUrl()` 會把「整段就是 http(s) URL」的 notes 當成 override）。
3. 編輯器 URL 候選：`https://readdy.ai/project/<uuid>`（HTTP 200；`/app/<uuid>` 與 `/editor/<uuid>` 是 404）。上線前要用已登入的 Readdy 帳號實際打開一次，確認它真的進到編輯器而不是專案首頁。

我尚未寫入這 6 列，因為 webhook 未設定時寫了也不會填；而且 `/project/<uuid>` 是否為正確編輯器路由，需要你用已登入帳號確認一次。

## 六、Framer 剩下 2 個 fallback

- `officedesign.hk`
- `bwdesign-playground.com`

這兩站 live 是 Framer，但 `alt_site_targets` 沒有 project id。要補的方法只有兩種：

- 在 ALT 助手「站點連線」用 Framer Plugin 進專案配對一次；或
- 用已連接的 Framer OAuth 列出專案清單，人工選對應 project。

我沒有在 production 執行 Framer MCP 的授權通道（Edge Function 以 service role 呼叫仍被 gateway 401 擋下），所以沒有代你猜 project id。

## 七、目前的正確結論

1. **生產線下拉是 101 站**，不是 76 站；「62 站」是舊清單數字。
2. **72 站有確定 deep link**、8 站 fallback、11 站 no_cms、10 站 blocked。
3. **做完資料修正後，仍然 0 站能自動填**，因為 `GROK_BOT_FILL_WEBHOOK_URL/TOKEN` 不存在。這是唯一硬阻塞。
4. 只要你提供該 routine 的 **POST URL + key**，我可以立即：
   - 用 Management API 設定兩個 secrets；
   - 跑 3 站 canary（Shopify／Framer／Readdy 各一）；
   - 確認 GrokBot 真的寫入後，再分批到 72 站；
   - 需要時把 Readdy 的 6 列 target 一併補上。

## 八、沒有 commit／push 的原因

- 這次的修正全部是 **production DB data**，不是 git code；DB 變更已備份，但不會出現在 commit。
- 本地 `main` 仍然是 `ahead 5, behind 5`：5 個別人的未推送 commit。Push 會把別人的工作一起推上去，違反你的禁令。
- 我沒有為了交差而把測試腳本 commit 成一個「看起來有修好」的假 commit。

若你要我把這次的審計腳本與兩份報告放到一個**從 `origin/main` 開的乾淨分支**（不帶本地那 5 個別人的 commit），我可以另外做；但那不會改變 production 仍缺 webhook 的事實。
