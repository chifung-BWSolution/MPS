import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/** 三態視覺：AI 建議、待確認、已確認。 */
export type FieldTone = 'ai_suggested' | 'needs_confirmation' | 'confirmed';

const TONE_CLASS: Record<FieldTone, string> = {
  ai_suggested: 'border-blue-200 bg-blue-50/50',
  needs_confirmation: 'border-dashed border-amber-300 bg-amber-50/50',
  confirmed: 'border-transparent bg-transparent',
};

const TONE_TITLE: Record<FieldTone, string> = {
  ai_suggested: 'AI 建議值，確認後即為正式資料',
  needs_confirmation: '待確認：資料不足或為推估值',
  confirmed: '已確認',
};

interface Props {
  label: string;
  value: string;
  /** 回傳 true 表示儲存成功；false 會還原成原值。 */
  onCommit: (value: string) => Promise<boolean>;
  type?: 'text' | 'date' | 'number' | 'textarea';
  tone?: FieldTone;
  placeholder?: string;
  /** 外部正在儲存（例如批次套用）。 */
  disabled?: boolean;
  /** 顯示格式（例如日期加「年」）；不影響提交值。 */
  formatDisplay?: (value: string) => string;
}

/**
 * 行內編輯欄位：點擊直接改，失焦自動儲存。
 *
 * Enter 提交、Esc 取消；textarea 用 Cmd/Ctrl+Enter 提交。
 * 值沒變就不發請求。
 */
export function InlineField({
  label,
  value,
  onCommit,
  type = 'text',
  tone = 'confirmed',
  placeholder,
  disabled = false,
  formatDisplay,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const committedRef = useRef(false);

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);

  useEffect(() => {
    if (!editing) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    if (el instanceof HTMLInputElement) el.select();
  }, [editing]);

  const commit = async () => {
    if (committedRef.current) return;
    committedRef.current = true;
    const next = draft.trim();
    if (next === value.trim()) {
      setEditing(false);
      committedRef.current = false;
      return;
    }
    setSaving(true);
    try {
      const ok = await onCommit(next);
      if (ok) {
        setEditing(false);
      } else {
        setDraft(value);
        setEditing(false);
      }
    } finally {
      setSaving(false);
      committedRef.current = false;
    }
  };

  const cancel = () => {
    setDraft(value);
    setEditing(false);
  };

  const display = formatDisplay ? formatDisplay(value) : value;

  if (!editing) {
    return (
      <div className="min-w-0">
        <span className="block text-[12px] text-muted-foreground">{label}</span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setEditing(true)}
          title={TONE_TITLE[tone]}
          className={cn(
            'mt-0.5 flex w-full min-w-0 items-center gap-1.5 rounded border px-1.5 py-1 text-left text-[14px] font-medium transition-colors',
            TONE_CLASS[tone],
            disabled ? 'cursor-default opacity-70' : 'cursor-text hover:border-teal-300',
            'border-dashed border-transparent hover:border-dashed',
          )}
        >
          <span className="min-w-0 flex-1 break-all whitespace-normal">
            {display || <span className="text-muted-foreground/60">{placeholder || '—'}</span>}
          </span>
          {saving ? <Loader2 size={12} className="shrink-0 animate-spin text-teal-600" /> : null}
        </button>
      </div>
    );
  }

  const commonClass =
    'mt-0.5 w-full rounded border border-teal-400 bg-white px-1.5 py-1 text-[14px] font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-teal-500';

  return (
    <div className="min-w-0">
      <span className="block text-[12px] text-muted-foreground">{label}</span>
      {type === 'textarea' ? (
        <textarea
          ref={(el) => {
            inputRef.current = el;
          }}
          rows={4}
          value={draft}
          disabled={saving}
          placeholder={placeholder}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => void commit()}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              cancel();
            } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void commit();
            }
          }}
          className={cn(commonClass, 'resize-none leading-relaxed')}
        />
      ) : (
        <input
          ref={(el) => {
            inputRef.current = el;
          }}
          type={type === 'date' ? 'date' : type === 'number' ? 'number' : 'text'}
          value={draft}
          disabled={saving}
          placeholder={placeholder}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => void commit()}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              cancel();
            } else if (event.key === 'Enter') {
              event.preventDefault();
              void commit();
            }
          }}
          className={commonClass}
        />
      )}
      {saving ? (
        <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
          <Loader2 size={11} className="animate-spin" /> 儲存中…
        </p>
      ) : null}
    </div>
  );
}
