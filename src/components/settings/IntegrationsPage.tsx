import { useMemo, useState } from 'react';
import {
  AtSign,
  BarChart3,
  Plug,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { PageHeader } from '@/components/layout/PageHeader';
import { PagePillGroup, pagePillClass } from '@/components/layout/PageControls';
import { useIntegrationStatus, type IntegrationStatus } from '@/hooks/useIntegrationStatus';
import { cn } from '@/lib/utils';

const SUB_MODULE_BY_ID: Record<string, string> = {
  'google-ads': 'ads-data-sync',
  'meta-ads': 'ads-data-sync',
  asana: 'ads-data-sync',
  ga4: 'analytics-connections',
  gsc: 'analytics-connections',
};

const ICON_BY_ID: Record<string, string> = {
  'google-ads': 'G',
  'meta-ads': 'f',
  ga4: 'A',
  gsc: 'S',
  asana: 'A',
  resend: 'R',
};

function IntegrationCard({ item }: { item: IntegrationStatus }) {
  const connected = item.status === 'connected';
  const failed = item.status === 'error';
  return (
    <article className="m-card flex min-h-[170px] flex-col overflow-hidden p-4">
      <div className="flex items-start justify-between gap-2">
        <span
          className={cn(
            'flex h-9 w-9 items-center justify-center rounded-md text-[12px] font-black',
            connected ? 'bg-teal-50 text-teal-700' : failed ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-500',
          )}
        >
          {ICON_BY_ID[item.id] ?? '?'}
        </span>
        <span className={cn('pill', connected ? 'ok' : failed ? 'danger' : 'neutral')}>{item.statusLabel}</span>
      </div>
      <h3 className="mt-2.5 text-[14px] font-bold tracking-tight">{item.label}</h3>
      <p className="mt-1 line-clamp-2 min-h-[34px] text-[11.5px] leading-5 text-muted-foreground">{item.description}</p>
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-[rgba(13,26,45,0.06)] pt-2.5">
        <span className="min-w-0 truncate text-[10.5px] text-muted-foreground" title={item.detail}>
          {item.detail}
        </span>
        {SUB_MODULE_BY_ID[item.id] ? (
          <AppLink
            module="settings"
            subModule={SUB_MODULE_BY_ID[item.id]}
            className="m-btn m-btn-ghost m-btn-sm shrink-0 no-underline"
          >
            {item.actionLabel}
          </AppLink>
        ) : null}
      </div>
    </article>
  );
}

export function IntegrationsPage() {
  const { items, connectedCount, attentionCount, loading, refresh } = useIntegrationStatus();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'connected' | 'attention'>('all');

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === 'connected' && item.status !== 'connected') return false;
      if (filter === 'attention' && item.status === 'connected') return false;
      if (!needle) return true;
      return `${item.label} ${item.description} ${item.detail}`.toLowerCase().includes(needle);
    });
  }, [filter, items, query]);

  return (
    <div className="space-y-5">
      <PageHeader
        kicker="系統設定 · 連接與存取"
        title="整合連接與憑證"
        badge={`${connectedCount} 個已連接 · ${attentionCount} 個需注意`}
        description="一個地方看清 GA4、Search Console、Google Ads、Meta、Asana 與 Resend 的連接狀態、帳戶數與最近同步。"
        search={{
          value: query,
          onChange: setQuery,
          placeholder: '搜尋平台、帳戶或品牌…',
          ariaLabel: '搜尋整合連接',
        }}
        actions={
          <button type="button" className="m-btn m-btn-ghost" onClick={() => void refresh()} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />
            檢查全部
          </button>
        }
        stats={[
          {
            label: '已連接',
            icon: <Plug aria-hidden="true" />,
            value: connectedCount,
            unit: `／${items.length}`,
            foot: <span>平台層連接</span>,
          },
          {
            label: '需處理',
            icon: <ShieldAlert aria-hidden="true" />,
            value: attentionCount,
            unit: '個',
            foot: <span>未連接或讀取失敗</span>,
          },
          {
            label: '已連結帳戶',
            icon: <AtSign aria-hidden="true" />,
            value: items.reduce((total, item) => total + item.accountCount, 0),
            unit: '個',
            foot: <span>跨平台帳戶總數</span>,
          },
          {
            label: '憑證型態',
            icon: <BarChart3 aria-hidden="true" />,
            value: 'OAuth',
            foot: <span>Resend 使用 API key</span>,
          },
        ]}
      />

      <PagePillGroup aria-label="篩選連接狀態">
        {([
          ['all', `全部 (${items.length})`],
          ['connected', `已連接 (${connectedCount})`],
          ['attention', `需處理 (${attentionCount})`],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={pagePillClass(filter === value)}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {label}
          </button>
        ))}
      </PagePillGroup>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {filtered.map((item) => (
          <IntegrationCard key={item.id} item={item} />
        ))}
      </div>

      {!loading && filtered.length === 0 ? (
        <div className="m-empty">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Search size={18} />
          </div>
          <p className="mt-3 text-[13px] font-medium text-[#0d1a2d]">找不到符合條件的連接</p>
          <p className="mt-1 text-[12px] text-muted-foreground">試試其他關鍵字或切換篩選。</p>
        </div>
      ) : null}

      <div className="m-card px-4 py-3 text-[11px] leading-6 text-muted-foreground">
        連接卡片會即時讀取各平台的帳戶表（GA4 properties、GSC sites、Google Ads／Meta 帳戶、Asana Pitching 專案）與 Resend 是否已設定；憑證本身不會回到前端。若需要重新授權，請進入「分析工具連接」。
      </div>
    </div>
  );
}
