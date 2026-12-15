import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import { useAuth } from '@/context/AuthContext';
import { canAccessSettings } from '@/lib/permissions';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { filmPromptKindForSubModule } from '@/lib/filmPromptRoute';
import { CROSSPOST_BASE_HASH, isCrosspostResultView } from '@/lib/crosspostRoute';
import { isToolsCenterCategoryId, TOOLS_CENTER_CATEGORY_BY_TOOL } from '@/lib/toolsCenterCatalog';
import { VIDEO_STUDIO_TOOL_BY_ID, isVideoStudioToolId } from '@/lib/videoStudio';
import { recordRecentTool } from '@/lib/toolsCenterRecent';
import { lazyNamed } from '@/lib/lazyNamed';
import { useWindowHash } from '@/hooks/useWindowHash';
import { ToolHeaderActionsContext } from './ToolHeaderActions';
import { ToolsCenterCatalog, type ToolsCenterPreset } from './ToolsCenterCatalog';
import { FilmPromptToolPage } from './film-prompt/FilmPromptToolPage';

const ToolsModule = lazyNamed(() => import('@/components/tools/ToolsModule'), 'ToolsModule');
const TrainingModule = lazyNamed(() => import('@/components/training/TrainingModule'), 'TrainingModule');
const AiCaptionTool = lazyNamed(() => import('./AiCaptionTool'), 'AiCaptionTool');
const AltPilotPage = lazyNamed(() => import('./alt-pilot/AltPilotPage'), 'AltPilotPage');
const CrosspostModule = lazyNamed(() => import('./crosspost/CrosspostModule'), 'CrosspostModule');
const PromptLibrary = lazyNamed(() => import('./PromptLibrary'), 'PromptLibrary');
const ReaddyFramerWorkbench = lazyNamed(() => import('./readdy-framer/ReaddyFramerWorkbench'), 'ReaddyFramerWorkbench');
const ContentAutomationCenter = lazyNamed(() => import('./content/ContentAutomationCenter'), 'ContentAutomationCenter');
const SeoRadarTool = lazyNamed(() => import('./seo-radar/SeoRadarTool'), 'SeoRadarTool');
const HotspotRadarTool = lazyNamed(() => import('./hotspot-radar/HotspotRadarTool'), 'HotspotRadarTool');
const CopyStudioTool = lazyNamed(() => import('./copy-studio/CopyStudioTool'), 'CopyStudioTool');
const QuoteEventTool = lazyNamed(() => import('./quote-event/QuoteEventTool'), 'QuoteEventTool');
const QuoteWebTool = lazyNamed(() => import('./quote-web/QuoteWebTool'), 'QuoteWebTool');
const QuoteEsignTool = lazyNamed(() => import('./quote-esign/QuoteEsignTool'), 'QuoteEsignTool');
const ImageStudioTool = lazyNamed(
  () => import('./image-studio/ImageStudioTool'),
  'ImageStudioTool',
);
const VideoStudioTool = lazyNamed(
  () => import('./video-studio/VideoStudioTool'),
  'VideoStudioTool',
);

function ToolFallback() {
  return (
    <div className="flex items-center gap-2 text-[14px] text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />
      正在開啟工具…
    </div>
  );
}

function ToolSuspense({ children }: { children: ReactNode }) {
  return <Suspense fallback={<ToolFallback />}>{children}</Suspense>;
}

/** 社媒自動化營運是管理員 Demo。其他身份直接改去公開工具，避免網址還能打開。 */
function AdminOnlySocialAutomation() {
  const { navigateTo } = useApp();
  const { systemUser, loading } = useAuth();
  const allowed = canAccessSettings(systemUser?.role);

  useEffect(() => {
    if (loading || allowed) return;
    navigateTo('tools-center', 'alt-pilot');
  }, [allowed, loading, navigateTo]);

  if (loading || !allowed) return null;
  return <ContentAutomationCenter />;
}

export function ToolsCenterModule({ subModule }: { subModule?: string }) {
  const { layoutTheme } = useApp();
  const [headerActionsEl, setHeaderActionsEl] = useState<HTMLDivElement | null>(null);
  const hash = useWindowHash();
  // 分鏡／聲演工具由共用頁面元件負責（工具中心與影片製作同一份實作）。
  const filmPromptKind = filmPromptKindForSubModule(subModule);
  // 跨平台一稿多發也有獨立結果頁，同樣收起大標題，把「返回編輯」放到左上角。
  const resultView = subModule === 'crosspost' && isCrosspostResultView(hash);

  const resultBackHash = resultView ? CROSSPOST_BASE_HASH : null;

  const backToCompose = () => {
    if (!resultBackHash || typeof window === 'undefined') return;
    if (window.location.hash !== resultBackHash) {
      window.location.hash = resultBackHash;
    }
    try {
      window.scrollTo({ top: 0, behavior: 'auto' });
    } catch {
      /* ignore */
    }
  };

  // 二級目錄：總覽、四個橫切視角與四個場景使用同一套卡片牆；工具頁仍然走原本的 id。
  const catalogCategoryId = isToolsCenterCategoryId(subModule) ? subModule : undefined;
  const preset: ToolsCenterPreset | undefined =
    subModule === 'ai-tools' ? 'ai'
    : subModule === 'tools-favorites' ? 'favorites'
    : subModule === 'tools-new' ? 'new'
    : subModule === 'tools-recent' ? 'recent'
    : undefined;

  // 側欄「最近使用」的來源：真的開啟過目錄裡的工具才記錄，總覽與分類頁不算。
  useEffect(() => {
    if (!subModule || !(subModule in TOOLS_CENTER_CATEGORY_BY_TOOL)) return;
    recordRecentTool(subModule);
  }, [subModule]);

  if (!subModule || subModule === 'home' || catalogCategoryId || preset) {
    return <ToolsCenterCatalog categoryId={catalogCategoryId} preset={preset} />;
  }

  if (filmPromptKind) {
    return <FilmPromptToolPage kind={filmPromptKind} hostModule="tools-center" kicker="工具中心" />;
  }

  if (subModule === 'social-automation') {
    return <ToolSuspense><AdminOnlySocialAutomation /></ToolSuspense>;
  }

  if (subModule === 'alt-pilot') {
    return <ToolSuspense><AltPilotPage /></ToolSuspense>;
  }

  if (subModule === 'readdy-framer') {
    return <ToolSuspense><ReaddyFramerWorkbench /></ToolSuspense>;
  }

  if (subModule === 'seo-radar') {
    return <ToolSuspense><SeoRadarTool /></ToolSuspense>;
  }

  if (subModule === 'hotspot-radar') {
    return <ToolSuspense><HotspotRadarTool /></ToolSuspense>;
  }

  if (subModule === 'quote-event') {
    return <ToolSuspense><QuoteEventTool /></ToolSuspense>;
  }

  if (subModule === 'quote-web') {
    return <ToolSuspense><QuoteWebTool /></ToolSuspense>;
  }

  if (subModule === 'quote-esign') {
    return <ToolSuspense><QuoteEsignTool /></ToolSuspense>;
  }

  const getTitle = () => {
    // AI 影片工坊：九個工具共用一個頁面骨架，標題與說明由工具定義提供。
    if (isVideoStudioToolId(subModule)) {
      const tool = VIDEO_STUDIO_TOOL_BY_ID[subModule];
      return { title: `${tool.name} · ${tool.zhName}`, subtitle: tool.description };
    }
    switch (subModule) {
      case 'seo-radar': return { title: 'SEO 雷達', subtitle: '依據近 28 日搜尋數據，區分優先優化與表現下滑的搜尋詞，並建議先檢視現有頁面。' };
      case 'hotspot-radar': return { title: '熱點雷達', subtitle: '按領域整理有原帖、有事實、可直接動筆的選題；今日可開稿優先。' };
      case 'ai-keyword': return { title: 'AI 關鍵字生成器', subtitle: '一鍵生成 SEO 關鍵字並自動分級。' };
      case 'ai-title': return { title: 'AI SEO標題生成器', subtitle: '根據關鍵字生成優化的 SEO 標題。' };
      case 'crosspost': return { title: 'AI跨平台一稿多發', subtitle: '寫下活動重點，按年齡、性別與關注選擇受眾，並選行動號召或自行填寫。同步產出 IG、FB、Threads、小紅書與 eDM 五個版本，並標示字數上限與 Hashtag 建議。' };
      case 'ai-caption': return { title: 'AI 圖片說明生成', subtitle: '上傳圖片，自動生成 Alt Text、標題及 SEO 描述。' };
      case 'tone-rewrite': return { title: 'AI文案工坊', subtitle: '兩個子工具：文案多角度轉寫（廣告切角 A/B 矩陣）與語氣校對改寫（港式）；先把賣點轉成多角度版本，再把文字改對。' };
      case 'image-studio': return { title: 'AI 圖片精修台', subtitle: '背景編輯、局部精修、超清放大、光影重打、風格轉換、人像精修與智慧擴圖，在同一個工作台完成。' };
      case 'prompt-library': return { title: 'Prompt 資料庫', subtitle: '儲存、分類及重用 AI 提示詞，支持標籤及公開/私人設定。' };
      case 'templates': return { title: '模板庫', subtitle: '管理報價模板、eDM 模板及工作範本。' };
      case 'training-modules': return { title: '培訓模組', subtitle: '推薦資源、分類篩選及角色對應培訓內容。' };
      case 'training-progress': return { title: '培訓進度追蹤', subtitle: '查看個人培訓進度、完成率及分數記錄。' };
      default: return { title: 'AI 關鍵字生成器', subtitle: '一鍵生成 SEO 關鍵字並自動分級。' };
    }
  };

  const { title, subtitle } = getTitle();

  const renderContent = () => {
    switch (subModule) {
      case 'ai-keyword':
        return <ToolsModule subModule="seo-keyword-ai" />;
      case 'ai-title':
        return <ToolsModule subModule="seo-title-ai" />;
      case 'crosspost':
        return <CrosspostModule />;
      case 'ai-caption':
        return <AiCaptionTool />;
      case 'tone-rewrite':
        return <CopyStudioTool />;
      case 'image-studio':
        return <ImageStudioTool />;
      case 'video-generator':
      case 'cinematic-video':
      case 'illusion':
      case 'lip-sync':
      case 'video-upscaler':
      case 'video-modifier':
      case 'clip-editor':
      case 'lights-color':
      case 'project-editor':
        return <VideoStudioTool toolId={subModule} />;
      case 'prompt-library':
        return <PromptLibrary />;
      case 'templates':
        return <ToolsModule subModule="templates" />;
      case 'training-modules':
        return <TrainingModule subModule="modules" />;
      case 'training-progress':
        return <TrainingModule subModule="progress" />;
      default:
        return <ToolsModule subModule="seo-keyword-ai" />;
    }
  };

  return (
    <ToolHeaderActionsContext.Provider value={headerActionsEl}>
      <div className="space-y-6">
        {resultView ? (
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <button
              type="button"
              onClick={backToCompose}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border bg-white px-2.5 text-[12px] font-medium text-[#0d1a2d]/80 transition-colors hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700"
            >
              <ArrowLeft size={13} />
              返回編輯
            </button>
            <div
              ref={setHeaderActionsEl}
              className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-3 empty:hidden"
            />
          </div>
        ) : layoutTheme === 'modern' ? (
          <PageHero
            kicker="工具中心"
            title={title}
            description={subtitle}
            actions={
              <div
                ref={setHeaderActionsEl}
                className="flex flex-wrap items-center justify-end gap-2 empty:hidden"
              />
            }
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div className="min-w-0">
              <h1 className="text-[32px] font-bold tracking-tight">{title}</h1>
              <p className="mt-1 text-[14px] text-muted-foreground">{subtitle}</p>
            </div>
            {/* 工具自己的提示文字／模型用量／歷史紀錄按鈕都由 ToolHeaderActions portal 到這裡 */}
            <div
              ref={setHeaderActionsEl}
              className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-3 empty:hidden"
            />
          </div>
        )}
        <ToolSuspense>{renderContent()}</ToolSuspense>
      </div>
    </ToolHeaderActionsContext.Provider>
  );
}
