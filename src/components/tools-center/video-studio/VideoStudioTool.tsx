import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock3,
  Download,
  Film,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Target,
} from 'lucide-react';
import { toast } from 'sonner';

import { useApp } from '@/context/AppContext';
import {
  VIDEO_PROVIDER_LABEL,
  VIDEO_STUDIO_GROUPS,
  VIDEO_STUDIO_TOOLS,
  VIDEO_STUDIO_TOOL_BY_ID,
  VIDEO_PARAM_DEFAULTS,
  providerSupports,
  providersForKind,
  type VideoMediaRef,
  type VideoParams,
  type VideoProvider,
  type VideoToolDef,
} from '@/lib/videoStudio';
import {
  VideoStudioError,
  checkVideoStudioStatus,
  createVideoJob,
  pollVideoJob,
  uploadMedia,
  type FallbackNote,
  type VideoStudioStatus,
} from '@/lib/videoStudioApi';
import { MEDIA_SLOT_META, VideoStudioControls, type MediaSlot } from './VideoStudioControls';

/**
 * 工具中心 → 影片製作 · AI 影片工坊。
 *
 * 九個工具共用一個頁面骨架：左邊預覽舞台、右邊參數卡（跟圖片精修台同一套版式）。
 * 只有真的接得上模型的工具會送後端；本機工具留在瀏覽器裡預覽，不假裝生成。
 */

interface JobState {
  toolId: string;
  provider: VideoProvider;
  taskId: string;
  status: 'pending' | 'done' | 'failed';
  videoUrl?: string;
  message?: string;
  fallbacks: FallbackNote[];
  startedAt: number;
}

interface HistoryEntry {
  id: string;
  toolId: string;
  provider: VideoProvider;
  prompt: string;
  videoUrl: string;
  at: number;
}

const POLL_INTERVAL_MS = 5_000;
/** 上游最慢也就幾分鐘；超過這個時間停輪詢，避免頁面開著一直打 API。 */
const POLL_GIVE_UP_MS = 15 * 60 * 1000;
const HISTORY_LIMIT = 6;

const SERVICE_BADGE: Record<VideoStudioStatus['status'], { text: string; tone: string }> = {
  ready: { text: '模型已連線', tone: 'border-teal-200 bg-teal-50 text-teal-700' },
  missing: { text: '影片服務未部署', tone: 'border-amber-200 bg-amber-50 text-amber-800' },
  unconfigured: { text: '未設定模型金鑰', tone: 'border-rose-200 bg-rose-50 text-rose-700' },
  unknown: { text: '服務狀態未知', tone: 'border-slate-200 bg-slate-50 text-slate-600' },
};

const LIGHT_PRESETS = [
  { id: 'golden', label: 'Golden Hour 暖陽', filter: 'brightness(1.06) contrast(1.04) saturate(1.22) sepia(0.12)' },
  { id: 'neon', label: 'Cyberpunk 霓虹', filter: 'brightness(1.02) contrast(1.16) saturate(1.45) hue-rotate(-12deg)' },
  { id: 'studio', label: '棚拍柔光', filter: 'brightness(1.08) contrast(0.98) saturate(1.06)' },
  { id: 'noir', label: 'Moody Noir 暗調', filter: 'brightness(0.92) contrast(1.28) saturate(0.65)' },
] as const;

function formatClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function VideoStudioTool({ toolId }: { toolId: string }) {
  const { navigateTo } = useApp();
  const tool: VideoToolDef = VIDEO_STUDIO_TOOL_BY_ID[toolId] ?? VIDEO_STUDIO_TOOLS[0];

  const [params, setParams] = useState<VideoParams>(VIDEO_PARAM_DEFAULTS);
  const [prompt, setPrompt] = useState('');
  const [provider, setProvider] = useState<VideoProvider>('magnific');
  const [service, setService] = useState<VideoStudioStatus>({ status: 'unknown', providers: [] });
  // 本機工具只留瀏覽器內的檔案（ref 為 null），不上傳、不呼叫模型。
  const [media, setMedia] = useState<
    Partial<Record<'image' | 'video' | 'audio', { slot: MediaSlot; ref: VideoMediaRef | null }>>
  >({});
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [job, setJob] = useState<JobState | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [lightPreset, setLightPreset] = useState<string>('golden');
  const [trim, setTrim] = useState({ start: 0, end: 8 });
  const [clips, setClips] = useState<string[]>([]);
  /** 電影感鏡頭的兩個選項：會組成結構化提示詞一起送出。 */
  const [cinematic, setCinematic] = useState({
    lens: 'Anamorphic 35mm 變形寬銀幕',
    lut: 'Teal & Orange 好萊塢青橙',
  });

  const fileInputs = useRef<Record<'image' | 'video' | 'audio', HTMLInputElement | null>>({ image: null, video: null, audio: null });
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trimRangeRef = useRef<{ start: number; end: number } | null>(null);
  const objectUrls = useRef<string[]>([]);
  const [tick, setTick] = useState(0);

  // 換工具就重置這一頁的暫存狀態（歷史紀錄保留）
  useEffect(() => {
    setPrompt('');
    setParams(VIDEO_PARAM_DEFAULTS);
    setError(null);
    setJob(null);
    setMedia({});
    setTrim({ start: 0, end: 8 });
    setClips([]);
    setLightPreset('golden');
  }, [tool.id]);

  useEffect(() => {
    let alive = true;
    void checkVideoStudioStatus().then((next) => {
      if (alive) setService(next);
    });
    return () => {
      alive = false;
    };
  }, []);

  // 預設先試 Magnific；它不支援這個工具時退到第一個支援的家
  useEffect(() => {
    if (providerSupports(provider, tool.kind)) return;
    const fallback = providersForKind(tool.kind, {})[0];
    if (fallback) setProvider(fallback);
  }, [provider, tool.kind]);

  useEffect(() => {
    return () => {
      objectUrls.current.forEach((url) => URL.revokeObjectURL(url));
      objectUrls.current = [];
    };
  }, []);

  // 輪詢：只有在有 pending 任務時才跑
  useEffect(() => {
    if (!job || job.status !== 'pending' || !job.taskId) return;
    let cancelled = false;

    const timer = window.setInterval(() => setTick((value) => value + 1), 1000);

    const run = async () => {
      if (Date.now() - job.startedAt > POLL_GIVE_UP_MS) {
        setJob((current) =>
          current
            ? { ...current, status: 'failed', message: '超過 15 分鐘沒有結果，已停止輪詢（上游任務可能仍在跑）' }
            : current,
        );
        setError({ code: 'poll_timeout', message: '超過 15 分鐘沒有結果，已停止輪詢' });
        return;
      }
      try {
        const result = await pollVideoJob({ toolId: job.toolId, provider: job.provider, taskId: job.taskId });
        if (cancelled) return;
        if (result.status === 'done' && result.videoUrl) {
          setJob((current) => (current ? { ...current, status: 'done', videoUrl: result.videoUrl } : current));
          setHistory((current) =>
            [
              {
                id: `${job.toolId}-${Date.now()}`,
                toolId: job.toolId,
                provider: job.provider,
                prompt,
                videoUrl: result.videoUrl!,
                at: Date.now(),
              },
              ...current,
            ].slice(0, HISTORY_LIMIT),
          );
          toast.success('影片生成完成');
        } else if (result.status === 'failed') {
          setJob((current) => (current ? { ...current, status: 'failed', message: result.message } : current));
          setError({ code: 'task_failed', message: result.message || '模型回報任務失敗' });
        }
      } catch (pollError) {
        if (cancelled) return;
        const message = pollError instanceof VideoStudioError ? pollError.message : '查詢進度失敗';
        setJob((current) => (current ? { ...current, status: 'failed', message } : current));
        setError({ code: 'poll_failed', message });
      }
    };

    const pollTimer = window.setInterval(() => void run(), POLL_INTERVAL_MS);
    void run();

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.clearInterval(pollTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.taskId, job?.status, job?.provider, job?.toolId, job?.startedAt]);

  const configuredMap = useMemo(
    () => Object.fromEntries(service.providers.map((item) => [item.id, item.configured])) as Partial<Record<VideoProvider, boolean>>,
    [service.providers],
  );

  const supportedProviders = useMemo(() => providersForKind(tool.kind, {}), [tool.kind]);
  /** 這個工具「真的有人能跑」的家：能力支援 + 金鑰已設定。 */
  const availableProviders = useMemo(
    () => providersForKind(tool.kind, configuredMap),
    [tool.kind, configuredMap],
  );

  const requirementGap = useMemo(() => {
    if (service.providers.length === 0) return null; // 狀態還沒拿到，先不要誤導
    if (tool.kind === 'local-only') return null;
    if (availableProviders.length > 0) return null;
    const capableLabels = supportedProviders.map((item) => VIDEO_PROVIDER_LABEL[item]).join('／');
    return `「${tool.zhName}」只有 ${capableLabels} 支援，但對應金鑰（MAGNIFIC_API_KEY／GEMINI_API_KEY／XAI_API_KEY）一個都沒設定，現在送不出去。`;
  }, [availableProviders, service.providers.length, supportedProviders, tool.kind, tool.zhName]);

  /** 選的家沒設金鑰、但後面有人接手時，先講清楚會換成誰。 */
  const downgradeHint = useMemo(() => {
    if (tool.kind === 'local-only' || availableProviders.length === 0) return null;
    if (configuredMap[provider] === true) return null;
    return `所選的 ${VIDEO_PROVIDER_LABEL[provider]} 沒設金鑰，送出會自動改用 ${VIDEO_PROVIDER_LABEL[availableProviders[0]]}`;
  }, [availableProviders, configuredMap, provider, tool.kind]);

  const mediaSlots = useMemo(() => {
    const slots: Partial<Record<'image' | 'video' | 'audio', MediaSlot>> = {};
    (Object.keys(media) as Array<'image' | 'video' | 'audio'>).forEach((kind) => {
      const entry = media[kind];
      if (entry) slots[kind] = entry.slot;
    });
    return slots;
  }, [media]);

  const patchParams = useCallback((patch: Partial<VideoParams>) => {
    setParams((current) => ({ ...current, ...patch }));
  }, []);

  const handlePick = useCallback(
    (kind: 'image' | 'video' | 'audio') => {
      fileInputs.current[kind]?.click();
    },
    [],
  );

  const handleFile = useCallback(
    async (kind: 'image' | 'video' | 'audio', file: File) => {
      setError(null);
      const previewUrl = kind === 'image' || kind === 'video' ? URL.createObjectURL(file) : null;
      if (previewUrl) objectUrls.current.push(previewUrl);
      const slot: MediaSlot = { kind, name: file.name, size: file.size, previewUrl };

      // 本機工具（快剪／調色／多片段）不需要後端，也就不該逼使用者上傳
      if (tool.kind === 'local-only') {
        setMedia((current) => ({ ...current, [kind]: { slot, ref: null } }));
        if (kind === 'video') setClips([]);
        return;
      }

      setUploading(true);
      try {
        const ref = await uploadMedia(file, kind);
        setMedia((current) => ({
          ...current,
          [kind]: { slot, ref },
        }));
        if (kind === 'video') setClips([]);
        toast.success(`已上傳${MEDIA_SLOT_META[kind].label}`);
      } catch (uploadError) {
        const message = uploadError instanceof VideoStudioError ? uploadError.message : '上傳失敗';
        setError({ code: uploadError instanceof VideoStudioError ? uploadError.code : 'upload_failed', message });
      } finally {
        setUploading(false);
      }
    },
    [tool.kind],
  );

  const clearMedia = useCallback((kind: 'image' | 'video' | 'audio') => {
    setMedia((current) => {
      const next = { ...current };
      delete next[kind];
      return next;
    });
  }, []);

  const missingRequirement = useMemo(() => {
    for (const requirement of tool.requires) {
      if (requirement === 'prompt') {
        if (!prompt.trim()) return '請先填提示詞';
        continue;
      }
      if (!media[requirement]) return `請先上傳${MEDIA_SLOT_META[requirement].label}`;
    }
    return null;
  }, [media, prompt, tool.requires]);

  const localOnly = tool.kind === 'local-only';
  const disabledReason = useMemo(() => {
    if (localOnly) return null;
    if (service.status === 'missing') return '影片服務尚未部署，現在送不出去。';
    if (service.status === 'unconfigured') return 'Supabase 沒有任何模型金鑰，生成會失敗。';
    if (requirementGap) return requirementGap;
    return null;
  }, [localOnly, requirementGap, service.status]);

  const canSubmit = !localOnly ? !missingRequirement && Boolean(media) : Boolean(media.video);
  const submitBlocked = canSubmit && Boolean(disabledReason);

  const submit = useCallback(async () => {
    setError(null);

    if (localOnly) {
      if (!media.video) {
        setError({ code: 'invalid_input', message: '請先上傳影片' });
        return;
      }
      if (tool.id === 'clip-editor' && videoRef.current) {
        const end = Math.max(trim.start + 0.5, trim.end);
        trimRangeRef.current = { start: trim.start, end };
        videoRef.current.currentTime = trim.start;
        void videoRef.current.play();
        toast.success(`播放 ${trim.start.toFixed(1)}s – ${end.toFixed(1)}s 的區間（不會產生新檔案）`);
        return;
      }
      toast.success('已套用本機預覽（不會產生新檔案）');
      return;
    }

    if (missingRequirement) {
      setError({ code: 'invalid_input', message: missingRequirement });
      return;
    }
    if (disabledReason) {
      setError({ code: 'service_unavailable', message: disabledReason });
      return;
    }

    setBusy(true);
    setJob(null);
    try {
      // 電影感鏡頭把鏡頭與色調寫進提示詞，後端不必知道這些欄位
      const finalPrompt =
        tool.id === 'cinematic-video'
          ? [
              prompt.trim(),
              `鏡頭：${cinematic.lens}`,
              `色調：${cinematic.lut}`,
              '電影感 24fps、淺景深、自然光影',
            ]
              .filter(Boolean)
              .join('；')
          : prompt.trim();
      const created = await createVideoJob({
        toolId: tool.id,
        provider,
        prompt: finalPrompt,
        params,
        media: Object.values(media)
          .map((entry) => entry?.ref)
          .filter((entry): entry is VideoMediaRef => Boolean(entry)),
      });
      setJob({
        toolId: tool.id,
        provider: created.provider,
        taskId: created.taskId,
        status: created.inlineVideoUrl ? 'done' : 'pending',
        videoUrl: created.inlineVideoUrl ?? undefined,
        fallbacks: created.fallbacks,
        startedAt: Date.now(),
      });
      if (created.fallbacks.length > 0) {
        const skipped = created.fallbacks
          .map((item) => `${VIDEO_PROVIDER_LABEL[item.provider]}（${item.reason}）`)
          .join('、');
        toast.info(`已跳過 ${skipped}，改用 ${VIDEO_PROVIDER_LABEL[created.provider]}`);
      }
      if (created.inlineVideoUrl) toast.success('影片生成完成');
    } catch (submitError) {
      const message = submitError instanceof VideoStudioError ? submitError.message : '送出失敗';
      setError({ code: submitError instanceof VideoStudioError ? submitError.code : 'submit_failed', message });
    } finally {
      setBusy(false);
    }
  }, [cinematic, disabledReason, localOnly, media, missingRequirement, params, prompt, provider, tool.id, trim]);

  const activeVideoUrl = job?.videoUrl ?? media.video?.slot.previewUrl ?? null;
  const pending = job?.status === 'pending';
  const elapsed = job ? Date.now() - job.startedAt : 0;
  void tick;

  return (
    <div className="space-y-4">
      {/* 工具切換：九個工具共用一頁，切換只換路由與參數 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-2 py-2 shadow-card">
        <div className="flex flex-wrap items-center gap-1">
          {VIDEO_STUDIO_GROUPS.map((group) => (
            <div key={group.id} className="flex flex-wrap items-center gap-1">
              <span className="px-1 text-[10px] font-bold uppercase tracking-wide text-[#a7b8c6]">{group.id}</span>
              {group.toolIds.map((id) => {
                const item = VIDEO_STUDIO_TOOL_BY_ID[id];
                const active = id === tool.id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => navigateTo('tools-center', id)}
                    aria-pressed={active}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-colors ${
                      active ? 'bg-[#0d1a2d] text-white shadow-card' : 'text-[#0d1a2d]/75 hover:bg-[#f4f8fb]'
                    }`}
                  >
                    {item.zhName}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${SERVICE_BADGE[service.status].tone}`}>
            {SERVICE_BADGE[service.status].text}
          </span>
          {job ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10.5px] font-semibold text-teal-700">
              <Check size={11} />
              {VIDEO_PROVIDER_LABEL[job.provider]}
            </span>
          ) : null}
        </div>
      </div>

      {service.status === 'missing' || service.status === 'unconfigured' ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] leading-relaxed text-amber-950">
          <p className="flex items-start gap-1.5 font-semibold">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            {service.status === 'missing'
              ? '影片服務尚未部署，這個工具現在不會產生任何影片。'
              : 'Supabase 沒有可用的模型金鑰，生成會失敗。'}
          </p>
          <p className="mt-1 pl-5">
            {service.status === 'missing'
              ? '部署指令：supabase functions deploy video-studio（config.toml 需 verify_jwt = false）。'
              : '需要的 secrets：MAGNIFIC_API_KEY（優先）、GEMINI_API_KEY、XAI_API_KEY；缺哪家就跳過哪家。'}
          </p>
        </div>
      ) : null}

      {job && job.fallbacks.length > 0 ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-[11.5px] leading-relaxed text-amber-900">
          已自動降級：
          {job.fallbacks.map((item) => `${VIDEO_PROVIDER_LABEL[item.provider]} ${item.reason}`).join('、')} → 實際使用{' '}
          {VIDEO_PROVIDER_LABEL[job.provider]}
        </div>
      ) : null}

      {downgradeHint && !job ? (
        <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-[#f4f8fb] px-4 py-2 text-[11.5px] text-[#4f6a7e]">
          {downgradeHint}
        </div>
      ) : null}

      <div className="grid items-stretch gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-h-0 flex-col gap-3">
          {/* 預覽舞台 */}
          <section className="relative overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
            <div className="relative aspect-video w-full bg-[#0b1524]">
              {activeVideoUrl ? (
                <video
                  key={activeVideoUrl}
                  ref={videoRef}
                  src={activeVideoUrl}
                  controls
                  playsInline
                  className="h-full w-full object-contain"
                  onTimeUpdate={(event) => {
                    const range = trimRangeRef.current;
                    if (range && event.currentTarget.currentTime >= range.end) {
                      event.currentTarget.pause();
                      trimRangeRef.current = null;
                    }
                  }}
                  style={
                    tool.id === 'lights-color'
                      ? { filter: LIGHT_PRESETS.find((item) => item.id === lightPreset)?.filter ?? 'none' }
                      : undefined
                  }
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
                  <Film size={26} className="text-white/35" />
                  <p className="text-[13px] font-semibold text-white/85">{tool.name} · {tool.zhName}</p>
                  <p className="max-w-md text-[11.5px] leading-relaxed text-white/55">{tool.description}</p>
                  {supportedProviders.length === 0 ? (
                    <p className="text-[11px] text-amber-300">這個工具目前沒有可用的模型供應商</p>
                  ) : null}
                </div>
              )}

              {pending ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0b1524]/80 backdrop-blur-sm">
                  <Loader2 size={22} className="animate-spin text-teal-300" />
                  <p className="text-[12.5px] font-semibold text-white">
                    {VIDEO_PROVIDER_LABEL[job?.provider ?? provider]} 正在生成…
                  </p>
                  <p className="text-[11px] text-white/60">
                    已等 {formatClock(elapsed)} · 影片任務通常 1–5 分鐘，關掉頁面任務仍會繼續
                  </p>
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[rgba(13,26,45,0.06)] px-3 py-2 text-[11.5px] text-muted-foreground">
              <div className="min-w-0 truncate">
                <span className="font-medium text-[#0d1a2d]">{tool.name}</span>
                <span className="mx-1.5 text-[#a7b8c6]">|</span>
                {tool.tag}
                {job?.videoUrl ? (
                  <>
                    <span className="mx-1.5 text-[#a7b8c6]">|</span>
                    {VIDEO_PROVIDER_LABEL[job.provider]}
                  </>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                {job?.videoUrl ? (
                  <>
                    <a
                      href={job.videoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[11px] font-medium text-[#0d1a2d]/80 hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700"
                    >
                      <Download size={12} />
                      下載
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setJob(null);
                        setError(null);
                      }}
                      className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[11px] font-medium text-[#0d1a2d]/80 hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700"
                    >
                      <RotateCcw size={12} />
                      重新生成
                    </button>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px]">
                    <Clock3 size={11} />
                    {localOnly ? '本機預覽，不產生檔案' : '生成後可下載 MP4'}
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* 本機工具的專屬面板：只做算得出來的事 */}
          {localOnly && tool.id === 'clip-editor' && media.video ? (
            <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
              <div className="flex items-center justify-between text-[11.5px] font-semibold text-[#0d1a2d]">
                <span>裁剪區間</span>
                <span className="font-mono text-teal-700">
                  {trim.start.toFixed(1)}s – {trim.end.toFixed(1)}s（{Math.max(0, trim.end - trim.start).toFixed(1)}s）
                </span>
              </div>
              <label className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
                起點
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, trim.end - 0.5)}
                  step={0.5}
                  value={trim.start}
                  onChange={(event) => setTrim((current) => ({ ...current, start: Number(event.target.value) }))}
                  className="flex-1 cursor-pointer accent-teal-600"
                />
              </label>
              <label className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                終點
                <input
                  type="range"
                  min={trim.start + 0.5}
                  max={120}
                  step={0.5}
                  value={trim.end}
                  onChange={(event) => setTrim((current) => ({ ...current, end: Number(event.target.value) }))}
                  className="flex-1 cursor-pointer accent-teal-600"
                />
              </label>
              <p className="mt-2 text-[10.5px] text-muted-foreground">
                這裡只算區間，輸出成片要接剪輯服務（ffmpeg／雲端剪輯），目前未接。
              </p>
            </section>
          ) : null}

          {localOnly && tool.id === 'lights-color' && media.video ? (
            <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
              <p className="text-[11.5px] font-semibold text-[#0d1a2d]">光影預設（即時 CSS 濾鏡）</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {LIGHT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setLightPreset(preset.id)}
                    aria-pressed={lightPreset === preset.id}
                    className={`h-8 rounded-md border text-[11.5px] font-medium ${
                      lightPreset === preset.id
                        ? 'border-teal-500 bg-teal-50 text-teal-700'
                        : 'border-[rgba(13,26,45,0.12)] bg-white text-[#0d1a2d]/70 hover:border-teal-200'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[10.5px] text-muted-foreground">
                預覽用 CSS 濾鏡，不是逐格渲染；要把效果寫進檔案得接影片渲染服務。
              </p>
            </section>
          ) : null}

          {localOnly && tool.id === 'project-editor' && media.video ? (
            <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
              <div className="flex items-center justify-between">
                <p className="text-[11.5px] font-semibold text-[#0d1a2d]">片段序列</p>
                <button
                  type="button"
                  onClick={() => setClips((current) => [...current, `片段 ${current.length + 1} · ${media.video?.slot.name ?? ''}`])}
                  className="h-7 rounded border border-teal-200 bg-teal-50 px-2 text-[11px] font-semibold text-teal-700 hover:bg-teal-100"
                >
                  新增片段
                </button>
              </div>
              {clips.length === 0 ? (
                <p className="mt-2 text-[11px] text-muted-foreground">還沒排片段。新增後會列在下面，可複製成剪輯清單交給剪輯同事。</p>
              ) : (
                <ol className="mt-2 space-y-1">
                  {clips.map((clip, index) => (
                    <li key={`${clip}-${index}`} className="flex items-center justify-between rounded border border-[rgba(13,26,45,0.08)] px-2 py-1 text-[11.5px]">
                      <span className="truncate text-[#0d1a2d]">{index + 1}. {clip}</span>
                      <button
                        type="button"
                        onClick={() => setClips((current) => current.filter((_, position) => position !== index))}
                        className="text-[10.5px] text-rose-600 hover:underline"
                      >
                        移除
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              {clips.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(clips.map((clip, index) => `${index + 1}. ${clip}`).join('\n'));
                    toast.success('已複製剪輯清單');
                  }}
                  className="mt-2 h-7 w-full rounded border border-border text-[11px] font-medium text-[#0d1a2d]/80 hover:bg-[#f4f8fb]"
                >
                  複製剪輯清單
                </button>
              ) : null}
            </section>
          ) : null}

          {/* 模型能力說明 */}
          <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-3 py-2 shadow-card">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1 font-semibold text-[#0d1a2d]">
                <Target size={12} />
                這個工具支援
              </span>
              {(['magnific', 'gemini', 'grok'] as VideoProvider[]).map((item) => {
                const supported = providerSupports(item, tool.kind);
                const configured = configuredMap[item] ?? false;
                return (
                  <span
                    key={item}
                    className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 ${
                      supported
                        ? configured
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-amber-200 bg-amber-50 text-amber-800'
                        : 'border-[rgba(13,26,45,0.1)] bg-[#f7fafc] text-[#a7b8c6]'
                    }`}
                  >
                    {VIDEO_PROVIDER_LABEL[item]}
                    {supported ? (configured ? ' · 可用' : ' · 未設定金鑰') : ' · 不支援'}
                  </span>
                );
              })}
            </div>
          </section>

          {history.length > 0 ? (
            <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-[12.5px] font-bold text-[#0d1a2d]">
                  <Sparkles size={13} className="text-teal-600" />
                  本次生成的影片
                </h3>
                <span className="text-[10.5px] text-muted-foreground">只留在這次開啟，重新整理就清空</span>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {history.map((entry) => (
                  <div key={entry.id} className="w-[200px] shrink-0 overflow-hidden rounded-md border border-border bg-[#fbfdff]">
                    <div className="h-[104px] w-full bg-black">
                      <video src={entry.videoUrl} muted playsInline className="h-full w-full object-cover" />
                    </div>
                    <div className="space-y-1 border-t border-[rgba(13,26,45,0.06)] p-2">
                      <p className="truncate text-[11px] font-semibold text-[#0d1a2d]">
                        {VIDEO_STUDIO_TOOL_BY_ID[entry.toolId]?.zhName ?? entry.toolId}
                      </p>
                      <p className="truncate text-[10.5px] text-muted-foreground" title={entry.prompt}>
                        {VIDEO_PROVIDER_LABEL[entry.provider]} · {entry.prompt || '（無提示詞）'}
                      </p>
                      <a
                        href={entry.videoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 flex h-6 items-center justify-center gap-1 rounded bg-teal-50 text-[10.5px] font-semibold text-teal-700 hover:bg-teal-100"
                      >
                        <Play size={10} />
                        開啟
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <VideoStudioControls
          tool={tool}
          params={params}
          onParams={patchParams}
          prompt={prompt}
          onPromptChange={setPrompt}
          cinematic={cinematic}
          onCinematic={(patch) => setCinematic((current) => ({ ...current, ...patch }))}
          provider={provider}
          onProvider={setProvider}
          providers={service.providers}
          media={mediaSlots}
          onPick={(kind) => void handlePick(kind)}
          onClear={clearMedia}
          busy={busy || pending}
          uploading={uploading}
          canSubmit={canSubmit && !submitBlocked}
          onSubmit={() => void submit()}
          error={error}
          disabledReason={disabledReason}
        />
      </div>

      {(['image', 'video', 'audio'] as const).map((kind) => (
        <input
          key={kind}
          ref={(element) => {
            fileInputs.current[kind] = element;
          }}
          type="file"
          accept={MEDIA_SLOT_META[kind].accept}
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void handleFile(kind, file);
            event.target.value = '';
          }}
        />
      ))}
    </div>
  );
}
