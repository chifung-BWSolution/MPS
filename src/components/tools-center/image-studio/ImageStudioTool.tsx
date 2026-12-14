import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Copy,
  Download,
  Eraser,
  Frame,
  History as HistoryIcon,
  Maximize2,
  Paintbrush,
  Palette,
  Smile,
  Sun,
} from 'lucide-react';
import { toast } from 'sonner';

import { useApp } from '@/context/AppContext';
import {
  DEFAULT_IMAGE_STUDIO_PARAMS,
  IMAGE_STUDIO_MODES,
  IMAGE_STUDIO_MODE_META,
  IMAGE_PROVIDER_LABEL,
  buildImageStudioInstruction,
  buildProviderChain,
  describeTargetSize,
  upscaleTargetSize,
  type ImageProvider,
  type ImageStudioMode,
  type ImageStudioParams,
} from '@/lib/imageStudio';
import {
  ImageStudioError,
  applyChromaKey,
  base64ToBlob,
  checkImageStudioService,
  composeMaskOverlay,
  composeMaskOnly,
  copyBlobToClipboard,
  encodeSourceImage,
  generateImageStudio,
  loadImageElement,
  makeThumbnail,
  resizeToTarget,
  type ImageStudioServiceInfo,
} from '@/lib/imageStudioApi';
import { StudioControls } from './StudioControls';
import { StudioStage } from './StudioStage';

const MODE_ICON: Record<ImageStudioMode, typeof Eraser> = {
  'remove-bg': Eraser,
  edit: Paintbrush,
  upscale: Maximize2,
  relight: Sun,
  style: Palette,
  skin: Smile,
  compose: Frame,
};

const SERVICE_LABEL: Record<ImageStudioServiceInfo['status'], { text: string; tone: string }> = {
  ready: { text: '模型已連線', tone: 'border-teal-200 bg-teal-50 text-teal-700' },
  missing: { text: '生圖服務未部署', tone: 'border-amber-200 bg-amber-50 text-amber-800' },
  unconfigured: { text: '沒有任何模型金鑰', tone: 'border-rose-200 bg-rose-50 text-rose-700' },
  unknown: { text: '服務狀態未知', tone: 'border-slate-200 bg-slate-50 text-slate-600' },
};

interface SourceImage {
  url: string;
  name: string;
  width: number;
  height: number;
}

interface StudioResult {
  url: string;
  blob: Blob;
  width: number;
  height: number;
  provider: string;
  providerId: ImageProvider | null;
  fellBack: boolean;
  elapsedMs: number;
  mode: ImageStudioMode;
  prompt: string;
  note: string | null;
}

interface HistoryEntry {
  id: string;
  mode: ImageStudioMode;
  prompt: string;
  thumb: string;
  blob: Blob;
  width: number;
  height: number;
  provider: string;
}

const HISTORY_LIMIT = 8;

async function measureBlob(blob: Blob): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(blob);
  try {
    const image = await loadImageElement(url);
    return { width: image.naturalWidth, height: image.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ImageStudioTool() {
  const { navigateTo } = useApp();
  const [mode, setMode] = useState<ImageStudioMode>('remove-bg');
  const [params, setParams] = useState<ImageStudioParams>(DEFAULT_IMAGE_STUDIO_PARAMS);
  const [prompt, setPrompt] = useState('');
  const [source, setSource] = useState<SourceImage | null>(null);
  const [reference, setReference] = useState<SourceImage | null>(null);
  const [result, setResult] = useState<StudioResult | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [service, setService] = useState<ImageStudioServiceInfo>({ status: 'unknown', configured: {} });
  const [compare, setCompare] = useState(true);
  const [split, setSplit] = useState(50);
  const [maskEnabled, setMaskEnabled] = useState(false);
  const [maskDirty, setMaskDirty] = useState(false);
  const [brushTool, setBrushTool] = useState<'draw' | 'erase'>('draw');
  const [brushSize, setBrushSize] = useState(36);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const referenceInputRef = useRef<HTMLInputElement | null>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceUrlRef = useRef<string | null>(null);
  const referenceUrlRef = useRef<string | null>(null);
  const resultUrlRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    void checkImageStudioService().then((info) => {
      if (active) setService(info);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
      if (referenceUrlRef.current) URL.revokeObjectURL(referenceUrlRef.current);
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
      abortRef.current?.abort();
    };
  }, []);

  const patchParams = useCallback((patch: Partial<ImageStudioParams>) => {
    setParams((previous) => ({ ...previous, ...patch }));
  }, []);

  const resetMask = useCallback(() => {
    const canvas = maskCanvasRef.current;
    if (!canvas) return;
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    setMaskDirty(false);
  }, []);

  const loadSourceFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/')) {
        setError({ code: 'invalid_input', message: '只接受圖片檔（PNG / JPG / WebP）' });
        return;
      }
      const url = URL.createObjectURL(file);
      try {
        const image = await loadImageElement(url);
        if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
        sourceUrlRef.current = url;
        setSource({ url, name: file.name, width: image.naturalWidth, height: image.naturalHeight });
        setError(null);
        setMaskEnabled(false);
        setMaskDirty(false);
      } catch {
        URL.revokeObjectURL(url);
        setError({ code: 'decode_failed', message: '讀不到這張圖片，換一個檔案再試' });
      }
    },
    [],
  );

  const loadReferenceFile = useCallback(async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(file);
    try {
      const image = await loadImageElement(url);
      if (referenceUrlRef.current) URL.revokeObjectURL(referenceUrlRef.current);
      referenceUrlRef.current = url;
      setReference({ url, name: file.name, width: image.naturalWidth, height: image.naturalHeight });
    } catch {
      URL.revokeObjectURL(url);
    }
  }, []);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const item = Array.from(event.clipboardData?.items ?? []).find((entry) => entry.type.startsWith('image/'));
      const file = item?.getAsFile();
      if (file) void loadSourceFile(file);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [loadSourceFile]);

  const pushHistory = useCallback((entry: Omit<HistoryEntry, 'id'>) => {
    setHistory((previous) => [{ ...entry, id: `${Date.now()}` }, ...previous].slice(0, HISTORY_LIMIT));
  }, []);

  const generate = useCallback(async () => {
    if (!source || busy) return;
    if (mode === 'edit' && !maskDirty) {
      setError({ code: 'invalid_input', message: '先在上方打開塗抹模式，塗出要修改的區域' });
      return;
    }
    if (service.status === 'missing' || service.status === 'unconfigured') {
      setError({
        code: service.status === 'missing' ? 'not_deployed' : 'not_configured',
        message:
          service.status === 'missing'
            ? '生圖服務尚未部署：先 supabase functions deploy image-studio'
            : 'Supabase 沒有任何生圖金鑰：MAGNIFIC_API_KEY / GEMINI_API_KEY / XAI_API_KEY',
      });
      return;
    }

    setBusy(true);
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const main = await encodeSourceImage(source.url);
      const overlay =
        mode === 'edit' && maskCanvasRef.current
          ? await composeMaskOverlay(source.url, maskCanvasRef.current)
          : undefined;
      const mask =
        mode === 'edit' && maskCanvasRef.current ? await composeMaskOnly(maskCanvasRef.current) : undefined;
      const referencePayload = reference ? await encodeSourceImage(reference.url) : undefined;

      const response = await generateImageStudio(
        {
          mode,
          prompt,
          ratio: params.ratio,
          params,
          main: { base64: main.base64, mimeType: main.mimeType },
          mainMeta: { width: main.width, height: main.height },
          overlay,
          mask,
          reference: referencePayload
            ? { base64: referencePayload.base64, mimeType: referencePayload.mimeType }
            : undefined,
        },
        { signal: controller.signal },
      );

      let blob = base64ToBlob(response.base64, response.mimeType);
      let note: string | null = null;

      if (mode === 'remove-bg' && params.bgOption === 'transparent') {
        const keyed = await applyChromaKey(blob);
        blob = keyed.blob;
        if (!keyed.clean) {
          note = '綠幕不夠乾淨，透明底可能不完整；建議改用純色底或重試。';
        }
      }

      if (mode === 'upscale') {
        const target = upscaleTargetSize(main.width, main.height, params.scale, params.resolution);
        blob = await resizeToTarget(blob, target);
      }

      const url = URL.createObjectURL(blob);
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = url;
      const size = await measureBlob(blob);

      setResult({
        url,
        blob,
        width: size.width,
        height: size.height,
        provider: response.provider,
        providerId: response.providerId,
        fellBack: response.attempts.some((attempt) => !attempt.ok),
        elapsedMs: response.elapsedMs,
        mode,
        prompt,
        note,
      });
      setCompare(true);
      setSplit(50);

      const thumb = await makeThumbnail(blob);
      pushHistory({
        mode,
        prompt: prompt || IMAGE_STUDIO_MODE_META[mode].title,
        thumb,
        blob,
       width: size.width,
        height: size.height,
        provider: response.provider,
      });

      if (mode === 'edit') {
        resetMask();
        setMaskEnabled(false);
      }
      if (note) toast.warning(note);
      else toast.success('生成完成');
    } catch (caught) {
      if (caught instanceof ImageStudioError) {
        setError({ code: caught.code, message: caught.message });
        if (caught.code === 'not_deployed') setService({ status: 'missing', configured: service.configured });
      } else if (caught instanceof DOMException && caught.name === 'AbortError') {
        setError({ code: 'aborted', message: '已取消' });
      } else {
        setError({ code: 'upstream_error', message: '生成失敗，請重試' });
      }
    } finally {
      setBusy(false);
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, [busy, maskDirty, mode, params, prompt, pushHistory, reference, resetMask, service, source]);

  const download = useCallback(() => {
    if (!result) return;
    const ext = result.blob.type.includes('jpeg') ? 'jpg' : result.blob.type.includes('webp') ? 'webp' : 'png';
    const anchor = document.createElement('a');
    anchor.href = result.url;
    anchor.download = `image-studio-${result.mode}-${Date.now()}.${ext}`;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    toast.success('已下載精修圖');
  }, [result]);

  const copyResult = useCallback(async () => {
    if (!result) return;
    try {
      await copyBlobToClipboard(result.blob);
      toast.success('已複製圖片，可直接貼到 Canva / PPT');
    } catch {
      toast.error('這個瀏覽器不支援複製圖片，請用下載');
    }
  }, [result]);

  const reuseAsSource = useCallback((entry: HistoryEntry) => {
    const url = URL.createObjectURL(entry.blob);
    if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
    sourceUrlRef.current = url;
    setSource({ url, name: `${entry.mode}-result.png`, width: entry.width, height: entry.height });
    setMode('edit');
    setPrompt(entry.prompt);
    toast.info('已把這張結果載入為原圖，可以繼續微調');
  }, []);

  const targetSize = useMemo(() => {
    if (mode === 'upscale' && source) {
      const target = upscaleTargetSize(source.width, source.height, params.scale, params.resolution);
      return `${target.width} × ${target.height}`;
    }
    return describeTargetSize(params.ratio, params.resolution);
  }, [mode, params.ratio, params.resolution, params.scale, source]);

  const instructionPreview = useMemo(
    () =>
      buildImageStudioInstruction({
        mode,
        prompt,
        params,
        hasReference: Boolean(reference),
        hasMaskOverlay: mode === 'edit' && maskDirty,
      }),
    [maskDirty, mode, params, prompt, reference],
  );

  const chain = useMemo(
    () =>
      buildProviderChain({
        mode,
        params,
        preference: params.provider,
        configured: service.configured,
        hasReference: Boolean(reference),
      }),
    [mode, params, reference, service.configured],
  );
  const chainLabel = chain.length
    ? `${params.provider === 'auto' ? '依序' : '先打指定模型，再用'}：${chain
      .map((provider) => IMAGE_PROVIDER_LABEL[provider])
      .join(' → ')}${chain.length > 1 ? '（前一家欠費或不可用才往下換）' : ''}`
    : '這個模式目前沒有可用的模型，請先補金鑰或更換設定';

  const canGenerate =
    Boolean(source) &&
    service.status !== 'missing' &&
    service.status !== 'unconfigured' &&
    chain.length > 0 &&
    !busy;
  const serviceBadge = SERVICE_LABEL[service.status];
  const resultModeDiffers = result && result.mode !== mode;

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void loadSourceFile(file);
          event.target.value = '';
        }}
      />
      <input
        ref={referenceInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void loadReferenceFile(file);
          event.target.value = '';
        }}
      />

      {/* 模式切換 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-2 py-2 shadow-card">
        <div className="flex flex-wrap items-center gap-1">
          {IMAGE_STUDIO_MODES.map((item) => {
            const Icon = MODE_ICON[item];
            const active = item === mode;
            return (
              <button
                key={item}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setMode(item);
                  setError(null);
                  if (item !== 'edit') setMaskEnabled(false);
                }}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-colors ${
                  active ? 'bg-teal-600 text-white shadow-card' : 'text-[#0d1a2d]/75 hover:bg-[#f4f8fb]'
                }`}
              >
                <Icon size={13} />
                {IMAGE_STUDIO_MODE_META[item].label}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <span className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${serviceBadge.tone}`}>
            {serviceBadge.text}
          </span>
          {result ? (
            <button
              type="button"
              onClick={() => setCompare((value) => !value)}
              className="inline-flex h-8 items-center rounded-md border border-border px-2.5 text-[11.5px] font-medium text-[#0d1a2d]/80 hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700"
            >
              {compare ? '只看結果' : '對比拉桿'}
            </button>
          ) : null}
          {result ? (
            <>
              <button
                type="button"
                onClick={() => void copyResult()}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 text-[11.5px] font-medium text-[#0d1a2d]/80 hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700"
              >
                <Copy size={12} />
                複製
              </button>
              <button
                type="button"
                onClick={download}
                className="inline-flex h-8 items-center gap-1 rounded-md bg-[#0d1a2d] px-2.5 text-[11.5px] font-semibold text-white hover:bg-[#16233a]"
              >
                <Download size={12} />
                下載
              </button>
            </>
          ) : null}
          <button
            type="button"
            onClick={() => navigateTo('tools-center', 'alt-pilot')}
            className="inline-flex h-8 items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2.5 text-[11.5px] font-semibold text-teal-700 hover:bg-teal-100"
          >
            ALT 助手
            <ArrowRight size={12} />
          </button>
        </div>
      </div>

      {service.status === 'missing' || service.status === 'unconfigured' ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] leading-relaxed text-amber-950">
          <p className="flex items-start gap-1.5 font-semibold">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            {service.status === 'missing'
              ? '生圖服務尚未部署，這個工具現在不會產生任何圖片。'
              : 'Supabase 沒有任何生圖金鑰，生圖會失敗。'}
          </p>
          <p className="mt-1 pl-5">
            {service.status === 'missing'
              ? '部署指令：supabase functions deploy image-studio；config.toml 已設 verify_jwt = false。'
              : '需要的 secret（至少一組）：MAGNIFIC_API_KEY、GEMINI_API_KEY、XAI_API_KEY。'}
          </p>
        </div>
      ) : null}

      {result && result.note ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-[11.5px] text-amber-900">
          {result.note}
        </div>
      ) : null}

      {result?.fellBack ? (
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-2 text-[11.5px] text-sky-900">
          前一順位模型欠費或不可用，這次由 <strong>{result.provider}</strong> 產出。
        </div>
      ) : null}

      <div className="grid items-stretch gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-h-0 flex-col gap-3">
          <StudioStage
            sourceUrl={source?.url ?? null}
            sourceWidth={source?.width ?? 0}
            sourceHeight={source?.height ?? 0}
            resultUrl={result?.url ?? null}
            resultWidth={result?.width ?? 0}
            resultHeight={result?.height ?? 0}
            busy={busy}
            compare={compare}
            split={split}
            onSplitChange={setSplit}
            maskEnabled={maskEnabled && mode === 'edit'}
            maskAvailable={mode === 'edit'}
            maskCanvasRef={maskCanvasRef}
            brushTool={brushTool}
            brushSize={brushSize}
            onMaskStroke={() => setMaskDirty(true)}
            onPickFiles={() => fileInputRef.current?.click()}
            onDropFiles={(files) => {
              const file = files?.[0];
              if (file) void loadSourceFile(file);
            }}
            onClearMask={resetMask}
            onToggleMask={() => setMaskEnabled((value) => !value)}
            maskDirty={maskDirty}
          />

          {maskEnabled && mode === 'edit' ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="text-[11.5px] font-semibold text-amber-900">筆刷</span>
                <button
                  type="button"
                  onClick={() => setBrushTool('draw')}
                  aria-pressed={brushTool === 'draw'}
                  className={`h-7 rounded px-2 text-[11.5px] font-medium ${
                    brushTool === 'draw' ? 'bg-amber-600 text-white' : 'bg-white text-amber-900'
                  }`}
                >
                  塗抹
                </button>
                <button
                  type="button"
                  onClick={() => setBrushTool('erase')}
                  aria-pressed={brushTool === 'erase'}
                  className={`h-7 rounded px-2 text-[11.5px] font-medium ${
                    brushTool === 'erase' ? 'bg-amber-600 text-white' : 'bg-white text-amber-900'
                  }`}
                >
                  擦除
                </button>
              </div>
              <label className="flex items-center gap-2 text-[11.5px] text-amber-900">
                筆刷大小
                <input
                  type="range"
                  min={10}
                  max={90}
                  value={brushSize}
                  onChange={(event) => setBrushSize(Number(event.target.value))}
                  className="w-28 cursor-pointer accent-amber-600"
                />
              </label>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-3 py-2 text-[11.5px] text-muted-foreground shadow-card">
            <div className="min-w-0 truncate">
              {source ? (
                <>
                  <span className="font-medium text-[#0d1a2d]">{source.name}</span>
                  <span className="mx-1.5 text-[#a7b8c6]">|</span>
                  原圖 {source.width} × {source.height}
                  {result ? (
                    <>
                      <span className="mx-1.5 text-[#a7b8c6]">|</span>
                      輸出 {result.width} × {result.height} · {result.provider} ·{' '}
                      {(result.elapsedMs / 1000).toFixed(1)}s
                    </>
                  ) : null}
                </>
              ) : (
                '還沒有圖片'
              )}
            </div>
            <div className="flex items-center gap-2">
              {resultModeDiffers ? (
                <span className="text-amber-700">畫面是「{IMAGE_STUDIO_MODE_META[result.mode].label}」的結果</span>
              ) : null}
            {!canGenerate && service.status === 'ready' && !source ? <span>先上傳一張圖片</span> : null}
            </div>
          </div>

          <details className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-3 py-2 shadow-card">
            <summary className="cursor-pointer text-[11.5px] font-medium text-muted-foreground">
              查看實際送給 Gemini 的指令（除錯用）
            </summary>
            <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded bg-[#fbfdff] p-2 text-[11px] leading-relaxed text-[#0d1a2d]/80">
              {instructionPreview}
            </pre>
          </details>
        </div>

        <StudioControls
          mode={mode}
          params={params}
          onParams={patchParams}
          prompt={prompt}
          onPromptChange={setPrompt}
          referenceName={reference?.name ?? null}
          onPickReference={() => referenceInputRef.current?.click()}
          onClearReference={() => {
            if (referenceUrlRef.current) URL.revokeObjectURL(referenceUrlRef.current);
            referenceUrlRef.current = null;
            setReference(null);
          }}
          targetSize={targetSize}
          busy={busy}
          canGenerate={canGenerate}
          onGenerate={() => void generate()}
          error={error}
          configured={service.configured}
          chainLabel={chainLabel}
          hasReference={Boolean(reference)}
        />
      </div>

      {/* 歷史紀錄 */}
      <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3.5 shadow-card">
        <div className="mb-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <HistoryIcon size={14} className="text-teal-600" />
            <h3 className="text-[13px] font-bold text-[#0d1a2d]">近期生成</h3>
            <span className="rounded-full bg-[#eef4f8] px-1.5 py-0.5 text-[10px] font-bold text-[#4f6a7e]">
              {history.length}
            </span>
          </div>
          <span className="text-[11px] text-muted-foreground">只保留這次開啟的紀錄，重新整理就清空</span>
        </div>
        {history.length === 0 ? (
          <p className="py-4 text-center text-[11.5px] text-muted-foreground">還沒有生成紀錄</p>
        ) : (
          <div className="flex gap-2.5 overflow-x-auto pb-1">
            {history.map((entry) => (
              <div
                key={entry.id}
                className="flex w-[168px] shrink-0 flex-col overflow-hidden rounded-md border border-border bg-[#fbfdff]"
              >
                <div className="h-[84px] w-full bg-white">
                  {entry.thumb ? (
                    <img src={entry.thumb} alt={entry.prompt} className="h-full w-full object-contain" />
                  ) : null}
                </div>
                <div className="space-y-1 border-t border-[rgba(13,26,45,0.06)] p-2">
                  <p className="truncate text-[11px] font-semibold text-[#0d1a2d]">
                    {IMAGE_STUDIO_MODE_META[entry.mode].label}
                  </p>
                  <p className="truncate text-[10.5px] text-muted-foreground" title={entry.prompt}>
                    {entry.prompt}
                  </p>
                  <button
                    type="button"
                    onClick={() => reuseAsSource(entry)}
                    className="mt-1 h-6 w-full rounded bg-teal-50 text-[10.5px] font-semibold text-teal-700 hover:bg-teal-100"
                  >
                    以此圖繼續微調
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
