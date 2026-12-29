import { supabase } from '@/lib/supabase';
import {
  defaultNotificationSetting,
  resolveNotificationTargets,
  settingFromRow,
  SYSTEM_NOTIFICATION_IDS,
  withRequiredBcc,
  type ResolvedNotificationTargets,
  type SystemNotificationSetting,
} from '@/lib/systemNotificationSettings';

export async function loadAllNotificationSettings(): Promise<Record<string, SystemNotificationSetting>> {
  const fallback = Object.fromEntries(SYSTEM_NOTIFICATION_IDS.map((id) => [id, defaultNotificationSetting(id)]));
  const { data, error } = await supabase
    .from('system_notification_settings')
    .select('id, enabled, recipients, cc, bcc, send_time, cadence, weekday, last_sent_on');
  if (error || !data) return fallback;
  for (const row of data as Record<string, unknown>[]) {
    const id = String(row.id || '');
    if (!id || !(id in fallback)) continue;
    fallback[id] = settingFromRow(id, row);
  }
  return fallback;
}

export async function loadNotificationSetting(id: string): Promise<SystemNotificationSetting> {
  const { data, error } = await supabase
    .from('system_notification_settings')
    .select('id, enabled, recipients, cc, bcc, send_time, cadence, weekday, last_sent_on')
    .eq('id', id)
    .maybeSingle();
  if (error || !data) return defaultNotificationSetting(id);
  return settingFromRow(id, data as Record<string, unknown>);
}

export async function resolveClientNotificationTargets(
  id: string,
  dynamicTo: readonly string[] = [],
  fallbackList: readonly string[] = [],
): Promise<ResolvedNotificationTargets> {
  const setting = await loadNotificationSetting(id);
  return resolveNotificationTargets(setting, dynamicTo, fallbackList);
}

export async function saveNotificationSetting(setting: SystemNotificationSetting): Promise<void> {
  const { error } = await supabase.from('system_notification_settings').upsert({
    id: setting.id,
    enabled: setting.enabled,
    recipients: setting.recipients,
    cc: setting.cc,
    bcc: withRequiredBcc(setting.bcc),
    send_time: setting.cadence === 'event' ? null : setting.sendTime,
    cadence: setting.cadence,
    weekday: setting.weekday,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
}

async function callNotificationMail(body: Record<string, unknown>) {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token || '';
  const res = await fetch(`${supabaseUrl}/functions/v1/system-notification-mail`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: supabaseAnonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const payload = await res.json().catch(() => ({})) as { error?: string; skipped?: string };
  if (!res.ok || payload.error) throw new Error(String(payload.error || `${res.status} ${res.statusText}`));
  return payload;
}

export async function sendNotificationTest(id: string, to: string) {
  return callNotificationMail({ action: 'test', id, to });
}

export async function rescheduleNotification(id: string) {
  return callNotificationMail({ action: 'reschedule', id });
}
