import { useEffect, useMemo, useState } from 'react';
import { Loader2, Sparkles, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { invokeContentFunction } from '@/lib/contentApi';
import { fetchPriceHintsForProjectType } from '@/lib/pitchingPriceHintsApi';
import {
  PITCHING_AI_FIELD_KEYS,
  normalizePitchingAiFill,
  pitchingAiFieldLabel,
  type PitchingAiFillResult,
} from '@/lib/pitchingAiFill';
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

interface Props {
  open: boolean;
  onClose: () => void;
  pitching: PitchingRecord;
  projectTypes: Array<{ id: string; code: string; display: string }>;
  onApply: (payload: PitchingAiApplyPayload) => Promise<void>;
}

/**
 * AI 填表抽屜。
 *
 * 輸入客戶需求 → AI 解析 → 直接寫回當前頁面的表單欄位（不逐項勾選）。
 * 填進去的欄位在頁面上以淡藍底標示為 AI 建議，PM 可直接行內修改。
 */
export function PitchingAiPanel({ open, onClose, pitching, projectTypes, onApply }: Props) {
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
      const hints = await fetchPriceHintsForProjectType(pitching.projectTypeId ?? '');
      const response = await invokeContentFunction<unknown>('quote-studio', {
        action: 'pitching_smart_fill',
        brief: text,
        projectType: pitching.projectTypeId ?? '',
        projectTypes: projectTypes.map((type) => ({
          id: type.id,
          code: type.code,
          display: type.display,
        })),
        knownFields: {
          display_name: pitching.displayName,
          description: pitching.description ?? '',
          project_type: pitching.projectTypeId ?? '',
          handover_date: pitching.handoverDate ?? '',
          event_time: pitching.eventTime ?? '',
          event_venue: pitching.eventVenue ?? '',
          estimated_pax: pitching.estimatedPax != null ? String(pitching.estimatedPax) : '',
        },
        priceHints: hints,
      });

      const normalized = normalizePitchingAiFill(response);

      const fields: Record<string, string> = {};
      for (const key of PITCHING_AI_FIELD_KEYS) {
        const field = normalized.pitching_fields[key];
        if (!field) continue;
        if (!WRITABLE_FIELDS.has(key)) continue;
        if (lockedFields.has(key) && !overwriteUserEdited) continue;
        fields[key] = field.value;
      }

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

  const onUpload = async (file: File | null) => {
    if (!file) return;
    const isText = /\.(txt|md|csv)$/i.test(file.name) || file.type.startsWith('text/');
    if (!isText) {
      setError('目前只接受 .txt / .md / .csv 文字檔；PDF 請先複製內文貼上');
      return;
    }
    if (file.size > 1024 * 1024) {
      setError('檔案超過 1MB，請貼上重點段落');
      return;
    }
    const text = await file.text();
    setBrief((prev) => (prev.trim() ? `${prev.trim()}\n\n${text}` : text));
    setError('');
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
        <div className="space-y-2">
          <label className="text-[12px] font-medium text-muted-foreground">
            客戶需求 / 對話 / Email
          </label>
          <textarea
            value={brief}
            onChange={(event) => setBrief(event.target.value)}
            rows={12}
            placeholder="例：Wong 小姐話 12 月 13 日晚宴要 200 份禮品盒，要燙金 Logo，下午 2 點前送到君悅酒店後台…"
            className="w-full resize-none rounded-md border border-border px-3 py-2 text-[13px] leading-relaxed focus:outline-none focus:ring-1 focus:ring-teal-500"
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

        {lockedFields.size > 0 ? (
          <label className="flex items-start gap-1.5 text-[11.5px] text-muted-foreground">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={overwriteUserEdited}
              onChange={(event) => setOverwriteUserEdited(event.target.checked)}
            />
            <span>
              覆寫人工已改的欄位（共 {lockedFields.size} 個）
              <br />
              預設保留你手動改過的欄位：{[...lockedFields].map(pitchingAiFieldLabel).join('、')}
            </span>
          </label>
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
        </p>
      </div>
    </QuoteSlideOver>
  );
}
