import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export interface NotificationRule {
  id: string;
  name: string;
  event_key: string;
  scope_companies: string[];
  scope_brands: string[];
  recipient_roles: string[];
  extra_emails: string[];
  trigger_type: 'immediate' | 'scheduled';
  schedule_time: string;
  timezone: string;
  channels: string[];
  is_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export type NotificationRuleInput = Omit<
  NotificationRule,
  'id' | 'created_at' | 'updated_at'
>;

const TABLE = 'notification_rules';

function normalize(row: Record<string, unknown>): NotificationRule {
  return {
    id: String(row.id ?? ''),
    name: String(row.name ?? ''),
    event_key: String(row.event_key ?? ''),
    scope_companies: (row.scope_companies as string[] | null) ?? [],
    scope_brands: (row.scope_brands as string[] | null) ?? [],
    recipient_roles: (row.recipient_roles as string[] | null) ?? [],
    extra_emails: (row.extra_emails as string[] | null) ?? [],
    trigger_type: row.trigger_type === 'immediate' ? 'immediate' : 'scheduled',
    schedule_time: String(row.schedule_time ?? '09:00').slice(0, 5),
    timezone: String(row.timezone ?? 'Asia/Hong_Kong'),
    channels: (row.channels as string[] | null) ?? ['email'],
    is_enabled: row.is_enabled !== false,
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

export function useNotificationRules() {
  const [rules, setRules] = useState<NotificationRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await (supabase as unknown as {
      from: (table: string) => {
        select: (columns: string) => {
          order: (column: string, options: { ascending: boolean }) => Promise<{
            data: Record<string, unknown>[] | null;
            error: { message: string } | null;
          }>;
        };
      };
    })
      .from(TABLE)
      .select('*')
      .order('updated_at', { ascending: false });
    if (err) {
      setError(err.message);
      setRules([]);
    } else {
      setRules((data ?? []).map(normalize));
      setError(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const createRule = useCallback(async (input: NotificationRuleInput) => {
    const { error: err } = await (supabase as unknown as {
      from: (table: string) => {
        insert: (value: unknown) => Promise<{ error: { message: string } | null }>;
      };
    })
      .from(TABLE)
      .insert(input);
    if (err) return { ok: false as const, error: err.message };
    await refresh();
    return { ok: true as const };
  }, [refresh]);

  const updateRule = useCallback(async (id: string, patch: Partial<NotificationRuleInput>) => {
    const { error: err } = await (supabase as unknown as {
      from: (table: string) => {
        update: (value: unknown) => {
          eq: (column: string, value: string) => Promise<{ error: { message: string } | null }>;
        };
      };
    })
      .from(TABLE)
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (err) return { ok: false as const, error: err.message };
    await refresh();
    return { ok: true as const };
  }, [refresh]);

  const deleteRule = useCallback(async (id: string) => {
    const { error: err } = await (supabase as unknown as {
      from: (table: string) => {
        delete: () => {
          eq: (column: string, value: string) => Promise<{ error: { message: string } | null }>;
        };
      };
    })
      .from(TABLE)
      .delete()
      .eq('id', id);
    if (err) return { ok: false as const, error: err.message };
    await refresh();
    return { ok: true as const };
  }, [refresh]);

  return { rules, loading, error, refresh, createRule, updateRule, deleteRule };
}
