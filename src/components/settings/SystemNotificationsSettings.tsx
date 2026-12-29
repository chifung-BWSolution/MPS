import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { FccAsanaDigestSettings, type FccDigestForm } from './FccAsanaDigestSettings';
import { SystemNotificationSendSettings } from './SystemNotificationSendSettings';
import { describeFccDigestSchedule } from '@/lib/fccAsanaDigest';
import { buildSystemNotificationCatalog, type SystemNotificationDoc } from '@/lib/systemNotifications';
import {
  defaultNotificationSetting,
  describeNotificationSchedule,
  EMPTY_NOTIFICATION_FILTERS,
  notificationMatchesFilters,
  SYSTEM_NOTIFICATION_CADENCE_LABELS,
  SYSTEM_NOTIFICATION_SCOPE_LABELS,
  type NotificationFilterState,
  type SystemNotificationCadence,
  type SystemNotificationScope,
  type SystemNotificationSetting,
} from '@/lib/systemNotificationSettings';
import { loadAllNotificationSettings } from '@/lib/systemNotificationSettingsClient';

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
const filterClass =
  'h-9 rounded-md border border-border bg-white px-3 text-[13px] text-foreground focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600';

function NotificationCard({
  doc,
  open,
  onToggle,
  frequency,
  to,
  extra,
  previewNote,
  cc,
  bcc,
}: {
  doc: SystemNotificationDoc;
  open: boolean;
  onToggle: () => void;
  frequency?: string;
  to?: string;
  cc?: readonly string[];
  bcc?: readonly string[];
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
            <MetaBlock label="Cc">{addressText(cc ?? doc.cc)}</MetaBlock>
            <MetaBlock label="Bcc">{addressText(bcc ?? doc.bcc)}</MetaBlock>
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
  const [settings, setSettings] = useState<Record<string, SystemNotificationSetting>>(() =>
    Object.fromEntries(docs.map((doc) => [doc.id, defaultNotificationSetting(doc.id)])),
  );
  const [filters, setFilters] = useState<NotificationFilterState>(EMPTY_NOTIFICATION_FILTERS);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    let cancelled = false;
    void loadAllNotificationSettings().then((next) => {
      if (!cancelled) setSettings(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const settingFor = (id: string) => settings[id] || defaultNotificationSetting(id);
  const visibleDocs = docs.filter((doc) => notificationMatchesFilters(doc, settingFor(doc.id), filters));
  const scheduled = visibleDocs.filter((doc) => doc.kind === 'scheduled').length;
  const manual = visibleDocs.length - scheduled;
  const allExpanded = visibleDocs.length > 0 && visibleDocs.every((doc) => expandedIds.has(doc.id));
  const filtersActive = JSON.stringify(filters) !== JSON.stringify(EMPTY_NOTIFICATION_FILTERS);

  const expandAll = () => setExpandedIds(new Set(visibleDocs.map((doc) => doc.id)));
  const collapseAll = () => setExpandedIds(new Set());
  const toggle = (id: string) => {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const patchFilter = (patch: Partial<NotificationFilterState>) => {
    setFilters((current) => ({ ...current, ...patch }));
  };

  return (
    <div className="space-y-4">
      <div className="sticky top-[48px] z-30 -mx-6 space-y-3 border-b border-[rgba(13,26,45,0.06)] bg-[#f5f8fc]/95 px-6 pt-1 pb-3 backdrop-blur-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <p className="min-w-0 text-[13px] leading-6 text-muted-foreground sm:flex-1">
            目前顯示 {visibleDocs.length} 封，其中 {scheduled} 個排程電郵，以及 {manual} 個由同事手動發送的電郵通知。每張卡都可以改頻率、收件人，並寄出測試信。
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
        <div className="page-filter-controls flex flex-wrap items-end gap-2">
          <label className="min-w-[220px] flex-1 text-[12px] font-medium text-muted-foreground">
            搜尋
            <input
              className={`${filterClass} mt-1 w-full`}
              value={filters.query}
              placeholder="名稱、主旨、收件人"
              onChange={(event) => patchFilter({ query: event.target.value })}
            />
          </label>
          <label className="text-[12px] font-medium text-muted-foreground">
            發送方式
            <select className={`${filterClass} mt-1 block`} value={filters.kind} onChange={(event) => patchFilter({ kind: event.target.value as NotificationFilterState['kind'] })}>
              <option value="all">全部</option>
              <option value="scheduled">排程</option>
              <option value="manual">手動</option>
            </select>
          </label>
          <label className="text-[12px] font-medium text-muted-foreground">
            業務範圍
            <select className={`${filterClass} mt-1 block`} value={filters.scope} onChange={(event) => patchFilter({ scope: event.target.value as NotificationFilterState['scope'] })}>
              <option value="all">全部</option>
              {(Object.keys(SYSTEM_NOTIFICATION_SCOPE_LABELS) as SystemNotificationScope[]).map((scope) => (
                <option key={scope} value={scope}>{SYSTEM_NOTIFICATION_SCOPE_LABELS[scope]}</option>
              ))}
            </select>
          </label>
          <label className="text-[12px] font-medium text-muted-foreground">
            收件對象
            <select className={`${filterClass} mt-1 block`} value={filters.audience} onChange={(event) => patchFilter({ audience: event.target.value as NotificationFilterState['audience'] })}>
              <option value="all">全部</option>
              <option value="internal">內部同事</option>
              <option value="customer">客人或客戶</option>
            </select>
          </label>
          <label className="text-[12px] font-medium text-muted-foreground">
            收件來源
            <select className={`${filterClass} mt-1 block`} value={filters.recipientSource} onChange={(event) => patchFilter({ recipientSource: event.target.value as NotificationFilterState['recipientSource'] })}>
              <option value="all">全部</option>
              <option value="fixed">固定名單</option>
              <option value="dynamic">依當下資料決定</option>
            </select>
          </label>
          <label className="text-[12px] font-medium text-muted-foreground">
            排程節奏
            <select className={`${filterClass} mt-1 block`} value={filters.cadence} onChange={(event) => patchFilter({ cadence: event.target.value as NotificationFilterState['cadence'] })}>
              <option value="all">全部</option>
              {(Object.keys(SYSTEM_NOTIFICATION_CADENCE_LABELS) as SystemNotificationCadence[]).map((cadence) => (
                <option key={cadence} value={cadence}>{SYSTEM_NOTIFICATION_CADENCE_LABELS[cadence]}</option>
              ))}
            </select>
          </label>
          {filtersActive && (
            <button type="button" className={toolbarButtonClass} onClick={() => setFilters(EMPTY_NOTIFICATION_FILTERS)}>
              清除篩選
            </button>
          )}
        </div>
      </div>
      {visibleDocs.length === 0 ? (
        <p className="rounded-md border border-border bg-white p-6 text-[13px] text-muted-foreground">沒有符合的電郵通知。</p>
      ) : visibleDocs.map((doc) => {
        const setting = settingFor(doc.id);
        const isFcc = doc.id === 'fcc-asana-digest';
        return (
          <NotificationCard
            key={doc.id}
            doc={doc}
            open={expandedIds.has(doc.id)}
            onToggle={() => toggle(doc.id)}
            frequency={isFcc && digest ? describeFccDigestSchedule(digest) : describeNotificationSchedule(setting)}
            to={
              isFcc && digest
                ? (digest.recipients.join('\n') || '未設定收件人')
                : setting.recipients.length > 0
                  ? setting.recipients.join('\n')
                  : undefined
            }
            cc={isFcc ? doc.cc : setting.cc}
            bcc={isFcc ? doc.bcc : setting.bcc}
            extra={
              isFcc
                ? <FccAsanaDigestSettings onChange={setDigest} />
                : (
                  <SystemNotificationSendSettings
                    setting={setting}
                    onChange={(next) => setSettings((current) => ({ ...current, [next.id]: next }))}
                  />
                )
            }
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
        );
      })}
    </div>
  );
}
