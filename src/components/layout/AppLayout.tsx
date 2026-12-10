import { ReactNode } from 'react';
import { useApp } from '@/context/AppContext';
import { Sidebar } from './Sidebar';
import { TopNav } from './TopNav';
import { FloatingFeedbackDock } from '@/components/feedback/FloatingFeedbackDock';

interface AppLayoutProps {
  children: ReactNode;
}

export function AppLayout({ children }: AppLayoutProps) {
  const { sidebarCollapsed, layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';

  return (
    <div className={isModern ? 'min-h-screen bg-[#f4f8fb]' : 'min-h-screen bg-[#f5f8fc]'}>
      <FloatingFeedbackDock />
      <TopNav />
      <Sidebar />
      <main
        className={`pt-[calc(48px+var(--app-banner-h))] min-h-screen transition-all duration-200 ${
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
