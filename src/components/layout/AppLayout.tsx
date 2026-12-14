import { ReactNode, useCallback, useEffect, useState } from 'react';
import { useApp } from '@/context/AppContext';
import { Sidebar } from './Sidebar';
import { TopNav } from './TopNav';
import { GlobalNav } from './GlobalNav';
import { ToolsPalette } from '@/components/tools-center/ToolsPalette';
import { FloatingFeedbackDock } from '@/components/feedback/FloatingFeedbackDock';

interface AppLayoutProps {
  children: ReactNode;
}

/** 現代版面的全局導航列高度；寫進 CSS 變數讓所有固定欄與 sticky 區塊對齊。 */
const GLOBAL_NAV_HEIGHT = 56;

export function AppLayout({ children }: AppLayoutProps) {
  const { sidebarCollapsed, layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const [toolsOpen, setToolsOpen] = useState(false);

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

  const closeTools = useCallback(() => setToolsOpen(false), []);

  // 切回經典版面時面板沒有宿主，狀態一併收掉，免得以後切回現代時又彈開。
  useEffect(() => {
    if (!isModern) setToolsOpen(false);
  }, [isModern]);

  // ⌘K / Ctrl+K 由版面統一接管，任何模組內都能叫出工具面板。
  useEffect(() => {
    if (!isModern) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      setToolsOpen((open) => !open);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModern]);

  return (
    <div className={isModern ? 'min-h-screen bg-[#f4f8fb]' : 'min-h-screen bg-[#f5f8fc]'}>
      <FloatingFeedbackDock />
      {isModern && (
        <GlobalNav toolsOpen={toolsOpen} onToggleTools={() => setToolsOpen((open) => !open)} />
      )}
      <TopNav modulesOnly={isModern} />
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
      {isModern && <ToolsPalette open={toolsOpen} onClose={closeTools} />}
    </div>
  );
}
