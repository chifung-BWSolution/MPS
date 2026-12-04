import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { History as HistoryIcon, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useApp } from '@/context/AppContext';
import { useCrosspostRoute } from '@/hooks/useCrosspostRoute';
import { useCrosspostSets } from '@/hooks/useCrosspostSets';
import {
  isCopyPlatform,
  normalizeBrief,
  validateBrief,
  type CopyBrief,
  type CopyPlatform,
  type CopyVariant,
} from '@/lib/crosspost';
import { isAdminRole } from '@/lib/adminPermissions.ts';
import { CROSSPOST_RESULT_CACHE_SCOPE, createCrosspostRunId } from '@/lib/crosspostRoute';
import { readToolResult, writeToolResult } from '@/lib/toolResultCache';
import {
  CrosspostError,
  checkCrosspostService,
  generateCrosspost,
  saveCrosspostSet,
  type CrosspostServiceStatus,
  type SavedCopySet,
} from '@/lib/crosspostApi';
import { ModelUsagePill } from '@/components/tools-center/ModelUsagePill';
import { ToolHeaderActions } from '@/components/tools-center/ToolHeaderActions';
import { CrosspostComposer } from './CrosspostComposer';
import { CrosspostHistoryView } from './CrosspostHistoryView';
import { CrosspostResultPage } from './CrosspostResultPage';
import type { CrosspostGenerationState } from './types';

const EMPTY_BRIEF: CopyBrief = {
  coreInfo: '',
  audience: '',
  cta: '',
  brandId: null,
  brandName: undefined,
  tone: '專業可信',
  language: 'zh-HK',
  extraNotes: '',
};

type Mode = 'compose' | 'history';

interface CachedCrosspostResult {
  brief: CopyBrief;
  generation: CrosspostGenerationState;
}

/**
 * 結果頁重新整理後，從 sessionStorage 取回同一份結果。
 * 只接受能過基本檢查的資料；壞掉的暫存當作沒有結果。
 */
function restoreCachedResult(runId: string, value: unknown): CachedCrosspostResult | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as { brief?: unknown; generation?: unknown };
  const brief = normalizeBrief(record.brief as Partial<CopyBrief> | null | undefined);
  if (validateBrief(brief)) return null;

  const source = record.generation;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const gen = source as Partial<CrosspostGenerationState>;
  if (!Array.isArray(gen.variants)) return null;

  const variants = gen.variants.filter((entry): entry is CopyVariant => {
    if (!entry || typeof entry !== 'object') return false;
    const row = entry as Partial<CopyVariant>;
    return isCopyPlatform(row.platform) && typeof row.body === 'string' && Boolean(row.body.trim());
  });
  if (variants.length === 0) return null;

  const provider = gen.provider === 'gemini' ? 'gemini' : gen.provider === 'grok' ? 'grok' : null;
  const missingPlatforms = Array.isArray(gen.missingPlatforms)
    ? gen.missingPlatforms.filter((platform): platform is CopyPlatform => isCopyPlatform(platform))
    : [];

  return {
    brief,
    generation: {
      token: runId,
      variants,
      provider,
      model: typeof gen.model === 'string' ? gen.model : null,
      latencyMs: typeof gen.latencyMs === 'number' ? gen.latencyMs : null,
      missingPlatforms,
      savedId: typeof gen.savedId === 'string' ? gen.savedId : null,
      savedAt: typeof gen.savedAt === 'string' ? gen.savedAt : null,
      saveError: typeof gen.saveError === 'string' ? gen.saveError : null,
      generatedAt: typeof gen.generatedAt === 'string' && gen.generatedAt
        ? gen.generatedAt
        : new Date().toISOString(),
    },
  };
}

export function CrosspostModule() {
  const { user } = useApp();
  const {
    sets,
    loading,
    error: historyError,
    available,
    refresh: refreshHistory,
    remove: removeSet,
  } = useCrosspostSets();
  const [route, navigateRoute] = useCrosspostRoute();

  const [mode, setMode] = useState<Mode>('compose');
  const [brief, setBrief] = useState<CopyBrief>(EMPTY_BRIEF);
  const [generatedBrief, setGeneratedBrief] = useState<CopyBrief | null>(null);
  const [result, setResult] = useState<CrosspostGenerationState | null>(null);
  const [hydratedRoute, setHydratedRoute] = useState<{ runId: string; resultToken: string | null } | null>(null);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [generationError, setGenerationError] = useState<{ code: string; message: string } | null>(null);
  const [serviceStatus, setServiceStatus] = useState<CrosspostServiceStatus>('unknown');

  const generatingRef = useRef(false);
  const savingTokenRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);

  const checkService = useCallback(async () => {
    const status = await checkCrosspostService();
    setServiceStatus(status);
  }, []);

  useEffect(() => {
    void checkService();
  }, [checkService]);

  /** 結果網址一定配結果頁；上一頁／下一頁回到結果時，不會停在歷史清單。 */
  useEffect(() => {
    if (route.view === 'result') setMode('compose');
  }, [route.view]);

  /**
   * 結果頁是獨立網址：重新整理或直接貼上連結時，從 sessionStorage 找回同一份結果，
   * 並把當時的 brief 帶回表單，讓「重新生成」不用重填。
   */
  useEffect(() => {
    if (route.view !== 'result' || !route.runId) return;
    const runId = route.runId;
    if (result && result.token === runId) {
      setHydratedRoute({ runId, resultToken: runId });
      return;
    }
    const cached = restoreCachedResult(
      runId,
      readToolResult(CROSSPOST_RESULT_CACHE_SCOPE, runId),
    );
    if (cached) {
      setBrief(cached.brief);
      setGeneratedBrief(cached.brief);
      setResult(cached.generation);
      setHydratedRoute({ runId, resultToken: cached.generation.token });
      setGenerationError(null);
      setFormError(null);
      setCancelled(false);
    } else {
      setResult(null);
      setGeneratedBrief(null);
      setHydratedRoute({ runId, resultToken: null });
      setGenerationError(null);
    }
  }, [route, result]);

  /** 結果一有變動就同步暫存，重新整理或上一頁重開都能取回最新狀態（含已儲存標記）。 */
  useEffect(() => {
    if (!result || !generatedBrief) return;
    writeToolResult(CROSSPOST_RESULT_CACHE_SCOPE, result.token, {
      brief: generatedBrief,
      generation: result,
    });
  }, [result, generatedBrief]);

  /** 離開結果頁就中止仍在跑的生成，避免回來時突然被結果蓋掉。 */
  useEffect(() => {
    if (route.view === 'result' || !generating) return;
    requestIdRef.current += 1;
    generatingRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    setGenerating(false);
    toast.info('已停止生成，沒有寫入歷史');
  }, [route.view, generating]);

  const saveGeneration = useCallback(
    async (token: string, briefValue: CopyBrief, state: CrosspostGenerationState) => {
      if (savingTokenRef.current === token) return;
      savingTokenRef.current = token;
      setSaving(true);
      try {
        const saved = await saveCrosspostSet({
          brief: briefValue,
          variants: state.variants,
          provider: state.provider,
          model: state.model,
          createdBy: user.id,
          createdByName: user.name,
        });
        const merged: CrosspostGenerationState = {
          ...state,
          savedId: saved.id,
          savedAt: saved.createdAt,
          saveError: null,
        };
        // 即使使用者已離開這一頁，暫存也要反映「已儲存」，避免重開時重複寫入。
        writeToolResult(CROSSPOST_RESULT_CACHE_SCOPE, token, { brief: briefValue, generation: merged });
        setResult((prev) => (prev && prev.token === token ? merged : prev));
        void refreshHistory({ silent: true });
        toast.success('文案已生成並存入歷史');
      } catch (saveError) {
        const message = saveError instanceof Error ? saveError.message : '未能存入歷史';
        const failed: CrosspostGenerationState = { ...state, saveError: message };
        writeToolResult(CROSSPOST_RESULT_CACHE_SCOPE, token, { brief: briefValue, generation: failed });
        setResult((prev) => (prev && prev.token === token ? failed : prev));
        toast.error('文案已生成，但未能存入歷史，可按「重試儲存」');
      } finally {
        if (savingTokenRef.current === token) {
          savingTokenRef.current = null;
          setSaving(false);
        }
      }
    },
    [refreshHistory, user.id, user.name],
  );

  const handleGenerate = useCallback(async () => {
    if (generatingRef.current) return;

    const validationError = validateBrief(brief);
    if (validationError) {
      setFormError(validationError);
      setMode('compose');
      if (route.view === 'result') navigateRoute(null);
      return;
    }

    const snapshot = normalizeBrief(brief);
    const token = createCrosspostRunId();
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    generatingRef.current = true;
    setFormError(null);
    setGenerationError(null);
    setCancelled(false);
    setGenerating(true);
    setResult(null);
    setHydratedRoute({ runId: token, resultToken: null });
    setMode('compose');
    navigateRoute(token);

    try {
      const generation = await generateCrosspost(snapshot, { signal: controller.signal });
      if (requestIdRef.current !== requestId) return;
      const next: CrosspostGenerationState = {
        token,
        variants: generation.variants,
        provider: generation.provider,
        model: generation.model,
        latencyMs: generation.latencyMs,
        missingPlatforms: generation.missingPlatforms,
        savedId: null,
        savedAt: null,
        saveError: null,
        generatedAt: new Date().toISOString(),
      };

      setGeneratedBrief(snapshot);
      setResult(next);
      setServiceStatus('ready');
      void saveGeneration(token, snapshot, next);
    } catch (error) {
      if (requestIdRef.current !== requestId) return;
      if (error instanceof CrosspostError && error.code === 'aborted') return;
      const message = error instanceof Error ? error.message : '生成失敗';
      setGenerationError({
        code: error instanceof CrosspostError ? error.code : 'unknown',
        message,
      });
      toast.error(message);
      if (
        error instanceof CrosspostError &&
        (error.code === 'network_or_cors' || error.code === 'not_deployed')
      ) {
        void checkService();
      }
    } finally {
      if (requestIdRef.current === requestId) {
        generatingRef.current = false;
        setGenerating(false);
      }
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, [brief, checkService, navigateRoute, route.view, saveGeneration]);

  const handleRetrySave = useCallback(() => {
    if (!result || !generatedBrief) return;
    void saveGeneration(result.token, generatedBrief, result);
  }, [generatedBrief, result, saveGeneration]);

  const cancel = () => {
    requestIdRef.current += 1;
    generatingRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    setGenerating(false);
    setCancelled(true);
  };

  const backToCompose = () => {
    setMode('compose');
    if (route.view === 'result') navigateRoute(null);
  };

  const handleOpen = useCallback(
    (set: SavedCopySet) => {
      const token = `saved-${set.id}`;
      const next: CrosspostGenerationState = {
        token,
        variants: set.variants,
        provider: set.provider,
        model: set.model,
        latencyMs: null,
        missingPlatforms: [],
        savedId: set.id,
        savedAt: set.createdAt,
        saveError: null,
        generatedAt: set.createdAt,
      };
      setBrief(set.brief);
      setGeneratedBrief(set.brief);
      setResult(next);
      setHydratedRoute({ runId: token, resultToken: token });
      setFormError(null);
      setGenerationError(null);
      setCancelled(false);
      setMode('compose');
      navigateRoute(token);
    },
    [navigateRoute],
  );

  const handleReuse = useCallback(
    (set: SavedCopySet) => {
      setBrief(set.brief);
      setGeneratedBrief(null);
      setResult(null);
      setHydratedRoute(null);
      setFormError(null);
      setGenerationError(null);
      setCancelled(false);
      setMode('compose');
      navigateRoute(null);
      toast.success('已填入 brief，按「生成文案」重新生成');
    },
    [navigateRoute],
  );

  const handleDelete = useCallback(
    async (id: string) => {
      try {
        await removeSet(id);
        if (result?.savedId === id) {
          setResult(null);
          setGeneratedBrief(null);
        }
        toast.success('已刪除');
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '刪除失敗');
      }
    },
    [removeSet, result],
  );

  const toggleHistory = () => {
    if (mode === 'history') {
      setMode('compose');
      return;
    }
    setMode('history');
    if (route.view === 'result') navigateRoute(null);
  };

  const modelUsage = useMemo(() => {
    const points = sets
      .filter((set) => set.model)
      .map((set) => ({ model: set.model as string, createdAt: set.createdAt }));
    if (result?.model) {
      points.push({ model: result.model, createdAt: result.generatedAt || new Date().toISOString() });
    }
    return points;
  }, [sets, result]);

  const resultMatchesRoute = Boolean(route.runId) && result?.token === route.runId;
  const visibleResult = resultMatchesRoute ? result : null;
  const resultToken = result?.token ?? null;
  const hydratedForCurrentRoute = Boolean(route.runId)
    && hydratedRoute?.runId === route.runId
    && hydratedRoute.resultToken === resultToken;
  const hydrating = Boolean(route.runId) && !resultMatchesRoute && !generating && !hydratedForCurrentRoute;

  return (
    <div className="space-y-5">
      <ToolHeaderActions>
        {mode === 'compose' && route.view === 'compose' && (
          <p className="max-w-[22rem] text-right text-[11px] leading-relaxed text-muted-foreground">
            生成後自動存入歷史；字數超標只提示，不會自動裁剪。
          </p>
        )}
        <ModelUsagePill modelUsage={modelUsage} />
        <Button
          type="button"
          size="sm"
          className="h-8 gap-1.5 bg-teal-600 px-3 text-[12px] text-white hover:bg-teal-700"
          onClick={toggleHistory}
        >
          {mode === 'history' ? <Sparkles size={13} /> : <HistoryIcon size={13} />}
          {mode === 'history' ? '返回生成' : '歷史紀錄'}
        </Button>
      </ToolHeaderActions>

      {serviceStatus === 'missing' && mode === 'compose' && route.view === 'compose' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          <span className="min-w-0 break-words">
            生成服務尚未部署（crosspost-writer）：目前只有本地程式碼，按「生成」會出現連線錯誤。部署後即可真正出稿。
          </span>
          <button
            type="button"
            onClick={() => { void checkService(); }}
            className="shrink-0 rounded border border-amber-300 bg-white px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
          >
            重新檢查
          </button>
        </div>
      )}

      {mode === 'history' ? (
        <CrosspostHistoryView
          sets={sets}
          loading={loading}
          error={historyError}
          available={available}
          canDelete={isAdminRole(user.role)}
          onOpen={handleOpen}
          onReuse={handleReuse}
          onDelete={handleDelete}
          onRefresh={() => { void refreshHistory(); }}
        />
      ) : route.view === 'result' ? (
        <CrosspostResultPage
          key={route.runId ?? 'pending'}
          brief={generatedBrief ?? brief}
          generation={visibleResult}
          hydrating={hydrating}
          generating={generating}
          cancelled={cancelled}
          error={generationError}
          saving={saving}
          onBack={backToCompose}
          onRegenerate={() => { void handleGenerate(); }}
          onCancel={cancel}
          onRetrySave={handleRetrySave}
        />
      ) : (
        <CrosspostComposer
          value={brief}
          onChange={setBrief}
          onGenerate={() => { void handleGenerate(); }}
          generating={generating}
          error={formError}
        />
      )}
    </div>
  );
}
