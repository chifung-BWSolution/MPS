import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  CornerDownLeft,
  FileText,
  Folder,
  Loader2,
  Search,
  Wrench,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { canAccessSettings } from '@/lib/permissions';
import { applyLocationHash, openInNewTab } from '@/lib/appNavigation';
import {
  buildGlobalSearchEntries,
  groupGlobalSearchResults,
  type GlobalSearchEntry,
  type GlobalSearchGroup,
} from '@/lib/globalSearch';
import { useProjects, projectKindLabel, projectKindOf } from '@/hooks/useProjects';
import { useQuotationClientProjects } from '@/hooks/useQuotationClientProjects';
import { useQuotationProjectTypes } from '@/hooks/useQuotationProjectTypes';
import { useQuotationDocsList } from '@/hooks/useQuotationDocs';
import { useEventQuotes } from '@/hooks/useEventQuotes';
import { useWebQuotes } from '@/hooks/useWebQuotes';
import { useToolsCenterCatalog } from '@/components/tools-center/toolsCenterView';

const GROUP_ICONS: Record<GlobalSearchGroup, typeof Search> = {
  projects: Folder,
  quotes: FileText,
  tools: Wrench,
};

/** 空查詢時每組先列幾筆，讓面板一打開就有東西可點。 */
const IDLE_LIMIT_PER_GROUP = 4;
const QUERY_LIMIT_PER_GROUP = 8;

export function GlobalSearchPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { systemUser } = useAuth();
  const canSeeAdmin = canAccessSettings(systemUser?.role);

  // 只在第一次打開面板後才掛載這個元件，資料也只抓一次並保留在記憶體。
  const {
    projects,
    loading: projectsLoading,
    error: projectsError,
    reload: reloadProjects,
  } = useProjects();
  const {
    records: clientProjects,
    loading: clientProjectsLoading,
    error: clientProjectsError,
    refresh: refreshClientProjects,
  } = useQuotationClientProjects();
  const {
    types: projectTypes,
    loading: typesLoading,
    error: typesError,
    refresh: refreshProjectTypes,
  } = useQuotationProjectTypes();
  const {
    rows: quotationDocs,
    loading: docsLoading,
    error: docsError,
    refresh: refreshDocs,
  } = useQuotationDocsList();
  const {
    quotes: eventQuotes,
    loading: eventLoading,
    error: eventError,
    reload: reloadEventQuotes,
  } = useEventQuotes();
  const {
    quotes: webQuotes,
    loading: webLoading,
    error: webError,
    reload: reloadWebQuotes,
  } = useWebQuotes();
  const catalog = useToolsCenterCatalog(canSeeAdmin);

  const tools = useMemo(
    () =>
      catalog.flatMap((category) =>
        category.tools.map((tool) => ({
          id: tool.id,
          label: tool.label,
          subtitle: tool.meta.subtitle,
          description: tool.meta.description,
        })),
      ),
    [catalog],
  );

  const entries = useMemo(
    () =>
      buildGlobalSearchEntries({
        masterProjects: projects.map((project) => ({
          id: project.id,
          name: project.name,
          clientName: project.clientName,
          status: project.status,
          relatedType: project.relatedType,
          kindLabel: projectKindLabel(projectKindOf(project)),
        })),
        clientProjects: clientProjects.map((record) => ({
          id: record.id,
          pitchingId: record.pitchingId,
          displayName: record.displayName,
          clientName: record.clientName,
          companyNameZh: record.companyNameZh,
          companyNameEn: record.companyNameEn,
          webandsystemName: record.webandsystemName,
          projectTypeId: record.projectTypeId,
          status: record.status,
        })),
        projectTypes,
        quotationDocs: quotationDocs.map((doc) => ({
          id: doc.id,
          fileName: doc.fileName,
          projectDisplayName: doc.projectDisplayName,
          projectClientName: doc.projectClientName,
          docTypeDisplay: doc.docTypeDisplay,
          fileUrl: doc.fileUrl,
        })),
        eventQuotes: eventQuotes.map((quote) => ({
          id: quote.id,
          quoteNo: quote.quote_no,
          title: quote.title,
          customerName: quote.customer_name,
          status: quote.status,
        })),
        webQuotes: webQuotes.map((quote) => ({
          id: quote.id,
          no: quote.no,
          title: quote.form?.title,
          client: quote.client,
          status: quote.status,
        })),
        tools,
      }),
    [projects, clientProjects, projectTypes, quotationDocs, eventQuotes, webQuotes, tools],
  );

  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const lastLoadedAtRef = useRef(0);

  const hasQuery = query.trim().length > 0;
  const sections = useMemo(
    () =>
      groupGlobalSearchResults(
        entries,
        query,
        hasQuery ? QUERY_LIMIT_PER_GROUP : IDLE_LIMIT_PER_GROUP,
      ),
    [entries, query, hasQuery],
  );
  const flat = useMemo(() => sections.flatMap((section) => section.items), [sections]);
  const activeIndex = flat.length > 0 ? Math.min(index, flat.length - 1) : -1;

  const loading =
    projectsLoading ||
    clientProjectsLoading ||
    typesLoading ||
    docsLoading ||
    eventLoading ||
    webLoading;
  const firstError =
    projectsError ||
    clientProjectsError ||
    typesError ||
    docsError ||
    eventError ||
    webError;

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  // 元件第一次打開後才掛載；之後每次重開若距離上次載入超過 30 秒就重抓，
  // 避免新增的項目／報價要整頁重新整理才搜得到。
  useEffect(() => {
    if (loading) return;
    lastLoadedAtRef.current = Date.now();
  }, [loading]);

  useEffect(() => {
    if (!open) return;
    if (lastLoadedAtRef.current === 0) return;
    if (Date.now() - lastLoadedAtRef.current < 30_000) return;
    lastLoadedAtRef.current = Date.now();
    void reloadProjects();
    void refreshClientProjects();
    void refreshProjectTypes();
    void refreshDocs();
    void reloadEventQuotes();
    void reloadWebQuotes();
  }, [
    open,
    reloadProjects,
    refreshClientProjects,
    refreshProjectTypes,
    refreshDocs,
    reloadEventQuotes,
    reloadWebQuotes,
  ]);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-search-index="${activeIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  if (!open) return null;

  const runEntry = (entry: GlobalSearchEntry) => {
    onClose();
    if (entry.target.kind === 'external') {
      openInNewTab(entry.target.url);
      return;
    }
    applyLocationHash(entry.target.hash);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setIndex((prev) =>
        flat.length > 0 ? (Math.max(0, Math.min(prev, flat.length - 1)) + 1) % flat.length : 0,
      );
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setIndex((prev) =>
        flat.length > 0
          ? (Math.max(0, Math.min(prev, flat.length - 1)) - 1 + flat.length) % flat.length
          : 0,
      );
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (activeIndex >= 0) runEntry(flat[activeIndex]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-start justify-center bg-black/30 px-4 pt-[12vh]"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="全局搜尋"
        className="w-full max-w-[600px] overflow-hidden rounded-xl border border-[rgba(13,26,45,0.12)] bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2 border-b border-[rgba(13,26,45,0.08)] px-4 py-3">
          <Search size={15} className="shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜尋項目、報價、工具…"
            aria-label="搜尋項目、報價、工具"
            autoComplete="off"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted-foreground/60"
          />
          <span className="shrink-0 rounded border border-[rgba(13,26,45,0.12)] px-1.5 py-0.5 text-[10.5px] text-muted-foreground">
            Esc
          </span>
        </div>

        <div ref={listRef} className="max-h-[52vh] overflow-y-auto py-1" role="listbox" aria-label="搜尋結果">
          {flat.length === 0 ? (
            <p className="px-4 py-6 text-center text-[12.5px] text-muted-foreground">
              {loading
                ? '正在載入項目與報價…'
                : hasQuery
                  ? `找不到符合「${query.trim()}」的項目、報價或工具`
                  : '尚無可搜尋的項目、報價或工具'}
            </p>
          ) : (
            sections.map((section) => {
              const Icon = GROUP_ICONS[section.group];
              return (
                <div key={section.group}>
                  <div className="px-4 pb-1 pt-2.5 text-[10.5px] font-bold tracking-wider text-muted-foreground">
                    {section.label}
                  </div>
                  {section.items.map((entry) => {
                    const position = flat.indexOf(entry);
                    const active = position === activeIndex;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        data-search-index={position}
                        onMouseEnter={() => setIndex(position)}
                        onClick={() => runEntry(entry)}
                        className={`flex w-full items-center gap-2.5 px-4 py-2 text-left text-[13px] transition-colors ${
                          active ? 'bg-teal-50 text-teal-800' : 'text-foreground'
                        }`}
                      >
                        <Icon size={13} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{entry.label}</span>
                          {entry.sublabel ? (
                            <span className="block truncate text-[11px] text-muted-foreground">
                              {entry.sublabel}
                            </span>
                          ) : null}
                        </span>
                        {entry.meta ? (
                          <span className="shrink-0 text-[11px] text-muted-foreground">{entry.meta}</span>
                        ) : null}
                        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                          {entry.typeLabel}
                        </span>
                        {active ? <CornerDownLeft size={12} className="shrink-0" aria-hidden="true" /> : null}
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[rgba(13,26,45,0.08)] px-4 py-2 text-[11px] text-muted-foreground">
          <div className="flex min-w-0 items-center gap-3">
            <span>↑↓ 選擇</span>
            <span>Enter 開啟</span>
            <span>Esc 關閉</span>
            {loading ? (
              <span className="inline-flex items-center gap-1">
                <Loader2 size={11} className="animate-spin" aria-hidden="true" />
                載入資料中…
              </span>
            ) : null}
            {!loading && firstError ? (
              <span className="truncate text-amber-700">部分資料載入失敗</span>
            ) : null}
          </div>
          {!loading ? <span className="shrink-0">{entries.length} 筆可搜尋</span> : null}
        </div>
      </div>
    </div>
  );
}
