import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/layout/PageHeader';
import { ArrowLeft, Files, Inbox as InboxIcon, RefreshCw, Settings2 } from 'lucide-react';
import { useQuoteInbox } from '@/hooks/useQuoteInbox';
import { QuoteMissingSchema } from '../quote-shared/QuoteMissingSchema';
import { FeatureTabs } from '../FeatureTabs';
import {
  countInboxRows,
  parseQuoteEsignHash,
  quoteEsignFallbackHash,
  quoteEsignQuery,
  quoteEsignRoutePath,
  type QuoteEsignDeepLink,
  type QuoteInboxRow,
} from '@/lib/quoteInbox';
import { applyLocationHash } from '@/lib/appNavigation';
import type { QuoteKind } from '@/lib/quoteEsign';
import { QuoteEsignDetailDrawer } from './QuoteEsignDetailDrawer';
import { QuoteEsignInbox } from './QuoteEsignInbox';
import { QuoteEsignList } from './QuoteEsignList';
import { QuoteEsignSettings } from './QuoteEsignSettings';
import type { QuoteEsignProjectInfo } from './QuoteEsignRow';
import { useQuotationClientProjects } from '@/hooks/useQuotationClientProjects';

type Tab = 'inbox' | 'all' | 'settings';

function readEsignLink(): QuoteEsignDeepLink {
  if (typeof window === 'undefined') return { open: null, project: null, returnTo: null };
  return parseQuoteEsignHash(window.location.hash);
}

/**
 * 抽屜開關只改 hash query，用 replaceState：
 * - 不會每開／關一次就多一筆 history（否則「上一頁」會把抽屜重開）
 * - 不會觸發 AppContext 的頁面導航與 in-flight GET 中止
 * 深連結仍可直接分享／重新載入。
 */
function replaceEsignHash(
  currentModule: string,
  open: { kind: QuoteKind; id: string } | null,
  project: string | null,
  returnTo: string | null,
): void {
  if (typeof window === 'undefined') return;
  const query = quoteEsignQuery(open, project, returnTo);
  const path = quoteEsignRoutePath(currentModule, query);
  try {
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}#${path}`,
    );
  } catch {
    window.location.hash = `#${path}`;
  }
}

/**
 * 工具中心／市場項目／開發項目 → 報價簽署台（quote-esign）
 *
 * 只處理「報價發出之後」的生命週期：待辦、全部報價、簽署設定。
 * 開單與 AI 拆項仍在 quote-event / quote-web。
 * 從哪個一級菜單進入就留在該菜單（URL 與抽屜 query 都在同一 host module）。
 */
export function QuoteEsignTool() {
  const { layoutTheme, currentModule } = useApp();
  const isModern = layoutTheme === 'modern';
  const kicker = currentModule === 'system-dev' ? '開發項目' : currentModule === 'quotation' ? '市場項目' : '工具中心';
  const state = useQuoteInbox();
  const { records: quotationProjects } = useQuotationClientProjects();
  const [tab, setTab] = useState<Tab>('inbox');
  const [open, setOpen] = useState<{ kind: QuoteKind; id: string } | null>(() => readEsignLink().open);
  const [projectFilter, setProjectFilter] = useState<string | null>(() => readEsignLink().project);
  const [returnTo, setReturnTo] = useState<string | null>(() => readEsignLink().returnTo);
  /** 部門隔離：開發預設只看 BWT 報價＋驗收；市場預設只看 BWL 活動報價；工具中心不隔離。 */
  const [showAllDepartments, setShowAllDepartments] = useState(false);
  const scopedModule = currentModule === 'system-dev' || currentModule === 'quotation';
  const departmentKinds = useMemo<Set<QuoteKind> | null>(() => {
    if (currentModule === 'system-dev') return new Set<QuoteKind>(['web', 'acceptance']);
    if (currentModule === 'quotation') return new Set<QuoteKind>(['event']);
    return null;
  }, [currentModule]);
  const projectById = useMemo(() => {
    const map = new Map<string, QuoteEsignProjectInfo>();
    for (const record of quotationProjects) {
      map.set(record.id, {
        pitchingId: record.pitchingId,
        displayName: record.displayName,
        status: record.status,
      });
    }
    return map;
  }, [quotationProjects]);
  const fallbackHash = quoteEsignFallbackHash(currentModule);
  /** 抽屜內是否真的做過變更；只用來決定關閉時要不要重抓清單。 */
  const drawerChangedRef = useRef(false);
  /** 非同步動作完成時用來判斷抽屜是否仍開著，避免動作途中關閉後漏刷新。 */
  const openRef = useRef(open);

  // 深連結：?open=event:<id> / ?project=<projectId>。
  // 頁內開關抽屜用 replaceState（見上），所以只有外部 hash 變更（上一頁／貼上網址）才需要在這裡同步。
  useEffect(() => {
    const sync = () => {
      const parsed = readEsignLink();
      openRef.current = parsed.open;
      setOpen(parsed.open);
      setProjectFilter(parsed.project);
      setReturnTo(parsed.returnTo);
    };
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  const now = Date.now();
  const departmentRows = useMemo(
    () =>
      departmentKinds && !showAllDepartments
        ? state.rows.filter((row) => departmentKinds.has(row.kind))
        : state.rows,
    [state.rows, departmentKinds, showAllDepartments],
  );
  const scopedRows = useMemo(
    () => (projectFilter ? departmentRows.filter((row) => row.projectId === projectFilter) : departmentRows),
    [departmentRows, projectFilter],
  );
  const todoCount = useMemo(() => countInboxRows(scopedRows, now), [scopedRows, now]);

  const openRow = (row: QuoteInboxRow) => {
    const next = { kind: row.kind, id: row.id };
    drawerChangedRef.current = false;
    openRef.current = next;
    setOpen(next);
    replaceEsignHash(currentModule, next, projectFilter, returnTo);
  };

  const closeDrawer = () => {
    const shouldReload = drawerChangedRef.current;
    drawerChangedRef.current = false;
    openRef.current = null;
    setOpen(null);
    replaceEsignHash(currentModule, null, projectFilter, returnTo);
    // 單純看過抽屜就關閉（例如點遮罩、Esc、X）不重抓清單；只有實際操作過才刷新。
    if (shouldReload) void state.reload();
  };

  const replaceWithVersion = (id: string) => {
    if (!open) return;
    const next = { kind: open.kind, id };
    drawerChangedRef.current = false;
    openRef.current = next;
    setOpen(next);
    replaceEsignHash(currentModule, next, projectFilter, returnTo);
    void state.reload();
  };

  /** 模組內簽署台的返回鍵：先回進入前的同模組頁面，沒有來源就回模組總覽。 */
  const goBack = () => {
    const target = returnTo || fallbackHash;
    if (!target) return;
    applyLocationHash(target);
  };

  const backButton = fallbackHash ? (
    <button
      type="button"
      onClick={goBack}
      aria-label="返回上一個頁面"
      title="返回上一個頁面"
      className={
        isModern
          ? 'inline-flex h-[31px] items-center gap-1.5 rounded-lg border border-[rgba(13,26,45,0.14)] bg-white pl-[9px] pr-3 text-[12.5px] font-semibold leading-none text-[#0d1a2d] shadow-[0_1px_2px_rgba(11,27,43,0.05),inset_0_1px_0_rgba(255,255,255,0.92)] transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 active:scale-[0.98]'
          : 'group inline-flex h-8 items-center gap-1.5 rounded-md border border-[rgba(13,26,45,0.12)] bg-white pl-2.5 pr-3 text-[12px] font-medium leading-none text-[#0d1a2d] transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 active:scale-[0.98]'
      }
    >
      <ArrowLeft
        size={14}
        className={
          isModern
            ? 'text-teal-600'
            : 'text-teal-600 transition-transform group-hover:-translate-x-0.5'
        }
      />
      <span>返回</span>
    </button>
  ) : null;

  const openRowData = open
    ? state.rows.find((row) => row.kind === open.kind && row.id === open.id)
    : undefined;

  const tabs = useMemo(
    () => [
      { id: 'inbox' as const, label: '待辦', icon: InboxIcon, badge: todoCount },
      { id: 'all' as const, label: '全部報價', icon: Files },
      { id: 'settings' as const, label: '簽署設定', icon: Settings2 },
    ],
    [todoCount],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        backAction={backButton}
        kicker={kicker}
        title="報價簽署台"
        badge={
          isModern && state.lastLoadedAt
            ? `更新於 ${new Date(state.lastLoadedAt).toLocaleTimeString('zh-HK', { hour: '2-digit', minute: '2-digit' })}`
            : undefined
        }
        description="集中處理已發出報價與驗收單的待辦：補章、作廢、新版本、關聯專案與轉發票；開單仍在原報價工具。"
        actions={
          isModern ? (
            <button
              type="button"
              onClick={() => void state.reload()}
              disabled={state.loading}
              className="m-btn m-btn-ghost disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className={state.loading ? 'animate-spin' : undefined} />
              重新整理
            </button>
          ) : (
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {state.lastLoadedAt && (
                <span className="text-[11px] text-slate-400">
                  更新於{' '}
                  {new Date(state.lastLoadedAt).toLocaleTimeString('zh-HK', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              )}
              <button
                type="button"
                onClick={() => void state.reload()}
                disabled={state.loading}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2.5 text-[12px] font-medium text-[#0d1a2d] transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 disabled:opacity-50"
              >
                <RefreshCw size={13} className={state.loading ? 'animate-spin' : undefined} />
                重新整理
              </button>
            </div>
          )
        }
      />

      {state.missingSchema ? (
        <QuoteMissingSchema message="簽署功能尚未啟用：請先執行 supabase/migrations/20261209153000_quote_esign_v2.sql，建立生命週期欄位與簽署相關資料表。" />
      ) : (
        <>
          <FeatureTabs items={tabs} value={tab} onChange={(next) => setTab(next as Tab)} ariaLabel="報價簽署台分頁" />

          {scopedModule && departmentKinds ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-3 py-2 text-[12px]">
              <span className="text-slate-600">
                預設只顯示
                <span className="mx-1 font-medium text-[#0d1a2d]">
                  {currentModule === 'system-dev' ? 'BWT 開發報價與驗收單' : 'BWL 活動報價'}
                </span>
                部門單據。
              </span>
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={showAllDepartments}
                  onChange={(event) => setShowAllDepartments(event.target.checked)}
                  className="h-3.5 w-3.5 accent-teal-600"
                />
                顯示全部部門單據
              </label>
            </div>
          ) : null}

          {projectFilter && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-teal-100 bg-teal-50 px-3 py-2 text-[12px] text-teal-800">
              <span>只顯示已關聯此專案的報價。</span>
              <button
                type="button"
                onClick={() => {
                  setProjectFilter(null);
                  replaceEsignHash(currentModule, open, null, returnTo);
                }}
                className="font-medium underline hover:text-teal-900"
              >
                清除專案篩選
              </button>
            </div>
          )}

          {state.signingTablesMissing && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
              留言資料表尚未建立，待辦會缺少未讀留言數；請先執行 migration。
            </p>
          )}

          {state.error && <p className="text-sm text-destructive">{state.error}</p>}

          {tab === 'inbox' && (
            <QuoteEsignInbox
              rows={scopedRows}
              loading={state.loading}
              onOpen={openRow}
              now={now}
              projectById={projectById}
            />
          )}

          {tab === 'all' && (
            <QuoteEsignList
              rows={departmentRows}
              loading={state.loading}
              onOpen={openRow}
              projectFilter={projectFilter}
              projectById={projectById}
            />
          )}

          {tab === 'settings' && <QuoteEsignSettings />}
        </>
      )}

      {open && !state.missingSchema && (
        <QuoteEsignDetailDrawer
          key={`${open.kind}:${open.id}`}
          kind={open.kind}
          quoteId={open.id}
          title={openRowData?.title || '報價單'}
          customerName={openRowData?.customerName || ''}
          status={openRowData?.status || 'draft'}
          version={openRowData?.version || 1}
          quoteNo={openRowData?.quoteNo || ''}
          onClose={closeDrawer}
          onReplaced={replaceWithVersion}
          onChanged={() => {
            drawerChangedRef.current = true;
            // 動作還在途中、抽屜已被關掉時，完成後直接刷新，不等下一次開關。
            if (!openRef.current) {
              drawerChangedRef.current = false;
              void state.reload();
            }
          }}
          onCommentsRead={() => {
            if (open) state.clearUnread(open.kind, open.id);
          }}
        />
      )}
    </div>
  );
}
