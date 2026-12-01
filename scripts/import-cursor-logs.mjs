#!/usr/bin/env node
/**
 * Import Cursor Composer/Agent history into QMS 每日指令記錄.
 *
 * Cursor keeps no export file; the main chat data lives in the VS Code global
 * state SQLite at `%APPDATA%\Cursor\User\globalStorage\state.vscdb`:
 *   - table `composerHeaders`   → one row per conversation (id, workspace, times)
 *   - key   `composerData:<id>` → conversation JSON (name, modelConfig, workspace)
 *   - key   `bubbleId:<id>:<bid>` → one message; `type: 1` is the user prompt
 *     (`text`, `createdAt`, `modelInfo.modelName`), `type: 2` is the assistant.
 * A user bubble is one command. Cursor records no token/cost locally, so those
 * stay empty; the model comes from `modelConfig.modelName`.
 *
 * Usage:
 *   $env:MPS_DEV_COMMAND_LOG_SECRET = "<secret>"
 *   node import-cursor-logs.mjs --email me@chifung.net --project <MPS 專案絕對目錄> --dry-run
 *   node import-cursor-logs.mjs --email me@chifung.net --project <MPS 專案絕對目錄>
 *
 * Options: --db <state.vscdb> --project <text> --archived --since --until
 *          --model-fallback <name> --limit --batch --url --apikey --dry-run
 */

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { isProjectPath } from "./development-log-project.mjs";

const DEFAULT_URL = process.env.MPS_DEV_COMMAND_LOG_URL;
const DEFAULT_APIKEY = process.env.MPS_DEV_COMMAND_LOG_APIKEY;

function defaultDb() {
  const appData = process.env.APPDATA || join(homedir(), "AppData", "Roaming");
  return join(appData, "Cursor", "User", "globalStorage", "state.vscdb");
}

function toMs(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return value < 1e12 ? value * 1000 : value;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function hkDate(ms) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(ms));
}

/** Build ingest records from one composer + its parsed bubbles. Pure → testable. */
export function buildRecords(composer, bubbles, { email, modelFallback = null } = {}) {
  const ordered = [...bubbles].sort((a, b) => (a.createdAtMs ?? 0) - (b.createdAtMs ?? 0));
  const records = [];
  for (let index = 0; index < ordered.length; index += 1) {
    const bubble = ordered[index];
    if (bubble.type !== 1) continue;
    const text = String(bubble.text ?? "").trim();
    if (!text) continue;
    const startedMs = bubble.createdAtMs;
    if (!bubble.bubbleId || !Number.isFinite(startedMs)) continue;
    let completedMs = null;
    for (let next = index + 1; next < ordered.length && ordered[next].type !== 1; next += 1) {
      if (ordered[next].type === 2 && ordered[next].createdAtMs >= startedMs) completedMs = ordered[next].createdAtMs;
    }
    if (completedMs === null) continue;
    const model = bubble.modelName || composer.model || modelFallback || null;
    const inputTokens = Number(bubble.inputTokens) > 0 ? Number(bubble.inputTokens) : null;
    const outputTokens = Number(bubble.outputTokens) > 0 ? Number(bubble.outputTokens) : null;
    records.push({
      externalId: `cursor:${composer.composerId}:${bubble.bubbleId}`,
      developerEmail: email,
      instructionText: text.slice(0, 20000),
      taskReference: (composer.name || composer.composerId).slice(0, 300),
      model: model ? String(model).slice(0, 200) : null,
      status: completedMs ? "completed" : "running",
      startedAt: new Date(startedMs).toISOString(),
      completedAt: completedMs ? new Date(completedMs).toISOString() : null,
      inputTokens,
      cachedInputTokens: null,
      outputTokens,
      creditsUsed: null,
      costUsd: null,
      resultSummary: null,
      failureReason: null,
      durationSeconds: completedMs ? Math.max(0, Math.round((completedMs - startedMs) / 1000)) : null,
    });
  }
  return records;
}

/**
 * `.code-workspace` / workspace.json 檔案 → folders[] 路徑。
 * 新版 Cursor 嘅 `workspaceIdentifier` 唔再直接俾專案路徑，只有
 * `configPath`（指去 `*.code-workspace`），要先讀檔先知實際 folder。
 */
const workspaceFileCache = new Map();
function resolveWorkspaceFile(fsPath) {
  const key = String(fsPath);
  if (workspaceFileCache.has(key)) return workspaceFileCache.get(key);
  let folders = [];
  try {
    const location = key.startsWith("file:") ? fileURLToPath(key) : key;
    const raw = readFileSync(location, "utf8");
    const parsed = JSON.parse(raw);
    const paths = (parsed.folders ?? [])
      .map((folder) => folder.path ? resolve(dirname(location), folder.path) : folder.uri)
      .filter(Boolean);
    folders = paths;
  } catch {
    // unreadable / missing file → no folder info
  }
  workspaceFileCache.set(key, folders);
  return folders;
}

function readComposers(db) {
  const headers = db.prepare('select composerId, createdAt, lastUpdatedAt, isArchived from "composerHeaders"').all();
  const composers = [];
  for (const header of headers) {
    const dataRow = db.prepare("select value from cursorDiskKV where key = ?").get(`composerData:${header.composerId}`);
    if (!dataRow) continue;
    let data;
    try { data = JSON.parse(dataRow.value); } catch { continue; }
    const identifier = data.workspaceIdentifier ?? {};
    const uri = identifier.uri ?? {};
    const configPath = identifier.configPath?.fsPath ?? identifier.configPath?.path ?? null;
    const parts = [
      typeof identifier === "string" ? identifier : "",
      identifier.id,
      identifier.name,
      typeof uri === "string" ? uri : "",
      uri.fsPath,
      uri.external,
      uri.path,
      ...(configPath ? resolveWorkspaceFile(configPath) : []),
    ].filter(Boolean).map(String);
    composers.push({
      composerId: header.composerId,
      name: data.name ?? "",
      model: data.modelConfig?.modelName ?? null,
      paths: parts,
      createdAt: toMs(header.createdAt ?? data.createdAt),
      lastUpdatedMs: toMs(header.lastUpdatedAt ?? data.lastUpdatedAt),
      isArchived: Boolean(header.isArchived),
    });
  }
  return composers;
}

function readBubbles(db, composerId) {
  const rows = db.prepare("select value from cursorDiskKV where key like ?").all(`bubbleId:${composerId}:%`);
  const bubbles = [];
  for (const row of rows) {
    let data;
    try { data = JSON.parse(row.value); } catch { continue; }
    bubbles.push({
      bubbleId: data.bubbleId ?? "",
      type: data.type,
      text: data.text ?? "",
      createdAtMs: toMs(data.createdAt),
      modelName: data.modelInfo?.modelName ?? null,
      inputTokens: data.tokenCount?.inputTokens ?? null,
      outputTokens: data.tokenCount?.outputTokens ?? null,
    });
  }
  return bubbles;
}

async function postBatch(url, apikey, secret, batch) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", apikey, "x-mps-dev-log-secret": secret },
    body: JSON.stringify({ action: "ingest_import", records: batch }),
  });
  if (!response.ok) throw new Error(`上傳失敗 HTTP ${response.status}`);
  return response.json();
}

async function main() {
  const { values: args } = parseArgs({
    options: {
      db: { type: "string" },
      email: { type: "string" },
      project: { type: "string" },
      archived: { type: "boolean", default: false },
      "model-fallback": { type: "string", default: "" },
      since: { type: "string" },
      until: { type: "string" },
      limit: { type: "string" },
      batch: { type: "string", default: "200" },
      url: { type: "string", default: DEFAULT_URL },
      apikey: { type: "string", default: DEFAULT_APIKEY },

      "dry-run": { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
    allowPositionals: false,
  });

  const email = args.email?.trim().toLowerCase();
  const secret = process.env.MPS_DEV_COMMAND_LOG_SECRET ?? "";
  const dryRun = args["dry-run"];
  if (args.help || !email) {
    console.log(
      [
        "node import-cursor-logs.mjs --email <MPS email> [options]",
        "  --project <MPS 專案絕對目錄>  只匯入 workspace 路徑含此文字的 composer",
        "  --db <state.vscdb>         預設 %APPDATA%\\Cursor\\User\\globalStorage\\state.vscdb",
        "  --archived                 連同已封存 composer",
        "  --since/--until YYYY-MM-DD 香港日期範圍",
        "  --model-fallback <name>    composer 無 model 時的標籤",
        "  --limit/--batch/--dry-run",
        "Secret 由 MPS_DEV_COMMAND_LOG_SECRET 提供。",
        "注意：請先完全關閉 Cursor，否則 state.vscdb 可能被鎖。",
      ].join("\n"),
    );
    process.exit(args.help ? 0 : 1);
  }
  if (!args.project || !isProjectPath(args.project, args.project)) {
    console.error("--project 必須為 MPS 專案的絕對目錄。");
    process.exit(1);
  }
  if (!dryRun && (!secret || !args.url || !args.apikey)) {
    console.error("請設定 MPS_DEV_COMMAND_LOG_URL、MPS_DEV_COMMAND_LOG_APIKEY 及 MPS_DEV_COMMAND_LOG_SECRET。");
    process.exit(1);
  }

  const dbPath = args.db || defaultDb();
  if (!existsSync(dbPath)) {
    console.error(`找不到 state.vscdb：${dbPath}`);
    process.exit(1);
  }

  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
  } catch (error) {
    console.error(`無法開啟 ${dbPath}（請先關閉 Cursor）：${error.message}`);
    process.exit(1);
  }

  const composers = readComposers(db);
  const records = [];
  let matched = 0;
  for (const composer of composers) {
    if (composer.isArchived && !args.archived) continue;
    const paths = composer.paths.filter(path => isProjectPath(path, path) || path.startsWith("file:"));
    if (!paths.some(path => isProjectPath(path, args.project)) || paths.some(path => !isProjectPath(path, args.project))) continue;
    matched += 1;
    const bubbles = readBubbles(db, composer.composerId);
    records.push(...buildRecords(composer, bubbles, { email, modelFallback: args["model-fallback"] || null }));
  }
  db.close();

  const filtered = records.filter((record) => {
    const date = hkDate(new Date(record.startedAt).getTime());
    if (args.since && date < args.since) return false;
    if (args.until && date > args.until) return false;
    return true;
  });
  filtered.sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt));
  const limit = args.limit ? Math.max(0, Number(args.limit)) : Infinity;
  const sliced = filtered.slice(0, limit === Infinity ? filtered.length : limit);

  console.log(`state.vscdb：${dbPath}`);
  console.log(`composer 總數：${composers.length}｜符合專案：${matched}｜可匯入指令：${sliced.length}`);
  if (dryRun) {
    console.log("\n[dry-run] 未上傳。");
    return;
  }
  if (!sliced.length) {
    console.log("沒有可上傳的記錄。");
    return;
  }

  const batchSize = Math.max(1, Math.min(500, Number(args.batch) || 200));
  let inserted = 0;
  let skippedExisting = 0;
  let rejected = 0;
  const rejections = [];
  for (let offset = 0; offset < sliced.length; offset += batchSize) {
    const result = await postBatch(args.url, args.apikey, secret, sliced.slice(offset, offset + batchSize));
    inserted += Number(result.inserted) || 0;
    skippedExisting += Number(result.skipped) || 0;
    rejected += Number(result.rejected) || 0;
    if (Array.isArray(result.rejections)) rejections.push(...result.rejections);
    console.log(`上傳 ${Math.min(offset + batchSize, sliced.length)}/${sliced.length} → inserted ${inserted}, skipped ${skippedExisting}, rejected ${rejected}`);
  }
  console.log(`\n完成：inserted ${inserted}, skipped（已存在） ${skippedExisting}, rejected ${rejected}`);
  for (const item of rejections.slice(0, 5)) console.log(`  拒絕 #${item.index} ${item.error}`);
  if (rejected > 0) process.exitCode = 2;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((error) => {
    console.error(`失敗：${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
}
