import { useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { FileText, Link2, Plus, User } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { useQuotationSection } from '@/context/QuotationSectionContext';
import { useQuotationProjectTypes } from '@/hooks/useQuotationProjectTypes';
import type { StaffSelectOption } from '@/hooks/useActiveStaffOptions';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { RequiredMark } from '@/components/ui/required-mark';
import { ClientFormModal } from '@/components/crm/ClientFormModal';
import { toQuotationClientSelectOption } from '@/data/quotationClientList';
import { formatProjectTypes, projectTypesNeedWebsiteLink } from '@/data/pitchingData';
import { invokeContentFunction } from '@/lib/contentApi';
import {
  SERVICE_PERIOD_FIELDS,
  servicePeriodDate,
  withServicePeriodDate,
  type ServicePeriods,
} from '@/lib/servicePeriods';
import {
  companyNamesForClient,
  handoverDateLabel,
  showEventDetails,
  todayIso,
  type ClientCreator,
  type ClientOption,
  type PitchingFormValues,
} from '@/lib/pitchingProjectForm';
import { ClientWebsiteSelectField } from './ClientWebsiteSelectField';

const SLASH_COMMANDS = [
  { mode: 'expand' as const, label: '/擴寫提案' },
  { mode: 'condense' as const, label: '/精簡重點' },
  { mode: 'items' as const, label: '/生成報價細項' },
];

function formatEnquiryDateLabel(iso: string): string {
  if (!iso) return '';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const [y, m, d] = parts;
  return `${y}年${parseInt(m!, 10)}月${parseInt(d!, 10)}日`;
}

function ServicePeriodDateFields({
  periods,
  onChange,
}: {
  periods: ServicePeriods;
  onChange: (next: ServicePeriods) => void;
}) {
  const currentYear = new Date().getFullYear();
  return (
    <div className="space-y-4">
      {SERVICE_PERIOD_FIELDS.map((field) => (
        <div key={field.key} className="space-y-2">
          <p className="text-[12px] font-medium text-foreground">
            {field.labelZh} {field.labelEn}
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {(['startDate', 'endDate'] as const).map((bound) => {
              const value = servicePeriodDate(periods, field.key, bound);
              const boundLabel = bound === 'startDate' ? '開始日期' : '結束日期';
              const boundEn = bound === 'startDate' ? 'Start Date' : 'End Date';
              return (
                <div key={bound}>
                  <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
                    {boundLabel} {boundEn}
                  </label>
                  <Input
                    type="date"
                    value={value}
                    min={`${currentYear - 2}-01-01`}
                    max={`${currentYear + 2}-12-31`}
                    aria-label={`${field.labelZh}${boundLabel}`}
                    onChange={(e) => onChange(withServicePeriodDate(periods, field.key, bound, e.target.value))}
                    className="h-9 w-full text-[13px]"
                  />
                  {value ? (
                    <p className="mt-1 text-[11px] text-muted-foreground">已選：{formatEnquiryDateLabel(value)}</p>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function ProjectTypeSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const { moduleId, scoped, typeOptions: sectionOptions } = useQuotationSection();
  const { types } = useQuotationProjectTypes();
  const catalogOptions = useMemo(() => {
    const rows = (scoped ? types.filter((type) => type.section === moduleId) : types).filter(
      (type) => type.isActive,
    );
    return rows.map((type) => ({ id: type.id, code: type.code, label: type.display }));
  }, [moduleId, scoped, types]);
  const typeOptions = catalogOptions.length ? catalogOptions : sectionOptions;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {typeOptions.map((opt) => {
          const selected = value === opt.id || value === opt.code;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              className={cn(
                'rounded-md border px-3 py-1.5 text-[13px] font-medium transition-colors',
                selected
                  ? 'border-teal-300 bg-teal-50 text-teal-800'
                  : 'border-border bg-white text-muted-foreground hover:bg-muted/40',
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      {value ? (
        <p className="text-[11px] text-muted-foreground">已選：{formatProjectTypes(value)}</p>
      ) : null}
    </div>
  );
}

interface Props {
  form: PitchingFormValues;
  setForm: Dispatch<SetStateAction<PitchingFormValues>>;
  clientOptions: ClientOption[];
  staffOptions: StaffSelectOption[];
  onCreateClient?: ClientCreator;
  hideWebsiteField?: boolean;
  disabled?: boolean;
  /** 表單下方的操作列（儲存變更／建立提案）。 */
  footer?: ReactNode;
}

/**
 * 分域共用的 Pitching / Project 表單核心。
 *
 * - 開發項目：隱藏活動資料，顯示網站/系統與服務期，日期叫「交付日期」。
 * - 市場項目：保留活動資料，日期叫「活動日期」。
 * - 可嵌於三級菜單「項目表單」、新建全頁工作區或 Asana 匯入抽屜。
 */
export function PitchingProjectForm({
  form,
  setForm,
  clientOptions,
  staffOptions,
  onCreateClient,
  hideWebsiteField = false,
  disabled = false,
  footer,
}: Props) {
  const { moduleId } = useQuotationSection();
  const { types: quotationProjectTypes } = useQuotationProjectTypes();
  const showServicePeriods = moduleId === 'system-dev';
  const [showQuickAddClient, setShowQuickAddClient] = useState(false);
  const [savingClient, setSavingClient] = useState(false);
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashBusy, setSlashBusy] = useState(false);
  const currentYear = new Date().getFullYear();

  const dateLabel = handoverDateLabel(moduleId, form.projectTypeId, quotationProjectTypes);
  const eventDetailsVisible = showEventDetails(moduleId, form.projectTypeId, quotationProjectTypes);
  const clientCompany = companyNamesForClient(form.clientId, clientOptions);

  const applyClient = (clientId: string, clientName: string) => {
    setForm((prev) => ({
      ...prev,
      clientId,
      clientName,
      displayName: prev.displayName || clientName,
    }));
  };

  const handleClientChange = (clientId: string) => {
    const client = clientOptions.find((c) => c.value === clientId);
    applyClient(clientId, client?.label ?? '');
  };

  const handleQuickAddClient = async (input: Parameters<ClientCreator>[0]) => {
    if (!onCreateClient) return null;
    setSavingClient(true);
    try {
      const client = await onCreateClient(input);
      if (!client) {
        toast.error('儲存客戶失敗');
        return null;
      }
      const option = toQuotationClientSelectOption(client);
      applyClient(client.id, option.label);
      return client;
    } finally {
      setSavingClient(false);
    }
  };

  /** Slash 指令沿用既有 quote-studio pitching_rewrite_text，結果回填描述。 */
  const runSlashCommand = async (mode: 'expand' | 'condense' | 'items') => {
    const text = form.description.trim();
    if (!text) {
      toast.error('請先輸入提案描述');
      return;
    }
    setSlashOpen(false);
    setSlashBusy(true);
    try {
      const res = await invokeContentFunction<{ text?: string }>('quote-studio', {
        action: 'pitching_rewrite_text',
        mode,
        text,
      });
      const next = String(res?.text || '').trim();
      if (!next) throw new Error('AI 未回傳內容');
      setForm((prev) => ({ ...prev, description: next }));
      toast.success('已更新提案描述');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'AI 處理失敗，請再試一次');
    } finally {
      setSlashBusy(false);
    }
  };

  const formCard = (
    <div className="space-y-6 rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-5 shadow-card sm:p-6">
      <section className="space-y-3">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold">
          <User size={15} className="text-teal-600" />
          客戶 Customer
        </h3>
        <div>
          <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
            客戶 Customer<RequiredMark />
          </label>
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <SearchableSelect
                value={form.clientId}
                onValueChange={handleClientChange}
                options={clientOptions}
                placeholder="搜尋客戶..."
                searchPlaceholder="搜尋客戶名稱..."
                emptyText="找不到客戶"
              />
            </div>
            {onCreateClient && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowQuickAddClient(true)}
                disabled={disabled}
                className="h-9 shrink-0 gap-1.5 border-teal-200 bg-teal-50 text-[13px] text-teal-700 hover:bg-teal-100"
              >
                <Plus size={14} /> 新增客戶
              </Button>
            )}
          </div>
        </div>
      </section>

      <section className="space-y-4 border-t border-border pt-5">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold">
          <FileText size={15} className="text-teal-600" />
          提案詳細 Pitching Details
        </h3>

        <div>
          <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
            顯示名稱 Display Name<RequiredMark />
          </label>
          <Input
            value={form.displayName}
            onChange={(e) => setForm((prev) => ({ ...prev, displayName: e.target.value }))}
            placeholder="客戶顯示名稱（可自行修改）"
            className="h-9 text-[13px]"
          />
          <p className="mt-1 text-[11px] text-muted-foreground">
            系統會使用此名稱作為主要顯示，選擇客戶時會自動填入，可手動覆蓋
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
              查詢日期 Enquiry Date<RequiredMark />
            </label>
            <Input
              type="date"
              value={form.inquiryDate}
              min={`${currentYear}-01-01`}
              max={`${currentYear + 1}-12-31`}
              onChange={(e) => setForm((prev) => ({ ...prev, inquiryDate: e.target.value }))}
              className="h-9 w-full text-[13px]"
            />
            {form.inquiryDate && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                已選：{formatEnquiryDateLabel(form.inquiryDate)}
              </p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
              簽約日期 Signed Date
            </label>
            <Input
              type="date"
              value={form.signedDate}
              min={`${currentYear - 2}-01-01`}
              max={`${currentYear + 2}-12-31`}
              onChange={(e) => setForm((prev) => ({ ...prev, signedDate: e.target.value }))}
              className="h-9 w-full text-[13px]"
            />
            {form.signedDate && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                已選：{formatEnquiryDateLabel(form.signedDate)}
              </p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
              {dateLabel} Handover Date
            </label>
            <Input
              type="date"
              value={form.handoverDate}
              min={`${currentYear - 2}-01-01`}
              max={`${currentYear + 2}-12-31`}
              onChange={(e) => setForm((prev) => ({ ...prev, handoverDate: e.target.value }))}
              className="h-9 w-full text-[13px]"
            />
            {form.handoverDate && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                已選：{formatEnquiryDateLabel(form.handoverDate)}
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
              合約開始日期 Contract Start Date
            </label>
            <Input
              type="date"
              value={form.contractStartDate}
              min={`${currentYear - 2}-01-01`}
              max={`${currentYear + 2}-12-31`}
              onChange={(e) => setForm((prev) => ({ ...prev, contractStartDate: e.target.value }))}
              className="h-9 w-full text-[13px]"
            />
            {form.contractStartDate && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                已選：{formatEnquiryDateLabel(form.contractStartDate)}
              </p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
              合約結束日期 Contract End Date
            </label>
            <Input
              type="date"
              value={form.contractEndDate}
              min={`${currentYear - 2}-01-01`}
              max={`${currentYear + 2}-12-31`}
              onChange={(e) => setForm((prev) => ({ ...prev, contractEndDate: e.target.value }))}
              className="h-9 w-full text-[13px]"
            />
            {form.contractEndDate && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                已選：{formatEnquiryDateLabel(form.contractEndDate)}
              </p>
            )}
          </div>
        </div>

        {showServicePeriods && (
          <ServicePeriodDateFields
            periods={form.servicePeriods}
            onChange={(servicePeriods) => setForm((prev) => ({ ...prev, servicePeriods }))}
          />
        )}

        <div>
          <label className="mb-1.5 block text-[12px] font-medium text-muted-foreground">
            專案類型 Project Type<RequiredMark />
          </label>
          <ProjectTypeSelect
            value={form.projectTypeId}
            onChange={(projectTypeId) => setForm((prev) => ({ ...prev, projectTypeId }))}
          />
        </div>

        {!hideWebsiteField && projectTypesNeedWebsiteLink(form.projectTypeId) && (
          <ClientWebsiteSelectField
            value={form.webandsystemListId}
            onChange={(webandsystemListId) => setForm((prev) => ({ ...prev, webandsystemListId }))}
            clientId={form.clientId}
            companyNameZh={clientCompany.companyNameZh}
            companyNameEn={clientCompany.companyNameEn}
            clientName={form.clientName}
            displayName={form.displayName}
            projectTypes={form.projectTypeId}
          />
        )}

        <div>
          <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
            負責 PM<RequiredMark />
          </label>
          <SearchableSelect
            value={form.mainPmId}
            onValueChange={(mainPmId) => setForm((prev) => ({ ...prev, mainPmId }))}
            options={staffOptions}
            placeholder="選擇負責 PM..."
            searchPlaceholder="搜尋同事名稱或電郵..."
            emptyText="找不到同事"
          />
        </div>

        <div className="relative">
          <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
            提案描述 Description
            {slashBusy ? <span className="ml-2 text-[11px] text-teal-700">AI 處理中…</span> : null}
            <span className="ml-2 text-[11px] text-muted-foreground/70">輸入 / 呼叫 AI 指令</span>
          </label>
          <textarea
            value={form.description}
            onChange={(e) => {
              const value = e.target.value;
              setForm((prev) => ({ ...prev, description: value }));
              setSlashOpen(/(^|\s)\/$/.test(value.trimEnd()));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setSlashOpen(false);
            }}
            placeholder="提案描述..."
            rows={6}
            className="w-full resize-none overflow-y-auto rounded-md border border-border bg-white px-3 py-2.5 text-[13px] leading-[1.5] focus:outline-none focus:ring-1 focus:ring-teal-500"
            style={{ height: '9.75rem', minHeight: '9.75rem', maxHeight: '9.75rem' }}
          />
          {slashOpen ? (
            <div className="absolute left-0 top-full z-20 mt-1 w-52 overflow-hidden rounded-md border border-border bg-white shadow-lg">
              {SLASH_COMMANDS.map((command) => (
                <button
                  key={command.mode}
                  type="button"
                  // onMouseDown：避免 textarea 先失焦導致選單消失。
                  onMouseDown={(event) => {
                    event.preventDefault();
                    void runSlashCommand(command.mode);
                  }}
                  className="block w-full px-3 py-2 text-left text-[12.5px] text-foreground hover:bg-teal-50"
                >
                  {command.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {eventDetailsVisible && (
          <div className="space-y-4 border-t border-border pt-4">
            <h4 className="text-[13px] font-semibold text-foreground">活動資料 Event Details</h4>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-muted-foreground">活動時間 Event Time</label>
                <Input
                  value={form.eventTime}
                  onChange={(e) => setForm((prev) => ({ ...prev, eventTime: e.target.value }))}
                  placeholder="例：18:00 - 22:30"
                  className="h-9 text-[13px]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium text-muted-foreground">活動地點 Venue</label>
                <Input
                  value={form.eventVenue}
                  onChange={(e) => setForm((prev) => ({ ...prev, eventVenue: e.target.value }))}
                  placeholder="例：香港君悅酒店大禮堂"
                  className="h-9 text-[13px]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium text-muted-foreground">預計人數 Estimated Pax</label>
                <Input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={form.estimatedPax}
                  onChange={(e) => setForm((prev) => ({ ...prev, estimatedPax: e.target.value }))}
                  placeholder="例：200"
                  className="h-9 text-[13px]"
                />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              開報價單時，活動日期、時間、地點與預計人數會一併帶入；留空則報價單對應欄位保持空白。
            </p>
          </div>
        )}
      </section>

      <section className="space-y-3 border-t border-border pt-5">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold">
          <Link2 size={15} className="text-teal-600" />
          連結 Links
        </h3>
        <div>
          <label className="mb-1 block text-[12px] font-medium text-muted-foreground">Asana 連結</label>
          <Input
            type="url"
            value={form.asanaLink}
            onChange={(e) => setForm((prev) => ({ ...prev, asanaLink: e.target.value }))}
            placeholder="https://app.asana.com/..."
            className="h-9 text-[13px]"
          />
        </div>
      </section>
    </div>
  );

  return (
    <>
      <div className="space-y-4">
        {formCard}
        {footer}
      </div>
      {onCreateClient && (
        <ClientFormModal
          open={showQuickAddClient}
          onClose={() => setShowQuickAddClient(false)}
          onSave={handleQuickAddClient}
          saving={savingClient}
          overlayClassName="z-[120]"
        />
      )}
    </>
  );
}

export { todayIso };
