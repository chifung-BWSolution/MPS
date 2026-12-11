import type { ElementType } from 'react';
import { Bell, Mail, Newspaper, Save } from 'lucide-react';
import { toast } from 'sonner';
import { PageHero } from '@/components/layout/modern/PageHero';
import { useUserPreferences, type UserPreferences } from '@/hooks/useUserPreferences';
import { cn } from '@/lib/utils';

const ITEMS: Array<{
  key: keyof UserPreferences;
  label: string;
  description: string;
  icon: ElementType;
}> = [
  {
    key: 'email_notifications',
    label: 'Email 通知',
    description: '收到與你有關的報價到期、應收、專案 SLA 與審核通知。',
    icon: Mail,
  },
  {
    key: 'inapp_notifications',
    label: '站內通知',
    description: '在系統右上角鈴鐺顯示即時通知與待處理事項。',
    icon: Bell,
  },
  {
    key: 'daily_digest',
    label: '每日摘要',
    description: '每個工作日早上收到一封彙總郵件（只包含你負責的項目）。',
    icon: Newspaper,
  },
];

export function NotificationPreferencesPage() {
  const { preferences, loading, error, save } = useUserPreferences();

  const toggle = async (key: keyof UserPreferences) => {
    const result = await save({ [key]: !preferences[key] });
    if (!result.ok) toast.error('儲存通知偏好失敗', { description: result.error });
    else toast.success('已更新通知偏好');
  };

  return (
    <div className="space-y-5">
      <PageHero
        kicker="全域設定 · 通知"
        title="通知偏好"
        badge="只影響你本人"
        description="選擇要用哪些渠道接收通知；系統管理員設定的通知規則仍會決定事件與收件人。"
      />

      {error ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[12.5px] text-amber-800">
          無法儲存偏好：{error}
        </div>
      ) : null}

      <div className="m-card overflow-hidden">
        <div className="border-b border-[rgba(13,26,45,0.07)] px-4 py-3">
          <h2 className="flex items-center gap-1.5 text-[12.5px] font-bold">
            <Bell size={14} /> 通知渠道
          </h2>
          <p className="mt-1 text-[11px] text-muted-foreground">變更會即時儲存，不需要按儲存。</p>
        </div>
        <div className="divide-y divide-[rgba(13,26,45,0.06)]">
          {ITEMS.map((item) => {
            const Icon = item.icon;
            const checked = preferences[item.key];
            return (
              <div key={item.key} className="flex items-start gap-3 px-4 py-3.5">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-teal-50 text-teal-700">
                  <Icon size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] font-semibold">{item.label}</p>
                  <p className="mt-0.5 text-[11px] leading-5 text-muted-foreground">{item.description}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={checked}
                  aria-label={item.label}
                  onClick={() => void toggle(item.key)}
                  disabled={loading}
                  className={cn(
                    'relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-50',
                    checked ? 'bg-teal-600' : 'bg-slate-300',
                  )}
                >
                  <span
                    className={cn(
                      'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all',
                      checked ? 'left-[18px]' : 'left-0.5',
                    )}
                  />
                </button>
              </div>
            );
          })}
        </div>
        <div className="flex items-center gap-2 border-t border-[rgba(13,26,45,0.06)] bg-[#fbfdff] px-4 py-2.5 text-[10.5px] text-muted-foreground">
          <Save size={12} /> 偏好儲存在 user_preferences，只屬於你的帳戶。
        </div>
      </div>
    </div>
  );
}
