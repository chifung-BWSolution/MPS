import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useResendConnection } from '@/hooks/useResendConnection';

export type IntegrationId =
  | 'google-ads'
  | 'meta-ads'
  | 'ga4'
  | 'gsc'
  | 'asana'
  | 'resend';

export interface IntegrationStatus {
  id: IntegrationId;
  label: string;
  description: string;
  accountCount: number;
  status: 'connected' | 'empty' | 'error';
  statusLabel: string;
  detail: string;
  actionLabel: string;
  href: string;
}

const COUNT_SOURCES: Array<{
  id: IntegrationId;
  label: string;
  description: string;
  table: string;
  unit: string;
  href: string;
}> = [
  {
    id: 'google-ads',
    label: 'Google Ads',
    description: '花費、點擊、轉換與 campaign 變更紀錄。',
    table: 'google_ads_accounts',
    unit: '個廣告帳戶',
    href: '#settings/ads-data-sync',
  },
  {
    id: 'meta-ads',
    label: 'Meta Ads',
    description: 'Facebook / Instagram 廣告花費、轉換與 campaign 明細。',
    table: 'facebook_ads_accounts',
    unit: '個廣告帳戶',
    href: '#settings/ads-data-sync',
  },
  {
    id: 'ga4',
    label: 'Google Analytics 4',
    description: 'Users、Sessions、Pageviews 與渠道。',
    table: 'ga4_properties',
    unit: '個 property',
    href: '#settings/analytics-connections',
  },
  {
    id: 'gsc',
    label: 'Search Console',
    description: '曝光、點擊、平均排名與 query 明細。',
    table: 'gsc_sites',
    unit: '個網站資源',
    href: '#settings/analytics-connections',
  },
  {
    id: 'asana',
    label: 'Asana',
    description: 'Pitching 任務、附件與完成狀態。',
    table: 'asana_pitching_projects',
    unit: '個 Asana 項目',
    href: '#settings/ads-data-sync',
  },
];

async function countTable(table: string): Promise<number> {
  try {
    const { count } = await (supabase as unknown as {
      from: (name: string) => {
        select: (
          columns: string,
          options: { count: 'exact'; head: true },
        ) => Promise<{ count: number | null; error: { message: string } | null }>;
      };
    })
      .from(table)
      .select('*', { count: 'exact', head: true });
    return count ?? 0;
  } catch {
    return 0;
  }
}

async function lastAsanaRun(): Promise<{ status: string; startedAt: string } | null> {
  try {
    const { data } = await (supabase as unknown as {
      from: (name: string) => {
        select: (columns: string) => {
          order: (column: string, options: { ascending: boolean }) => {
            limit: (count: number) => {
              maybeSingle: () => Promise<{
                data: Record<string, unknown> | null;
                error: { message: string } | null;
              }>;
            };
          };
        };
      };
    })
      .from('asana_pitching_sync_runs')
      .select('status, started_at')
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!data) return null;
    return {
      status: String(data.status ?? ''),
      startedAt: String(data.started_at ?? ''),
    };
  } catch {
    return null;
  }
}

export function useIntegrationStatus() {
  const resend = useResendConnection();
  const [items, setItems] = useState<IntegrationStatus[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    const [counts, asanaRun] = await Promise.all([
      Promise.all(COUNT_SOURCES.map(async (source) => [source.id, await countTable(source.table)] as const)),
      lastAsanaRun(),
    ]);
    const countMap = new Map(counts);

    const next: IntegrationStatus[] = COUNT_SOURCES.map((source) => {
      const count = countMap.get(source.id) ?? 0;
      const connected = count > 0;
      const isAsana = source.id === 'asana';
      return {
        id: source.id,
        label: source.label,
        description: source.description,
        accountCount: count,
        status: connected ? 'connected' : 'empty',
        statusLabel: connected ? '已連接' : '未連接',
        detail: isAsana && asanaRun
          ? `最近同步 ${new Date(asanaRun.startedAt).toLocaleString('zh-HK')}`
          : connected
            ? `${count} ${source.unit}`
            : '尚未連結任何帳戶',
        actionLabel: connected ? '管理' : '連接',
        href: source.href,
      };
    });

    next.push({
      id: 'resend',
      label: 'Resend',
      description: '所有系統電郵、通知與測試寄件。',
      accountCount: resend.status?.configured ? 1 : 0,
      status: resend.status?.configured ? 'connected' : resend.error ? 'error' : 'empty',
      statusLabel: resend.status?.configured ? '已連接' : resend.error ? '讀取失敗' : '未設定',
      detail: resend.status?.from || resend.error || '尚未設定寄件地址',
      actionLabel: '管理',
      href: '#settings/email-connection',
    });

    setItems(next);
    setLoading(false);
  }, [resend.status?.configured, resend.status?.from, resend.error]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const connectedCount = items.filter((item) => item.status === 'connected').length;
  const attentionCount = items.filter((item) => item.status !== 'connected').length;

  return { items, connectedCount, attentionCount, loading, refresh };
}
