import { useMemo } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import {
  countInboxRows,
  groupInboxRows,
  type InboxGroupId,
  type QuoteInboxRow,
} from '@/lib/quoteInbox';
import { QuoteEsignRow, type QuoteEsignProjectInfo } from './QuoteEsignRow';

const ACTION_LABEL: Record<InboxGroupId, string> = {
  stamp: '去補章',
  revision: '處理修改',
  overdue: '延期／處理',
  awaiting_customer: '查看',
  to_send: '發送簽署鏈接',
  to_invoice: '去轉發票',
};

export function QuoteEsignInbox({
  rows,
  loading,
  onOpen,
  now,
  projectById,
}: {
  rows: QuoteInboxRow[];
  loading: boolean;
  onOpen: (row: QuoteInboxRow) => void;
  now?: number;
  projectById?: Map<string, QuoteEsignProjectInfo>;
}) {
  const groups = useMemo(() => groupInboxRows(rows, now), [rows, now]);
  const total = useMemo(() => countInboxRows(rows, now), [rows, now]);
  if (loading) {
    return (
      <div className="flex justify-center rounded-xl border border-[rgba(13,26,45,0.08)] bg-white py-20">
        <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
      </div>
    );
  }

  if (groups.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[rgba(13,26,45,0.16)] bg-white px-6 py-16 text-center">
        <CheckCircle2 className="h-8 w-8 text-emerald-500" />
        <p className="text-sm font-semibold text-[#0d1a2d]">目前沒有待處理的簽署</p>
        <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
          客戶簽署、留言或連結到期後，會自動出現在這裡；已完成的文件可在「全部報價」查看。
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-[12px] text-muted-foreground">
        共 {total} 張待處理，按「下一步該誰動作」分組。
      </p>
      {groups.map((group) => (
        <section key={group.id} aria-label={group.label} className="space-y-2">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h2 className="text-[15px] font-bold tracking-tight text-[#0d1a2d]">{group.label}</h2>
            <span className="inline-flex min-w-[18px] items-center justify-center rounded-full bg-amber-50 px-1.5 text-[10px] font-bold leading-4 text-amber-700">
              {group.rows.length}
            </span>
            <p className="text-[11.5px] text-muted-foreground">{group.hint}</p>
          </div>
          <div className="overflow-hidden rounded-xl border border-[rgba(13,26,45,0.08)] bg-white divide-y divide-slate-100">
            {group.rows.map((row) => (
              <QuoteEsignRow
                key={`${row.kind}:${row.id}`}
                row={row}
                onOpen={onOpen}
                actionLabel={
                  group.id === 'to_send' && row.status === 'sent'
                    ? '處理'
                    : ACTION_LABEL[group.id]
                }
                actionTone={group.id === 'to_send' && row.status !== 'sent' ? 'black' : 'default'}
                now={now}
                project={row.projectId ? projectById?.get(row.projectId) ?? null : null}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
