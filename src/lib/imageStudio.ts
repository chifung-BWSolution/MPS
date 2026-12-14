/**
 * 工具中心 → 市場營銷 · AI 圖片精修台（純邏輯）
 *
 * 七個模式的參數、預設值、Gemini 指令組裝、比例換算與請求驗證。
 * 前端與 Edge Function 共用同一份：前端拿它組請求，函式拿它驗證並組 prompt，
 * 兩邊不會各寫一套然後漂移。
 *
 * 生圖／改圖全部走 Gemini（見 supabase/functions/_shared/contentGeminiImage.ts）。
 */

export const IMAGE_STUDIO_MODES = [
  'remove-bg',
  'edit',
  'upscale',
  'relight',
  'style',
  'skin',
  'compose',
] as const;

export type ImageStudioMode = (typeof IMAGE_STUDIO_MODES)[number];

export type StudioRatio = 'auto' | '3:2' | '16:9' | '2:3' | '1:1' | '9:16';
export type StudioResolution = '1k' | '2k' | '4k';

/**
 * 生圖／改圖的供應商。順序固定 magnific → gemini → grok：
 * 預設永遠先打 Magnific，只有「這家不能付／不能用」才往下走，
 * 逾時、5xx、參數錯誤照實回報，不拿別家的結果假裝成功。
 */
export const IMAGE_PROVIDERS = ['magnific', 'gemini', 'grok'] as const;
export type ImageProvider = (typeof IMAGE_PROVIDERS)[number];

export const IMAGE_PROVIDER_LABEL: Record<ImageProvider, string> = {
  magnific: 'Magnific',
  gemini: 'Gemini',
  grok: 'Grok',
};

/** `auto` = 按固定順序（Magnific 優先）；其餘 = 先打指定那家，後面照舊。 */
export type ImageProviderPreference = 'auto' | ImageProvider;
export const IMAGE_PROVIDER_PREFERENCES: readonly ImageProviderPreference[] = ['auto', ...IMAGE_PROVIDERS];

export const IMAGE_PROVIDER_CHAIN: readonly ImageProvider[] = ['magnific', 'gemini', 'grok'];

/** 只有這些錯誤碼值得換一家：金流／金鑰／頻率／模型沒開。 */
const FALLBACK_CODES = new Set([
  'insufficient_credits',
  'auth_invalid',
  'rate_limited',
  'not_configured',
  'model_unavailable',
]);

export function isFallbackWorthy(code: string): boolean {
  return FALLBACK_CODES.has(code);
}

export interface ImageStudioModeMeta {
  id: ImageStudioMode;
  /** 分頁上的短名。 */
  label: string;
  /** 參數面板標題。 */
  title: string;
  badge: string;
  description: string;
  promptPlaceholder: string;
  chips: string[];
}

export const IMAGE_STUDIO_MODE_META: Record<ImageStudioMode, ImageStudioModeMeta> = {
  'remove-bg': {
    id: 'remove-bg',
    label: '背景編輯',
    title: '背景編輯 Background',
    badge: 'Gemini 摳圖與換景',
    description: '移除原本背景，換成透明、純色或由 Gemini 生成的新場景。',
    promptPlaceholder: '留空直接去背，或描述新場景（例如：港式木紋茶桌、柔和窗光）…',
    chips: ['純淨去背（保留邊緣）', '換淺灰攝影棚', '背景加精緻茶點', '維港日落散景'],
  },
  edit: {
    id: 'edit',
    label: '局部精修',
    title: '局部塗抹精修 Inpaint',
    badge: '畫筆遮罩',
    description: '在畫布上塗抹要改的區域，再寫指令；沒塗到的地方要求保持不變。',
    promptPlaceholder: '例如：把塗抹區域的西式茶杯換成中式青瓷小茶杯…',
    chips: ['茶杯換中式小茶杯', '改成保守圓領上衣', '移除背景雜物', '桌面加中式點心'],
  },
  upscale: {
    id: 'upscale',
    label: '超清放大',
    title: '超清放大 Upscaler',
    badge: 'Gemini 補細節',
    description: 'Gemini 補回紋理與邊緣細節，再放大到你要的尺寸；倍率越高越慢。',
    promptPlaceholder: '描述要強化的材質（例如：強化陶瓷光澤、銳化食物紋理）…',
    chips: ['商業超清銳化', '強化茶杯陶瓷反光', '修復低清壓縮噪點', '人像精準還原'],
  },
  relight: {
    id: 'relight',
    label: '光影重打',
    title: '光影重打 Relight',
    badge: '重算光源方向',
    description: '不必重拍：重新計算光源方向、色溫與環境反射，主體不變。',
    promptPlaceholder: '例如：右上方打入柔和暖色窗光，主體邊緣帶自然金邊…',
    chips: ['暖色下午茶窗光', '高級冷調柔光棚', '維港日落逆光', '提亮暗部不失真'],
  },
  style: {
    id: 'style',
    label: '風格轉換',
    title: '風格轉換 Style Transfer',
    badge: '統一品牌視覺',
    description: '上傳品牌參考圖或用預設風格，保留構圖、統一色調與質感。',
    promptPlaceholder: '例如：套用港式膠片色調，保留茶杯主體結構…',
    chips: ['港式復古電影感', '日系雜誌清新調', '高對比奢華廣告', '極簡純白電商風'],
  },
  skin: {
    id: 'skin',
    label: '人像精修',
    title: '人像與膚質精修 Skin',
    badge: '港式在地化',
    description: '把圖庫人物轉成自然的香港人面孔，修復膚質、眼神光與髮絲。',
    promptPlaceholder: '例如：轉香港年輕專業人士面孔，親切自然微笑，膚質真實不塑膠…',
    chips: ['轉香港人面孔', '改自然黑髮造型', '真實膚質（去油光）', '保留自然法令紋'],
  },
  compose: {
    id: 'compose',
    label: '構圖擴圖',
    title: '構圖與智慧擴圖 Compose',
    badge: '文字保護',
    description: '左右翻轉並保護海報文字可讀，或按社群比例向外擴圖。',
    promptPlaceholder: '例如：左右翻轉主體到左側，右側留白加標題…',
    chips: ['左右翻轉但保留文字', '向右延展留白加標題', '轉 16:9 橫幅 Banner', '轉 9:16 IG Story'],
  },
};

export type BgOption = 'transparent' | 'solid' | 'scene';
export type UpscaleType = 'creative' | 'precision';
export type RelightPreset = 'warm-window' | 'studio-cool' | 'golden-sunset' | 'dramatic-neon';
export type LightStyle = 'standard' | 'darker' | 'clean' | 'brighter';
export type StylePreset = 'hk-film' | 'jp-fresh' | 'luxury' | 'minimal';
export type OutpaintDirection = 'none' | 'right' | 'left' | 'vertical' | 'all';

export interface ImageStudioParams {
  /** 想先試哪家；`auto` 就是 Magnific 優先。 */
  provider: ImageProviderPreference;
  bgOption: BgOption;
  bgColor: string;
  keepShadow: boolean;
  refineEdge: boolean;
  denoiseStrength: number;
  upscaleType: UpscaleType;
  scale: 2 | 4 | 8;
  optimize: string;
  creativity: number;
  hdr: number;
  resemblance: number;
  fractality: number;
  relightPreset: RelightPreset;
  lightStrength: number;
  lightInterpolate: number;
  lightStyle: LightStyle;
  stylePreset: StylePreset;
  styleStrength: number;
  structureStrength: number;
  hkFace: boolean;
  skinGrain: boolean;
  skinRealism: number;
  skinSharpen: number;
  skinFaithfulness: number;
  flip: boolean;
  textSafe: boolean;
  outpaint: OutpaintDirection;
  ratio: StudioRatio;
  resolution: StudioResolution;
}

export const DEFAULT_IMAGE_STUDIO_PARAMS: ImageStudioParams = {
  provider: 'auto',
  bgOption: 'scene',
  bgColor: '#f5f1ea',
  keepShadow: true,
  refineEdge: true,
  denoiseStrength: 70,
  upscaleType: 'creative',
  scale: 2,
  optimize: 'standard',
  creativity: 2,
  hdr: 3,
  resemblance: 4,
  fractality: 1,
  relightPreset: 'warm-window',
  lightStrength: 70,
  lightInterpolate: 40,
  lightStyle: 'standard',
  stylePreset: 'hk-film',
  styleStrength: 80,
  structureStrength: 65,
  hkFace: true,
  skinGrain: true,
  skinRealism: 75,
  skinSharpen: 45,
  skinFaithfulness: 80,
  flip: false,
  textSafe: true,
  outpaint: 'none',
  ratio: 'auto',
  resolution: '2k',
};

/** 透明底做法：請模型把主體放在純綠幕上，再由前端 key 成 alpha。 */
export const CHROMA_KEY_HEX = '#00b140';

const RELIGHT_TEXT: Record<RelightPreset, string> = {
  'warm-window': 'soft warm afternoon window light from the upper right, gentle golden rim light on the subject edges, warm bounce fill',
  'studio-cool': 'clean commercial studio softbox lighting, cool neutral white balance, soft gradient falloff, subtle separation light',
  'golden-sunset': 'golden-hour sunset backlight with a warm haze, long soft shadows, glowing horizon reflections',
  'dramatic-neon': 'dramatic Hong Kong neon side/back light, magenta and teal accents, deep shadows, cinematic contrast',
};

const LIGHT_STYLE_TEXT: Record<LightStyle, string> = {
  standard: 'keep the exposure balanced and natural',
  darker: 'moodier and darker while staying photorealistic',
  clean: 'bright, clean and airy commercial look',
  brighter: 'brighter, advertising-grade look without clipping highlights',
};

const STYLE_TEXT: Record<StylePreset, string> = {
  'hk-film': '1990s Hong Kong cinema film look: warm amber-teal grade, soft halation, gentle grain, slightly lifted blacks',
  'jp-fresh': 'Japanese magazine fresh look: high-key, airy pastel tones, low contrast, clean whites',
  luxury: 'high-contrast luxury advertising look: deep blacks, rich saturation, crisp specular highlights',
  minimal: 'minimal Scandinavian e-commerce look: neutral white background feel, flat even light, muted palette',
};

const UPSCALE_TYPE_TEXT: Record<UpscaleType, string> = {
  creative: 'You may invent plausible fine texture where detail was lost.',
  precision: 'Do not invent any content: only reconstruct what is already implied by the pixels.',
};

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, Math.round(numeric)));
}

function pickFrom<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function pickNumber<T extends number>(value: unknown, allowed: readonly T[], fallback: T): T {
  const numeric = typeof value === 'number' ? value : Number(value);
  return allowed.includes(numeric as T) ? (numeric as T) : fallback;
}

function signed(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

/** 把客戶端參數洗成安全值；越界不報錯，直接夾回預設範圍。 */
export function normalizeParams(raw: unknown): ImageStudioParams {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<ImageStudioParams>;
  const fallback = DEFAULT_IMAGE_STUDIO_PARAMS;
  const color = typeof input.bgColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(input.bgColor)
    ? input.bgColor
    : fallback.bgColor;
  return {
    provider: pickFrom(input.provider, IMAGE_PROVIDER_PREFERENCES as readonly ImageProviderPreference[], fallback.provider),
    bgOption: pickFrom(input.bgOption, ['transparent', 'solid', 'scene'] as const, fallback.bgOption),
    bgColor: color,
    keepShadow: input.keepShadow !== false,
    refineEdge: input.refineEdge !== false,
    denoiseStrength: clampInt(input.denoiseStrength, 10, 100, fallback.denoiseStrength),
    upscaleType: pickFrom(input.upscaleType, ['creative', 'precision'] as const, fallback.upscaleType),
    scale: pickNumber(input.scale, [2, 4, 8] as const, fallback.scale),
    optimize: pickFrom(
      input.optimize,
      ['standard', 'portraits', 'food', 'art', 'film'] as const,
      'standard',
    ),
    creativity: clampInt(input.creativity, -10, 10, fallback.creativity),
    hdr: clampInt(input.hdr, -10, 10, fallback.hdr),
    resemblance: clampInt(input.resemblance, -10, 10, fallback.resemblance),
    fractality: clampInt(input.fractality, -10, 10, fallback.fractality),
    relightPreset: pickFrom(
      input.relightPreset,
      ['warm-window', 'studio-cool', 'golden-sunset', 'dramatic-neon'] as const,
      fallback.relightPreset,
    ),
    lightStrength: clampInt(input.lightStrength, 10, 100, fallback.lightStrength),
    lightInterpolate: clampInt(input.lightInterpolate, 0, 100, fallback.lightInterpolate),
    lightStyle: pickFrom(
      input.lightStyle,
      ['standard', 'darker', 'clean', 'brighter'] as const,
      fallback.lightStyle,
    ),
    stylePreset: pickFrom(
      input.stylePreset,
      ['hk-film', 'jp-fresh', 'luxury', 'minimal'] as const,
      fallback.stylePreset,
    ),
    styleStrength: clampInt(input.styleStrength, 10, 100, fallback.styleStrength),
    structureStrength: clampInt(input.structureStrength, 10, 100, fallback.structureStrength),
    hkFace: input.hkFace !== false,
    skinGrain: input.skinGrain !== false,
    skinRealism: clampInt(input.skinRealism, 0, 100, fallback.skinRealism),
    skinSharpen: clampInt(input.skinSharpen, 0, 100, fallback.skinSharpen),
    skinFaithfulness: clampInt(input.skinFaithfulness, 0, 100, fallback.skinFaithfulness),
    flip: input.flip === true,
    textSafe: input.textSafe !== false,
    outpaint: pickFrom(
      input.outpaint,
      ['none', 'right', 'left', 'vertical', 'all'] as const,
      fallback.outpaint,
    ),
    ratio: pickFrom(input.ratio, ['auto', '3:2', '16:9', '2:3', '1:1', '9:16'] as const, fallback.ratio),
    resolution: pickFrom(input.resolution, ['1k', '2k', '4k'] as const, fallback.resolution),
  };
}

/** Gemini 只認固定比例；auto 時取最接近原圖的一個，避免輸出被拉扁。 */
export function resolveAspectRatio(ratio: StudioRatio, width: number, height: number): string {
  if (ratio !== 'auto') return ratio;
  const safeWidth = width > 0 ? width : 1;
  const safeHeight = height > 0 ? height : 1;
  const target = safeWidth / safeHeight;
  const candidates: Array<[string, number]> = [
    ['1:1', 1],
    ['3:2', 1.5],
    ['16:9', 16 / 9],
    ['2:3', 2 / 3],
    ['9:16', 9 / 16],
    ['4:3', 4 / 3],
    ['3:4', 3 / 4],
  ];
  let best = candidates[0];
  let bestScore = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const score = Math.abs(Math.log(target / candidate[1]));
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best[0];
}

export interface InstructionInput {
  mode: ImageStudioMode;
  prompt: string;
  params: ImageStudioParams;
  /** 有沒有附參考圖（風格參考 / 物件參考）。 */
  hasReference?: boolean;
  /** 有沒有附塗抹遮罩合成圖。 */
  hasMaskOverlay?: boolean;
}

const HOUSE_RULES = [
  'Return exactly one edited image.',
  'Keep the subject identity, pose and geometry unless explicitly asked to change them.',
  'Do not add watermarks, borders, text captions or UI elements.',
].join(' ');

/**
 * 把模式、參數與使用者指令組成一段英文指令。
 * 模型對英文指令穩定得多；使用者輸入（可以是廣東話）原樣附在最後。
 */
export function buildImageStudioInstruction(input: InstructionInput): string {
  const { mode, params, prompt } = input;
  const extra = prompt.trim();
  const lines: string[] = [];

  switch (mode) {
    case 'remove-bg': {
      if (params.bgOption === 'transparent') {
        lines.push(
          `Remove the entire original background and place the subject on a completely flat, uniform chroma-key green ${CHROMA_KEY_HEX}.`,
          'No shadow, no gradient, no vignette, no reflection, no background props. Keep hair and edge detail clean and fully separated from the background.',
        );
      } else if (params.bgOption === 'solid') {
        lines.push(
          `Remove the entire original background and replace it with a flat solid ${params.bgColor} background.`,
          params.keepShadow
            ? 'Keep a soft, natural contact shadow under the subject.'
            : 'No shadow at all; the subject must sit cleanly on the colour.',
        );
      } else {
        lines.push(
          'Replace the background with a new scene while keeping the subject exactly as it is.',
          params.keepShadow
            ? 'Match the new environment lighting and add a natural contact shadow so the subject sits in the scene.'
            : 'Do not add any shadow.',
          'Avoid halos or cut-out edges around hair and translucent parts.',
        );
      }
      if (params.refineEdge) lines.push('Refine edges and fly-away hair carefully.');
      if (extra) lines.push(`New background description (may be Cantonese, follow it): ${extra}`);
      break;
    }

    case 'edit': {
      lines.push(
        'You are given the original photo and an overlay marking the area the designer painted.',
        'Modify ONLY the painted area. Everything outside the painted area must stay pixel-identical.',
        'Keep lighting, perspective, grain and colour temperature consistent with the surrounding photo so the edit is invisible.',
        `Inpainting strength: ${params.denoiseStrength}% (higher allows bigger changes).`,
      );
      if (extra) lines.push(`What to do inside the painted area: ${extra}`);
      else lines.push('Replace the painted content with a natural, plausible alternative that fits the scene.');
      break;
    }

    case 'upscale': {
      lines.push(
        'Enhance and upscale this image to a premium commercial quality version.',
        `Mode: ${params.upscaleType === 'creative' ? 'Creative (may add plausible micro-detail)' : 'Precision (reconstruct only what the pixels imply)'}. ${UPSCALE_TYPE_TEXT[params.upscaleType]}`,
        `Subject type: ${params.optimize}.`,
        'Denoise compression artifacts, restore crisp edges, keep colours accurate and natural.',
      );
      if (extra) lines.push(`Extra detail instructions: ${extra}`);
      break;
    }

    case 'relight': {
      lines.push(
        'Relight the existing photo without changing the subject or the composition.',
        `New lighting: ${RELIGHT_TEXT[params.relightPreset]}.`,
        `${LIGHT_STYLE_TEXT[params.lightStyle]}.`,
        `Light transfer strength: ${params.lightStrength}%. Blend back toward the original lighting by ${params.lightInterpolate}% so it still looks photographically plausible.`,
        'Rebuild shadows and highlights coherently; do not smear or repaint the subject surface.',
      );
      if (extra) lines.push(`Additional lighting notes: ${extra}`);
      break;
    }

    case 'style': {
      if (input.hasReference) {
        lines.push(
          'The second image is the style reference.',
          'Restyle the first image to match the reference palette, tonality, grain and texture while keeping its composition and subject intact.',
        );
      } else {
        lines.push(`Restyle the image with this look: ${STYLE_TEXT[params.stylePreset]}.`);
      }
      lines.push(
        `Style strength: ${params.styleStrength}%.`,
        `Structure preservation: ${params.structureStrength}% — keep the original geometry and subject shapes at that level.`,
        'Do not add or remove objects; only change the rendering.',
      );
      if (extra) lines.push(`Additional style notes: ${extra}`);
      break;
    }

    case 'skin': {
      lines.push(
        'Retouch the portrait: natural skin texture, clean but not plastic, healthy eyes with a natural catchlight, tidy fly-away hair.',
        `Skin realism: ${params.skinRealism}%. Sharpness on eyes and hair: ${params.skinSharpen}%. Facial-feature faithfulness: ${params.skinFaithfulness}%.`,
        'Keep pores, natural laugh lines and skin tone variation; avoid the waxy airbrushed look.',
      );
      if (params.hkFace) {
        lines.push(
          'If the subject is not East Asian, adapt the facial features to a natural Hong Kong Chinese appearance while keeping the same person readable (same face shape, age and expression).',
        );
      }
      if (params.skinGrain) lines.push('Keep a light, natural film grain.');
      if (extra) lines.push(`Additional retouch notes: ${extra}`);
      break;
    }

    case 'compose': {
      const direction: Record<OutpaintDirection, string> = {
        none: '',
        right: 'Extend the canvas to the right and continue the scene plausibly; leave breathing space on the right for a headline.',
        left: 'Extend the canvas to the left and continue the scene plausibly; leave breathing space on the left.',
        vertical: 'Extend the canvas vertically to a story format, continuing the scene above and below.',
        all: 'Extend the canvas on all four sides and continue the scene plausibly.',
      };
      lines.push('Recompose the image as instructed. Keep the existing subject unchanged.');
      if (params.flip) {
        lines.push(
          params.textSafe
            ? 'Mirror the composition horizontally, but keep every piece of text upright and readable (re-typeset the text in its original reading direction).'
            : 'Mirror the whole composition horizontally, including any text.',
        );
      }
      if (direction[params.outpaint]) lines.push(direction[params.outpaint]);
      lines.push(`Target aspect ratio: ${params.ratio === 'auto' ? 'keep the original' : params.ratio}.`);
      if (extra) lines.push(`Additional composition notes: ${extra}`);
      break;
    }
  }

  if (input.hasMaskOverlay && mode !== 'edit') {
    lines.push('A second image marks the region of interest.');
  }

  return [
    lines.filter(Boolean).join('\n'),
    '',
    HOUSE_RULES,
    `Designer instruction: ${extra || 'none'}`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** 超清放大要本地補到目標尺寸時用：模型輸出通常只有 1K 左右。 */
export function upscaleTargetSize(
  width: number,
  height: number,
  scale: number,
  resolution: StudioResolution,
): { width: number; height: number } {
  const base = Math.max(1, Math.round(Math.max(width, height) * scale));
  const cap = resolution === '4k' ? 4096 : resolution === '2k' ? 2560 : 1536;
  const edge = Math.min(base, cap);
  const ratio = width > 0 && height > 0 ? width / height : 1;
  if (ratio >= 1) {
    return { width: edge, height: Math.max(1, Math.round(edge / ratio)) };
  }
  return { width: Math.max(1, Math.round(edge * ratio)), height: edge };
}

/** 比例 × 解析度 → 畫面上的輸出尺寸提示（跟模型實際輸出無關，只是標示）。 */
export function describeTargetSize(ratio: StudioRatio, resolution: StudioResolution): string {
  const base: Record<StudioRatio, [number, number]> = {
    auto: [2048, 1365],
    '3:2': [2048, 1365],
    '16:9': [2560, 1440],
    '2:3': [1365, 2048],
    '1:1': [2048, 2048],
    '9:16': [1440, 2560],
  };
  const multiplier = resolution === '4k' ? 2 : resolution === '2k' ? 1 : 0.5;
  const [width, height] = base[ratio];
  return `${Math.round(width * multiplier)} × ${Math.round(height * multiplier)}`;
}

export function isImageStudioMode(value: unknown): value is ImageStudioMode {
  return typeof value === 'string' && (IMAGE_STUDIO_MODES as readonly string[]).includes(value);
}

/**
 * 某家在某個模式下有沒有真正的端點。沒有的不進鏈，不做「假生成」：
 * - Magnific 的構圖擴圖只有 image-expand，純左右翻轉（不擴圖）它接不了。
 * - Magnific 的透明去背走 remove-background，需要公開圖片網址（函式會先上傳取得簽名連結）。
 */
export function providerSupportsMode(
  provider: ImageProvider,
  mode: ImageStudioMode,
  params: ImageStudioParams,
  hasReference = false,
): boolean {
  if (mode === 'compose' && provider === 'magnific') {
    return params.outpaint !== 'none';
  }
  // Magnific 的 style-transfer 把 reference_image 列為必填；沒有品牌參考圖就做不了，
  // 硬送只會拿到 "Validation error"。
  if (mode === 'style' && provider === 'magnific') {
    return hasReference;
  }
  // Magnific 的 remove-background 要公開圖片網址，而且只回成品圖；
  // 透明底要的是 alpha 通道，只有 Gemini 綠幕那條路做得出來。
  if (mode === 'remove-bg' && provider === 'magnific' && params.bgOption === 'transparent') {
    return false;
  }
  return true;
}

/**
 * 依「使用者偏好 + 已設定的金鑰」排出這次要依序嘗試的供應商。
 * 使用者指定某一家時，只把它提到最前面，後面的備援順序不變。
 */
export function buildProviderChain(input: {
  mode: ImageStudioMode;
  params: ImageStudioParams;
  preference: ImageProviderPreference;
  configured: Partial<Record<ImageProvider, boolean>>;
  /** 有沒有附品牌參考圖（決定 Magnific 能不能做風格轉換）。 */
  hasReference?: boolean;
  /** 這一輪已經確定不能用的家（例如剛剛回報欠費），直接跳過。 */
  unavailable?: Partial<Record<ImageProvider, boolean>>;
}): ImageProvider[] {
  const usable = IMAGE_PROVIDER_CHAIN.filter(
    (provider) =>
      input.configured[provider] !== false &&
      input.unavailable?.[provider] !== true &&
      providerSupportsMode(provider, input.mode, input.params, input.hasReference === true),
  );
  if (input.preference === 'auto') return usable;
  if (!usable.includes(input.preference)) return usable;
  return [input.preference, ...usable.filter((provider) => provider !== input.preference)];
}
