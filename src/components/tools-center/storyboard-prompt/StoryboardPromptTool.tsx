import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, History as HistoryIcon, Loader2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

import { ModelUsagePill } from '@/components/tools-center/ModelUsagePill';
import { ToolHeaderActions } from '@/components/tools-center/ToolHeaderActions';
import { useToolHost } from '@/components/tools-center/ToolHostContext';
import { FilmPromptHistoryView } from '@/components/tools-center/film-prompt/FilmPromptHistoryView';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useApp } from '@/context/AppContext';
import { isAdminRole } from '@/lib/adminPermissions.ts';
import { FILM_PROMPT_HISTORY_NOTICE, storyboardHistoryDetail, storyboardHistoryTitle } from '@/lib/filmPromptHistory';
import { saveFilmPromptGeneration, type FilmPromptRecord } from '@/lib/filmPromptHistoryApi';
import { createFilmPromptRunId } from '@/lib/filmPromptRoute';
import { readFilmPromptResult, writeFilmPromptResult } from '@/lib/filmPromptResultCache';
import { buildStoryboardHandoffPayload, writeStoryboardHandoff } from '@/lib/storyboardHandoff';
import {
  STORYBOARD_ASPECT_RATIOS,
  STORYBOARD_BRIEF_EXAMPLES,
  STORYBOARD_BRIEF_MAX_CODE_POINTS,
  STORYBOARD_CHARACTER_MODES,
  STORYBOARD_DURATIONS,
  STORYBOARD_EXTRA_MAX_CODE_POINTS,
  STORYBOARD_MOOD_PRESETS,
  STORYBOARD_NARRATIVE_TYPES,
  STORYBOARD_PACING_MODES,
  STORYBOARD_SCENE_MODES,
  buildStoryboardHumanReadableText,
  createDefaultStoryboardInput,
  describeShotPlan,
  patchStoryboardShot,
  patchStoryboardTitle,
  insertStoryboardShotAfter,
  moveStoryboardShot,
  removeStoryboardShot,
  applyRewrittenShot,
  revalidateStoryboardResult,
  validateStoryboardForHandoff,
  validateStoryboardInput,
  type StoryboardInput,
  type StoryboardResult,
  type StoryboardShot,
} from '@/lib/storyboardPrompt';
import { countCodePoints } from '@/lib/videoPrompt';
import {
  VideoPromptRequestError,
  checkVideoPromptService,
  generateStoryboard,
  rewriteStoryboardShot,
  type VideoPromptServiceStatus,
} from '@/lib/videoPromptApi';
import { useFilmPromptHistory } from '@/hooks/useFilmPromptHistory';
import { useFilmPromptRoute } from '@/hooks/useFilmPromptRoute';
import { StoryboardResultPage } from './StoryboardResultPage';

const SELECT = 'mt-1 h-9 w-full rounded-md border border-input bg-transparent px-3 text-[13px]';

function snapshotOf(result: StoryboardResult): string {
  return JSON.stringify({ title: result.title, shots: result.shots, budgetSeconds: result.budgetSeconds });
}

export function StoryboardPromptTool() {
  const { user, navigateTo } = useApp();
  const { module: hostModule } = useToolHost();
  const history = useFilmPromptHistory('storyboard');
  const [route, navigateRoute] = useFilmPromptRoute('storyboard');
  const [mode, setMode] = useState<'compose' | 'history'>('compose');
  const [draft, setDraft] = useState<StoryboardInput>(() => createDefaultStoryboardInput());
  const [result, setResult] = useState<StoryboardResult | null>(null);
  const [resultRunId, setResultRunId] = useState<string | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [service, setService] = useState<VideoPromptServiceStatus>('unknown');
  const [attempted, setAttempted] = useState(false);
  const [rewritingShot, setRewritingShot] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const rewriteAbortRef = useRef<AbortController | null>(null);
  const rewriteRequestRef = useRef(0);
  const requestIdRef = useRef(0);
  const busyRef = useRef(false);
  const savedSnapshot = useRef('');

  const validation = useMemo(() => validateStoryboardInput(draft), [draft]);
  const plan = useMemo(() => {
    if (!validation.input) return null;
    return describeShotPlan(validation.input.durationSeconds, validation.input.pacing);
  }, [validation.input]);

  useEffect(() => {
    let cancelledRequest = false;
    void checkVideoPromptService().then((status) => {
      if (!cancelledRequest) setService(status);
    });
    return () => {
      cancelledRequest = true;
    };
  }, []);

  useEffect(() => {
    if (route.view !== 'result' || !route.runId) return;
    if (result && resultRunId === route.runId) return;
    const cached = readFilmPromptResult('storyboard', route.runId);
    if (cached && typeof cached === 'object' && cached) {
      try {
        const record = cached as { input?: unknown };
        const validated = validateStoryboardInput(record.input);
        if (validated.ok && validated.input) {
          const next = revalidateStoryboardResult(cached, validated.input);
          setResult(next);
          setResultRunId(route.runId);
          setDraft(validated.input);
          savedSnapshot.current = snapshotOf(next);
          setAttempted(false);
          setCancelled(false);
          return;
        }
      } catch {
        /* 壞掉的暫存當作沒有結果 */
      }
    }
    setResult(null);
    setResultRunId(route.runId);
  }, [route, result, resultRunId]);

  useEffect(() => {
    if (route.view === 'result') setMode('compose');
  }, [route.view]);

  useEffect(() => {
    if (!result || !resultRunId || route.view !== 'result') return;
    writeFilmPromptResult('storyboard', resultRunId, result);
  }, [result, resultRunId, route.view]);

  useEffect(() => {
    if (route.view === 'result' || !generating) return;
    requestIdRef.current += 1;
    busyRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    setGenerating(false);
    toast.info('已停止生成，沒有寫入歷史');
  }, [route.view, generating]);

  const patch = (next: Partial<StoryboardInput>) => {
    setDraft((previous) => ({ ...previous, ...next }));
  };

  const rememberSave = async (next: StoryboardResult, requestId?: number) => {
    try {
      await saveFilmPromptGeneration({
        kind: 'storyboard',
        title: storyboardHistoryTitle(next.title, next.input.brief),
        input: next.input,
        result: next,
        provider: next.provider,
        model: next.model,
        createdBy: user.id,
        createdByName: user.name,
      });
      if (requestId !== undefined && requestIdRef.current !== requestId) return;
      savedSnapshot.current = snapshotOf(next);
      setSaveError(null);
      void history.refresh({ silent: true });
      return true;
    } catch {
      if (requestId !== undefined && requestIdRef.current !== requestId) return false;
      setSaveError('未能存入歷史');
      return false;
    }
  };

  const generate = async () => {
    if (generating || busyRef.current) return;
    setAttempted(true);
    const current = validateStoryboardInput(draft);
    if (!current.ok || !current.input) {
      setError(null);
      return;
    }
    const runId = createFilmPromptRunId();
    busyRef.current = true;
    abortRef.current?.abort();
    rewriteRequestRef.current += 1;
    rewriteAbortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setGenerating(true);
    setRewritingShot(null);
    setError(null);
    setSaveError(null);
    setCancelled(false);
    setResult(null);
    setResultRunId(runId);
    setMode('compose');
    navigateRoute(runId);
    try {
      const next = await generateStoryboard(current.input, { signal: controller.signal });
      if (requestIdRef.current !== requestId) return;
      setResult(next);
      writeFilmPromptResult('storyboard', runId, next);
      setService('ready');
      const saved = await rememberSave(next, requestId);
      if (requestIdRef.current !== requestId) return;
      toast.success(saved ? '已生成並存入歷史' : '已生成，但未能存入歷史');
    } catch (caught) {
      if (requestIdRef.current !== requestId) return;
      if (caught instanceof VideoPromptRequestError) {
        if (caught.code === 'aborted') return;
        if (caught.code === 'not_deployed') setService('missing');
        setError({ code: caught.code, message: caught.message });
        return;
      }
      setError({ code: 'unknown', message: '生成失敗，請重試。' });
    } finally {
      if (requestIdRef.current === requestId) {
        busyRef.current = false;
        setGenerating(false);
      }
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const cancel = () => {
    requestIdRef.current += 1;
    busyRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    setGenerating(false);
    setCancelled(true);
  };

  const updateResult = (next: StoryboardResult) => {
    setResult(next);
  };

  const rewrite = async (shotNumber: number, instruction: string) => {
    if (!result || rewritingShot !== null) return;
    const shot = result.shots.find((item) => item.shotNumber === shotNumber);
    if (!shot) return;
    const index = result.shots.findIndex((item) => item.shotNumber === shotNumber);
    const requestId = rewriteRequestRef.current + 1;
    rewriteRequestRef.current = requestId;
    const controller = new AbortController();
    rewriteAbortRef.current?.abort();
    rewriteAbortRef.current = controller;
    setRewritingShot(shotNumber);
    try {
      const rewritten = await rewriteStoryboardShot({
        ...result.input,
        characters: result.characters,
        scenes: result.scenes,
        previousShot: index > 0 ? result.shots[index - 1] : null,
        currentShot: shot,
        nextShot: index < result.shots.length - 1 ? result.shots[index + 1] : null,
        instruction,
      }, { signal: controller.signal });
      if (rewriteRequestRef.current !== requestId) return;
      setResult((current) => {
        if (!current) return current;
        if (!current.shots.some((item) => item.shotNumber === shotNumber)) return current;
        const merged = applyRewrittenShot(current, shotNumber, rewritten);
        return { ...merged, provider: rewritten.provider, model: rewritten.model };
      });
      toast.success('已重寫這一鏡');
    } catch (caught) {
      if (rewriteRequestRef.current !== requestId) return;
      if (caught instanceof VideoPromptRequestError && caught.code === 'aborted') return;
      const message = caught instanceof VideoPromptRequestError ? caught.message : '重寫失敗，這一鏡維持原狀。';
      toast.error(message);
    } finally {
      if (rewriteRequestRef.current === requestId) {
        setRewritingShot(null);
        if (rewriteAbortRef.current === controller) rewriteAbortRef.current = null;
      }
    }
  };

  const saveRevision = async () => {
    if (!result) return;
    if (snapshotOf(result) === savedSnapshot.current) {
      toast.success('這份修改已在歷史中');
      return;
    }
    const saved = await rememberSave(result);
    toast[saved ? 'success' : 'error'](saved ? '已另存修改版' : '未能存入歷史');
  };

  const confirmHandoff = async () => {
    if (!result) return;
    const checked = validateStoryboardForHandoff(result);
    if (!checked.ok || !checked.draft) {
      toast.error(checked.issues[0]?.message || '分鏡尚未能交給下一步。');
      return;
    }
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(checked.draft.script);
        copied = true;
      }
    } catch {
      copied = false;
    }
    try {
      writeStoryboardHandoff({ ...buildStoryboardHandoffPayload(result), copied });
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : '未能帶入下一步。');
      return;
    }
    if (snapshotOf(result) !== savedSnapshot.current) {
      void rememberSave(result).then((saved) => {
        if (!saved) toast.error('未能存入歷史');
      });
    }
    if (!copied) toast.message('未能自動寫入剪貼簿，已直接為你帶入下一步表單');
    // 從哪個模塊進來就留在哪裡：工具中心 → 工具中心，影片製作 → 影片製作。
    navigateTo(hostModule, 'ai-video-prompt');
  };

  const modelUsage = useMemo(() => {
    const points = history.records
      .filter((record) => record.model)
      .map((record) => ({ model: record.model as string, createdAt: record.createdAt }));
    if (result?.model) points.push({ model: result.model, createdAt: result.generatedAt });
    return points;
  }, [history.records, result]);

  const openRecord = (record: FilmPromptRecord) => {
    const validated = validateStoryboardInput(record.input);
    if (!validated.ok || !validated.input) {
      toast.error(validated.issues[0]?.message || '這筆歷史的輸入無法讀回');
      return;
    }
    try {
      const next = revalidateStoryboardResult(record.result, validated.input);
      const runId = createFilmPromptRunId();
      writeFilmPromptResult('storyboard', runId, next);
      setDraft(validated.input);
      setResult(next);
      setResultRunId(runId);
      savedSnapshot.current = snapshotOf(next);
      setError(null);
      setSaveError(null);
      setCancelled(false);
      setAttempted(false);
      setMode('compose');
      navigateRoute(runId);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : '這筆歷史無法開啟');
    }
  };

  const reuseRecord = (record: FilmPromptRecord) => {
    const validated = validateStoryboardInput(record.input);
    if (!validated.ok || !validated.input) {
      toast.error(validated.issues[0]?.message || '這筆歷史的輸入無法讀回');
      return;
    }
    setDraft(validated.input);
    setResult(null);
    setResultRunId(null);
    setError(null);
    setSaveError(null);
    setCancelled(false);
    setAttempted(false);
    setMode('compose');
    navigateRoute(null);
    toast.success('已填入上次輸入，可改條件後再生成');
  };

  const toggleHistory = () => {
    if (mode === 'history') {
      setMode('compose');
      return;
    }
    setMode('history');
    if (route.view === 'result') navigateRoute(null);
  };

  const humanText = result ? buildStoryboardHumanReadableText(result) : '';
  const briefCount = countCodePoints(draft.brief);
  const extraCount = countCodePoints(draft.extraRequirements);

  return (
    <div className="space-y-4">
      <ToolHeaderActions>
        {mode === 'compose' && route.view === 'compose' ? (
          <p className="max-w-[22rem] text-right text-[11px] leading-relaxed text-muted-foreground">
            {FILM_PROMPT_HISTORY_NOTICE}
          </p>
        ) : null}
        <ModelUsagePill modelUsage={modelUsage} models={{ grok: 'grok-4.5', gemini: 'gemini-4-hydrogen' }} />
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

      {service === 'missing' && mode === 'compose' && route.view === 'compose' ? (
        <section className="rounded-md border border-amber-200 bg-amber-50 p-4 text-[12px] leading-relaxed text-amber-950">
          生成服務尚未部署。部署 <code className="rounded bg-white/80 px-1">video-prompt-writer</code> 後再試。不會產生示範結果。
        </section>
      ) : null}

      {mode === 'history' ? (
        <FilmPromptHistoryView
          records={history.records}
          loading={history.loading}
          error={history.error}
          available={history.available}
          canDelete={isAdminRole(user.role)}
          detailOf={(record) => {
            const validated = validateStoryboardInput(record.input);
            return validated.input ? storyboardHistoryDetail(validated.input) : record.title;
          }}
          emptyHint="按右上角「返回生成」，寫下一段靈感即可開始。"
          onOpen={openRecord}
          onReuse={reuseRecord}
          onDelete={async (id) => {
            await history.remove(id);
            toast.success('已刪除');
          }}
          onRefresh={() => { void history.refresh(); }}
        />
      ) : route.view === 'result' ? (
        <StoryboardResultPage
          key={resultRunId ?? 'pending'}
          result={resultRunId === route.runId ? result : null}
          hydrating={Boolean(route.runId) && resultRunId !== route.runId}
          generating={generating}
          cancelled={cancelled}
          error={error}
          saveError={saveError}
          rewritingShot={rewritingShot}
          humanText={humanText}
          onRetry={() => { void generate(); }}
          onCancel={cancel}
          onTitle={(title) => { if (result) updateResult(patchStoryboardTitle(result, title)); }}
          onPatchShot={(shotNumber, patch) => { if (result) updateResult(patchStoryboardShot(result, shotNumber, patch)); }}
          onMove={(shotNumber, direction) => { if (result) updateResult(moveStoryboardShot(result, shotNumber, direction)); }}
          onInsert={(shotNumber) => { if (result) updateResult(insertStoryboardShotAfter(result, shotNumber)); }}
          onRemove={(shotNumber) => { if (result) updateResult(removeStoryboardShot(result, shotNumber)); }}
          onRewrite={(shotNumber, instruction) => { void rewrite(shotNumber, instruction); }}
          onCancelRewrite={() => {
            rewriteRequestRef.current += 1;
            rewriteAbortRef.current?.abort();
            rewriteAbortRef.current = null;
            setRewritingShot(null);
          }}
          onConfirm={() => { void confirmHandoff(); }}
          onSaveRevision={() => { void saveRevision(); }}
        />
      ) : (
        <section className="overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
          <div className="border-b border-[rgba(13,26,45,0.06)] px-5 py-3.5">
            <h2 className="text-[15px] font-bold text-[#0d1a2d]">靈感與導演設定</h2>
            <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
              寫下一段想拍的內容，選好片長與氣氛。生成後可逐鏡修改，再帶去分鏡提示詞。
            </p>
          </div>
          <div className="space-y-5 p-5">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="storyboard-brief" className="text-[13px] font-medium">影片靈感／核心訴求</label>
                <span className={`text-[11px] tabular-nums ${briefCount > STORYBOARD_BRIEF_MAX_CODE_POINTS ? 'text-rose-600' : 'text-muted-foreground'}`}>
                  {briefCount} / {STORYBOARD_BRIEF_MAX_CODE_POINTS}
                </span>
              </div>
              <Textarea
                id="storyboard-brief"
                value={draft.brief}
                onChange={(event) => patch({ brief: event.target.value })}
                placeholder="輸入一段話描述你想拍的內容，例如：幫中環新開的手工威士忌酒吧拍一條宣傳短片，講述放工疲憊的白領推門入內，在暖黃燈光下品嚐威士忌後重拾放鬆心情。"
                className="mt-1 min-h-[160px] w-full resize-y bg-[#fbfdff] text-[13px] leading-relaxed"
              />
              <div className="mt-2 flex flex-wrap gap-2">
                {STORYBOARD_BRIEF_EXAMPLES.map((example) => (
                  <button
                    key={example.id}
                    type="button"
                    onClick={() => patch({ brief: example.brief })}
                    className="inline-flex h-7 items-center rounded-full border border-border bg-[#fbfdff] px-2.5 text-[12px] text-[#0d1a2d]/80 hover:border-teal-200 hover:bg-teal-50 hover:text-teal-800"
                  >
                    {example.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="storyboard-extra" className="text-[13px] font-medium">補充要求／必拍細節 <span className="font-normal text-muted-foreground">選填</span></label>
                <span className={`text-[11px] tabular-nums ${extraCount > STORYBOARD_EXTRA_MAX_CODE_POINTS ? 'text-rose-600' : 'text-muted-foreground'}`}>
                  {extraCount} / {STORYBOARD_EXTRA_MAX_CODE_POINTS}
                </span>
              </div>
              <Textarea
                id="storyboard-extra"
                value={draft.extraRequirements}
                onChange={(event) => patch({ extraRequirements: event.target.value })}
                placeholder="選填：例如指定主角名稱、衣著顏色、必須出現的產品特寫或結尾定格畫面。"
                className="mt-1 min-h-[72px] w-full resize-y bg-[#fbfdff] text-[13px] leading-relaxed"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <SelectField label="影片類型" value={draft.narrativeType} onChange={(value) => patch({ narrativeType: value as StoryboardInput['narrativeType'] })} options={STORYBOARD_NARRATIVE_TYPES.map((item) => ({ value: item.id, label: item.label }))} />
              <SelectField label="目標片長" value={String(draft.durationSeconds)} onChange={(value) => patch({ durationSeconds: Number(value) as StoryboardInput['durationSeconds'] })} options={STORYBOARD_DURATIONS.map((item) => ({ value: String(item.seconds), label: item.label }))} />
              <SelectField label="畫面比例" value={draft.aspectRatio} onChange={(value) => patch({ aspectRatio: value as StoryboardInput['aspectRatio'] })} options={STORYBOARD_ASPECT_RATIOS.map((item) => ({ value: item.id, label: item.label }))} />
              <SelectField label="剪輯節奏" value={draft.pacing} onChange={(value) => patch({ pacing: value as StoryboardInput['pacing'] })} options={STORYBOARD_PACING_MODES.map((item) => ({ value: item.id, label: item.label }))} />
              <SelectField label="場景轉換" value={draft.sceneCountMode} onChange={(value) => patch({ sceneCountMode: value as StoryboardInput['sceneCountMode'] })} options={STORYBOARD_SCENE_MODES.map((item) => ({ value: item.id, label: item.label }))} />
              <SelectField label="角色配置" value={draft.characterMode} onChange={(value) => patch({ characterMode: value as StoryboardInput['characterMode'] })} options={STORYBOARD_CHARACTER_MODES.map((item) => ({ value: item.id, label: item.label }))} />
              <SelectField label="氛圍與視覺基調" value={draft.moodPreset} onChange={(value) => patch({ moodPreset: value as StoryboardInput['moodPreset'] })} options={STORYBOARD_MOOD_PRESETS.map((item) => ({ value: item.id, label: item.label }))} />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[rgba(13,26,45,0.06)] pt-4">
              <div className="min-w-0">
                {(attempted || draft.brief.length > 0) && validation.issues[0] ? (
                  <p className="flex items-start gap-1.5 text-[12px] leading-relaxed text-rose-600">
                    <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                    {validation.issues[0].message}
                  </p>
                ) : plan ? (
                  <p className="text-[12px] leading-relaxed text-muted-foreground">
                    預計拆分為 {plan.shotCount} 個鏡頭（每鏡約 {plan.averageSeconds} 秒）
                  </p>
                ) : (
                  <p className="text-[11px] leading-relaxed text-muted-foreground">生成後會自動存入歷史；字數超標只提示，不會自動裁剪。</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void generate()}
                disabled={generating || !validation.ok || service === 'missing'}
                className="inline-flex h-10 items-center gap-1.5 rounded-md bg-teal-600 px-5 text-[13px] font-semibold text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {generating ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                {generating ? '生成中…' : '生成腳本分鏡'}
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="text-[13px] font-medium">
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value)} className={SELECT}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </label>
  );
}
