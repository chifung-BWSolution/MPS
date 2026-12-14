# AI 影片工坊 · 部署與模型設定

工具中心 → 影片製作 → 九個影片工具（`video-generator`、`cinematic-video`、`illusion`、`lip-sync`、`video-upscaler`、`video-modifier`、`clip-editor`、`lights-color`、`project-editor`）。
九個 id 全部沿用 Magnific Video demo 的命名，舊連結與文件對照不會斷。

## 1. 模型鏈

固定順序 **Magnific → Gemini → Grok**：

- 前端選的模型是「**先試哪家**」，不是「只准哪家」。預設 Magnific。
- 只有帳戶層面的失敗才往下跳：金鑰缺失、HTTP 401／402（欠費）／403（方案不含）／429（額度或頻率）。
- 逾時、5xx、參數錯誤**不降級**，錯誤照實回給使用者，避免把真實故障藏起來。
- 不支援某工具的家直接不進鏈（見下表），不會用別的能力硬湊。

| 工具 | Magnific 端點 | Gemini | Grok |
| --- | --- | --- | --- |
| 文生影片／電影感鏡頭 | `POST /v1/ai/video/kling-v3-std`（查任務 `/v1/ai/video/kling-v3/{id}`） | `POST /v1beta/interactions`（`gemini-omni-1.2-flash`） | `POST /v1/videos/generations` |
| 參考圖生成影片 | `POST /v1/ai/image-to-video/happy-horse-1-1` | 同上（`image_to_video` task） | 同上（帶 `image.url`） |
| 口型同步 | `POST /v1/ai/lip-sync/latent-sync` | 不支援 | 不支援 |
| 影片畫質增強 | `POST /v1/ai/video-upscaler` | 不支援 | 不支援 |
| AI 影片修改 | `POST /v1/ai/video-edit/happy-horse-1` | 不支援 | `POST /v1/videos/edits` |
| 單片段快剪／光影調色／多片段 | 本機處理，不送模型 | — | — |

三個「本機處理」的工具（`clip-editor`、`lights-color`、`project-editor`）在瀏覽器算區間、套即時濾鏡、排剪輯清單，**不會產生新檔案**。輸出成片要接剪輯／渲染服務，目前未接，頁面上直接寫明。

## 2. Secrets

只放 Supabase secrets，前端看不到也不需要：

| 名稱 | 必填 | 說明 |
| --- | --- | --- |
| `MAGNIFIC_API_KEY` | 建議 | 首選供應商。也接受 `FREEPIC_API_KEY`／`FREEPIK_API_KEY`（Magnific 已併入 Freepik）。沒有就在建立時跳過。 |
| `GEMINI_API_KEY` | 選填 | 影片走 `gemini-omni-1.2-flash`（`GEMINI_VIDEO_MODEL` 可覆寫）。 |
| `XAI_API_KEY` | 選填 | 也接受 `GROK_API_KEY`。預設模型 `grok-imagine-video-1.5`（`GROK_VIDEO_MODEL` 可覆寫）。 |
| `MAGNIFIC_TEXT_MODEL` / `MAGNIFIC_IMAGE_MODEL` / `MAGNIFIC_BASE_URL` | 選填 | 換模型或走代理時用。 |

```bash
supabase secrets set MAGNIFIC_API_KEY=xxx
supabase secrets set GEMINI_API_KEY=xxx
supabase secrets set XAI_API_KEY=xxx
```

## 3. 部署

```bash
supabase functions deploy video-studio
```

`supabase/config.toml` 已加 `[functions.video-studio] verify_jwt = false`：SPA 的 access token 是 ES256、gateway 只驗 HS256，所以關掉 gateway 驗證，改由函式內 `requireActor()` 驗登入並拒絕 anon key。

Storage bucket `video-studio-source` 會在第一次用到時用 service role 自動建立（private）。素材上傳走後端簽出的上傳票（`createSignedUploadUrl`），檔案不穿過 Edge Function，大檔不會撞 body 上限；送給模型的是 6 小時有效的簽名連結。

## 4. 驗收

```bash
npm run video-studio:test      # 領域模型 + Edge 契約（含降級行為）
npm run build
```

### 4.1 線上健檢（service_role 限定）

```bash
curl -s -X POST 'https://kwcevjcmdjadhrygjyfp.supabase.co/functions/v1/video-studio' \
  -H "Authorization: Bearer $SERVICE_ROLE_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"action":"diagnose"}'
```

會逐一探測：每把 Gemini 金鑰是否有效、`GEMINI_VIDEO_MODEL` 這個型號是否存在、xAI 金鑰是否有效、`GROK_VIDEO_MODEL` 是否存在、以及 xAI 帳戶看得到哪些模型。回傳只有狀態與模型 id，不含任何憑證。

### 4.2 2026-12-14 實測結果

| 項目 | 結果 |
| --- | --- |
| 函式部署 | ✅ `video-studio` 已上線（`verify_jwt=false`，函式內驗登入） |
| 素材上傳 | ✅ `media-ticket` 發票 → 簽名 PUT 200 → 建任務時簽 6 小時下載連結成功 |
| 登入守門 | ✅ anon／publishable key 一律 401 |
| Magnific | ✅ 已設定並實測成功：文生影片（Kling 3 標準版 5 秒）、圖生影片（Happy Horse 1.1 5 秒）、影片放大（5 秒 → 2K，約 11 分鐘）全部產出可下載 MP4 |
| Gemini | ⚠️ 金鑰 `GEMINI_API_KEY` 無效（401）；`GEMINI_SOCIAL_API_KEY` 有效且 `gemini-omni-1.2-flash` 存在，但**預付額度已用完**（prepayment credits depleted） |
| Grok | ⚠️ 金鑰有效，但該 team 沒有任何影片模型（`/v1/models` 只有 grok-4.x 文字模型，影片型號 404） |

逐個工具的實測狀態：

| 工具 | 實測 |
| --- | --- |
| `video-generator` | ✅ 真的生成並鏡像成 24 小時連結（成品 2.5MB / 5 秒） |
| `cinematic-video` | ✅ 與文生影片同路徑，只差提示詞組法 |
| `illusion` | ✅ 上傳 640×640 圖 → Happy Horse 1.1 → 約 2 分鐘出片 |
| `video-upscaler` | ✅ 上傳 5 秒 MP4 → 2K → 約 11 分鐘出片 |
| `lip-sync` | ⏸ 未跑付費實測；`video_url`／`audio_url` 必填已用驗證錯誤確認，查任務路徑 `/v1/ai/lip-sync/latent-sync/{id}` 存在 |
| `video-modifier` | ✅ Magnific Happy Horse 1.0 Video Edit 實跑成功（約 7 分鐘，成品 2.5MB，已鏡像） |
| `clip-editor`／`lights-color`／`project-editor` | ✅ 純前端，不用後端 |

結論：Magnific 這條已經可以真的生成影片；Gemini 缺儲值、Grok 缺影片模型權限。三者都走同一條鏈，不需要改程式。

### 4.2.1 Magnific 模型選擇（2026-12-14 實測）

- `ltx-2-pro` 在這把金鑰下雖然能建任務，但上游回 `404 - Invalid request to service ltxv-2-t2v-pro`，任務必失敗。
- 帳戶實際有權限的是 **Kling 3**：`POST /v1/ai/video/kling-v3-std` 建任務，`GET /v1/ai/video/kling-v3/{task_id}` 查結果（create 與 poll 不同路徑）。
- 因此 `MAGNIFIC_TEXT_MODEL` 預設 `kling-v3-std`、`MAGNIFIC_TEXT_POLL_MODEL` 預設 `kling-v3`；要換模型改這兩個環境變數即可。
- Kling 標準版**沒有解析度參數**（固定品質），UI 的解析度選項對它無效，畫質由 `cfg_scale`（0–1，對應 UI 的強度滑桿）與模型版本決定。

### 4.2.2 成品連結

上游給的 CDN 連結約 **30 分鐘**就失效。完成時函式會把成品（≤ 48MB）鏡像到 `video-studio-source/outputs/…`，回一個 **24 小時**有效的自家簽名連結；鏡像失敗就退回上游連結，不影響當下觀看。

### 4.3 常見錯誤對照

| 畫面訊息 | 意思 | 處理 |
| --- | --- | --- |
| `未設定模型金鑰` | 三家都沒有 secret | 設 `MAGNIFIC_API_KEY`／`GEMINI_API_KEY`／`XAI_API_KEY` |
| `Your prepayment credits are depleted` | Gemini 預付額度用完 | 到 AI Studio 儲值或換金鑰 |
| `The model ... does not exist or your team ...` | 該帳戶沒有這個影片型號 | 換 `GROK_VIDEO_MODEL`／`MAGNIFIC_*_MODEL`，或改用別家 |
| `API key not valid` | 金鑰本身無效 | 換掉該 secret |

線上驗收順序：

1. `GET /functions/v1/video-studio` 應該回 `{ ok: true, providers: [...] }`，`configured` 反映實際有金鑰的家。
2. 工具頁右上角徽章要顯示「模型已連線」；未設定金鑰的家顯示「未設定」且不會被排在第一位。
3. 用 `video-generator` 跑一次真正的文生影片；若要驗降級，把 `MAGNIFIC_API_KEY` 換成一個餘額 0 的金鑰，回應應顯示「已跳過 Magnific（欠費／額度不足）→ 實際使用 Gemini」。
4. 上傳素材類的工具（`illusion`、`lip-sync`、`video-upscaler`、`video-modifier`）各跑一次，確認簽名連結能讓上游抓到檔案。

## 5. 已知邊界

- Magnific 的 LTX 2.0 Pro 只支援 6／8／10 秒，前端選 3–5 秒會送 6 秒；UI 的時長選項是三家聯集，實際輸出以 provider 支援的檔位為準。
- Gemini 會把影片以 base64 直接回傳，服務端先落地到 bucket 再簽連結，因此結果是 24 小時有效的簽名 URL，不是永久檔案。
- Grok 的影片編輯與生成都要公開 URL，本機檔案一律先上傳。
- 這一版沒有寫入任何資料表，任務狀態只留在前端記憶體；換頁或重開就看不到（任務本身在上游仍會跑完）。
