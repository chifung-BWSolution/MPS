#!/usr/bin/env node
/**
 * Generic uploader for QMS 每日指令記錄 — accepts JSON / JSONL / CSV from any tool.
 *
 * Unlike `import-command-logs.mjs` (which reads the local opencode SQLite DB),
 * this script turns an exported JSON / JSONL / CSV file into `ingest_import`
 * records and uploads them in batches. Column names are auto-mapped from common
 * English and Chinese headers; re-running is idempotent through the server-side
 * `ON CONFLICT (developer_auth_user_id, external_id)` guard (a synthetic
 * external id is derived from the content when the source has none).
 *
 * Usage (from any folder with Node 18+):
 *   $env:MPS_DEV_COMMAND_LOG_SECRET = "<secret>"
 *   node upload-command-logs.mjs --file logs.json --email me@chifung.net --dry-run
 *   node upload-command-logs.mjs --file logs.csv  --email me@chifung.net
 *
 * Options:
 *   --file <path>       JSON / JSONL / CSV file (required)
 *   --email <addr>      default developer email when a row omits it
 *   --format json|csv    override auto-detection
 *   --project <text>     optional label prefixed to generated external ids
 *   --map '<json>'       extra header→field mappings, e.g. '{"我的欄":"instructionText"}'
 *   --limit <n>          only map/upload the first n rows
 *   --batch <n>          records per request (default 200, max 500)
 *   --dry-run            map and print a sample without uploading
 *   --url / --apikey / --secret   override endpoint defaults
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const DEFAULT_URL = process.env.MPS_DEV_COMMAND_LOG_URL;
const DEFAULT_APIKEY = process.env.MPS_DEV_COMMAND_LOG_APIKEY;

const TARGETS = [
  "externalId", "developerEmail", "instructionText", "taskReference", "model", "status",
  "startedAt", "completedAt", "durationSeconds", "inputTokens", "cachedInputTokens",
  "outputTokens", "creditsUsed", "costUsd", "resultSummary", "failureReason",
];

const ALIASES = {
  externalId: ["externalid", "id", "sourceid", "recordid", "外部編號", "來源編號", "編號"],
  developerEmail: ["developeremail", "email", "account", "useremail", "電郵", "郵箱", "帳號", "程式員電郵"],
  instructionText: ["instructiontext", "instruction", "prompt", "command", "text", "message", "content", "指令", "指令字眼", "內容"],
  taskReference: ["taskreference", "task", "thread", "job", "工作編號", "任務", "工作"],
  model: ["model", "modelid", "模型"],
  status: ["status", "狀態"],
  startedAt: ["startedat", "start", "started", "starttime", "createdat", "created", "時間", "開始時間", "開始"],
  completedAt: ["completedat", "end", "ended", "endtime", "finishedat", "完成時間", "結束時間", "完成"],
  durationSeconds: ["durationseconds", "duration", "elapsedseconds", "elapsed", "所需時間", "耗時", "用時", "時長"],
  inputTokens: ["inputtokens", "input", "prompttokens", "輸入token", "輸入"],
  cachedInputTokens: ["cachedinputtokens", "cachedinput", "cacheread", "cachedtokens", "快取輸入token", "快取"],
  outputTokens: ["outputtokens", "output", "completiontokens", "輸出token", "輸出"],
  creditsUsed: ["creditsused", "credits", "credit", "點數"],
  costUsd: ["costusd", "cost", "usd", "price", "成本", "費用"],
  resultSummary: ["resultsummary", "result", "summary", "outputtext", "結果", "結果摘要"],
  failureReason: ["failurereason", "failure", "error", "errormessage", "失敗原因", "錯誤"],
};

const normalizeKey = (value) => String(value ?? "").toLowerCase().replace(/[\s_-]/g, "");

const ALIAS_LOOKUP = (() => {
  const lookup = new Map();
  for (const [target, aliases] of Object.entries(ALIASES)) {
    lookup.set(normalizeKey(target), target);
    for (const alias of aliases) lookup.set(normalizeKey(alias), target);
  }
  return lookup;
})();

/** RFC-4180-ish delimited parser: quoted fields, escaped quotes, embedded newlines. */
export function parseDelimited(text) {
  const clean = text.replace(/^\uFEFF/, "");
  const rows = [];
  let field = "";
  let row = [];
  let inQuotes = false;
  for (let index = 0; index < clean.length; index += 1) {
    const char = clean[index];
    if (inQuotes) {
      if (char === '"') {
        if (clean[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((line) => !(line.length === 1 && line[0].trim() === ""));
}

/** CSV text → array of objects keyed by the header row. */
export function csvToObjects(text) {
  const rows = parseDelimited(text);
  if (!rows.length) return [];
  const headers = rows[0].map((header) => header.trim());
  return rows.slice(1).map((line) => {
    const object = {};
    headers.forEach((header, index) => {
      if (header) object[header] = line[index] ?? "";
    });
    return object;
  });
}

export function parseJsonRecords(text) {
  const trimmed = text.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) return parsed;
    for (const key of ["records", "data", "rows", "items", "logs"]) {
      if (Array.isArray(parsed[key])) return parsed[key];
    }
    return [parsed];
  } catch {
    // Not a single JSON document → treat as JSONL / NDJSON (one object per line).
    return trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }
}

export function detectFormat(path, text) {
  const extension = extname(path).toLowerCase();
  if (extension === ".json") return "json";
  if (extension === ".jsonl" || extension === ".ndjson") return "jsonl";
  if (extension === ".csv" || extension === ".tsv") return "csv";
  const head = text.trimStart()[0];
  return head === "[" || head === "{" ? "json" : "csv";
}

function parseNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const cleaned = String(value).replace(/[^0-9.\-]/g, "");
  if (cleaned === "" || cleaned === "-" || cleaned === ".") return null;
  const number = Number(cleaned);
  return Number.isFinite(number) ? number : null;
}

function normalizeStatus(value) {
  const text = String(value ?? "").trim().toLowerCase();
  if (!text) return null;
  if (["completed", "complete", "done", "success", "finished", "已完成", "完成"].includes(text)) return "completed";
  if (["failed", "fail", "error", "失敗", "錯誤"].includes(text)) return "failed";
  if (["cancelled", "canceled", "cancel", "取消"].includes(text)) return "cancelled";
  if (["running", "in_progress", "inprogress", "執行中", "進行中"].includes(text)) return "running";
  return null;
}

function toIsoTime(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" || /^\d+$/.test(String(value).trim())) {
    let ms = Number(String(value).trim());
    if (ms < 1e12) ms *= 1000; // seconds → ms
    return new Date(ms).toISOString();
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function syntheticId(email, startedAt, instructionText) {
  return createHash("sha1").update(`${email}|${startedAt}|${instructionText}`).digest("hex").slice(0, 24);
}

/** Map arbitrary source rows to the ingest_import record shape. Returns { records, skipped }. */
export function mapRecords(rawRows, { defaultEmail = "", project = "", extraMap = {} } = {}) {
  const overrides = new Map();
  for (const [source, target] of Object.entries(extraMap)) {
    if (TARGETS.includes(target)) overrides.set(normalizeKey(source), target);
  }

  const records = [];
  const skipped = [];
  rawRows.forEach((raw, index) => {
    if (!raw || typeof raw !== "object") {
      skipped.push({ index: index + 1, reason: "not_object" });
      return;
    }
    const mapped = { developerEmail: defaultEmail || "" };
    for (const [key, value] of Object.entries(raw)) {
      const target = overrides.get(normalizeKey(key)) ?? ALIAS_LOOKUP.get(normalizeKey(key));
      if (target && (mapped[target] === undefined || mapped[target] === "" || mapped[target] === null)) {
        mapped[target] = value;
      }
    }

    const instruction = String(mapped.instructionText ?? "").trim();
    const email = String(mapped.developerEmail ?? "").trim().toLowerCase();
    if (!instruction) {
      skipped.push({ index: index + 1, reason: "missing_instruction" });
      return;
    }
    if (!email || !email.includes("@")) {
      skipped.push({ index: index + 1, reason: "missing_email" });
      return;
    }

    const startedAt = toIsoTime(mapped.startedAt);
    if (!startedAt) {
      skipped.push({ index: index + 1, reason: "missing_start_time" });
      return;
    }
    let completedAt = toIsoTime(mapped.completedAt);
    const duration = parseNumber(mapped.durationSeconds);
    if (!completedAt && duration !== null && duration >= 0) {
      completedAt = new Date(new Date(startedAt).getTime() + duration * 1000).toISOString();
    }
    const status = normalizeStatus(mapped.status) ?? (completedAt ? "completed" : "running");
    if (completedAt && completedAt < startedAt) {
      skipped.push({ index: index + 1, reason: "invalid_completion_time" });
      return;
    }

    const externalId = String(mapped.externalId ?? "").trim()
      || `${project ? project + ":" : ""}gen:${syntheticId(email, startedAt, instruction)}`;

    records.push({
      externalId,
      developerEmail: email,
      instructionText: instruction.slice(0, 20000),
      taskReference: mapped.taskReference ? String(mapped.taskReference).slice(0, 300) : null,
      model: mapped.model ? String(mapped.model).slice(0, 200) : null,
      status,
      startedAt,
      completedAt,
      inputTokens: parseNumber(mapped.inputTokens),
      cachedInputTokens: parseNumber(mapped.cachedInputTokens),
      outputTokens: parseNumber(mapped.outputTokens),
      creditsUsed: parseNumber(mapped.creditsUsed),
      costUsd: parseNumber(mapped.costUsd),
      resultSummary: mapped.resultSummary ? String(mapped.resultSummary).slice(0, 5000) : null,
      failureReason: mapped.failureReason ? String(mapped.failureReason).slice(0, 2000) : null,
    });
  });
  return { records, skipped };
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
      file: { type: "string" },
      email: { type: "string" },
      format: { type: "string" },
      project: { type: "string" },
      map: { type: "string" },
      limit: { type: "string" },
      batch: { type: "string", default: "200" },
      url: { type: "string", default: DEFAULT_URL },
      apikey: { type: "string", default: DEFAULT_APIKEY },

      "dry-run": { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
    allowPositionals: false,
  });

  if (args.help || !args.file) {
    console.log(
      [
        "node upload-command-logs.mjs --file <logs.json|logs.jsonl|logs.csv> [options]",
        "  --email <addr>   每列冇電郵時使用的預設程式員電郵",
        "  --format json|csv  覆寫自動偵測",
        "  --project <text>  加在自動產生 external id 前的標籤",
        "  --map '{\"來源欄名\":\"instructionText\"}'  額外欄位對應",
        "  --limit <n> / --batch <n> / --dry-run",
        "Secret 由環境變數 MPS_DEV_COMMAND_LOG_SECRET 提供。",
      ].join("\n"),
    );
    process.exit(args.help ? 0 : 1);
  }

  const secret = process.env.MPS_DEV_COMMAND_LOG_SECRET ?? "";
  const dryRun = args["dry-run"];
  if (!dryRun && (!secret || !args.url || !args.apikey)) {
    console.error("請設定 MPS_DEV_COMMAND_LOG_URL、MPS_DEV_COMMAND_LOG_APIKEY 及 MPS_DEV_COMMAND_LOG_SECRET。");
    process.exit(1);
  }

  let extraMap = {};
  if (args.map) {
    try {
      extraMap = JSON.parse(args.map);
    } catch {
      console.error("--map 必須是 JSON 物件，例如 '{\"我的欄\":\"instructionText\"}'");
      process.exit(1);
    }
  }

  const text = readFileSync(args.file, "utf8");
  let format = args.format ?? detectFormat(args.file, text);
  if (format === "jsonl") format = "json";
  const rawRows = format === "csv" ? csvToObjects(text) : parseJsonRecords(text);

  const limit = args.limit ? Math.max(0, Number(args.limit)) : Infinity;
  const sliced = rawRows.slice(0, limit === Infinity ? rawRows.length : limit);

  const { records, skipped } = mapRecords(sliced, {
    defaultEmail: args.email?.trim().toLowerCase() ?? "",
    project: args.project ?? "",
    extraMap,
  });

  console.log(`來源：${args.file}（${format.toUpperCase()}）`);
  console.log(`讀取列數：${rawRows.length}｜已處理：${sliced.length}｜可上傳：${records.length}｜跳過：${skipped.length}`);
  if (skipped.length) {
    const reasons = skipped.reduce((acc, item) => ({ ...acc, [item.reason]: (acc[item.reason] ?? 0) + 1 }), {});
    console.log(`跳過原因：${JSON.stringify(reasons)}`);
    console.log(`跳過樣本：${JSON.stringify(skipped.slice(0, 5))}`);
  }

  if (dryRun) {
    console.log("\n[dry-run] 未上傳。");
    return;
  }
  if (!records.length) {
    console.log("沒有可上傳的記錄。");
    return;
  }

  const batchSize = Math.max(1, Math.min(500, Number(args.batch) || 200));
  let inserted = 0;
  let skippedExisting = 0;
  let rejected = 0;
  const rejections = [];
  for (let offset = 0; offset < records.length; offset += batchSize) {
    const result = await postBatch(args.url, args.apikey, secret, records.slice(offset, offset + batchSize));
    inserted += Number(result.inserted) || 0;
    skippedExisting += Number(result.skipped) || 0;
    rejected += Number(result.rejected) || 0;
    if (Array.isArray(result.rejections)) rejections.push(...result.rejections);
    console.log(`上傳 ${Math.min(offset + batchSize, records.length)}/${records.length} → inserted ${inserted}, skipped ${skippedExisting}, rejected ${rejected}`);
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
