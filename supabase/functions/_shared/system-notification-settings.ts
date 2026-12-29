import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  defaultNotificationSetting,
  notificationCron,
  notificationIsDue,
  notificationMeta,
  resolveNotificationTargets,
  settingFromRow,
  type ResolvedNotificationTargets,
  type SystemNotificationSetting,
} from "../../../src/lib/systemNotificationSettings.ts";
import { hongKongParts } from "../../../src/lib/fccAsanaDigest.ts";

type Admin = ReturnType<typeof createClient>;

export async function loadNotificationSetting(
  supabase: Admin,
  id: string,
): Promise<SystemNotificationSetting> {
  const { data, error } = await supabase
    .from("system_notification_settings")
    .select("id, enabled, recipients, cc, bcc, send_time, cadence, weekday, last_sent_on")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    if (/does not exist|schema cache|42P01/i.test(error.message)) {
      return defaultNotificationSetting(id);
    }
    throw new Error(error.message);
  }
  return settingFromRow(id, data as Record<string, unknown> | null);
}

export async function resolveLiveNotificationTargets(
  supabase: Admin,
  id: string,
  dynamicTo: readonly string[] = [],
  fallbackList: readonly string[] = [],
): Promise<ResolvedNotificationTargets & { setting: SystemNotificationSetting }> {
  const setting = await loadNotificationSetting(supabase, id);
  return { setting, ...resolveNotificationTargets(setting, dynamicTo, fallbackList) };
}

export async function scheduledNotificationGate(
  supabase: Admin,
  id: string,
  now = new Date(),
): Promise<{ skip: boolean; reason?: string; setting: SystemNotificationSetting }> {
  const setting = await loadNotificationSetting(supabase, id);
  if (!setting.enabled) return { skip: true, reason: "disabled", setting };
  if (!notificationIsDue(setting, now) && setting.cadence !== "event") {
    return { skip: true, reason: "not-due", setting };
  }
  return { skip: false, setting };
}

export async function markNotificationSent(
  supabase: Admin,
  id: string,
  now = new Date(),
): Promise<void> {
  const today = hongKongParts(now).date;
  const { error } = await supabase
    .from("system_notification_settings")
    .update({ last_sent_on: today, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error && !/does not exist|schema cache|42P01/i.test(error.message)) {
    throw new Error(error.message);
  }
}

export async function rescheduleNotificationCron(
  supabase: Admin,
  id: string,
): Promise<Record<string, unknown>> {
  const meta = notificationMeta(id);
  if (!meta.cronJob || meta.cronJob === "fcc-asana-digest") {
    return { skipped: "no-cron" };
  }
  const setting = await loadNotificationSetting(supabase, id);
  const cron = notificationCron(setting);
  if (!cron) return { skipped: "event" };
  const { error } = await supabase.rpc("reschedule_system_notification", {
    job_name: meta.cronJob,
    cron_expr: cron,
  });
  if (error) {
    if (/cron missing/i.test(error.message)) return { skipped: "cron-missing", cron };
    throw new Error(error.message);
  }
  return { cron };
}
