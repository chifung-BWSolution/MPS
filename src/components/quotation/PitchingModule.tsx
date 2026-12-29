import { Suspense, useState, useMemo, useEffect, useRef, type ReactNode } from 'react';
import { Search, Plus, FileText, MessageSquare, ArrowLeft, Link2, Save, X, DollarSign, User, Pencil, Clock, FolderOpen, Wallet, Banknote, PieChart, CalendarDays, ShieldCheck, Loader2, FileSignature, FileCheck2, Sparkles, Gauge, Camera, FileEdit } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { AppLink } from '@/components/AppLink';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageControlRow, PageFilterResultBar, PageMetricCard, PageMetricGrid, PageSearchField, PAGE_SELECT_CLASS } from '@/components/layout/PageControls';
import { useQuotationSection } from '@/context/QuotationSectionContext';
import { filterBySectionProjectTypes } from '@/lib/quotationSectionScope';
import { useQuotationClientProjects, type QuotationClientProjectUpdate } from '@/hooks/useQuotationClientProjects';
import { useQuotationProjectTypes } from '@/hooks/useQuotationProjectTypes';
import { useQuotationClientList } from '@/hooks/useQuotationClientList';
import { useActiveStaffOptions, type StaffSelectOption } from '@/hooks/useActiveStaffOptions';
import {
  toQuotationClientSelectOption,
  type QuotationClient,
  type QuotationClientInput,
  type QuotationClientSelectOption,
} from '@/data/quotationClientList';
import { useQuotationClientDetailId } from '@/hooks/useQuotationClientDetailId';
import { useQuotationListQuery } from '@/hooks/useQuotationListQuery';
import { appHrefClickProps } from '@/lib/appNavigation';
import {
  buildQuotationProjectHref,
  buildQuotationProjectHash,
  buildQuotationCreateHash,
  closeInvoiceReceiptEditor,
  openInvoiceReceiptEditor,
  openQuotationProjectDetail,
  quotationProjectSubModule,
  readQuotationProjectNew,
  readQuotationProjectTab,
  readInvoiceReceiptDoc,
  readQuotationClientPage,
  replaceQuotationProjectHash,
  setQuotationProjectTabHash,
  writeSelectedQuotationProjectId,
  type InvoiceReceiptDocKind,
} from '@/lib/quotationProjectNavigation';
import { lazyNamed } from '@/lib/lazyNamed';
import { ClientFormModal } from '@/components/crm/ClientFormModal';
import { ClientWebsiteSelectField } from '@/components/quotation/ClientWebsiteSelectField';
import { fetchWebsiteHostingLinks } from '@/lib/hostingUsageApi';
import { MediaPublicationsField } from '@/components/quotation/MediaPublicationsField';
import { CrudModal } from '@/components/ui/crud-modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import {
  pitchingStatusConfig,
  PITCHING_EXPIRED_LABEL,
  PITCHING_LIST_STATUS_OPTIONS,
  PITCHING_STATUS_OPTIONS,
  calcRemainingDays,
  clientProjectColumnProgress,
  clientProjectProgressConfig,
  formatPitchingRemainingDays,
  matchesPitchingDealFilter,
  matchesPitchingStatusFilter,
  pitchingListCardCounts,
  pitchingRemainingDaysTone,
  pitchingRemainingDaysToneClass,
  type PitchingDealFilter,
  type PitchingStatusFilter,
  formatProjectTypes,
  formatMainPmName,
  formatRelatedClientName,
  matchesProjectTypeFilter,
  projectTypesNeedWebsiteLink,
  optionalIsoDate,
  resolvePitchingFormClient,
  type PitchingRecord,
  type PitchingStatus,
  type PitchingExpenseItem,
  type PitchingQuoteKind,
  type PitchingQuoteItem,
  withUserEditedFields,
} from '@/data/pitchingData';
import { PitchingBudgetTab } from '@/components/quotation/PitchingBudgetTab';
import { PitchingDocsTab } from '@/components/quotation/PitchingDocsTab';
import { PitchingIncomeTab } from '@/components/quotation/PitchingIncomeTab';
import { PitchingExpenseTab } from '@/components/quotation/PitchingExpenseTab';
import { PitchingCostAnalysisTab } from '@/components/quotation/PitchingCostAnalysisTab';
import { PitchingFollowUpsTab } from '@/components/quotation/PitchingFollowUpsTab';
import { PitchingWorkHoursTab } from '@/components/quotation/PitchingWorkHoursTab';
import { PitchingScheduleTab } from '@/components/quotation/PitchingScheduleTab';
import { PitchingSlaTab } from '@/components/quotation/PitchingSlaTab';
import { PitchingStatusConversionModal } from '@/components/quotation/PitchingStatusConversionModal';
import { allowedStatusTargets, isAllowedStatusTransition, needsConversionPopup } from '@/lib/clientProjectStatus';
import { QuotationBvCard } from '@/components/quotation/QuotationBvCard';
import { ClientProjectSidePanel } from '@/components/quotation/ClientProjectSidePanel';
import { PitchingInfoMetricsRow } from '@/components/quotation/PitchingInfoMetricsRow';
import { PitchingQuoteSummaryCard } from '@/components/quotation/PitchingQuoteSummaryCard';
import { ProjectAcceptanceSummaryCard } from '@/components/quotation/ProjectAcceptanceSummaryCard';
import { AcceptanceDraftDrawer } from '@/components/tools-center/quote-acceptance/AcceptanceDraftDrawer';
import { AcceptanceUploadDialog } from '@/components/tools-center/quote-acceptance/AcceptanceUploadDialog';
import { QuoteEsignDetailDrawer } from '@/components/tools-center/quote-esign/QuoteEsignDetailDrawer';
import { fetchProjectAcceptance } from '@/hooks/useProjectAcceptances';
import type { ProjectAcceptance } from '@/types/projectAcceptance';
import { PitchingQuoteItemsTab } from '@/components/quotation/PitchingQuoteItemsTab';
import { QuoteDraftDrawer } from '@/components/quotation/QuoteDraftDrawer';
import { PitchingAiPanel, type PitchingAiApplyPayload } from '@/components/quotation/PitchingAiPanel';
import { PitchingProjectForm } from '@/components/quotation/PitchingProjectForm';
import { PitchingCreateWorkspace } from '@/components/quotation/PitchingCreateWorkspace';
import {
  formFromRecord as pitchingFormValuesFromRecord,
  handoverDateLabel,
  showEventDetails,
  validatePitchingForm,
  type ClientCreator,
} from '@/lib/pitchingProjectForm';
import { InlineField, type FieldTone } from '@/components/quotation/InlineField';
import { PitchingCommandPalette, type PitchingCommand } from '@/components/quotation/PitchingCommandPalette';
import { primaryQuotesFrom, quoteSummaryFor, usePitchingQuoteSummary } from '@/hooks/usePitchingQuoteSummary';
import type { PitchingQuoteDetail, PitchingQuoteSummary } from '@/hooks/usePitchingQuoteSummary';
import { QUOTE_STATUS_LABEL, normalizeQuoteStatus } from '@/lib/quoteEsign';
import { quoteEsignHash, quoteEsignQuery, quoteEsignReturnTo } from '@/lib/quoteInbox';
import { canOpenAcceptanceEntry } from '@/lib/projectAcceptance';
import { quoteToolKindForProjectType } from '@/lib/quotePrefillFromPitching';
import { setPrimaryQuoteForPitching } from '@/lib/pitchingQuoteSync';
import { invokeContentFunction } from '@/lib/contentApi';
import { dateOrderWarnings, gpRatioWarning } from '@/lib/pitchingGuards';
import { CompletionPhotosSection } from '@/components/quotation/CompletionPhotosSection';
import {
  QuotationClientProjectTableHeaders,
  QuotationDeveloperCell,
  QuotationListMoneyCells,
  useQuotationListSort,
} from '@/components/quotation/QuotationListSortHeader';
import { useClientProjectTopDevelopers } from '@/hooks/useClientProjectTopDevelopers';
import { estimatedMoneyFor, QUOTATION_LIST_COLUMN_COUNT } from '@/lib/quotationListMoney';
import { toExternalHref } from '@/lib/externalUrl';
import {
  mediaPublicationsEqual,
  mediaPublicationsForWrite,
  parseMediaPublications,
  type MediaPublication,
} from '@/lib/mediaPublications';
import {
  SERVICE_PERIOD_FIELDS,
  parseServicePeriods,
  servicePeriodDate,
  validateServicePeriods,
  withServicePeriodDate,
  type ServicePeriods,
} from '@/lib/servicePeriods';
import { RequiredMark } from '@/components/ui/required-mark';

const InvoiceEditor = lazyNamed(() => import('@/components/quotation/InvoiceEditor'), 'InvoiceEditor');
const ReceiptEditor = lazyNamed(() => import('@/components/quotation/ReceiptEditor'), 'ReceiptEditor');
const WebsiteUsageTab = lazyNamed(() => import('@/components/website/WebsiteUsageTab'), 'WebsiteUsageTab');

export type PitchingFormValues = {
  clientId: string;
  clientName: string;
  displayName: string;
  inquiryDate: string;
  signedDate: string;
  handoverDate: string;
  contractStartDate: string;
  contractEndDate: string;
  servicePeriods: ServicePeriods;
  description: string;
  projectTypeId: string;
  mainPmId: string;
  webandsystemListId: string;
  asanaLink: string;
  /** 活動時間，自由文字（例：18:00 - 22:30）。 */
  eventTime: string;
  /** 活動地點／場地。 */
  eventVenue: string;
  /** 預計參與人數，表單內存字串，提交時轉整數。 */
  estimatedPax: string;
};

export type ClientOption = QuotationClientSelectOption;

function companyNamesForClient(clientId: string, clientOptions: ClientOption[]) {
  const client = clientOptions.find((c) => c.value === clientId);
  return {
    companyNameZh: client?.companyNameZh ?? '',
    companyNameEn: client?.companyNameEn ?? '',
  };
}

const todayIso = () => new Date().toISOString().split('T')[0]!;

/** 提案描述長文字欄位的 `/` 指令（Phase 2）。 */
const SLASH_COMMANDS = [
  { mode: 'expand' as const, label: '/擴寫提案' },
  { mode: 'condense' as const, label: '/精簡重點' },
  { mode: 'items' as const, label: '/生成報價細項' },
];

const emptyForm = (defaultMainPmId = ''): PitchingFormValues => ({
  clientId: '',
  clientName: '',
  displayName: '',
  inquiryDate: todayIso(),
  signedDate: '',
  handoverDate: '',
  contractStartDate: '',
  contractEndDate: '',
  servicePeriods: {},
  description: '',
  projectTypeId: '',
  mainPmId: defaultMainPmId,
  webandsystemListId: '',
  asanaLink: '',
  eventTime: '',
  eventVenue: '',
  estimatedPax: '',
});

function formFromRecord(record: PitchingRecord, clientOptions: ClientOption[]): PitchingFormValues {
  const { clientId, clientName } = resolvePitchingFormClient(record, clientOptions);
  return {
    clientId,
    clientName,
    displayName: record.displayName,
    inquiryDate: record.inquiryDate,
    signedDate: optionalIsoDate(record.signedDate) ?? '',
    handoverDate: optionalIsoDate(record.handoverDate) ?? '',
    contractStartDate: optionalIsoDate(record.contractStartDate) ?? '',
    contractEndDate: optionalIsoDate(record.contractEndDate) ?? '',
    servicePeriods: parseServicePeriods(record.servicePeriods),
    description: record.description ?? '',
    projectTypeId: record.projectTypeId ?? '',
    mainPmId: record.mainPmId ?? '',
    webandsystemListId: record.webandsystemListId ?? '',
    asanaLink: record.asanaLink ?? '',
    eventTime: record.eventTime ?? '',
    eventVenue: record.eventVenue ?? '',
    estimatedPax: record.estimatedPax != null ? String(record.estimatedPax) : '',
  };
}

/** 表單內的預計人數字串轉整數；空白、負值、非數字都視為未填。 */
function parseEstimatedPax(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return undefined;
  return Math.round(parsed);
}

export function pitchingFormToUpdate(form: PitchingFormValues): QuotationClientProjectUpdate {
  return {
    clientId: form.clientId.trim(),
    clientName: form.clientName.trim(),
    displayName: form.displayName.trim(),
    inquiryDate: form.inquiryDate,
    signedDate: form.signedDate,
    handoverDate: form.handoverDate,
    contractStartDate: form.contractStartDate,
    contractEndDate: form.contractEndDate,
    servicePeriods: parseServicePeriods(form.servicePeriods),
    description: form.description.trim() || undefined,
    projectTypeId: form.projectTypeId,
    mainPmId: form.mainPmId.trim(),
    webandsystemListId: form.webandsystemListId.trim(),
    asanaLink: form.asanaLink.trim() || undefined,
    eventTime: form.eventTime.trim() || undefined,
    eventVenue: form.eventVenue.trim() || undefined,
    estimatedPax: parseEstimatedPax(form.estimatedPax),
  };
}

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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {(['startDate', 'endDate'] as const).map((bound) => {
              const value = servicePeriodDate(periods, field.key, bound);
              const boundLabel = bound === 'startDate' ? '開始日期' : '結束日期';
              const boundEn = bound === 'startDate' ? 'Start Date' : 'End Date';
              return (
                <div key={bound}>
                  <label className="text-[12px] font-medium text-muted-foreground block mb-1">
                    {boundLabel} {boundEn}
                  </label>
                  <Input
                    type="date"
                    value={value}
                    min={`${currentYear - 2}-01-01`}
                    max={`${currentYear + 2}-12-31`}
                    aria-label={`${field.labelZh}${boundLabel}`}
                    onChange={(e) => onChange(withServicePeriodDate(periods, field.key, bound, e.target.value))}
                    className="h-9 text-[13px] w-full"
                  />
                  {value ? (
                    <p className="text-[11px] text-muted-foreground mt-1">已選：{formatEnquiryDateLabel(value)}</p>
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

export function PitchingStatusBadge({
  status,
  className,
}: {
  status: PitchingStatus;
  className?: string;
}) {
  const config = pitchingStatusConfig[status];
  return (
    <span className={cn('inline-block text-[12px] font-medium px-2 py-1 rounded-sm whitespace-nowrap', config.bgColor, config.color, className)}>
      {config.label}
    </span>
  );
}

export function PitchingStatusSelect({
  value,
  onChange,
  allowedTargets,
  className,
}: {
  value: PitchingStatus;
  onChange: (status: PitchingStatus) => void;
  allowedTargets?: PitchingStatus[];
  className?: string;
}) {
  const config = pitchingStatusConfig[value];
  const options = allowedTargets
    ? Array.from(new Set([value, ...allowedTargets]))
    : PITCHING_STATUS_OPTIONS;
  return (
    <select
      value={value}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => onChange(e.target.value as PitchingStatus)}
      className={cn(
        'text-[12px] font-medium px-2 py-1 rounded-sm border border-transparent cursor-pointer whitespace-nowrap',
        'hover:ring-1 hover:ring-teal-400 focus:outline-none focus:ring-1 focus:ring-teal-500',
        config.bgColor,
        config.color,
        className,
      )}
      aria-label="變更狀態"
    >
      {options.map((status) => (
        <option key={status} value={status}>
          {pitchingStatusConfig[status].label}
        </option>
      ))}
    </select>
  );
}

export function ProjectDisplayNameCell({
  record,
  quoteSummary,
}: {
  record: PitchingRecord;
  quoteSummary?: PitchingQuoteSummary;
}) {
  const pitchingCode = record.pitchingId !== record.id ? record.pitchingId : '';
  const quoteHint = quoteSummary && quoteSummary.count > 0 ? quoteSummary : null;
  return (
    <td className="px-4 py-3">
      <a
        href={buildQuotationProjectHref(record.id, record.status)}
        className="text-[14px] font-medium text-inherit hover:text-teal-700"
        onClick={(e) => e.stopPropagation()}
      >
        {record.displayName}
      </a>
      {pitchingCode ? (
        <p className="text-[11px] text-muted-foreground mt-0.5">{pitchingCode}</p>
      ) : null}
      {quoteHint ? (
        <p className="text-[11px] text-muted-foreground mt-0.5">
          報價 {quoteHint.count} 張 ·{' '}
          {quoteHint.latestStatus ? quoteStatusShortLabel(quoteHint.latestStatus) : '—'}
        </p>
      ) : null}
    </td>
  );
}

function quoteStatusShortLabel(status: string): string {
  const label = QUOTE_STATUS_LABEL[normalizeQuoteStatus(status)];
  return label ?? status;
}

function AsanaLogoIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="5.2" r="3.2" fill="currentColor" />
      <circle cx="6.4" cy="16.8" r="3.2" fill="currentColor" />
      <circle cx="17.6" cy="16.8" r="3.2" fill="currentColor" />
    </svg>
  );
}

function clientProjectAsanaHref(record: {
  asanaLink?: string | null;
  asanaTaskGid?: string | null;
}): string {
  const asanaRaw = record.asanaLink?.trim() || '';
  if (asanaRaw) return toExternalHref(asanaRaw);
  const gid = record.asanaTaskGid?.trim() || '';
  return gid ? `https://app.asana.com/0/0/${gid}` : '';
}

const listActionIconClass =
  'p-1.5 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors inline-flex';
const listActionIconDisabledClass = 'p-1.5 rounded-md text-muted-foreground/30 inline-flex';

export function ProjectListActionCell({
  record,
  onEdit,
}: {
  record: PitchingRecord;
  onEdit: (record: PitchingRecord) => void;
}) {
  const asanaHref = clientProjectAsanaHref(record);

  return (
    <td className="px-4 py-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-1">
        {asanaHref ? (
          <a
            href={asanaHref}
            target="_blank"
            rel="noopener noreferrer"
            className={`${listActionIconClass} text-[#F06A6A] hover:text-[#F06A6A]`}
            aria-label="開啟 Asana"
          >
            <AsanaLogoIcon />
          </a>
        ) : (
          <span className={listActionIconDisabledClass} aria-disabled="true" title="尚未設定 Asana 連結">
            <AsanaLogoIcon />
          </span>
        )}
        <button
          type="button"
          onClick={() => onEdit(record)}
          className={listActionIconClass}
          aria-label={`編輯 ${record.displayName}`}
        >
          <Pencil size={13} />
        </button>
      </div>
    </td>
  );
}

export function RemainingDaysCell({
  inquiryDate,
  status,
  signedDate,
  handoverDate,
}: {
  inquiryDate: string;
  status: PitchingStatus;
  signedDate?: string;
  handoverDate?: string;
}) {
  const progress = clientProjectColumnProgress(status, signedDate, handoverDate);
  if (status === 'confirmed') {
    if (!progress) return <span className="text-muted-foreground">—</span>;
    const config = clientProjectProgressConfig[progress];
    return (
      <span className={cn('text-[12px] font-medium px-2 py-1 rounded-sm', config.bgColor, config.color)}>
        {config.label}
      </span>
    );
  }

  const days = calcRemainingDays(inquiryDate, status);
  if (days === null) return <span className="text-muted-foreground">—</span>;
  const tone = pitchingRemainingDaysTone(days);
  return (
    <span className={cn(days > 0 && 'tabular-nums', pitchingRemainingDaysToneClass[tone])}>
      {formatPitchingRemainingDays(days)}
    </span>
  );
}

const listFilterSelectClass =
  'text-[13px] text-[#0d1a2d] border border-border rounded-md px-3 py-2 bg-white focus:outline-none focus:ring-1 focus:ring-teal-500';

export function PitchingDealFilterSelect({
  value,
  onChange,
}: {
  value: PitchingDealFilter;
  onChange: (next: PitchingDealFilter) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as PitchingDealFilter)}
      className={listFilterSelectClass}
    >
      <option value="all">全部狀態</option>
      <option value="hide_failed">隱藏未能成交</option>
      <option value="show_failed">顯示未能成交</option>
    </select>
  );
}

export function PitchingStatusFilterSelect({
  value,
  onChange,
}: {
  value: PitchingStatusFilter;
  onChange: (next: PitchingStatusFilter) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as PitchingStatusFilter)}
      className={listFilterSelectClass}
    >
      <option value="all">全部項目狀態</option>
      {PITCHING_LIST_STATUS_OPTIONS.map((status) => (
        <option key={status} value={status}>
          {pitchingStatusConfig[status].label}
        </option>
      ))}
    </select>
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

  useEffect(() => {
    if (!value || catalogOptions.length === 0) return;
    const match = catalogOptions.find((opt) => opt.id === value || opt.code === value);
    if (!match || match.id === value) return;
    onChange(match.id);
  }, [catalogOptions, onChange, value]);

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
                'px-3 py-1.5 rounded-md text-[13px] font-medium border transition-colors',
                selected
                  ? 'bg-teal-50 border-teal-300 text-teal-800'
                  : 'bg-white border-border text-muted-foreground hover:bg-muted/40',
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

export function PitchingFormModal({
  isOpen,
  onClose,
  onSubmit,
  clientOptions,
  staffOptions,
  defaultMainPmId,
  defaultValues,
  defaultsKey,
  createTitle,
  initialRecord,
  onCreateClient,
  hideWebsiteField = false,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (form: PitchingFormValues) => void | Promise<void>;
  clientOptions: ClientOption[];
  staffOptions: StaffSelectOption[];
  defaultMainPmId?: string;
  /** Prefills create mode (e.g. Asana import). Ignored when editing. */
  defaultValues?: Partial<PitchingFormValues> | null;
  defaultsKey?: string;
  createTitle?: string;
  initialRecord?: PitchingRecord | null;
  onCreateClient?: (input: QuotationClientInput) => Promise<QuotationClient | null>;
  /** Hide the website/system picker when creating a project from the website dialog. */
  hideWebsiteField?: boolean;
}) {
  const { moduleId } = useQuotationSection();
  const { types: legacyProjectTypes } = useQuotationProjectTypes();
  const showServicePeriods = moduleId === 'system-dev';
  const [form, setForm] = useState<PitchingFormValues>(emptyForm);
  const legacyHandoverLabel = handoverDateLabel(moduleId, form.projectTypeId, legacyProjectTypes);
  const legacyShowEventDetails = showEventDetails(moduleId, form.projectTypeId, legacyProjectTypes);
  const [submitting, setSubmitting] = useState(false);
  const [showQuickAddClient, setShowQuickAddClient] = useState(false);
  const [savingClient, setSavingClient] = useState(false);
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashBusy, setSlashBusy] = useState(false);
  const isEdit = Boolean(initialRecord);
  const isAsanaImport = Boolean(defaultsKey || defaultValues) && !isEdit;

  useEffect(() => {
    if (!isOpen) return;
    if (initialRecord) {
      setForm(formFromRecord(initialRecord, clientOptions));
    } else {
      const fallbackPm = defaultMainPmId ?? '';
      setForm({
        ...emptyForm(fallbackPm),
        ...defaultValues,
        servicePeriods: parseServicePeriods(defaultValues?.servicePeriods),
        mainPmId: defaultValues?.mainPmId?.trim() || fallbackPm,
      });
    }
    setShowQuickAddClient(false);
    // Only reset when the dialog opens or the source row changes — not when the client list refreshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialRecord?.id, defaultsKey]);

  const handleClose = () => {
    setForm(emptyForm(defaultMainPmId ?? ''));
    setShowQuickAddClient(false);
    onClose();
  };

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

  const handleQuickAddClient = async (input: QuotationClientInput) => {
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

  const handleSubmit = async () => {
    if (!isEdit && !form.clientId.trim()) {
      toast.error('請選擇客戶');
      return;
    }
    if (!form.displayName.trim()) {
      toast.error('請填寫顯示名稱');
      return;
    }
    if (!form.inquiryDate) {
      toast.error('請選擇查詢日期');
      return;
    }
    if (form.contractStartDate && form.contractEndDate && form.contractEndDate < form.contractStartDate) {
      toast.error('合約結束日期不可早於開始日期');
      return;
    }
    if (showServicePeriods) {
      const periodError = validateServicePeriods(form.servicePeriods);
      if (periodError) {
        toast.error(periodError);
        return;
      }
    }
    if (!form.projectTypeId) {
      toast.error('請選擇專案類型');
      return;
    }
    if (!form.mainPmId.trim()) {
      toast.error('請選擇負責 PM');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(form);
    } finally {
      setSubmitting(false);
    }
  };

  const currentYear = new Date().getFullYear();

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

  return (
    <>
    <CrudModal
      isOpen={isOpen}
      onClose={handleClose}
      title={
        isEdit
          ? '編輯提案 Edit Pitching'
          : createTitle || (isAsanaImport ? '從 Asana 新增項目' : '新增提案 New Pitching')
      }
      size="xl"
    >
      <div className="space-y-6 pb-2">
        <section className="space-y-3">
          <h3 className="text-[14px] font-semibold flex items-center gap-2">
            <User size={15} className="text-teal-600" />
            客戶 Customer
          </h3>
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1">
              客戶 Customer{isEdit ? null : <RequiredMark />}
            </label>
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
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
                  className="h-9 shrink-0 gap-1.5 text-[13px] border-teal-200 text-teal-700 bg-teal-50 hover:bg-teal-100"
                >
                  <Plus size={14} /> 新增客戶
                </Button>
              )}
            </div>
          </div>
        </section>

        <section className="space-y-4 border-t border-border pt-5">
          <h3 className="text-[14px] font-semibold flex items-center gap-2">
            <FileText size={15} className="text-teal-600" />
            提案詳細 Pitching Details
          </h3>

          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1">顯示名稱 Display Name<RequiredMark /></label>
            <Input
              value={form.displayName}
              onChange={(e) => setForm((prev) => ({ ...prev, displayName: e.target.value }))}
              placeholder="客戶顯示名稱（可自行修改）"
              className="h-9 text-[13px]"
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              系統會使用此名稱作為主要顯示，選擇客戶時會自動填入，可手動覆蓋
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="text-[12px] font-medium text-muted-foreground block mb-1">查詢日期 Enquiry Date<RequiredMark /></label>
              <Input
                type="date"
                value={form.inquiryDate}
                min={`${currentYear}-01-01`}
                max={`${currentYear + 1}-12-31`}
                onChange={(e) => setForm((prev) => ({ ...prev, inquiryDate: e.target.value }))}
                className="h-9 text-[13px] w-full"
              />
              {form.inquiryDate && (
                <p className="text-[11px] text-muted-foreground mt-1">
                  已選：{formatEnquiryDateLabel(form.inquiryDate)}
                  {isEdit ? '' : '（預設為新增當日）'}
                </p>
              )}
            </div>
            <div>
              <label className="text-[12px] font-medium text-muted-foreground block mb-1">簽約日期 Signed Date</label>
              <Input
                type="date"
                value={form.signedDate}
                min={`${currentYear - 2}-01-01`}
                max={`${currentYear + 2}-12-31`}
                onChange={(e) => setForm((prev) => ({ ...prev, signedDate: e.target.value }))}
                className="h-9 text-[13px] w-full"
              />
              {form.signedDate && (
                <p className="text-[11px] text-muted-foreground mt-1">
                  已選：{formatEnquiryDateLabel(form.signedDate)}
                </p>
              )}
            </div>
            <div>
              <label className="text-[12px] font-medium text-muted-foreground block mb-1">{legacyHandoverLabel} Handover Date</label>
              <Input
                type="date"
                value={form.handoverDate}
                min={`${currentYear - 2}-01-01`}
                max={`${currentYear + 2}-12-31`}
                onChange={(e) => setForm((prev) => ({ ...prev, handoverDate: e.target.value }))}
                className="h-9 text-[13px] w-full"
              />
              {form.handoverDate && (
                <p className="text-[11px] text-muted-foreground mt-1">
                  已選：{formatEnquiryDateLabel(form.handoverDate)}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-[12px] font-medium text-muted-foreground block mb-1">合約開始日期 Contract Start Date</label>
              <Input
                type="date"
                value={form.contractStartDate}
                min={`${currentYear - 2}-01-01`}
                max={`${currentYear + 2}-12-31`}
                onChange={(e) => setForm((prev) => ({ ...prev, contractStartDate: e.target.value }))}
                className="h-9 text-[13px] w-full"
              />
              {form.contractStartDate && (
                <p className="text-[11px] text-muted-foreground mt-1">
                  已選：{formatEnquiryDateLabel(form.contractStartDate)}
                </p>
              )}
            </div>
            <div>
              <label className="text-[12px] font-medium text-muted-foreground block mb-1">合約結束日期 Contract End Date</label>
              <Input
                type="date"
                value={form.contractEndDate}
                min={`${currentYear - 2}-01-01`}
                max={`${currentYear + 2}-12-31`}
                onChange={(e) => setForm((prev) => ({ ...prev, contractEndDate: e.target.value }))}
                className="h-9 text-[13px] w-full"
              />
              {form.contractEndDate && (
                <p className="text-[11px] text-muted-foreground mt-1">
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
            <label className="text-[12px] font-medium text-muted-foreground block mb-1.5">專案類型 Project Type<RequiredMark /></label>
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
              companyNameZh={companyNamesForClient(form.clientId, clientOptions).companyNameZh}
              companyNameEn={companyNamesForClient(form.clientId, clientOptions).companyNameEn}
              clientName={form.clientName}
              displayName={form.displayName}
              projectTypes={form.projectTypeId}
            />
          )}

          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1">負責 PM<RequiredMark /></label>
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
            <label className="text-[12px] font-medium text-muted-foreground block mb-1">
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
              className="w-full text-[13px] border border-border rounded-md px-3 py-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-teal-500 resize-none overflow-y-auto leading-[1.5]"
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

          {legacyShowEventDetails && (
            <div className="border-t border-border pt-4 space-y-4">
              <h4 className="text-[13px] font-semibold text-foreground">活動資料 Event Details</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="text-[12px] font-medium text-muted-foreground block mb-1">活動時間 Event Time</label>
                  <Input
                    value={form.eventTime}
                    onChange={(e) => setForm((prev) => ({ ...prev, eventTime: e.target.value }))}
                    placeholder="例：18:00 - 22:30"
                    className="h-9 text-[13px]"
                  />
                </div>
                <div>
                  <label className="text-[12px] font-medium text-muted-foreground block mb-1">活動地點 Venue</label>
                  <Input
                    value={form.eventVenue}
                    onChange={(e) => setForm((prev) => ({ ...prev, eventVenue: e.target.value }))}
                    placeholder="例：香港君悅酒店大禮堂"
                    className="h-9 text-[13px]"
                  />
                </div>
                <div>
                  <label className="text-[12px] font-medium text-muted-foreground block mb-1">預計人數 Estimated Pax</label>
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
          <h3 className="text-[14px] font-semibold flex items-center gap-2">
            <Link2 size={15} className="text-teal-600" />
            連結 Links
          </h3>
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1">Asana 連結</label>
            <Input
              type="url"
              value={form.asanaLink}
              onChange={(e) => setForm((prev) => ({ ...prev, asanaLink: e.target.value }))}
              placeholder="https://app.asana.com/..."
              className="h-9 text-[13px]"
            />
          </div>
        </section>

        <div className="flex justify-end gap-3 pt-2 border-t border-border">
          <Button variant="secondary" onClick={handleClose} className="gap-1.5" disabled={submitting}>
            <X size={14} /> 取消
          </Button>
          <Button
            className="bg-teal-600 hover:bg-teal-700 text-white gap-1.5"
            onClick={() => void handleSubmit()}
            disabled={submitting}
          >
            <Save size={14} /> {submitting ? '儲存中…' : isEdit ? '儲存' : '建立'}
          </Button>
        </div>
      </div>
    </CrudModal>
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

function PitchingList({
  records,
  onView,
  onEdit,
}: {
  records: PitchingRecord[];
  onView: (record: PitchingRecord) => void;
  onEdit: (record: PitchingRecord) => void;
}) {
  const { typeOptions, moduleId } = useQuotationSection();
  const showDeveloper = moduleId === 'system-dev';
  const { query, setQuery } = useQuotationListQuery('pitching');
  const searchQuery = query.q;
  const projectTypeFilter = query.type;
  const dealFilter = query.status;
  const projectStatusFilter = query.projectStatus;
  const developerIds = useMemo(() => records.map((record) => record.id), [records]);
  const { names: developerNames } = useClientProjectTopDevelopers(developerIds, showDeveloper);

  const withMoney = useMemo(
    () =>
      records.map((record) => ({
        ...record,
        ...estimatedMoneyFor(record),
        developerName: showDeveloper ? developerNames[record.id] || '' : '',
      })),
    [records, developerNames, showDeveloper],
  );

  const listScoped = useMemo(() => {
    return withMoney.filter((p) => {
      if (!matchesProjectTypeFilter(p.projectTypeId, projectTypeFilter)) return false;
      if (!matchesPitchingStatusFilter(p.status, projectStatusFilter)) return false;
      if (searchQuery) {
        const query = searchQuery.toLowerCase();
        return (
          p.pitchingId.toLowerCase().includes(query) ||
          p.clientName.toLowerCase().includes(query) ||
          p.displayName.toLowerCase().includes(query) ||
          formatProjectTypes(p.projectTypeId).toLowerCase().includes(query) ||
          formatMainPmName(p).toLowerCase().includes(query) ||
          p.assignedPmName.toLowerCase().includes(query) ||
          (p.developerName || '').toLowerCase().includes(query)
        );
      }
      return true;
    });
  }, [withMoney, searchQuery, projectTypeFilter, projectStatusFilter]);
  const filtered = useMemo(
    () => listScoped.filter((p) => matchesPitchingDealFilter(p.status, p.inquiryDate, dealFilter)),
    [listScoped, dealFilter],
  );
  const quoteProjectIds = useMemo(() => filtered.map((record) => record.id), [filtered]);
  const primaryQuoteMap = useMemo(() => primaryQuotesFrom(filtered), [filtered]);
  const { summary: quoteSummaries } = usePitchingQuoteSummary(quoteProjectIds, primaryQuoteMap);
  const { sorted, sortKey, sortDir, onSort } = useQuotationListSort(filtered, {
    sortKey: query.sort,
    sortDir: query.dir,
    onSortChange: (key, dir) => setQuery({ sort: key, dir }),
  });

  const cards = useMemo(() => pitchingListCardCounts(filtered, listScoped), [filtered, listScoped]);

  return (
    <div className="space-y-3">
      <PageMetricGrid>
        <PageMetricCard label="Pitching 總數" value={cards.total} />
        <PageMetricCard label={pitchingStatusConfig.initial.label} value={cards.initial} valueClassName={pitchingStatusConfig.initial.color} />
        <PageMetricCard label={pitchingStatusConfig.following_up.label} value={cards.followingUp} valueClassName={pitchingStatusConfig.following_up.color} />
        <PageMetricCard label={PITCHING_EXPIRED_LABEL} value={cards.failed} valueClassName="text-slate-500" />
      </PageMetricGrid>

      <PageControlRow>
        <PageSearchField
          value={searchQuery}
          onChange={(value) => setQuery({ q: value })}
          placeholder="搜尋客戶、顯示名稱、項目類型..."
        />
        <select
          value={projectTypeFilter}
          onChange={(e) => setQuery({ type: e.target.value })}
          className={PAGE_SELECT_CLASS}
          aria-label="項目類型"
        >
          <option value="all">全部項目類型</option>
          {typeOptions.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>
        <PitchingStatusFilterSelect
          value={projectStatusFilter}
          onChange={(projectStatus) => setQuery({ projectStatus })}
        />
        <PitchingDealFilterSelect
          value={dealFilter}
          onChange={(status) => setQuery({ status })}
        />
      </PageControlRow>
      <PageFilterResultBar
        filteredCount={filtered.length}
        totalCount={withMoney.length}
        onReset={() => setQuery({ q: '', type: 'all', projectStatus: 'all', status: 'all' })}
      />

      <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <QuotationClientProjectTableHeaders
                sortKey={sortKey}
                sortDir={sortDir}
                onSort={onSort}
                moneyColumns="estimated"
                showDeveloper={showDeveloper}
              />
            </thead>
            <tbody>
              {sorted.map((record) => (
                  <tr
                    key={record.id}
                    {...appHrefClickProps(buildQuotationProjectHref(record.id, record.status), () => onView(record))}
                    className="border-b border-border/50 hover:bg-muted/20 transition-colors cursor-pointer"
                  >
                    <td className="px-4 py-3 text-[13px] text-muted-foreground tabular-nums">{record.inquiryDate}</td>
                    <td className="px-4 py-3 text-[13px]">
                      <RemainingDaysCell
                        inquiryDate={record.inquiryDate}
                        status={record.status}
                        signedDate={record.signedDate}
                        handoverDate={record.handoverDate}
                      />
                    </td>
                    <td className="px-4 py-3 text-[13px] max-w-[180px]">{formatProjectTypes(record.projectTypeId)}</td>
                    <ProjectDisplayNameCell
                      record={record}
                      quoteSummary={quoteSummaryFor(quoteSummaries, record.id)}
                    />
                    <td className="px-4 py-3 text-[13px]">{formatRelatedClientName(record)}</td>
                    <td className="px-4 py-3 text-[13px]">{formatMainPmName(record)}</td>
                    {showDeveloper && <QuotationDeveloperCell name={record.developerName} />}
                    <QuotationListMoneyCells
                      income={record.income}
                      expense={record.expense}
                      gp={record.gp}
                    />
                    <td className="px-4 py-3 whitespace-nowrap">
                      <PitchingStatusBadge status={record.status} />
                    </td>
                    <ProjectListActionCell record={record} onEdit={onEdit} />
                  </tr>
                ))}
              {sorted.length === 0 && (
                <tr>
                  <td colSpan={QUOTATION_LIST_COLUMN_COUNT + (showDeveloper ? 1 : 0)} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                    沒有找到符合條件的 Pitching 紀錄
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

type DetailDraft = {
  clientId: string;
  clientName: string;
  displayName: string;
  inquiryDate: string;
  signedDate: string;
  handoverDate: string;
  contractStartDate: string;
  contractEndDate: string;
  servicePeriods: ServicePeriods;
  description: string;
  projectTypeId: string;
  webandsystemListId: string;
  mediaPublications: MediaPublication[];
  asanaLink: string;
  status: PitchingStatus;
  estimatedIncome: number | undefined;
  estimatedExpenses: PitchingExpenseItem[];
  quoteItems: PitchingQuoteItem[];
};

function draftFromRecord(record: PitchingRecord, clientOptions: ClientOption[]): DetailDraft {
  const { clientId, clientName } = resolvePitchingFormClient(record, clientOptions);
  return {
    clientId,
    clientName,
    displayName: record.displayName,
    inquiryDate: record.inquiryDate,
    signedDate: optionalIsoDate(record.signedDate) ?? '',
    handoverDate: optionalIsoDate(record.handoverDate) ?? '',
    contractStartDate: optionalIsoDate(record.contractStartDate) ?? '',
    contractEndDate: optionalIsoDate(record.contractEndDate) ?? '',
    servicePeriods: parseServicePeriods(record.servicePeriods),
    description: record.description ?? '',
    projectTypeId: record.projectTypeId ?? '',
    webandsystemListId: record.webandsystemListId ?? '',
    mediaPublications: parseMediaPublications(record.mediaPublications),
    asanaLink: record.asanaLink ?? '',
    status: record.status,
    estimatedIncome: record.estimatedIncome,
    estimatedExpenses: record.estimatedExpenses ?? [],
    quoteItems: record.quoteItems ?? [],
  };
}

function ReadOnlyField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <span className="text-[12px] text-muted-foreground block">{label}</span>
      <div className="text-[14px] font-medium mt-0.5 min-w-0 max-w-full break-all whitespace-normal">
        {children}
      </div>
    </div>
  );
}

export function PitchingDetail({
  record,
  clientOptions,
  clientContact,
  staffOptions,
  onCreateClient,
  autoOpenQuote = false,
  onAutoOpenQuoteDone,
  onBack,
  onSave,
  onRefresh,
}: {
  record: PitchingRecord;
  clientOptions: ClientOption[];
  /** 客戶檔案（quotation_client_list）的聯絡方式；按 client_id 取得，不重複存在 Pitching。 */
  clientContact?: { contactPerson: string; phone: string; email: string };
  staffOptions: StaffSelectOption[];
  onCreateClient?: ClientCreator;
  /** 「建立並開報價單」剛落庫：詳情頁首次掛載時自動滑出新建報價抽屜。 */
  autoOpenQuote?: boolean;
  onAutoOpenQuoteDone?: () => void;
  onBack: () => void;
  onSave: (id: string, data: QuotationClientProjectUpdate) => Promise<{ error: { message: string } | null }>;
  /** 外部寫入（如切換主要報價）後重抓列表。 */
  onRefresh?: () => Promise<void>;
}) {
  const [activeTab, setActiveTab] = useState<
    | 'info'
    | 'form'
    | 'quote-items'
    | 'schedule'
    | 'followups'
    | 'hours'
    | 'docs'
    | 'income'
    | 'budget'
    | 'expense'
    | 'cost'
    | 'sla'
    | 'usage'
  >(() => {
    const requested = readQuotationProjectTab();
    return requested === 'form' ? 'form' : 'info';
  });
  const [draft, setDraft] = useState<DetailDraft>(() => draftFromRecord(record, clientOptions));
  /** 「項目表單」草稿：與唯讀/行內欄位分開，按「儲存變更」才整筆寫回。 */
  const [formDraft, setFormDraft] = useState<PitchingFormValues>(() => pitchingFormValuesFromRecord(record, clientOptions));
  const [formSaving, setFormSaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<PitchingStatus | null>(null);
  const [docEditor, setDocEditor] = useState(() => readInvoiceReceiptDoc());
  /** 報價編輯抽屜：新建（quoteId=null）或載入既有報價繼續編輯。 */
  const [quoteDrawer, setQuoteDrawer] = useState<{
    kind: PitchingQuoteKind;
    quoteId: string | null;
    autoCreate: boolean;
  } | null>(null);
  /** 簽署詳情抽屜：與編輯抽屜互斥，儲存後原地切換。 */
  const [signingQuote, setSigningQuote] = useState<{
    kind: 'event' | 'web';
    id: string;
    title: string;
    status: string;
    version: number;
    quoteNo: string;
  } | null>(null);
  const [quoteSummaryNonce, setQuoteSummaryNonce] = useState(0);
  const [acceptanceDrawerOpen, setAcceptanceDrawerOpen] = useState(false);
  const [acceptanceEditingId, setAcceptanceEditingId] = useState<string | null>(null);
  const [acceptanceRefreshKey, setAcceptanceRefreshKey] = useState(0);
  const [acceptanceUploadOpen, setAcceptanceUploadOpen] = useState(false);
  const [acceptanceSigning, setAcceptanceSigning] = useState<ProjectAcceptance | null>(null);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [hostingLinked, setHostingLinked] = useState(false);
  /** AI 套用前的欄位快照，供 Toast 的「復原上次 AI 變更」使用。 */
  const aiUndoRef = useRef<QuotationClientProjectUpdate | null>(null);
  const tabListRef = useRef<HTMLDivElement>(null);
  const { moduleId } = useQuotationSection();
  const { types: quotationProjectTypes } = useQuotationProjectTypes();
  const showServicePeriods = moduleId === 'system-dev';
  const detailDateLabel = handoverDateLabel(moduleId, formDraft.projectTypeId, quotationProjectTypes);
  const detailEventDetailsVisible = showEventDetails(moduleId, formDraft.projectTypeId, quotationProjectTypes);
  const clientCompany = companyNamesForClient(draft.clientId, clientOptions);
  // 標題下方只顯示公司名與聯絡人；客戶顯示名可能已把電話拼進去，不再帶出。
  const headerClientName = clientCompany.companyNameZh || draft.clientName;
  const headerContactName =
    clientContact?.contactPerson && !headerClientName.includes(clientContact.contactPerson)
      ? clientContact.contactPerson
      : '';
  const headerClientLabel = [headerClientName, headerContactName].filter(Boolean).join(' · ');
  const clientPage = quotationProjectSubModule(record.status);
  const newQuoteKind = quoteToolKindForProjectType(draft.projectTypeId, quotationProjectTypes);
  const canUseAcceptance = canOpenAcceptanceEntry(moduleId, { status: draft.status });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        // 詳情頁命令優先於全局搜尋；capture 階段攔下，避免 AppLayout 的 listener 也觸發。
        event.stopImmediatePropagation();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  useEffect(() => {
    const sync = () => setDocEditor(readInvoiceReceiptDoc());
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, [record.id]);

  useEffect(() => {
    setDraft(draftFromRecord(record, clientOptions));
    setFormDraft(pitchingFormValuesFromRecord(record, clientOptions));
    // Reset when the viewed row changes — not when the client list refreshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record.id, record.updatedAt]);

  /** 三級菜單切換同步到 URL `?tab=`（表單＝`tab=form` 深連結），不新增 history。 */
  useEffect(() => {
    setQuotationProjectTabHash(activeTab);
  }, [activeTab, record.id]);

  useEffect(() => {
    if (draft.status !== 'confirmed' && activeTab === 'sla') {
      setActiveTab('info');
    }
  }, [draft.status, activeTab]);

  useEffect(() => {
    const websiteId = draft.webandsystemListId.trim();
    if (!websiteId) {
      setHostingLinked(false);
      return;
    }
    let cancelled = false;
    fetchWebsiteHostingLinks(websiteId)
      .then((links) => {
        if (!cancelled) setHostingLinked(links.length > 0);
      })
      .catch(() => {
        if (!cancelled) setHostingLinked(false);
      });
    return () => {
      cancelled = true;
    };
  }, [draft.webandsystemListId]);

  useEffect(() => {
    if (!hostingLinked && activeTab === 'usage') setActiveTab('info');
  }, [hostingLinked, activeTab]);

  useEffect(() => {
    const el = tabListRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (delta === 0) return;
      const max = el.scrollWidth - el.clientWidth;
      const next = Math.min(max, Math.max(0, el.scrollLeft + delta));
      if (next === el.scrollLeft) return;
      el.scrollLeft = next;
      event.preventDefault();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    const el = tabListRef.current;
    if (!el) return;
    const active = el.querySelector<HTMLElement>('[data-tab-active="true"]');
    if (!active) return;
    const navRect = el.getBoundingClientRect();
    const itemRect = active.getBoundingClientRect();
    if (itemRect.left < navRect.left) {
      el.scrollLeft -= navRect.left - itemRect.left;
    } else if (itemRect.right > navRect.right) {
      el.scrollLeft += itemRect.right - navRect.right;
    }
  }, [activeTab]);

  const remaining = calcRemainingDays(draft.inquiryDate, draft.status);

  // 關聯報價只查一次：頂部財務卡片的空狀態與報價清單共用同一份資料。
  const primaryQuoteRef =
    record.primaryQuoteKind && record.primaryQuoteId
      ? { kind: record.primaryQuoteKind, id: record.primaryQuoteId }
      : null;
  const quoteSummaryState = usePitchingQuoteSummary(
    [record.id],
    primaryQuoteRef ? { [record.id]: primaryQuoteRef } : {},
    quoteSummaryNonce,
  );
  const quoteSummary = quoteSummaryFor(quoteSummaryState.summary, record.id);

  // 即時防呆：日期順序與 GP 紅線（只提示，不阻擋儲存）。
  const guardWarnings = useMemo(() => {
    const estimated = estimatedMoneyFor({
      estimatedIncome: record.estimatedIncome,
      estimatedExpenses: record.estimatedExpenses,
    });
    const ratio =
      estimated.income != null && estimated.income > 0 && estimated.gp != null
        ? estimated.gp / estimated.income
        : null;
    return [
      ...dateOrderWarnings({
        inquiryDate: draft.inquiryDate,
        signedDate: draft.signedDate,
        handoverDate: draft.handoverDate,
        contractStartDate: draft.contractStartDate,
        contractEndDate: draft.contractEndDate,
      }, detailDateLabel),
      ...gpRatioWarning(ratio),
    ];
  }, [draft, record.estimatedIncome, record.estimatedExpenses]);

  // AI 助手預設需求：市場＝提案描述＋活動資料；開發＝只帶提案描述，避免活動語義串味。
  const quoteItemsAiContext = [
    draft.description.trim(),
    detailEventDetailsVisible
      ? [
          record.handoverDate ? `${detailDateLabel}：${record.handoverDate}` : '',
          record.eventTime ? `活動時間：${record.eventTime}` : '',
          record.eventVenue ? `活動地點：${record.eventVenue}` : '',
          record.estimatedPax != null ? `預計人數：${record.estimatedPax} 人` : '',
        ]
          .filter(Boolean)
          .join('；')
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const persist = async (data: QuotationClientProjectUpdate, successMessage?: string) => {
    setSaving(true);
    const { error } = await onSave(record.id, data);
    setSaving(false);
    if (error) {
      toast.error(`儲存失敗：${error.message}`);
      return false;
    }
    if (successMessage) toast.success(successMessage);
    return true;
  };

  const handleWebsiteChange = async (webandsystemListId: string) => {
    if (webandsystemListId === (record.webandsystemListId ?? '')) return;
    setDraft((prev) => ({ ...prev, webandsystemListId }));
    const ok = await persist(
      { webandsystemListId: webandsystemListId.trim() },
      '網站 / 系統已更新',
    );
    if (!ok) {
      setDraft((prev) => ({ ...prev, webandsystemListId: record.webandsystemListId ?? '' }));
    }
  };

  const handleMediaPublicationsChange = async (mediaPublications: MediaPublication[]) => {
    const next = mediaPublicationsForWrite(mediaPublications);
    const current = mediaPublicationsForWrite(record.mediaPublications ?? []);
    if (mediaPublicationsEqual(next, current)) return;
    setDraft((prev) => ({ ...prev, mediaPublications: next }));
    const ok = await persist({ mediaPublications: next }, '媒體發佈已更新');
    if (!ok) {
      setDraft((prev) => ({
        ...prev,
        mediaPublications: parseMediaPublications(record.mediaPublications),
      }));
    }
  };

  const applyStatusChange = async (status: PitchingStatus, extra?: QuotationClientProjectUpdate) => {
    const ok = await persist({ ...extra, status });
    if (!ok) return false;
    const nextDates = extra
      ? {
          signedDate: extra.signedDate ?? draft.signedDate,
          handoverDate: extra.handoverDate ?? draft.handoverDate,
        }
      : {
          signedDate: draft.signedDate,
          handoverDate: draft.handoverDate,
        };
    setDraft((prev) => ({
      ...prev,
      status,
      ...nextDates,
      estimatedIncome: extra?.estimatedIncome ?? prev.estimatedIncome,
      estimatedExpenses: extra?.estimatedExpenses ?? prev.estimatedExpenses,
    }));
    if (quotationProjectSubModule(status) !== quotationProjectSubModule(record.status)) {
      openQuotationProjectDetail(record.id, status);
    }
    return true;
  };

  const handleStatusChange = async (status: PitchingStatus) => {
    if (status === record.status) return;
    if (!isAllowedStatusTransition(record.status, status)) {
      toast.error('不允許此狀態轉換');
      return;
    }
    if (needsConversionPopup(record.status, status)) {
      setPendingStatus(status);
      return;
    }
    await applyStatusChange(status);
  };

  const handleBudgetPersist = async (patch: {
    estimatedIncome?: number;
    estimatedExpenses?: PitchingExpenseItem[];
  }) => persist(patch, '預計收入支出已更新');

  const handleQuoteItemsPersist = async (items: PitchingQuoteItem[]) => {
    const ok = await persist({ quoteItems: items }, '提案項目已更新');
    if (!ok) setDraft((prev) => ({ ...prev, quoteItems: record.quoteItems ?? [] }));
  };

  /** 行內編輯提交：寫值 + 記入人工鎖定、從 AI 建議移除。 */
  const commitField = async (
    field: string,
    patch: QuotationClientProjectUpdate,
  ): Promise<boolean> => {
    const nextAi = (record.aiSuggestedFields ?? []).filter((key) => key !== field);
    return persist({
      ...patch,
      userEditedFields: withUserEditedFields(record.userEditedFields, [field]),
      aiSuggestedFields: nextAi,
    });
  };

  /** 三態：人工改過＝已確認；AI 寫入未確認＝AI 建議；其餘＝已確認。 */
  const toneFor = (field: string): FieldTone => {
    if (record.userEditedFields?.includes(field)) return 'confirmed';
    if (record.aiSuggestedFields?.includes(field)) return 'ai_suggested';
    return 'confirmed';
  };

  /** AI Smart Fill 套用：只寫勾選的欄位，預設跳過 PM 手改過的；套用前留快照可復原。 */
  const handleAiApply = async (payload: PitchingAiApplyPayload) => {
    const edited = new Set(record.userEditedFields ?? []);
    const f = payload.fields;
    const patch: QuotationClientProjectUpdate = {};
    const previous: QuotationClientProjectUpdate = {};
    const applied: string[] = [];
    const skipped: string[] = [];

    const put = (key: string, value: string | undefined, apply: (v: string) => void, restore: () => void) => {
      if (!value) return;
      if (edited.has(key) && !payload.overwriteUserEdited) {
        skipped.push(key);
        return;
      }
      apply(value);
      restore();
      applied.push(key);
    };

    put('display_name', f.display_name, (v) => { patch.displayName = v; }, () => { previous.displayName = record.displayName; });
    put('inquiry_date', f.inquiry_date, (v) => { patch.inquiryDate = v; }, () => { previous.inquiryDate = record.inquiryDate; });
    put('signed_date', f.signed_date, (v) => { patch.signedDate = v; }, () => { previous.signedDate = record.signedDate ?? ''; });
    put('handover_date', f.handover_date, (v) => { patch.handoverDate = v; }, () => { previous.handoverDate = record.handoverDate ?? ''; });
    put('contract_start_date', f.contract_start_date, (v) => { patch.contractStartDate = v; }, () => { previous.contractStartDate = record.contractStartDate ?? ''; });
    put('contract_end_date', f.contract_end_date, (v) => { patch.contractEndDate = v; }, () => { previous.contractEndDate = record.contractEndDate ?? ''; });
    if (detailEventDetailsVisible) {
      put('event_time', f.event_time, (v) => { patch.eventTime = v; }, () => { previous.eventTime = record.eventTime ?? ''; });
      put('event_venue', f.event_venue, (v) => { patch.eventVenue = v; }, () => { previous.eventVenue = record.eventVenue ?? ''; });
    }
    put('description', f.description, (v) => { patch.description = v; }, () => { previous.description = record.description ?? ''; });
    if (detailEventDetailsVisible) {
      put('estimated_pax', f.estimated_pax, (v) => {
        const pax = Number(v);
        if (Number.isFinite(pax) && pax >= 0) patch.estimatedPax = Math.round(pax);
      }, () => { previous.estimatedPax = record.estimatedPax; });
    }

    if (f.project_type) {
      if (edited.has('project_type') && !payload.overwriteUserEdited) {
        skipped.push('project_type');
      } else {
        const matched = quotationProjectTypes.find(
          (type) => type.id === f.project_type || type.code === f.project_type,
        );
        if (matched) {
          patch.projectTypeId = matched.id;
          previous.projectTypeId = record.projectTypeId ?? '';
          applied.push('project_type');
        }
      }
    }

    if (payload.items.length) {
      const existing = record.quoteItems ?? [];
      patch.quoteItems = [
        ...existing,
        ...payload.items.map((item) => ({
          name: item.name,
          ...(item.description ? { description: item.description } : {}),
          category: 'AI 建議',
          quantity: item.quantity,
          ...(item.unit ? { unit: item.unit } : {}),
          unit_price: item.unit_price,
          source: 'ai_assistant' as const,
        })),
      ];
      previous.quoteItems = existing;
    }

    if (!Object.keys(patch).length) {
      toast.error(
        skipped.length
          ? `勾選的欄位都是人工已改過的（${skipped.length} 個），需要勾「覆寫人工已改的欄位」`
          : '沒有可寫回的欄位',
      );
      return;
    }

    const nextEdited = (record.userEditedFields ?? []).filter(
      (key) => !(payload.overwriteUserEdited && applied.includes(key)),
    );
    patch.userEditedFields = nextEdited;
    patch.aiSuggestedFields = withUserEditedFields(
      (record.aiSuggestedFields ?? []).filter((key) => !applied.includes(key)),
      applied,
    );
    previous.userEditedFields = record.userEditedFields ?? [];
    previous.aiSuggestedFields = record.aiSuggestedFields ?? [];

    const ok = await persist(patch);
    if (!ok) return;

    aiUndoRef.current = previous;
    toast.success(
      skipped.length
        ? `AI 結果已套用（略過 ${skipped.length} 個人工欄位）`
        : 'AI 結果已套用',
      {
        action: {
          label: '復原上次 AI 變更',
          onClick: () => void undoAiApply(),
        },
      },
    );
  };

  const undoAiApply = async () => {
    const prev = aiUndoRef.current;
    if (!prev) return;
    aiUndoRef.current = null;
    const ok = await persist(prev);
    if (ok) toast.success('已復原上次 AI 變更');
  };

  const handleSlaPersist = async (sla: QuotationClientProjectUpdate['sla']) =>
    persist({ sla }, 'SLA 已更新');

  const closeDocEditor = () => {
    closeInvoiceReceiptEditor(record.id, clientPage);
    setDocEditor(null);
    setActiveTab('income');
  };

  const openDocEditor = (kind: InvoiceReceiptDocKind, incomeId: string) => {
    setActiveTab('income');
    setDocEditor({ kind, incomeId });
    openInvoiceReceiptEditor(record.id, clientPage, kind, incomeId);
  };

  const openNewQuoteDrawer = () => {
    setSigningQuote(null);
    setQuoteDrawer({
      kind: newQuoteKind === 'event' ? 'event' : 'web',
      quoteId: null,
      autoCreate: false,
    });
  };

  /** 關聯報價列內「繼續編輯 / 開啟」：以既有 quoteId 載入同一套右側編輯抽屜。 */
  const openEditQuoteDrawer = (quote: PitchingQuoteDetail) => {
    if (quote.kind !== 'event' && quote.kind !== 'web') return;
    setSigningQuote(null);
    setQuoteDrawer({ kind: quote.kind, quoteId: quote.id, autoCreate: false });
  };

  /** 關聯報價列內「簽署台」：不離頁滑出簽署詳情抽屜。 */
  const openSigningQuote = (quote: PitchingQuoteDetail) => {
    if (quote.kind !== 'event' && quote.kind !== 'web') return;
    setQuoteDrawer(null);
    setSigningQuote({
      kind: quote.kind,
      id: quote.id,
      title: quote.title || '報價單',
      status: quote.status,
      version: quote.version,
      quoteNo: quote.quoteNo,
    });
  };

  /** 編輯抽屜按「發送與簽署 →」：關閉編輯、原地打開同一張報價的簽署詳情。 */
  const handleDraftSwitchToSign = (quoteId: string) => {
    const kind = quoteDrawer?.kind ?? (newQuoteKind === 'event' ? 'event' : 'web');
    const known = quoteSummary.quotes.find((quote) => quote.id === quoteId);
    setQuoteDrawer(null);
    setSigningQuote({
      kind,
      id: quoteId,
      title: known?.title || '',
      status: known?.status || 'draft',
      version: known?.version || 1,
      quoteNo: known?.quoteNo || '',
    });
    setQuoteSummaryNonce((n) => n + 1);
  };

  /** 報價儲存／切換版本後：刷新關聯報價摘要與頂部財務卡片。 */
  const handleQuoteSaved = () => {
    setQuoteSummaryNonce((n) => n + 1);
    void onRefresh?.();
  };

  /** 簽署詳情內「建立新版本並編輯」：原地由簽署抽屜切到新版本的編輯抽屜。 */
  const handleSigningEditVersion = async (newId: string) => {
    const kind = signingQuote?.kind ?? (newQuoteKind === 'event' ? 'event' : 'web');
    setSigningQuote(null);
    setQuoteDrawer({ kind, quoteId: newId, autoCreate: false });
    setQuoteSummaryNonce((n) => n + 1);
  };

  /** 「項目表單」儲存：與新建相同的驗證後整筆寫回，成功後刷新詳情資料。 */
  const handleFormSave = async () => {
    if (formSaving) return;
    const validation = validatePitchingForm(formDraft, {
      requireClient: false,
      showServicePeriods: showServicePeriods,
    });
    if (validation) {
      toast.error(validation);
      return;
    }
    const selectedStaff = staffOptions.find((s) => s.value === formDraft.mainPmId);
    const payload: QuotationClientProjectUpdate = {
      ...pitchingFormToUpdate(formDraft),
      projectTypeId: formDraft.projectTypeId,
      assignedPmName: selectedStaff?.label || '',
      mainPmName: selectedStaff?.label || undefined,
    };
    if (moduleId === 'system-dev') {
      delete payload.eventTime;
      delete payload.eventVenue;
      delete payload.estimatedPax;
    }
    setFormSaving(true);
    const { error } = await onSave(record.id, payload);
    setFormSaving(false);
    if (error) {
      toast.error(`儲存失敗：${error.message}`);
      return;
    }
    toast.success('已儲存變更');
  };

  useEffect(() => {
    if (!autoOpenQuote) return;
    setQuoteDrawer({
      kind: newQuoteKind === 'event' ? 'event' : 'web',
      quoteId: null,
      autoCreate: false,
    });
    onAutoOpenQuoteDone?.();
    // 只在新建落庫後首次進詳情時觸發一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenQuote, record.id]);

  if (docEditor) {
    const Editor = docEditor.kind === 'receipt' ? ReceiptEditor : InvoiceEditor;
    return (
      <Suspense
        fallback={(
          <div className="flex items-center gap-2 text-[14px] text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            正在開啟發票…
          </div>
        )}
      >
        <Editor incomeId={docEditor.incomeId} onBack={closeDocEditor} />
      </Suspense>
    );
  }

  const asanaHref = clientProjectAsanaHref({
    asanaLink: draft.asanaLink || record.asanaLink,
    asanaTaskGid: record.asanaTaskGid,
  });
  const showSlaTab = draft.status === 'confirmed';
  const commandItems: PitchingCommand[] = [
    {
      id: 'open-quote',
      label: '開報價單',
      hint: '右側抽屜',
      keywords: '報價 quotation 開單',
      run: openNewQuoteDrawer,
    },
    ...(canUseAcceptance
      ? [
          {
            id: 'open-acceptance',
            label: '開驗收單',
            hint: '右側抽屜',
            keywords: '驗收 acceptance 開單 交付',
            run: () => {
              setAcceptanceEditingId(null);
              setAcceptanceDrawerOpen(true);
            },
          },
          {
            id: 'upload-acceptance',
            label: '上傳驗收照片',
            hint: '紙本照片',
            keywords: '上傳 驗收 照片 acceptance photo camera upload 簽回 掃描',
            run: () => setAcceptanceUploadOpen(true),
          },
        ]
      : []),
    {
      id: 'ai-fill',
      label: 'AI 填表（Smart Fill）',
      hint: '解析對話',
      keywords: 'ai smart fill 解析',
      run: () => setAiPanelOpen(true),
    },
    ...allowedStatusTargets(record.status).map((status) => ({
      id: `status-${status}`,
      label: `切換為「${pitchingStatusConfig[status].label}」`,
      hint: '狀態',
      keywords: '狀態 status 切換',
      run: () => void handleStatusChange(status),
    })),
    {
      id: 'esign',
      label: '在報價簽署台打開',
      hint: '簽署台',
      keywords: 'esign 簽署 報價',
      run: () => {
        window.location.hash = quoteEsignHash(moduleId, null, record.id, quoteEsignReturnTo(moduleId));
      },
    },
  ];

  const tabs = (
    [
      { id: 'info', label: '基本資訊', icon: FileText },
      { id: 'form', label: '項目表單', icon: FileEdit },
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
      { id: 'usage', label: '用量', icon: Gauge },
    ] as const
  ).filter((tab) => (tab.id !== 'sla' || showSlaTab) && (tab.id !== 'usage' || hostingLinked));

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="p-1.5 rounded-md hover:bg-muted transition-colors">
            <ArrowLeft size={18} className="text-muted-foreground" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[20px] font-bold">{draft.displayName || record.displayName}</h2>
              <span
                className={cn(
                  'text-[12px] font-medium px-2.5 py-1 rounded-sm',
                  pitchingStatusConfig[draft.status].bgColor,
                  pitchingStatusConfig[draft.status].color,
                )}
              >
                {pitchingStatusConfig[draft.status].label}
              </span>
            </div>
            <p className="text-[13px] text-muted-foreground mt-0.5">{record.pitchingId} · {headerClientLabel}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {asanaHref ? (
            <a
              href={asanaHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center px-2.5 py-2 border border-border rounded-md text-[#F06A6A] hover:bg-rose-50 transition-colors active:scale-[0.97]"
              aria-label="開啟 Asana"
              title="開啟 Asana"
            >
              <AsanaLogoIcon size={14} />
            </a>
          ) : (
            <span
              className="inline-flex items-center justify-center px-2.5 py-2 border border-border rounded-md text-muted-foreground/30"
              aria-disabled="true"
              title="尚未設定 Asana 連結"
            >
              <AsanaLogoIcon size={14} />
            </span>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('form')}
            title="切換到「項目表單」Tab 編輯（不彈浮窗）"
            className="flex items-center gap-1.5 px-4 py-2 border border-border rounded-md text-[13px] font-medium text-foreground hover:bg-muted/50 transition-colors active:scale-[0.97]"
          >
            <Pencil size={14} /> 編輯
          </button>
          <button
            type="button"
            onClick={() => setAiPanelOpen(true)}
            title="輸入客戶需求，AI 解析後直接填入下面的表單欄位"
            className="flex items-center gap-1.5 px-3 py-2 border border-border rounded-md text-[13px] font-medium text-indigo-700 hover:bg-indigo-50 transition-colors active:scale-[0.97]"
          >
            <Sparkles size={14} /> AI 助手
          </button>
          <button
            type="button"
            onClick={openNewQuoteDrawer}
            title={
              moduleId === 'quotation'
                ? '以此 Pitching 在右側抽屜建立報價單草稿，客戶、PM、活動資料與提案項目會自動帶入'
                : '以此 Pitching 在右側抽屜建立報價單草稿，客戶、PM、網站／系統資料與提案項目會自動帶入'
            }
            className="flex items-center gap-1.5 px-3 py-2 border border-border rounded-md text-[13px] font-medium text-teal-700 hover:bg-teal-50 transition-colors active:scale-[0.97]"
          >
            <FileText size={14} /> 開報價單
          </button>
          {canUseAcceptance && (
            <button
              type="button"
              onClick={() => {
                setAcceptanceEditingId(null);
                setAcceptanceDrawerOpen(true);
              }}
              title="從主要報價單同步客戶資訊與開發功能明細，快速開立項目驗收單"
              className="flex items-center gap-1.5 px-3 py-2 border border-border rounded-md text-[13px] font-medium text-teal-700 hover:bg-teal-50 transition-colors active:scale-[0.97]"
            >
              <FileCheck2 size={14} /> 開驗收單
            </button>
          )}
          {canUseAcceptance && (
            <button
              type="button"
              onClick={() => setAcceptanceUploadOpen(true)}
              title="上傳客戶已簽回的紙本驗收單照片，合併成多頁 A4 PDF 後歸檔或綁定既有系統驗收單"
              className="flex items-center gap-1.5 px-3 py-2 border border-border rounded-md text-[13px] font-medium text-sky-700 hover:bg-sky-50 transition-colors active:scale-[0.97]"
            >
              <Camera size={14} /> 上傳驗收照片
            </button>
          )}
          <AppLink
            module={moduleId}
            subModule="quote-esign"
            query={quoteEsignQuery(null, record.id, quoteEsignReturnTo(moduleId))}
            title="查看此專案已發出報價的簽署狀態"
            className="flex items-center gap-1.5 px-3 py-2 border border-border rounded-md text-[13px] font-medium text-emerald-700 no-underline hover:bg-emerald-50 transition-colors"
          >
            <FileSignature size={14} /> 報價簽署
          </AppLink>
          {/* Status change stays on the detail page for development; will become admin-only later. */}
          <PitchingStatusSelect
            value={draft.status}
            allowedTargets={allowedStatusTargets(record.status)}
            onChange={(status) => void handleStatusChange(status)}
            className="text-[13px] px-3 py-1.5"
          />
        </div>
      </div>

      <div
        ref={tabListRef}
        role="tablist"
        aria-label="項目分頁"
        className="flex min-w-0 gap-1 overflow-x-auto overscroll-x-contain border-b border-border"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            data-tab-active={activeTab === tab.id ? 'true' : undefined}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              'inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-[13px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-600',
              activeTab === tab.id ? 'border-teal-600 text-teal-600' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            <tab.icon size={14} className="shrink-0" />
            {tab.label}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-6 xl:flex-row xl:items-start">
      <div className="min-w-0 flex-1 space-y-6">
      {activeTab === 'info' && (
        <div className="space-y-6">
          {guardWarnings.length ? (
            <div className="space-y-1.5 rounded-md border border-amber-200 bg-amber-50 px-4 py-3">
              {guardWarnings.map((warning) => (
                <p key={`${warning.field}:${warning.message}`} className="text-[12.5px] text-amber-800">
                  ⚠ {warning.message}
                </p>
              ))}
            </div>
          ) : null}
          <PitchingInfoMetricsRow
            projectId={record.id}
            status={draft.status}
            estimatedIncome={record.estimatedIncome}
            estimatedExpenses={record.estimatedExpenses}
          />
          <PitchingQuoteSummaryCard
            data={quoteSummary}
            loading={quoteSummaryState.loading}
            error={quoteSummaryState.error}
            onNew={openNewQuoteDrawer}
            onEditQuote={openEditQuoteDrawer}
            onOpenSign={openSigningQuote}
            onSetPrimary={async (kind, quoteId) => {
              if (kind === 'acceptance') return false;
              try {
                await setPrimaryQuoteForPitching(record.id, kind, quoteId);
                await onRefresh?.();
                setQuoteSummaryNonce((n) => n + 1);
                toast.success('主要報價已更新');
                return true;
              } catch (err) {
                toast.error(`切換主要報價失敗：${err instanceof Error ? err.message : String(err)}`);
                return false;
              }
            }}
          />
          {canUseAcceptance && (
            <ProjectAcceptanceSummaryCard
              projectId={record.id}
              moduleId={moduleId}
              status={draft.status}
              refreshKey={acceptanceRefreshKey}
              onOpen={(acceptance) => {
                setAcceptanceEditingId(acceptance.id);
                setAcceptanceDrawerOpen(true);
              }}
              onNew={() => {
                setAcceptanceEditingId(null);
                setAcceptanceDrawerOpen(true);
              }}
              onOpenSign={(acceptance) => setAcceptanceSigning(acceptance)}
            />
          )}
          <CompletionPhotosSection projectId={record.id} />
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
            <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card p-6 space-y-5 min-w-0 overflow-hidden">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 min-w-0">
                <div className="space-y-4 min-w-0">
                  <ReadOnlyField label="客戶 Customer">
                    {headerClientLabel || '—'}
                  </ReadOnlyField>
                  <InlineField
                    label="提案顯示名稱"
                    value={draft.displayName}
                    tone={toneFor('display_name')}
                    placeholder="未命名提案"
                    onCommit={(next) => commitField('display_name', { displayName: next })}
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <ReadOnlyField label="公司名稱 (中文)">
                      {clientCompany.companyNameZh || '—'}
                    </ReadOnlyField>
                    <ReadOnlyField label="公司名稱 (Eng)">
                      {clientCompany.companyNameEn || '—'}
                    </ReadOnlyField>
                    <ReadOnlyField label="聯絡人 Contact">
                      {clientContact?.contactPerson || '—'}
                    </ReadOnlyField>
                    <ReadOnlyField label="客戶電話 Phone">
                      {clientContact?.phone || '—'}
                    </ReadOnlyField>
                    <ReadOnlyField label="客戶電郵 Email">
                      {clientContact?.email || '—'}
                    </ReadOnlyField>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <InlineField
                      label="查詢日期"
                      type="date"
                      value={draft.inquiryDate}
                      tone={toneFor('inquiry_date')}
                      onCommit={(next) => commitField('inquiry_date', { inquiryDate: next })}
                    />
                    <InlineField
                      label="簽約日期"
                      type="date"
                      value={draft.signedDate}
                      tone={toneFor('signed_date')}
                      onCommit={(next) => commitField('signed_date', { signedDate: next })}
                    />
                    <InlineField
                      label={detailDateLabel}
                      type="date"
                      value={draft.handoverDate}
                      tone={toneFor('handover_date')}
                      onCommit={(next) => commitField('handover_date', { handoverDate: next })}
                    />
                    <InlineField
                      label="合約開始日期"
                      type="date"
                      value={draft.contractStartDate}
                      tone={toneFor('contract_start_date')}
                      onCommit={(next) => commitField('contract_start_date', { contractStartDate: next })}
                    />
                    <InlineField
                      label="合約結束日期"
                      type="date"
                      value={draft.contractEndDate}
                      tone={toneFor('contract_end_date')}
                      onCommit={(next) => commitField('contract_end_date', { contractEndDate: next })}
                    />
                  </div>
                  {detailEventDetailsVisible && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <InlineField
                        label="活動時間"
                        value={record.eventTime ?? ''}
                        tone={toneFor('event_time')}
                        placeholder="例：18:00 - 22:30"
                        onCommit={(next) => commitField('event_time', { eventTime: next })}
                      />
                      <InlineField
                        label="活動地點"
                        value={record.eventVenue ?? ''}
                        tone={toneFor('event_venue')}
                        placeholder="例：香港君悅酒店大禮堂"
                        onCommit={(next) => commitField('event_venue', { eventVenue: next })}
                      />
                      <InlineField
                        label="預計人數"
                        type="number"
                        value={record.estimatedPax != null ? String(record.estimatedPax) : ''}
                        tone={toneFor('estimated_pax')}
                        placeholder="例：200"
                        onCommit={(next) => {
                          const pax = Number(next);
                          return commitField('estimated_pax', {
                            estimatedPax:
                              next.trim() && Number.isFinite(pax) && pax >= 0
                                ? Math.round(pax)
                                : undefined,
                          });
                        }}
                      />
                    </div>
                  )}
                  {showServicePeriods && SERVICE_PERIOD_FIELDS.map((field) => (
                    <div key={field.key} className="space-y-4">
                      <ReadOnlyField label={`${field.labelZh}開始日期`}>
                        {servicePeriodDate(draft.servicePeriods, field.key, 'startDate') || '—'}
                      </ReadOnlyField>
                      <ReadOnlyField label={`${field.labelZh}結束日期`}>
                        {servicePeriodDate(draft.servicePeriods, field.key, 'endDate') || '—'}
                      </ReadOnlyField>
                    </div>
                  ))}
                  <ReadOnlyField label="剩餘天數">
                    {formatPitchingRemainingDays(remaining)}
                  </ReadOnlyField>
                </div>
                <div className="space-y-4 min-w-0">
                  <ReadOnlyField label="項目類型">
                    {formatProjectTypes(draft.projectTypeId) || '—'}
                  </ReadOnlyField>
                  <ReadOnlyField label="負責 PM">{formatMainPmName(record)}</ReadOnlyField>
                  <div>
                    {moduleId === 'system-dev' ? (
                      <ClientWebsiteSelectField
                        value={draft.webandsystemListId}
                        onChange={(webandsystemListId) => void handleWebsiteChange(webandsystemListId)}
                        clientId={draft.clientId}
                        companyNameZh={clientCompany.companyNameZh}
                        companyNameEn={clientCompany.companyNameEn}
                        clientName={draft.clientName}
                        displayName={draft.displayName}
                        projectTypes={draft.projectTypeId}
                        showOpenLink
                        disabled={saving}
                      />
                    ) : (
                      <MediaPublicationsField
                        value={draft.mediaPublications}
                        onCommit={(mediaPublications) => void handleMediaPublicationsChange(mediaPublications)}
                        disabled={saving}
                      />
                    )}
                    {saving && activeTab === 'info' && (
                      <p className="text-[11px] text-muted-foreground mt-1">儲存中…</p>
                    )}
                  </div>
                  <ReadOnlyField label="Asana 連結">
                    {draft.asanaLink.trim() ? (
                      /^https?:\/\//i.test(draft.asanaLink) ? (
                        <a
                          href={draft.asanaLink}
                          target="_blank"
                          rel="noreferrer"
                          className="text-teal-700 hover:text-teal-800"
                        >
                          {draft.asanaLink}
                        </a>
                      ) : (
                        draft.asanaLink
                      )
                    ) : (
                      '—'
                    )}
                  </ReadOnlyField>
                </div>
              </div>
            </div>
            <QuotationBvCard
              relatedType="quotation_client"
              relatedId={record.id}
              projectTitle={draft.displayName || record.displayName}
            />
          </div>
          <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card p-6">
            <InlineField
              label="提案描述"
              type="textarea"
              value={draft.description}
              tone={toneFor('description')}
              placeholder="提案描述…（Cmd/Ctrl+Enter 儲存）"
              onCommit={(next) => commitField('description', { description: next })}
            />
          </div>
        </div>
      )}

      {activeTab === 'form' && (
        <PitchingProjectForm
          key={record.updatedAt}
          form={formDraft}
          setForm={setFormDraft}
          clientOptions={clientOptions}
          staffOptions={staffOptions}
          onCreateClient={onCreateClient}
          disabled={formSaving}
          footer={
            <div className="flex flex-wrap items-center justify-end gap-3 rounded-md border border-[rgba(13,26,45,0.08)] bg-white px-5 py-3.5 shadow-card">
              <p className="mr-auto text-[12px] text-muted-foreground">
                {moduleId === 'quotation'
                  ? '修改活動資料後儲存，開報價單時會一併帶入。'
                  : '修改提案基本資料、網站／系統與服務期後按儲存，會同步到項目詳情。'}
              </p>
              <Button
                type="button"
                className="gap-1.5 bg-teal-600 text-white hover:bg-teal-700"
                onClick={() => void handleFormSave()}
                disabled={formSaving}
              >
                {formSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                {formSaving ? '儲存中…' : '儲存變更'}
              </Button>
            </div>
          }
        />
      )}

      {activeTab === 'quote-items' && (
        <PitchingQuoteItemsTab
          items={draft.quoteItems}
          onChange={(quoteItems) => setDraft((prev) => ({ ...prev, quoteItems }))}
          onSave={() => handleQuoteItemsPersist(draft.quoteItems)}
          saving={saving}
          aiContext={quoteItemsAiContext}
          moduleId={moduleId}
        />
      )}

      {activeTab === 'schedule' && (
        <PitchingScheduleTab relatedType="quotation_client" relatedId={record.id} />
      )}

      {activeTab === 'followups' && (
        <PitchingFollowUpsTab
          projectId={record.id}
          asanaLink={draft.asanaLink || record.asanaLink || ''}
          asanaTaskGid={record.asanaTaskGid}
        />
      )}

      {activeTab === 'hours' && (
        <PitchingWorkHoursTab projectId={record.id} />
      )}

      {activeTab === 'docs' && (
        <PitchingDocsTab projectId={record.id} />
      )}

      {showSlaTab && activeTab === 'sla' && (
        <PitchingSlaTab sla={record.sla} saving={saving} onPersist={handleSlaPersist} />
      )}

      {activeTab === 'income' && (
        <PitchingIncomeTab
          projectId={record.id}
          page={clientPage}
          signedDate={draft.signedDate}
          handoverDate={draft.handoverDate}
          onOpenDocument={openDocEditor}
        />
      )}

      {activeTab === 'expense' && (
        <PitchingExpenseTab
          relatedType="quotation_client"
          relatedId={record.id}
          webandsystemListId={draft.webandsystemListId}
          signedDate={draft.signedDate}
          handoverDate={draft.handoverDate}
        />
      )}

      {activeTab === 'cost' && (
        <PitchingCostAnalysisTab
          projectId={record.id}
          estimatedIncome={record.estimatedIncome}
          estimatedExpenses={record.estimatedExpenses ?? []}
        />
      )}

      {hostingLinked && activeTab === 'usage' && draft.webandsystemListId.trim() ? (
        <Suspense fallback={<p className="text-[13px] text-muted-foreground">載入用量…</p>}>
          <WebsiteUsageTab websiteId={draft.webandsystemListId.trim()} />
        </Suspense>
      ) : null}

      {activeTab === 'budget' && (
        <PitchingBudgetTab
          moduleId={moduleId}
          income={record.estimatedIncome}
          expenses={record.estimatedExpenses ?? []}
          saving={saving}
          onPersist={handleBudgetPersist}
        />
      )}
      </div>
      <ClientProjectSidePanel
        projectId={record.id}
        inquiryDate={draft.inquiryDate}
        signedDate={draft.signedDate}
        handoverDate={draft.handoverDate}
        contractStartDate={draft.contractStartDate}
        contractEndDate={draft.contractEndDate}
        servicePeriods={draft.servicePeriods}
        mediaPublications={draft.mediaPublications}
        handoverDateLabel={detailDateLabel}
      />
      </div>

      {pendingStatus && (
        <PitchingStatusConversionModal
          record={record}
          target={pendingStatus}
          saving={saving}
          onClose={() => setPendingStatus(null)}
          onConfirm={(patch) => applyStatusChange(pendingStatus, patch)}
        />
      )}

      {quoteDrawer ? (
        <QuoteDraftDrawer
          key={`${quoteDrawer.kind}:${quoteDrawer.quoteId ?? 'new'}`}
          open
          pitchingId={record.id}
          kind={quoteDrawer.kind}
          quoteId={quoteDrawer.quoteId}
          autoCreate={quoteDrawer.autoCreate}
          onClose={() => setQuoteDrawer(null)}
          onSaved={handleQuoteSaved}
          onSwitchToSign={handleDraftSwitchToSign}
        />
      ) : null}

      {signingQuote && (
        <QuoteEsignDetailDrawer
          key={`${signingQuote.kind}:${signingQuote.id}`}
          kind={signingQuote.kind}
          quoteId={signingQuote.id}
          title={signingQuote.title || '報價單'}
          customerName={draft.clientName || record.clientName || ''}
          status={signingQuote.status}
          version={signingQuote.version}
          quoteNo={signingQuote.quoteNo}
          onClose={() => setSigningQuote(null)}
          onReplaced={(id) => {
            setSigningQuote((prev) => (prev ? { ...prev, id, version: prev.version + 1 } : prev));
            handleQuoteSaved();
          }}
          onEditVersion={handleSigningEditVersion}
          onChanged={handleQuoteSaved}
          onCommentsRead={() => {}}
        />
      )}

      {canUseAcceptance && (
        <AcceptanceDraftDrawer
          open={acceptanceDrawerOpen}
          projectId={record.id}
          acceptanceId={acceptanceEditingId}
          onClose={() => {
            setAcceptanceDrawerOpen(false);
            setAcceptanceEditingId(null);
          }}
          onSaved={() => setAcceptanceRefreshKey((key) => key + 1)}
        />
      )}

      {canUseAcceptance && (
        <AcceptanceUploadDialog
          open={acceptanceUploadOpen}
          projectId={record.id}
          initialMode="independent"
          onClose={() => setAcceptanceUploadOpen(false)}
          onUploaded={() => setAcceptanceRefreshKey((key) => key + 1)}
        />
      )}

      {canUseAcceptance && acceptanceSigning && (
        <QuoteEsignDetailDrawer
          key={`acceptance:${acceptanceSigning.id}`}
          kind="acceptance"
          quoteId={acceptanceSigning.id}
          title={acceptanceSigning.title || '驗收單'}
          customerName={acceptanceSigning.client || ''}
          status={acceptanceSigning.status}
          version={acceptanceSigning.version}
          quoteNo={acceptanceSigning.acceptanceNo}
          onClose={() => setAcceptanceSigning(null)}
          onReplaced={(id) => {
            void fetchProjectAcceptance(id)
              .then((next) => setAcceptanceSigning(next))
              .catch(() => setAcceptanceSigning(null));
          }}
          onChanged={() => setAcceptanceRefreshKey((key) => key + 1)}
          onCommentsRead={() => {}}
          showIntroHint
        />
      )}

      <PitchingAiPanel
        open={aiPanelOpen}
        onClose={() => setAiPanelOpen(false)}
        pitching={record}
        projectTypes={quotationProjectTypes.map((type) => ({
          id: type.id,
          code: type.code,
          display: type.display,
        }))}
        onApply={handleAiApply}
      />

      <PitchingCommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        commands={commandItems}
      />
    </div>
  );
}

export function PitchingModule() {
  const { systemUser } = useAuth();
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const { allowedTypes, moduleId } = useQuotationSection();
  const sectionKicker = moduleId === 'system-dev' ? '開發項目' : '市場項目';
  const { records, loading, error, refresh, addRecord, updateRecord } = useQuotationClientProjects();
  const { records: clientListRecords, addClient } = useQuotationClientList();
  const { detailId, openDetail, closeDetail } = useQuotationClientDetailId('pitching');
  /** 決策 A1：`?new=1&tab=form` 全頁預建檔態，按「建立提案」才寫庫。 */
  const [creating, setCreating] = useState(() => readQuotationProjectNew());
  /** 「建立並開報價單」落庫後，待詳情頁首次掛載時自動打開新建報價抽屜。 */
  const [pendingOpenQuoteId, setPendingOpenQuoteId] = useState<string | null>(null);
  const selectedRecord = useMemo(
    () => (detailId ? records.find((r) => r.id === detailId) ?? null : null),
    [detailId, records],
  );
  const { options: staffOptions } = useActiveStaffOptions([
    selectedRecord?.mainPmId,
    systemUser?.staff_id,
  ]);

  const pitchingClientOptions = useMemo(
    () => clientListRecords.map(toQuotationClientSelectOption),
    [clientListRecords],
  );

  const scopedRecords = useMemo(
    () => filterBySectionProjectTypes(records, allowedTypes),
    [records, allowedTypes],
  );

  useEffect(() => {
    if (!selectedRecord) return;
    if (readQuotationClientPage() === quotationProjectSubModule(selectedRecord.status)) return;
    openQuotationProjectDetail(selectedRecord.id, selectedRecord.status);
  }, [selectedRecord]);

  useEffect(() => {
    const sync = () => setCreating(readQuotationProjectNew());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  const handleView = (record: PitchingRecord) => {
    if (openQuotationProjectDetail(record.id, record.status)) return;
    if (quotationProjectSubModule(record.status) !== 'projects') openDetail(record.id);
  };

  /** 列表「+ 新增 Pitching」：不彈浮窗、不寫空草稿，直接進全頁預建檔工作區。 */
  const openCreateModal = () => {
    window.location.hash = `#${buildQuotationCreateHash(moduleId, 'pitching')}`;
  };

  /** 列表鉛筆：直接開該筆的「項目表單」Tab（`?id=<id>&tab=form`），不再彈 PitchingFormModal。 */
  const openEditForm = (record: PitchingRecord) => {
    writeSelectedQuotationProjectId(record.id);
    const page = quotationProjectSubModule(record.status);
    const next = buildQuotationProjectHash(record.id, page, undefined, { tab: 'form' });
    window.location.hash = `#${next}`;
  };

  const handleCreateSubmit = async (
    form: PitchingFormValues,
    options: { openQuote: boolean },
  ): Promise<boolean> => {
    const selectedStaff = staffOptions.find((s) => s.value === form.mainPmId);
    const { data: created, error: addErr } = await addRecord({
      clientId: form.clientId.trim(),
      clientName: form.clientName.trim(),
      displayName: form.displayName.trim(),
      inquiryDate: form.inquiryDate,
      signedDate: form.signedDate || undefined,
      handoverDate: form.handoverDate || undefined,
      contractStartDate: form.contractStartDate || undefined,
      contractEndDate: form.contractEndDate || undefined,
      servicePeriods: parseServicePeriods(form.servicePeriods),
      description: form.description.trim() || undefined,
      projectTypeId: form.projectTypeId,
      assignedPm: '',
      assignedPmName: selectedStaff?.label || '',
      mainPmId: form.mainPmId.trim() || undefined,
      mainPmName: selectedStaff?.label || undefined,
      status: 'initial',
      webandsystemListId: form.webandsystemListId.trim() || undefined,
      asanaLink: form.asanaLink.trim() || undefined,
      eventTime: moduleId === 'quotation' ? form.eventTime.trim() || undefined : undefined,
      eventVenue: moduleId === 'quotation' ? form.eventVenue.trim() || undefined : undefined,
      estimatedPax: moduleId === 'quotation' ? parseEstimatedPax(form.estimatedPax) : undefined,
    });
    if (addErr || !created) {
      toast.error(`新增失敗：${addErr?.message ?? '未知錯誤'}`);
      return false;
    }
    toast.success('Pitching 已成功新增');
    if (options.openQuote) setPendingOpenQuoteId(created.id);
    writeSelectedQuotationProjectId(created.id);
    // 原地 replaceState 成詳情 URL（不新增 history），並通知三級菜單解鎖全部 Tab。
    replaceQuotationProjectHash(buildQuotationProjectHash(created.id, 'pitching', undefined, { tab: 'info' }));
    return true;
  };

  const handleSaveRecord = async (id: string, data: QuotationClientProjectUpdate) => {
    const result = await updateRecord(id, data);
    if (!result.error) {
      await refresh();
    }
    return result;
  };

  if (creating) {
    return (
      <PitchingCreateWorkspace
        moduleId={moduleId}
        clientOptions={pitchingClientOptions}
        staffOptions={staffOptions}
        defaultMainPmId={systemUser?.staff_id}
        onCreateClient={addClient}
        onBack={closeDetail}
        onCreate={handleCreateSubmit}
      />
    );
  }

  if (detailId) {
    if (loading && !selectedRecord) {
      return <div className="text-center py-12 text-[13px] text-muted-foreground">載入 Pitching 資料中…</div>;
    }
    if (!selectedRecord) {
      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={closeDetail}
            className="flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft size={14} /> 返回 Pitching 列表
          </button>
          <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800">
            找不到此 Pitching 紀錄（id: {detailId}）
          </div>
        </div>
      );
    }
    return (
      <>
        <PitchingDetail
          record={selectedRecord}
          clientOptions={pitchingClientOptions}
          clientContact={(() => {
            const client = clientListRecords.find((row) => row.id === selectedRecord.clientId);
            return client
              ? {
                  contactPerson: client.contactPerson || '',
                  phone: client.phone || '',
                  email: client.email || '',
                }
              : undefined;
          })()}
          staffOptions={staffOptions}
          onCreateClient={addClient}
          autoOpenQuote={pendingOpenQuoteId === selectedRecord.id}
          onAutoOpenQuoteDone={() => setPendingOpenQuoteId((prev) => (prev === selectedRecord.id ? null : prev))}
          onBack={closeDetail}
          onSave={handleSaveRecord}
          onRefresh={refresh}
        />
      </>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={sectionKicker}
        title="Pitching"
        description="記錄所有客戶初步查詢及提案，追蹤從查詢到報價的完整歷程。"
        actions={
          isModern ? (
            <button type="button" className="m-btn m-btn-primary" onClick={openCreateModal}>
              <Plus /> 新增 Pitching
            </button>
          ) : (
            <button
              type="button"
              onClick={openCreateModal}
              className="flex items-center gap-1.5 px-4 py-2 bg-teal-600 text-white rounded-md text-[13px] font-medium hover:bg-teal-700 transition-colors duration-200 active:scale-[0.97]"
            >
              <Plus size={14} /> 新增 Pitching
            </button>
          )
        }
      />

      {error && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
          無法載入 Pitching 資料：{error}（請確認已執行 Supabase migration）
        </div>
      )}
      {loading ? (
        <div className="text-center py-12 text-[13px] text-muted-foreground">載入 Pitching 資料中…</div>
      ) : (
        <PitchingList
          records={scopedRecords}
          onView={handleView}
          onEdit={openEditForm}
        />
      )}
    </div>
  );
}
