/**
 * Framer MCP 共用執行器
 *
 * `framer-mcp-sync` 與 `alt-pilot` 都走同一套：
 *   OAuth token（framer-mcp 的 refresh／session cache）
 *   → open_project（拿 project session）
 *   → exec（在 Framer 專案內執行一支程式）
 *   → 需要時 Publish
 *
 * 這裡只抽「連線 + open_project + exec」的共用流程，不另造授權系統；
 * token、session、上限冷卻都沿用 `_shared/framer-mcp.ts`。
 */

import {
  blockFramerProjectReopen,
  connectSharedFramerMcp,
  formatFramerSessionLimitError,
  framerProjectSessionKey,
  getFramerSessionOpenBlock,
  isFramerSessionLimitError,
  isFramerTransportStaleError,
  isFramerProjectSessionStaleError,
  loadFramerConnection,
  markFramerSessionLimit,
  normalizeFramerSessionSlot,
  readCachedFramerSession,
  replaceSharedFramerTransport,
  saveCachedFramerSession,
  supabaseAdmin,
  touchSharedFramerTransport,
  type FramerActiveMcpSession,
  type FramerConnectionRow,
  type FramerMcpClient,
} from "./framer-mcp.ts";

export type FramerSupabase = ReturnType<typeof supabaseAdmin>;

export function extractFramerMcpText(result: unknown): string {
  if (typeof result === "string") return result;
  if (!result || typeof result !== "object") return "";
  const content = (result as { content?: Array<{ text?: string }> }).content;
  if (Array.isArray(content)) {
    return content.map((item) => item?.text || "").filter(Boolean).join("\n");
  }
  return "";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function assertFramerMcpOk(result: unknown): void {
  if (!result || typeof result !== "object") return;
  const record = result as {
    isError?: boolean;
    error?: unknown;
    content?: Array<{ text?: string }>;
    structuredContent?: { error?: unknown; output?: { error?: unknown } };
    output?: { error?: unknown };
  };
  const nestedError =
    record.structuredContent?.output?.error ??
    record.structuredContent?.error ??
    record.output?.error ??
    record.error;
  if (!record.isError && !nestedError) return;
  const detail =
    (nestedError ? String(nestedError) : "") ||
    record.content?.map((item) => item.text || "").join(" ").trim();
  throw new Error(detail || "Framer MCP 呼叫失敗");
}

export function extractFramerSessionHandle(result: unknown): string | null {
  const queue: unknown[] = [result];
  const seen = new Set<unknown>();
  while (queue.length > 0 && seen.size < 40) {
    const current = queue.shift();
    if (!current || seen.has(current)) continue;
    if (typeof current === "string") {
      const match =
        current.match(/"session"\s*:\s*"([^"]+)"/) || current.match(/Pass session\s+([A-Za-z0-9_-]+)/i);
      if (match?.[1]) return match[1];
      continue;
    }
    if (typeof current !== "object") continue;
    seen.add(current);
    const record = current as Record<string, unknown>;
    if (typeof record.session === "string" && record.session.trim()) return record.session.trim();
    for (const value of Object.values(record)) queue.push(value);
  }
  return null;
}

export function extractFramerExecPayload(result: unknown): Record<string, unknown> {
  const candidates: unknown[] = [];
  const push = (value: unknown) => {
    if (value !== undefined) candidates.push(value);
  };
  push(result);
  if (result && typeof result === "object") {
    const record = result as Record<string, unknown>;
    push(record.structuredContent);
    push(record.output);
    const text = extractFramerMcpText(result);
    if (text) {
      try {
        push(JSON.parse(text));
      } catch {
        // exec 的文字結果不一定是 JSON
      }
    }
  }

  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "object") continue;
    const record = candidate as Record<string, unknown>;
    const output = record.output;
    if (output && typeof output === "object") {
      const inner = (output as { result?: unknown }).result;
      if (inner && typeof inner === "object") return inner as Record<string, unknown>;
    }
    if ("ok" in record || "items" in record || "inventory" in record || "pageId" in record) {
      return record;
    }
  }
  return {};
}

/** 帳號層的 MCP 呼叫；transport stale 會換一條，session 上限會記冷卻。 */
export async function invokeFramer<T>(
  supabase: FramerSupabase,
  accessToken: string,
  rowHolder: { row: FramerConnectionRow | null },
  run: (client: FramerMcpClient) => Promise<T>,
  options?: { retryTransport?: boolean; slot?: number },
): Promise<T> {
  const retryTransport = options?.retryTransport !== false;
  const slot = normalizeFramerSessionSlot(options?.slot ?? 0);
  let client = await connectSharedFramerMcp(supabase, accessToken, rowHolder.row, slot);
  const attempt = async (current: FramerMcpClient) => {
    const result = await run(current);
    await touchSharedFramerTransport(supabase, current.getSessionId(), slot);
    rowHolder.row = await loadFramerConnection(supabase);
    return result;
  };
  try {
    return await attempt(client);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (isFramerSessionLimitError(msg)) {
      await markFramerSessionLimit(supabase);
      throw new Error(formatFramerSessionLimitError(msg));
    }
    if (!isFramerTransportStaleError(msg)) throw error;
    client = await replaceSharedFramerTransport(supabase, accessToken, slot);
    rowHolder.row = await loadFramerConnection(supabase);
    if (!retryTransport) throw error;
    try {
      return await attempt(client);
    } catch (retryError) {
      const retryMsg = retryError instanceof Error ? retryError.message : String(retryError);
      if (isFramerSessionLimitError(retryMsg)) {
        await markFramerSessionLimit(supabase);
        throw new Error(formatFramerSessionLimitError(retryMsg));
      }
      throw retryError;
    }
  }
}

export interface FramerProjectExecInput {
  supabase: FramerSupabase;
  accessToken: string;
  rowHolder: { row: FramerConnectionRow | null };
  projectId: string;
  projectUrl: string;
  sessionSlot: number;
  hintedSession?: { project_id?: string; project_session?: string } | null;
  program: string;
}

/**
 * 在指定 Framer 專案內執行一支程式。
 * 優先重用 session cache；過期或 blocked 時明確報錯，不重開到被限流。
 */
export async function execOnFramerProject(
  input: FramerProjectExecInput,
): Promise<{ payload: Record<string, unknown>; session: FramerActiveMcpSession | null }> {
  const sessionKey = framerProjectSessionKey(input.projectId, input.sessionSlot);
  const openGate = getFramerSessionOpenBlock(
    input.rowHolder.row,
    input.projectId,
    Date.now(),
    input.sessionSlot,
  );
  const cached = readCachedFramerSession(input.rowHolder.row, sessionKey);
  const hinted =
    !openGate.blocked && !cached && input.hintedSession?.project_id === input.projectId
      ? String(input.hintedSession.project_session || "").trim()
      : "";
  let active: FramerActiveMcpSession | null =
    cached ||
    (hinted
      ? {
          project_id: input.projectId,
          project_url: input.projectUrl,
          mcp_session_id: null,
          project_session: hinted,
          opened_at: new Date().toISOString(),
          last_used_at: new Date().toISOString(),
        }
      : null);

  if (!active?.project_session) {
    if (openGate.blocked) {
      throw new Error(formatFramerSessionLimitError(`retry after ${openGate.retryAfterSeconds}s`));
    }
    await invokeFramer(
      input.supabase,
      input.accessToken,
      input.rowHolder,
      async (client) => {
        const opened = await client.callTool("open_project", {
          projectId: input.projectUrl || input.projectId,
        });
        assertFramerMcpOk(opened);
        const projectSession = extractFramerSessionHandle(opened);
        if (!projectSession) {
          throw new Error(
            `open_project 未回傳 session：${extractFramerMcpText(opened).slice(0, 280)}`,
          );
        }
        const nowIso = new Date().toISOString();
        active = {
          project_id: input.projectId,
          project_url: input.projectUrl,
          mcp_session_id: client.getSessionId(),
          project_session: projectSession,
          opened_at: nowIso,
          last_used_at: nowIso,
        };
        await saveCachedFramerSession(input.supabase, sessionKey, active);
        input.rowHolder.row = await loadFramerConnection(input.supabase);
      },
      { retryTransport: false, slot: input.sessionSlot },
    );
  }

  try {
    const payload = await invokeFramer(
      input.supabase,
      input.accessToken,
      input.rowHolder,
      async (client) => {
        if (!active?.project_session) {
          throw new Error(formatFramerSessionLimitError("missing project session"));
        }
        const result = await client.callTool("exec", {
          session: active.project_session,
          program: input.program,
        });
        assertFramerMcpOk(result);
        const nowIso = new Date().toISOString();
        active = {
          ...active,
          project_url: input.projectUrl || active.project_url,
          mcp_session_id: client.getSessionId() ?? active.mcp_session_id,
          last_used_at: nowIso,
        };
        await saveCachedFramerSession(input.supabase, sessionKey, active);
        return extractFramerExecPayload(result);
      },
      { slot: input.sessionSlot },
    );
    return { payload, session: active };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (isFramerSessionLimitError(msg)) throw error;
    if (isFramerProjectSessionStaleError(msg)) {
      await blockFramerProjectReopen(
        input.supabase,
        input.projectId,
        input.projectUrl,
        Date.now(),
        input.sessionSlot,
      );
      throw new Error(formatFramerSessionLimitError(msg));
    }
    throw error;
  }
}

/** 把外層 payload 轉成可讀的錯誤訊息（給 preflight／sync 的 error_message）。 */
export function framerErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (isFramerSessionLimitError(message)) return formatFramerSessionLimitError(message);
  return message.slice(0, 800);
}

export function readPayloadRecord(payload: Record<string, unknown>, key: string): Record<string, unknown> | null {
  return asRecord(payload?.[key]);
}

export function readPayloadArray(payload: Record<string, unknown>, key: string): unknown[] {
  const value = payload?.[key];
  return Array.isArray(value) ? value : [];
}
