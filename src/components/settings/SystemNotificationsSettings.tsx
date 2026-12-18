import { useMemo, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { FccAsanaDigestSettings, type FccDigestForm } from './FccAsanaDigestSettings';
import { describeFccDigestSchedule } from '@/lib/fccAsanaDigest';
import { buildSystemNotificationCatalog, type SystemNotificationDoc } from '@/lib/systemNotifications';

function addressText(addresses: readonly string[]): string {
  return addresses.length > 0 ? addresses.join('\n') : '無';
}

function toText(doc: SystemNotificationDoc, to?: string): string {
  if (to) return to;
  return doc.to.addresses.length > 0 ? doc.to.addresses.join('\n') : doc.to.summary;
}

function MetaBlock({ label, children }: { label: string; children: string }) {
  return (
    <div className="space-y-1">
      <p className="text-[12px] font-medium text-muted-foreground">{label}</p>
      <p className="text-[13px] leading-6 whitespace-pre-wrap text-foreground">{children}</p>
    </div>
  );
}

const toolbarButtonClass =
  'h-8 rounded-md border border-border bg-white px-3 text-[13px] font-medium text-foreground transition-colors hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-40';

function NotificationCard({
  doc,
  open,
  onToggle,
  frequency,
  to,
  extra,
  previewNote,
}: {
  doc: SystemNotificationDoc;
  open: boolean;
  onToggle: () => void;
  frequency?: string;
  to?: string;
  extra?: ReactNode;
  previewNote?: string;
}) {
  return (
    <article className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card p-6">
      <div className="space-y-5">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${doc.id}-details`}
          onClick={onToggle}
          className="flex w-full items-center justify-between gap-3 rounded-md text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
        >
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <h2 className="text-[18px] font-bold">{doc.name}</h2>
            <span className="inline-flex items-center rounded-md border border-border/60 bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground">
              {doc.kind === 'scheduled' ? '排程' : '手動'}
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-muted-foreground">
            {open ? '收起' : '展開'}
            <ChevronDown size={16} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
          </span>
        </button>

        <MetaBlock label="用途">{doc.purpose}</MetaBlock>

        <div className="grid gap-4 md:grid-cols-2">
          <MetaBlock label="頻率">{frequency || doc.frequency}</MetaBlock>
          <MetaBlock label="觸發條件">{doc.trigger}</MetaBlock>
        </div>

        <div className="space-y-3">
          <p className="text-[12px] font-medium text-muted-foreground">收件設定</p>
          <div className="grid gap-4 md:grid-cols-3">
            <MetaBlock label="To">{toText(doc, to)}</MetaBlock>
            <MetaBlock label="Cc">{addressText(doc.cc)}</MetaBlock>
            <MetaBlock label="Bcc">{addressText(doc.bcc)}</MetaBlock>
          </div>
          <p className="text-[13px] leading-6 text-muted-foreground">{doc.to.note}</p>
        </div>
      </div>

      <div
        id={`${doc.id}-details`}
        hidden={!open}
        className="mt-5 space-y-5 border-t border-[rgba(13,26,45,0.08)] pt-5"
      >
        <MetaBlock label="電郵標題">{doc.subject}</MetaBlock>
        {extra}
        {open && (
          <div className="space-y-2">
            <div>
              <h3 className="text-[14px] font-bold">範本預覽</h3>
              <p className="text-[12px] text-muted-foreground mt-1">
                預覽主旨：{doc.previewSubject}。{previewNote || '以下用固定範例資料套用正式 HTML 範本，正式郵件會代入當日的項目與金額。'}
              </p>
            </div>
            <iframe
              title={`${doc.name} 電郵範本預覽`}
              sandbox=""
              srcDoc={doc.previewHtml}
              className="w-full h-[720px] rounded-md border border-border/60 bg-white"
            />
          </div>
        )}
      </div>
    </article>
  );
}

export function SystemNotificationsSettings() {
  const docs = useMemo(() => buildSystemNotificationCatalog(), []);
  const [digest, setDigest] = useState<FccDigestForm | null>(null);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set());
  const scheduled = docs.filter((doc) => doc.kind === 'scheduled').length;
  const manual = docs.length - scheduled;
  const allExpanded = docs.length > 0 && expandedIds.size === docs.length;

  const expandAll = () => setExpandedIds(new Set(docs.map((doc) => doc.id)));
  const collapseAll = () => setExpandedIds(new Set());
  const toggle = (id: string) => {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <p className="min-w-0 text-[13px] leading-6 text-muted-foreground sm:flex-1">
          目前有 {scheduled} 個排程電郵，以及 {manual} 個由同事手動發送的電郵通知。項目進度同 KOL 新申請於每個工作天 08:00（香港時間）寄出。查詢 Asana 日報的收件人、時間同頻率可以在下面儲存，BW、FC、WP 會放在同一封信。對不上規則的通知用同一份收件人。
        </p>
        <div className="flex shrink-0 gap-2">
          <button type="button" className={toolbarButtonClass} onClick={expandAll} disabled={allExpanded}>
            全部展開
          </button>
          <button type="button" className={toolbarButtonClass} onClick={collapseAll} disabled={expandedIds.size === 0}>
            全部收起
          </button>
        </div>
      </div>
      {docs.map((doc) => (
        <NotificationCard
          key={doc.id}
          doc={doc}
          open={expandedIds.has(doc.id)}
          onToggle={() => toggle(doc.id)}
          frequency={doc.id === 'fcc-asana-digest' && digest ? describeFccDigestSchedule(digest) : undefined}
          to={doc.id === 'fcc-asana-digest' && digest ? (digest.recipients.join('\n') || '未設定收件人') : undefined}
          extra={doc.id === 'fcc-asana-digest' ? <FccAsanaDigestSettings onChange={setDigest} /> : undefined}
          previewNote={
            doc.id === 'fcc-asana-digest'
              ? '以下用固定範例 task 套用正式 HTML 範本，正式郵件會代入當日新開的 task、Asana 連結同而家狀態。'
              : doc.id === 'project-progress-digest'
                ? '以下用固定範例套用正式 HTML 範本，正式郵件會代入前一個香港日評為 1–3 分的項目。'
                : doc.id === 'kol-new-apply'
                  ? '以下用固定範例套用正式 HTML 範本，正式郵件會代入該時段新建立的申請，並按來源分開。'
                  : doc.id === 'day-report-question'
                    ? '以下用固定範例套用正式 HTML 範本，正式郵件會代入提問人、匯報日期同疑問內容。'
                    : undefined
          }
        />
      ))}
    </div>
  );
}
