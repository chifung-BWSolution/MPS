import { useEffect, useMemo, useState } from 'react';
import { Loader2, Sparkles, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useQuotationSection } from '@/context/QuotationSectionContext';
import { invokeContentFunction } from '@/lib/contentApi';
import { fetchPriceHintsForProjectType } from '@/lib/pitchingPriceHintsApi';
import {
  PITCHING_AI_FIELD_KEYS,
  normalizePitchingAiFill,
  pitchingAiFieldLabel,
  type PitchingAiFillResult,
} from '@/lib/pitchingAiFill';
import { handoverDateLabel, showEventDetails } from '@/lib/pitchingProjectForm';
import { QuoteSlideOver } from './QuoteSlideOver';
import type { PitchingRecord } from '@/data/pitchingData';

/** 能寫回 quotation_client_project 的欄位；客戶聯絡資訊在客戶檔案，不在此列。 */
const WRITABLE_FIELDS = new Set([
  'display_name',
  'project_type',
  'inquiry_date',
  'signed_date',
  'handover_date',
  'contract_start_date',
  'contract_end_date',
  'event_time',
  'event_venue',
  'estimated_pax',
  'description',
]);

/** 活動資料只屬市場項目；開發項目（system-dev）不允許 AI 寫入。 */
const DEV_EXCLUDED_FIELDS = new Set(['event_time', 'event_venue', 'estimated_pax']);

export type PitchingAiApplyPayload = {
  result: PitchingAiFillResult;
  fields: Record<string, string>;
  /** 勾選的報價項目，已轉成 PitchingQuoteItem 形狀。 */
  items: Array<{
    name: string;
    description: string;
    quantity: number;
    unit: string;
    unit_price: number;
    source: 'ai_assistant';
  }>;
  /** 是否覆寫 PM 手動改過的欄位（預設 false）。 */
  overwriteUserEdited: boolean;
};

type ProjectTypeOption = { id: string; code: string; display: string };

/** 依項目類型給不同的輸入範例；內容是常見客戶說法，不是既有案例。 */
const BRIEF_PLACEHOLDERS: Record<string, string> = {
  event:
    '客戶在 WhatsApp 提到 3 月中要在會展辦新品發佈會，約 150 人。需要場地佈置、音響、攝影及 4 位工作人員；預算未定，想先看報價再談細節。',
  gift:
    '客戶想訂 300 份年終禮盒送員工，要印公司 Logo，12 月 20 日前送到中環辦公室，問可否分兩批送，以及打樣費怎麼算。',
  web:
    '客戶要做一個 5 頁公司網站，需要中英文、產品頁及聯絡表單，希望 6 星期內上線。想了解連主機、網域及後續維護的費用。',
  system:
    '客戶做批發，需要一套訂單及庫存系統，約 8 位同事使用，要接現有會計軟件。想了解開發期、付款分期及報價範圍。',
  general:
    '客戶想了解你們的服務及報價，具體要求未定，希望先約時間洽談，之後再補細節。',
};

function briefPlaceholder(projectTypeId: string, projectTypes: ProjectTypeOption[]): string {
  const code = (projectTypes.find((type) => type.id === projectTypeId)?.code ?? projectTypeId ?? '').toLowerCase();
  if (code.startsWith('bwl')) return BRIEF_PLACEHOLDERS.event;
  if (code.startsWith('bwg')) return BRIEF_PLACEHOLDERS.gift;
  if (code.startsWith('bwt_w')) return BRIEF_PLACEHOLDERS.web;
  if (code.startsWith('bwt_s')) return BRIEF_PLACEHOLDERS.system;
  return BRIEF_PLACEHOLDERS.general;
}

function knownFieldsFor(pitching: PitchingRecord, moduleId: string): Record<string, string> {
  const known: Record<string, string> = {
    display_name: pitching.displayName,
    description: pitching.description ?? '',
    project_type: pitching.projectTypeId ?? '',
    handover_date: pitching.handoverDate ?? '',
  };
  if (moduleId !== 'system-dev') {
    known.event_time = pitching.eventTime ?? '';
    known.event_venue = pitching.eventVenue ?? '';
    known.estimated_pax = pitching.estimatedPax != null ? String(pitching.estimatedPax) : '';
  }
  return known;
}

async function requestPitchingAiFill(input: {
  brief: string;
  projectTypeId: string;
  projectTypes: ProjectTypeOption[];
  knownFields: Record<string, string>;
}): Promise<PitchingAiFillResult> {
  const hints = await fetchPriceHintsForProjectType(input.projectTypeId ?? '');
  const response = await invokeContentFunction<unknown>('quote-studio', {
    action: 'pitching_smart_fill',
    brief: input.brief,
    projectType: input.projectTypeId ?? '',
    projectTypes: input.projectTypes.map((type) => ({
      id: type.id,
      code: type.code,
      display: type.display,
    })),
    knownFields: input.knownFields,
    priceHints: hints,
  });
  return normalizePitchingAiFill(response);
}

function fieldsFromResult(
  normalized: PitchingAiFillResult,
  options: { moduleId: string; allowEventFields: boolean; lockedFields: Set<string>; overwriteUserEdited: boolean },
): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const key of PITCHING_AI_FIELD_KEYS) {
    const field = normalized.pitching_fields[key];
    if (!field) continue;
    if (!WRITABLE_FIELDS.has(key)) continue;
    if ((options.moduleId === 'system-dev' || !options.allowEventFields) && DEV_EXCLUDED_FIELDS.has(key)) continue;
    if (options.lockedFields.has(key) && !options.overwriteUserEdited) continue;
    fields[key] = field.value;
  }
  return fields;
}

interface Props {
  open: boolean;
  onClose: () => void;
  pitching: PitchingRecord;
  projectTypes: ProjectTypeOption[];
  onApply: (payload: PitchingAiApplyPayload) => Promise<void>;
}

/**
 * AI 填表抽屜（右側滑出）。
 *
 * 輸入客戶需求 → AI 解析 → 直接寫回當前頁面的表單欄位（不逐項勾選）。
 * 填進去的欄位在頁面上以淡藍底標示為 AI 建議，PM 可直接行內修改。
 */
export function PitchingAiPanel({ open, onClose, pitching, projectTypes, onApply }: Props) {
  const { moduleId } = useQuotationSection();
  const handoverLabel = handoverDateLabel(moduleId, pitching.projectTypeId, projectTypes);
  const [brief, setBrief] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [overwriteUserEdited, setOverwriteUserEdited] = useState(false);

  const lockedFields = useMemo(
    () => new Set(pitching.userEditedFields ?? []),
    [pitching.userEditedFields],
  );

  useEffect(() => {
    if (!open) return;
    setError('');
    setBusy(false);
  }, [open]);

  const fill = async () => {
    const text = brief.trim();
    if (!text) {
      setError('請先貼上客戶需求或對話內容');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const normalized = await requestPitchingAiFill({
        brief: text,
        projectTypeId: pitching.projectTypeId ?? '',
        projectTypes,
        knownFields: knownFieldsFor(pitching, moduleId),
      });

      const fields = fieldsFromResult(normalized, {
        moduleId,
        allowEventFields: moduleId === 'quotation' && showEventDetails(moduleId, pitching.projectTypeId, projectTypes),
        lockedFields,
        overwriteUserEdited,
      });

      const items = normalized.quotation_draft.line_items.map((item) => ({
        name: item.name,
        description: item.description,
        quantity: item.quantity,
        unit: item.unit,
        unit_price: item.unit_price,
        source: 'ai_assistant' as const,
      }));

      if (!Object.keys(fields).length && !items.length) {
        setError('AI 未能從這段內容擷取欄位或項目，換一段描述再試');
        return;
      }

      await onApply({ result: normalized, fields, items, overwriteUserEdited });

      if (normalized.validation_warnings.length) {
        toast.warning(normalized.validation_warnings[0].message);
      }

      setBrief('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI 填入失敗，請再試一次');
    } finally {
      setBusy(false);
    }
  };

  return (
    <QuoteSlideOver
      open={open}
      size="narrow"
      title="AI 填入表單"
      subtitle="貼上客戶需求，解析後直接寫入這一頁的欄位"
      onClose={onClose}
    >
      <div className="space-y-4">
        <AiBriefInput
          brief={brief}
          setBrief={setBrief}
          placeholder={briefPlaceholder(pitching.projectTypeId ?? '', projectTypes)}
          onError={setError}
        />

        {lockedFields.size > 0 ? (
          <LockedFieldsCheckbox
            lockedFields={lockedFields}
            overwriteUserEdited={overwriteUserEdited}
            onChange={setOverwriteUserEdited}
            fieldLabel={(key) => pitchingAiFieldLabel(key, handoverLabel)}
          />
        ) : null}

        <Button
          className="w-full bg-teal-600 text-white hover:bg-teal-700"
          disabled={busy || !brief.trim()}
          onClick={() => void fill()}
        >
          {busy ? (
            <>
              <Loader2 size={14} className="mr-2 animate-spin" /> 解析並填入…
            </>
          ) : (
            <>
              <Sparkles size={14} className="mr-2" /> AI 填入表單
            </>
          )}
        </Button>

        {error ? <p className="text-[12px] text-rose-600">{error}</p> : null}

        <p className="text-[11.5px] leading-relaxed text-muted-foreground">
          填入後欄位會以淡藍底標示為 AI 建議，可直接在頁面上點擊修改；頂部 Toast 可一鍵復原。
          {moduleId === 'system-dev' ? ' 開發項目不會寫入活動時間、活動地點或預計人數。' : ''}
        </p>
      </div>
    </QuoteSlideOver>
  );
}

function AiBriefInput({
  brief,
  setBrief,
  placeholder,
  onError,
  rows = 10,
}: {
  brief: string;
  setBrief: (next: string) => void;
  placeholder: string;
  onError: (message: string) => void;
  rows?: number;
}) {
  const onUpload = async (file: File | null) => {
    if (!file) return;
    const isText = /\.(txt|md|csv)$/i.test(file.name) || file.type.startsWith('text/');
    if (!isText) {
      onError('目前只接受 .txt / .md / .csv 文字檔；PDF 請先複製內文貼上');
      return;
    }
    if (file.size > 1024 * 1024) {
      onError('檔案超過 1MB，請貼上重點段落');
      return;
    }
    const text = await file.text();
    setBrief(brief.trim() ? `${brief.trim()}\n\n${text}` : text);
    onError('');
  };

  return (
    <div className="space-y-2">
      <label className="text-[12px] font-medium text-muted-foreground">
        客戶需求 / 對話 / Email
      </label>
      <textarea
        value={brief}
        onChange={(event) => setBrief(event.target.value)}
        rows={rows}
        placeholder={placeholder}
        className="w-full resize-none rounded-md border border-border px-3 py-2 text-[13px] leading-relaxed placeholder:text-muted-foreground/70 focus:outline-none focus:ring-1 focus:ring-teal-500"
      />
      <div className="flex items-center justify-between gap-2">
        <label className="inline-flex cursor-pointer items-center gap-1 text-[12px] text-teal-700 hover:text-teal-800">
          <Upload size={13} /> 上傳文字檔
          <input
            type="file"
            accept=".txt,.md,.csv,text/plain"
            className="hidden"
            onChange={(event) => void onUpload(event.target.files?.[0] ?? null)}
          />
        </label>
        <span className="text-[11px] text-muted-foreground">{brief.trim().length} 字</span>
      </div>
    </div>
  );
}

function LockedFieldsCheckbox({
  lockedFields,
  overwriteUserEdited,
  onChange,
  fieldLabel = pitchingAiFieldLabel,
}: {
  lockedFields: Set<string>;
  overwriteUserEdited: boolean;
  onChange: (next: boolean) => void;
  fieldLabel?: (key: string) => string;
}) {
  return (
    <label className="flex items-start gap-1.5 text-[11.5px] text-muted-foreground">
      <input
        type="checkbox"
        className="mt-0.5"
        checked={overwriteUserEdited}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        覆寫人工已改的欄位（共 {lockedFields.size} 個）
        <br />
        預設保留你手動改過的欄位：{[...lockedFields].map((key) => fieldLabel(key)).join('、')}
      </span>
    </label>
  );
}
