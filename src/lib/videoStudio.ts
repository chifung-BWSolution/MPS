/**
 * 工具中心 · AI 影片工坊的共用領域模型。
 *
 * 這個檔不碰 Deno、不碰 DOM、也不碰瀏覽器專屬 API，所以同時被三邊使用：
 *   - 前端工具頁（`VideoStudioTool`）：工具定義、參數正規化、錯誤文案
 *   - Edge Function（`video-studio`）：請求清洗、provider 鏈、請求體組裝
 *   - Node 契約測試（`scripts/run-video-studio-test.ts`）
 *
 * 設計約束：
 *   1. 預設 provider 永遠是 Magnific（Freepik 母公司的同名 API）；欠費／未設定才降級，
 *      順序固定 magnific → gemini → grok，不因使用者選了其他家而打亂後面的順序。
 *   2. 只降級「這家不能付／不能用」的情況（401/402/403/429、金鑰缺失）。逾時、5xx、
 *      參數錯誤照實回報，避免把真實故障藏起來。
 *   3. 不支援某工具的家直接不進鏈，不做「假生成」。
 */

export const VIDEO_PROVIDERS = ['magnific', 'gemini', 'grok'] as const;
export type VideoProvider = (typeof VIDEO_PROVIDERS)[number];

export const VIDEO_PROVIDER_LABEL: Record<VideoProvider, string> = {
  magnific: 'Magnific',
  gemini: 'Gemini',
  grok: 'Grok',
};

/** 工具真正需要的模型能力。`local-only` 表示這部機器上做不完，不會送模型。 */
export type VideoToolKind =
  | 'text-to-video'
  | 'image-to-video'
  | 'lip-sync'
  | 'video-upscale'
  | 'video-edit'
  | 'local-only';

export type VideoToolInput = 'prompt' | 'image' | 'video' | 'audio';

export interface VideoToolDef {
  id: string;
  name: string;
  zhName: string;
  tag: string;
  /** 卡片與頁首共用的一句話；不寫「AI 全自動」這種沒兌現的承諾。 */
  description: string;
  kind: VideoToolKind;
  requires: readonly VideoToolInput[];
  /** 工具頁主動作的按鈕文字。 */
  action: string;
  /** 產出上限的補充說明，顯示在參數卡底部。 */
  note: string;
}

/**
 * 九個工具沿用 Magnific Video 的命名（demo 頁的工具 id 全部保留），
 * 這樣舊連結與文件對照不會斷。
 */
export const VIDEO_STUDIO_TOOLS: readonly VideoToolDef[] = [
  {
    id: 'video-generator',
    name: 'Video Generator',
    zhName: 'AI 文生影片',
    tag: 'AI 影片 · 文字生成',
    description: '輸入場景描述，由模型直接產出 6–10 秒短片；畫面比例與解析度可選。',
    kind: 'text-to-video',
    requires: ['prompt'],
    action: '生成影片',
    note: 'Magnific 走 Kling 3 標準版（固定品質、3–15 秒）；Gemini 走 Omni Flash；Grok 走 Grok Imagine Video。',
  },
  {
    id: 'cinematic-video',
    name: 'Cinematic Video',
    zhName: '電影感鏡頭',
    tag: 'AI 影片 · 運鏡質感',
    description: '把分鏡描述轉成電影感鏡頭：鏡頭語言、色調與光影寫進提示詞再生產。',
    kind: 'text-to-video',
    requires: ['prompt'],
    action: '生成電影感鏡頭',
    note: '鏡頭與 LUT 設定會被組成結構化提示詞，模型本身不保證遵守每一項。',
  },
  {
    id: 'illusion',
    name: 'Illusion',
    zhName: '參考圖生成影片',
    tag: 'AI 影片 · 圖生影片',
    description: '上傳一張主視覺或產品圖，讓模型用它當第一幀動起來。',
    kind: 'image-to-video',
    requires: ['image', 'prompt'],
    action: '生成影片',
    note: '上傳圖會先存進私有 bucket，再把 6 小時有效的簽名連結交給模型抓取。',
  },
  {
    id: 'lip-sync',
    name: 'Lip Sync',
    zhName: 'AI 口型同步',
    tag: 'AI 影片 · 聲畫同步',
    description: '上傳人像影片與配音音檔，換嘴型對上台詞；目前只有 Magnific 的 Latent Sync 支援。',
    kind: 'lip-sync',
    requires: ['video', 'audio'],
    action: '開始對嘴',
    note: '音檔建議 60 秒內；人像畫面正面清晰效果最好。',
  },
  {
    id: 'video-upscaler',
    name: 'Video Upscaler',
    zhName: '影片畫質增強',
    tag: 'AI 修復 · 超解析度',
    description: '把 480p／720p 素材升到 720p–4K，可補幀、加細節與底片顆粒。',
    kind: 'video-upscale',
    requires: ['video'],
    action: '開始放大',
    note: '目前只有 Magnific Video Upscaler；creativity 越高越會「補細節」，也越容易改到原內容。',
  },
  {
    id: 'clip-editor',
    name: 'Clip Editor',
    zhName: '單片段快剪',
    tag: '影片剪輯 · 基礎處理',
    description: '在瀏覽器預覽裁剪區間、速度與翻轉；匯出成品需要剪輯後端，還沒接。',
    kind: 'local-only',
    requires: ['video'],
    action: '預覽裁剪結果',
    note: '本機只能預覽與算區間，不會產生新檔案。匯出要走剪輯服務（ffmpeg／雲端剪輯），目前未接。',
  },
  {
    id: 'lights-color',
    name: 'Lights & Color',
    zhName: '光影與調色',
    tag: '後期調色 · 氛圍調整',
    description: '用即時濾鏡預覽重打光與調色方向；真實逐格渲染需要後端，還沒接。',
    kind: 'local-only',
    requires: ['video'],
    action: '套用即時預覽',
    note: '預覽是 CSS 濾鏡，不是模型輸出；要輸出成片得接影片渲染服務。',
  },
  {
    id: 'project-editor',
    name: 'Project Editor',
    zhName: '多片段專案剪輯',
    tag: '影片剪輯 · 多軌整合',
    description: '排出片段順序與轉場，整理出可交付的剪輯清單；自動輸出成片還沒接。',
    kind: 'local-only',
    requires: ['video'],
    action: '整理剪輯清單',
    note: '這一頁只產生「剪輯清單」（順序、轉場、配樂建議），不產生影片檔。',
  },
  {
    id: 'video-modifier',
    name: 'Video Modifier',
    zhName: 'AI 影片修改',
    tag: 'AI 影片 · 內容重繪',
    description: '用文字指令改現有影片裡的元素、背景或風格；Magnific 的 Happy Horse 影片編輯優先，失敗才試 Grok。',
    kind: 'video-edit',
    requires: ['video', 'prompt'],
    action: '開始修改',
    note: '輸出上限 15 秒；上傳後會轉成簽名連結給模型抓取，長片請先自行裁短。',
  },
] as const;

export const VIDEO_STUDIO_TOOL_BY_ID: Record<string, VideoToolDef> = Object.fromEntries(
  VIDEO_STUDIO_TOOLS.map((tool) => [tool.id, tool]),
);

export function isVideoStudioToolId(value: string | undefined | null): value is string {
  return Boolean(value) && Boolean(value && VIDEO_STUDIO_TOOL_BY_ID[value]);
}

/** 工具卡／側欄要用的分組，對齊 demo 頁的 GENERATE / EDIT。 */
export const VIDEO_STUDIO_GROUPS = [
  { id: 'generate', label: 'GENERATE 生成', toolIds: ['video-generator', 'cinematic-video', 'illusion', 'lip-sync'] },
  { id: 'edit', label: 'EDIT 編輯', toolIds: ['video-upscaler', 'video-modifier', 'clip-editor', 'lights-color', 'project-editor'] },
] as const;

/**
 * 能力矩陣：哪一家真的能跑哪一種工作。
 * 只列官方文件寫得出來的端點；沒把握的不列，避免前端顯示可用卻在後端 404。
 */
const PROVIDER_CAPABILITIES: Record<VideoProvider, readonly VideoToolKind[]> = {
  magnific: ['text-to-video', 'image-to-video', 'lip-sync', 'video-upscale', 'video-edit'],
  gemini: ['text-to-video', 'image-to-video'],
  grok: ['text-to-video', 'image-to-video', 'video-edit'],
};

export function providerSupports(provider: VideoProvider, kind: VideoToolKind): boolean {
  if (kind === 'local-only') return false;
  return PROVIDER_CAPABILITIES[provider].includes(kind);
}

/** 這個工具可以由哪幾家跑（順序固定 magnific → gemini → grok）。 */
export function providersForKind(kind: VideoToolKind, configured: Partial<Record<VideoProvider, boolean>>): VideoProvider[] {
  return VIDEO_PROVIDERS.filter((provider) => providerSupports(provider, kind) && configured[provider] !== false);
}

/**
 * 排鏈：使用者選的那家排第一（預設 magnific），其餘照固定順序補上。
 * 不支援這個工具或未設定金鑰的家直接跳過，鏈可能是空的。
 */
export function planProviderChain(input: {
  kind: VideoToolKind;
  preferred?: VideoProvider;
  configured: Partial<Record<VideoProvider, boolean>>;
}): VideoProvider[] {
  const preferred = input.preferred ?? 'magnific';
  return providersForKind(input.kind, input.configured).sort((a, b) => {
    if (a === b) return 0;
    if (a === preferred) return -1;
    if (b === preferred) return 1;
    return VIDEO_PROVIDERS.indexOf(a) - VIDEO_PROVIDERS.indexOf(b);
  });
}

/**
 * 降級判斷。只認「這家帳戶不能用」的訊號：
 *   401 金鑰無效／未設定、402 欠費、403 方案不含此模型、429 方案額度用完。
 * 回傳 null 表示不該降級，錯誤要照實回給使用者。
 */
export function fallbackReason(input: {
  status?: number;
  code?: string;
  providerConfigured?: boolean;
}): string | null {
  if (input.providerConfigured === false) return '金鑰未設定';
  const code = (input.code ?? '').toLowerCase();
  if (code === 'not_configured' || code === 'insufficient_credits' || code === 'plan_forbidden') {
    return code === 'insufficient_credits' ? '欠費／額度不足' : '帳戶未開通';
  }
  switch (input.status) {
    case 401:
      return '金鑰無效或未設定';
    case 402:
      return '欠費／額度不足';
    case 403:
      return '方案不含此模型';
    case 429:
      return '方案額度或頻率用完';
    default:
      return null;
  }
}

/** 一次生成的參數；不同工具只用到其中一部分。 */
export type AspectRatio = '16:9' | '9:16' | '1:1';
export type VideoDuration = 3 | 4 | 5 | 6 | 8 | 10;
export type VideoResolution = '720p' | '1080p' | '1440p' | '4k';

export interface VideoParams {
  aspectRatio: AspectRatio;
  duration: VideoDuration;
  resolution: VideoResolution;
  /** 0–100，對應 Motion / Creativity / Sharpen，語意由工具決定。 */
  intensity: number;
  seed: number | null;
  /** 放大用的目標解析度。 */
  upscaleResolution: '720p' | '1k' | '2k' | '4k';
  fpsBoost: boolean;
}

export const VIDEO_PARAM_DEFAULTS: VideoParams = {
  aspectRatio: '16:9',
  duration: 6,
  resolution: '1080p',
  intensity: 60,
  seed: null,
  upscaleResolution: '2k',
  fpsBoost: false,
};

const ASPECTS: readonly AspectRatio[] = ['16:9', '9:16', '1:1'];
const DURATIONS: readonly VideoDuration[] = [3, 4, 5, 6, 8, 10];
const RESOLUTIONS: readonly VideoResolution[] = ['720p', '1080p', '1440p', '4k'];
const UPSCALE_RESOLUTIONS: readonly VideoParams['upscaleResolution'][] = ['720p', '1k', '2k', '4k'];

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, Math.round(numeric)));
}

/** 前端送什麼都先洗一次；不合法的值退回預設，不丟錯。 */
export function normalizeVideoParams(raw: unknown): VideoParams {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const aspect = ASPECTS.includes(value.aspectRatio as AspectRatio) ? (value.aspectRatio as AspectRatio) : '16:9';
  const duration = DURATIONS.includes(Number(value.duration) as VideoDuration)
    ? (Number(value.duration) as VideoDuration)
    : 6;
  const resolution = RESOLUTIONS.includes(value.resolution as VideoResolution)
    ? (value.resolution as VideoResolution)
    : '1080p';
  const upscale = UPSCALE_RESOLUTIONS.includes(value.upscaleResolution as VideoParams['upscaleResolution'])
    ? (value.upscaleResolution as VideoParams['upscaleResolution'])
    : '2k';
  const seedRaw = value.seed === null || value.seed === undefined || value.seed === '' ? null : clampInt(value.seed, 0, 4294967295, 0);
  return {
    aspectRatio: aspect,
    duration,
    resolution,
    intensity: clampInt(value.intensity, 0, 100, 60),
    seed: seedRaw,
    upscaleResolution: upsaleSafe(upscale),
    fpsBoost: Boolean(value.fpsBoost),
  };
}

function upsaleSafe(value: VideoParams['upscaleResolution']): VideoParams['upscaleResolution'] {
  return value === '720p' || value === '1k' || value === '2k' || value === '4k' ? value : '2k';
}

/** 已上傳素材（存進私有 bucket 後的路徑）。 */
export interface VideoMediaRef {
  kind: 'image' | 'video' | 'audio';
  /** storage path，不是 URL；URL 由後端依當次請求簽出來。 */
  path: string;
  mimeType: string;
  name: string;
}

export interface VideoCreateRequest {
  action: 'create';
  toolId: string;
  provider: VideoProvider;
  prompt: string;
  params: VideoParams;
  media: VideoMediaRef[];
}

export interface VideoPollRequest {
  action: 'poll';
  toolId: string;
  provider: VideoProvider;
  taskId: string;
  /** gemini 直接回傳 base64，輪詢時要記得原本要存在哪個工具下。 */
  toolLabel?: string;
}

export interface MediaTicketRequest {
  action: 'media-ticket';
  kind: VideoMediaRef['kind'];
  mimeType: string;
  name: string;
}

export type VideoStudioAction = 'status' | 'media-ticket' | 'create' | 'poll';

export interface ParseOk<T> {
  ok: true;
  value: T;
}
export interface ParseFail {
  ok: false;
  code: string;
  error: string;
}

const MEDIA_MIME: Record<VideoMediaRef['kind'], RegExp> = {
  image: /^image\/(png|jpe?g|webp)$/,
  video: /^video\/(mp4|quicktime|webm)$/,
  audio: /^audio\/(mpeg|mp3|wav|x-wav|mp4|aac)$/,
};

export function parseCreateRequest(raw: unknown): ParseOk<VideoCreateRequest> | ParseFail {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const toolId = typeof body.toolId === 'string' ? body.toolId : '';
  const tool = VIDEO_STUDIO_TOOL_BY_ID[toolId];
  if (!tool) return { ok: false, code: 'invalid_input', error: '不認識這個影片工具' };
  if (tool.kind === 'local-only') {
    return { ok: false, code: 'local_only', error: '這個工具在本機處理，不會呼叫模型' };
  }
  const provider = VIDEO_PROVIDERS.includes(body.provider as VideoProvider)
    ? (body.provider as VideoProvider)
    : 'magnific';
  if (!providerSupports(provider, tool.kind)) {
    return { ok: false, code: 'unsupported_tool', error: `${VIDEO_PROVIDER_LABEL[provider]} 沒有支援「${tool.zhName}」` };
  }

  const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 2000) : '';
  if (tool.requires.includes('prompt') && !prompt) {
    return { ok: false, code: 'invalid_input', error: '請先填提示詞' };
  }

  const media: VideoMediaRef[] = [];
  if (Array.isArray(body.media)) {
    for (const entry of body.media) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      const kind = item.kind as VideoMediaRef['kind'];
      if (!['image', 'video', 'audio'].includes(kind)) continue;
      const path = typeof item.path === 'string' ? item.path.trim() : '';
      const mimeType = typeof item.mimeType === 'string' ? item.mimeType.toLowerCase() : '';
      if (!path || !MEDIA_MIME[kind].test(mimeType)) continue;
      if (path.includes('..') || path.startsWith('/')) continue;
      media.push({
        kind,
        path,
        mimeType,
        name: typeof item.name === 'string' ? item.name.slice(0, 120) : path.split('/').pop() || 'media',
      });
    }
  }

  for (const required of tool.requires) {
    if (required === 'prompt') continue;
    if (!media.some((item) => item.kind === required)) {
      const label = required === 'image' ? '圖片' : required === 'video' ? '影片' : '音檔';
      return { ok: false, code: 'invalid_input', error: `請先上傳${label}` };
    }
  }

  return {
    ok: true,
    value: { action: 'create', toolId, provider, prompt, params: normalizeVideoParams(body.params), media },
  };
}

export function parsePollRequest(raw: unknown): ParseOk<VideoPollRequest> | ParseFail {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const toolId = typeof body.toolId === 'string' ? body.toolId : '';
  const tool = VIDEO_STUDIO_TOOL_BY_ID[toolId];
  const provider = body.provider as VideoProvider;
  const taskId = typeof body.taskId === 'string' ? body.taskId.trim().slice(0, 200) : '';
  if (!tool) return { ok: false, code: 'invalid_input', error: '不認識這個影片工具' };
  if (!VIDEO_PROVIDERS.includes(provider)) return { ok: false, code: 'invalid_input', error: '不認識這個模型供應商' };
  if (!taskId) return { ok: false, code: 'invalid_input', error: '缺少任務編號' };
  return { ok: true, value: { action: 'poll', toolId, provider, taskId, toolLabel: tool.zhName } };
}

export function parseMediaTicketRequest(raw: unknown): ParseOk<MediaTicketRequest> | ParseFail {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const kind = body.kind as VideoMediaRef['kind'];
  if (!['image', 'video', 'audio'].includes(kind)) {
    return { ok: false, code: 'invalid_input', error: '只收圖片、影片或音檔' };
  }
  const mimeType = typeof body.mimeType === 'string' ? body.mimeType.toLowerCase() : '';
  if (!MEDIA_MIME[kind].test(mimeType)) {
    return { ok: false, code: 'invalid_input', error: `不支援的檔案格式（${mimeType || '未知'}）` };
  }
  const name = typeof body.name === 'string' ? body.name.slice(0, 120) : '';
  return { ok: true, value: { action: 'media-ticket', kind, mimeType, name } };
}

// ---------------------------------------------------------------------------
// Provider 請求體
// ---------------------------------------------------------------------------

export interface ProviderHttpRequest {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: unknown;
}

export interface ProviderEnv {
  magnificBaseUrl: string;
  magnificKey: string;
  geminiBaseUrl: string;
  geminiKey: string;
  geminiModel: string;
  grokBaseUrl: string;
  grokKey: string;
  grokModel: string;
  magnificTextModel: string;
  /** 文字生成影片的「查任務」路徑；Kling 的 create 與 poll 不在同一條路上。 */
  magnificTextPollModel: string;
  magnificImageModel: string;
  /** 影片修改（Happy Horse 1.0 Video Edit）：Magnific 自己有端點，不必繞去 Grok。 */
  magnificEditModel: string;
}

export const DEFAULT_PROVIDER_ENV: ProviderEnv = {
  magnificBaseUrl: 'https://api.magnific.com',
  magnificKey: '',
  geminiBaseUrl: 'https://generativelanguage.googleapis.com',
  geminiKey: '',
  geminiModel: 'gemini-omni-1.2-flash',
  grokBaseUrl: 'https://api.x.ai',
  grokKey: '',
  // xAI 文件同時出現 `grok-imagine-video` 與 `grok-imagine-video-1.5`；
  // 實測 1.5 在目前 team 不存在，先用不帶版本的 id，可用 GROK_VIDEO_MODEL 覆寫。
  grokModel: 'grok-imagine-video',
  // LTX 2.0 Pro 這把金鑰打下去是 404（service ltxv-2-t2v-pro），改用帳戶實際有權限的 Kling 3 標準版
  magnificTextModel: 'kling-v3-std',
  magnificTextPollModel: 'kling-v3',
  magnificImageModel: 'happy-horse-1-1',
  magnificEditModel: 'happy-horse-1',
};

/**
 * 各家解析度 enum 不一致，這裡集中換算一次：
 *   Gemini Omni Flash：360p / 720p / 1080p / 4k（沒有 1440p）
 *   Grok Imagine Video：480p / 720p / 1080p
 *   Magnific Kling 3 標準版：沒有解析度參數
 */
function geminiResolution(resolution: VideoResolution): string {
  if (resolution === '4k') return '4k';
  if (resolution === '1440p') return '1080p';
  return resolution;
}

function grokResolution(resolution: VideoResolution): string {
  if (resolution === '720p') return '720p';
  if (resolution === '4k') return '1080p';
  return '1080p';
}

export function providerConfigured(provider: VideoProvider, env: ProviderEnv): boolean {
  if (provider === 'magnific') return Boolean(env.magnificKey);
  if (provider === 'gemini') return Boolean(env.geminiKey);
  return Boolean(env.grokKey);
}

/**
 * 一次請求可用的素材。`url` 是簽好名的公開連結（Magnific／Grok 用 URL），
 * `base64` 只在 Gemini 這種吃行內位元組的端點需要，由後端先下載再填。
 */
export interface MediaAsset {
  url: string;
  base64?: string;
  mimeType?: string;
}

/** 各家 create 請求。只有該工具需要的素材才會被讀取。 */
export function buildCreateRequest(input: {
  provider: VideoProvider;
  tool: VideoToolDef;
  prompt: string;
  params: VideoParams;
  env: ProviderEnv;
  media?: { image?: MediaAsset; video?: MediaAsset; audio?: MediaAsset };
}): ProviderHttpRequest | { error: string } {
  const { provider, tool, params, env } = input;
  const prompt = input.prompt;
  const media = input.media ?? {};

  if (provider === 'magnific') {
    const headers = { 'Content-Type': 'application/json', 'x-magnific-api-key': env.magnificKey };
    const base = env.magnificBaseUrl;
    if (tool.kind === 'text-to-video') {
      // Kling 3 標準版：POST /v1/ai/video/kling-v3-std，查任務是 /v1/ai/video/kling-v3/{id}
      return {
        url: `${base}/v1/ai/video/${env.magnificTextModel}`,
        method: 'POST',
        headers,
        body: {
          prompt,
          aspect_ratio: params.aspectRatio,
          duration: String(Math.min(15, Math.max(3, params.duration))),
          generate_audio: false,
          negative_prompt: 'blur, distort, low quality, watermark',
          cfg_scale: Math.min(1, Math.max(0, params.intensity / 100)),
          multi_shot: false,
        },
      };
    }
    if (tool.kind === 'image-to-video') {
      if (!media.image) return { error: '缺少圖片連結' };
      return {
        url: `${base}/v1/ai/image-to-video/${env.magnificImageModel}`,
        method: 'POST',
        headers,
        body: {
          image_url: media.image.url,
          prompt,
          resolution: params.resolution === '720p' ? '720P' : '1080P',
          duration: Math.min(15, Math.max(3, params.duration)),
          ...(params.seed === null ? {} : { seed: params.seed }),
        },
      };
    }
    if (tool.kind === 'lip-sync') {
      if (!media.video || !media.audio) return { error: '缺少影片或音檔連結' };
      return {
        url: `${base}/v1/ai/lip-sync/latent-sync`,
        method: 'POST',
        headers,
        body: { video_url: media.video.url, audio_url: media.audio.url },
      };
    }
    if (tool.kind === 'video-upscale') {
      if (!media.video) return { error: '缺少影片連結' };
      return {
        url: `${base}/v1/ai/video-upscaler`,
        method: 'POST',
        headers,
        body: {
          video: media.video.url,
          creativity: Math.round(params.intensity / 2),
          resolution: params.upscaleResolution,
          fps_boost: params.fpsBoost,
          sharpen: params.intensity,
          flavor: 'natural',
          output_format: 'h264',
        },
      };
    }
    if (tool.kind === 'video-edit') {
      // Happy Horse 1.0 Video Edit：用自然語言改現有影片，可選 1–5 張參考圖（提示詞用 @Image1…@Image5 指涉）
      if (!media.video) return { error: '缺少影片連結' };
      return {
        url: `${base}/v1/ai/video-edit/${env.magnificEditModel}`,
        method: 'POST',
        headers,
        body: {
          video_url: media.video.url,
          prompt,
          resolution: params.resolution === '720p' ? '720P' : '1080P',
          audio_setting: 'origin',
          ...(media.image ? { image_urls: [media.image.url] } : {}),
          ...(params.seed === null ? {} : { seed: params.seed }),
        },
      };
    }
    return { error: `Magnific 沒有支援「${tool.zhName}」` };
  }

  if (provider === 'gemini') {
    const headers = { 'Content-Type': 'application/json', 'x-goog-api-key': env.geminiKey };
    const textPart = prompt ? [{ type: 'text', text: prompt }] : [];
    const imagePart =
      media.image?.base64
        ? [{ type: 'image', data: media.image.base64, mime_type: media.image.mimeType || 'image/jpeg' }]
        : [];
    const input = textPart.length || imagePart.length ? [...imagePart, ...textPart] : prompt;
    const task = tool.kind === 'image-to-video' ? 'image_to_video' : 'text_to_video';
    return {
      // 金鑰只放 header，不放 URL（URL 會進 log 與 referrer）
      url: `${env.geminiBaseUrl}/v1beta/interactions`,
      method: 'POST',
      headers,
      body: {
        model: env.geminiModel,
        input,
        response_format: {
          type: 'video',
          aspect_ratio: params.aspectRatio === '9:16' ? '9:16' : '16:9',
          resolution: geminiResolution(params.resolution),
          duration: `${params.duration >= 8 ? 10 : params.duration}s`,
        },
        generation_config: { video_config: { task } },
      },
    };
  }

  // grok
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${env.grokKey}` };
  if (tool.kind === 'text-to-video') {
    return {
      url: `${env.grokBaseUrl}/v1/videos/generations`,
      method: 'POST',
      headers,
      body: {
        model: env.grokModel,
        prompt,
        duration: Math.min(15, Math.max(3, params.duration)),
        aspect_ratio: params.aspectRatio,
        resolution: grokResolution(params.resolution),
      },
    };
  }
  if (tool.kind === 'image-to-video') {
    if (!media.image) return { error: '缺少圖片連結' };
    return {
      url: `${env.grokBaseUrl}/v1/videos/generations`,
      method: 'POST',
      headers,
      body: {
        model: env.grokModel,
        prompt,
        image: { url: media.image.url },
        duration: Math.min(15, Math.max(3, params.duration)),
        aspect_ratio: params.aspectRatio,
        resolution: grokResolution(params.resolution),
      },
    };
  }
  if (tool.kind === 'video-edit') {
    if (!media.video) return { error: '缺少影片連結' };
    return {
      url: `${env.grokBaseUrl}/v1/videos/edits`,
      method: 'POST',
      headers,
      body: { model: env.grokModel, prompt, video: { url: media.video.url } },
    };
  }
  return { error: `Grok 沒有支援「${tool.zhName}」` };
}

/** 拿 task / request / interaction id。 */
export function parseCreateResponse(provider: VideoProvider, body: unknown): ParseOk<{ taskId: string }> | ParseFail {
  const data = body as Record<string, unknown> | null;
  if (!data) return { ok: false, code: 'upstream_error', error: '模型回應為空' };
  if (provider === 'magnific') {
    const taskId = (data.data as Record<string, unknown> | undefined)?.task_id;
    if (typeof taskId === 'string' && taskId) return { ok: true, value: { taskId } };
    return { ok: false, code: 'upstream_error', error: 'Magnific 沒有回傳 task_id' };
  }
  if (provider === 'gemini') {
    // Gemini 有時直接同步完成，把互動 id 當任務 id 回；輪詢時再取內容。
    const id = data.id ?? data.interaction_id ?? data.response_id;
    if (typeof id === 'string' && id) return { ok: true, value: { taskId: id } };
    return { ok: false, code: 'upstream_error', error: 'Gemini 沒有回傳 interaction id' };
  }
  const requestId = data.request_id;
  if (typeof requestId === 'string' && requestId) return { ok: true, value: { taskId: requestId } };
  return { ok: false, code: 'upstream_error', error: 'Grok 沒有回傳 request_id' };
}

/** Magnific 的任務路徑前綴依工具而不同，輪詢時要用同一條。 */
export function magnificTaskPath(kind: VideoToolKind, env: ProviderEnv): string | null {
  switch (kind) {
    case 'text-to-video':
      return `/v1/ai/video/${env.magnificTextPollModel}`;
    case 'image-to-video':
      return `/v1/ai/image-to-video/${env.magnificImageModel}`;
    case 'lip-sync':
      return '/v1/ai/lip-sync/latent-sync';
    case 'video-upscale':
      return '/v1/ai/video-upscaler';
    case 'video-edit':
      return `/v1/ai/video-edit/${env.magnificEditModel}`;
    default:
      return null;
  }
}

export type VideoJobStatus = 'pending' | 'done' | 'failed';

export interface ParsedPollResult {
  status: VideoJobStatus;
  videoUrl?: string;
  /** Gemini 會直接把影片 base64 回來，交給後端存檔再簽連結。 */
  inlineVideo?: { base64: string; mimeType: string };
  message?: string;
  progress?: number;
}

const PENDING_STATES = ['created', 'queued', 'pending', 'in_progress', 'processing', 'running', 'started', 'in_queue'];
const FAILED_STATES = ['failed', 'error', 'cancelled', 'canceled', 'rejected'];

export function parsePollResponse(provider: VideoProvider, body: unknown): ParsedPollResult {
  const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;

  if (provider === 'magnific') {
    const inner = (data.data && typeof data.data === 'object' ? data.data : data) as Record<string, unknown>;
    const status = String(inner.status ?? '').toLowerCase();
    const generated = Array.isArray(inner.generated) ? inner.generated.filter((item) => typeof item === 'string') : [];
    if (FAILED_STATES.includes(status)) {
      // Magnific 把失敗原因放 error，不是 message；漏掉就只剩「任務失敗」四個字。
      const detail = inner.error ?? inner.message;
      return {
        status: 'failed',
        message: typeof detail === 'string' && detail ? detail : 'Magnific 任務失敗（上游沒有給原因）',
      };
    }
    if (status === 'completed' || status === 'complete' || status === 'success') {
      const url = generated.find((item) => /\.(mp4|mov|webm)(\?|$)/i.test(item)) ?? generated[generated.length - 1];
      if (!url) return { status: 'failed', message: 'Magnific 任務完成但沒有回傳檔案連結' };
      return { status: 'done', videoUrl: url };
    }
    if (PENDING_STATES.includes(status) || !status) return { status: 'pending' };
    return { status: 'pending' };
  }

  if (provider === 'gemini') {
    const status = String(data.status ?? '').toLowerCase();
    const inline = extractGeminiVideo(data);
    if (inline) return { status: 'done', inlineVideo: inline };
    if (FAILED_STATES.includes(status)) {
      return { status: 'failed', message: geminiErrorMessage(data) };
    }
    if (status === 'completed' || status === 'complete' || status === 'succeeded') {
      return { status: 'failed', message: 'Gemini 任務完成但沒有回傳影片內容' };
    }
    return { status: 'pending' };
  }

  const status = String(data.status ?? '').toLowerCase();
  if (status === 'done' || status === 'completed' || status === 'succeeded') {
    const video = data.video as Record<string, unknown> | undefined;
    const url = typeof video?.url === 'string' ? video.url : typeof data.url === 'string' ? data.url : '';
    if (!url) return { status: 'failed', message: 'Grok 任務完成但沒有回傳影片連結' };
    return { status: 'done', videoUrl: url };
  }
  if (FAILED_STATES.includes(status)) {
    return { status: 'failed', message: typeof data.message === 'string' ? data.message : 'Grok 任務失敗' };
  }
  const progress = typeof data.progress === 'number' ? data.progress : undefined;
  return { status: 'pending', progress };
}

function extractGeminiVideo(data: Record<string, unknown>): { base64: string; mimeType: string } | null {
  const steps = Array.isArray(data.steps) ? data.steps : [];
  for (const step of steps) {
    const content = (step as Record<string, unknown> | null)?.content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      const item = part as Record<string, unknown>;
      const mimeType = typeof item.mime_type === 'string' ? item.mime_type : '';
      if (mimeType.startsWith('video/') && typeof item.data === 'string' && item.data) {
        return { base64: item.data, mimeType };
      }
    }
  }
  return null;
}

function geminiErrorMessage(data: Record<string, unknown>): string {
  const error = data.error as Record<string, unknown> | undefined;
  if (typeof error?.message === 'string') return error.message;
  if (typeof data.message === 'string') return data.message;
  return 'Gemini 影片任務失敗';
}

/**
 * 輪詢請求。Magnific 的任務路徑依工具而不同，所以一定要帶 kind；
 * Gemini／Grok 只要 interaction id / request id。
 */
export function buildPollRequest(input: {
  provider: VideoProvider;
  kind: VideoToolKind;
  taskId: string;
  env: ProviderEnv;
}): ProviderHttpRequest | null {
  const { provider, kind, taskId, env } = input;
  const id = encodeURIComponent(taskId);
  if (provider === 'magnific') {
    const path = magnificTaskPath(kind, env);
    if (!path) return null;
    return { url: `${env.magnificBaseUrl}${path}/${id}`, method: 'GET', headers: { 'x-magnific-api-key': env.magnificKey } };
  }
  if (provider === 'gemini') {
    return { url: `${env.geminiBaseUrl}/v1beta/interactions/${id}`, method: 'GET', headers: { 'x-goog-api-key': env.geminiKey } };
  }
  return { url: `${env.grokBaseUrl}/v1/videos/${id}`, method: 'GET', headers: { Authorization: `Bearer ${env.grokKey}` } };
}
