import type { ReactNode } from 'react';
import { AlertTriangle, ImagePlus, Loader2, Sparkles, X } from 'lucide-react';

import {
  CHROMA_KEY_HEX,
  IMAGE_PROVIDERS,
  IMAGE_PROVIDER_LABEL,
  IMAGE_STUDIO_MODE_META,
  providerSupportsMode,
  type ImageProvider,
  type ImageStudioMode,
  type ImageStudioParams,
  type StudioRatio,
  type StudioResolution,
} from '@/lib/imageStudio';

const SELECT_CLASS =
  'mt-1 h-8 w-full rounded-md border border-input bg-transparent px-2 text-[12.5px]';

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-[12.5px] font-medium text-[#0d1a2d]">
      {label}
      {children}
      {hint ? <span className="mt-1 block text-[11px] font-normal leading-relaxed text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function RangeField({
  label,
  value,
  min,
  max,
  step = 1,
  suffix = '%',
  onChange,
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (value: number) => void;
  hint?: string;
}) {
  return (
    <label className="block text-[12.5px] font-medium text-[#0d1a2d]">
      <span className="flex items-center justify-between">
        <span>{label}</span>
        <span className="text-[11.5px] font-semibold tabular-nums text-teal-700">
          {value}
          {suffix}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-1.5 w-full cursor-pointer accent-teal-600"
      />
      {hint ? <span className="mt-0.5 block text-[11px] font-normal leading-relaxed text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function Segmented<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="mt-1 grid gap-1 rounded-md bg-[#f4f8fb] p-0.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`h-7 rounded text-[11.5px] font-medium transition-colors ${
              active ? 'bg-white font-semibold text-teal-700 shadow-card' : 'text-[#0d1a2d]/70 hover:text-[#0d1a2d]'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function CheckLine({
  label,
  checked,
  onChange,
  tone = 'default',
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  tone?: 'default' | 'brand';
}) {
  return (
    <label
      className={`flex cursor-pointer items-center justify-between rounded-md border px-2.5 py-1.5 text-[12px] ${
        tone === 'brand' ? 'border-teal-200 bg-teal-50/60 font-semibold text-teal-800' : 'border-border bg-[#fbfdff] text-[#0d1a2d]/85'
      }`}
    >
      <span>{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-3.5 w-3.5 rounded accent-teal-600"
      />
    </label>
  );
}

export interface StudioControlsProps {
  mode: ImageStudioMode;
  params: ImageStudioParams;
  onParams: (patch: Partial<ImageStudioParams>) => void;
  prompt: string;
  onPromptChange: (value: string) => void;
  referenceName: string | null;
  onPickReference: () => void;
  onClearReference: () => void;
  targetSize: string;
  busy: boolean;
  canGenerate: boolean;
  onGenerate: () => void;
  error: { code: string; message: string } | null;
  /** 伺服器上哪幾家有金鑰。 */
  configured: Partial<Record<ImageProvider, boolean>>;
  /** 這次實際會依序嘗試哪幾家（給人看的字串）。 */
  chainLabel: string;
  /** 有沒有附品牌參考圖：Magnific 的風格轉換需要它。 */
  hasReference: boolean;
}

export function StudioControls({
  mode,
  params,
  onParams,
  prompt,
  onPromptChange,
  referenceName,
  onPickReference,
  onClearReference,
  targetSize,
  busy,
  canGenerate,
  onGenerate,
  error,
  configured,
  chainLabel,
  hasReference,
}: StudioControlsProps) {
  const meta = IMAGE_STUDIO_MODE_META[mode];

  return (
    <aside className="flex max-h-[calc(100vh-140px)] flex-col overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
      <div className="border-b border-[rgba(13,26,45,0.06)] px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[14px] font-bold text-[#0d1a2d]">{meta.title}</h2>
          <span className="shrink-0 rounded border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700">
            {meta.badge}
          </span>
        </div>
        <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">{meta.description}</p>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3">
        <Field label="模型">
          <div className="mt-1 grid grid-cols-4 gap-1 rounded-md bg-[#f4f8fb] p-0.5">
            <button
              type="button"
              aria-pressed={params.provider === 'auto'}
              onClick={() => onParams({ provider: 'auto' })}
              className={`h-7 rounded text-[11.5px] font-medium transition-colors ${
                params.provider === 'auto'
                  ? 'bg-white font-semibold text-teal-700 shadow-card'
                  : 'text-[#0d1a2d]/70 hover:text-[#0d1a2d]'
              }`}
            >
              自動
            </button>
            {IMAGE_PROVIDERS.map((provider) => {
              const supported = providerSupportsMode(provider, mode, params, hasReference);
              const ready = configured[provider] === true;
              const disabled = !supported || !ready;
              const active = params.provider === provider;
              return (
                <button
                  key={provider}
                  type="button"
                  aria-pressed={active}
                  disabled={disabled}
                  title={
                    !supported
                      ? `${IMAGE_PROVIDER_LABEL[provider]} 沒有這個模式的端點，會自動用下一家`
                      : !ready
                        ? `${IMAGE_PROVIDER_LABEL[provider]} 未設定金鑰`
                        : undefined
                  }
                  onClick={() => onParams({ provider })}
                  className={`h-7 rounded text-[11.5px] font-medium transition-colors ${
                    active
                      ? 'bg-white font-semibold text-teal-700 shadow-card'
                      : disabled
                        ? 'cursor-not-allowed text-[#0d1a2d]/30'
                        : 'text-[#0d1a2d]/70 hover:text-[#0d1a2d]'
                  }`}
                >
                  {IMAGE_PROVIDER_LABEL[provider]}
                </button>
              );
            })}
          </div>
          <span className="mt-1 block text-[11px] font-normal leading-relaxed text-muted-foreground">
            {chainLabel}
          </span>
        </Field>

        {mode === 'remove-bg' ? (
          <>
            <Field label="背景處理方式">
              <Segmented
                value={params.bgOption}
                onChange={(value) => onParams({ bgOption: value })}
                options={[
                  { value: 'transparent', label: '透明底' },
                  { value: 'solid', label: '純色底' },
                  { value: 'scene', label: 'AI 新場景' },
                ]}
              />
            </Field>
            {params.bgOption === 'solid' ? (
              <Field label="背景顏色">
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="color"
                    value={params.bgColor}
                    onChange={(event) => onParams({ bgColor: event.target.value })}
                    className="h-8 w-12 cursor-pointer rounded border border-border bg-transparent"
                    aria-label="背景顏色"
                  />
                  <span className="font-mono text-[12px] text-muted-foreground">{params.bgColor}</span>
                </div>
              </Field>
            ) : null}
            {params.bgOption === 'transparent' ? (
              <p className="rounded-md border border-teal-200 bg-teal-50/70 px-2.5 py-2 text-[11px] leading-relaxed text-teal-900">
                透明底的做法是請 Gemini 把主體放在綠幕（{CHROMA_KEY_HEX}）上，下載前在本機把綠幕 key 成 alpha。
                主體邊緣有半透明或綠色物件時效果會變差，可以改用「純色底」。
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <CheckLine label="保留自然陰影" checked={params.keepShadow} onChange={(value) => onParams({ keepShadow: value })} />
              <CheckLine label="邊緣精修" checked={params.refineEdge} onChange={(value) => onParams({ refineEdge: value })} />
            </div>
          </>
        ) : null}

        {mode === 'edit' ? (
          <>
            <p className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] leading-relaxed text-amber-900">
              先在上方打開「塗抹模式」，把要改的區域塗出來，再寫指令。沒塗到的地方會要求模型保持原樣。
            </p>
            <RangeField
              label="重繪強度"
              value={params.denoiseStrength}
              min={10}
              max={100}
              onChange={(value) => onParams({ denoiseStrength: value })}
              hint="越高改變越大；只換細節時別開太高。"
            />
          </>
        ) : null}

        {mode === 'upscale' ? (
          <>
            <Field label="放大取向">
              <Segmented
                value={params.upscaleType}
                onChange={(value) => onParams({ upscaleType: value })}
                options={[
                  { value: 'creative', label: 'Creative 補細節' },
                  { value: 'precision', label: 'Precision 忠實' },
                ]}
              />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="放大倍率">
                <Segmented
                  value={params.scale}
                  onChange={(value) => onParams({ scale: value })}
                  options={[
                    { value: 2, label: '2×' },
                    { value: 4, label: '4×' },
                    { value: 8, label: '8×' },
                  ]}
                />
              </Field>
              <Field label="優化類型">
                <select
                  value={params.optimize}
                  onChange={(event) => onParams({ optimize: event.target.value })}
                  className={SELECT_CLASS}
                >
                  <option value="standard">標準商業</option>
                  <option value="portraits">人像寫真</option>
                  <option value="food">美食產品</option>
                  <option value="art">插畫設計</option>
                  <option value="film">電影攝影</option>
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <RangeField label="創意度" value={params.creativity} min={-10} max={10} suffix="" onChange={(value) => onParams({ creativity: value })} />
              <RangeField label="HDR" value={params.hdr} min={-10} max={10} suffix="" onChange={(value) => onParams({ hdr: value })} />
              <RangeField label="相似度" value={params.resemblance} min={-10} max={10} suffix="" onChange={(value) => onParams({ resemblance: value })} />
              <RangeField label="微紋理" value={params.fractality} min={-10} max={10} suffix="" onChange={(value) => onParams({ fractality: value })} />
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Gemini 回圖約 1K，之後會在本機補到 {targetSize}，所以倍率越高檔案越大、等待越久。
            </p>
          </>
        ) : null}

        {mode === 'relight' ? (
          <>
            <Field label="光源預設">
              <Segmented
                value={params.relightPreset}
                onChange={(value) => onParams({ relightPreset: value })}
                options={[
                  { value: 'warm-window', label: '暖窗光' },
                  { value: 'studio-cool', label: '冷棚光' },
                ]}
              />
              <Segmented
                value={params.relightPreset}
                onChange={(value) => onParams({ relightPreset: value })}
                options={[
                  { value: 'golden-sunset', label: '黃金日落' },
                  { value: 'dramatic-neon', label: '霓虹側逆光' },
                ]}
              />
            </Field>
            <RangeField label="打光強度" value={params.lightStrength} min={10} max={100} onChange={(value) => onParams({ lightStrength: value })} />
            <RangeField
              label="與原光合成的比例"
              value={params.lightInterpolate}
              min={0}
              max={100}
              onChange={(value) => onParams({ lightInterpolate: value })}
              hint="越高越接近原本的光，看起來更自然。"
            />
            <Field label="光影風格">
              <select
                value={params.lightStyle}
                onChange={(event) => onParams({ lightStyle: event.target.value as ImageStudioParams['lightStyle'] })}
                className={SELECT_CLASS}
              >
                <option value="standard">標準</option>
                <option value="darker">深邃寫實</option>
                <option value="clean">潔淨透亮</option>
                <option value="brighter">明亮廣告感</option>
              </select>
            </Field>
          </>
        ) : null}

        {mode === 'style' ? (
          <>
            <Field label="風格預設">
              <Segmented
                value={params.stylePreset}
                onChange={(value) => onParams({ stylePreset: value })}
                options={[
                  { value: 'hk-film', label: '港式電影' },
                  { value: 'jp-fresh', label: '日系清新' },
                ]}
              />
              <Segmented
                value={params.stylePreset}
                onChange={(value) => onParams({ stylePreset: value })}
                options={[
                  { value: 'luxury', label: '奢華廣告' },
                  { value: 'minimal', label: '極簡電商' },
                ]}
              />
            </Field>
            <Field label="品牌風格參考圖（選填）" hint="上傳後就用這張的色調與質感，忽略上面的預設。">
              {referenceName ? (
                <div className="mt-1 flex items-center justify-between gap-2 rounded-md border border-teal-200 bg-teal-50/70 px-2.5 py-1.5 text-[11.5px] text-teal-900">
                  <span className="truncate">{referenceName}</span>
                  <button type="button" onClick={onClearReference} className="shrink-0 text-teal-700 hover:text-teal-900" aria-label="移除參考圖">
                    <X size={13} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onPickReference}
                  className="mt-1 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-border text-[12px] text-muted-foreground hover:border-teal-300 hover:text-teal-700"
                >
                  <ImagePlus size={13} />
                  上傳參考圖
                </button>
              )}
            </Field>
            <RangeField label="風格強度" value={params.styleStrength} min={10} max={100} onChange={(value) => onParams({ styleStrength: value })} />
            <RangeField label="原圖結構保留" value={params.structureStrength} min={10} max={100} onChange={(value) => onParams({ structureStrength: value })} />
          </>
        ) : null}

        {mode === 'skin' ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <CheckLine label="轉香港人面孔" checked={params.hkFace} onChange={(value) => onParams({ hkFace: value })} tone="brand" />
              <CheckLine label="自然膠片微粒" checked={params.skinGrain} onChange={(value) => onParams({ skinGrain: value })} />
            </div>
            <RangeField label="膚質還原" value={params.skinRealism} min={0} max={100} onChange={(value) => onParams({ skinRealism: value })} hint="越高越保留毛孔與膚色變化，不會塑膠臉。" />
            <RangeField label="眼神與髮絲銳化" value={params.skinSharpen} min={0} max={100} onChange={(value) => onParams({ skinSharpen: value })} />
            <RangeField label="五官忠實度" value={params.skinFaithfulness} min={0} max={100} onChange={(value) => onParams({ skinFaithfulness: value })} />
          </>
        ) : null}

        {mode === 'compose' ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <CheckLine label="左右翻轉" checked={params.flip} onChange={(value) => onParams({ flip: value })} />
              <CheckLine label="保護文字正向" checked={params.textSafe} onChange={(value) => onParams({ textSafe: value })} tone="brand" />
            </div>
            <Field label="擴圖方向">
              <Segmented
                value={params.outpaint}
                onChange={(value) => onParams({ outpaint: value })}
                options={[
                  { value: 'none', label: '不擴' },
                  { value: 'right', label: '向右' },
                  { value: 'left', label: '向左' },
                ]}
              />
              <Segmented
                value={params.outpaint}
                onChange={(value) => onParams({ outpaint: value })}
                options={[
                  { value: 'vertical', label: '上下（9:16）' },
                  { value: 'all', label: '四周' },
                ]}
              />
            </Field>
          </>
        ) : null}

        <div className="border-t border-[rgba(13,26,45,0.06)] pt-3">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-medium text-[#0d1a2d]">指令（可留空）</span>
            <button type="button" onClick={() => onPromptChange('')} className="text-[11px] text-muted-foreground hover:text-[#0d1a2d]">
              清空
            </button>
          </div>
          <textarea
            value={prompt}
            onChange={(event) => onPromptChange(event.target.value)}
            placeholder={meta.promptPlaceholder}
            rows={2}
            className="mt-1 w-full resize-y rounded-md border border-input bg-[#fbfdff] px-2.5 py-2 text-[12.5px] leading-relaxed"
          />
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {meta.chips.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => onPromptChange(prompt ? `${prompt}，${chip}` : chip)}
                className="rounded-full border border-border bg-white px-2 py-0.5 text-[11px] text-[#0d1a2d]/75 hover:border-teal-200 hover:bg-teal-50 hover:text-teal-800"
              >
                + {chip}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 border-t border-[rgba(13,26,45,0.06)] pt-3">
          <Field label="輸出比例">
            <select
              value={params.ratio}
              onChange={(event) => onParams({ ratio: event.target.value as StudioRatio })}
              className={SELECT_CLASS}
            >
              <option value="auto">Auto（跟隨原圖）</option>
              <option value="3:2">3:2 網站配圖</option>
              <option value="16:9">16:9 橫幅</option>
              <option value="2:3">2:3 直式海報</option>
              <option value="1:1">1:1 IG 貼文</option>
              <option value="9:16">9:16 Story</option>
            </select>
          </Field>
          <Field label="輸出解析度">
            <Segmented
              value={params.resolution}
              onChange={(value) => onParams({ resolution: value })}
              options={[
                { value: '1k' as StudioResolution, label: '1K' },
                { value: '2k' as StudioResolution, label: '2K' },
                { value: '4k' as StudioResolution, label: '4K' },
              ]}
            />
          </Field>
        </div>
        <p className="-mt-2 text-[11px] text-muted-foreground">目標輸出：{targetSize} px</p>

        {error ? (
          <p className="flex items-start gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2 text-[11.5px] leading-relaxed text-rose-800">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" />
            {error.message}
          </p>
        ) : null}
      </div>

      <div className="border-t border-[rgba(13,26,45,0.06)] bg-[#fbfdff] px-4 py-3">
        <button
          type="button"
          onClick={onGenerate}
          disabled={busy || !canGenerate}
          className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-md bg-teal-600 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          {busy ? 'Gemini 生成中…' : '開始生成精修圖'}
        </button>
        <p className="mt-1.5 text-center text-[10.5px] text-muted-foreground">每次生成都會呼叫 Gemini，計費一次</p>
      </div>
    </aside>
  );
}
