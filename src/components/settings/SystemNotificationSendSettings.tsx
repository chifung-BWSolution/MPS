import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { normalizeDigestRecipients } from '@/lib/fccAsanaDigest';
import {
  describeNotificationSchedule,
  notificationMeta,
  withRequiredBcc,
  type SystemNotificationCadence,
  type SystemNotificationSetting,
} from '@/lib/systemNotificationSettings';
import {
  rescheduleNotification,
  saveNotificationSetting,
  sendNotificationTest,
} from '@/lib/systemNotificationSettingsClient';

const inputClass = 'h-11 w-full rounded-md border border-border bg-white px-3 text-[13px] text-foreground focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600';

function AddressEditor({
  label,
  emails,
  onChange,
}: {
  label: string;
  emails: string[];
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const next = normalizeDigestRecipients([...emails, draft]);
    if (next.length === emails.length) {
      toast.error('請輸入有效電郵');
      return;
    }
    onChange(next);
    setDraft('');
  };
  return (
    <div>
      <p className="text-[12px] font-medium text-muted-foreground">{label}</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {emails.map((email) => (
          <span key={email} className="inline-flex items-center gap-1 rounded-md border border-border bg-white px-2 py-1 text-[13px]">
            {email}
            <button
              type="button"
              className="inline-flex h-11 w-8 cursor-pointer items-center justify-center text-muted-foreground hover:text-foreground"
              aria-label={`移除 ${email}`}
              onClick={() => onChange(emails.filter((item) => item !== email))}
            >
              <X size={14} />
            </button>
          </span>
        ))}
        {emails.length === 0 && <span className="text-[13px] text-muted-foreground">未加入</span>}
      </div>
      <div className="mt-2 flex gap-2">
        <label className="min-w-0 flex-1 text-[12px] font-medium text-muted-foreground">
          電郵
          <input
            className={`${inputClass} mt-1`}
            type="email"
            autoComplete="email"
            value={draft}
            placeholder="name@example.com"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                add();
              }
            }}
          />
        </label>
        <button type="button" className="mt-5 h-11 cursor-pointer rounded-md border border-border bg-white px-3 text-[13px] hover:bg-muted/40" onClick={add}>
          加入
        </button>
      </div>
    </div>
  );
}

export function SystemNotificationSendSettings({
  setting,
  onChange,
}: {
  setting: SystemNotificationSetting;
  onChange: (next: SystemNotificationSetting) => void;
}) {
  const meta = notificationMeta(setting.id);
  const [draft, setDraft] = useState(setting);
  const [testTo, setTestTo] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    setDraft(setting);
  }, [setting]);

  const update = (patch: Partial<SystemNotificationSetting>) => {
    setDraft((current) => ({ ...current, ...patch }));
  };

  const save = async () => {
    const recipients = normalizeDigestRecipients(draft.recipients);
    const cc = normalizeDigestRecipients(draft.cc);
    const bcc = normalizeDigestRecipients(draft.bcc);
    if (meta.recipientMode === 'list' && draft.enabled && recipients.length === 0 && draft.id !== 'asana-inquiry-unmatched') {
      toast.error('啟用前請先加入至少一個收件人');
      return;
    }
    setSaving(true);
    const next = { ...draft, recipients, cc, bcc: withRequiredBcc(bcc) };
    try {
      await saveNotificationSetting(next);
      if (meta.frequencyEditable) {
        try {
          await rescheduleNotification(next.id);
        } catch (error) {
          toast.error(error instanceof Error ? error.message : '發送時間未更新');
        }
      }
      setDraft(next);
      onChange(next);
      toast.success('已儲存發送設定');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '儲存失敗');
    } finally {
      setSaving(false);
    }
  };

  const sendTest = async () => {
    if (normalizeDigestRecipients([testTo]).length === 0) {
      toast.error('請輸入有效的測試電郵');
      return;
    }
    setTesting(true);
    try {
      await sendNotificationTest(draft.id, testTo.trim());
      toast.success('已寄出測試信');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '測試信寄出失敗');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="rounded-md border border-teal-200 bg-teal-50/60 p-4 space-y-4">
      <div>
        <p className="text-[14px] font-medium text-teal-950">發送設定</p>
        <p className="text-[13px] leading-6 text-teal-900">
          {describeNotificationSchedule(draft)}
          {draft.lastSentOn ? ` 上次寄出：${draft.lastSentOn}。` : ' 尚未寄出。'}
        </p>
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[13px] text-foreground">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(event) => update({ enabled: event.target.checked })}
        />
        啟用這封電郵
      </label>
      {meta.frequencyEditable && (
        <div className="grid gap-3 md:grid-cols-3">
          <label className="block text-[12px] font-medium text-muted-foreground">
            幾點寄（香港時間）
            <input
              className={`${inputClass} mt-1`}
              type="time"
              value={draft.sendTime || '09:00'}
              onChange={(event) => update({ sendTime: event.target.value })}
            />
          </label>
          <label className="block text-[12px] font-medium text-muted-foreground">
            幾耐一次
            <select
              className={`${inputClass} mt-1`}
              value={draft.cadence}
              onChange={(event) => update({ cadence: event.target.value as SystemNotificationCadence })}
            >
              <option value="daily">每日</option>
              <option value="weekdays">星期一至五</option>
              <option value="weekly">每週指定一日</option>
            </select>
          </label>
          {draft.cadence === 'weekly' && (
            <label className="block text-[12px] font-medium text-muted-foreground">
              星期幾
              <select
                className={`${inputClass} mt-1`}
                value={draft.weekday}
                onChange={(event) => update({ weekday: Number(event.target.value) })}
              >
                {['一', '二', '三', '四', '五', '六', '日'].map((label, index) => (
                  <option key={label} value={index + 1}>週{label}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      <p className="text-[13px] leading-6 text-muted-foreground">{meta.recipientHint}</p>
      <AddressEditor label="收件人" emails={draft.recipients} onChange={(recipients) => update({ recipients })} />
      <AddressEditor label="Cc" emails={draft.cc} onChange={(cc) => update({ cc })} />
      <AddressEditor label="Bcc" emails={draft.bcc} onChange={(bcc) => update({ bcc })} />
      <button
        type="button"
        onClick={() => void save()}
        disabled={saving}
        className="inline-flex h-11 cursor-pointer items-center rounded-md bg-teal-600 px-4 text-[13px] font-medium text-white hover:bg-teal-700 disabled:opacity-60"
      >
        {saving ? '儲存中…' : '儲存設定'}
      </button>
      <div className="rounded-md border border-sky-200 bg-white p-3 space-y-2">
        <p className="text-[13px] font-medium text-sky-950">測試信</p>
        <p className="text-[12px] leading-5 text-muted-foreground">用正式 HTML 範本與固定範例資料寄出，不會當作正式通知，也不會改上次寄出日期。</p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-[240px] flex-1 text-[12px] font-medium text-muted-foreground">
            測試收件人
            <input
              className={`${inputClass} mt-1`}
              type="email"
              autoComplete="email"
              value={testTo}
              onChange={(event) => setTestTo(event.target.value)}
            />
          </label>
          <button
            type="button"
            onClick={() => void sendTest()}
            disabled={testing}
            className="inline-flex h-11 cursor-pointer items-center rounded-md border border-sky-300 bg-sky-50 px-4 text-[13px] font-medium text-sky-950 hover:bg-sky-100 disabled:opacity-60"
          >
            {testing ? '寄出中…' : '寄出測試信'}
          </button>
        </div>
      </div>
    </div>
  );
}
