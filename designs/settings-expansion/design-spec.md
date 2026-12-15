# MPS 系統設定擴充 — 設計稿 v1

> 參考專案：`D:\Project\otc-app-2.0`（OTC 企業管理系統）  
> 參考頁面：定時任務管理、郵件通知設定、頁面權限管理、StaffSync 管理、日曆 API 配置、地區管理  
> 設計日期：2026-12-11  
> 設計稿：`designs/settings-expansion/`

---

## 1. 設計目標

把 MPS「系統設定」由單純的主檔維護，擴充成三層：

1. **主檔層**：現有 11 項模組設定（類型、公司、品牌、帳號…）。
2. **規則層**：定時任務、通知規則、權限矩陣、地區與工作日。
3. **執行層**：同步健康、整合憑證、發送／執行紀錄。

個人偏好（個人資料、登入安全、通知偏好、2FA）搬到右上角齒輪；版面主題維持獨立按鈕。

---

## 2. 設計稿索引

| # | 圖 | 內容 |
|---|---|---|
| 01 | `01-settings-ia.png` | 系統設定資訊架構：現有模組設定、新增營運自動化／連接與存取、全域設定 |
| 02 | `02-scheduled-tasks.png` | 定時任務中心：任務清單、排程、上次執行、錯誤、執行紀錄 |
| 03 | `03-notification-rules.png` | 通知規則中心：規則清單＋編輯抽屜（事件、範圍、收件人、時間、範本） |
| 04 | `04-integrations.png` | 整合連接與憑證：平台卡、帳戶清單、Token／Scope／錯誤 |
| 05 | `05-global-settings.png` | 右上角齒輪：個人資料、通知偏好、登入與安全、2FA、登出所有裝置 |

原始 HTML 與共用樣式：`mock.css`、`icons.js`、`0*.html`。

---

## 3. 資訊架構

### 3.1 側欄分組

| 分組 | 頁面 |
|---|---|
| 概覽 | 設置總覽 |
| 模組設定 | 網站與追蹤（2）、廣告與同步（3）、帳號與頻道（3）、業務主檔（3） |
| 營運自動化 | **定時任務中心**、**通知規則中心**、**資料同步健康** |
| 連接與存取 | **整合連接與憑證**、**權限矩陣**、地區與工作日 |
| 系統治理 | 用戶與角色、公司與品牌、AI 用量與成本、系統通知、登入紀錄、意見反饋、PRD、開發成本 |

粗體為新增。既有 11 項模組設定不搬位置，只在「設置總覽」維持 4 大類型。

### 3.2 全域 vs 系統設定

| 位置 | 內容 |
|---|---|
| 右上角齒輪 | 個人資料、通知偏好、登入與安全（我的登入紀錄、使用中裝置、2FA、登出所有裝置） |
| 右上角獨立按鈕 | 版面主題（現代／經典） |
| 系統設定 | 所有跨人、跨模組的營運規則與憑證 |

---

## 4. 定時任務中心

### 4.1 頁面結構

- **Hero**：標題、需注意任務數、四個 KPI（啟用中、最近 24 小時、失敗任務、下次執行）。
- **工具列**：搜尋（任務／Edge Function／說明）、狀態膠囊（全部／啟用／停用／失敗）、時區註記。
- **左欄任務清單**：每張卡顯示名稱、排程、狀態、上次執行、耗時；選中卡片以 teal 邊框標示。
- **右欄詳情**：
  - 任務標題、狀態、來源標籤（pg_cron／Edge Function）。
  - 三個指標：排程（cron＋時區）、上次執行、下次執行。
  - 操作：立即執行、停用／啟用、查看 Edge Function、查看日誌。
  - 最近一次錯誤（可折疊）。
  - 執行紀錄：時間、訊息、耗時、狀態；支援重跑。

### 4.2 資料建議

```text
scheduled_tasks
  id, key, name, description, source ('pg_cron' | 'edge_function'),
  cron_expression, schedule_label, timezone, is_enabled,
  last_run_at, next_run_at, updated_at, updated_by

scheduled_task_runs
  id, task_key, started_at, completed_at, status ('success' | 'failed' | 'running'),
  duration_ms, message, error_code, trigger ('cron' | 'manual' | 'retry'),
  requested_by
```

任務清單第一版可先由 `cron.job`＋固定目錄（MPS 現有 sync functions）產生；執行紀錄由 wrapper function 寫入。

### 4.3 互動

- 「立即執行」：呼叫任務對應的 Edge Function，建立 `running` 紀錄，完成後更新。
- 「停用」：`cron.unschedule` 或 `is_enabled=false`（視任務來源）。
- 失敗任務在側欄顯示紅點；KPI 可點击過濾失敗。
- 若任務有依賴（例如 GA4 依賴 GSC），在詳情顯示「上游任務」與最近狀態。

### 4.4 驗收

- [ ] 可看到全部 cron／Edge Function 任務，含停用者。
- [ ] 每個任務可看到最近一次成功／失敗、耗時與錯誤訊息。
- [ ] 可立即執行、停用／啟用，並留下執行紀錄。
- [ ] 失敗任務在 24 小時內可從列表與 KPI 看到。

---

## 5. 通知規則中心

### 5.1 頁面結構

- **Hero**：規則數、今日發送、待發送、覆蓋事件數。
- **工具列**：搜尋（規則／事件／收件人）、事件類型膠囊、最後檢查時間。
- **規則清單**：規則名稱、事件、範圍、收件人、排程、上次發送、狀態、編輯。
- **編輯抽屜**（右側 420px）：
  - 規則名稱、事件、範圍（公司／品牌／團隊）、收件人（角色／指定人）、排除名單。
  - 觸發時間（即時／每日指定時間＋時區）、渠道（Email／站內）、電郵範本。
  - 靜默時段、預覽文案、測試發送。
  - 最近發送紀錄。
  - 底部：取消／儲存並啟用。

### 5.2 事件目錄（第一版）

| 事件 key | 觸發 | 可用變數 |
|---|---|---|
| `quotation.expiring` | 報價 7／14／30 日內到期 | 客戶、報價編號、到期日、負責人 |
| `receivables.overdue` | 應收逾期 N 日 | 客戶、金額、逾期日、PM |
| `day_report.missing` | 工作日截止後未交 | 同事、日期、部門 |
| `inquiry.new` | 新查詢表單 | 網站、表單、來源頁、負責人 |
| `ads_sync.failed` | 同步任務失敗 | 平台、任務、錯誤、受影響帳戶 |
| `project.sla_overdue` | 專案 SLA 逾期 | 專案、階段、負責人、逾期日 |
| `video.review_stale` | 影片審核待處理 N 日 | 影片、頻道、負責人、停留日數 |
| `annual_fee.due` | 年費 N 日前 | 客戶、品牌、金額、到期日 |

### 5.3 資料建議

```text
notification_rules
  id, name, event_key, scope_company_ids[], scope_brand_ids[], scope_team_ids[],
  recipient_roles[], recipient_user_ids[], exclude_user_ids[],
  trigger_type ('immediate' | 'scheduled'), schedule_cron, timezone,
  channels[] ('email' | 'inapp'), template_id, quiet_hours_start, quiet_hours_end,
  is_enabled, created_by, updated_at

notification_sends
  id, rule_id, event_key, entity_type, entity_id,
  recipients[], channel, status, error, sent_at, payload
```

### 5.4 驗收

- [ ] 可新增／編輯／停用規則，並即時預覽收件人。
- [ ] 同一事件可按公司／品牌／團隊縮小範圍。
- [ ] 支援即時與每日定時兩種觸發；靜默時段順延。
- [ ] 每條規則有發送紀錄與失敗原因；可測試發送。
- [ ] 既有「廣告電郵預警」遷移為其中一條規則，不重複維護。

---

## 6. 整合連接與憑證

### 6.1 頁面結構

- **Hero**：已連接平台、需重新授權、憑證即將到期、已連結帳戶數。
- **工具列**：搜尋平台／帳戶／品牌、狀態膠囊。
- **平台卡（2–3 欄）**：平台名、已連結帳戶數、狀態徽章、最後同步、主動作（管理／重新授權／更新 Key）。
- **右側詳情**：
  - 憑證狀態（Token 到期、最後成功、最後檢查）。
  - 最後錯誤（如 `invalid_grant`）。
  - 已連結帳戶清單與逐帳戶狀態。
  - 遮罩憑證（Client ID／Secret／Redirect URI）。
  - 測試連線、重新授權。

### 6.2 平台清單（第一版）

| 平台 | 憑證型態 | 連接對象 |
|---|---|---|
| Google Ads | OAuth | 多個 customer ID |
| Meta Ads | OAuth／Business token | 多個 ad account |
| GA4 | OAuth／Property | 多個 property |
| Search Console | OAuth | 多個 site |
| Asana | OAuth／PAT | 多個 workspace |
| Resend | API key | 寄件網域 |
| GrokBot／ALT | API key／callback token | callback endpoint |

### 6.3 資料建議

```text
integration_connections
  id, provider, display_name, auth_type ('oauth' | 'api_key' | 'pat'),
  status, client_id_masked, secret_last4, redirect_uri, scopes[],
  token_expires_at, last_checked_at, last_success_at, last_error, owner_user_id

integration_accounts
  id, connection_id, external_id, display_name, brand_id, company_id,
  status, last_synced_at, metadata jsonb
```

憑證只存 server-side（Vault／加密欄位）；前端只回遮罩與狀態。測試連線與重新授權由 Edge Function 執行。

### 6.4 驗收

- [ ] 所有平台可在一個列表看到狀態、最後同步、憑證到期。
- [ ] 需重新授權的平台有明顯標記與單一動作。
- [ ] 可逐平台測試連線並顯示錯誤原文。
- [ ] 前端不會拿到完整 secret／token。

---

## 7. 右上角全域設定

### 7.1 面板結構

- 使用者身份（名稱、Email、角色）。
- **個人資料**：姓名、職位、聯絡電話。
- **通知偏好**：Email、站內通知、每日摘要。
- **登入與安全**：我的登入紀錄、使用中裝置、2FA、登出所有裝置。
- 註記：版面主題是獨立按鈕，不在齒輪內。

### 7.2 與系統設定的分界

- 只影響登入者本人 → 齒輪。
- 影響其他同事、資料或系統 → 系統設定。
- 「登入紀錄」若要做全域，必須是**只查自己**的版本；管理員的全體審計留在系統設定。

### 7.3 驗收

- [ ] 任何頁面右上角都能打開齒輪。
- [ ] 齒輪內不出現版面主題。
- [ ] 個人資料與登入安全不需要進入系統設定。
- [ ] 登出所有裝置有二次確認。

---

## 8. 實作順序建議

1. **定時任務中心**（唯讀清單＋執行紀錄；先做可觀測，再做開關）。
2. **通知規則中心**（先遷移廣告預警，再擴事件）。
3. **整合連接**（先把現有 OAuth 狀態集中，再逐平台補測試連線）。
4. **權限矩陣**（需要 DB＋全站 guard，最後做）。
5. **地區與工作日 / 同步健康 / 權限矩陣**按營運痛點排。

## 9. 開放問題

- 定時任務的「立即執行」是否允許非 system_dev 操作？建議只給 system_dev／super_admin。
- 通知規則的收件人是否允許外部 Email？第一版建議只允許系統用戶與角色。
- 整合憑證是否要按品牌分權？若品牌負責人可看自己品牌的帳戶，詳情需再細分。
- 權限矩陣要控制到「頁面」還是「資料列（公司／品牌）」？這會決定 DB schema。
