import {
  FileCheck2,
  FileCode2,
  FileSignature,
  Film,
  Frame,
  Layers3,
  Mic2,
  PenLine,
  ScanLine,
  ScrollText,
  Share2,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Wrench,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/**
 * 生命週期狀態。工具只能落在其中一種，代表它現在能不能用。
 * 「AI 能力」不是狀態，而是另一個獨立布林（`ai`），否則
 * 「已上線的 AI 工具」這種交集條件永遠篩不出來。
 */
export type ToolsCenterLifecycleStatus = 'new' | 'demo' | 'live';

export interface ToolsCenterToolMeta {
  /** 卡片名稱下方的類型，例如「網站建置 · Framer」。 */
  subtitle: string;
  /** 兩行以內的用途說明；實際顯示由卡片截斷。 */
  description: string;
  icon: LucideIcon;
  /** 使用現有 Tailwind 50/600 色階，不新增設計 token。 */
  iconClass: string;
  /** 生命週期：新上架／Demo／已上線。 */
  status: ToolsCenterLifecycleStatus;
  /** 是否具備 AI 能力；與狀態互不影響，可自由交集。 */
  ai: boolean;
  /** 排序用的上架／更新日（YYYY-MM-DD）。 */
  updatedAt: string;
  /** 卡片頁腳顯示用；之後若接真實目錄資料，可改由資料源提供。 */
  updatedLabel: string;
}

export const TOOLS_CENTER_TOOL_META: Record<string, ToolsCenterToolMeta> = {
  'readdy-framer': {
    subtitle: '網站建置 · Framer',
    description: '把 Readdy 版面轉成可維護的 Framer 頁面；分析、選頁、預覽與寫入一次完成。',
    icon: Frame,
    iconClass: 'bg-blue-50 text-blue-600',
    status: 'live',
    ai: false,
    updatedAt: '2026-12-08',
    updatedLabel: '12 月 8 日更新',
  },
  'alt-pilot': {
    subtitle: 'SEO · 圖片優化',
    description: '掃描網站圖片，生成 ALT 建議，經逐張核對後按站點與連接回填。',
    icon: ScanLine,
    iconClass: 'bg-teal-50 text-teal-600',
    status: 'live',
    ai: true,
    updatedAt: '2026-12-07',
    updatedLabel: '12 月 7 日更新',
  },
  'social-automation': {
    subtitle: '內容營運 · 排程發佈',
    description: '從選題、排期到審批發佈，集中管理網站與社媒的內容待辦。',
    icon: Share2,
    iconClass: 'bg-rose-50 text-rose-600',
    status: 'demo',
    ai: false,
    updatedAt: '2026-12-07',
    updatedLabel: '12 月 7 日更新',
  },
  crosspost: {
    subtitle: '社群文案 · 多平台',
    description: '一份素材，同步產出 IG、FB、Threads、小紅書與 eDM 版本，字數與標籤一次到位。',
    icon: Layers3,
    iconClass: 'bg-blue-50 text-blue-600',
    status: 'live',
    ai: true,
    updatedAt: '2026-12-06',
    updatedLabel: '12 月 6 日更新',
  },
  'tone-rewrite': {
    subtitle: '廣告文案 · 香港用字',
    description: '用多角度轉寫拆出廣告切角，或用港式語氣校對把文字改對。',
    icon: PenLine,
    iconClass: 'bg-violet-50 text-violet-600',
    status: 'live',
    ai: true,
    updatedAt: '2026-12-05',
    updatedLabel: '12 月 5 日更新',
  },
  'quote-event': {
    subtitle: '活動報價 · BWL',
    description: '整理 BWL 活動項目、價目表與 AI 拆項，輸出可直接交付的報價文件。',
    icon: FileCheck2,
    iconClass: 'bg-amber-50 text-amber-600',
    status: 'live',
    ai: true,
    updatedAt: '2026-12-03',
    updatedLabel: '12 月 3 日更新',
  },
  'quote-web': {
    subtitle: '開發報價 · BWT',
    description: '把網站與系統開發項目收成清單，附成本明細與 PDF 報價。',
    icon: FileCode2,
    iconClass: 'bg-cyan-50 text-cyan-600',
    status: 'live',
    ai: true,
    updatedAt: '2026-12-03',
    updatedLabel: '12 月 3 日更新',
  },
  'quote-esign': {
    subtitle: '報價簽署 · 交付',
    description: '集中處理已發出報價的待辦：補章、作廢、新版本、關聯專案與轉發票。',
    icon: FileSignature,
    iconClass: 'bg-emerald-50 text-emerald-600',
    status: 'new',
    ai: false,
    updatedAt: '2026-12-10',
    updatedLabel: '12 月 10 日更新',
  },
  'script-storyboard': {
    subtitle: '腳本 · 分鏡',
    description: '把一段靈感展開成可修改的港式分鏡，確認後直接帶去拆鏡。',
    icon: ScrollText,
    iconClass: 'bg-indigo-50 text-indigo-600',
    status: 'new',
    ai: true,
    updatedAt: '2026-12-08',
    updatedLabel: '12 月 8 日更新',
  },
  'ai-video-prompt': {
    subtitle: 'AI 影片 · 提示詞',
    description: '把腳本拆成有序鏡頭，輸出可貼到影片模型的完整與精簡英文提示詞。',
    icon: Film,
    iconClass: 'bg-violet-50 text-violet-600',
    status: 'new',
    ai: true,
    updatedAt: '2026-12-04',
    updatedLabel: '12 月 4 日更新',
  },
  'cantonese-vo-prompt': {
    subtitle: '廣東話 · 聲演',
    description: '為單人廣東話旁白加上 Eleven v3 聲演標籤，原句保持不變。',
    icon: Mic2,
    iconClass: 'bg-rose-50 text-rose-600',
    status: 'new',
    ai: true,
    updatedAt: '2026-12-04',
    updatedLabel: '12 月 4 日更新',
  },
  // ── AI 影片工坊（2026-12-14）：九個工具共用 video-studio 一條模型鏈 ──
  'video-generator': {
    subtitle: '影片製作 · 文字生成',
    description: '用一段場景描述生成 3–10 秒短片；先試 Magnific，欠費才降級到 Gemini、Grok。',
    icon: Sparkles,
    iconClass: 'bg-sky-50 text-sky-600',
    status: 'new',
    ai: true,
    updatedAt: '2026-12-14',
    updatedLabel: '12 月 14 日上架',
  },
  'cinematic-video': {
    subtitle: '影片製作 · 電影感鏡頭',
    description: '把鏡頭語言、色調與光影寫成結構化提示詞，生成帶電影感的短鏡頭。',
    icon: Film,
    iconClass: 'bg-amber-50 text-amber-600',
    status: 'new',
    ai: true,
    updatedAt: '2026-12-14',
    updatedLabel: '12 月 14 日上架',
  },
  illusion: {
    subtitle: '影片製作 · 圖生影片',
    description: '上傳主視覺或產品圖，讓模型用它當第一幀動起來，輸出短片。',
    icon: Layers3,
    iconClass: 'bg-teal-50 text-teal-600',
    status: 'new',
    ai: true,
    updatedAt: '2026-12-14',
    updatedLabel: '12 月 14 日上架',
  },
  'lip-sync': {
    subtitle: '影片製作 · 口型同步',
    description: '人像影片配配音檔，換嘴型對台詞；目前只有 Magnific 的 Latent Sync 接手。',
    icon: Mic2,
    iconClass: 'bg-rose-50 text-rose-600',
    status: 'new',
    ai: true,
    updatedAt: '2026-12-14',
    updatedLabel: '12 月 14 日上架',
  },
  'video-upscaler': {
    subtitle: '影片製作 · 畫質增強',
    description: '把 480p／720p 素材升到 720p–4K，可補幀、加細節與底片顆粒。',
    icon: ScanLine,
    iconClass: 'bg-cyan-50 text-cyan-600',
    status: 'new',
    ai: true,
    updatedAt: '2026-12-14',
    updatedLabel: '12 月 14 日上架',
  },
  'video-modifier': {
    subtitle: '影片製作 · 影片修改',
    description: '用文字指令改現有影片的元素或風格；Magnific Happy Horse 影片編輯優先，Grok 備援。',
    icon: SlidersHorizontal,
    iconClass: 'bg-indigo-50 text-indigo-600',
    status: 'new',
    ai: true,
    updatedAt: '2026-12-14',
    updatedLabel: '12 月 14 日上架',
  },
  'clip-editor': {
    subtitle: '影片製作 · 單片段',
    description: '在瀏覽器算裁剪區間與時長；輸出成片要接剪輯服務，目前標明未接。',
    icon: Scissors,
    iconClass: 'bg-emerald-50 text-emerald-600',
    status: 'demo',
    ai: false,
    updatedAt: '2026-12-14',
    updatedLabel: '12 月 14 日上架',
  },
  'lights-color': {
    subtitle: '影片製作 · 光影調色',
    description: '用即時濾鏡預覽重打光與調色方向；逐格渲染要接影片服務，目前未接。',
    icon: Sun,
    iconClass: 'bg-yellow-50 text-yellow-600',
    status: 'demo',
    ai: false,
    updatedAt: '2026-12-14',
    updatedLabel: '12 月 14 日上架',
  },
  'project-editor': {
    subtitle: '影片製作 · 多片段',
    description: '排片段順序、整理可交付的剪輯清單；自動輸出成片還沒接。',
    icon: Frame,
    iconClass: 'bg-blue-50 text-blue-600',
    status: 'demo',
    ai: false,
    updatedAt: '2026-12-14',
    updatedLabel: '12 月 14 日上架',
  },
};

const FALLBACK_META: ToolsCenterToolMeta = {
  subtitle: '工具中心',
  description: '此工具暫時沒有目錄說明，仍可開啟使用。',
  icon: Wrench,
  iconClass: 'bg-slate-50 text-slate-600',
  status: 'live',
  ai: false,
  updatedAt: '1970-01-01',
  updatedLabel: '已上線',
};

export function getToolMeta(toolId: string): ToolsCenterToolMeta {
  return TOOLS_CENTER_TOOL_META[toolId] ?? FALLBACK_META;
}