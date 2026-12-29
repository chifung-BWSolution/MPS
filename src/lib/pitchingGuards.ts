/**
 * Pitching 即時防呆檢查（純函數）。
 *
 * 三類：
 * 1. 日期順序：交付／活動日期早於簽約、合約結束早於開始、簽約早於查詢
 * 2. GP 紅線：預計 GP 比率低於門檻
 * 3. 協作者 BV：公司份額預設 40%，其餘給協作者，合計非 100% 時提示
 *
 * 只做提示，不阻擋儲存——PM 有時需要先存草稿再補資料。
 */

export type GuardLevel = 'info' | 'warning';

export type PitchingGuardWarning = {
  /** 對應欄位名，方便 UI 高亮。 */
  field: string;
  level: GuardLevel;
  message: string;
};

/** 公司 GP 紅線；低於此比率就提示。 */
export const GP_RATIO_WARN_THRESHOLD = 0.3;

export type PitchingGuardDates = {
  inquiryDate?: string;
  signedDate?: string;
  handoverDate?: string;
  contractStartDate?: string;
  contractEndDate?: string;
};

function iso(value: string | undefined): string {
  const text = (value || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
}

export function dateOrderWarnings(
  dates: PitchingGuardDates,
  handoverLabel: '活動日期' | '交付日期' | '交付／活動日期' = '交付／活動日期',
): PitchingGuardWarning[] {
  const inquiry = iso(dates.inquiryDate);
  const signed = iso(dates.signedDate);
  const handover = iso(dates.handoverDate);
  const start = iso(dates.contractStartDate);
  const end = iso(dates.contractEndDate);

  const warnings: PitchingGuardWarning[] = [];

  if (signed && handover && handover < signed) {
    warnings.push({
      field: 'handover_date',
      level: 'warning',
      message: `${handoverLabel}早於簽約日期，請確認是否填反。`,
    });
  }
  if (start && end && end < start) {
    warnings.push({
      field: 'contract_end_date',
      level: 'warning',
      message: '合約結束日期早於開始日期，請確認合約期。',
    });
  }
  if (inquiry && signed && signed < inquiry) {
    warnings.push({
      field: 'signed_date',
      level: 'info',
      message: '簽約日期早於查詢日期，請確認是否為續約或補登。',
    });
  }
  if (inquiry && handover && handover < inquiry) {
    warnings.push({
      field: 'handover_date',
      level: 'warning',
      message: `${handoverLabel}早於查詢日期，請確認是否填反。`,
    });
  }

  return warnings;
}

export function gpRatioWarning(ratio: number | null | undefined): PitchingGuardWarning[] {
  if (ratio == null || !Number.isFinite(ratio)) return [];
  if (ratio >= GP_RATIO_WARN_THRESHOLD) return [];
  return [
    {
      field: 'gp_ratio',
      level: 'warning',
      message: `預計 GP 比率 ${(ratio * 100).toFixed(1)}% 低於公司 ${Math.round(
        GP_RATIO_WARN_THRESHOLD * 100,
      )}% 紅線，請檢查報價或成本。`,
    },
  ];
}

/** 協作者分配合計檢查由 QuotationBvCard 的 isComplete 負責（合計不等時轉琥珀色並提示剩餘）。 */
