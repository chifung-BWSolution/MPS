import { useEffect, useState } from 'react';
import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import { FileText, Images, Plus, Tags } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { FeatureTabs } from '../FeatureTabs';
import { useEventQuotes } from '@/hooks/useEventQuotes';
import { useEventPriceItems } from '@/hooks/useEventPriceItems';
import { useQuoteGallery } from '@/hooks/useQuoteGallery';
import type { EventQuote } from '@/types/eventQuote';
import {
  clearPitchingPrefillParam,
  fetchPitchingQuotePrefill,
  readPitchingPrefillId,
  type PitchingQuotePrefill,
} from '@/lib/quotePrefillFromPitching';
import { EventGallery } from './EventGallery';
import { EventPriceList } from './EventPriceList';
import { EventQuoteEditor } from './EventQuoteEditor';
import { EventImportButton } from './EventImportButton';
import { EventQuoteList } from './EventQuoteList';
import { QuotePasswordGate } from '../quote-shared/QuotePasswordGate';

type Tab = 'quotes' | 'prices' | 'gallery';

const TABS = [
  { id: 'quotes', label: '報價單', icon: FileText },
  { id: 'prices', label: '價目表', icon: Tags },
  { id: 'gallery', label: '圖庫', icon: Images },
] as const;

/**
 * 工具中心 → 活動策劃 → 活動項目清單生成（BWL）
 *
 * 三個分頁：報價單（列表↔編輯器）、價目表、圖庫。
 * 編輯器與 PDF 預覽在外觀上貼近原版；外殼用 MPS 的 shadcn 元件。
 */
export function QuoteEventTool() {
  return (
    <QuotePasswordGate variant="event">
      <QuoteEventToolContent />
    </QuotePasswordGate>
  );
}

function QuoteEventToolContent() {
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const [tab, setTab] = useState<Tab>('quotes');
  const [editing, setEditing] = useState<EventQuote | 'new' | null>(null);
  const [prefill, setPrefill] = useState<PitchingQuotePrefill | null>(null);

  const quotesState = useEventQuotes();
  const priceState = useEventPriceItems();
  const galleryState = useQuoteGallery();

  // 從 Pitching 帶 `?pitching=<id>` 進來就開一張預填草稿。
  useEffect(() => {
    const pitchingId = readPitchingPrefillId();
    if (!pitchingId) return;
    let cancelled = false;
    void fetchPitchingQuotePrefill(pitchingId).then((next) => {
      if (cancelled) return;
      if (!next) {
        toast.error('找不到這筆 Pitching，已改為空白報價單');
        clearPitchingPrefillParam();
        return;
      }
      setPrefill(next);
      setEditing('new');
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeQuote = editing === 'new' ? null : editing;
  const showQuoteActions = editing == null && tab === 'quotes' && !quotesState.missingSchema;

  const saveQuote = async (quote: EventQuote): Promise<EventQuote> => {
    const saved = quote.id
      ? await quotesState.updateQuote(quote)
      : await quotesState.createQuote(quote);
    setEditing(saved);
    if (prefill) {
      clearPitchingPrefillParam();
      setPrefill(null);
    }
    return saved;
  };

  const importQuote = async (quote: EventQuote): Promise<void> => {
    const saved = await quotesState.createQuote(quote);
    setEditing(saved);
  };

  return (
    <div className="space-y-6">
      {isModern ? (
        <PageHero
          kicker="工具中心"
          title="活動項目清單生成"
          description="活動報價單、價目表與附錄圖庫；支援 AI 生成項目及匯入過往報價。"
          actions={showQuoteActions ? (
            <div className="flex flex-wrap items-center gap-2">
              <EventImportButton onImported={importQuote} />
              <button type="button" className="m-btn m-btn-primary" onClick={() => setEditing('new')}>
                <Plus />
                新增報價單
              </button>
            </div>
          ) : undefined}
        />
      ) : (
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[32px] font-bold tracking-tight text-[#0d1a2d]">活動項目清單生成</h1>
          <p className="text-[14px] text-muted-foreground mt-1">
            活動報價單、價目表與附錄圖庫；支援 AI 生成項目及匯入過往報價。
          </p>
        </div>
        {showQuoteActions && (
          <div className="flex flex-wrap items-center gap-2">
            <EventImportButton onImported={importQuote} />
            <Button
              size="sm"
              className="h-8 gap-1.5 bg-teal-600 px-3 text-[12px] text-white hover:bg-teal-700"
              onClick={() => setEditing('new')}
            >
              <Plus size={13} />
              新增報價單
            </Button>
          </div>
        )}
      </div>
      )}

      {activeQuote || editing === 'new' ? (
        <EventQuoteEditor
          key={activeQuote?.id || 'new'}
          quote={activeQuote}
          prefill={activeQuote ? null : prefill}
          prices={priceState.items}
          images={galleryState.images}
          categories={galleryState.categories}
          onClose={() => setEditing(null)}
          onSave={saveQuote}
          onReplaced={(next) => {
            setEditing(next);
            void quotesState.reload();
          }}
        />
      ) : (
        <>
          <FeatureTabs
            items={[...TABS]}
            value={tab}
            onChange={(next) => setTab(next)}
            ariaLabel="活動項目清單生成分頁"
          />

          {tab === 'quotes' && (
            <EventQuoteList
              quotes={quotesState.quotes}
              loading={quotesState.loading}
              missingSchema={quotesState.missingSchema}
              error={quotesState.error}
              onOpen={(quote) => setEditing(quote)}
              onDuplicate={quotesState.duplicateQuote}
              onDelete={quotesState.deleteQuote}
            />
          )}

          {tab === 'prices' && (
            <EventPriceList
              items={priceState.items}
              loading={priceState.loading}
              missingSchema={priceState.missingSchema}
              error={priceState.error}
              onSave={priceState.saveItem}
              onDelete={priceState.deleteItem}
            />
          )}

          {tab === 'gallery' && (
            <EventGallery
              images={galleryState.images}
              categories={galleryState.categories}
              loading={galleryState.loading}
              missingSchema={galleryState.missingSchema}
              error={galleryState.error}
              uploadImages={galleryState.uploadImages}
              updateImage={galleryState.updateImage}
              deleteImage={galleryState.deleteImage}
              addCategory={galleryState.addCategory}
              deleteCategory={galleryState.deleteCategory}
            />
          )}
        </>
      )}
    </div>
  );
}
