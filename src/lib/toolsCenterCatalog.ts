/**
 * 工具中心目錄（單一來源）。
 *
 * - 一級菜單是「功能場景」（產出物所屬的工作流），按交付流程排列。
 * - 每個場景再按「工作階段」分組（TOOLS_CENTER_STAGES_BY_CATEGORY），
 *   側欄在場景內用這份分組；工具本身走 `#tools-center/<tool-id>`。
 * - 舊分類網址（marketing / event-planning / video-production）由 legacy alias 轉到新 id。
 */
export const TOOLS_CENTER_CATEGORIES = [
  {
    id: 'website-ops',
    label: '網站營運',
    tagline: '建站與搜尋能見度',
    description: '建站轉換與圖片 ALT 優化，把上線與搜尋能見度收進同一條流程。',
    dotClass: 'bg-blue-500',
  },
  {
    id: 'copy-distribution',
    label: '文案與分發',
    tagline: '文案撰寫與多渠道發佈',
    description: '把賣點寫成不同切角，再把同一份素材發到各平台。',
    dotClass: 'bg-rose-500',
  },
  {
    id: 'media-production',
    label: '媒體製作',
    tagline: '圖片、腳本到影片後製',
    description: '圖片精修、腳本分鏡、提示詞，到影片生成與後製。',
    dotClass: 'bg-violet-500',
  },
  {
    id: 'quote-delivery',
    label: '報價與簽署',
    tagline: '報價拆項與簽署跟進',
    description: '活動與開發報價拆項，發出後的簽署與版本跟進。',
    dotClass: 'bg-amber-500',
  },
] as const;

export type ToolsCenterCategoryId = (typeof TOOLS_CENTER_CATEGORIES)[number]['id'];
export type ToolsCenterCategory = (typeof TOOLS_CENTER_CATEGORIES)[number];
export type ToolsCenterRoute = ToolsCenterCategoryId | 'home';

/**
 * 工具與分類的唯一對應表；陣列順序也是卡片在該分類內的顯示順序。
 */
export const TOOLS_CENTER_TOOL_IDS_BY_CATEGORY: Record<ToolsCenterCategoryId, readonly string[]> = {
  'website-ops': ['readdy-framer', 'alt-pilot'],
  'copy-distribution': ['tone-rewrite', 'crosspost'],
  'media-production': [
    'image-studio',
    'script-storyboard',
    'ai-video-prompt',
    'cantonese-vo-prompt',
    'video-generator',
    'cinematic-video',
    'illusion',
    'lip-sync',
    'video-upscaler',
    'video-modifier',
  ],
  'quote-delivery': ['quote-event', 'quote-web', 'quote-esign'],
};

/** 各場景的工作階段分組，給側欄二級菜單用。 */
export const TOOLS_CENTER_STAGES_BY_CATEGORY: Record<
  ToolsCenterCategoryId,
  readonly { label: string; toolIds: readonly string[] }[]
> = {
  'website-ops': [
    { label: '建站與版面', toolIds: ['readdy-framer'] },
    { label: '搜尋與可讀性', toolIds: ['alt-pilot'] },
  ],
  'copy-distribution': [
    { label: '文案撰寫', toolIds: ['tone-rewrite'] },
    { label: '多渠道分發', toolIds: ['crosspost'] },
  ],
  'media-production': [
    { label: '圖片生成與精修', toolIds: ['image-studio'] },
    { label: '腳本與提示詞', toolIds: ['script-storyboard', 'ai-video-prompt', 'cantonese-vo-prompt'] },
    { label: '影片生成', toolIds: ['video-generator', 'cinematic-video', 'illusion'] },
    { label: '影片後製', toolIds: ['lip-sync', 'video-upscaler', 'video-modifier'] },
  ],
  'quote-delivery': [
    { label: '報價拆項', toolIds: ['quote-event', 'quote-web'] },
    { label: '簽署與跟進', toolIds: ['quote-esign'] },
  ],
};

export const TOOLS_CENTER_CATEGORY_BY_TOOL: Record<string, ToolsCenterCategoryId> = Object.fromEntries(
  Object.entries(TOOLS_CENTER_TOOL_IDS_BY_CATEGORY).flatMap(([categoryId, toolIds]) =>
    toolIds.map((toolId) => [toolId, categoryId]),
  ),
) as Record<string, ToolsCenterCategoryId>;

/** 改分類名前的舊網址 id，轉到新 id，避免舊書籤落到總覽。 */
const LEGACY_CATEGORY_IDS: Record<string, ToolsCenterCategoryId> = {
  marketing: 'copy-distribution',
  'event-planning': 'quote-delivery',
  'video-production': 'media-production',
};

export function resolveLegacyToolsCenterCategoryId(
  value: string | undefined,
): ToolsCenterCategoryId | undefined {
  return value ? LEGACY_CATEGORY_IDS[value] : undefined;
}

export function isToolsCenterCategoryId(value: string | undefined): value is ToolsCenterCategoryId {
  return Boolean(value) && TOOLS_CENTER_CATEGORIES.some((category) => category.id === value);
}

/**
 * 給側欄用：目前開啟的是分類頁或某個工具頁時，都回傳對應分類；
 * 總覽、探索視角或未知工具則回傳 `home`。
 */
export function toolsCenterCategoryIdForSubModule(subModule: string | undefined): ToolsCenterRoute {
  if (!subModule || subModule === 'home') return 'home';
  if (isToolsCenterCategoryId(subModule)) return subModule;
  const legacy = resolveLegacyToolsCenterCategoryId(subModule);
  if (legacy) return legacy;
  return TOOLS_CENTER_CATEGORY_BY_TOOL[subModule] ?? 'home';
}
