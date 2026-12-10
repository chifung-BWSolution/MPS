import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import { useAuth } from '@/context/AuthContext';
import { canAccessSettings } from '@/lib/permissions';
import { ArrowLeft, Loader2 } from 'lucide-react';
import {
  filmPromptKindForSubModule,
  filmPromptRouteConfig,
  isFilmPromptResultView,
} from '@/lib/filmPromptRoute';
import { CROSSPOST_BASE_HASH, isCrosspostResultView } from '@/lib/crosspostRoute';
import { isToolsCenterCategoryId } from '@/lib/toolsCenterCatalog';
import { lazyNamed } from '@/lib/lazyNamed';
import { ToolHeaderActionsContext } from './ToolHeaderActions';
import { ToolsCenterCatalog } from './ToolsCenterCatalog';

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
const StoryboardPromptTool = lazyNamed(() => import('./storyboard-prompt/StoryboardPromptTool'), 'StoryboardPromptTool');
const VideoPromptTool = lazyNamed(() => import('./video-prompt/VideoPromptTool'), 'VideoPromptTool');
const VoPromptTool = lazyNamed(() => import('./vo-prompt/VoPromptTool'), 'VoPromptTool');
const QuoteEventTool = lazyNamed(() => import('./quote-event/QuoteEventTool'), 'QuoteEventTool');
const QuoteWebTool = lazyNamed(() => import('./quote-web/QuoteWebTool'), 'QuoteWebTool');
const QuoteEsignTool = lazyNamed(() => import('./quote-esign/QuoteEsignTool'), 'QuoteEsignTool');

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

/** 結果頁會收起大標題，所以要跟著 hash（`?result=`）重新渲染。 */
function useCurrentHash(): string {
  const [hash, setHash] = useState(() => (typeof window === 'undefined' ? '' : window.location.hash));
  useEffect(() => {
    const sync = () => setHash(window.location.hash);
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  return hash;
}

export function ToolsCenterModule({ subModule }: { subModule?: string }) {
  const { layoutTheme } = useApp();
  const [headerActionsEl, setHeaderActionsEl] = useState<HTMLDivElement | null>(null);
  const hash = useCurrentHash();
  // 有獨立結果頁的工具（分鏡／聲演／跨平台）收起大標題，把「返回編輯」放到左上角。
  const resultView = isFilmPromptResultView(subModule, hash)
    || (subModule === 'crosspost' && isCrosspostResultView(hash));

  const resultBackHash = (() => {
    if (!resultView) return null;
    const kind = filmPromptKindForSubModule(subModule);
    if (kind) return filmPromptRouteConfig(kind).baseHash;
    if (subModule === 'crosspost') return CROSSPOST_BASE_HASH;
    return null;
  })();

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

  // 二級目錄：總覽與四個分類使用同一套卡片牆；工具頁仍然走原本的 id。
  const catalogCategoryId = isToolsCenterCategoryId(subModule) ? subModule : undefined;
  if (!subModule || subModule === 'home' || catalogCategoryId) {
    return <ToolsCenterCatalog categoryId={catalogCategoryId} />;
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
    switch (subModule) {
      case 'seo-radar': return { title: 'SEO 雷達', subtitle: '依據近 28 日搜尋數據，區分優先優化與表現下滑的搜尋詞，並建議先檢視現有頁面。' };
      case 'hotspot-radar': return { title: '熱點雷達', subtitle: '按領域整理有原帖、有事實、可直接動筆的選題；今日可開稿優先。' };
      case 'ai-keyword': return { title: 'AI 關鍵字生成器', subtitle: '一鍵生成 SEO 關鍵字並自動分級。' };
      case 'ai-title': return { title: 'AI SEO標題生成器', subtitle: '根據關鍵字生成優化的 SEO 標題。' };
      case 'crosspost': return { title: 'AI跨平台一稿多發', subtitle: '寫下活動重點，按年齡、性別與關注選擇受眾，並選行動號召或自行填寫。同步產出 IG、FB、Threads、小紅書與 eDM 五個版本，並標示字數上限與 Hashtag 建議。' };
      case 'ai-caption': return { title: 'AI 圖片說明生成', subtitle: '上傳圖片，自動生成 Alt Text、標題及 SEO 描述。' };
      case 'tone-rewrite': return { title: 'AI文案工坊', subtitle: '兩個子工具：文案多角度轉寫（廣告切角 A/B 矩陣）與語氣校對改寫（港式）；先把賣點轉成多角度版本，再把文字改對。' };
      case 'prompt-library': return { title: 'Prompt 資料庫', subtitle: '儲存、分類及重用 AI 提示詞，支持標籤及公開/私人設定。' };
      case 'script-storyboard': return { title: '腳本分鏡生成', subtitle: '把一段靈感展開成可修改的港式分鏡，確認後直接帶去分鏡提示詞。只生成分鏡文字，不生成影片。' };
      case 'ai-video-prompt': return { title: '分鏡提示詞生成', subtitle: '把腳本拆成有序鏡頭，輸出可貼到影片模型（兼容 Higgsfield）的完整與精簡英文提示詞，並附繁體中文摘要與品質檢查。只生成提示詞，不生成影片。' };
      case 'cantonese-vo-prompt': return { title: '聲演提示詞生成', subtitle: '為單人廣東話旁白加上 ElevenLabs Eleven v3 聲演標籤，原句保持不變。只生成提示詞，不生成音檔；標籤效果需在平台實測。' };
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
      case 'prompt-library':
        return <PromptLibrary />;
      case 'script-storyboard':
        return <StoryboardPromptTool />;
      case 'ai-video-prompt':
        return <VideoPromptTool />;
      case 'cantonese-vo-prompt':
        return <VoPromptTool />;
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
