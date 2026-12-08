import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, History as HistoryIcon, Loader2, Sparkles, Upload } from 'lucide-react';
import { toast } from 'sonner';

import { ModelUsagePill } from '@/components/tools-center/ModelUsagePill';
import { ToolHeaderActions } from '@/components/tools-center/ToolHeaderActions';
import { isAdminRole } from '@/lib/adminPermissions.ts';
import { Button } from '@/components/ui/button';
import { useApp } from '@/context/AppContext';
import { FilmPromptHistoryView } from '@/components/tools-center/film-prompt/FilmPromptHistoryView';
import { useFilmPromptHistory } from '@/hooks/useFilmPromptHistory';
import { useFilmPromptRoute } from '@/hooks/useFilmPromptRoute';
import { FILM_PROMPT_HISTORY_NOTICE, videoHistoryDetail, videoHistoryTitle } from '@/lib/filmPromptHistory';
import { saveFilmPromptGeneration, type FilmPromptRecord } from '@/lib/filmPromptHistoryApi';
import { createFilmPromptRunId } from '@/lib/filmPromptRoute';
import { readFilmPromptResult, writeFilmPromptResult } from '@/lib/filmPromptResultCache';
import {
  VideoPromptRequestError,
  checkVideoPromptService,
  generateVideoPrompt,
  type VideoPromptServiceStatus,
} from '@/lib/videoPromptApi';
import {
  VIDEO_SCRIPT_MAX_CODE_POINTS,
  VIDEO_VISUAL_STYLES,
  countCodePoints,
  createDefaultVideoDraft,
  formatVisualStyle,
  parseVisualStyleSelection,
  revalidateVideoResult,
  validateVideoInput,
  type VideoPromptDraft,
  type VideoPromptResult,
} from '@/lib/videoPrompt';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { VideoPromptResultPage } from './VideoPromptResultPage';
import {
  consumeStoryboardHandoff,
  peekRetainedStoryboardHandoff,
  releaseRetainedStoryboardHandoff,
} from '@/lib/storyboardHandoff';

let appliedStoryboardHandoffId: string | null = null;

const ASPECTS = ['16:9', '9:16', '1:1', '4:5'] as const;
const LOCK_ELEMENTS = [
  '人物五官',
  '人物體型',
  '髮型',
  '服裝款式',
  '服裝顏色',
  '配飾',
  '手持道具',
  '產品外形',
  '包裝與標誌',
  '場景佈局',
  '背景物件',
  '天氣與時間',
  '光線方向',
  '主色',
  '材質紋理',
] as const;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function formatLockLabels(labels: readonly string[]): string {
  const selected = new Set(labels);
  return LOCK_ELEMENTS.filter((item) => selected.has(item)).join('、');
}

function selectedLockLabels(value: string): string[] {
  const known = new Set<string>(LOCK_ELEMENTS);
  return value.split('、').map((part) => part.trim()).filter((part) => known.has(part));
}

function signature(draft: VideoPromptDraft): string {
  return JSON.stringify([
    draft.script,
    draft.title,
    draft.durationSeconds,
    draft.shotCount,
    draft.aspectRatio,
    draft.visualStyle,
    draft.lockedRequirements,
  ]);
}

export function VideoPromptTool() {
  const { user } = useApp();
  const history = useFilmPromptHistory('video');
  const [route, navigateRoute] = useFilmPromptRoute('video');
  const [mode, setMode] = useState<'compose' | 'history'>('compose');
  const [draft, setDraft] = useState<VideoPromptDraft>(() => createDefaultVideoDraft());
  const [result, setResult] = useState<VideoPromptResult | null>(null);
  const [resultRunId, setResultRunId] = useState<string | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [service, setService] = useState<VideoPromptServiceStatus>('unknown');
  const [attempted, setAttempted] = useState(false);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageName, setImageName] = useState('');
  const [imageError, setImageError] = useState<string | null>(null);
  const [elementOpen, setElementOpen] = useState(false);
  const [handoffNote, setHandoffNote] = useState<{ title: string; shotCount: number; durationSeconds: number } | null>(null);
  const [pendingElements, setPendingElements] = useState<string[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const busyRef = useRef(false);
  const imageUrlRef = useRef<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const validation = useMemo(() => validateVideoInput(draft), [draft]);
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

  useEffect(() => {
    return () => {
      if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
    };
  }, []);

  /**
   * 結果頁是獨立網址：重新整理或直接貼上連結時，從 sessionStorage 找回同一份結果，
   * 並把當時的輸入一起帶回表單，讓「重新生成」不用重打。
   */
  useEffect(() => {
    if (route.view !== 'result' || !route.runId) return;
    if (result && resultRunId === route.runId) return;

    const cached = readFilmPromptResult('video', route.runId);
    if (cached) {
      try {
        const record = cached as { input?: unknown } | null;
        const validated = validateVideoInput(record?.input);
        if (validated.ok && validated.input) {
          setResult(revalidateVideoResult(cached, validated.input));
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

  useEffect(() => {
    if (route.view !== 'compose') return;
    const handoff = consumeStoryboardHandoff() ?? peekRetainedStoryboardHandoff();
    if (!handoff) return;
    const validated = validateVideoInput(handoff.draft);
    if (!validated.ok || !validated.input) {
      releaseRetainedStoryboardHandoff();
      return;
    }
    setDraft(validated.draft);
    setError(null);
    setSaveError(null);
    setCancelled(false);
    setAttempted(false);
    setResult(null);
    setHandoffNote({
      title: handoff.sourceTitle,
      shotCount: handoff.shotCount,
      durationSeconds: validated.input.durationSeconds,
    });
    if (appliedStoryboardHandoffId !== handoff.handoffId) {
      appliedStoryboardHandoffId = handoff.handoffId;
      if (handoff.copied) toast.success('已自動複製分鏡並帶入拍攝設定！');
    }
    const timer = window.setTimeout(() => releaseRetainedStoryboardHandoff(), 80);
    return () => window.clearTimeout(timer);
  }, [route.view]);

  /** 結果網址一定配結果頁；上一頁／下一頁回到結果時，不會停在歷史清單。 */
  useEffect(() => {
    if (route.view === 'result') setMode('compose');
  }, [route.view]);

  /** 離開結果頁（返回編輯或開歷史）就中止仍在跑的請求，避免回來時突然被結果蓋掉。 */
  useEffect(() => {
    if (route.view === 'result' || !generating) return;
    requestIdRef.current += 1;
    busyRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    setGenerating(false);
    toast.info('已停止生成，沒有寫入歷史');
  }, [route.view, generating]);

  const patch = (next: Partial<VideoPromptDraft>) => {
    setDraft((previous) => ({ ...previous, ...next }));
  };

  const generate = async () => {
    if (generating || busyRef.current) return;
    setAttempted(true);
    const current = validateVideoInput(draft);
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
      const next = await generateVideoPrompt(current.input, { signal: controller.signal });
      if (requestIdRef.current !== requestId) return;
      setResult(next);
      writeFilmPromptResult('video', runId, next);
      setService('ready');
      setSaveError(null);
      try {
        await saveFilmPromptGeneration({
          kind: 'video',
          title: videoHistoryTitle(next.input.title, next.input.script),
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
    const validated = validateVideoInput(record.input);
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
      const next = revalidateVideoResult(record.result, validated.input);
      const runId = createFilmPromptRunId();
      writeFilmPromptResult('video', runId, next);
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
    toast.success('已填入上次輸入，按「生成分鏡提示詞」重新生成');
  };

  const toggleHistory = () => {
    if (mode === 'history') {
      setMode('compose');
      return;
    }
    setMode('history');
    if (route.view === 'result') navigateRoute(null);
  };

  const styleLabels = parseVisualStyleSelection(draft.visualStyle) ?? [];
  const styleSummary = styleLabels.length === 0
    ? '請選擇視覺風格'
    : styleLabels.length <= 2
      ? styleLabels.join('、')
      : `已選 ${styleLabels.length} 種`;

  const toggleStyle = (label: string) => {
    setDraft((previous) => {
      const current = new Set(parseVisualStyleSelection(previous.visualStyle) ?? []);
      if (current.has(label)) current.delete(label);
      else current.add(label);
      return { ...previous, visualStyle: formatVisualStyle([...current]) };
    });
  };

  const openElementMenu = (labels: readonly string[]) => {
    setPendingElements(LOCK_ELEMENTS.filter((item) => labels.includes(item)));
    setElementOpen(true);
  };

  const takeImage = (file: File | undefined) => {
    if (!file) return;
    const name = file.name.toLowerCase();
    const allowed = IMAGE_TYPES.has(file.type)
      || file.type === 'image/jpg'
      || name.endsWith('.jpg')
      || name.endsWith('.jpeg')
      || name.endsWith('.png')
      || name.endsWith('.webp');
    if (!allowed) {
      setImageError('請上傳 JPG、PNG 或 WebP。');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setImageError('圖片超過 8MB，請換一張較小的。');
      return;
    }
    setImageError(null);
    if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
    const url = URL.createObjectURL(file);
    imageUrlRef.current = url;
    setImageUrl(url);
    setImageName(file.name);
    openElementMenu(selectedLockLabels(draft.lockedRequirements));
  };

  const clearImage = () => {
    if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
    imageUrlRef.current = null;
    setImageUrl(null);
    setImageName('');
    setImageError(null);
    setElementOpen(false);
    setPendingElements([]);
    patch({ lockedRequirements: '' });
  };

  const confirmElements = () => {
    patch({ lockedRequirements: formatLockLabels(pendingElements) });
    setElementOpen(false);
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
            const validated = validateVideoInput(record.input);
            return validated.input ? videoHistoryDetail(validated.input) : record.title;
          }}
          emptyHint="按右上角「返回生成」貼上腳本即可開始。"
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
        <VideoPromptResultPage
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
              <h2 className="text-[15px] font-bold text-[#0d1a2d]">腳本與拍攝設定</h2>
              <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
                貼上完整腳本；生成後會開啟獨立結果頁，可隨時返回修改再生成。
              </p>
            </div>
            <span className="shrink-0 rounded-full border border-[rgba(13,26,45,0.08)] bg-[#fbfdff] px-2.5 py-1 text-[11px] tabular-nums text-muted-foreground">
              {countCodePoints(draft.script)} / {VIDEO_SCRIPT_MAX_CODE_POINTS}
            </span>
          </div>

          <div className="space-y-5 p-5">
            {handoffNote ? (
              <div className="flex items-start justify-between gap-3 rounded-md border border-teal-200 bg-teal-50 px-3 py-2 text-[12px] leading-relaxed text-teal-900">
                <p>
                  已自動帶入剛確認的《{handoffNote.title}》（共 {handoffNote.shotCount} 鏡 · {handoffNote.durationSeconds} 秒），核對無誤即可按下方「生成分鏡提示詞」。
                </p>
                <button type="button" onClick={() => setHandoffNote(null)} className="shrink-0 font-medium text-teal-800">
                  關閉
                </button>
              </div>
            ) : null}
            <div>
              <label htmlFor="video-script" className="text-[13px] font-medium">腳本</label>
              <Textarea
                id="video-script"
                value={draft.script}
                onChange={(event) => patch({ script: event.target.value })}
                placeholder="貼上要拆鏡的腳本。系統不會截斷或自動分批。"
                className="mt-1 min-h-[240px] w-full resize-y bg-[#fbfdff] text-[13px] leading-relaxed"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <label className="text-[13px] font-medium">
                目標片長（秒）
                <Input
                  type="number"
                  min={10}
                  max={120}
                  step={1}
                  value={Number.isFinite(draft.durationSeconds) ? draft.durationSeconds : ''}
                  onChange={(event) => {
                    const raw = event.target.value;
                    patch({ durationSeconds: raw === '' ? Number.NaN : Number(raw) });
                  }}
                  className="mt-1 h-9 text-[13px]"
                />
              </label>
              <label className="text-[13px] font-medium">
                鏡頭數
                <select
                  value={draft.shotCount === null ? 'auto' : String(draft.shotCount)}
                  onChange={(event) => {
                    patch({ shotCount: event.target.value === 'auto' ? null : Number(event.target.value) });
                  }}
                  className="mt-1 h-9 w-full rounded-md border border-input bg-transparent px-3 text-[13px]"
                >
                  <option value="auto">自動</option>
                  {Array.from({ length: 12 }, (_, index) => index + 1).map((count) => (
                    <option key={count} value={count}>{count}</option>
                  ))}
                </select>
              </label>
              <label className="text-[13px] font-medium">
                畫面比例
                <select
                  value={draft.aspectRatio}
                  onChange={(event) => patch({ aspectRatio: event.target.value })}
                  className="mt-1 h-9 w-full rounded-md border border-input bg-transparent px-3 text-[13px]"
                >
                  {ASPECTS.map((aspect) => (
                    <option key={aspect} value={aspect}>{aspect}</option>
                  ))}
                </select>
              </label>
              <div>
                <p className="text-[13px] font-medium">視覺風格 <span className="font-normal text-muted-foreground">必選</span></p>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      disabled={generating}
                      className="mt-1 flex h-9 w-full items-center justify-between rounded-md border border-input bg-transparent px-3 text-left text-[13px] disabled:opacity-50"
                    >
                      <span className={styleLabels.length === 0 ? 'text-muted-foreground' : ''}>{styleSummary}</span>
                      <span className="text-[11px] text-muted-foreground">{styleLabels.length}/{VIDEO_VISUAL_STYLES.length}</span>
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent className="max-h-72 w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto">
                    {VIDEO_VISUAL_STYLES.map((style) => (
                      <DropdownMenuCheckboxItem
                        key={style}
                        checked={styleLabels.includes(style)}
                        onSelect={(event) => {
                          event.preventDefault();
                          toggleStyle(style);
                        }}
                      >
                        {style}
                      </DropdownMenuCheckboxItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>

            <div>
              <p className="text-[13px] font-medium">固定元素 <span className="font-normal text-muted-foreground">選填</span></p>
              <input
                ref={fileRef}
                id="video-lock-image"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  takeImage(file);
                }}
              />
              {!imageUrl ? (
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => fileRef.current?.click()}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    takeImage(event.dataTransfer.files?.[0]);
                  }}
                  className="mt-1 flex min-h-[120px] w-full flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border bg-[#fbfdff] px-3 py-4 text-[12px] text-muted-foreground transition-colors hover:border-teal-300 hover:text-teal-700 disabled:opacity-50"
                >
                  <Upload size={16} />
                  上傳參考圖，再選擇要固定的要素
                </button>
              ) : (
                <div className="mt-1 flex items-start gap-3 rounded-md border border-border p-3">
                  <img src={imageUrl} alt="" className="h-20 w-20 rounded-md object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px] font-medium">{imageName || '參考圖'}</p>
                    <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
                      {draft.lockedRequirements ? `已選：${draft.lockedRequirements}` : '尚未選擇要固定的要素'}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={generating}
                        onClick={() => openElementMenu(selectedLockLabels(draft.lockedRequirements))}
                        className="inline-flex h-7 items-center rounded-md border border-border bg-white px-2.5 text-[12px] font-medium"
                      >
                        選擇要素
                      </button>
                      <button
                        type="button"
                        disabled={generating}
                        onClick={() => fileRef.current?.click()}
                        className="inline-flex h-7 items-center rounded-md border border-border bg-white px-2.5 text-[12px] font-medium"
                      >
                        更換圖片
                      </button>
                      <button
                        type="button"
                        disabled={generating}
                        onClick={clearImage}
                        className="inline-flex h-7 items-center rounded-md border border-border bg-white px-2.5 text-[12px] font-medium text-muted-foreground"
                      >
                        移除
                      </button>
                    </div>
                  </div>
                </div>
              )}
              {imageError && <p className="mt-1 text-[12px] text-rose-600">{imageError}</p>}
              {!imageUrl && draft.lockedRequirements ? (
                <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
                  上次固定：{draft.lockedRequirements}。參考圖不會存入歷史，要再固定畫面請重新上傳。
                </p>
              ) : null}
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                圖片只留在這個頁面，不會上傳，也不會寫進提示詞。提示詞只收到勾選的要素名稱。
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[rgba(13,26,45,0.06)] pt-4">
              <div className="min-w-0">
                {(attempted || draft.script.length > 0) && validation.issues[0] ? (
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
                {generating ? '生成中…' : '生成分鏡提示詞'}
              </button>
            </div>
          </div>
        </section>
      )}

      <Dialog open={elementOpen} onOpenChange={setElementOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>要固定這張圖裡的哪些要素？</DialogTitle>
            <DialogDescription>可多選，也可以不選。未勾選的項目不會寫進提示詞。</DialogDescription>
          </DialogHeader>
          {imageUrl && <img src={imageUrl} alt="" className="max-h-48 w-full rounded-md object-contain bg-[#f7fafc]" />}
          <div className="grid grid-cols-2 gap-2">
            {LOCK_ELEMENTS.map((item) => (
              <label key={item} className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={pendingElements.includes(item)}
                  onChange={() => {
                    setPendingElements((current) => (
                      current.includes(item) ? current.filter((entry) => entry !== item) : [...current, item]
                    ));
                  }}
                />
                {item}
              </label>
            ))}
          </div>
          <DialogFooter>
            <button
              type="button"
              onClick={() => setElementOpen(false)}
              className="inline-flex h-9 items-center rounded-md border border-border bg-white px-3 text-[13px]"
            >
              取消
            </button>
            <button
              type="button"
              onClick={confirmElements}
              className="inline-flex h-9 items-center rounded-md bg-teal-600 px-3 text-[13px] font-semibold text-white"
            >
              確定
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
