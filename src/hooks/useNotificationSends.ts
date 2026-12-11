import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export interface NotificationSendRow {
  id: string;
  rule_id: string | null;
  event_key: string;
  recipients: string[];
  channel: string;
  status: 'queued' | 'sent' | 'failed' | 'skipped';
  error: string | null;
  created_at: string;
  sent_at: string | null;
}

function normalize(row: Record<string, unknown>): NotificationSendRow {
  const status = String(row.status ?? 'queued');
  return {
    id: String(row.id ?? ''),
    rule_id: (row.rule_id as string | null) ?? null,
    event_key: String(row.event_key ?? ''),
    recipients: (row.recipients as string[] | null) ?? [],
    channel: String(row.channel ?? 'email'),
    status: status === 'sent' || status === 'failed' || status === 'skipped' ? status : 'queued',
    error: (row.error as string | null) ?? null,
    created_at: String(row.created_at ?? ''),
    sent_at: (row.sent_at as string | null) ?? null,
  };
}

export function useNotificationSends(limit = 20) {
  const [rows, setRows] = useState<NotificationSendRow[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await (supabase as unknown as {
        from: (name: string) => {
          select: (columns: string) => {
            order: (column: string, options: { ascending: boolean }) => {
              limit: (count: number) => Promise<{
                data: Record<string, unknown>[] | null;
                error: { message: string } | null;
              }>;
            };
          };
        };
      })
        .from('notification_rule_sends')
        .select('id, rule_id, event_key, recipients, channel, status, error, created_at, sent_at')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw new Error(error.message);
      setRows((data ?? []).map(normalize));
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [limit]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const recordSend = useCallback(
    async (input: {
      ruleId: string;
      eventKey: string;
      recipients: string[];
      status: 'sent' | 'failed';
      error?: string | null;
    }) => {
      try {
        const { error } = await (supabase as unknown as {
          from: (name: string) => {
            insert: (value: unknown) => Promise<{ error: { message: string } | null }>;
          };
        })
          .from('notification_rule_sends')
          .insert({
            rule_id: input.ruleId,
            event_key: input.eventKey,
            recipients: input.recipients,
            channel: 'email',
            status: input.status,
            error: input.error ?? null,
            sent_at: input.status === 'sent' ? new Date().toISOString() : null,
          });
        if (error) throw new Error(error.message);
        await refresh();
        return { ok: true as const };
      } catch (e) {
        return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
      }
    },
    [refresh],
  );

  return { rows, loading, refresh, recordSend };
}
