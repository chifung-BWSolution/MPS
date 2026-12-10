import { Suspense, useState, type ReactNode } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';

import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import { lazyNamed } from '@/lib/lazyNamed';
import { useWindowHash } from '@/hooks/useWindowHash';
import {
  filmPromptRouteConfig,
  isFilmPromptResultView,
  type FilmPromptKind,
} from '@/lib/filmPromptRoute';
import { ToolHeaderActionsContext } from '../ToolHeaderActions';
import { ToolHostContext } from '../ToolHostContext';

const StoryboardPromptTool = lazyNamed(
  () => import('../storyboard-prompt/StoryboardPromptTool'),
  'StoryboardPromptTool',
);
const VideoPromptTool = lazyNamed(() => import('../video-prompt/VideoPromptTool'), 'VideoPromptTool');
const VoPromptTool = lazyNamed(() => import('../vo-prompt/VoPromptTool'), 'VoPromptTool');

export interface FilmPromptPageMeta {
  subModule: string;
  title: string;
  subtitle: string;
}

/** 三個分鏡／聲演工具的標題與說明；工具中心與影片製作共用同一份文案。 */
export const FILM_PROMPT_PAGE_META: Record<FilmPromptKind, FilmPromptPageMeta> = {
  storyboard: {
    subModule: 'script-storyboard',
    title: '腳本分鏡生成',
    subtitle:
      '把一段靈感展開成可修改的港式分鏡，確認後直接帶去分鏡提示詞。只生成分鏡文字，不生成影片。',
  },
  video: {
    subModule: 'ai-video-prompt',
    title: '分鏡提示詞生成',
    subtitle:
      '把腳本拆成有序鏡頭，輸出可貼到影片模型（兼容 Higgsfield）的完整與精簡英文提示詞，並附繁體中文摘要與品質檢查。只生成提示詞，不生成影片。',
  },
  vo: {
    subModule: 'cantonese-vo-prompt',
    title: '聲演提示詞生成',
    subtitle:
      '為單人廣東話旁白加上 ElevenLabs Eleven v3 聲演標籤，原句保持不變。只生成提示詞，不生成音檔；標籤效果需在平台實測。',
  },
};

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

/**
 * 分鏡／聲演提示詞工具頁（含頁首與結果頁切換）。
 *
 * 同一個元件同時服務兩個入口：
 * - 工具中心：`hostModule="tools-center"`，頁首 kicker 為「工具中心」
 * - 影片製作：`hostModule="video"`，原地打開，網址是 `#video/<工具>`
 *   （確認分鏡帶去下一步也留在影片製作，不會跳去工具中心）
 */
export function FilmPromptToolPage({
  kind,
  hostModule = 'tools-center',
  kicker = '工具中心',
}: {
  kind: FilmPromptKind;
  hostModule?: string;
  kicker?: string;
}) {
  const { layoutTheme } = useApp();
  const [headerActionsEl, setHeaderActionsEl] = useState<HTMLDivElement | null>(null);
  const hash = useWindowHash();
  const meta = FILM_PROMPT_PAGE_META[kind];
  const baseHash = filmPromptRouteConfig(kind, hostModule).baseHash;
  const resultView = isFilmPromptResultView(meta.subModule, hash, hostModule);

  const backToCompose = () => {
    if (typeof window === 'undefined') return;
    if (window.location.hash !== baseHash) {
      window.location.hash = baseHash;
    }
    try {
      window.scrollTo({ top: 0, behavior: 'auto' });
    } catch {
      /* ignore */
    }
  };

  const renderTool = () => {
    switch (kind) {
      case 'storyboard':
        return <StoryboardPromptTool />;
      case 'video':
        return <VideoPromptTool />;
      default:
        return <VoPromptTool />;
    }
  };

  return (
    <ToolHostContext.Provider value={{ module: hostModule }}>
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
              kicker={kicker}
              title={meta.title}
              description={meta.subtitle}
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
                <h1 className="text-[32px] font-bold tracking-tight">{meta.title}</h1>
                <p className="mt-1 text-[14px] text-muted-foreground">{meta.subtitle}</p>
              </div>
              {/* 工具自己的提示文字／模型用量／歷史紀錄按鈕都由 ToolHeaderActions portal 到這裡 */}
              <div
                ref={setHeaderActionsEl}
                className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-3 empty:hidden"
              />
            </div>
          )}
          <ToolSuspense>{renderTool()}</ToolSuspense>
        </div>
      </ToolHeaderActionsContext.Provider>
    </ToolHostContext.Provider>
  );
}
