import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Database, FlaskConical, Layers, Loader2, Power, ScanSearch } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/context/AppContext';
import { useWebsiteProfiles } from '@/hooks/useWebsiteProfiles';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  approveAltSuggestions,
  altErrorMessage,
  deleteAltRun,
  fetchAltModelUsage,
  fetchAltRunBundle,
  fetchAltSettings,
  fetchAltUsageToday,
  fetchSeoKeywordOptions,
  invokeAltFunction,
  isAltSchemaMissing,
  isAltSyncSchemaMissing,
  listAltRuns,
  executeGrokbotFill,
  fetchGrokbotStatus,
  fetchGrokbotTask,
  markAltRunExported,
  normalizeAltRun,
  rejectAltSuggestions,
  resetAltSuggestion,
  startShopifyOAuth,
  updateAltSuggestion,
  updateAltRunKeyword,
} from '@/lib/altApi.ts';
import {
  buildAltExportRows,
  copyTextToClipboard,
  downloadTextFile,
  exportFilename,
  toChecklist,
  toCsv,
  toJson,
  toTsv,
} from '@/lib/altCsv.ts';
import type { AltModelUsagePoint } from '@/lib/altModels.ts';
import {
  buildAltCopyText,
  inferAltFillPlatform,
  resolveAltFillTarget,
  siteTargetForRun,
  type AltFillHandoffItem,
} from '@/lib/altFillTargets.ts';
import {
  approvableIdentitiesAfterGenerate,
  isRowSelectedToGenerate,
  isRowUngenerated,
} from '@/lib/altActionState.ts';
import { startFramerOAuth } from '@/lib/readdyFramerApi.ts';
import { canManageAltPilot } from '@/lib/altPermissions.ts';
import { evaluateAlt } from '@/lib/altQuality.ts';
import { truncateText } from '@/lib/altText.ts';
import { normalizePageUrl } from '@/lib/altUrl.ts';
import type {
  AltAnalyzeResponse,
  AltGenerateResponse,
  AltImageCandidate,
  AltKeywordOption,
  AltPageContext,
  AltRegenerateResponse,
  AltRow,
  AltGrokbotStatusResponse,
  AltGrokbotTaskRow,
  AltRunRow,
  AltSettingsRow,
  AltSiteTargetRow,
  AltSuggestionRow,
  AltUsageSummary,
  AltVerifyResult,
} from '@/lib/altTypes.ts';
import { AltBatchPage } from './AltBatchPage';
import { AltDetailDrawer } from './AltDetailDrawer';
import { AltDiagnosticsPanel } from './AltDiagnosticsPanel';
import { AltEmptyState } from './AltEmptyState';
import { AltFillHandoffDialog } from './AltFillHandoffDialog';
import { AltPilotDemoPage } from './AltPilotDemoPage';
import { AltExportBar } from './AltExportBar';
import { AltImageTable } from './AltImageTable';
import { AltPilotHeader } from './AltPilotHeader';
import { AltSyncPanel } from './AltSyncPanel';
import {
  displayAlt,
  imageFromSuggestion,
  imageIdentity,
  isExportableSuggestion,
  isPendingRow,
  pageFromRunRow,
  readAltPilotView,
  readRunIdFromHash,
  replaceAltPilotView,
  replaceRunHash,
  suggestionIdentity,
} from './AltPilotUtils';
import {
  findSiteForUrl,
  keywordPayloadForAnalyze,
  resolveUrlOnSiteChange,
  runMatchesSiteRecord,
} from '@/lib/altSiteTargets.ts';
import { AltRunHistory } from './AltRunHistory';
import { FramerPasteGuide } from './FramerPasteGuide';
import { PageSummaryCard } from './PageSummaryCard';

function canonicalPageUrl(raw: string): string {
  try {
    const url = new URL(normalizePageUrl(raw));
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
    return url.href;
  } catch {
    return raw.trim();
  }
}

function runMatchesSite(
  run: Pick<AltRunRow, 'site_id' | 'page_host' | 'page_url'>,
  site: { id: string; domainUrl?: string },
  requireDomainMatch = false,
): boolean {
  return runMatchesSiteRecord(run, site, { requireDomainMatch });
}

function ErrorBanner({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] text-rose-700">
      <AlertTriangle size={15} className="mt-0.5 shrink-0" />
      <p className="min-w-0 flex-1 leading-relaxed">{message}</p>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-7 shrink-0 px-2 text-[11px] text-rose-700 hover:bg-rose-100"
        onClick={onRetry}
      >
        重試
      </Button>
    </div>
  );
}

function SchemaMissingNotice({
  onRetry,
  retrying,
  onPreviewDemo,
}: {
  onRetry: () => void;
  retrying: boolean;
  onPreviewDemo: () => void;
}) {
  return (
    <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-6 shadow-card">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-amber-50 text-amber-700">
          <Database size={18} />
        </span>
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold text-[#0d1a2d]">ALT 助手尚未啟用</h2>
          <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
            資料表還未建立。請先執行本機 migration，再按「重新檢查」。
          </p>
          <code className="mt-2 inline-block rounded border border-border bg-[#f8fafc] px-2 py-1 text-[11px] text-[#0d1a2d]">
            supabase/migrations/20261125183000_alt_pilot.sql
          </code>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5 bg-white"
          onClick={onRetry}
          disabled={retrying}
        >
          {retrying ? <Loader2 size={13} className="animate-spin" /> : null}
          重新檢查
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="gap-1.5 text-[#0D9488] hover:bg-[#f0fdfa]"
          onClick={onPreviewDemo}
        >
          <FlaskConical size={13} />
          預覽介面（示範資料）
        </Button>
      </div>
    </div>
  );
}

function AltPilotDisabledNotice({
  onHistory,
  onRetry,
  retrying,
}: {
  onHistory: () => void;
  onRetry: () => void;
  retrying: boolean;
}) {
  return (
    <div className="rounded-lg border border-amber-200 bg-white p-6 shadow-card">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-amber-50 text-amber-700">
          <Power size={18} />
        </span>
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold text-[#0d1a2d]">ALT 助手目前已停用</h2>
          <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
            <code className="rounded bg-[#f5f8fc] px-1">alt_settings.enabled = false</code>
            。歷史與已生成資料仍在；管理員確認後可用 SQL 開啟。
          </p>
          <code className="mt-2 block rounded border border-border bg-[#f8fafc] px-3 py-2 text-[11px] text-[#0d1a2d]">
            update public.alt_settings set enabled = true where id = 'default';
          </code>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5 bg-white"
          onClick={onHistory}
        >
          查看歷史
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="gap-1.5 text-[#0D9488] hover:bg-[#f0fdfa]"
          onClick={onRetry}
          disabled={retrying}
        >
          {retrying ? <Loader2 size={13} className="animate-spin" /> : null}
          重新檢查
        </Button>
      </div>
    </div>
  );
}

function LoadingCard({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center gap-2 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-6 py-16 text-[12px] text-muted-foreground shadow-card">
      <Loader2 size={16} className="animate-spin text-[#0D9488]" />
      {label}
    </div>
  );
}

function AltPilotViewTabs({
  view,
  onChange,
}: {
  view: 'single' | 'batch';
  onChange: (view: 'single' | 'batch') => void;
}) {
  return (
    <div className="inline-flex h-8 items-center gap-0.5 rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-0.5 shadow-sm">
      <button
        type="button"
        onClick={() => onChange('single')}
        className={`flex h-full items-center gap-1.5 rounded px-3 text-[12px] font-medium transition-colors ${
          view === 'single' ? 'bg-[#0D9488] text-white' : 'text-muted-foreground hover:text-[#0d1a2d]'
        }`}
      >
        <ScanSearch size={13} />
        單頁生成
      </button>
      <button
        type="button"
        onClick={() => onChange('batch')}
        className={`flex h-full items-center gap-1.5 rounded px-3 text-[12px] font-medium transition-colors ${
          view === 'batch' ? 'bg-[#0D9488] text-white' : 'text-muted-foreground hover:text-[#0d1a2d]'
        }`}
      >
        <Layers size={13} />
        站點盤點
      </button>
    </div>
  );
}

function withDrafts(
  suggestions: AltSuggestionRow[],
  drafts: Record<string, string>,
): AltSuggestionRow[] {
  return suggestions.map((suggestion) => {
    const draft = drafts[suggestion.id];
    if (draft == null) return suggestion;
    const next = draft.trim();
    return {
      ...suggestion,
      suggested_alt: next,
      final_alt: suggestion.status === 'approved' ? next : suggestion.final_alt,
    };
  });
}

function AltPilotRealPage({ onPreviewDemo }: { onPreviewDemo: () => void }) {
  const { profiles, loading: sitesLoading } = useWebsiteProfiles();
  const { user } = useApp();
  const reviewerId = user.id && user.id !== '0' ? user.id : null;

  const [view, setView] = useState<'single' | 'batch'>(readAltPilotView);
  const [settings, setSettings] = useState<AltSettingsRow | null>(null);
  const [usage, setUsage] = useState<AltUsageSummary | null>(null);
  const [modelUsage, setModelUsage] = useState<AltModelUsagePoint[]>([]);
  const [runs, setRuns] = useState<AltRunRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [bootstrapLoading, setBootstrapLoading] = useState(true);
  const [runLoading, setRunLoading] = useState(false);

  const [siteId, setSiteId] = useState('');
  const [url, setUrl] = useState('');
  const [keywords, setKeywords] = useState<AltKeywordOption[]>([]);
  const [keyword, setKeyword] = useState('');

  const [run, setRun] = useState<AltRunRow | null>(null);
  const [page, setPage] = useState<AltPageContext | null>(null);
  const [images, setImages] = useState<AltImageCandidate[]>([]);
  const [suggestions, setSuggestions] = useState<AltSuggestionRow[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const [analyzing, setAnalyzing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [verifyResult, setVerifyResult] = useState<AltVerifyResult | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [deletingRunId, setDeletingRunId] = useState<string | null>(null);
  const [detailIdentity, setDetailIdentity] = useState<string | null>(null);
  const [siteTarget, setSiteTarget] = useState<AltSiteTargetRow | null>(null);
  const [siteTargetsSchemaReady, setSiteTargetsSchemaReady] = useState(true);
  const [coverage, setCoverage] = useState<{ covered: number; total: number; hasMore: boolean } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [syncPanelOpen, setSyncPanelOpen] = useState(false);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [handoffItems, setHandoffItems] = useState<AltFillHandoffItem[]>([]);
  const [handoffOAuthProvider, setHandoffOAuthProvider] = useState<'framer' | 'shopify' | null>(null);
  const [handoffMessage, setHandoffMessage] = useState('');
  const [grokbotStatus, setGrokbotStatus] = useState<AltGrokbotStatusResponse | null>(null);
  const [grokbotTask, setGrokbotTask] = useState<AltGrokbotTaskRow | null>(null);
  const canManage = canManageAltPilot(user.role);

  const runIdRef = useRef<string | null>(null);
  const keywordSiteIdRef = useRef('');
  const grokbotPollRef = useRef<number | null>(null);
  const openedForSiteRef = useRef(false);
  const applyingRunRef = useRef(false);

  const sites = useMemo(() => {
    const websites = profiles.filter((profile) => profile.profileType === 'website');
    const source = websites.length > 0 ? websites : profiles;
    return [...source].sort((a, b) => a.level - b.level || a.websiteName.localeCompare(b.websiteName));
  }, [profiles]);

  const refreshRuns = useCallback(async () => {
    setHistoryLoading(true);
    try {
      setRuns(await listAltRuns(30));
    } catch (refreshError) {
      if (isAltSchemaMissing(refreshError)) setSchemaMissing(true);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const refreshUsage = useCallback(async () => {
    if (!settings) return;
    try {
      setUsage(await fetchAltUsageToday(settings.daily_call_limit));
    } catch (refreshError) {
      if (isAltSchemaMissing(refreshError)) setSchemaMissing(true);
    }
  }, [settings]);

  const refreshRun = useCallback(async (runId: string) => {
    try {
      const bundle = await fetchAltRunBundle(runId);
      setRun(bundle.run);
      setSuggestions(bundle.suggestions);
      setImages(bundle.suggestions.map(imageFromSuggestion));
      setCoverage({
        covered: bundle.suggestions.length,
        total: Math.max(bundle.run.image_count, bundle.suggestions.length),
        hasMore: bundle.suggestions.length < bundle.run.image_count,
      });
    } catch (refreshError) {
      if (isAltSchemaMissing(refreshError)) setSchemaMissing(true);
      else setError(altErrorMessage(refreshError));
    }
  }, []);

  /** 站點同步設定（alt_site_targets）；表未建立時只顯示提示，不擋分析。 */
  const loadSiteTarget = useCallback(async (targetSiteId: string) => {
    try {
      const data = await invokeAltFunction<{
        schema_ready: boolean;
        targets: AltSiteTargetRow[];
      }>('list_site_targets');
      setSiteTargetsSchemaReady(data?.schema_ready !== false);
      const targets = data?.targets || [];
      const matched =
        targets.find((target) => target.site_id && target.site_id === targetSiteId) ||
        (runIdRef.current
          ? targets.find((target) => target.id === run?.site_target_id) || null
          : null) ||
        null;
      setSiteTarget(matched);
    } catch (targetError) {
      if (isAltSyncSchemaMissing(targetError)) {
        setSiteTargetsSchemaReady(false);
      }
      setSiteTarget(null);
    }
  }, [run?.site_target_id]);

  const loadBootstrap = useCallback(async (): Promise<AltRunRow[] | null> => {
    setBootstrapLoading(true);
    setSchemaMissing(false);
    setError(null);
    try {
      const nextSettings = await fetchAltSettings();
      const [nextUsage, nextRuns] = await Promise.all([
        fetchAltUsageToday(nextSettings.daily_call_limit),
        listAltRuns(30),
      ]);
      setSettings(nextSettings);
      setUsage(nextUsage);
      setRuns(nextRuns);
      return nextRuns;
    } catch (bootstrapError) {
      if (isAltSchemaMissing(bootstrapError)) {
        setSchemaMissing(true);
      } else {
        setError(altErrorMessage(bootstrapError));
      }
      return null;
    } finally {
      setBootstrapLoading(false);
    }
  }, []);

  const loadRun = useCallback(async (runId: string) => {
    setRunLoading(true);
    setError(null);
    applyingRunRef.current = true;
    try {
      const bundle = await fetchAltRunBundle(runId);
      setRun(bundle.run);
      runIdRef.current = bundle.run.id;
      setSiteId((current) => bundle.run.site_id || current);
      setUrl(bundle.run.page_url);
      keywordSiteIdRef.current = bundle.run.site_id || keywordSiteIdRef.current;
      setKeyword(bundle.run.keyword || '');
      setPage(pageFromRunRow(bundle.run));
      setSuggestions(bundle.suggestions);
      setImages(bundle.suggestions.map(imageFromSuggestion));
      setCoverage({
        covered: bundle.suggestions.length,
        total: Math.max(bundle.run.image_count, bundle.suggestions.length),
        hasMore: bundle.suggestions.length < bundle.run.image_count,
      });
      setSelected(new Set());
      setDrafts({});
      setVerifyResult(null);
      setSyncPanelOpen(false);
      setHandoffOpen(false);
      setHandoffItems([]);
      replaceRunHash(bundle.run.id);
    } catch (loadError) {
      if (isAltSchemaMissing(loadError)) setSchemaMissing(true);
      else setError(altErrorMessage(loadError));
    } finally {
      setRunLoading(false);
      window.setTimeout(() => {
        applyingRunRef.current = false;
      }, 0);
    }
  }, []);

  const modelStamp = suggestions.map((item) => `${item.id}:${item.provider}`).join('|');

  useEffect(() => {
    if (schemaMissing || !settings?.enabled) return;
    let cancelled = false;
    void fetchAltModelUsage(run?.id ?? null)
      .then((points) => {
        if (!cancelled) setModelUsage(points);
      })
      .catch((modelError) => {
        if (cancelled) return;
        if (isAltSchemaMissing(modelError)) setSchemaMissing(true);
        else setModelUsage([]);
      });
    return () => {
      cancelled = true;
    };
  }, [schemaMissing, settings?.enabled, run?.id, usage?.today, modelStamp]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const nextRuns = await loadBootstrap();
      if (cancelled || !nextRuns) return;
      const target = readRunIdFromHash();
      if (target && target !== runIdRef.current) await loadRun(target);
    })();

    const onHashChange = () => {
      const next = readRunIdFromHash();
      if (next && next !== runIdRef.current) void loadRun(next);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      cancelled = true;
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [loadBootstrap, loadRun]);

  const clearDisplayedRun = useCallback(() => {
    setRun(null);
    runIdRef.current = null;
    setPage(null);
    setImages([]);
    setSuggestions([]);
    setSelected(new Set());
    setDrafts({});
    setVerifyResult(null);
    setCoverage(null);
    setSyncPanelOpen(false);
    setHandoffOpen(false);
    setHandoffItems([]);
    replaceRunHash(null);
  }, []);

  const latestRequestRef = useRef(0);

  const showLatestRunForSite = useCallback(
    async (targetSiteId: string, options?: { requireDomainMatch?: boolean }) => {
      const site = sites.find((item) => item.id === targetSiteId);
      if (!site) return;
      const requestId = ++latestRequestRef.current;
      try {
        const rows = await listAltRuns(100);
        if (requestId !== latestRequestRef.current) return;
        const matched = rows.filter((row) =>
          runMatchesSite(row, site, Boolean(options?.requireDomainMatch)),
        );
        const latest = matched.find((row) => row.generated_count > 0) || matched[0];
        if (latest) {
          if (latest.id !== runIdRef.current) await loadRun(latest.id);
          return;
        }
        if (requestId !== latestRequestRef.current) return;
        clearDisplayedRun();
      } catch (latestError) {
        if (requestId !== latestRequestRef.current) return;
        if (isAltSchemaMissing(latestError)) setSchemaMissing(true);
        else setError(altErrorMessage(latestError));
      }
    },
    [sites, clearDisplayedRun, loadRun],
  );

  useEffect(() => {
    if (bootstrapLoading || sitesLoading || schemaMissing) return;
    if (readRunIdFromHash() || openedForSiteRef.current) return;
    const first = sites.find((site) => site.domainUrl) || sites[0];
    if (!first) return;
    openedForSiteRef.current = true;
    setSiteId(first.id);
    const defaultUrl = resolveUrlOnSiteChange(first);
    if (defaultUrl) setUrl(defaultUrl);
    void showLatestRunForSite(first.id, { requireDomainMatch: true });
  }, [bootstrapLoading, sitesLoading, schemaMissing, sites, showLatestRunForSite]);

  useEffect(() => {
    if (siteId || sites.length === 0 || openedForSiteRef.current || readRunIdFromHash()) return;
    const first = sites.find((site) => site.domainUrl) || sites[0];
    if (!first) return;
    setSiteId(first.id);
    const defaultUrl = resolveUrlOnSiteChange(first);
    if (!url.trim() && defaultUrl) setUrl(defaultUrl);
  }, [sites, siteId, url]);

  useEffect(() => {
    if (!siteId) {
      setKeywords([]);
      setSiteTarget(null);
      return;
    }
    let cancelled = false;
    void fetchSeoKeywordOptions(siteId)
      .then((options) => {
        if (cancelled) return;
        setKeywords(options);
        setKeyword((previous) => {
          if (keywordSiteIdRef.current === siteId && previous.trim()) return previous;
          const preferred =
            options.find((option) => option.level === 'level_1') || options[0] || null;
          keywordSiteIdRef.current = siteId;
          return preferred?.keyword || '';
        });
      })
      .catch(() => {
        if (!cancelled) setKeywords([]);
      });
    void loadSiteTarget(siteId);
    return () => {
      cancelled = true;
    };
  }, [siteId, loadSiteTarget]);

  useEffect(() => {
    if (!siteId && !run?.id) {
      setGrokbotStatus(null);
      return;
    }
    let cancelled = false;
    void fetchGrokbotStatus({ site_id: siteId, run_id: run?.id })
      .then((status) => {
        if (!cancelled) setGrokbotStatus(status);
      })
      .catch(() => {
        if (!cancelled) setGrokbotStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, [siteId, run?.id]);

  useEffect(() => {
    return () => {
      if (grokbotPollRef.current != null) window.clearTimeout(grokbotPollRef.current);
    };
  }, []);

  const mergeSuggestions = useCallback((incoming: AltSuggestionRow[]) => {
    if (incoming.length === 0) return;
    setSuggestions((previous) => {
      const map = new Map(previous.map((suggestion) => [suggestionIdentity(suggestion), suggestion]));
      for (const suggestion of incoming) map.set(suggestionIdentity(suggestion), suggestion);
      return Array.from(map.values());
    });
  }, []);

  const suggestionByIdentity = useMemo(
    () => new Map(suggestions.map((suggestion) => [suggestionIdentity(suggestion), suggestion])),
    [suggestions],
  );

  const rows: AltRow[] = useMemo(
    () =>
      images.map((image) => ({
        image,
        suggestion: suggestionByIdentity.get(imageIdentity(image)) || null,
      })),
    [images, suggestionByIdentity],
  );

  const liveSuggestions = useMemo(
    () => withDrafts(suggestions, drafts),
    [suggestions, drafts],
  );
  const exportableCount = liveSuggestions.filter(isExportableSuggestion).length;
  const failedCount = suggestions.filter((suggestion) => suggestion.status === 'failed').length;

  // 批准後導航用：已確認 target > 公開 HTML 抽到的 platform_meta > 分析時 platform。
  const effectiveSiteTarget = siteTargetForRun(siteTarget, run);
  const fillPlatform = inferAltFillPlatform({
    siteTarget: effectiveSiteTarget,
    runMeta: run?.platform_meta ?? null,
    runPlatform: run?.platform ?? null,
  });
  const buildHandoffItem = (
    suggestion: AltSuggestionRow,
    altOverride?: string,
  ): AltFillHandoffItem => {
    const target = resolveAltFillTarget({
      platform: fillPlatform,
      pageUrl: run?.page_url || '',
      siteTarget: effectiveSiteTarget,
      runMeta: run?.platform_meta ?? null,
      suggestion,
    });
    const alt = buildAltCopyText(
      altOverride ?? suggestion.final_alt ?? suggestion.suggested_alt,
      suggestion.decorative,
    );
    return {
      id: suggestion.id,
      filename: suggestion.filename || String(suggestion.image_url || '').split('/').pop() || '圖片',
      alt,
      target,
    };
  };

  const approvedSuggestionIds = liveSuggestions
    .filter(
      (suggestion) =>
        suggestion.status === 'approved' &&
        (suggestion.decorative || displayAlt(suggestion).length > 0),
    )
    .map((suggestion) => suggestion.id);
  const canFillFramer =
    fillPlatform === 'framer' &&
    Boolean(effectiveSiteTarget?.framer_project_id || effectiveSiteTarget?.framer_project_url) &&
    Boolean(effectiveSiteTarget?.sync_enabled) &&
    canManage;

  const approveLabel = '批准並由 GrokBot 填入';

  const openHandoff = (
    rowsToShow: AltSuggestionRow[],
    provider: 'framer' | 'shopify' | null,
    message: string,
  ) => {
    setHandoffItems(rowsToShow.map((row) => buildHandoffItem(row)));
    setHandoffOAuthProvider(provider);
    setHandoffMessage(message);
    setHandoffOpen(true);
  };

  const pollGrokbotFillTask = (taskId: string, runId: string) => {
    if (grokbotPollRef.current != null) window.clearTimeout(grokbotPollRef.current);
    const started = Date.now();
    const tick = async () => {
      try {
        const task = await fetchGrokbotTask(taskId);
        if (task) setGrokbotTask(task);
        const status = task?.status;
        if (!task || status === 'pending' || status === 'running') {
          if (Date.now() - started < 90_000) {
            grokbotPollRef.current = window.setTimeout(() => void tick(), 3_000);
          }
          return;
        }
        await refreshRun(runId);
        if (status === 'succeeded') toast.success('GrokBot 已完成填入');
        else if (status === 'partial') toast.warning(task.error || 'GrokBot 填入只完成一部分');
        else toast.error(task.error || 'GrokBot 填入失敗');
      } catch (pollError) {
        toast.error(altErrorMessage(pollError));
      }
    };
    grokbotPollRef.current = window.setTimeout(() => void tick(), 3_000);
  };

  const runGrokbotFillIds = async (
    ids: string[],
    approvedRows: AltSuggestionRow[],
    options?: { enqueueOffline?: boolean },
  ) => {
    if (!run || ids.length === 0) return;
    const rowsForDialog =
      approvedRows.length > 0
        ? approvedRows
        : suggestions.filter((row) => ids.includes(row.id));
    try {
      const res = await executeGrokbotFill({
        run_id: run.id,
        suggestion_ids: ids,
        site_target_id: effectiveSiteTarget?.id,
        publish: false,
        enqueue_offline: options?.enqueueOffline,
      });
      if (res.status === 'queued' && res.task_id) {
        toast.success(res.message);
        setGrokbotTask({
          id: res.task_id,
          kind: 'fill_alt',
          run_id: run.id,
          site_id: run.site_id,
          site_target_id: effectiveSiteTarget?.id || null,
          platform: res.platform,
          page_url: run.page_url,
          status: 'pending',
          idempotency_key: '',
          payload: {},
          result: { results: res.results } as AltGrokbotTaskRow['result'],
          progress: { done: res.summary.synced, total: res.summary.total },
          error: null,
          worker_id: null,
          created_by: null,
          claimed_at: null,
          completed_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        pollGrokbotFillTask(res.task_id, run.id);
        return;
      }
      if (res.status === 'succeeded') {
        toast.success(res.message);
        await refreshRun(run.id);
        return;
      }
      if (res.status === 'partial') {
        toast.warning(res.message);
        await refreshRun(run.id);
        return;
      }
      openHandoff(rowsForDialog, res.oauth_provider, res.message);
      toast.info(res.message);
    } catch (fillError) {
      toast.error(altErrorMessage(fillError));
    }
  };

  const handleCopyOAuthLink = async (provider: 'framer' | 'shopify') => {
    try {
      if (provider === 'framer') {
        const started = await startFramerOAuth();
        const copied = await copyTextToClipboard(started.authorization_url);
        if (copied) toast.success('已複製 Framer OAuth 連結，請貼到本機 Chrome「Login」完成一次授權');
        else toast.warning('已取得 Framer OAuth 連結，但剪貼簿被拒，請再試一次。');
        return;
      }
      const shopDomain = (
        effectiveSiteTarget?.shopify_shop_domain ||
        run?.platform_meta?.shopify_shop_domain ||
        grokbotStatus?.shopify_shop_domain ||
        ''
      ).trim();
      if (!siteId || !shopDomain) {
        toast.error('尚未設定 Shopify shop domain，無法產生 OAuth 連結。');
        return;
      }
      const started = await startShopifyOAuth({ site_id: siteId, shop_domain: shopDomain });
      const copied = await copyTextToClipboard(started.authorization_url);
      if (copied) toast.success('已複製 Shopify OAuth 連結，請貼到本機 Chrome「Login」完成一次授權');
      else toast.warning('已取得 Shopify OAuth 連結，但剪貼簿被拒，請再試一次。');
    } catch (oauthError) {
      toast.error(altErrorMessage(oauthError));
    }
  };

  const openFramerFill = async (ids: string[]) => {
    if (ids.length === 0) return;
    setHandoffOpen(false);
    const matched = suggestions.filter((row) => ids.includes(row.id));
    await runGrokbotFillIds(ids, matched);
  };

  const openInventoryRun = useCallback(
    async (runId: string) => {
      latestRequestRef.current += 1;
      applyingRunRef.current = true;
      setView('single');
      replaceAltPilotView('single');
      setRunLoading(true);
      setError(null);
      try {
        const bundle = await fetchAltRunBundle(runId);
        const pageKey = canonicalPageUrl(bundle.run.page_url);
        const history =
          bundle.run.generated_count > 0
            ? bundle.run
            : (await listAltRuns(100, bundle.run.site_id)).find(
                (row) => row.generated_count > 0 && canonicalPageUrl(row.page_url) === pageKey,
              );
        await loadRun((history || bundle.run).id);
      } catch (openError) {
        applyingRunRef.current = false;
        setRunLoading(false);
        if (isAltSchemaMissing(openError)) setSchemaMissing(true);
        else setError(altErrorMessage(openError));
      }
    },
    [loadRun],
  );

  const handleSiteChange = (nextSiteId: string) => {
    if (applyingRunRef.current) {
      setSiteId(nextSiteId);
      return;
    }
    const next = sites.find((site) => site.id === nextSiteId);
    setSiteId(nextSiteId);
    keywordSiteIdRef.current = '';
    setKeyword('');
    setError(null);
    setVerifyResult(null);
    setUrl(resolveUrlOnSiteChange(next));
    clearDisplayedRun();
    void showLatestRunForSite(nextSiteId, { requireDomainMatch: true });
  };

  const handleUrlChange = useCallback((nextUrl: string) => {
    latestRequestRef.current += 1;
    setUrl(nextUrl);
  }, []);

  const analyzeUrl = useCallback(
    async (rawUrl: string, siteOverride?: string) => {
      latestRequestRef.current += 1;
      setAnalyzing(true);
      setError(null);
      setVerifyResult(null);
      try {
        const effectiveSiteId = siteOverride ?? siteId;
        const site = sites.find((item) => item.id === effectiveSiteId);
        const normalized = normalizePageUrl(rawUrl, site?.domainUrl);
        setUrl(normalized);
        // URL 的網域優先：貼任何已登記站點的 URL 都自動對應到該站點，
        // 不再被下拉選單的上一個站點限制。
        const matchedSite = findSiteForUrl(sites, normalized);
        const targetSiteId = matchedSite?.id || effectiveSiteId;
        const switchingSite = Boolean(matchedSite && matchedSite.id !== siteId);
        if (switchingSite && matchedSite) {
          keywordSiteIdRef.current = '';
          setKeyword('');
          setSiteId(matchedSite.id);
          toast.info(`已對應站點：${matchedSite.websiteName || matchedSite.id}`);
        }
        const keywordForAnalyze = keywordPayloadForAnalyze({
          keyword,
          selectedSiteId: siteId,
          matchedSiteId: matchedSite?.id || null,
        });
        const data = await invokeAltFunction<AltAnalyzeResponse>('analyze', {
          site_id: targetSiteId || undefined,
          site_target_id:
            matchedSite && siteTarget?.site_id === matchedSite.id ? siteTarget?.id : undefined,
          url: normalized,
          keyword: keywordForAnalyze,
        });
        setRun(normalizeAltRun(data.run));
        runIdRef.current = data.run.id;
        replaceRunHash(data.run.id);
        setPage(data.page);
        setImages(data.images);
        setSuggestions([]);
        setDrafts({});
        setHandoffOpen(false);
        setHandoffItems([]);
        const nextKeyword = data.run.keyword || (switchingSite ? '' : keyword);
        keywordSiteIdRef.current = targetSiteId || siteId;
        setKeyword(nextKeyword);
        setUsage(data.usage);
        const total = data.image_total ?? data.run.image_count ?? data.images.length;
        setCoverage({
          covered: data.images.length,
          total,
          hasMore: Boolean(data.has_more),
        });
        setSelected(
          new Set(
            data.images
              .filter((image) => !image.decorative && !image.skipReason)
              // 自動預選前 20 張，避免一次誤觸就把整頁（可能上百張）送去做 Vision。
              .slice(0, 20)
              .map(imageIdentity),
          ),
        );
        const coveredLabel = total > data.images.length
          ? `已建檔 ${data.images.length}/${total} 張（其餘可分批載入）`
          : `已抓到 ${data.images.length} 張可處理圖片`;
        toast.success(coveredLabel);
        if (data.notes?.length) {
          for (const note of data.notes.slice(0, 2)) toast.info(note);
        }
        void refreshRuns();
      } catch (analyzeError) {
        if (isAltSchemaMissing(analyzeError)) setSchemaMissing(true);
        else setError(altErrorMessage(analyzeError));
        toast.error(altErrorMessage(analyzeError));
      } finally {
        setAnalyzing(false);
      }
    },
    [sites, siteId, keyword, refreshRuns, siteTarget],
  );

  /** 分批載入其餘圖片實例（超過分析窗口時），不再靜默截斷。 */
  const handleLoadMore = useCallback(async () => {
    if (!run || !coverage?.hasMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const data = await invokeAltFunction<AltAnalyzeResponse>('analyze', {
        run_id: run.id,
        site_id: run.site_id || siteId || undefined,
        url: run.page_url,
        image_offset: coverage.covered,
        keyword: keyword || undefined,
      });
      const existingIdentities = new Set(images.map(imageIdentity));
      const appended = data.images.filter((image) => !existingIdentities.has(imageIdentity(image)));
      setImages((previous) => [...previous, ...appended]);
      // 續載的圖片不自動勾選，避免一次把大量圖片送去 Vision。
      setSelected(new Set());
      const total = data.image_total ?? run.image_count ?? appended.length;
      const covered = coverage.covered + appended.length;
      setCoverage({ covered, total, hasMore: covered < total });
      setPage(data.page);
      await refreshRun(run.id);
      toast.success(appended.length > 0 ? `已載入 ${appended.length} 張` : '沒有更多圖片');
    } catch (loadError) {
      if (isAltSchemaMissing(loadError)) setSchemaMissing(true);
      else setError(altErrorMessage(loadError));
      toast.error(altErrorMessage(loadError));
    } finally {
      setLoadingMore(false);
    }
  }, [run, coverage, images, siteId, keyword, refreshRun]);

  const handleAnalyze = () => {
    if (schemaMissing) {
      toast.info('ALT 助手尚未啟用，請先執行 migration。');
      return;
    }
    if (settings && !settings.enabled) {
      toast.info('ALT 助手目前已停用，請先由管理員開啟 alt_settings.enabled。');
      return;
    }
    if (!url.trim()) {
      toast.info('請先貼上頁面 URL');
      return;
    }
    void analyzeUrl(url);
  };

  const handleReanalyze = () => {
    if (!run) return;
    void analyzeUrl(run.page_url, run.site_id || siteId);
  };

  const generateImages = useCallback(
    async (targets: AltImageCandidate[]) => {
      if (!run) return;
      if (settings && !settings.enabled) {
        toast.info('ALT 助手目前已停用，無法生成 ALT。');
        return;
      }
      if (targets.length === 0) {
        toast.info('請先勾選尚未生成的圖片');
        return;
      }

      const chunkSize = Math.max(1, Math.min(settings?.max_images_per_call ?? 6, 6));
      setGenerating(true);
      setProgress({ done: 0, total: targets.length });
      setError(null);
      const approvableIds: string[] = [];

      try {
        for (let index = 0; index < targets.length; index += chunkSize) {
          const chunk = targets.slice(index, index + chunkSize);
          const data = await invokeAltFunction<AltGenerateResponse>('generate', {
            run_id: run.id,
            images: chunk,
            keyword: keyword || undefined,
          });
          mergeSuggestions(data.suggestions);
          approvableIds.push(...approvableIdentitiesAfterGenerate(data.suggestions));
          setUsage(data.usage);
          setProgress({
            done: Math.min(index + chunk.length, targets.length),
            total: targets.length,
          });
          if (data.errors.length > 0) {
            const quota = data.errors.some((item) => item.code === 'quota_exceeded');
            toast.warning(
              `${data.errors.length} 張未成功${quota ? '（今日配額用盡）' : ''}，詳情請看列表提示。`,
            );
            if (quota) break;
          }
        }

        await refreshRun(run.id);
        void refreshUsage();
        void refreshRuns();
        setSelected(new Set(approvableIds));
        setDrafts({});
        toast.success('ALT 生成完成');
      } catch (generateError) {
        if (isAltSchemaMissing(generateError)) setSchemaMissing(true);
        setError(altErrorMessage(generateError));
        toast.error(altErrorMessage(generateError));
        await refreshRun(run.id);
      } finally {
        setGenerating(false);
        setProgress(null);
      }
    },
    [run, settings, keyword, mergeSuggestions, refreshRun, refreshUsage, refreshRuns],
  );

  const handleGenerateOne = (image: AltImageCandidate) => {
    void generateImages([image]);
  };

  const handleGenerateAll = useCallback(async () => {
    if (!run) return;
    let collected = images;
    let covered = coverage?.covered ?? images.length;
    let total = coverage?.total ?? images.length;
    let hasMore = Boolean(coverage?.hasMore);
    if (hasMore) {
      setLoadingMore(true);
      try {
        while (hasMore) {
          const data = await invokeAltFunction<AltAnalyzeResponse>('analyze', {
            run_id: run.id,
            site_id: run.site_id || siteId || undefined,
            url: run.page_url,
            image_offset: covered,
            keyword: keyword || undefined,
          });
          const existing = new Set(collected.map(imageIdentity));
          const appended = data.images.filter((image) => !existing.has(imageIdentity(image)));
          collected = [...collected, ...appended];
          covered += appended.length;
          total = data.image_total ?? total;
          hasMore = covered < total && appended.length > 0;
        }
        setImages(collected);
        setCoverage({ covered, total, hasMore: false });
      } catch (loadError) {
        if (isAltSchemaMissing(loadError)) setSchemaMissing(true);
        else setError(altErrorMessage(loadError));
        toast.error(altErrorMessage(loadError));
        return;
      } finally {
        setLoadingMore(false);
      }
    }
    const suggestionMap = new Map(suggestions.map((suggestion) => [suggestionIdentity(suggestion), suggestion]));
    const targets = collected.filter((image) =>
      isRowUngenerated({
        image,
        suggestion: suggestionMap.get(imageIdentity(image)) || null,
      }),
    );
    await generateImages(targets);
  }, [run, images, coverage, siteId, keyword, suggestions, generateImages]);

  const handleDraftChange = (id: string, value: string) => {
    setDrafts((previous) => ({ ...previous, [id]: value }));
  };

  const saveInlineAlt = async (id: string, value: string): Promise<AltSuggestionRow | null> => {
    const suggestion = suggestions.find((item) => item.id === id);
    if (!suggestion) return null;
    const clean = value.trim();
    if (clean === (suggestion.suggested_alt || '').trim()) {
      setDrafts((previous) => {
        const next = { ...previous };
        delete next[id];
        return next;
      });
      return suggestion;
    }

    // 改字後重新跑同一套品質規則，避免舊的 issues／risk 卡住批准或誤放行。
    const pageContext = page || (run ? pageFromRunRow(run) : null);
    const quality = pageContext
      ? evaluateAlt({
          alt: clean,
          page: pageContext,
          image: imageFromSuggestion(suggestion),
          keyword: suggestion.keyword,
          existingAlts: suggestions
            .filter((item) => item.id !== id && item.status !== 'rejected')
            .map((item) => displayAlt(item))
            .filter(Boolean),
          decorative: suggestion.decorative,
          keywordCandidates: suggestion.keyword_candidates,
          siteVocabulary: suggestion.keyword_candidates.map((candidate) => candidate.keyword),
          pageEvidence: suggestion.page_evidence,
          localEvidenceIds: suggestion.local_evidence.map((evidence) => evidence.id),
          draft: {
            used_local_evidence_ids: suggestion.used_local_evidence_ids,
            used_page_evidence: suggestion.page_evidence?.id || '',
            used_keyword_candidate_ids: suggestion.used_keyword_candidate_ids,
          },
        })
      : null;

    const patch: Parameters<typeof updateAltSuggestion>[1] = {
      suggested_alt: clean,
      short_alt: truncateText(clean, 60),
      ...(quality ? { issues: quality.issues, risk: quality.risk } : {}),
    };
    if (suggestion.status === 'approved') patch.final_alt = clean;

    const saved = await updateAltSuggestion(id, patch);
    mergeSuggestions([saved]);
    setDrafts((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
    return saved;
  };

  const handleSaveAlt = (id: string, value: string) => {
    void saveInlineAlt(id, value).catch((saveError) => {
      toast.error(altErrorMessage(saveError));
    });
  };

  const handleApprove = async (
    id: string,
    alt: string,
    options?: { openFill?: boolean },
  ) => {
    const suggestion = suggestions.find((item) => item.id === id);
    if (!suggestion) return;
    const shouldOpen = options?.openFill !== false;

    setBusyKey(id);
    try {
      const saved = await saveInlineAlt(id, alt);
      if (!saved) return;
      const updated = await approveAltSuggestions([id], reviewerId);
      mergeSuggestions(updated);
      await refreshRun(suggestion.run_id);

      const approved = updated.find((row) => row.id === id) || saved;
      if (!shouldOpen) {
        const copied = await copyTextToClipboard(
          buildAltCopyText(alt, approved.decorative),
        ).catch(() => false);
        toast.success(copied ? '已批准並複製 ALT' : '已批准');
        return;
      }
      await runGrokbotFillIds([id], [approved]);
    } catch (approveError) {
      toast.error(altErrorMessage(approveError));
    } finally {
      setBusyKey(null);
    }
  };

  const handleReject = async (id: string) => {
    const suggestion = suggestions.find((item) => item.id === id);
    if (!suggestion) return;
    setBusyKey(id);
    try {
      const updated = await rejectAltSuggestions([id], reviewerId);
      mergeSuggestions(updated);
      await refreshRun(suggestion.run_id);
      toast.success('已略過');
    } catch (rejectError) {
      toast.error(altErrorMessage(rejectError));
    } finally {
      setBusyKey(null);
    }
  };

  const handleUnapprove = async (id: string) => {
    const suggestion = suggestions.find((item) => item.id === id);
    if (!suggestion) return;
    setBusyKey(id);
    try {
      const updated = await resetAltSuggestion(id);
      mergeSuggestions([updated]);
      await refreshRun(suggestion.run_id);
      toast.success('已解除批准');
    } catch (unapproveError) {
      toast.error(altErrorMessage(unapproveError));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRegenerate = async (id: string) => {
    const suggestion = suggestions.find((item) => item.id === id);
    if (!suggestion) return;
    setBusyKey(id);
    try {
      const data = await invokeAltFunction<AltRegenerateResponse>('regenerate', {
        suggestion_id: id,
        keyword: keyword || undefined,
      });
      mergeSuggestions([data.suggestion]);
      setUsage(data.usage);
      setDrafts((previous) => {
        const next = { ...previous };
        delete next[id];
        return next;
      });
      await refreshRun(suggestion.run_id);
      toast.success('已重新生成');
    } catch (regenerateError) {
      setError(altErrorMessage(regenerateError));
      toast.error(altErrorMessage(regenerateError));
      await refreshRun(suggestion.run_id);
    } finally {
      setBusyKey(null);
    }
  };

  const handleApproveSelected = async () => {
    const targets = rows.filter(
      (row) => selected.has(imageIdentity(row.image)) && row.suggestion && isPendingRow(row),
    );
    if (targets.length === 0) {
      toast.info('請選擇待批准或待生成的圖片');
      return;
    }

    setBusyKey('bulk');
    try {
      const skipped: string[] = [];
      const approvedIds: string[] = [];
      for (const row of targets) {
        const suggestion = row.suggestion!;
        const draft = drafts[suggestion.id];
        let current = suggestion;
        if (draft != null && draft.trim() !== (suggestion.suggested_alt || '').trim()) {
          const saved = await saveInlineAlt(suggestion.id, draft);
          if (saved) current = saved;
        }
        const hardIssue = current.issues.find((issue) => issue.severity === 'hard');
        if (hardIssue) {
          skipped.push(`${current.filename || '圖片'}（${hardIssue.message}）`);
          continue;
        }
        approvedIds.push(suggestion.id);
      }
      const updated = approvedIds.length > 0 ? await approveAltSuggestions(approvedIds, reviewerId) : [];
      mergeSuggestions(updated);
      await refreshRun(targets[0].suggestion!.run_id);
      setSelected(new Set());
      if (updated.length > 0) {
        await runGrokbotFillIds(approvedIds, updated);
      }
      if (skipped.length > 0) {
        toast.warning(
          `已批准 ${updated.length} 張；${skipped.length} 張有硬性品質問題未批准：${skipped[0]}`,
        );
      }
    } catch (approveError) {
      toast.error(altErrorMessage(approveError));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRejectSelected = async () => {
    const targets = rows.filter(
      (row) =>
        selected.has(imageIdentity(row.image)) &&
        row.suggestion &&
        row.suggestion.status !== 'approved',
    );
    if (targets.length === 0) {
      toast.info('請先選擇圖片');
      return;
    }
    setBusyKey('bulk');
    try {
      const ids = targets.map((row) => row.suggestion!.id);
      const updated = await rejectAltSuggestions(ids, reviewerId);
      mergeSuggestions(updated);
      await refreshRun(targets[0].suggestion!.run_id);
      setSelected(new Set());
      toast.success(`已略過 ${updated.length} 張`);
    } catch (rejectError) {
      toast.error(altErrorMessage(rejectError));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggle = (identity: string) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(identity)) next.delete(identity);
      else next.add(identity);
      return next;
    });
  };

  const handleToggleAll = () => {
    const selectable = rows.filter(
      (row) =>
        !row.image.skipReason &&
        row.suggestion?.status !== 'approved' &&
        row.suggestion?.status !== 'rejected',
    );
    if (selectable.length === 0) return;
    const allSelected = selectable.every((row) => selected.has(imageIdentity(row.image)));
    setSelected(
      allSelected ? new Set() : new Set(selectable.map((row) => imageIdentity(row.image))),
    );
  };

  const handleCopy = async (text: string) => {
    if (!text.trim()) {
      toast.info('沒有可複製的 ALT');
      return;
    }
    const copied = await copyTextToClipboard(text);
    if (copied) toast.success('已複製');
    else toast.error('複製失敗，請手動選取');
  };

  const handleCopyApproved = async () => {
    if (!run) return;
    const exportable = liveSuggestions.filter(isExportableSuggestion);
    if (exportable.length === 0) {
      toast.info('先選擇或生成至少一張 ALT');
      return;
    }
    const exportRows = buildAltExportRows(run, exportable);
    const copied = await copyTextToClipboard(toTsv(exportRows));
    if (copied) toast.success(`已複製 ${exportRows.length} 張（檔名 + ALT）`);
    else toast.error('複製失敗');
  };

  const markExported = async (exportable: AltSuggestionRow[]) => {
    if (!run || exportable.length === 0) return;
    try {
      await markAltRunExported(run.id, exportable.length);
      await refreshRun(run.id);
      void refreshRuns();
    } catch (exportError) {
      toast.error(altErrorMessage(exportError));
    }
  };

  const handleExport = async (format: 'csv' | 'json' | 'checklist') => {
    if (!run) return;
    const exportable = liveSuggestions.filter(isExportableSuggestion);
    if (exportable.length === 0) {
      toast.info('先選擇或生成至少一張 ALT 再匯出');
      return;
    }

    const exportRows = buildAltExportRows(run, exportable);
    if (format === 'csv') {
      downloadTextFile(exportFilename(run, 'csv'), toCsv(exportRows), 'text/csv;charset=utf-8');
    } else if (format === 'json') {
      downloadTextFile(
        exportFilename(run, 'json'),
        toJson(run, exportRows),
        'application/json;charset=utf-8',
      );
    } else {
      downloadTextFile(
        exportFilename(run, 'txt'),
        toChecklist(exportRows),
        'text/plain;charset=utf-8',
      );
    }

    await markExported(exportable);
    toast.success(`已匯出 ${exportRows.length} 張 ALT`);
  };

  const handleMarkExported = async () => {
    const exportable = liveSuggestions.filter(isExportableSuggestion);
    if (exportable.length === 0) {
      toast.info('沒有可匯出的 ALT');
      return;
    }
    await markExported(exportable);
    toast.success('已標記為已匯出');
  };

  const handleVerify = async () => {
    if (!run) return;
    setVerifying(true);
    setVerifyResult(null);
    try {
      const result = await invokeAltFunction<AltVerifyResult>('verify', { run_id: run.id });
      setVerifyResult(result);
      if (result.checked === 0) toast.info('沒有可驗證的 ALT');
      else if (result.missing.length === 0) toast.success(`已寫回 ${result.matched}/${result.checked} 張`);
      else toast.warning(`已寫回 ${result.matched}/${result.checked} 張，仍有 ${result.missing.length} 張是舊值`);
    } catch (verifyError) {
      toast.error(altErrorMessage(verifyError));
    } finally {
      setVerifying(false);
    }
  };

  const handleKeywordChange = (nextKeyword: string) => {
    keywordSiteIdRef.current = siteId;
    setKeyword(nextKeyword);
    if (run) {
      void updateAltRunKeyword(run.id, nextKeyword).catch(() => {
        // 關鍵字只是提示，不阻塞流程
      });
    }
  };

  const handleHistorySelect = (runId: string) => {
    setHistoryOpen(false);
    setView('single');
    replaceRunHash(runId);
    void loadRun(runId);
  };

  const handleDeleteRun = async (runId: string) => {
    setDeletingRunId(runId);
    try {
      await deleteAltRun(runId);
      const remaining = runs.filter((item) => item.id !== runId);
      setRuns(remaining);
      if (run?.id === runId) {
        const currentSite = sites.find((item) => item.id === (run.site_id || siteId));
        const nextRun = remaining.find((item) =>
          currentSite ? runMatchesSite(item, currentSite) : item.site_id === run.site_id,
        );
        if (nextRun) {
          void loadRun(nextRun.id);
        } else {
          setRun(null);
          setPage(null);
          setImages([]);
          setSuggestions([]);
          setSelected(new Set());
          setDrafts({});
          setVerifyResult(null);
          replaceRunHash(null);
        }
      }
      toast.success('已刪除歷史紀錄');
    } catch (deleteError) {
      toast.error(altErrorMessage(deleteError));
    } finally {
      setDeletingRunId(null);
    }
  };

  const detailRow = detailIdentity
    ? rows.find((row) => imageIdentity(row.image) === detailIdentity) || null
    : null;
  const detailBusy = Boolean(
    generating ||
      busyKey === 'bulk' ||
      (detailRow?.suggestion && busyKey === detailRow.suggestion.id) ||
      (detailRow && busyKey === imageIdentity(detailRow.image)),
  );

  const busyForRow = (row: AltRow): string | null => {
    const suggestion = row.suggestion;
    if (suggestion && busyKey === suggestion.id) return busyKey;
    if (busyKey === imageIdentity(row.image)) return busyKey;
    return null;
  };

  const approvedCount = liveSuggestions.filter(
    (suggestion) =>
      suggestion.status === 'approved' &&
      (suggestion.decorative || displayAlt(suggestion).length > 0),
  ).length;

  const syncReadiness = (() => {
    if (!canManage) return { enabled: false, reason: '只有管理人員可以自動寫入線上網站' };
    if (!siteTargetsSchemaReady) return { enabled: false, reason: '同步資料表尚未建立' };
    if (!siteTarget) return { enabled: false, reason: '尚未建立站點同步設定' };
    if (!siteTarget.sync_enabled) return { enabled: false, reason: '站點未開啟同步' };
    if (siteTarget.platform === 'framer' && !siteTarget.framer_project_id && !siteTarget.framer_project_url) {
      return { enabled: false, reason: '尚未設定 Framer project' };
    }
    if (siteTarget.platform === 'shopify' && !siteTarget.shopify_shop_domain) {
      return { enabled: false, reason: '尚未設定 Shopify shop domain' };
    }
    if (siteTarget.platform !== 'framer' && siteTarget.platform !== 'shopify') {
      return { enabled: false, reason: '這個平台暫不支援自動寫入，請用 CSV／手動指引' };
    }
    if (approvedCount <= 0) return { enabled: false, reason: '先批准至少一張 ALT' };
    return { enabled: true, reason: '' };
  })();

  const viewTabs = (
    <AltPilotViewTabs
      view={view}
      onChange={(next) => {
        setView(next);
        replaceAltPilotView(next);
      }}
    />
  );

  if (view === 'batch') {
    return (
      <TooltipProvider delayDuration={200}>
        <div className="space-y-5 pb-10">
          {bootstrapLoading ? (
            <>
              <div className="flex justify-end">{viewTabs}</div>
              <LoadingCard label="正在載入 ALT 助手…" />
            </>
          ) : schemaMissing ? (
            <>
              <div className="flex justify-end">{viewTabs}</div>
              <SchemaMissingNotice
                onRetry={() => void loadBootstrap()}
                retrying={bootstrapLoading}
                onPreviewDemo={onPreviewDemo}
              />
            </>
          ) : settings && !settings.enabled ? (
            <>
              <div className="flex justify-end">{viewTabs}</div>
              <AltPilotDisabledNotice
                onHistory={() => {
                  setHistoryOpen(true);
                  void refreshRuns();
                }}
                onRetry={() => void loadBootstrap()}
                retrying={bootstrapLoading}
              />
            </>
          ) : (
            <AltBatchPage
              sites={sites}
              sitesLoading={sitesLoading}
              siteId={siteId}
              onSiteIdChange={handleSiteChange}
              usage={usage}
              settings={settings}
              onHistory={() => {
                setHistoryOpen(true);
                void refreshRuns();
              }}
              onOpenRun={(runId) => {
                void openInventoryRun(runId);
              }}
              disabled={Boolean(settings && !settings.enabled)}
              viewSwitch={viewTabs}
            />
          )}

          <AltRunHistory
            runs={runs}
            open={historyOpen}
            onOpenChange={setHistoryOpen}
            onSelect={handleHistorySelect}
            loading={historyLoading}
            canDelete={canManage}
            onDelete={(runId) => void handleDeleteRun(runId)}
            deletingId={deletingRunId}
          />
        </div>
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider delayDuration={200}>
      <div className="space-y-5 pb-10">
        <AltPilotHeader
          sites={sites}
          sitesLoading={sitesLoading}
          siteId={siteId}
          onSiteIdChange={handleSiteChange}
          url={url}
          onUrlChange={handleUrlChange}
          onAnalyze={handleAnalyze}
          analyzing={analyzing}
          usage={usage}
          settings={settings}
          modelUsage={modelUsage}
          onHistory={() => {
            setHistoryOpen(true);
            void refreshRuns();
          }}
          disabled={Boolean(schemaMissing || (settings && !settings.enabled))}
          viewSwitch={viewTabs}
          grokbotStatus={grokbotStatus}
          onCopyOAuthLink={(provider) => void handleCopyOAuthLink(provider)}
        />

        <AltDiagnosticsPanel
          siteId={siteId}
          siteDomain={sites.find((site) => site.id === siteId)?.domainUrl || ''}
          pageUrl={run?.page_url || url}
          siteTarget={siteTarget}
          schemaReady={siteTargetsSchemaReady}
          canManage={canManage}
          onSiteTargetSaved={(target) => {
            setSiteTarget(target);
            setSiteTargetsSchemaReady(true);
          }}
        />

        {error ? (
          <ErrorBanner
            message={error}
            onRetry={() => {
              setError(null);
              if (run) void refreshRun(run.id);
              else void loadBootstrap();
            }}
          />
        ) : null}

        {settings && !settings.enabled ? (
          <AltPilotDisabledNotice
            onHistory={() => {
              setHistoryOpen(true);
              void refreshRuns();
            }}
            onRetry={() => void loadBootstrap()}
            retrying={bootstrapLoading}
          />
        ) : schemaMissing ? (
          <SchemaMissingNotice
            onRetry={() => void loadBootstrap()}
            retrying={bootstrapLoading}
            onPreviewDemo={onPreviewDemo}
          />
        ) : (
          <>
            {bootstrapLoading ? <LoadingCard label="正在載入 ALT 助手…" /> : null}
            {!bootstrapLoading && runLoading ? <LoadingCard label="正在載入分析紀錄…" /> : null}
            {!bootstrapLoading && !runLoading && analyzing && !run ? (
              <LoadingCard label="正在抓取頁面與圖片…" />
            ) : null}
            {!bootstrapLoading && !runLoading && !run && !analyzing ? <AltEmptyState /> : null}

            {run && page ? (
              <>
                <PageSummaryCard
                  page={page}
                  run={run}
                  keywords={keywords}
                  keyword={keyword}
                  onKeywordChange={handleKeywordChange}
                  onReanalyze={handleReanalyze}
                  reanalyzing={analyzing}
                  onVerify={() => void handleVerify()}
                  verifying={verifying}
                  verifyResult={verifyResult}
                  coverage={coverage}
                  onLoadMore={() => void handleLoadMore()}
                  loadingMore={loadingMore}
                  directFillEnabled={canFillFramer}
                />

                <AltImageTable
                  rows={rows}
                  selected={selected}
                  onToggle={handleToggle}
                  onToggleAll={handleToggleAll}
                  onOpenDetail={setDetailIdentity}
                  onCopy={(text) => void handleCopy(text)}
                  onApprove={(id, alt, options) => void handleApprove(id, alt, options)}
                  onReject={(id) => void handleReject(id)}
                  onUnapprove={(id) => void handleUnapprove(id)}
                  onRegenerate={(id) => void handleRegenerate(id)}
                  onGenerateOne={handleGenerateOne}
                  onSaveAlt={handleSaveAlt}
                  onDraftChange={handleDraftChange}
                  onGenerateSelected={() => {
                    const targets = rows
                      .filter((row) => isRowSelectedToGenerate(row, selected))
                      .map((row) => row.image);
                    void generateImages(targets);
                  }}
                  onGenerateAll={() => void handleGenerateAll()}
                  hasMoreImages={Boolean(coverage?.hasMore)}
                  onApproveSelected={() => void handleApproveSelected()}
                  onRejectSelected={() => void handleRejectSelected()}
                  generating={generating}
                  progress={progress}
                  bulkBusy={busyKey === 'bulk'}
                  busyForRow={busyForRow}
                  directFillEnabled={canFillFramer}
                />

                <AltExportBar
                  generatedCount={exportableCount}
                  failedCount={failedCount}
                  onExportCsv={() => void handleExport('csv')}
                  onExportJson={() => void handleExport('json')}
                  onCopyAll={() => void handleCopyApproved()}
                  onMarkExported={() => void handleMarkExported()}
                  canMarkExported={Boolean(run && run.status !== 'exported')}
                  onOpenSync={() => {
                    setSyncPanelOpen(true);
                    window.setTimeout(() => {
                      document
                        .getElementById('alt-sync-panel')
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }, 0);
                  }}
                  syncEnabled={syncReadiness.enabled}
                  syncReason={syncReadiness.reason}
                  syncLabel={`自動同步（${approvedCount}）`}
                />

                <div id="alt-sync-panel">
                  <AltSyncPanel
                    run={run}
                    siteTarget={effectiveSiteTarget}
                    schemaReady={siteTargetsSchemaReady}
                    approvedCount={approvedCount}
                    canManage={canManage}
                    approvedSuggestionIds={approvedSuggestionIds}
                    canFillFramer={canFillFramer}
                    onFillFramer={openFramerFill}
                    grokbotStatus={grokbotStatus}
                    onCopyOAuthLink={(provider) => void handleCopyOAuthLink(provider)}
                    grokbotTask={grokbotTask}
                    onRetryGrokbotTask={() => {
                      const results = Array.isArray(grokbotTask?.result?.results)
                        ? (grokbotTask?.result?.results as Array<{ suggestion_id?: string; status?: string }>)
                        : [];
                      const failedIds = results
                        .filter((item) => item.status === 'failed' || item.status === 'conflict')
                        .map((item) => String(item.suggestion_id || ''))
                        .filter(Boolean);
                      void runGrokbotFillIds(failedIds, suggestions.filter((row) => failedIds.includes(row.id)), {
                        enqueueOffline: true,
                      });
                    }}
                    onSynced={() => {
                      if (run) void refreshRun(run.id);
                    }}
                  />
                </div>

                <FramerPasteGuide />
              </>
            ) : null}
          </>
        )}

        <AltRunHistory
          runs={runs}
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          onSelect={handleHistorySelect}
          loading={historyLoading}
          canDelete={canManage}
          onDelete={(runId) => void handleDeleteRun(runId)}
          deletingId={deletingRunId}
        />

        <AltDetailDrawer
          row={detailRow}
          open={Boolean(detailRow)}
          onOpenChange={(open) => {
            if (!open) setDetailIdentity(null);
          }}
          onCopy={(text) => void handleCopy(text)}
          onApprove={(id, alt, options) => void handleApprove(id, alt, options)}
          onReject={(id) => void handleReject(id)}
          onUnapprove={(id) => void handleUnapprove(id)}
          onRegenerate={(id) => void handleRegenerate(id)}
          onGenerateOne={handleGenerateOne}
          onSaveAlt={handleSaveAlt}
          busy={detailBusy}
          approveLabel={approveLabel}
          directFillEnabled={canFillFramer}
        />

        <AltFillHandoffDialog
          open={handoffOpen}
          onOpenChange={setHandoffOpen}
          items={handoffItems}
          canFillFramer={canFillFramer}
          onFillFramer={openFramerFill}
          oauthProvider={handoffOAuthProvider}
          oauthMessage={handoffMessage}
          shopifyOAuthConfigured={grokbotStatus?.shopify_oauth_configured === true}
          onCopyOAuthLink={(provider) => void handleCopyOAuthLink(provider)}
          onQueueForBridge={(ids) =>
            void runGrokbotFillIds(
              ids,
              suggestions.filter((row) => ids.includes(row.id)),
              { enqueueOffline: true },
            )
          }
        />
      </div>
    </TooltipProvider>
  );
}

function isDemoHash(): boolean {
  const raw = window.location.hash.replace(/^#/, '');
  const queryIndex = raw.indexOf('?');
  if (queryIndex < 0) return false;
  return new URLSearchParams(raw.slice(queryIndex + 1)).get('demo') === '1';
}

/**
 * 外殼只負責切換「真實模式 / 示範預覽」。
 * 真實模式的所有 hooks 都在 AltPilotRealPage 內，避免條件式 hook。
 */
export function AltPilotPage() {
  const [demoPreview, setDemoPreview] = useState(isDemoHash);

  const exitDemo = () => {
    setDemoPreview(false);
    if (isDemoHash()) {
      window.history.replaceState(null, '', '#tools-center/alt-pilot');
    }
  };

  if (demoPreview) {
    return <AltPilotDemoPage onExit={exitDemo} />;
  }

  return <AltPilotRealPage onPreviewDemo={() => setDemoPreview(true)} />;
}
