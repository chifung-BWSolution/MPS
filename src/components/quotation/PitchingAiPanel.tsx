import { useMemo, useState } from 'react';
import { AlertTriangle, Check, FileText, Loader2, Sparkles, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { invokeContentFunction } from '@/lib/contentApi';
import {
  PITCHING_AI_FIELD_KEYS,
  normalizePitchingAiFill,
  pitchingAiFieldLabel,
  type AiConfidence,
  type PitchingAiFillResult,
} from '@/lib/pitchingAiFill';
import { fetchPriceHintsForProjectType } from '@/lib/pitchingPriceHintsApi';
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

const CONFIDENCE_STYLE: Record<AiConfidence, string> = {
  high: 'border-teal-200 bg-teal-50 text-teal-700',
  medium: 'border-amber-200 bg-amber-50 text-amber-700',
  low: 'border-slate-200 bg-slate-50 text-slate-600',
};

const CONFIDENCE_LABEL: Record<AiConfidence, string> = {
  high: '高信心',
  medium: '中信心',
  low: '低信心',
};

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
 * Pitching Smart Fill 側邊欄。
 *
 * 貼上客戶對話 / Email / Brief → 解析成 Pitching 欄位與報價項目 →
 * 逐項勾選後寫回 Pitching。客戶聯絡資訊只顯示不寫入（那屬於客戶檔案）。
 */
export function PitchingAiPanel({ open, onClose, pitching, projectTypes, onApply }: Props) {
  const [brief, setBrief] = useState('');
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PitchingAiFillResult | null>(null);
  const [selectedFields, setSelectedFields] = useState<Record<string, boolean>>({});
  const [selectedItems, setSelectedItems] = useState<Record<number, boolean>>({});
  const [overwriteUserEdited, setOverwriteUserEdited] = useState(false);

  const lockedFields = useMemo(
    () => new Set(pitching.userEditedFields ?? []),
    [pitching.userEditedFields],
  );

  const fieldEntries = useMemo(() => {
    if (!result) return [];
    return PITCHING_AI_FIELD_KEYS.filter((key) => result.pitching_fields[key]).map((key) => ({
      key,
      ...result.pitching_fields[key],
      writable: WRITABLE_FIELDS.has(key),
      locked: lockedFields.has(key),
    }));
  }, [result, lockedFields]);

  const toggleField = (key: string) =>
    setSelectedFields((prev) => ({ ...prev, [key]: !prev[key] }));
  const toggleItem = (index: number) =>
    setSelectedItems((prev) => ({ ...prev, [index]: !prev[index] }));

  const selectAll = () => {
    if (!result) return;
    const fields: Record<string, boolean> = {};
    for (const key of PITCHING_AI_FIELD_KEYS) {
      if (
        result.pitching_fields[key] &&
        WRITABLE_FIELDS.has(key) &&
        (!lockedFields.has(key) || overwriteUserEdited)
      ) {
        fields[key] = true;
      }
    }
    const items: Record<number, boolean> = {};
    result.quotation_draft.line_items.forEach((_, index) => {
      items[index] = true;
    });
    setSelectedFields(fields);
    setSelectedItems(items);
  };

  const analyze = async () => {
    const text = brief.trim();
    if (!text) {
      setError('請先貼上客戶對話或需求內容');
      return;
    }
    setLoading(true);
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
      setResult(normalized);

      // 預設勾選：可寫回、有值、且不是人工已改過的欄位；項目全部勾選。
      const fields: Record<string, boolean> = {};
      for (const key of PITCHING_AI_FIELD_KEYS) {
        if (normalized.pitching_fields[key] && WRITABLE_FIELDS.has(key) && !lockedFields.has(key)) {
          fields[key] = true;
        }
      }
      const items: Record<number, boolean> = {};
      normalized.quotation_draft.line_items.forEach((_, index) => {
        items[index] = true;
      });
      setSelectedFields(fields);
      setSelectedItems(items);

      const empty =
        Object.keys(normalized.pitching_fields).length === 0 &&
        normalized.quotation_draft.line_items.length === 0;
      if (empty) setError('AI 未能從這段內容擷取欄位，換一段描述或補上客戶名稱與日期再試');
    } catch (err) {
      setError(err instanceof Error ? err.message : '解析失敗，請再試一次');
    } finally {
      setLoading(false);
    }
  };

  const apply = async () => {
    if (!result) return;
    const fields: Record<string, string> = {};
    for (const entry of fieldEntries) {
      if (entry.writable && selectedFields[entry.key]) {
        fields[entry.key] = result.pitching_fields[entry.key].value;
      }
    }
    const items = result.quotation_draft.line_items
      .map((item, index) => ({ item, index }))
      .filter(({ index }) => selectedItems[index])
      .map(({ item }) => ({
        name: item.name,
        description: item.description,
        quantity: item.quantity,
        unit: item.unit,
        unit_price: item.unit_price,
        source: 'ai_assistant' as const,
      }));

    if (!Object.keys(fields).length && !items.length) {
      setError('沒有勾選任何欄位或項目');
      return;
    }

    setApplying(true);
    setError('');
    try {
      await onApply({ result, fields, items, overwriteUserEdited });
      setResult(null);
      setSelectedFields({});
      setSelectedItems({});
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '套用失敗，請再試一次');
    } finally {
      setApplying(false);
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

  if (!open) return null;

  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-label="AI 提案助手"
      className="fixed right-0 top-0 bottom-0 z-[62] flex w-[min(460px,92vw)] flex-col border-l border-[rgba(13,26,45,0.1)] bg-white shadow-2xl"
    >
      <div className="flex shrink-0 items-center justify-between border-b px-4 py-3">
        <span className="flex items-center gap-2 text-[14px] font-semibold">
          <Sparkles size={15} className="text-teal-600" /> AI 提案助手
        </span>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label="關閉"
        >
          <X size={16} />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <div className="space-y-2">
          <label className="text-[12px] font-medium text-muted-foreground">
            貼上客戶對話、Email 或需求
          </label>
          <textarea
            value={brief}
            onChange={(event) => setBrief(event.target.value)}
            rows={8}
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

        <Button
          className="w-full bg-teal-600 text-white hover:bg-teal-700"
          disabled={loading || !brief.trim()}
          onClick={() => void analyze()}
        >
          {loading ? (
            <>
              <Loader2 size={14} className="mr-2 animate-spin" /> 解析中…
            </>
          ) : (
            <>
              <FileText size={14} className="mr-2" /> 解析並填表
            </>
          )}
        </Button>

        {error ? <p className="text-[12px] text-rose-600">{error}</p> : null}

        {result ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-foreground">
                解析結果（{fieldEntries.filter((f) => f.writable).length} 個可寫回欄位 ·{' '}
                {result.quotation_draft.line_items.length} 個項目）
              </span>
              <button
                type="button"
                onClick={selectAll}
                className="text-[11.5px] font-medium text-teal-700 hover:text-teal-800"
              >
                全選
              </button>
            </div>

            {lockedFields.size > 0 ? (
              <label className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={overwriteUserEdited}
                  onChange={(event) => setOverwriteUserEdited(event.target.checked)}
                />
                覆寫人工已改的欄位（共 {lockedFields.size} 個，預設跳過）
              </label>
            ) : null}

            {fieldEntries.length ? (
              <div className="space-y-2">
                {fieldEntries.map((entry) => (
                  <label
                    key={entry.key}
                    className={`flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-2 text-[12.5px] ${
                      entry.writable ? 'border-[rgba(13,26,45,0.1)] bg-blue-50/40' : 'border-dashed border-slate-200 bg-slate-50/60'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={entry.writable ? Boolean(selectedFields[entry.key]) : false}
                      disabled={!entry.writable || (entry.locked && !overwriteUserEdited)}
                      onChange={() => toggleField(entry.key)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-foreground">
                          {pitchingAiFieldLabel(entry.key)}
                        </span>
                        <span
                          className={`rounded border px-1 text-[10px] ${CONFIDENCE_STYLE[entry.confidence]}`}
                        >
                          {CONFIDENCE_LABEL[entry.confidence]}
                        </span>
                        {entry.locked ? (
                          <span className="rounded border border-slate-300 bg-white px-1 text-[10px] text-slate-600">
                            人工已改
                          </span>
                        ) : null}
                        {!entry.writable ? (
                          <span className="text-[10.5px] text-slate-500">需在客戶檔案更新</span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 block whitespace-pre-line break-words text-muted-foreground">
                        {entry.value}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            ) : null}

            {result.quotation_draft.line_items.length ? (
              <div className="space-y-2">
                <p className="text-[12px] font-medium text-foreground">報價項目</p>
                {result.quotation_draft.line_items.map((item, index) => (
                  <label
                    key={`${item.name}-${index}`}
                    className={`flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-2 text-[12.5px] ${
                      item.status === 'needs_confirmation'
                        ? 'border-dashed border-amber-300 bg-amber-50/40'
                        : 'border-[rgba(13,26,45,0.1)] bg-blue-50/40'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={Boolean(selectedItems[index])}
                      onChange={() => toggleItem(index)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-foreground">{item.name}</span>
                        {item.status === 'needs_confirmation' ? (
                          <span className="rounded border border-amber-200 bg-amber-50 px-1 text-[10px] text-amber-700">
                            待確認
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 block text-muted-foreground">
                        {item.quantity}
                        {item.unit ? ` ${item.unit}` : ''} × HK$ {item.unit_price}
                        {item.est_unit_cost > 0 ? ` · 成本 HK$ ${item.est_unit_cost}` : ''}
                      </span>
                    </span>
                  </label>
                ))}
                <p className="text-[11.5px] text-muted-foreground">
                  預計收入 HK$ {result.quotation_draft.estimated_summary.est_income.toLocaleString()} · 預計
                  GP HK$ {result.quotation_draft.estimated_summary.est_gp.toLocaleString()}
                </p>
              </div>
            ) : null}

            {result.validation_warnings.length ? (
              <div className="space-y-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2">
                {result.validation_warnings.map((warning, index) => (
                  <p key={index} className="flex items-start gap-1.5 text-[11.5px] text-amber-800">
                    <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                    {warning.message}
                  </p>
                ))}
              </div>
            ) : null}

            <div className="flex gap-2">
              <Button
                className="flex-1 bg-teal-600 text-white hover:bg-teal-700"
                disabled={applying}
                onClick={() => void apply()}
              >
                {applying ? <Loader2 size={14} className="mr-2 animate-spin" /> : <Check size={14} className="mr-2" />}
                套用已勾選
              </Button>
              <Button variant="outline" onClick={() => setResult(null)} disabled={applying}>
                取消
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
