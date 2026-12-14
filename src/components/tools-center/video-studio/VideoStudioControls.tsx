import { AlertTriangle, CheckCircle2, Film, Image as ImageIcon, Music4, Sparkles, UploadCloud, X } from 'lucide-react';
import type { VideoParams, VideoProvider, VideoToolDef } from '@/lib/videoStudio';
import { VIDEO_PROVIDER_LABEL, VIDEO_PROVIDERS, providerSupports } from '@/lib/videoStudio';
import type { ProviderState } from '@/lib/videoStudioApi';

export interface MediaSlot {
  kind: 'image' | 'video' | 'audio';
  name: string;
  size: number;
  previewUrl: string | null;
}

// 跟 AI 圖片精修台（最新加入的圖片生成工具）同一套表單語彙
const LABEL_CLASS = 'text-[12.5px] font-medium text-[#0d1a2d]';
const SELECT_CLASS =
  'mt-1 h-8 w-full rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2 text-[12px] text-[#0d1a2d] outline-none focus:border-teal-400';

const INTENSITY_LABEL: Record<string, string> = {
  'text-to-video': '動態幅度',
  'image-to-video': '動態幅度',
  'video-upscale': '細節重建 / 銳利度',
  'video-edit': '重繪自由度',
  'lip-sync': '（此工具不用）',
};

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

export interface VideoStudioControlsProps {
  tool: VideoToolDef;
  params: VideoParams;
  onParams: (patch: Partial<VideoParams>) => void;
  prompt: string;
  onPromptChange: (value: string) => void;
  /** 只有電影感鏡頭會用到：鏡頭與色調會併入提示詞。 */
  cinematic: { lens: string; lut: string };
  onCinematic: (patch: Partial<{ lens: string; lut: string }>) => void;
  provider: VideoProvider;
  onProvider: (provider: VideoProvider) => void;
  providers: ProviderState[];
  media: Partial<Record<'image' | 'video' | 'audio', MediaSlot>>;
  onPick: (kind: 'image' | 'video' | 'audio') => void;
  onClear: (kind: 'image' | 'video' | 'audio') => void;
  busy: boolean;
  uploading: boolean;
  canSubmit: boolean;
  onSubmit: () => void;
  error: { code: string; message: string } | null;
  disabledReason: string | null;
}

export const MEDIA_SLOT_META: Record<'image' | 'video' | 'audio', { label: string; hint: string; accept: string; icon: typeof ImageIcon }> = {
  image: { label: '參考圖', hint: 'PNG / JPG / WebP，≤ 12MB', accept: 'image/png,image/jpeg,image/webp', icon: ImageIcon },
  video: { label: '影片', hint: 'MP4 / MOV / WebM，≤ 200MB', accept: 'video/mp4,video/quicktime,video/webm', icon: Film },
  audio: { label: '音檔', hint: 'MP3 / WAV / M4A，≤ 60MB', accept: 'audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/aac', icon: Music4 },
};

export function VideoStudioControls(props: VideoStudioControlsProps) {
  const { tool, params, onParams, provider, providers } = props;

  const needsPrompt = tool.requires.includes('prompt');
  const mediaKinds = tool.requires.filter((item): item is 'image' | 'video' | 'audio' => item !== 'prompt');
  const localOnly = tool.kind === 'local-only';

  return (
    <aside className="flex flex-col gap-3 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3.5 shadow-card">
      {/* 模型選擇：選的是「先試哪家」，失敗才往下跳 */}
      <div>
        <span className={LABEL_CLASS}>模型</span>
        <div
          className="mt-1 grid gap-1 rounded-md bg-[#f4f8fb] p-0.5"
          style={{ gridTemplateColumns: `repeat(${VIDEO_PROVIDERS.length}, minmax(0, 1fr))` }}
        >
          {VIDEO_PROVIDERS.map((item) => {
            const state = providers.find((entry) => entry.id === item);
            // 服務狀態還沒拿到時不要謊報「未設定」，用灰點表示未知
            const configured: boolean | undefined = state?.configured;
            const active = item === provider;
            const supported = providerSupports(item, tool.kind);
            return (
              <button
                key={item}
                type="button"
                onClick={() => {
                  if (supported) props.onProvider(item);
                }}
                disabled={!supported}
                aria-pressed={active}
                aria-disabled={!supported}
                title={
                  !supported
                    ? `${VIDEO_PROVIDER_LABEL[item]} 沒有支援「${tool.zhName}」`
                    : configured === undefined
                    ? `${VIDEO_PROVIDER_LABEL[item]} 狀態確認中`
                    : configured
                      ? `${VIDEO_PROVIDER_LABEL[item]} 已設定金鑰`
                      : `${VIDEO_PROVIDER_LABEL[item]} 未設定金鑰，會被跳過`
                }
                className={`flex h-7 items-center justify-center gap-1.5 rounded text-[11.5px] font-medium transition-colors ${
                  supported ? '' : 'cursor-not-allowed opacity-40'
                } ${
                  active ? 'bg-white font-semibold text-teal-700 shadow-card' : 'text-[#0d1a2d]/70 hover:text-[#0d1a2d]'
                }`}
              >
                <span
                  aria-hidden
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${!supported ? 'bg-slate-300' :
                    configured === undefined ? 'bg-slate-300' : configured ? 'bg-emerald-500' : 'bg-amber-400'
                  }`}
                />
                <span>{VIDEO_PROVIDER_LABEL[item]}</span>
              </button>
            );
          })}
        </div>
        <span className="mt-1 block text-[11px] font-normal leading-relaxed text-muted-foreground">
          綠點＝已設定金鑰、琥珀＝未設定；灰掉的家不支援這個工具。預設先試 Magnific，欠費或未設定才往後降級
        </span>
      </div>

      {needsPrompt ? (
        <label className="block">
          <span className={LABEL_CLASS}>{tool.kind === 'video-edit' ? '修改指令' : '提示詞'}</span>
          <textarea
            value={props.prompt}
            onChange={(event) => props.onPromptChange(event.target.value)}
            rows={4}
            maxLength={2000}
            placeholder={
              tool.kind === 'video-edit'
                ? '例如：保持主角動作不變，把背景改成落日海邊，光線柔和'
                : '描述主體、動作、鏡頭、光線與氛圍。寫得越具體越好。'
            }
            className="mt-1 w-full resize-none rounded-md border border-[rgba(13,26,45,0.12)] bg-white p-2 text-[12px] leading-relaxed text-[#0d1a2d] outline-none focus:border-teal-400"
          />
          <span className="mt-0.5 block text-right text-[10px] text-muted-foreground">{props.prompt.length}/2000</span>
        </label>
      ) : null}

      {tool.id === 'cinematic-video' ? (
        <div className="grid gap-2">
          <label className="block">
            <span className={LABEL_CLASS}>電影鏡頭</span>
            <select
              value={props.cinematic.lens}
              onChange={(event) => props.onCinematic({ lens: event.target.value })}
              className={SELECT_CLASS}
            >
              <option>Anamorphic 35mm 變形寬銀幕</option>
              <option>50mm f/1.2 淺景深定焦</option>
              <option>Drone Aerial 空拍大景</option>
              <option>100mm Macro 極致微距</option>
            </select>
          </label>
          <label className="block">
            <span className={LABEL_CLASS}>色調風格</span>
            <select
              value={props.cinematic.lut}
              onChange={(event) => props.onCinematic({ lut: event.target.value })}
              className={SELECT_CLASS}
            >
              <option>Teal &amp; Orange 好萊塢青橙</option>
              <option>Kodak 2383 膠片質感</option>
              <option>Cyberpunk Neon 賽博霓虹</option>
              <option>Noir B&amp;W 黑白電影</option>
            </select>
          </label>
        </div>
      ) : null}

      {mediaKinds.map((kind) => {
        const slot = props.media[kind];
        const meta = MEDIA_SLOT_META[kind];
        const Icon = meta.icon;
        return (
          <div key={kind}>
            <span className={LABEL_CLASS}>{meta.label}</span>
            {slot ? (
              <div className="mt-1 flex items-center gap-2 rounded-md border border-teal-200 bg-teal-50/60 px-2 py-1.5">
                <Icon size={13} className="shrink-0 text-teal-600" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11.5px] font-medium text-[#0d1a2d]">{slot.name}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {formatSize(slot.size)}
                    {props.uploading ? ' · 上傳中…' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => props.onClear(kind)}
                  className="shrink-0 rounded p-1 text-[#0d1a2d]/50 hover:bg-white hover:text-rose-600"
                  aria-label={`移除${meta.label}`}
                >
                  <X size={13} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => props.onPick(kind)}
                className="mt-1 flex w-full items-center gap-2 rounded-md border border-dashed border-[rgba(13,26,45,0.2)] bg-[#fbfdff] px-2 py-2.5 text-left transition-colors hover:border-teal-300 hover:bg-teal-50/50"
              >
                <UploadCloud size={14} className="shrink-0 text-[#4f6a7e]" />
                <span className="min-w-0">
                  <span className="block text-[11.5px] font-medium text-[#0d1a2d]">上傳{meta.label}</span>
                  <span className="block text-[10px] text-muted-foreground">{meta.hint}</span>
                </span>
              </button>
            )}
          </div>
        );
      })}

      {tool.kind === 'video-upscale' ? (
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className={LABEL_CLASS}>放大到</span>
            <select
              value={params.upscaleResolution}
              onChange={(event) => onParams({ upscaleResolution: event.target.value as VideoParams['upscaleResolution'] })}
              className={SELECT_CLASS}
            >
              <option value="720p">720p HD</option>
              <option value="1k">1K</option>
              <option value="2k">2K</option>
              <option value="4k">4K</option>
            </select>
          </label>
          <label className="flex flex-col justify-end">
            <span className={LABEL_CLASS}>補幀</span>
            <button
              type="button"
              onClick={() => onParams({ fpsBoost: !params.fpsBoost })}
              aria-pressed={params.fpsBoost}
              className={`mt-1 h-8 rounded-md border text-[11.5px] font-medium ${
                params.fpsBoost ? 'border-teal-500 bg-teal-50 text-teal-700' : 'border-[rgba(13,26,45,0.12)] bg-white text-[#0d1a2d]/70'
              }`}
            >
              {params.fpsBoost ? '已開啟 60fps' : '維持原幀率'}
            </button>
          </label>
        </div>
      ) : null}

      {tool.kind !== 'lip-sync' && tool.kind !== 'local-only' ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className={LABEL_CLASS}>畫面比例</span>
              <select
                value={params.aspectRatio}
                onChange={(event) => onParams({ aspectRatio: event.target.value as VideoParams['aspectRatio'] })}
                className={SELECT_CLASS}
              >
                <option value="16:9">16:9 橫式</option>
                <option value="9:16">9:16 直式</option>
                <option value="1:1">1:1 方形</option>
              </select>
            </label>
            <label className="block">
              <span className={LABEL_CLASS}>時長</span>
              <select
                value={params.duration}
                onChange={(event) => onParams({ duration: Number(event.target.value) as VideoParams['duration'] })}
                className={SELECT_CLASS}
              >
                {[3, 4, 5, 6, 8, 10].map((value) => (
                  <option key={value} value={value}>
                    {value} 秒
                  </option>
                ))}
              </select>
            </label>
          </div>

          {tool.kind === 'text-to-video' || tool.kind === 'image-to-video' ? (
            <label className="block">
              <span className={LABEL_CLASS}>解析度</span>
              <select
                value={params.resolution}
                onChange={(event) => onParams({ resolution: event.target.value as VideoParams['resolution'] })}
                className={SELECT_CLASS}
              >
                <option value="720p">720p（快、便宜）</option>
                <option value="1080p">1080p</option>
                <option value="1440p">1440p（僅 Magnific）</option>
                <option value="4k">4K（僅 Magnific）</option>
              </select>
              {provider === 'magnific' ? (
                <span className="mt-1 block text-[10.5px] font-normal leading-relaxed text-muted-foreground">
                  Magnific 的 Kling 標準版固定品質，這個選項不生效
                </span>
              ) : null}
            </label>
          ) : null}

          <label className="block">
            <span className="flex items-center justify-between">
              <span className={LABEL_CLASS}>{INTENSITY_LABEL[tool.kind] ?? '強度'}</span>
              <span className="text-[10.5px] font-mono text-teal-700">{params.intensity}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={params.intensity}
              onChange={(event) => onParams({ intensity: Number(event.target.value) })}
              className="mt-1.5 w-full cursor-pointer accent-teal-600"
            />
          </label>
        </>
      ) : null}

      <p className="rounded-md bg-[#f4f8fb] px-2 py-1.5 text-[10.5px] leading-relaxed text-[#4f6a7e]">{tool.note}</p>

      {props.error ? (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2 text-[11.5px] leading-relaxed text-rose-900">
          <p className="flex items-start gap-1.5 font-semibold">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" />
            {props.error.message}
          </p>
          <p className="mt-1 pl-[19px] text-[10.5px] text-rose-700/80">錯誤代碼：{props.error.code}</p>
        </div>
      ) : null}

      {props.disabledReason ? (
        <p className="flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] leading-relaxed text-amber-900">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          {props.disabledReason}
        </p>
      ) : null}

      <button
        type="button"
        onClick={props.onSubmit}
        disabled={!props.canSubmit || props.busy}
        className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-md text-[12.5px] font-semibold transition-colors ${
          localOnly
            ? 'border border-teal-200 bg-teal-50 text-teal-700 hover:bg-teal-100'
            : 'bg-[#0d1a2d] text-white hover:bg-[#16233a] disabled:bg-[#0d1a2d]/40'
        } disabled:cursor-not-allowed`}
      >
        {localOnly ? <CheckCircle2 size={14} /> : <Sparkles size={14} />}
        {props.busy ? '處理中…' : tool.action}
      </button>
    </aside>
  );
}
