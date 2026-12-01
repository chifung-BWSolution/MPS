#!/usr/bin/env node
/**
 * Import existing developer-tool command history into QMS 每日指令記錄.
 *
 * Source: the local opencode SQLite database. One QMS command = one user
 * message; its completion time / token usage / cost are aggregated from the
 * assistant replies of that turn (assistant messages share the user message id
 * as `parentID`). Each record is deduped server-side by external id
 * (`opencode:<message id>`), so re-running is safe.
 *
 * Usage (from the repo root):
 *   $env:MPS_DEV_COMMAND_LOG_SECRET = "<secret>"
 *   node scripts/import-command-logs.mjs --email you@bwteam-quote.com --dry-run
 *   node scripts/import-command-logs.mjs --email you@bwteam-quote.com
 *   # options: --since 2026-09-01 --until 2026-09-30 --project <MPS 專案絕對目錄>
 *   #          --limit 200 --batch 200 --db <path> --url <fn url> --apikey <key>
 *
 * The MPS email must belong to an approved, active staff account; the backend
 * resolves the developer server-side and rejects unknown emails.
 */

import { DatabaseSync } from "node:sqlite";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { isProjectPath } from "./development-log-project.mjs";

const DEFAULT_DB = join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "opencode", "opencode.db");
const DEFAULT_URL = process.env.MPS_DEV_COMMAND_LOG_URL;
const DEFAULT_APIKEY = process.env.MPS_DEV_COMMAND_LOG_APIKEY;

const { values: args } = parseArgs({
  options: {
    db: { type: "string", default: DEFAULT_DB },
    url: { type: "string", default: DEFAULT_URL },
    apikey: { type: "string", default: DEFAULT_APIKEY },

    email: { type: "string" },
    since: { type: "string" },
    until: { type: "string" },
    project: { type: "string" },
    limit: { type: "string" },
    batch: { type: "string", default: "200" },
    "dry-run": { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
  allowPositionals: false,
});

if (args.help) {
  console.log(
    [
      "node scripts/import-command-logs.mjs --email <MPS email> [options]",
      "  --since YYYY-MM-DD   只匯入此香港日期或之後的指令",
      "  --until YYYY-MM-DD   只匯入此香港日期或之前的指令",
      "  --project <text>     只匯入 session 目錄包含此文字的指令",
      "  --limit <n>          最多匯入 n 條（方便先試細量）",
      "  --batch <n>          每批上傳筆數（預設 200，上限 500）",
      "  --dry-run            只顯示對應結果，不上傳",
      "",
      "Secret 由環境變數 MPS_DEV_COMMAND_LOG_SECRET 提供。",
    ].join("\n"),
  );
  process.exit(0);
}

const email = args.email?.trim().toLowerCase();
const secret = process.env.MPS_DEV_COMMAND_LOG_SECRET ?? "";
const dryRun = args["dry-run"];
const batchSize = Math.max(1, Math.min(500, Number(args.batch) || 200));
const limit = args.limit ? Math.max(0, Number(args.limit)) : Infinity;

if (!dryRun && !email) {
  console.error("缺少 --email：請提供要歸屬的 MPS 程式員電郵。");
  process.exit(1);
}
if (!args.project || !isProjectPath(args.project, args.project)) {
  console.error("--project 必須為 MPS 專案的絕對目錄。");
  process.exit(1);
}
if (!dryRun && (!secret || !args.url || !args.apikey)) {
  console.error("請設定 MPS_DEV_COMMAND_LOG_URL、MPS_DEV_COMMAND_LOG_APIKEY 及 MPS_DEV_COMMAND_LOG_SECRET。");
  process.exit(1);
}
if (!email) {
  console.warn("[dry-run] 未提供 --email，記錄將以 placeholder@example.com 顯示。");
}

function hkDate(ms) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

function toIso(ms) {
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function parseModel(raw) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const provider = parsed.providerID ?? parsed.provider;
    const id = parsed.modelID ?? parsed.id;
    if (provider && id) return `${provider}/${id}`;
    return id ?? provider ?? null;
  } catch {
    return String(raw).slice(0, 200);
  }
}

const db = new DatabaseSync(args.db, { readOnly: true });

const sessions = db
  .prepare("select id, title, slug, directory, model, time_created from session order by time_created asc")
  .all();

const records = [];
let scannedTurns = 0;
let skippedEmpty = 0;
let skippedOutOfRange = 0;
let skippedProject = 0;

for (const session of sessions) {
  if (!isProjectPath(session.directory, args.project)) {
    skippedProject += 1;
    continue;
  }

  const userMessages = db
    .prepare("select id, time_created, data from message where session_id = ? and json_extract(data, '$.role') = 'user' order by time_created asc")
    .all(session.id);
  if (!userMessages.length) continue;

  const assistantMessages = db
    .prepare("select id, data from message where session_id = ? and json_extract(data, '$.role') = 'assistant' order by time_created asc")
    .all(session.id);

  const textByMessage = new Map();
  for (const part of db
    .prepare("select message_id, data from part where session_id = ? and json_extract(data, '$.type') = 'text'")
    .all(session.id)) {
    const text = JSON.parse(part.data).text ?? "";
    if (!text) continue;
    textByMessage.set(part.message_id, (textByMessage.get(part.message_id) ?? "") + text);
  }

  const turnByUser = new Map();
  for (const assistant of assistantMessages) {
    const data = JSON.parse(assistant.data);
    if (!data.parentID) continue;
    const assistantId = assistant.id;
    const turn = turnByUser.get(data.parentID) ?? {
      completedAt: null,
      input: 0,
      cached: 0,
      output: 0,
      cost: 0,
      hasError: false,
      lastText: "",
      model: null,
    };
    const completed = data.time?.completed;
    if (Number.isFinite(completed)) turn.completedAt = Math.max(turn.completedAt ?? 0, completed);
    turn.input += Number(data.tokens?.input) || 0;
    turn.cached += Number(data.tokens?.cache?.read) || 0;
    turn.output += Number(data.tokens?.output) || 0;
    if (typeof data.cost === "number" && Number.isFinite(data.cost)) {
      turn.cost += data.cost;
      turn.hasCost = true;
    }
    if (data.finish === "error") turn.hasError = true;
    if (data.modelID) turn.model = `${data.providerID ?? "unknown"}/${data.modelID}`;
    const text = textByMessage.get(assistantId) ?? "";
    if (text) turn.lastText = text;
    turnByUser.set(data.parentID, turn);
  }

  for (const message of userMessages) {
    scannedTurns += 1;
    const userData = JSON.parse(message.data);
    const started = userData.time?.created ?? message.time_created;
    const businessDate = hkDate(started);
    if (args.since && businessDate < args.since) {
      skippedOutOfRange += 1;
      continue;
    }
    if (args.until && businessDate > args.until) {
      skippedOutOfRange += 1;
      continue;
    }

    const instruction = (textByMessage.get(message.id) ?? "").trim();
    if (!instruction) {
      skippedEmpty += 1;
      continue;
    }

    const turn = turnByUser.get(message.id);
    const hasReply = Boolean(turn);
    if (!hasReply || !turn.completedAt) continue;
    const status = turn.hasError ? "failed" : "completed";
    const startedAt = toIso(started);
    const completedAt = toIso(turn.completedAt);
    const model =
      turn?.model ??
      parseModel(userData.model ? JSON.stringify(userData.model) : session.model) ??
      parseModel(session.model);

    records.push({
      externalId: `opencode:${message.id}`,
      developerEmail: email ?? "placeholder@example.com",
      instructionText: instruction,
      taskReference: (session.title || session.slug || session.id).slice(0, 300),
      model,
      status,
      startedAt,
      completedAt,
      inputTokens: hasReply ? turn.input : null,
      cachedInputTokens: hasReply ? turn.cached : null,
      outputTokens: hasReply ? turn.output : null,
      costUsd: turn.hasCost ? Number(turn.cost.toFixed(6)) : null,
      resultSummary: hasReply && turn.lastText ? turn.lastText.slice(0, 5000) : null,
      failureReason: !hasReply ? "no_assistant_completion" : turn.hasError ? "assistant_error" : null,
    });

    if (records.length >= limit) break;
  }
  if (records.length >= limit) break;
}

console.log(
  [
    `Sessions: ${sessions.length}（跳過 ${skippedProject} 個不符合 --project）`,
    `使用者指令 turns: ${scannedTurns}`,
    `可匯入: ${records.length}`,
    `跳過（無文字）: ${skippedEmpty}`,
    `跳過（日期範圍外）: ${skippedOutOfRange}`,
  ].join("\n"),
);


if (dryRun) {
  console.log("\n[dry-run] 未上傳任何記錄。");
  db.close();
  process.exit(0);
}

async function postBatch(batch) {
  const response = await fetch(args.url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      apikey: args.apikey,
      "x-mps-dev-log-secret": secret,
    },
    body: JSON.stringify({ action: "ingest_import", records: batch }),
  });
  if (!response.ok) throw new Error(`上傳失敗 HTTP ${response.status}`);
  return response.json();
}

let inserted = 0;
let skipped = 0;
let rejected = 0;
const rejectionSamples = [];

for (let offset = 0; offset < records.length; offset += batchSize) {
  const batch = records.slice(offset, offset + batchSize);
  const result = await postBatch(batch);
  inserted += Number(result.inserted) || 0;
  skipped += Number(result.skipped) || 0;
  rejected += Number(result.rejected) || 0;
  if (Array.isArray(result.rejections)) rejectionSamples.push(...result.rejections);
  console.log(`上傳 ${Math.min(offset + batchSize, records.length)}/${records.length} → inserted ${inserted}, skipped ${skipped}, rejected ${rejected}`);
}

console.log(`\n完成：inserted ${inserted}, skipped（已存在） ${skipped}, rejected ${rejected}`);
if (rejectionSamples.length) {
  console.log("被拒絕樣本：");
  for (const item of rejectionSamples.slice(0, 5)) console.log(`  #${item.index} ${item.error}`);
  if (rejected > 0) process.exitCode = 2;
}

db.close();
