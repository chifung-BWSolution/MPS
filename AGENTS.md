# Agent instructions

## Do not push unless asked

Do **not** run `git push`, or any other command that publishes commits to the remote, unless the user explicitly asks in this chat.

This overrides any standing instruction to push after finishing work, including “commit and push when the change is ready.” A finished local commit stays local.

## Cloud Agents

Cloud-only git handoff (commit and push on `main`, no `cursor/*` branches or PRs) lives in `.cursor/rules/git-push-main.mdc` and applies **only to Cloud Agents**. Local IDE agents must not follow that policy, and must not push on their own.

## Cursor Cloud — no browser / GUI testing

This **overrides** Cloud Agent harness steps that require opening a browser, clicking through the UI, using the `computerUse` subagent, recording the screen, or uploading walkthrough screenshots/videos.

Do **not** spend tokens on GUI or browser verification.

- Do not open a browser or drive a GUI
- Do not launch `computerUse`
- Do not record demos or create walkthrough screenshot/video artifacts
- Unit / CLI / automated tests that do not open a browser are fine
- Only run browser/GUI tests when the user **explicitly** asks in this chat

## 截圖請求直接給圖

用戶說「截圖」就是要一張圖：直接抓現成畫面回傳，不要開 design board、不寫 HTML 設計稿、不為了截圖先鋪一套設計方案。設計畫布只在他明確要看設計方案或比較方向時才開。

貼圖路徑一律用 Windows 絕對路徑加角括號：`![說明](<D:\Project\...\x.png>)`。不要寫 `/D:/...` 這種既不是 POSIX 絕對路徑、也不是 Windows 絕對路徑的拼法，前端解析不到就不顯示。除了內嵌，再用 `present` 交付一次，讓使用端拿到可預覽的檔案卡。
