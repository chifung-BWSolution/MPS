import {
  optionalIsoDate,
  resolvePitchingFormClient,
  type PitchingRecord,
} from '@/data/pitchingData';
import type {
  QuotationClient,
  QuotationClientInput,
  QuotationClientSelectOption,
} from '@/data/quotationClientList';
import type { QuotationClientProjectUpdate } from '@/hooks/useQuotationClientProjects';
import { parseServicePeriods, validateServicePeriods, type ServicePeriods } from '@/lib/servicePeriods';

/** Pitching / Project 共用表單值（三級菜單「項目表單」、新建工作區與 Asana 匯入抽屜共用）。 */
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

export type ClientCreator = (input: QuotationClientInput) => Promise<QuotationClient | null>;

export type ProjectTypeLike = { id: string; code: string };

export const todayIso = () => new Date().toISOString().split('T')[0]!;

export function companyNamesForClient(clientId: string, clientOptions: ClientOption[]) {
  const client = clientOptions.find((c) => c.value === clientId);
  return {
    companyNameZh: client?.companyNameZh ?? '',
    companyNameEn: client?.companyNameEn ?? '',
  };
}

export const emptyForm = (defaultMainPmId = ''): PitchingFormValues => ({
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

export function formFromRecord(record: PitchingRecord, clientOptions: ClientOption[]): PitchingFormValues {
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
export function parseEstimatedPax(value: string): number | undefined {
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

/** 把專案類型 id / code 對應到代碼（例如 bwl_event、bwt_system）。 */
export function projectTypeCodeFor(
  projectTypeId: string | null | undefined,
  types: readonly ProjectTypeLike[],
): string {
  const raw = (projectTypeId ?? '').trim().toLowerCase();
  if (!raw) return '';
  const match = types.find((type) => type.id === projectTypeId || type.code.toLowerCase() === raw);
  return (match?.code ?? raw).toLowerCase();
}

export function isGiftProjectType(projectTypeId: string | null | undefined, types: readonly ProjectTypeLike[]): boolean {
  return projectTypeCodeFor(projectTypeId, types).startsWith('bwg');
}

/** 日期欄位按一級菜單分域：市場項目叫「活動日期」，開發項目叫「交付日期」。 */
export function handoverDateLabel(
  moduleId: string | null | undefined,
  _projectTypeId?: string | null | undefined,
  _types?: readonly ProjectTypeLike[],
): '活動日期' | '交付日期' {
  return moduleId === 'quotation' ? '活動日期' : '交付日期';
}

/** 活動資料（時間／地點／人數）只屬於市場項目：市場全部保留，只在開發項目隱藏。 */
export function showEventDetails(
  moduleId: string | null | undefined,
  _projectTypeId?: string | null | undefined,
  _types?: readonly ProjectTypeLike[],
): boolean {
  return moduleId === 'quotation';
}

export function validatePitchingForm(
  form: PitchingFormValues,
  options: { requireClient?: boolean; showServicePeriods?: boolean } = {},
): string | null {
  if (options.requireClient && !form.clientId.trim()) return '請選擇客戶';
  if (!form.displayName.trim()) return '請填寫顯示名稱';
  if (!form.inquiryDate) return '請選擇查詢日期';
  if (form.contractStartDate && form.contractEndDate && form.contractEndDate < form.contractStartDate) {
    return '合約結束日期不可早於開始日期';
  }
  if (options.showServicePeriods) {
    const periodError = validateServicePeriods(form.servicePeriods);
    if (periodError) return periodError;
  }
  if (!form.projectTypeId) return '請選擇專案類型';
  if (!form.mainPmId.trim()) return '請選擇負責 PM';
  return null;
}
