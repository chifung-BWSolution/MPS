import {
  CalendarDays,
  Images,
  LayoutDashboard,
  Radar,
  Settings2,
  Users,
  Waypoints,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ContentShellPage } from '@/lib/contentShell.ts';

export type ContentOpsNavPage = 'today' | 'radar' | 'calendar' | 'library' | 'accounts' | 'groups';

const ITEMS: { page: ContentOpsNavPage; label: string; icon: typeof LayoutDashboard }[] = [
  { page: 'today', label: '今日待辦', icon: LayoutDashboard },
  { page: 'radar', label: '內容熱點', icon: Radar },
  { page: 'calendar', label: '內容排期', icon: CalendarDays },
  { page: 'library', label: '素材庫', icon: Images },
  { page: 'accounts', label: '賬號管理', icon: Waypoints },
  { page: 'groups', label: '賬號分組', icon: Users },
];

export interface SocialSubNavProps {
  page: ContentShellPage;
  todoCount: number;
  accountAlert: boolean;
  onNavigate: (page: ContentOpsNavPage) => void;
}

/** 社媒自動化營運的六格菜單。審核室與管理設定不佔這一列。 */
export function SocialSubNav({ page, todoCount, accountAlert, onNavigate }: SocialSubNavProps) {
  return (
    <nav
      aria-label="社媒自動化營運"
      className="flex min-w-0 flex-1 flex-wrap items-center gap-1 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-1 shadow-card"
    >
      {ITEMS.map((item) => {
        const active = item.page === page;
        const Icon = item.icon;
        return (
          <button
            key={item.page}
            type="button"
            onClick={() => onNavigate(item.page)}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'relative inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12.5px] font-semibold transition-colors',
              active
                ? 'bg-[#0d1a2d] text-white'
                : 'text-slate-500 hover:bg-slate-50 hover:text-[#0d1a2d]',
            )}
          >
            <Icon size={13} strokeWidth={2} className={active ? 'text-teal-300' : 'text-slate-400'} />
            {item.label}
            {item.page === 'today' && todoCount > 0 && (
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 text-[10px] font-bold leading-none',
                  active ? 'bg-rose-500 text-white' : 'bg-rose-500 text-white',
                )}
              >
                {todoCount > 99 ? '99+' : todoCount}
              </span>
            )}
            {item.page === 'accounts' && accountAlert && (
              <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-500" aria-label="有賬號需要處理" />
            )}
          </button>
        );
      })}
    </nav>
  );
}

export function AdminSettingsButton({ active, onClick }: { active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      title="管理設定"
      className={cn(
        'inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] font-semibold shadow-card',
        active
          ? 'border-[#0d1a2d] bg-[#0d1a2d] text-white'
          : 'border-[rgba(13,26,45,0.08)] bg-white text-[#0d1a2d] hover:bg-slate-50',
      )}
    >
      <Settings2 size={14} className={active ? 'text-teal-300' : 'text-slate-500'} />
      管理設定
    </button>
  );
}
