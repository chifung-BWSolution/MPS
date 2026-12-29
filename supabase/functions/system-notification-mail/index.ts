import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildSystemNotificationCatalog } from "../../../src/lib/systemNotifications.ts";
import { normalizeDigestRecipients } from "../../../src/lib/fccAsanaDigest.ts";
import { sendResendEmail } from "../_shared/resend.ts";
import { SYSTEM_NOTIFICATION_BCC } from "../../../src/lib/systemNotificationSettings.ts";
import { rescheduleNotificationCron } from "../_shared/system-notification-settings.ts";
import { sendFccAsanaDigestTest } from "../_shared/fcc-asana-digest-send.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_KEY") || "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function bearer(req: Request): string {
  return (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
}

async function settingsAdminAllowed(token: string): Promise<boolean> {
  if (!token || !SUPABASE_URL || !SUPABASE_ANON_KEY) return false;
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await userClient.auth.getUser(token);
  if (error || !data.user) return false;
  const admin = await userClient.rpc("is_mps_settings_admin");
  return admin.data === true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return json(500, { error: "Missing SUPABASE_URL or service role key" });

  const token = bearer(req);
  if (!await settingsAdminAllowed(token)) return json(401, { error: "只有系統設定管理員可以測試或改排程" });

  const body = await req.json().catch(() => ({})) as { action?: string; id?: string; to?: string };
  const id = String(body.id || "").trim();
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  try {
    if (body.action === "reschedule") {
      if (!id) return json(400, { error: "缺少通知編號" });
      return json(200, await rescheduleNotificationCron(supabase, id));
    }

    if (body.action !== "test") return json(400, { error: "未知動作" });
    const recipients = normalizeDigestRecipients([String(body.to || "")]);
    if (recipients.length === 0) return json(400, { error: "請輸入有效電郵" });

    if (id === "fcc-asana-digest") {
      return json(200, await sendFccAsanaDigestTest(supabase, recipients[0]));
    }

    const doc = buildSystemNotificationCatalog().find((item) => item.id === id);
    if (!doc) return json(400, { error: "未知的電郵通知" });

    const sent = await sendResendEmail({
      to: recipients,
      bcc: [...SYSTEM_NOTIFICATION_BCC],
      subject: `【測試】${doc.previewSubject}`,
      html: doc.previewHtml,
      text: `這是測試信，只寄給你輸入的電郵。內容使用正式 HTML 範本與固定範例資料。`,
      idempotencyKey: `system-notification-test/${id}/${recipients[0]}/${Date.now()}`,
    });
    return json(200, { sent: true, id: sent.id, to: recipients[0] });
  } catch (err) {
    return json(500, { error: err instanceof Error ? err.message : String(err) });
  }
});
