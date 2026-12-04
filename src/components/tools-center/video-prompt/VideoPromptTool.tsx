import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, History as HistoryIcon, Loader2, RefreshCw, Sparkles, Upload } from 'lucide-react';
import { toast } from 'sonner';

import { ModelUsagePill } from '@/components/tools-center/ModelUsagePill';
import { Button } from '@/components/ui/button';
import { useApp } from '@/context/AppContext';
import { FilmPromptHistoryView } from '@/components/tools-center/film-prompt/FilmPromptHistoryView';
import { useFilmPromptHistory } from '@/hooks/useFilmPromptHistory';
import { FILM_PROMPT_HISTORY_NOTICE, videoHistoryDetail, videoHistoryTitle } from '@/lib/filmPromptHistory';
import { saveFilmPromptGeneration, type FilmPromptRecord } from '@/lib/filmPromptHistoryApi';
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
import { VideoPromptResult as VideoPromptResultView } from './VideoPromptResult';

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
  const [mode, setMode] = useState<'compose' | 'history'>('compose');
  const [draft, setDraft] = useState<VideoPromptDraft>(() => createDefaultVideoDraft());
  const [result, setResult] = useState<VideoPromptResult | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [service, setService] = useState<VideoPromptServiceStatus>('unknown');
  const [checking, setChecking] = useState(true);
  const [attempted, setAttempted] = useState(false);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageName, setImageName] = useState('');
  const [imageError, setImageError] = useState<string | null>(null);
  const [elementOpen, setElementOpen] = useState(false);
  const [pendingElements, setPendingElements] = useState<string[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const busyRef = useRef(false);
  const imageUrlRef = useRef<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const validation = useMemo(() => validateVideoInput(draft), [draft]);
  const stale = Boolean(result) && (!validation.ok || !validation.input || signature(validation.input) !== signature(result.input));

  useEffect(() => {
    let cancelled = false;
    void checkVideoPromptService().then((status) => {
      if (!cancelled) {
        setService(status);
        setChecking(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
    };
  }, []);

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
    busyRef.current = true;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setGenerating(true);
    setError(null);
    try {
      const next = await generateVideoPrompt(current.input, { signal: controller.signal });
      if (requestIdRef.current !== requestId) return;
      setResult(next);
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
    setGenerating(false);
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

  const openRecord = (record: FilmPromptRecord) => {
    const validated = applyRecordInput(record);
    if (!validated?.input) return;
    try {
      setDraft(validated.draft);
      setResult(revalidateVideoResult(record.result, validated.input));
      setError(null);
      setSaveError(null);
      setMode('compose');
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : '這筆歷史無法開啟');
    }
  };

  const reuseRecord = (record: FilmPromptRecord) => {
    const validated = applyRecordInput(record);
    if (!validated) return;
    setDraft(validated.draft);
    setResult(null);
    setError(null);
    setSaveError(null);
    setMode('compose');
    toast.success('已填入上次輸入，按「生成分鏡提示詞」重新生成');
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
      <div className="flex flex-wrap items-center justify-end gap-3">
        {mode === 'compose' && (
          <p className="text-[11px] text-muted-foreground">{FILM_PROMPT_HISTORY_NOTICE}</p>
        )}
        <ModelUsagePill modelUsage={modelUsage} />
        <Button
          type="button"
          size="sm"
          className="h-8 gap-1.5 bg-teal-600 px-3 text-[12px] text-white hover:bg-teal-700"
          onClick={() => setMode((current) => (current === 'history' ? 'compose' : 'history'))}
        >
          {mode === 'history' ? <Sparkles size={13} /> : <HistoryIcon size={13} />}
          {mode === 'history' ? '返回生成' : '歷史紀錄'}
        </Button>
      </div>

      {service === 'missing' && (
        <section className="rounded-md border border-amber-200 bg-amber-50 p-4 text-[12px] leading-relaxed text-amber-950">
          生成服務尚未部署。部署 <code className="rounded bg-white/80 px-1">video-prompt-writer</code> 後再試。不會產生示範結果。
        </section>
      )}
      {checking && service === 'unknown' && (
        <p className="flex items-center gap-2 text-[12px] text-muted-foreground">
          <RefreshCw size={12} className="animate-spin" />
          檢查生成服務…
        </p>
      )}

      {mode === 'history' ? (
        <FilmPromptHistoryView
          records={history.records}
          loading={history.loading}
          error={history.error}
          available={history.available}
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
      ) : (
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <section className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-5">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="video-script" className="text-[13px] font-medium">腳本</label>
            <span className="text-[11px] text-muted-foreground">
              {countCodePoints(draft.script)} / {VIDEO_SCRIPT_MAX_CODE_POINTS}
            </span>
          </div>
          <Textarea
            id="video-script"
            value={draft.script}
            onChange={(event) => patch({ script: event.target.value })}
            placeholder="貼上要拆鏡的腳本。系統不會截斷或自動分批。"
            className="mt-1 min-h-[180px] resize-y bg-[#fbfdff] text-[13px] leading-relaxed"
          />

          <div className="mt-4 grid grid-cols-2 gap-3">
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

          <div className="mt-4">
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
                className="mt-1 flex min-h-[120px] w-full flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border bg-[#fbfdff] px-3 py-4 text-[12px] text-muted-foreground hover:border-teal-300 hover:text-teal-700 disabled:opacity-50"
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

          <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
            <div className="flex items-center gap-2">
              {generating && (
                <button
                  type="button"
                  onClick={cancel}
                  className="inline-flex h-9 items-center rounded-md border border-border bg-white px-3 text-[12px] font-medium text-muted-foreground"
                >
                  取消
                </button>
              )}
              <button
                type="button"
                onClick={() => void generate()}
                disabled={generating || !validation.ok || service === 'missing'}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-teal-600 px-4 text-[13px] font-semibold text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {generating ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                {generating ? '生成中…' : '生成分鏡提示詞'}
              </button>
            </div>
          </div>
          {(attempted || draft.script.length > 0) && validation.issues[0] && (
            <p className="mt-3 flex items-start gap-1.5 text-[12px] leading-relaxed text-rose-600">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              {validation.issues[0].message}
            </p>
          )}
        </section>

        <div className="space-y-4">
          {generating && (
            <section className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-5">
              <p className="flex items-center gap-2 text-[14px] font-semibold">
                <Loader2 size={16} className="animate-spin text-teal-600" />
                正在整理鏡頭與連貫設定
              </p>
              <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">
                可以取消。取消不會自動重試，也不會清掉上一份成功結果。
              </p>
              <button
                type="button"
                onClick={cancel}
                className="mt-3 inline-flex h-8 items-center rounded-md border border-border bg-white px-3 text-[12px] font-medium"
              >
                取消生成
              </button>
            </section>
          )}
          {error && (
            <section className="rounded-md border border-rose-200 bg-rose-50 p-4 text-rose-900" role="alert">
              <p className="text-[13px] font-semibold">這次沒有生成完成</p>
              <p className="mt-1 text-[12px] leading-relaxed">{error.message}</p>
              <button
                type="button"
                onClick={() => void generate()}
                className="mt-3 inline-flex h-8 items-center rounded-md border border-rose-200 bg-white px-3 text-[12px] font-medium"
              >
                再試一次
              </button>
            </section>
          )}
          {saveError && (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-900">
              這次結果還在畫面上，但沒有寫入歷史：{saveError}
            </p>
          )}
          {result && <VideoPromptResultView key={result.generatedAt} result={result} stale={stale} />}
          {!result && !generating && !error && (
            <p className="rounded-md border border-dashed border-border px-4 py-8 text-center text-[13px] text-muted-foreground">
              生成後會在這裡顯示摘要、連貫設定和每鏡英文提示詞。
            </p>
          )}
        </div>
      </div>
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
