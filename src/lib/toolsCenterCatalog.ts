/**
 * 工具中心的兩層目錄：
 * - 左側只顯示四個二級分類，工具不再作為第三層選單。
 * - 工具卡片仍然導向原本的 `#tools-center/<tool-id>`，不改任何工具網址。
 */
export const TOOLS_CENTER_CATEGORIES = [
  {
    id: 'website-ops',
    label: '網站營運',
    description: '由建站、上線到搜尋能見度，把網站營運收進同一條流程。',
    dotClass: 'bg-blue-500',
  },
  {
    id: 'marketing',
    label: '市場營銷',
    description: '從選題、文案到跨平台發佈，讓每一份內容更快到位。',
    dotClass: 'bg-rose-500',
  },
  {
    id: 'event-planning',
    label: '活動策劃',
    description: '把活動與開發報價拆得清楚，交得快、也算得準。',
    dotClass: 'bg-amber-500',
  },
  {
    id: 'video-production',
    label: '影片製作',
    description: '從腳本、分鏡到聲演提示詞，沿著創作流程往下走。',
    dotClass: 'bg-violet-500',
  },
] as const;

export type ToolsCenterCategoryId = (typeof TOOLS_CENTER_CATEGORIES)[number]['id'];
export type ToolsCenterCategory = (typeof TOOLS_CENTER_CATEGORIES)[number];
export type ToolsCenterRoute = ToolsCenterCategoryId | 'home';

/**
 * 工具與分類的唯一對應表。工具本身的顯示名稱仍由 `mainMenuItems` 提供，
 * 這裡只決定它出現在哪一張分類卡片牆。
 */
export const TOOLS_CENTER_TOOL_IDS_BY_CATEGORY: Record<ToolsCenterCategoryId, readonly string[]> = {
  'website-ops': ['readdy-framer', 'alt-pilot'],
  marketing: ['social-automation', 'crosspost', 'tone-rewrite'],
  'event-planning': ['quote-event', 'quote-web', 'quote-esign'],
  'video-production': [
    'script-storyboard',
    'ai-video-prompt',
    'cantonese-vo-prompt',
    // 2026-12-14 上架的 AI 影片工坊（九個工具，共用一份實作與同一條模型鏈）
    'video-generator',
    'cinematic-video',
    'illusion',
    'lip-sync',
    'video-upscaler',
    'video-modifier',
    'clip-editor',
    'lights-color',
    'project-editor',
  ],
};

export const TOOLS_CENTER_CATEGORY_BY_TOOL: Record<string, ToolsCenterCategoryId> = Object.fromEntries(
  Object.entries(TOOLS_CENTER_TOOL_IDS_BY_CATEGORY).flatMap(([categoryId, toolIds]) =>
    toolIds.map((toolId) => [toolId, categoryId]),
  ),
) as Record<string, ToolsCenterCategoryId>;

export function isToolsCenterCategoryId(value: string | undefined): value is ToolsCenterCategoryId {
  return Boolean(value) && TOOLS_CENTER_CATEGORIES.some((category) => category.id === value);
}

/**
 * 給側欄用：目前開啟的是分類頁或某個工具頁時，都回傳對應分類；
 * 總覽或未知工具則回傳 `home`（不是側欄項目，所以不會有 active）。
 */
export function toolsCenterCategoryIdForSubModule(subModule: string | undefined): ToolsCenterRoute {
  if (!subModule || subModule === 'home') return 'home';
  if (isToolsCenterCategoryId(subModule)) return subModule;
  return TOOLS_CENTER_CATEGORY_BY_TOOL[subModule] ?? 'home';
}