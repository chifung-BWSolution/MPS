import { ExternalLink, FileCheck2, Loader2, Plus } from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { QuoteStatusBadge } from '@/components/tools-center/quote-shared/QuoteStatusBadge';
import { useProjectAcceptances } from '@/hooks/useProjectAcceptances';
import { canOpenAcceptanceEntry } from '@/lib/projectAcceptance';
import type { ProjectAcceptance } from '@/types/projectAcceptance';

function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const [year, month, day] = value.slice(0, 10).split('-');
  return year && month && day ? `${year}/${month}/${day}` : value;
}

/**
 * 專案基本資訊頁的「關聯驗收單」卡片（位於「關聯報價」下方）。
 * 列出該專案所有驗收單版本：編號、標題、狀態、交付日期，可一鍵開抽屜或在簽署台查看。
 */
export function ProjectAcceptanceSummaryCard({
  projectId,
  moduleId,
  status,
  refreshKey,
  onOpen,
  onNew,
}: {
  projectId: string;
  moduleId: string;
  status: string;
  refreshKey?: number;
  onOpen: (acceptance: ProjectAcceptance) => void;
  onNew?: () => void;
}) {
  const state = useProjectAcceptances(projectId, refreshKey);
  if (!canOpenAcceptanceEntry(moduleId, { status })) return null;
  const rows = state.acceptances;

  return (
    <div className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileCheck2 size={14} className="text-teal-700" />
          <span className="text-[13px] font-medium text-muted-foreground">關聯驗收單 Acceptance Forms</span>
          {rows.length > 0 ? <span className="text-[12px] text-muted-foreground">{rows.length} 張</span> : null}
        </div>
        <button
          type="button"
          onClick={() => {
            if (onNew) onNew();
            else if (rows[0]) onOpen(rows[0]);
          }}
          className="inline-flex items-center gap-1 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2.5 py-1 text-[12px] font-medium text-teal-700 transition-colors hover:border-teal-300 hover:bg-teal-50"
        >
          <Plus size={12} /> 開驗收單
        </button>
      </div>

      {state.loading && rows.length === 0 ? (
        <p className="mt-3 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
          <Loader2 size={13} className="animate-spin" /> 載入中…
        </p>
      ) : state.missingSchema ? (
        <p className="mt-3 text-[12.5px] text-amber-700">
          驗收單資料表尚未建立，請先執行 migration 20261225100000_project_acceptances.sql。
        </p>
      ) : state.error ? (
        <p className="mt-3 text-[12.5px] text-rose-600">無法載入關聯驗收單：{state.error}</p>
      ) : rows.length === 0 ? (
        <p className="mt-3 text-[12.5px] text-muted-foreground">
          尚未建立驗收單。按右上「開驗收單」即可從主要報價單帶入客戶資訊與開發功能明細。
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-[rgba(13,26,45,0.06)]">
          {rows.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2 py-2.5">
              <span className="inline-flex h-[20px] shrink-0 items-center rounded border border-teal-200 bg-teal-50 px-1.5 text-[10.5px] font-semibold text-teal-700">
                驗收單
              </span>
              <span className="shrink-0 font-mono text-[12.5px] text-[#0d1a2d]">{item.acceptanceNo}</span>
              <span className="shrink-0 text-[11px] text-muted-foreground">v{item.version}</span>
              <span className="min-w-0 flex-1 truncate text-[13px] text-foreground" title={item.title || ''}>
                {item.title || '（未命名）'}
              </span>
              <QuoteStatusBadge status={item.status} />
              <span className="w-[88px] shrink-0 text-right text-[12px] tabular-nums text-slate-600">
                交付 {formatDate(item.deliveryDate)}
              </span>
              <button
                type="button"
                onClick={() => onOpen(item)}
                className="inline-flex shrink-0 items-center rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2 py-1 text-[11.5px] font-medium text-[#0d1a2d] transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700"
              >
                {item.status === 'draft' ? '繼續編輯' : '開啟'}
              </button>
              <AppLink
                module="tools-center"
                subModule="quote-esign"
                query={`open=acceptance:${item.id}`}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2 py-1 text-[11.5px] font-medium text-emerald-700 no-underline transition-colors hover:border-emerald-300 hover:bg-emerald-50"
                title="在報價簽署台查看簽署狀態與補章"
              >
                簽署台 <ExternalLink size={11} />
              </AppLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
