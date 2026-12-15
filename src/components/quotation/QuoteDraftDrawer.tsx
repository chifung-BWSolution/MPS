import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { EventQuoteEditor } from '@/components/tools-center/quote-event/EventQuoteEditor';
import { WebQuoteBuilder } from '@/components/tools-center/quote-web/WebQuoteBuilder';
import { useEventQuotes } from '@/hooks/useEventQuotes';
import { useWebQuotes } from '@/hooks/useWebQuotes';
import { useEventPriceItems } from '@/hooks/useEventPriceItems';
import { useQuoteGallery } from '@/hooks/useQuoteGallery';
import { emptyQuote } from '@/lib/eventQuote';
import {
  fetchPitchingQuotePrefill,
  prefillEventQuote,
  prefillWebQuoteForm,
  type PitchingQuotePrefill,
} from '@/lib/quotePrefillFromPitching';
import { syncPitchingQuoteFinancials } from '@/lib/pitchingQuoteSync';
import { emptyWebQuoteForm, suggestWebQuoteNo, todayISO } from '@/lib/webQuoteTemplates';
import type { PitchingQuoteKind } from '@/data/pitchingData';
import type { EventQuote } from '@/types/eventQuote';
import type { WebQuote } from '@/types/webQuote';
import { QuoteSlideOver } from './QuoteSlideOver';

const KIND_META: Record<PitchingQuoteKind, { title: string; tool: string }> = {
  event: { title: '開報價單 · 活動報價', tool: 'quote-event' },
  web: { title: '開報價單 · 開發報價', tool: 'quote-web' },
};

/**
 * Pitching 詳情頁的開單抽屜。
 *
 * 在右側 55vw 內嵌報價編輯器（緊湊模式，隱藏 A4 預覽與匯出），
 * 儲存後立刻回寫 Pitching 財務數字。全螢幕按鈕切到完整報價頁。
 */
export function QuoteDraftDrawer({
  open,
  pitchingId,
  kind,
  autoCreate = false,
  onClose,
  onSaved,
}: {
  open: boolean;
  pitchingId: string;
  kind: PitchingQuoteKind;
  /** 開啟時立刻以此 Pitching 建立草稿（一鍵轉報價）。 */
  autoCreate?: boolean;
  onClose: () => void;
  /** 報價儲存後通知外層刷新（Pitching 財務卡片、關聯報價清單）。 */
  onSaved: () => void;
}) {
  const meta = KIND_META[kind];
  const expandHref = `#tools-center/${meta.tool}?pitching=${encodeURIComponent(pitchingId)}`;

  return (
    <QuoteSlideOver
      open={open}
      title={meta.title}
      subtitle="客戶、活動資料與提案項目已自動帶入；儲存後 Pitching 財務卡片即時更新"
      expandHref={expandHref}
      onClose={onClose}
    >
      {kind === 'event' ? (
        <EventDraftBody
          pitchingId={pitchingId}
          open={open}
          autoCreate={autoCreate}
          onClose={onClose}
          onSaved={onSaved}
        />
      ) : (
        <WebDraftBody
          pitchingId={pitchingId}
          open={open}
          autoCreate={autoCreate}
          onClose={onClose}
          onSaved={onSaved}
        />
      )}
    </QuoteSlideOver>
  );
}

function DraftLoading() {
  return (
    <div className="flex items-center gap-2 py-10 text-[13px] text-muted-foreground">
      <Loader2 size={15} className="animate-spin" /> 正在載入提案資料…
    </div>
  );
}

function syncAfterSave(
  projectId: string | null | undefined,
  quoteId: string | undefined,
  kind: PitchingQuoteKind,
  onSaved: () => void,
) {
  if (!projectId || !quoteId) {
    onSaved();
    return;
  }
  void syncPitchingQuoteFinancials(projectId, { kind, quoteId })
    .then(() => onSaved())
    .catch((err) => {
      onSaved();
      toast.error(`Pitching 財務同步失敗：${err instanceof Error ? err.message : String(err)}`);
    });
}

function EventDraftBody({
  pitchingId,
  open,
  autoCreate,
  onClose,
  onSaved,
}: {
  pitchingId: string;
  open: boolean;
  autoCreate: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const quotesState = useEventQuotes();
  const priceState = useEventPriceItems();
  const galleryState = useQuoteGallery();
  const [prefill, setPrefill] = useState<PitchingQuotePrefill | null>(null);
  const [editing, setEditing] = useState<EventQuote | null>(null);
  const [loading, setLoading] = useState(true);
  const autoCreatedRef = useRef(false);

  useEffect(() => {
    if (!open) {
      autoCreatedRef.current = false;
      return;
    }
    let cancelled = false;
    setLoading(true);
    setEditing(null);
    void fetchPitchingQuotePrefill(pitchingId)
      .then(async (next) => {
        if (cancelled) return;
        setPrefill(next);
        if (autoCreate && next && !autoCreatedRef.current) {
          autoCreatedRef.current = true;
          try {
            const draft = prefillEventQuote(emptyQuote(), next);
            const saved = await quotesState.createQuote({ ...draft, status: 'draft' });
            if (cancelled) return;
            setEditing(saved);
            syncAfterSave(saved.project_id, saved.id, 'event', onSaved);
          } catch (err) {
            if (!cancelled) {
              toast.error(`建立報價草稿失敗：${err instanceof Error ? err.message : String(err)}`);
            }
          }
        }
        if (!cancelled) setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // quotesState.createQuote 是 useCallback 穩定值；刻意只在開關或 Pitching 變化時重跑。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pitchingId, autoCreate]);

  const save = async (quote: EventQuote): Promise<EventQuote> => {
    const saved = quote.id ? await quotesState.updateQuote(quote) : await quotesState.createQuote(quote);
    setEditing(saved);
    syncAfterSave(saved.project_id, saved.id, 'event', onSaved);
    return saved;
  };

  if (loading) return <DraftLoading />;

  return (
    <EventQuoteEditor
      quote={editing}
      prefill={editing ? null : prefill}
      prices={priceState.items}
      images={galleryState.images}
      categories={galleryState.categories}
      compact
      onClose={onClose}
      onSave={save}
      onReplaced={(next) => {
        setEditing(next);
        onSaved();
      }}
    />
  );
}

function WebDraftBody({
  pitchingId,
  open,
  autoCreate,
  onClose,
  onSaved,
}: {
  pitchingId: string;
  open: boolean;
  autoCreate: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const state = useWebQuotes();
  const priceState = useEventPriceItems('web');
  const galleryState = useQuoteGallery('web');
  const [prefill, setPrefill] = useState<PitchingQuotePrefill | null>(null);
  const [editing, setEditing] = useState<WebQuote | null>(null);
  const [loading, setLoading] = useState(true);
  const autoCreatedRef = useRef(false);

  useEffect(() => {
    if (!open) {
      autoCreatedRef.current = false;
      return;
    }
    let cancelled = false;
    setLoading(true);
    setEditing(null);
    void fetchPitchingQuotePrefill(pitchingId)
      .then(async (next) => {
        if (cancelled) return;
        setPrefill(next);
        if (autoCreate && next && !autoCreatedRef.current) {
          autoCreatedRef.current = true;
          try {
            const nos = state.quotes.map((quote) => quote.no);
            const base = emptyWebQuoteForm(todayISO(), suggestWebQuoteNo(nos, todayISO()));
            const form = prefillWebQuoteForm(base, next);
            const saved = await state.createQuote({
              no: form.no,
              client: form.client,
              type: form.type,
              total: Number(form.total) || 0,
              monthly: Number(form.monthly) || 0,
              quote_date: form.date,
              form,
              items: [],
              status: 'draft',
              project_id: pitchingId,
            });
            if (cancelled) return;
            setEditing(saved);
            syncAfterSave(saved.project_id, saved.id, 'web', onSaved);
          } catch (err) {
            if (!cancelled) {
              toast.error(`建立報價草稿失敗：${err instanceof Error ? err.message : String(err)}`);
            }
          }
        }
        if (!cancelled) setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pitchingId, autoCreate]);

  const save = async (quote: WebQuote): Promise<WebQuote> => {
    const saved = quote.id ? await state.updateQuote(quote) : await state.createQuote(quote);
    setEditing(saved);
    syncAfterSave(saved.project_id, saved.id, 'web', onSaved);
    return saved;
  };

  if (loading) return <DraftLoading />;

  return (
    <WebQuoteBuilder
      quote={editing}
      prefill={editing ? null : prefill}
      existingNos={state.quotes.map((quote) => quote.no)}
      prices={priceState.items}
      images={galleryState.images}
      categories={galleryState.categories}
      compact
      onClose={onClose}
      onSave={save}
      onReplaced={(next) => {
        setEditing(next);
        onSaved();
      }}
    />
  );
}
