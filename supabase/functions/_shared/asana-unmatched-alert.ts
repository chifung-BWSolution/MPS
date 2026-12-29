import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildUnmatchedInquiryEmail, normalizeDigestRecipients } from "../../../src/lib/fccAsanaDigest.ts";
import { sendResendEmail } from "./resend.ts";
import { resolveLiveNotificationTargets } from "./system-notification-settings.ts";

type Admin = ReturnType<typeof createClient>;

export async function sendUnmatchedInquiryAlert(
  supabase: Admin,
  input: { department: "BW" | "FC"; ruleCode: string; gmailMessageId: string; subject: string; receivedOn: string },
): Promise<void> {
  const { data, error } = await supabase
    .from("asana_mail_rules")
    .select("digest_recipients")
    .eq("code", "fcc")
    .maybeSingle();
  if (error || !data) return;
  const fallback = normalizeDigestRecipients((data.digest_recipients as string[] | null) || []);
  const targets = await resolveLiveNotificationTargets(supabase, "asana-inquiry-unmatched", [], fallback);
  if (targets.skip) return;
  const email = buildUnmatchedInquiryEmail({
    department: input.department,
    subjectLine: input.subject,
    receivedOn: input.receivedOn,
  });
  await sendResendEmail({
    to: targets.to,
    cc: targets.cc,
    bcc: targets.bcc,
    subject: email.subject,
    html: email.html,
    text: email.text,
    idempotencyKey: `asana-unmatched/${input.ruleCode}/${input.gmailMessageId}`,
  });
}
