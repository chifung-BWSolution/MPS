import { useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  CalendarDays,
  Clock,
  DollarSign,
  FileEdit,
  FileSignature,
  FileText,
  FolderOpen,
  Gauge,
  Loader2,
  MessageSquare,
  PieChart,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import type { StaffSelectOption } from '@/hooks/useActiveStaffOptions';
import { Button } from '@/components/ui/button';
import {
  emptyForm,
  validatePitchingForm,
  type ClientCreator,
  type ClientOption,
  type PitchingFormValues,
} from '@/lib/pitchingProjectForm';
import { PitchingProjectForm } from './PitchingProjectForm';

/** 全頁新建時展示的原有 11 個三級菜單（名稱、順序不變；全部置灰直到建立成功）。 */
const LOCKED_TABS = [
  { id: 'info', label: '基本資訊', icon: FileText },
  { id: 'quote-items', label: '提案項目', icon: Sparkles },
  { id: 'schedule', label: '項目排程', icon: CalendarDays },
  { id: 'followups', label: 'Asana 記錄', icon: MessageSquare },
  { id: 'hours', label: '工作時數', icon: Clock },
  { id: 'docs', label: '項目文件', icon: FolderOpen },
  { id: 'sla', label: 'SLA', icon: ShieldCheck },
  { id: 'budget', label: '預計收入支出', icon: DollarSign },
  { id: 'income', label: '收入', icon: Wallet },
  { id: 'expense', label: '支出', icon: Banknote },
  { id: 'cost', label: '成本分析', icon: PieChart },
] as const;

/**
 * 決策 A1：新增 Pitching 全頁預建檔態。
 *
 * 不立即寫庫（離開不留空白草稿）；焦點在「項目表單」，其餘原有 Tab 置灰並提示
 * 「建立提案後啟用」。按下建立成功後由外層原地把 URL 換成 `?id=<newId>&tab=info`。
 */
export function PitchingCreateWorkspace({
  moduleId,
  clientOptions,
  staffOptions,
  defaultMainPmId,
  onCreateClient,
  onBack,
  onCreate,
}: {
  moduleId: string;
  clientOptions: ClientOption[];
  staffOptions: StaffSelectOption[];
  defaultMainPmId?: string;
  onCreateClient: ClientCreator;
  onBack: () => void;
  onCreate: (form: PitchingFormValues, options: { openQuote: boolean }) => Promise<boolean>;
}) {
  const [form, setForm] = useState<PitchingFormValues>(() => emptyForm(defaultMainPmId ?? ''));
  const [submitting, setSubmitting] = useState<'' | 'create' | 'quote'>('');
  const sectionLabel = moduleId === 'system-dev' ? '開發項目' : '市場項目';

  const submit = async (openQuote: boolean) => {
    if (submitting) return;
    const error = validatePitchingForm(form, {
      requireClient: true,
      showServicePeriods: moduleId === 'system-dev',
    });
    if (error) {
      toast.error(error);
      return;
    }
    setSubmitting(openQuote ? 'quote' : 'create');
    try {
      const ok = await onCreate(form, { openQuote });
      if (!ok) return;
    } finally {
      setSubmitting('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="返回 Pitching 列表"
            title="返回 Pitching 列表（不會建立任何草稿）"
            className="rounded-md p-1.5 transition-colors hover:bg-muted"
          >
            <ArrowLeft size={18} className="text-muted-foreground" />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[20px] font-bold">
                {moduleId === 'system-dev' ? '新增開發項目 Pitching' : '新增市場項目 Pitching'}
              </h2>
              <span className="rounded-sm border border-slate-200 bg-slate-50 px-2.5 py-1 text-[12px] font-medium text-slate-600">
                尚未建立
              </span>
            </div>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              {sectionLabel} · 填寫必填欄位後按「建立提案」才會寫入資料庫；中途離開不會留下空白草稿。
            </p>
          </div>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="項目分頁"
        className="flex min-w-0 gap-1 overflow-x-auto overscroll-x-contain border-b border-border"
      >
        {LOCKED_TABS.slice(0, 1).map((tab) => (
          <LockedTab key={tab.id} tab={tab} />
        ))}
        <button
          type="button"
          role="tab"
          aria-selected="true"
          data-tab-active="true"
          className="inline-flex shrink-0 cursor-default items-center gap-1.5 whitespace-nowrap border-b-2 border-teal-600 px-3 py-2.5 text-[13px] font-medium text-teal-600"
        >
          <FileEdit size={14} className="shrink-0" />
          項目表單
        </button>
        {LOCKED_TABS.slice(1).map((tab) => (
          <LockedTab key={tab.id} tab={tab} />
        ))}
      </div>

      <PitchingProjectForm
        form={form}
        setForm={setForm}
        clientOptions={clientOptions}
        staffOptions={staffOptions}
        onCreateClient={onCreateClient}
        disabled={!!submitting}
        footer={
          <div className="flex flex-wrap items-center justify-end gap-3 rounded-md border border-[rgba(13,26,45,0.08)] bg-white px-5 py-3.5 shadow-card">
            <p className="mr-auto text-[12px] text-muted-foreground">
              必填：客戶、顯示名稱、查詢日期、專案類型、負責 PM
            </p>
            <Button type="button" variant="secondary" onClick={onBack} disabled={!!submitting}>
              取消
            </Button>
            <Button
              type="button"
              variant="outline"
              className="gap-1.5 border-teal-300 text-teal-800 hover:bg-teal-50"
              onClick={() => void submit(true)}
              disabled={!!submitting}
            >
              {submitting === 'quote' ? <Loader2 size={14} className="animate-spin" /> : <FileSignature size={14} />}
              建立並開報價單
            </Button>
            <Button
              type="button"
              className="gap-1.5 bg-teal-600 text-white hover:bg-teal-700"
              onClick={() => void submit(false)}
              disabled={!!submitting}
            >
              {submitting === 'create' ? <Loader2 size={14} className="animate-spin" /> : <FileEdit size={14} />}
              建立提案
            </Button>
          </div>
        }
      />
    </div>
  );
}

function LockedTab({ tab }: { tab: (typeof LOCKED_TABS)[number] }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected="false"
      aria-disabled="true"
      disabled
      title="建立提案後啟用"
      className={cn(
        'inline-flex shrink-0 cursor-not-allowed items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent px-3 py-2.5 text-[13px] font-medium text-slate-300',
      )}
    >
      <tab.icon size={14} className="shrink-0" />
      {tab.label}
    </button>
  );
}
