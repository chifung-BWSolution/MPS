import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, History as HistoryIcon, Loader2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

import { ModelUsagePill } from '@/components/tools-center/ModelUsagePill';
import { ToolHeaderActions } from '@/components/tools-center/ToolHeaderActions';
import { isAdminRole } from '@/lib/adminPermissions.ts';
import { Button } from '@/components/ui/button';
import { SingleLineValue } from '@/components/ui/single-line-value';
import { FilmPromptHistoryView } from '@/components/tools-center/film-prompt/FilmPromptHistoryView';
import { useApp } from '@/context/AppContext';
import { useFilmPromptHistory } from '@/hooks/useFilmPromptHistory';
import { useFilmPromptRoute } from '@/hooks/useFilmPromptRoute';
import { FILM_PROMPT_HISTORY_NOTICE, voHistoryDetail, voHistoryTitle } from '@/lib/filmPromptHistory';
import { saveFilmPromptGeneration, type FilmPromptRecord } from '@/lib/filmPromptHistoryApi';
import { createFilmPromptRunId } from '@/lib/filmPromptRoute';
import { readFilmPromptResult, writeFilmPromptResult } from '@/lib/filmPromptResultCache';
import {
  VideoPromptRequestError,
  checkVideoPromptService,
  generateVoPrompt,
  type VideoPromptServiceStatus,
} from '@/lib/videoPromptApi';
import {
  VO_EMPHASIS_OPTIONS,
  VO_PACE_OPTIONS,
  VO_SOURCE_MAX_CODE_POINTS,
  VO_STYLE_OPTIONS,
  countCodePoints,
  createDefaultVoDraft,
  revalidateVoResult,
  validateVoInput,
  type VoDirectionOption,
  type VoPromptDraft,
  type VoPromptResult,
} from '@/lib/voPrompt';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { VoPromptResultPage } from './VoPromptResultPage';

function signature(draft: VoPromptDraft): string {
  return JSON.stringify([draft.source, draft.style, draft.pace, draft.emphasisNotes]);
}

function VoDirectionPicker({
  id,
  label,
  note,
  placeholder,
  value,
  options,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  note: string;
  placeholder: string;
  value: string;
  options: readonly VoDirectionOption[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const current = options.find((option) => option.value === value) ?? null;
  return (
    <div>
      <p id={`${id}-label`} className="text-[13px] font-medium">
        {label} <span className="font-normal text-muted-foreground">{note}</span>
      </p>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            id={id}
            type="button"
            disabled={disabled}
            aria-labelledby={`${id}-label`}
            title={current?.label}
            className="mt-1 flex h-9 w-full items-center justify-between gap-2 overflow-hidden rounded-md border border-input bg-white px-3 text-[13px] disabled:opacity-50"
          >
            <SingleLineValue
              title={current?.label}
              textClassName={current ? undefined : 'text-muted-foreground'}
            >
              {current?.label ?? placeholder}
            </SingleLineValue>
            <span className="shrink-0 text-[11px] text-muted-foreground">
              {current ? 1 : 0}/{options.length}
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="max-h-72 w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto">
          <DropdownMenuRadioGroup value={current?.value ?? ''}>
            {options.map((option) => (
              <DropdownMenuRadioItem
                key={option.label}
                value={option.value}
                onSelect={() => onChange(option.value === value ? '' : option.value)}
              >
                {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          {current ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => onChange('')}
                className="text-muted-foreground"
              >
                清除選擇
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {current ? (
        <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{current.value}</p>
      ) : null}
    </div>
  );
}

export function VoPromptTool() {
  const { user } = useApp();
  const history = useFilmPromptHistory('vo');
  const [route, navigateRoute] = useFilmPromptRoute('vo');
  const [mode, setMode] = useState<'compose' | 'history'>('compose');
  const [draft, setDraft] = useState<VoPromptDraft>(() => createDefaultVoDraft());
  const [result, setResult] = useState<VoPromptResult | null>(null);
  const [resultRunId, setResultRunId] = useState<string | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [service, setService] = useState<VideoPromptServiceStatus>('unknown');
  const [attempted, setAttempted] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const busyRef = useRef(false);

  const validation = useMemo(() => validateVoInput(draft), [draft]);
  const stale = Boolean(result) && (!validation.ok || !validation.input || signature(validation.input) !== signature(result.input));

  useEffect(() => {
    let cancelledRequest = false;
    void checkVideoPromptService().then((status) => {
      if (!cancelledRequest) {
        setService(status);
      }
    });
    return () => {
      cancelledRequest = true;
    };
  }, []);

  /** 結果頁是獨立網址：重新整理或直接貼上連結時，從 sessionStorage 找回同一份結果。 */
  useEffect(() => {
    if (route.view !== 'result' || !route.runId) return;
    if (result && resultRunId === route.runId) return;

    const cached = readFilmPromptResult('vo', route.runId);
    if (cached) {
      try {
        const record = cached as { input?: unknown } | null;
        const validated = validateVoInput(record?.input);
        if (validated.ok && validated.input) {
          setResult(revalidateVoResult(cached, validated.input));
          setResultRunId(route.runId);
          setDraft(validated.draft);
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

  /** 結果網址一定配結果頁；上一頁／下一頁回到結果時，不會停在歷史清單。 */
  useEffect(() => {
    if (route.view === 'result') setMode('compose');
  }, [route.view]);

  /** 離開結果頁（返回編輯或開歷史）就中止仍在跑的請求。 */
  useEffect(() => {
    if (route.view === 'result' || !generating) return;
    requestIdRef.current += 1;
    busyRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    setGenerating(false);
    toast.info('已停止生成，沒有寫入歷史');
  }, [route.view, generating]);

  const patch = (next: Partial<VoPromptDraft>) => {
    setDraft((previous) => ({ ...previous, ...next }));
  };

  const generate = async () => {
    if (generating || busyRef.current) return;
    setAttempted(true);
    const current = validateVoInput(draft);
    if (!current.ok || !current.input) {
      setError(null);
      return;
    }
    const runId = createFilmPromptRunId();
    busyRef.current = true;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setGenerating(true);
    setError(null);
    setSaveError(null);
    setCancelled(false);
    setResult(null);
    setResultRunId(runId);
    setMode('compose');
    navigateRoute(runId);
    try {
      const next = await generateVoPrompt(current.input, { signal: controller.signal });
      if (requestIdRef.current !== requestId) return;
      setResult(next);
      writeFilmPromptResult('vo', runId, next);
      setService('ready');
      setSaveError(null);
      try {
        await saveFilmPromptGeneration({
          kind: 'vo',
          title: voHistoryTitle(next.input.source),
          input: next.input,
          result: next,
          provider: next.provider,
          model: next.model,
          createdBy: user.id,
          createdByName: user.name,
        });
        if (requestIdRef.current !== requestId) return;
        void history.refresh({ silent: true });
        toast.success('已生成並存入歷史');
      } catch (saveCaught) {
        if (requestIdRef.current !== requestId) return;
        const message = saveCaught instanceof Error ? saveCaught.message : '未能存入歷史';
        setSaveError(message);
        toast.error('已生成，但未能存入歷史');
      }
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

  const modelUsage = useMemo(() => {
    const points = history.records
      .filter((record) => record.model)
      .map((record) => ({ model: record.model as string, createdAt: record.createdAt }));
    if (result?.model) points.push({ model: result.model, createdAt: result.generatedAt });
    return points;
  }, [history.records, result]);

  const applyRecordInput = (record: FilmPromptRecord) => {
    const validated = validateVoInput(record.input);
    if (!validated.ok || !validated.input) {
      toast.error(validated.issues[0]?.message || '這筆歷史的輸入無法讀回');
      return null;
    }
    return validated;
  };

  const backToCompose = () => {
    setMode('compose');
    if (route.view === 'result') navigateRoute(null);
  };

  const openRecord = (record: FilmPromptRecord) => {
    const validated = applyRecordInput(record);
    if (!validated?.input) return;
    try {
      const next = revalidateVoResult(record.result, validated.input);
      const runId = createFilmPromptRunId();
      writeFilmPromptResult('vo', runId, next);
      setDraft(validated.draft);
      setResult(next);
      setResultRunId(runId);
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
    const validated = applyRecordInput(record);
    if (!validated) return;
    setDraft(validated.draft);
    setResult(null);
    setResultRunId(null);
    setError(null);
    setSaveError(null);
    setCancelled(false);
    setAttempted(false);
    setMode('compose');
    navigateRoute(null);
    toast.success('已填入上次旁白，按「生成聲演提示詞」重新生成');
  };

  const toggleHistory = () => {
    if (mode === 'history') {
      setMode('compose');
      return;
    }
    setMode('history');
    if (route.view === 'result') navigateRoute(null);
  };

  return (
    <div className="space-y-4">
      <ToolHeaderActions>
        {mode === 'compose' && route.view === 'compose' && (
          <p className="max-w-[22rem] text-right text-[11px] leading-relaxed text-muted-foreground">
            {FILM_PROMPT_HISTORY_NOTICE}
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

      {service === 'missing' && mode === 'compose' && route.view === 'compose' && (
        <section className="rounded-md border border-amber-200 bg-amber-50 p-4 text-[12px] leading-relaxed text-amber-950">
          生成服務尚未部署。部署 <code className="rounded bg-white/80 px-1">video-prompt-writer</code> 後再試。不會產生示範結果。
        </section>
      )}

      {mode === 'history' ? (
        <FilmPromptHistoryView
          records={history.records}
          loading={history.loading}
          error={history.error}
          available={history.available}
          canDelete={isAdminRole(user.role)}
          detailOf={(record) => {
            const validated = validateVoInput(record.input);
            if (!validated.input) return record.title;
            const match = VO_STYLE_OPTIONS.find((option) => option.value === validated.input?.style);
            return voHistoryDetail(validated.input.style, match?.label ?? null);
          }}
          emptyHint="按右上角「返回生成」貼上旁白即可開始。"
          onOpen={openRecord}
          onReuse={reuseRecord}
          onDelete={async (id) => {
            await history.remove(id);
            if (result) setResult(null);
            toast.success('已刪除');
          }}
          onRefresh={() => { void history.refresh(); }}
        />
      ) : route.view === 'result' ? (
        <VoPromptResultPage
          key={resultRunId ?? 'pending'}
          result={resultRunId === route.runId ? result : null}
          hydrating={Boolean(route.runId) && resultRunId !== route.runId}
          generating={generating}
          cancelled={cancelled}
          error={error}
          saveError={saveError}
          stale={stale}
          onBack={backToCompose}
          onRetry={() => { void generate(); }}
          onCancel={cancel}
        />
      ) : (
        <section className="overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(13,26,45,0.06)] px-5 py-3.5">
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold text-[#0d1a2d]">旁白與聲演設定</h2>
              <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
                貼上完整旁白；生成後會開啟獨立結果頁，可隨時返回修改再生成。
              </p>
            </div>
            <span className="shrink-0 rounded-full border border-[rgba(13,26,45,0.08)] bg-[#fbfdff] px-2.5 py-1 text-[11px] tabular-nums text-muted-foreground">
              {countCodePoints(draft.source)} / {VO_SOURCE_MAX_CODE_POINTS}
            </span>
          </div>

          <div className="space-y-5 p-5">
            <div>
              <label htmlFor="vo-source" className="text-[13px] font-medium">廣東話旁白</label>
              <Textarea
                id="vo-source"
                value={draft.source}
                onChange={(event) => patch({ source: event.target.value })}
                placeholder="貼上要標註的旁白。空白和換行都會保留，系統不會改寫原句。"
                className="mt-1 min-h-[240px] w-full resize-y bg-[#fbfdff] text-[13px] leading-relaxed"
              />
            </div>

            <div className="grid gap-x-5 gap-y-4 sm:grid-cols-3">
              <VoDirectionPicker
                id="vo-style"
                label="整體聲演風格"
                note="選填，單人旁白"
                placeholder="請選擇整體聲演風格"
                value={draft.style}
                options={VO_STYLE_OPTIONS}
                disabled={generating}
                onChange={(style) => patch({ style })}
              />
              <VoDirectionPicker
                id="vo-pace"
                label="語速"
                note="選填"
                placeholder="請選擇語速"
                value={draft.pace}
                options={VO_PACE_OPTIONS}
                disabled={generating}
                onChange={(pace) => patch({ pace })}
              />
              <VoDirectionPicker
                id="vo-emphasis"
                label="重音備註"
                note="選填"
                placeholder="請選擇重音備註"
                value={draft.emphasisNotes}
                options={VO_EMPHASIS_OPTIONS}
                disabled={generating}
                onChange={(emphasisNotes) => patch({ emphasisNotes })}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[rgba(13,26,45,0.06)] pt-4">
              <div className="min-w-0">
                {(attempted || draft.source.length > 0) && validation.issues[0] ? (
                  <p className="flex items-start gap-1.5 text-[12px] leading-relaxed text-rose-600">
                    <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                    {validation.issues[0].message}
                  </p>
                ) : (
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    生成後會自動存入歷史；字數超標只提示，不會自動裁剪。
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void generate()}
                disabled={generating || !validation.ok || service === 'missing'}
                className="inline-flex h-10 items-center gap-1.5 rounded-md bg-teal-600 px-5 text-[13px] font-semibold text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {generating ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                {generating ? '生成中…' : '生成聲演提示詞'}
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
