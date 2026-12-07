/**
 * 主站固定標籤單選器（V2 設計書 §5.4）
 *
 * 每個主站恰好配置 1 個「主站固定標籤」（content_tags.kind = site_primary）；
 * 所有綁定此站的社媒分組都會自動鎖定繼承，不可在分組內刪除。
 *
 * 資料來源：
 *   - content-sites:list_tags（未歸檔標籤，依 kind + label 排序）
 *   - 讀取失敗時退回 FALLBACK_PRIMARY_TAGS 讓 UI 仍可渲染；
 *     此時「＋ 新增主站標籤」停用並顯示提示（避免新增一個 DB 沒有的標籤）。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { contentErrorMessage } from '@/lib/contentApi.ts';
import {
  FALLBACK_PRIMARY_TAGS,
  normalizeTagLabel,
  type ContentTag,
  type ContentTagKind,
} from '@/lib/contentTags.ts';
import { createContentTag, fetchContentTags } from '@/lib/contentSocialApi.ts';
import { cn } from '@/lib/utils';

/** 讀取指定 kind 的標籤字典；失敗時 fallback=true 且提供離線標籤名。 */
export function useContentTags(kind: ContentTagKind): {
  tags: ContentTag[];
  fallbackLabels: string[];
  fallback: boolean;
  loading: boolean;
  refresh: () => Promise<void>;
} {
  const [tags, setTags] = useState<ContentTag[]>([]);
  const [fallback, setFallback] = useState(false);
  const [loading, setLoading] = useState(true);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    try {
      const next = await fetchContentTags();
      if (!mountedRef.current) return;
      setTags(next.filter((tag) => tag.kind === kind));
      setFallback(false);
    } catch {
      if (!mountedRef.current) return;
      setTags([]);
      setFallback(true);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [kind]);

  useEffect(() => {
    void load();
  }, [load]);

  const fallbackLabels = useMemo(
    () => (fallback ? (kind === 'site_primary' ? [...FALLBACK_PRIMARY_TAGS] : []) : []),
    [fallback, kind],
  );

  return { tags, fallbackLabels, fallback, loading, refresh: load };
}

export interface PrimaryTagPickerProps {
  value: string | null;
  onChange: (label: string) => void;
  /** 由呼叫端載入的標籤字典；未提供時元件自行讀 content-sites:list_tags */
  tags?: ContentTag[];
  disabled?: boolean;
  onCreated?: (tag: ContentTag) => void;
}

const CHIP_CLASS = 'rounded-full border px-2.5 py-1 text-[12px] font-semibold transition-colors';
const CHIP_IDLE_CLASS =
  'border-[rgba(13,26,45,0.12)] bg-white text-slate-600 hover:border-teal-300 hover:text-teal-700';
const CHIP_SELECTED_CLASS = 'border-teal-600 bg-teal-600 text-white shadow-sm';

export function PrimaryTagPicker({
  value,
  onChange,
  tags: providedTags,
  disabled = false,
  onCreated,
}: PrimaryTagPickerProps) {
  const self = useContentTags('site_primary');
  const tags = providedTags ?? self.tags;
  const fallback = providedTags ? false : self.fallback;
  const loading = providedTags ? false : self.loading;
  const fallbackLabels = fallback ? self.fallbackLabels : [];

  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!adding) return;
    inputRef.current?.focus();
  }, [adding]);

  const selected = normalizeTagLabel(value);
  const addDisabled = disabled || fallback || saving;

  const submitNew = async () => {
    const label = normalizeTagLabel(draft);
    if (!label) {
      toast.error('請輸入主站標籤名稱');
      return;
    }
    if (fallback) {
      toast.error('無法連線標籤字典，暫時不能新增主站標籤');
      return;
    }
    const existing = tags.find((tag) => tag.label.toLocaleLowerCase() === label.toLocaleLowerCase());
    if (existing) {
      onChange(existing.label);
      setAdding(false);
      setDraft('');
      return;
    }
    setSaving(true);
    try {
      const created = await createContentTag({ label, kind: 'site_primary' });
      onCreated?.(created);
      onChange(created.label);
      setAdding(false);
      setDraft('');
      toast.success(`已新增主站標籤「${created.label}」`);
      if (!providedTags) await self.refresh();
    } catch (error) {
      toast.error(contentErrorMessage(error) || '新增主站標籤失敗');
    } finally {
      setSaving(false);
    }
  };

  const renderChip = (label: string) => {
    const isSelected = selected === normalizeTagLabel(label);
    return (
      <button
        key={label}
        type="button"
        onClick={() => onChange(label)}
        disabled={disabled}
        aria-pressed={isSelected}
        className={cn(CHIP_CLASS, isSelected ? CHIP_SELECTED_CLASS : CHIP_IDLE_CLASS)}
      >
        {isSelected ? '✓ ' : ''}
        {label}
      </button>
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {loading ? (
          <span className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
            <Loader2 size={12} className="animate-spin" /> 讀取主站標籤…
          </span>
        ) : tags.length === 0 && fallbackLabels.length === 0 ? (
          <span className="text-[12px] text-muted-foreground">
            還沒有可用的主站標籤；請先在右側新增一個。
          </span>
        ) : fallback ? (
          fallbackLabels.map(renderChip)
        ) : (
          tags.map((tag) => renderChip(tag.label))
        )}

        {adding ? (
          <span className="inline-flex items-center gap-1">
            <input
              ref={inputRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void submitNew();
                }
                if (event.key === 'Escape') {
                  setAdding(false);
                  setDraft('');
                }
              }}
              maxLength={20}
              placeholder="新標籤名稱"
              disabled={addDisabled}
              className="h-7 w-[120px] rounded-full border border-teal-300 bg-white px-2.5 text-[12px] text-[#0d1a2d] outline-none focus:border-teal-500"
            />
            <button
              type="button"
              onClick={() => void submitNew()}
              disabled={addDisabled}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-teal-600 px-2 text-[11.5px] font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {saving ? <Loader2 size={11} className="animate-spin" /> : null}
              建立
            </button>
            <button
              type="button"
              onClick={() => {
                setAdding(false);
                setDraft('');
              }}
              disabled={saving}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-400 hover:text-slate-600"
              aria-label="取消新增標籤"
            >
              <X size={12} />
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            disabled={addDisabled}
            title={fallback ? '標籤字典未載入，暫停新增' : '新增一個主站固定標籤'}
            className={cn(
              CHIP_CLASS,
              'border-dashed border-teal-300 bg-teal-50/60 text-teal-700 hover:bg-teal-50',
              addDisabled && 'cursor-not-allowed opacity-50',
            )}
          >
            <Plus size={11} className="mr-0.5 inline" />
            新增主站標籤
          </button>
        )}
      </div>

      {fallback && (
        <p className="text-[11px] text-amber-700">
          無法讀取標籤字典（content_tags），目前顯示離線後備標籤；新增功能暫時停用。
        </p>
      )}
      {!selected && !disabled && (
        <p className="text-[11px] text-rose-600">請選擇一個主站固定標籤（必填）。</p>
      )}
    </div>
  );
}
