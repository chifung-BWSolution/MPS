# 執行清單：ALT 助手「無本機 GrokBot 直填」v1.0

- **對應計劃書**：`docs/development_plan/2026-12-11/計劃書-ALT助手-無本機GrokBot直填-v1.0.md`
- **原則**：本機 Grok Bot 全程關閉；direct API 先行；Grok queue 只作 fallback。

---

## Phase 0 · 前置盤點

- [ ] 確認 `SHOPIFY_CLIENT_ID/SECRET` 是否存在（production secrets）
- [ ] 盤點 47 間 Shopify 店，準備逐店 OAuth 清單
- [ ] 確認 Framer OAuth access/refresh 可用
- [ ] 確認 25 個 Framer project id 正確
- [ ] 確認 Readdy 6 站是否有 API
- [ ] 建站點能力表：`shopify_api` / `framer_mcp` / `readdy_worker` / `no_cms` / `dead`
- [ ] 備份 `content_site_credentials`、`framer_oauth_connections`、`alt_site_targets`

---

## Phase 1 · Shopify direct canary

- [ ] 用現有 1 個 `shopify_admin` credential
- [ ] Edge Function 新增 `shopify_direct` 分支
- [ ] 讀 suggestion 的 `before_alt`／`after_alt`／`filename`
- [ ] Admin GraphQL 寫入 ALT（article/page/file）
- [ ] 公開頁驗證
- [ ] 失敗回傳：401／403／429／conflict
- [ ] **本機 Grok Bot 關閉** 下測試
- [ ] 成功後才批量 OAuth 其餘 46 店

**驗收**：本機無 Grok Bot，按批准後 Shopify 公開頁 ALT 改變，無 task queue。

---

## Phase 2 · Framer direct canary

- [ ] 用現有 OAuth connection；refresh token
- [ ] `open_project` → 找 image node → 更新 ALT
- [ ] `publish:true` 按 Publish
- [ ] 處理 active branch 未合併（回 `framer_branch_conflict`）
- [ ] **本機 Grok Bot 關閉** 下測試
- [ ] 成功後擴到 25 個 project

**驗收**：本機無 Grok Bot，按批准後 Framer 公開頁 ALT 改變。

---

## Phase 3 · 路由與 UI

- [ ] `executeGrokbotFill` 路由：
  - Shopify credential → direct
  - Framer OAuth → direct
  - 以上失敗 → 可選 Grok queue fallback
- [ ] 站點卡片標示：`API 已連接`／`需要 OAuth`／`branch 未合併`／`無 CMS`
- [ ] 批准按鈕 disabled：無 credential／無 CMS／死站
- [ ] 每張圖即時結果；不再靠 task poll
- [ ] feature flag `ALT_DIRECT_FILL_ENABLED`

**驗收**：UI 清楚顯示每站能否 direct；不能的站不會假裝可填。

---

## Phase 4 · 批量與失敗演練

- [ ] 全選批量：3 Shopify + 2 Framer
- [ ] 401／403／429／conflict／branch 五種失敗
- [ ] partial 結果與重試
- [ ] 本機 Grok Bot 全程關閉
- [ ] 頁面顯示每張圖原因，不卡 running

**驗收**：批量部分成功可重試；失敗有原因；無 task 卡死。

---

## Phase 5 · Readdy／24/7 worker

- [ ] 確認 Readdy API；有 API 就接 direct
- [ ] 無 API → VPS worker（Playwright / persistent Chrome session）
- [ ] worker 不依賴本機
- [ ] worker 任務／結果寫入 Supabase
- [ ] Grok queue 只作 fallback

**驗收**：Readdy 6 站在本機關閉下仍可填，或有明確「不支援」狀態。

---

## 測試

- [ ] `node scripts/run-alt-grokbot-test.ts`
- [ ] `tsc --noEmit`（ALT 檔案零錯）
- [ ] Shopify canary
- [ ] Framer canary
- [ ] 批量 canary
- [ ] 失敗演練
- [ ] 本機 Grok Bot 全程關閉

---

## 上線／回滾

- [ ] 配置 Shopify app credentials
- [ ] 部署 Edge Function
- [ ] 部署前端
- [ ] 1 店 canary
- [ ] 批量 OAuth
- [ ] 全量 canary
- [ ] 回滾：feature flag 關閉 direct，切回 Grok queue
- [ ] Edge Function 回上一個 version

---

## 完成定義（DoD）

- [ ] 本機 Grok Bot 完全關閉，按批准仍能寫入 Shopify
- [ ] 本機 Grok Bot 完全關閉，按批准仍能寫入 Framer
- [ ] 單張／全選批量／逐個勾選都走 direct
- [ ] 每張圖有結果與原因
- [ ] 無 CMS／死站不可批准
- [ ] 不再需要喚醒雲端電腦
- [ ] Grok queue 只作 fallback
