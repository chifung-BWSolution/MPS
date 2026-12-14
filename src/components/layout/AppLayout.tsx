import { ReactNode, useEffect } from 'react';
import { useApp } from '@/context/AppContext';
import { Sidebar } from './Sidebar';
import { TopNav } from './TopNav';
import { GlobalNav, FOCUS_TOOLS_SEARCH_EVENT } from './GlobalNav';
import { ToolsWorkspaceBar } from './ToolsWorkspaceBar';
import { FloatingFeedbackDock } from '@/components/feedback/FloatingFeedbackDock';

interface AppLayoutProps {
  children: ReactNode;
}

/** 現代版面的全局導航列高度；寫進 CSS 變數讓所有固定欄與 sticky 區塊對齊。 */
const GLOBAL_NAV_HEIGHT = 44;

export function AppLayout({ children }: AppLayoutProps) {
  const { sidebarCollapsed, layoutTheme, currentModule, navigateTo } = useApp();
  const isModern = layoutTheme === 'modern';
  // 工具中心是獨立工作區：自己的深色一級列取代模組列，但列高與 MPS 一致。
  const isToolsWorkspace = isModern && currentModule === 'tools-center';

  // 經典版面沒有全局導航列，高度歸零；版面切換時所有 top/height 計算跟著改。
  useEffect(() => {
    document.documentElement.style.setProperty(
      '--app-globalnav-h',
      isModern ? `${GLOBAL_NAV_HEIGHT}px` : '0px',
    );
    return () => {
      document.documentElement.style.setProperty('--app-globalnav-h', '0px');
    };
  }, [isModern]);

  // ⌘K 直接進工具中心並把游標放進搜尋框，不再另外開一個浮動面板。
  useEffect(() => {
    if (!isModern) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      if (currentModule !== 'tools-center') {
        navigateTo('tools-center', 'home');
      }
      window.setTimeout(() => window.dispatchEvent(new Event(FOCUS_TOOLS_SEARCH_EVENT)), 80);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModern, currentModule, navigateTo]);

  return (
    <div className={isModern ? 'min-h-screen bg-[#f4f8fb]' : 'min-h-screen bg-[#f5f8fc]'}>
      <FloatingFeedbackDock />
      {isModern && <GlobalNav />}
      {isToolsWorkspace ? <ToolsWorkspaceBar /> : <TopNav modulesOnly={isModern} />}
      <Sidebar />
      <main
        className={`pt-[var(--app-top-h)] min-h-screen transition-all duration-200 ${
          sidebarCollapsed
            ? 'pl-[60px]'
            : isModern
              ? 'pl-[224px]'
              : 'pl-[220px]'
        }`}
      >
        <div className={isModern ? 'px-[26px] pb-11 pt-5' : 'p-6'}>
          <div className={isModern ? 'm-wrap' : undefined}>{children}</div>
        </div>
      </main>
    </div>
  );
}
