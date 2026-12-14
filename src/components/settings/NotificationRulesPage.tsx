import { useMemo, useState } from 'react';
import {
  Bell,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageHero } from '@/components/layout/modern/PageHero';
import { CrudModal } from '@/components/ui/crud-modal';
import { useAuth } from '@/context/AuthContext';
import { useCompanies } from '@/hooks/useCompanies';
import { useBrands } from '@/hooks/useBrands';
import {
  useNotificationRules,
  type NotificationRule,
  type NotificationRuleInput,
} from '@/hooks/useNotificationRules';
import {
  NOTIFICATION_EVENTS,
  NOTIFICATION_ROLE_OPTIONS,
  notificationEventMeta,
} from '@/lib/notificationEvents';
import { useNotificationSends } from '@/hooks/useNotificationSends';
import { sendEmail } from '@/lib/resendApi';
import { pagePermissionRoleLabel } from '@/lib/pagePermissionRoles';
import { cn } from '@/lib/utils';
import { RequiredMark } from '@/components/ui/required-mark';

const EMPTY_FORM: NotificationRuleInput = {
  name: '',
  event_key: 'quotation.expiring',
  scope_companies: [],
  scope_brands: [],
  recipient_roles: ['management'],
  extra_emails: [],
  trigger_type: 'scheduled',
  schedule_time: '09:00',
  timezone: 'Asia/Hong_Kong',
  channels: ['email'],
  is_enabled: true,
};

function scopeLabel(rule: NotificationRule, companyName: (id: string) => string, brandName: (id: string) => string): string {
  const parts: string[] = [];
  if (rule.scope_companies.length > 0) parts.push(rule.scope_companies.map(companyName).join('、'));
  if (rule.scope_brands.length > 0) parts.push(rule.scope_brands.map(brandName).join('、'));
  return parts.length > 0 ? parts.join(' · ') : '全部公司／品牌';
}

function recipientLabel(rule: NotificationRule): string {
  const roles = rule.recipient_roles.map((role) => pagePermissionRoleLabel(role));
  if (rule.extra_emails.length > 0) roles.push(`${rule.extra_emails.length} 個額外電郵`);
  return roles.length > 0 ? roles.join('、') : '未指定';
}

export function NotificationRulesPage() {
  const { systemUser } = useAuth();
  const { rules, loading, error, refresh, createRule, updateRule, deleteRule } = useNotificationRules();
  const { rows: sends, loading: sendsLoading, recordSend } = useNotificationSends(20);
  const { companies } = useCompanies();
  const { brands } = useBrands();
  const [query, setQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<NotificationRule | null>(null);
  const [form, setForm] = useState<NotificationRuleInput>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const companyName = (id: string) =>
    companies.find((company) => company.id === id)?.companyNameZh ||
    companies.find((company) => company.id === id)?.companyNameEn ||
    id;
  const brandName = (id: string) => brands.find((brand) => brand.id === id)?.displayName || id;

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return rules;
    return rules.filter((rule) => {
      const event = notificationEventMeta(rule.event_key);
      return [rule.name, event.label, recipientLabel(rule)]
        .join(' ')
        .toLowerCase()
        .includes(needle);
    });
  }, [query, rules]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (rule: NotificationRule) => {
    setEditing(rule);
    setForm({
      name: rule.name,
      event_key: rule.event_key,
      scope_companies: rule.scope_companies,
      scope_brands: rule.scope_brands,
      recipient_roles: rule.recipient_roles,
      extra_emails: rule.extra_emails,
      trigger_type: rule.trigger_type,
      schedule_time: rule.schedule_time,
      timezone: rule.timezone,
      channels: rule.channels,
      is_enabled: rule.is_enabled,
    });
    setModalOpen(true);
  };

  const toggleArray = (key: 'recipient_roles' | 'channels', value: string) => {
    setForm((prev) => {
      const current = prev[key];
      const next = current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value];
      return { ...prev, [key]: next };
    });
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error('請輸入規則名稱');
      return;
    }
    if (form.recipient_roles.length === 0 && form.extra_emails.length === 0) {
      toast.error('請至少指定一個收件角色或電郵');
      return;
    }
    setSaving(true);
    const result = editing
      ? await updateRule(editing.id, form)
      : await createRule(form);
    setSaving(false);
    if (!result.ok) {
      toast.error('儲存通知規則失敗', { description: result.error });
      return;
    }
    toast.success(editing ? '已更新通知規則' : '已新增通知規則');
    setModalOpen(false);
    setEditing(null);
  };

  const handleToggle = async (rule: NotificationRule) => {
    const result = await updateRule(rule.id, { is_enabled: !rule.is_enabled });
    if (!result.ok) {
      toast.error('更新狀態失敗', { description: result.error });
      return;
    }
    toast.success(rule.is_enabled ? '已停用規則' : '已啟用規則');
  };

  const handleDelete = async (rule: NotificationRule) => {
    if (!window.confirm(`確定刪除通知規則「${rule.name}」？`)) return;
    const result = await deleteRule(rule.id);
    if (!result.ok) {
      toast.error('刪除失敗', { description: result.error });
      return;
    }
    toast.success('已刪除通知規則');
  };

  const handleTest = async () => {
    const to = systemUser?.email;
    if (!to) {
      toast.error('目前帳戶沒有電郵地址，無法測試發送');
      return;
    }
    setTesting(true);
    try {
      const event = notificationEventMeta(form.event_key);
      await sendEmail({
        to,
        subject: `[MPS] 通知規則測試：${form.name || event.label}`,
        text: [
          `這是一封測試通知。`,
          `事件：${event.label}`,
          `收件角色：${form.recipient_roles.map((role) => pagePermissionRoleLabel(role)).join('、') || '未指定'}`,
          `觸發：${form.trigger_type === 'immediate' ? '即時' : `每日 ${form.schedule_time}`}`,
          `渠道：${form.channels.join('、')}`,
        ].join('\n'),
      });
      if (editing) {
        await recordSend({
          ruleId: editing.id,
          eventKey: form.event_key,
          recipients: [to],
          status: 'sent',
        });
      }
      toast.success(`已寄出測試電郵到 ${to}`);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (editing) {
        await recordSend({
          ruleId: editing.id,
          eventKey: form.event_key,
          recipients: [to],
          status: 'failed',
          error: message,
        });
      }
      toast.error('測試發送失敗', { description: message });
    } finally {
      setTesting(false);
    }
  };

  const enabledCount = rules.filter((rule) => rule.is_enabled).length;

  return (
    <div className="space-y-5">
      <PageHero
        kicker="系統設定 · 營運自動化"
        title="通知規則中心"
        badge={`${rules.length} 條規則 · ${enabledCount} 啟用`}
        description="把「誰、在什麼事件、收到什麼通知」變成可編輯的規則；事件、公司／品牌範圍、收件角色、排程與渠道都在這裡。"
        search={{
          value: query,
          onChange: setQuery,
          placeholder: '搜尋規則、事件或收件人…',
          ariaLabel: '搜尋通知規則',
        }}
        actions={
          <>
            <button type="button" className="m-btn m-btn-ghost" onClick={() => void refresh()} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />
              重新整理
            </button>
            <button type="button" className="m-btn m-btn-primary" onClick={openCreate}>
              <Plus size={14} /> 新增規則
            </button>
          </>
        }
        stats={[
          {
            label: '通知規則',
            icon: <Bell aria-hidden="true" />,
            value: rules.length,
            unit: '條',
            foot: <span>{enabledCount} 啟用 · {rules.length - enabledCount} 停用</span>,
          },
          {
            label: '事件類型',
            icon: <Bell aria-hidden="true" />,
            value: new Set(rules.map((rule) => rule.event_key)).size,
            unit: '類',
            foot: <span>共 8 種可選事件</span>,
          },
          {
            label: '即時規則',
            icon: <RefreshCw aria-hidden="true" />,
            value: rules.filter((rule) => rule.trigger_type === 'immediate').length,
            unit: '條',
            foot: <span>其餘為每日排程</span>,
          },
          {
            label: '電郵渠道',
            icon: <Mail aria-hidden="true" />,
            value: rules.filter((rule) => rule.channels.includes('email')).length,
            unit: '條',
            foot: <span>使用 Resend 寄出</span>,
          },
        ]}
      />

      {error ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[12.5px] leading-6 text-amber-800">
          無法讀取通知規則：{error}
          <br />
          請確認已套用 <span className="font-mono">20261211120000_modern_settings_expansion.sql</span>。
        </div>
      ) : null}

      <div className="m-card overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-[rgba(13,26,45,0.07)] px-4 py-3">
          <h2 className="flex items-center gap-1.5 text-[12.5px] font-bold">
            <Bell size={14} /> 規則清單
          </h2>
          <span className="m-tag">{filtered.length} 條</span>
        </div>

        {loading && rules.length === 0 ? (
          <p className="px-4 py-10 text-center text-[12px] text-muted-foreground">載入通知規則…</p>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-[13px] font-semibold text-[#0d1a2d]">尚未建立通知規則</p>
            <p className="mt-1 text-[11.5px] text-muted-foreground">建立第一條規則，指定事件、收件人與發送時間。</p>
            <button type="button" className="m-btn m-btn-primary m-btn-sm mt-4" onClick={openCreate}>
              <Plus size={12} /> 新增規則
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-[11.5px]">
              <thead>
                <tr className="border-b border-[rgba(13,26,45,0.08)] bg-[#f7fafc] text-left text-[10px] font-bold text-muted-foreground">
                  <th className="px-3 py-2.5">規則</th>
                  <th className="px-3 py-2.5">事件</th>
                  <th className="px-3 py-2.5">範圍</th>
                  <th className="px-3 py-2.5">收件人</th>
                  <th className="px-3 py-2.5">排程</th>
                  <th className="px-3 py-2.5">狀態</th>
                  <th className="px-3 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((rule) => {
                  const event = notificationEventMeta(rule.event_key);
                  return (
                    <tr key={rule.id} className="border-b border-[rgba(13,26,45,0.05)] last:border-0 hover:bg-[#fbfdff]">
                      <td className="px-3 py-3">
                        <p className="font-semibold">{rule.name}</p>
                        <p className="mt-0.5 text-[10px] text-muted-foreground">{rule.trigger_type === 'immediate' ? '即時' : `每日 ${rule.schedule_time}`}</p>
                      </td>
                      <td className="px-3 py-3">
                        <span className="m-tag">{event.label}</span>
                      </td>
                      <td className="max-w-[180px] px-3 py-3 text-muted-foreground">{scopeLabel(rule, companyName, brandName)}</td>
                      <td className="max-w-[200px] px-3 py-3 text-muted-foreground">{recipientLabel(rule)}</td>
                      <td className="px-3 py-3">
                        {rule.trigger_type === 'immediate' ? '即時' : `${rule.schedule_time} · 每日`}
                      </td>
                      <td className="px-3 py-3">
                        <button
                          type="button"
                          onClick={() => void handleToggle(rule)}
                          className={cn('pill cursor-pointer', rule.is_enabled ? 'ok' : 'neutral')}
                        >
                          {rule.is_enabled ? '啟用' : '停用'}
                        </button>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(rule)}
                            className="p-1 text-teal-600 hover:bg-teal-50 rounded"
                            title="編輯"
                          >
                            <Pencil size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(rule)}
                            className="p-1 text-muted-foreground hover:bg-rose-50 hover:text-rose-600 rounded"
                            title="刪除"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t border-[rgba(13,26,45,0.06)] bg-[#fbfdff] px-4 py-2.5 text-[10.5px] leading-5 text-muted-foreground">
          規則儲存在 <span className="font-mono">notification_rules</span>。按「測試發送」會用目前帳戶電郵驗證 Resend 設定，並寫入下面的發送紀錄；事件派送引擎會在下一階段接上背景排程。
        </div>
      </div>

      <div className="m-card overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-[rgba(13,26,45,0.07)] px-4 py-3">
          <h2 className="flex items-center gap-1.5 text-[12.5px] font-bold">
            <Mail size={14} /> 最近發送
          </h2>
          <span className="m-tag">{sends.length} 筆</span>
        </div>
        {sendsLoading ? (
          <p className="px-4 py-6 text-center text-[12px] text-muted-foreground">載入發送紀錄…</p>
        ) : sends.length === 0 ? (
          <p className="px-4 py-6 text-center text-[12px] text-muted-foreground">
            尚無發送紀錄。按規則的「測試發送」會在這裡留下紀錄。
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-[11px]">
              <thead>
                <tr className="border-b border-[rgba(13,26,45,0.08)] bg-[#f7fafc] text-left text-[10px] font-bold text-muted-foreground">
                  <th className="px-3 py-2">時間</th>
                  <th className="px-3 py-2">規則</th>
                  <th className="px-3 py-2">事件</th>
                  <th className="px-3 py-2">收件人</th>
                  <th className="px-3 py-2">結果</th>
                  <th className="px-3 py-2">錯誤</th>
                </tr>
              </thead>
              <tbody>
                {sends.map((send) => {
                  const rule = rules.find((item) => item.id === send.rule_id);
                  return (
                    <tr key={send.id} className="border-b border-[rgba(13,26,45,0.05)] last:border-0">
                      <td className="px-3 py-2 text-muted-foreground">
                        {new Date(send.created_at).toLocaleString('zh-HK')}
                      </td>
                      <td className="px-3 py-2">{rule?.name ?? '—'}</td>
                      <td className="px-3 py-2">{notificationEventMeta(send.event_key).label}</td>
                      <td className="max-w-[220px] px-3 py-2 text-muted-foreground">
                        {send.recipients.join('、') || '—'}
                      </td>
                      <td className="px-3 py-2">
                        <span className={cn('pill', send.status === 'sent' ? 'ok' : send.status === 'failed' ? 'danger' : 'neutral')}>
                          {send.status === 'sent' ? '成功' : send.status === 'failed' ? '失敗' : '待處理'}
                        </span>
                      </td>
                      <td className="max-w-[240px] truncate px-3 py-2 text-muted-foreground" title={send.error ?? undefined}>
                        {send.error || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <CrudModal
        isOpen={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editing ? '編輯通知規則' : '新增通知規則'}
        size="lg"
        footer={
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => void handleTest()}
              disabled={testing}
              className="m-btn m-btn-ghost m-btn-sm"
            >
              <Mail size={12} /> {testing ? '發送中…' : '測試發送'}
            </button>
            <div className="flex items-center gap-2">
              <button type="button" className="m-btn m-btn-ghost" disabled={saving} onClick={() => setModalOpen(false)}>
                取消
              </button>
              <button type="button" className="m-btn m-btn-primary" disabled={saving} onClick={() => void handleSave()}>
                {saving ? '儲存中…' : '儲存規則'}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-[11px] font-bold text-muted-foreground">規則名稱<RequiredMark /></label>
            <input
              value={form.name}
              onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
              placeholder="例如：報價 7 日內到期"
              className="h-9 w-full rounded-md border border-border bg-white px-3 text-[12.5px] outline-none focus:ring-1 focus:ring-teal-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold text-muted-foreground">事件<RequiredMark /></label>
            <select
              value={form.event_key}
              onChange={(event) => setForm((prev) => ({ ...prev, event_key: event.target.value }))}
              className="h-9 w-full rounded-md border border-border bg-white px-3 text-[12.5px] outline-none focus:ring-1 focus:ring-teal-600"
            >
              {NOTIFICATION_EVENTS.map((event) => (
                <option key={event.key} value={event.key}>
                  {event.label}（{event.group}）
                </option>
              ))}
            </select>
            <p className="mt-1 text-[10.5px] leading-5 text-muted-foreground">
              {notificationEventMeta(form.event_key).description}
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-bold text-muted-foreground">公司範圍（不選＝全部）</label>
              <select
                value={form.scope_companies[0] ?? ''}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, scope_companies: event.target.value ? [event.target.value] : [] }))
                }
                className="h-9 w-full rounded-md border border-border bg-white px-3 text-[12.5px] outline-none focus:ring-1 focus:ring-teal-600"
              >
                <option value="">全部公司</option>
                {companies.map((company) => (
                  <option key={company.id} value={company.id}>
                    {company.companyCode} · {company.companyNameZh || company.companyNameEn}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-muted-foreground">品牌範圍（不選＝全部）</label>
              <select
                value={form.scope_brands[0] ?? ''}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, scope_brands: event.target.value ? [event.target.value] : [] }))
                }
                className="h-9 w-full rounded-md border border-border bg-white px-3 text-[12.5px] outline-none focus:ring-1 focus:ring-teal-600"
              >
                <option value="">全部品牌</option>
                {brands.map((brand) => (
                  <option key={brand.id} value={brand.id}>
                    {brand.brandCode} · {brand.displayName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold text-muted-foreground">收件角色<RequiredMark /></label>
            <div className="flex flex-wrap gap-1.5">
              {NOTIFICATION_ROLE_OPTIONS.map((role) => {
                const checked = form.recipient_roles.includes(role.value);
                return (
                  <button
                    key={role.value}
                    type="button"
                    aria-pressed={checked}
                    onClick={() => toggleArray('recipient_roles', role.value)}
                    className={cn(
                      'm-chip',
                      checked && 'bg-teal-600 text-white border-teal-600',
                    )}
                  >
                    {role.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold text-muted-foreground">額外電郵（逗號分隔）</label>
            <input
              value={form.extra_emails.join(', ')}
              onChange={(event) =>
                setForm((prev) => ({
                  ...prev,
                  extra_emails: event.target.value
                    .split(',')
                    .map((item) => item.trim())
                    .filter(Boolean),
                }))
              }
              placeholder="ops@example.com, pm@example.com"
              className="h-9 w-full rounded-md border border-border bg-white px-3 text-[12.5px] outline-none focus:ring-1 focus:ring-teal-600"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-bold text-muted-foreground">觸發方式</label>
              <select
                value={form.trigger_type}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, trigger_type: event.target.value as 'immediate' | 'scheduled' }))
                }
                className="h-9 w-full rounded-md border border-border bg-white px-3 text-[12.5px] outline-none focus:ring-1 focus:ring-teal-600"
              >
                <option value="scheduled">每日指定時間</option>
                <option value="immediate">即時</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-muted-foreground">發送時間</label>
              <input
                type="time"
                value={form.schedule_time}
                disabled={form.trigger_type === 'immediate'}
                onChange={(event) => setForm((prev) => ({ ...prev, schedule_time: event.target.value }))}
                className="h-9 w-full rounded-md border border-border bg-white px-3 text-[12.5px] outline-none focus:ring-1 focus:ring-teal-600 disabled:bg-muted/40"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold text-muted-foreground">渠道</label>
            <div className="flex gap-2">
              {[
                ['email', 'Email'],
                ['inapp', '站內通知'],
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={form.channels.includes(value)}
                  onClick={() => toggleArray('channels', value)}
                  className={cn('m-chip', form.channels.includes(value) && 'bg-teal-600 text-white border-teal-600')}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-[12px] text-[#334a61]">
            <input
              type="checkbox"
              checked={form.is_enabled}
              onChange={(event) => setForm((prev) => ({ ...prev, is_enabled: event.target.checked }))}
              className="h-4 w-4 rounded border-border"
            />
            儲存後立即啟用
          </label>
        </div>
      </CrudModal>
    </div>
  );
}
