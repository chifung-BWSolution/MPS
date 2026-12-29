import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { CANONICAL_SITE_URL } from "../../../src/lib/siteUrl.ts";
import {
  KOL_NEW_APPLY_BCC,
  KOL_NEW_APPLY_TO,
  buildKolNewApplyEmail,
  kolApplyDigestWindow,
  kolNewApplyIdempotencyKey,
  selectKolApplyAddresses,
  type KolApplyDigestRow,
} from "../../../src/lib/kolNewApplyDigest.ts";
import { sendResendEmail } from "../_shared/resend.ts";
import {
  markNotificationSent,
  resolveLiveNotificationTargets,
  scheduledNotificationGate,
} from "../_shared/system-notification-settings.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_ROLE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
  Deno.env.get("SUPABASE_SERVICE_KEY") ||
  "";

const PAGE_SIZE = 1000;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

type ApplyRow = {
  id: string;
  name: string | null;
  name_en: string | null;
  email: string | null;
  phone: string | null;
  instagram_account: string | null;
  instagram_followers: number | null;
  specialty: string | null;
  blog_themes: string[] | null;
  talent_categories: string[] | null;
  audit_status: string | null;
  source: string | null;
  created_at: string;
};

function json(status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isServiceRole(req: Request): boolean {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const payload = token.split(".")[1];
  if (!payload) return false;
  try {
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(normalized)) as { role?: string };
    return claims.role === "service_role";
  } catch {
    return false;
  }
}

function textList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item ?? "").trim()).filter(Boolean);
}

function toDigestRow(row: ApplyRow): KolApplyDigestRow {
  return {
    id: String(row.id),
    name: row.name,
    nameEn: row.name_en,
    email: row.email,
    phone: row.phone,
    instagramAccount: row.instagram_account,
    instagramFollowers: row.instagram_followers == null ? null : Number(row.instagram_followers),
    specialty: row.specialty,
    blogThemes: textList(row.blog_themes),
    talentCategories: textList(row.talent_categories),
    auditStatus: row.audit_status,
    source: row.source,
    createdAt: row.created_at,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders, status: 200 });
  }
  if (!isServiceRole(req)) {
    return json(403, { error: "KOL new application digest requires the service role" });
  }
  if (req.method !== "POST") {
    return json(405, { error: "Method not allowed" });
  }
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return json(500, { error: "Missing SUPABASE_URL or service role key" });
  }

  const body = await req.json().catch(() => ({})) as { dryRun?: boolean };
  const dryRun = body.dryRun === true;
  const window = kolApplyDigestWindow();
  const siteOrigin = (Deno.env.get("APP_PUBLIC_URL") || CANONICAL_SITE_URL).replace(/\/$/, "");
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  try {
    if (!dryRun) {
      const gate = await scheduledNotificationGate(supabase, "kol-new-apply");
      if (gate.skip) {
        return json(200, { ok: true, sent: false, reason: gate.reason });
      }
    }
    const rows = await loadApplications(supabase, window.startIso, window.endIso);
    const email = buildKolNewApplyEmail({
      window,
      rows: rows.map(toDigestRow),
      siteOrigin,
    });

    if (dryRun) {
      return json(200, {
        ok: true,
        dryRun: true,
        reportDate: window.reportDate,
        start: window.startLabel,
        end: window.endLabel,
        count: email.count,
        sources: email.sources,
        subject: email.subject,
        text: email.text,
        html: email.html,
      });
    }

    if (email.count === 0) {
      return json(200, {
        ok: true,
        sent: false,
        reason: "no new applications",
        reportDate: window.reportDate,
        start: window.startLabel,
        end: window.endLabel,
        count: 0,
      });
    }

    const fallbackTo = selectKolApplyAddresses(Deno.env.get("KOL_NEW_APPLY_TO"), KOL_NEW_APPLY_TO);
    const fallbackBcc = selectKolApplyAddresses(Deno.env.get("KOL_NEW_APPLY_BCC"), KOL_NEW_APPLY_BCC);
    const targets = await resolveLiveNotificationTargets(supabase, "kol-new-apply", [], fallbackTo);
    if (targets.skip) {
      return json(200, { ok: true, sent: false, reason: targets.reason });
    }
    const to = targets.to;
    const bcc = targets.bcc.length ? targets.bcc : fallbackBcc;
    if (!to.length) {
      return json(500, { error: "No KOL new application recipients" });
    }

    const sent = await sendResendEmail({
      to,
      cc: targets.cc,
      bcc,
      subject: email.subject,
      html: email.html,
      text: email.text,
      idempotencyKey: kolNewApplyIdempotencyKey(window.reportDate),
    });
    await markNotificationSent(supabase, "kol-new-apply");

    return json(200, {
      ok: true,
      sent: true,
      reportDate: window.reportDate,
      start: window.startLabel,
      end: window.endLabel,
      count: email.count,
      sources: email.sources,
      id: sent.id,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return json(502, { error: message });
  }
});

async function loadApplications(
  supabase: ReturnType<typeof createClient>,
  startIso: string,
  endIso: string,
): Promise<ApplyRow[]> {
  const rows: ApplyRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("kol_apply")
      .select(
        "id, name, name_en, email, phone, instagram_account, instagram_followers, specialty, blog_themes, talent_categories, audit_status, source, created_at",
      )
      .gte("created_at", startIso)
      .lt("created_at", endIso)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as ApplyRow[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}
