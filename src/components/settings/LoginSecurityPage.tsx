import { useState } from 'react';
import {
  History,
  KeyRound,
  Laptop,
  LogOut,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { toast } from 'sonner';
import { appConfirm } from '@/lib/appDialog';
import { PageHero } from '@/components/layout/modern/PageHero';
import { useMyLoginSecurity } from '@/hooks/useMyLoginSecurity';
import { cn } from '@/lib/utils';
import { RequiredMark } from '@/components/ui/required-mark';

function formatTime(value: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-HK', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function LoginSecurityPage() {
  const {
    email,
    logs,
    logsLoading,
    mfa,
    signingOut,
    signOutEverywhere,
    refreshLogs,
    refreshMfa,
    mfaBusy,
    enrollment,
    startMfaEnrollment,
    verifyMfaEnrollment,
    cancelMfaEnrollment,
  } = useMyLoginSecurity();
  const [refreshing, setRefreshing] = useState(false);
  const [code, setCode] = useState('');

  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([refreshLogs(), refreshMfa()]);
    setRefreshing(false);
  };

  const handleStartMfa = async () => {
    const result = await startMfaEnrollment();
    if (!result.ok) toast.error('無法開始 2FA 綁定', { description: result.error });
  };

  const handleVerifyMfa = async () => {
    if (!code.trim()) {
      toast.error('請輸入驗證器上的 6 位數代碼');
      return;
    }
    const result = await verifyMfaEnrollment(code);
    if (!result.ok) {
      toast.error('驗證失敗', { description: result.error });
      return;
    }
    setCode('');
    toast.success('已啟用雙重驗證');
  };

  const handleSignOutAll = async () => {
    if (!(await appConfirm('這會撤銷所有裝置上的登入 session，包括目前這個瀏覽器。確定要繼續？'))) return;
    const result = await signOutEverywhere();
    if (!result.ok) toast.error('登出所有裝置失敗', { description: result.error });
  };

  return (
    <div className="space-y-5">
      <PageHero
        kicker="全域設定 · 登入與安全"
        title="登入與安全"
        badge="只顯示你自己的紀錄"
        description="查看自己的登入紀錄、雙重驗證狀態，並在懷疑帳號外洩時登出所有裝置。"
        actions={
          <button type="button" className="m-btn m-btn-ghost" onClick={() => void handleRefresh()} disabled={refreshing}>
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : undefined} />
            重新整理
          </button>
        }
        stats={[
          {
            label: '登入帳戶',
            icon: <KeyRound aria-hidden="true" />,
            value: email ? '已登入' : '—',
            foot: <span className="truncate">{email || '沒有電郵'}</span>,
          },
          {
            label: '雙重驗證',
            icon: mfa.enabled ? <ShieldCheck aria-hidden="true" /> : <ShieldOff aria-hidden="true" />,
            value: mfa.enabled ? '已啟用' : '未啟用',
            foot: <span>{mfa.factorCount} 個驗證器</span>,
          },
          {
            label: '最近登入',
            icon: <History aria-hidden="true" />,
            value: logs.length,
            unit: '筆',
            foot: <span>只顯示最近 12 筆</span>,
          },
          {
            label: '裝置管理',
            icon: <Laptop aria-hidden="true" />,
            value: '可撤銷',
            foot: <span>登出所有裝置</span>,
          },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="m-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-[rgba(13,26,45,0.07)] px-4 py-3">
            <h2 className="flex items-center gap-1.5 text-[12.5px] font-bold">
              <ShieldCheck size={14} /> 雙重驗證（2FA）
            </h2>
            <span className={cn('pill', mfa.enabled ? 'ok' : 'neutral')}>
              {mfa.enabled ? '已啟用' : '未啟用'}
            </span>
          </div>
          <div className="px-4 py-4 text-[11.5px] leading-6 text-muted-foreground">
            {mfa.error ? (
              <p className="text-amber-700">無法讀取 2FA 狀態：{mfa.error}</p>
            ) : mfa.enabled ? (
              <p>你的帳戶已綁定 {mfa.factorCount} 個 TOTP 驗證器。遺失裝置時請聯絡系統管理員重置。</p>
            ) : enrollment ? (
              <div className="space-y-3">
                <p>用驗證器 App 掃描 QR Code，然後輸入 6 位數代碼完成綁定。</p>
                {enrollment.qrCode ? (
                  <div
                    className="inline-flex rounded-lg border border-[rgba(13,26,45,0.12)] bg-white p-2 [&_svg]:h-[150px] [&_svg]:w-[150px]"
                    dangerouslySetInnerHTML={{ __html: enrollment.qrCode }}
                  />
                ) : null}
                {enrollment.secret ? (
                  <p className="font-mono text-[10px] text-muted-foreground">手動金鑰：{enrollment.secret}</p>
                ) : null}
                <div className="space-y-1.5">
                  <label className="block text-[12px] font-medium text-slate-700">
                    驗證碼
                    <RequiredMark />
                  </label>
                  <div className="flex items-center gap-2">
                  <input
                    value={code}
                    onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                    inputMode="numeric"
                    placeholder="6 位數代碼"
                    className="h-9 w-32 rounded-md border border-border bg-white px-3 text-center font-mono text-[13px] outline-none focus:ring-1 focus:ring-teal-600"
                  />
                  <button
                    type="button"
                    onClick={() => void handleVerifyMfa()}
                    disabled={mfaBusy || code.length !== 6}
                    className="m-btn m-btn-primary m-btn-sm"
                  >
                    <ShieldCheck size={12} /> 完成綁定
                  </button>
                  <button
                    type="button"
                    onClick={() => void cancelMfaEnrollment()}
                    disabled={mfaBusy}
                    className="m-btn m-btn-ghost m-btn-sm"
                  >
                    取消
                  </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <p>目前未啟用雙重驗證。建議使用 TOTP 驗證器（Google Authenticator、1Password 等）。</p>
                <button type="button" onClick={() => void handleStartMfa()} disabled={mfaBusy} className="m-btn m-btn-primary m-btn-sm">
                  <ShieldCheck size={12} /> {mfaBusy ? '準備中…' : '啟用 2FA'}
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="m-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-[rgba(13,26,45,0.07)] px-4 py-3">
            <h2 className="flex items-center gap-1.5 text-[12.5px] font-bold">
              <Laptop size={14} /> 使用中裝置
            </h2>
            <button
              type="button"
              onClick={() => void handleSignOutAll()}
              disabled={signingOut}
              className="m-btn m-btn-ghost m-btn-sm text-rose-600"
            >
              <LogOut size={12} /> {signingOut ? '登出中…' : '登出所有裝置'}
            </button>
          </div>
          <div className="px-4 py-4 text-[11.5px] leading-6 text-muted-foreground">
            <p>登出所有裝置會撤銷 Supabase 的全域 session，包括目前這個瀏覽器；完成後需要重新登入。</p>
            <p className="mt-2 text-[10.5px] text-amber-700">只有在懷疑帳號被盜用時才需要執行。</p>
          </div>
        </div>
      </div>

      <div className="m-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[rgba(13,26,45,0.07)] px-4 py-3">
          <h2 className="flex items-center gap-1.5 text-[12.5px] font-bold">
            <History size={14} /> 我的登入紀錄
          </h2>
          <span className="m-tag">{logs.length} 筆</span>
        </div>
        {logsLoading ? (
          <p className="px-4 py-8 text-center text-[12px] text-muted-foreground">載入登入紀錄…</p>
        ) : logs.length === 0 ? (
          <p className="px-4 py-8 text-center text-[12px] text-muted-foreground">沒有可顯示的登入紀錄。</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-[11.5px]">
              <thead>
                <tr className="border-b border-[rgba(13,26,45,0.08)] bg-[#f7fafc] text-left text-[10px] font-bold text-muted-foreground">
                  <th className="px-3 py-2.5">時間</th>
                  <th className="px-3 py-2.5">方式</th>
                  <th className="px-3 py-2.5">IP</th>
                  <th className="px-3 py-2.5">結果</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id} className="border-b border-[rgba(13,26,45,0.05)] last:border-0">
                    <td className="px-3 py-2.5 text-muted-foreground">{formatTime(log.created_at)}</td>
                    <td className="px-3 py-2.5">{log.login_method || '—'}</td>
                    <td className="px-3 py-2.5 font-mono text-[10.5px] text-muted-foreground">{log.ip_address || '—'}</td>
                    <td className="px-3 py-2.5">
                      <span className={cn('pill', log.success ? 'ok' : 'danger')}>
                        {log.success ? '成功' : '失敗'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-[rgba(13,26,45,0.06)] bg-[#fbfdff] px-4 py-2.5 text-[10.5px] text-muted-foreground">
          只查詢登入電郵與你相同的紀錄；管理員的全體登入審計仍在系統設定的「登入紀錄」頁。
        </div>
      </div>
    </div>
  );
}
