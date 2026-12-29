import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  corsHeaders,
  isFramerSessionLimitError,
  jsonResponse,
  requireUser,
  SUPABASE_SERVICE_ROLE_KEY,
  SUPABASE_URL,
  supabaseAdmin,
} from "../_shared/framer-mcp.ts";
import { assembleReaddyPageCode } from "../_shared/readdy-analyzer.ts";
import { normalizeChromeLocale, type SharedChromePresets } from "../_shared/readdy-code-components.ts";
import { sendResendEmail } from "../_shared/resend.ts";
import { resolveLiveNotificationTargets } from "../_shared/system-notification-settings.ts";
import {
  buildReaddyConversionResultEmail,
  formatReaddyConversionSummary,
  hongKongDateLabel,
  READDY_CONVERSION_RESULT_TO,
  shouldSendReaddyConversionEmail,
  type ReaddyConversionPageResult,
} from "../../../src/lib/readdyConversionMail.ts";
import { formatFramerPublishNote, type FramerPublishResult } from "../../../src/lib/framerPublish.ts";

const PAGES_PER_WAKE = 3;
const MAX_WAKE_MS = 180_000;
const LEASE_MS = 4 * 60 * 1000;
const SESSION_RETRY_MS = 360_000;
const WRITE_CONCURRENCY = Deno.env.get("READDY_FRAMER_WRITE_CONCURRENCY") === "2" ? 2 : 1;

type SessionHint = Record<string, unknown>;
type PageCheckpoint = { jobId: string; sectionCount: number; prepared?: boolean };

type PageRecord = ReaddyConversionPageResult & {
  pageId?: string;
  jobId?: string | null;
  framerPageNodeId?: string | null;
  lastSyncedAt?: string | null;
};

type RunProgress = {
  currentLabel?: string;
  currentPageId?: string | null;
  done?: number;
  total?: number;
  pages?: Array<PageRecord | null>;
  attempts?: number[];
  mcpSession?: SessionHint | null;
  writeSessions?: Record<number, SessionHint | null>;
  pageCheckpoints?: Record<number, PageCheckpoint>;
  pageRetryAfter?: Record<number, string>;
  sharedChrome?: SharedChromePresets;
  singleWriter?: boolean;
  retryAfter?: string | null;
  leaseToken?: string | null;
  leaseUntil?: string | null;
  emailError?: string;
  summary?: string;
};

type RunRow = {
  id: string;
  user_id: string | null;
  project_key: string;
  status: string;
  payload: {
    projectKey: string;
    siteName: string;
    readdyCode: string;
    framerProjectUrl: string;
    sourceType: "github" | "upload" | "paste";
    gridConfig: Record<string, unknown>;
    analysis: {
      sharedFiles: Record<string, string | undefined>;
      githubMeta?: { branch?: string } | null;
      storageBundlePath?: string | null;
      assetUrlMap?: Record<string, string>;
      cssTokens?: Record<string, unknown>;
      tailwindConfig?: string | null;
      sharedChrome?: SharedChromePresets;
      pages?: unknown[];
    };
    fileMap?: Record<string, string>;
    githubRepoUrl?: string;
    githubAllPaths?: string[];
    pages: Array<{
      id: string;
      path: string;
      title: string;
      locale?: string;
      pageKind?: string;
      sourceFile?: string;
      sectionCount?: number;
    }>;
    sendEmail?: boolean;
  };
  progress: RunProgress;
  page_index: number;
  updated_at: string;
  error: string | null;
};

function mergeWorkerSharedChrome(
  base: SharedChromePresets | undefined,
  incoming: SharedChromePresets | undefined,
): SharedChromePresets | undefined {
  if (!incoming) return base;
  const navbar = { ...(base?.navbar || {}), ...(incoming.navbar || {}) };
  const footer = { ...(base?.footer || {}), ...(incoming.footer || {}) };
  if (Object.keys(navbar).length === 0 && Object.keys(footer).length === 0) return base;
  return {
    ...(Object.keys(navbar).length > 0 ? { navbar } : {}),
    ...(Object.keys(footer).length > 0 ? { footer } : {}),
    updatedAt: incoming.updatedAt || base?.updatedAt || new Date().toISOString(),
  };
}

function edgeWaitUntil(work: Promise<unknown>) {
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (promise: Promise<unknown>) => void } }).EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(work);
  else void work;
}

async function callFunction(name: string, body: Record<string, unknown>) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({})) as { error?: string; error_code?: string };
  if (!res.ok || json.error) {
    const message = json.error || `${res.status} ${res.statusText}`;
    const error = new Error(message);
    if (json.error_code === "framer_session_limit" || isFramerSessionLimitError(message)) {
      error.name = "FramerSessionLimit";
    }
    throw error;
  }
  return json as Record<string, unknown>;
}

async function loadRun(id: string): Promise<RunRow | null> {
  const { data, error } = await supabaseAdmin()
    .from("framer_conversion_runs")
    .select("id, user_id, project_key, status, payload, progress, page_index, updated_at, error")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as RunRow | null) ?? null;
}

async function saveRun(
  id: string,
  patch: Record<string, unknown>,
  opts?: { expectedUpdatedAt?: string; leaseToken?: string | null },
): Promise<boolean> {
  let query = supabaseAdmin()
    .from("framer_conversion_runs")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (opts) {
    query = query.in("status", ["queued", "running"]);
    if (opts.expectedUpdatedAt) query = query.eq("updated_at", opts.expectedUpdatedAt);
    if (opts.leaseToken) query = query.eq("progress->>leaseToken", opts.leaseToken);
    if (opts.leaseToken === null) query = query.is("progress->>leaseToken", null);
    const { data, error } = await query.select("id");
    if (error) throw new Error(error.message);
    return Array.isArray(data) && data.length > 0;
  }
  const { error } = await query;
  if (error) throw new Error(error.message);
  return true;
}

async function triggerNextWake(id: string, token: string): Promise<boolean> {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return false;
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/readdy-conversion-worker`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "continue",
        run_id: id,
        lease_token: token,
      }),
    });
    await res.body?.cancel().catch(() => undefined);
    return res.ok;
  } catch {
    return false;
  }
}

async function finishRun(row: RunRow, progress: RunProgress, cancelled: boolean) {
  const pages = (progress.pages ?? []).filter((page): page is PageRecord => Boolean(page));
  const unstarted = Math.max(0, row.payload.pages.length - pages.length);
  const failed = cancelled || unstarted > 0 || pages.some((page) => page.status === "failed");
  let publishNote: string | undefined;
  if (!cancelled && pages.some((page) => page.status === "migrated")) {
    const hasChrome = Boolean(
      (progress.sharedChrome?.navbar && Object.keys(progress.sharedChrome.navbar).length > 0) ||
      (progress.sharedChrome?.footer && Object.keys(progress.sharedChrome.footer).length > 0),
    );
    if (hasChrome && progress.sharedChrome) {
      try {
        await callFunction("framer-mcp-sync", {
          action: "sync_shared_chrome",
          framer_project_url: row.payload.framerProjectUrl,
          shared_chrome: progress.sharedChrome,
          session_slot: 1,
          mcp_session: progress.writeSessions?.[1] ?? progress.mcpSession ?? null,
          publish: false,
        });
      } catch {
        // Best-effort final sync of merged multi-locale presets before publish
      }
    }
    try {
      const published = await callFunction("framer-mcp-sync", {
        action: "publish_project",
        framer_project_url: row.payload.framerProjectUrl,
        session_slot: 1,
        mcp_session: progress.writeSessions?.[1] ?? progress.mcpSession ?? null,
      });
      publishNote = formatFramerPublishNote(published.publish as FramerPublishResult) ?? undefined;
    } catch (err) {
      publishNote = `Publish 失敗：${err instanceof Error ? err.message : String(err)}`;
    }
  }
  const result = {
    kind: failed ? "failed" as const : "success" as const,
    pages,
    unstarted,
    cancelled,
    error: cancelled ? "已中止" : pages.find((page) => page.status === "failed")?.error,
  };
  const shouldSend = shouldSendReaddyConversionEmail(row.payload.sendEmail);
  let emailError: string | undefined;
  if (shouldSend) {
    try {
      const email = buildReaddyConversionResultEmail({
        siteName: row.payload.siteName,
        readdyCode: row.payload.readdyCode,
        date: hongKongDateLabel(),
        framerProjectUrl: row.payload.framerProjectUrl,
        kind: result.kind,
        pages: result.pages,
        unstarted: result.unstarted,
        cancelled: result.cancelled,
        error: result.error,
        publishNote,
      });
      const targets = await resolveLiveNotificationTargets(
        supabaseAdmin(),
        "readdy-framer-conversion",
        [],
        [READDY_CONVERSION_RESULT_TO],
      );
      if (targets.skip) throw new Error(targets.reason === "disabled" ? "轉換結果電郵已停用" : "沒有收件人");
      await sendResendEmail({
        to: targets.to,
        cc: targets.cc,
        bcc: targets.bcc,
        subject: email.subject,
        html: email.html,
        text: email.text,
        idempotencyKey: `readdy-conversion/${row.project_key}/${row.id}`.slice(0, 256),
      });
    } catch (err) {
      emailError = err instanceof Error ? err.message : String(err);
    }
  }
  const migrated = pages.filter((page) => page.status === "migrated").length;
  const failedCount = pages.filter((page) => page.status === "failed").length;
  const summary = formatReaddyConversionSummary({
    migrated,
    failedCount,
    publishNote,
    sendEmail: shouldSend,
    emailError,
  });
  await saveRun(row.id, {
    status: result.kind === "success" ? "success" : "failed",
    error: result.error ?? null,
    page_index: row.payload.pages.length,
    progress: {
      ...progress,
      emailError,
      summary,
      currentLabel: summary,
      currentPageId: null,
      leaseToken: null,
      leaseUntil: null,
    },
  });
}

async function parsePage(
  row: RunRow,
  page: RunRow["payload"]["pages"][number],
  sharedChrome?: SharedChromePresets,
): Promise<PageCheckpoint & { extractedSharedChrome?: SharedChromePresets }> {
  const sourceOrigin = (row.payload.analysis as { sourceOrigin?: string }).sourceOrigin?.trim() || "";
  let loaded: { code: string; includedFiles: string[]; repoMeta: Record<string, unknown> | null };
  if (sourceOrigin) {
    const ghMeta = row.payload.analysis.githubMeta as
      | { repo?: string; full_name?: string; branch?: string; is_private?: boolean }
      | null
      | undefined;
    loaded = {
      code: "",
      includedFiles: page.sourceFile ? [page.sourceFile] : [],
      repoMeta:
        row.payload.sourceType === "github" && ghMeta
          ? {
              repo: ghMeta.full_name || ghMeta.repo || row.payload.githubRepoUrl || "",
              branch: ghMeta.branch || "",
              file_path: page.sourceFile || "",
              commit_sha: "",
              is_private: Boolean(ghMeta.is_private),
            }
          : null,
    };
  } else if (row.payload.sourceType === "github" && row.payload.analysis.githubMeta) {
    const bundle = await callFunction("readdy-github-fetch", {
      action: "fetch_page_bundle",
      repo_url: row.payload.githubRepoUrl,
      branch: row.payload.analysis.githubMeta.branch,
      page,
      shared_files: row.payload.analysis.sharedFiles,
      all_paths: row.payload.githubAllPaths,
      project_name: row.payload.siteName,
    });
    loaded = {
      code: String(bundle.code || ""),
      includedFiles: Array.isArray(bundle.included_files) ? bundle.included_files as string[] : [],
      repoMeta: (bundle.repo_meta as Record<string, unknown> | null) ?? null,
    };
  } else {
    const assembled = assembleReaddyPageCode(
      page as never,
      row.payload.fileMap || {},
      row.payload.analysis as never,
    );
    loaded = { code: assembled.code, includedFiles: assembled.includedFiles, repoMeta: null };
  }
  if (!loaded.code.trim() && !sourceOrigin) {
    throw new Error("這個頁面沒有可解析的代碼");
  }

  const chromeLocale = normalizeChromeLocale(page.locale);
  const reuseSharedChrome = Boolean(sharedChrome?.navbar?.[chromeLocale] || sharedChrome?.footer?.[chromeLocale]);
  const parsed = await callFunction("readdy-parse-ir", {
    user_id: row.user_id,
    framer_project_url: row.payload.framerProjectUrl,
    source_type: row.payload.sourceType,
    github_repo_meta: loaded.repoMeta,
    storage_bundle_path: row.payload.analysis.storageBundlePath ?? null,
    grid_config: row.payload.gridConfig,
    raw_readdy_code: loaded.code,
    tailwind_config: row.payload.analysis.tailwindConfig ?? null,
    asset_url_map: row.payload.analysis.assetUrlMap ?? {},
    page_meta: {
      path: page.path,
      title: page.title,
      locale: page.locale,
      pageKind: page.pageKind,
      sourceFile: page.sourceFile,
      includedFiles: loaded.includedFiles,
    },
    css_tokens: row.payload.analysis.cssTokens,
    project_name: row.payload.siteName,
    source_origin: sourceOrigin || undefined,
    shared_chrome: sharedChrome,
    reuse_shared_chrome: reuseSharedChrome,
  });
  const sectionCount = Array.isArray((parsed.ir_payload as { sections?: unknown[] } | undefined)?.sections)
    ? ((parsed.ir_payload as { sections: unknown[] }).sections.length)
    : 0;
  if (sectionCount === 0) throw new Error("解析後沒有可寫入的區塊");
  if (typeof parsed.job_id !== "string" || !parsed.job_id) {
    throw new Error("解析未回傳工作 ID");
  }
  return {
    jobId: parsed.job_id,
    sectionCount,
    extractedSharedChrome: parsed.extracted_shared_chrome as SharedChromePresets | undefined,
  };
}

function normalizedPagePath(path: string): string {
  return ("/" + path.trim().replace(/^\/+|\/+$/g, "")).toLowerCase();
}

async function processRun(id: string, token?: string) {
  const wakeStartedAt = Date.now();
  const loadedRow = await loadRun(id);
  if (!loadedRow || loadedRow.status === "success" || loadedRow.status === "failed") return;
  const row = loadedRow;
  const progress: RunProgress = { ...(row.progress || {}) };
  const previousToken = progress.leaseToken ?? null;
  const leaseLive = Boolean(previousToken) && Date.parse(progress.leaseUntil || "") > Date.now();
  if (leaseLive && previousToken !== token) return;
  if (row.status === "cancelled") {
    await finishRun(row, progress, true);
    return;
  }

  const nextToken = crypto.randomUUID();
  const pages = progress.pages ??= [];
  const attempts = progress.attempts ??= [];
  const sessions = progress.writeSessions ??= { 1: progress.mcpSession ?? null };
  const checkpoints = progress.pageCheckpoints ??= {};
  const retryAfter = progress.pageRetryAfter ??= {};
  progress.sharedChrome = mergeWorkerSharedChrome(row.payload.analysis.sharedChrome, progress.sharedChrome);
  const total = row.payload.pages.length;
  if (progress.retryAfter && row.page_index < total) {
    retryAfter[row.page_index] ??= progress.retryAfter;
  }
  progress.retryAfter = null;
  progress.leaseToken = nextToken;
  progress.leaseUntil = new Date(Date.now() + LEASE_MS).toISOString();
  progress.total = total;
  if (!(await saveRun(id, { status: "running", progress }, {
    expectedUpdatedAt: row.updated_at,
    leaseToken: previousToken,
  }))) return;

  let ownershipLost = false;
  async function checkpoint(): Promise<boolean> {
    if (ownershipLost) return false;
    const index = row.payload.pages.findIndex((_, i) => !pages[i]);
    progress.done = pages.filter(Boolean).length;
    progress.leaseUntil = progress.leaseToken ? new Date(Date.now() + LEASE_MS).toISOString() : null;
    const saved = await saveRun(id, {
      status: "running",
      page_index: index < 0 ? total : index,
      progress,
    }, { leaseToken: nextToken });
    ownershipLost = !saved;
    return saved;
  }

  function recordFailure(index: number, slot: number, error: unknown) {
    const page = row.payload.pages[index];
    const message = error instanceof Error ? error.message : String(error);
    const limited = (error instanceof Error && error.name === "FramerSessionLimit") ||
      isFramerSessionLimitError(message);
    if (limited) {
      progress.singleWriter = true;
      sessions[slot] = null;
      progress.mcpSession = sessions[1] ?? null;
    }
    if (limited && (attempts[index] ?? 0) < 1) {
      attempts[index] = 1;
      retryAfter[index] = new Date(Date.now() + SESSION_RETRY_MS).toISOString();
      progress.currentLabel = `${page.path} 已達 Framer 工作階段上限，360 秒後再試`;
      return;
    }
    pages[index] = {
      path: page.path,
      title: page.title,
      status: "failed",
      sectionCount: checkpoints[index]?.sectionCount ?? page.sectionCount ?? 0,
      jobId: checkpoints[index]?.jobId,
      error: message,
      pageId: page.id,
    };
    delete retryAfter[index];
    progress.currentLabel = `${page.path} 失敗：${message}`;
  }

  function syncParams(index: number, slot: number, parsed: PageCheckpoint) {
    const page = row.payload.pages[index];
    return {
      job_id: parsed.jobId,
      framer_project_url: row.payload.framerProjectUrl,
      page_path: page.path,
      page_title: page.title,
      session_slot: slot,
      mcp_session: sessions[slot] ?? null,
      shared_chrome: progress.sharedChrome,
      publish: false,
    };
  }

  function rememberSession(slot: number, result: Record<string, unknown>) {
    sessions[slot] = (result.mcp_session as SessionHint | undefined) ?? sessions[slot] ?? null;
    progress.mcpSession = sessions[1] ?? null;
  }

  async function writePage(index: number, slot: number, parsed: PageCheckpoint) {
    return await callFunction("framer-mcp-sync", {
      ...syncParams(index, slot, parsed),
      sync_page: true,
      reuse_page_setup: parsed.prepared === true,
    });
  }

  const selected = new Set<number>();
  const wakePageLimit = WRITE_CONCURRENCY === 2 ? 4 : PAGES_PER_WAKE;
  while (!ownershipLost && selected.size < wakePageLimit &&
    (selected.size === 0 || Date.now() - wakeStartedAt < MAX_WAKE_MS)) {
    const concurrency = progress.singleWriter ? 1 : WRITE_CONCURRENCY;
    const wave: number[] = [];
    const paths = new Set<string>();
    const now = Date.now();
    for (let i = 0; i < total && wave.length < concurrency && selected.size + wave.length < wakePageLimit; i += 1) {
      if (pages[i]) continue;
      const path = normalizedPagePath(row.payload.pages[i].path);
      if (paths.has(path)) continue;
      paths.add(path);
      if (selected.has(i) || Date.parse(retryAfter[i] || "") > now) continue;
      wave.push(i);
    }
    if (wave.length === 0) break;

    const writes: Array<{ index: number; slot: number; parsed: PageCheckpoint }> = [];
    // Prepare pages in source order so the project-wide color token has one writer.
    for (const [lane, index] of wave.entries()) {
      if (lane > 0 && progress.singleWriter) break;
      selected.add(index);
      const slot = lane + 1;
      const page = row.payload.pages[index];
      progress.currentPageId = page.id;
      progress.currentLabel = `正在轉換 ${page.path}（${index + 1}/${total}）`;
      if (!(await checkpoint())) break;

      if (!checkpoints[index]) {
        try {
          const parsedPage = await parsePage(row, page, progress.sharedChrome);
          checkpoints[index] = { jobId: parsedPage.jobId, sectionCount: parsedPage.sectionCount };
          if (parsedPage.extractedSharedChrome) {
            progress.sharedChrome = mergeWorkerSharedChrome(progress.sharedChrome, parsedPage.extractedSharedChrome);
          }
        } catch (error) {
          recordFailure(index, slot, error);
          if (!(await checkpoint())) break;
          continue;
        }
        if (!(await checkpoint())) break;
      }
      const parsed = checkpoints[index];
      if (concurrency === 2 && !parsed.prepared) {
        try {
          const prepared = await callFunction("framer-mcp-sync", {
            ...syncParams(index, slot, parsed),
            prepare_page: true,
          });
          if (prepared.prepared !== true) throw new Error("Framer 未確認頁面準備完成");
          parsed.prepared = true;
          rememberSession(slot, prepared);
        } catch (error) {
          recordFailure(index, slot, error);
          if (!(await checkpoint())) break;
          continue;
        }
        if (!(await checkpoint())) break;
      }
      writes.push({ index, slot, parsed });
    }

    if (ownershipLost || writes.length === 0) continue;
    progress.currentLabel = `正在寫入 Framer（${writes.length} 頁）`;
    if (!(await checkpoint())) break;
    const outcomes = await Promise.allSettled(writes.map(({ index, slot, parsed }) => writePage(index, slot, parsed)));
    for (const [position, outcome] of outcomes.entries()) {
      const { index, slot, parsed } = writes[position];
      if (outcome.status === "rejected") {
        recordFailure(index, slot, outcome.reason);
        continue;
      }
      const synced = outcome.value;
      const page = row.payload.pages[index];
      rememberSession(slot, synced);
      pages[index] = {
        path: page.path,
        title: page.title,
        status: "migrated",
        sectionCount: parsed.sectionCount,
        pageId: page.id,
        jobId: parsed.jobId,
        framerPageNodeId: typeof synced.framer_page_node_id === "string" ? synced.framer_page_node_id : null,
        lastSyncedAt: new Date().toISOString(),
      };
      delete checkpoints[index];
      delete retryAfter[index];
      progress.currentLabel = `${page.path} 已寫入 Framer`;
    }
    await checkpoint();
  }

  const latest = await loadRun(id);
  if (latest?.status === "cancelled") {
    await finishRun(latest, progress, true);
    return;
  }
  if (!latest || ownershipLost || latest.progress.leaseToken !== nextToken) return;
  if (pages.filter(Boolean).length >= total) {
    await finishRun(latest, progress, false);
    return;
  }

  const unfinished = row.payload.pages.map((_, index) => index).filter((index) => !pages[index]);
  const nextReady = Math.min(...unfinished.map((index) => Date.parse(retryAfter[index] || "") || 0));
  if (nextReady <= Date.now() && await triggerNextWake(id, nextToken)) return;
  progress.retryAfter = nextReady > Date.now() ? new Date(nextReady).toISOString() : null;
  progress.leaseToken = null;
  await checkpoint();
}

async function tick() {
  const staleBefore = new Date(Date.now() - 60_000).toISOString();
  const { data, error } = await supabaseAdmin()
    .from("framer_conversion_runs")
    .select("id, progress, updated_at")
    .in("status", ["queued", "running"])
    .lt("updated_at", staleBefore)
    .order("updated_at", { ascending: true })
    .limit(3);
  if (error) return jsonResponse({ error: error.message }, 500);
  const now = Date.now();
  const due = (data ?? []).filter((row) => {
    const p = (row.progress as RunProgress | null) ?? {};
    const retryAfter = Date.parse(String(p.retryAfter || ""));
    if (Number.isFinite(retryAfter) && retryAfter > now) return false;
    const leaseUntil = Date.parse(String(p.leaseUntil || ""));
    if (Boolean(p.leaseToken) && Number.isFinite(leaseUntil) && leaseUntil > now) return false;
    return true;
  });
  for (const row of due) edgeWaitUntil(processRun(String(row.id)));
  return jsonResponse({ ok: true, queued: due.length });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST" && req.method !== "GET") return jsonResponse({ error: "Method not allowed" }, 405);
  const auth = await requireUser(req);
  if ("response" in auth) return auth.response;

  try {
    if (req.method === "GET" || auth.userId === null) {
      const body = req.method === "POST"
        ? await req.json().catch(() => ({})) as {
            action?: string;
            run_id?: string;
            lease_token?: string;
          }
        : {};
      if (body?.action === "enqueue") {
        return jsonResponse({ error: "需要登入後才能開始轉換" }, 401);
      }
      if (auth.userId === null && body?.action === "continue") {
        const runId = typeof body.run_id === "string" ? body.run_id.trim() : "";
        if (!runId) return jsonResponse({ error: "缺少 run_id" }, 400);
        const leaseToken = typeof body.lease_token === "string" ? body.lease_token : undefined;
        edgeWaitUntil(processRun(runId, leaseToken));
        return jsonResponse({ ok: true, continued: runId });
      }
      return await tick();
    }

    const body = await req.json().catch(() => ({})) as {
      action?: string;
      input?: RunRow["payload"];
      run_id?: string;
    };
    if (body.action === "cancel") {
      if (!body.run_id) return jsonResponse({ error: "缺少 run_id" }, 400);
      await saveRun(body.run_id, { status: "cancelled" });
      return jsonResponse({ ok: true });
    }
    if (body.action !== "enqueue") return jsonResponse({ error: "未知動作" }, 400);
    const input = body.input;
    if (!input?.projectKey || !Array.isArray(input.pages)) {
      return jsonResponse({ error: "缺少轉換內容" }, 400);
    }
    const { data, error } = await supabaseAdmin()
      .from("framer_conversion_runs")
      .insert({
        user_id: auth.userId,
        project_key: input.projectKey,
        status: "queued",
        payload: input,
        progress: {
          currentLabel: `準備重新解析並同步 ${input.pages.length} 個頁面`,
          currentPageId: null,
          done: 0,
          total: input.pages.length,
          pages: [],
        },
        page_index: 0,
      })
      .select("id")
      .single();
    if (error || !data?.id) return jsonResponse({ error: error?.message || "無法建立轉換佇列" }, 500);
    edgeWaitUntil(processRun(String(data.id)));
    return jsonResponse({ ok: true, run_id: data.id });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonResponse({ error: message }, 500);
  }
});
