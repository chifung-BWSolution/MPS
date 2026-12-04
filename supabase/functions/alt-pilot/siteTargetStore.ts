/**
 * ALT Pilot · 站點 target 存取（Edge Function，service_role）
 *
 * `alt_site_targets` 是可選表：migration 未執行時要回「同步功能尚未啟用」，
 * 而不是讓 analyze／diagnose 全部失敗。讀取失敗要在 UI 有明確訊息。
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { normalizeSiteTarget, validateSiteTargetInput } from "../../../src/lib/altSiteTargets.ts";
import type { AltSiteTargetRow } from "../../../src/lib/altTypes.ts";

export class AltSyncSchemaError extends Error {
  readonly code = "sync_schema_missing";

  constructor(message = "ALT 同步資料表尚未建立，請先執行 migration 20261204190000_alt_pilot_v2_sync.sql。") {
    super(message);
    this.name = "AltSyncSchemaError";
  }
}

export class AltSyncRequestError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "AltSyncRequestError";
    this.code = code;
    this.status = status;
  }
}

function isMissingTable(error: unknown): boolean {
  const shape = error as { code?: string; message?: string; details?: string };
  const code = String(shape?.code || "");
  if (code === "42P01" || code === "PGRST205") return true;
  return /relation .* does not exist|could not find the table|schema cache/i.test(
    [shape?.message, shape?.details].filter(Boolean).join(" "),
  );
}

export async function altSyncSchemaReady(admin: SupabaseClient): Promise<boolean> {
  const { error } = await admin.from("alt_site_targets").select("id").limit(1);
  if (!error) return true;
  if (isMissingTable(error)) return false;
  throw error;
}

export async function loadSiteTargets(admin: SupabaseClient): Promise<AltSiteTargetRow[]> {
  const { data, error } = await admin
    .from("alt_site_targets")
    .select("*")
    .order("created_at", { ascending: true });
  if (error) {
    if (isMissingTable(error)) throw new AltSyncSchemaError();
    throw error;
  }
  return (data || []).map((row) => normalizeSiteTarget(row as Partial<AltSiteTargetRow>));
}

export async function loadSiteTargetById(
  admin: SupabaseClient,
  id: string,
): Promise<AltSiteTargetRow | null> {
  if (!id) return null;
  const { data, error } = await admin
    .from("alt_site_targets")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  return data ? normalizeSiteTarget(data as Partial<AltSiteTargetRow>) : null;
}

/** 優先用 run 指定的 target，其次用 site_id；都沒有就回 null（同步會被擋）。 */
export async function resolveSiteTargetForRun(
  admin: SupabaseClient,
  input: { siteTargetId?: string; siteId?: string | null },
): Promise<AltSiteTargetRow | null> {
  const explicit = await loadSiteTargetById(admin, String(input.siteTargetId || ""));
  if (explicit) return explicit;
  const siteId = String(input.siteId || "").trim();
  if (!siteId) return null;
  const { data, error } = await admin
    .from("alt_site_targets")
    .select("*")
    .eq("site_id", siteId)
    // site_id 沒有唯一約束；limit(1) 避免多列時 maybeSingle 直接報錯。
    .limit(1)
    .maybeSingle();
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  return data ? normalizeSiteTarget(data as Partial<AltSiteTargetRow>) : null;
}

export async function saveSiteTarget(
  admin: SupabaseClient,
  raw: unknown,
): Promise<AltSiteTargetRow> {
  const validation = validateSiteTargetInput(raw);
  if (!validation.ok) {
    throw new AltSyncRequestError("invalid_site_target", validation.errors.join("；"), 400);
  }

  const record = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const id = String(record.id || "").trim();
  const payload = {
    ...validation.target,
    updated_at: new Date().toISOString(),
  };

  if (id) {
    const { data, error } = await admin
      .from("alt_site_targets")
      .update(payload)
      .eq("id", id)
      .select("*")
      .single();
    if (error) {
      if (isMissingTable(error)) throw new AltSyncSchemaError();
      throw error;
    }
    return normalizeSiteTarget(data as Partial<AltSiteTargetRow>);
  }

  // 同一個 canonical URL 只保留一列；已存在就更新，避免白名單重複。
  // 用 eq（不是 ilike）：canonical URL 可能包含 % 或 _，ilike 會變成花式 pattern。
  const { data: existing, error: findError } = await admin
    .from("alt_site_targets")
    .select("id")
    .eq("canonical_url", validation.target.canonical_url)
    .limit(1)
    .maybeSingle();
  if (findError) {
    if (isMissingTable(findError)) throw new AltSyncSchemaError();
    throw findError;
  }

  if (existing?.id) {
    const { data, error } = await admin
      .from("alt_site_targets")
      .update(payload)
      .eq("id", String(existing.id))
      .select("*")
      .single();
    if (error) throw error;
    return normalizeSiteTarget(data as Partial<AltSiteTargetRow>);
  }

  const { data, error } = await admin
    .from("alt_site_targets")
    .insert(payload)
    .select("*")
    .single();
  if (error) {
    if (isMissingTable(error)) throw new AltSyncSchemaError();
    if (String((error as { code?: string }).code || "") === "23505") {
      throw new AltSyncRequestError(
        "duplicate_site_target",
        "這個 canonical URL 已經有站點設定（可能只差大小寫）；請直接編輯既有那一列，避免重複白名單。",
        409,
      );
    }
    throw error;
  }
  return normalizeSiteTarget(data as Partial<AltSiteTargetRow>);
}
