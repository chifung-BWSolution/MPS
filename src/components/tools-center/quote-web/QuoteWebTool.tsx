import { useEffect, useState } from 'react';
import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import { FileText, Images, Plus, Tags } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { FeatureTabs } from '../FeatureTabs';
import { useWebQuotes } from '@/hooks/useWebQuotes';
import { useEventPriceItems } from '@/hooks/useEventPriceItems';
import { useQuoteGallery } from '@/hooks/useQuoteGallery';
import type { WebQuote } from '@/types/webQuote';
import {
  clearPitchingPrefillParam,
  fetchPitchingQuotePrefill,
  readPitchingPrefillId,
  type PitchingQuotePrefill,
} from '@/lib/quotePrefillFromPitching';
import { EventGallery } from '../quote-event/EventGallery';
import { EventPriceList } from '../quote-event/EventPriceList';
import { suggestWebQuoteNo } from '@/lib/webQuoteTemplates';
import { WebImportButton } from './WebImportButton';
import { WebQuoteBuilder } from './WebQuoteBuilder';
import { WebQuoteList } from './WebQuoteList';
import { QuotePasswordGate } from '../quote-shared/QuotePasswordGate';

type Tab = 'quotes' | 'prices' | 'gallery';

const TABS = [
  { id: 'quotes', label: '報價單', icon: FileText },
  { id: 'prices', label: '價目表', icon: Tags },
  { id: 'gallery', label: '圖庫', icon: Images },
] as const;

/**
 * 工具中心 → 活動策劃 → 開發項目清單生成（BWT）
 *
 * 三個分頁：報價單（列表↔編輯器）、價目表、圖庫。
 * 價目表與圖庫使用 scope='web'，與活動報價分開。
 */
export function QuoteWebTool() {
  return (
    <QuotePasswordGate variant="web">
      <QuoteWebToolContent />
    </QuotePasswordGate>
  );
}

function QuoteWebToolContent() {
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const [tab, setTab] = useState<Tab>('quotes');
  const [editing, setEditing] = useState<WebQuote | 'new' | null>(null);
  const [prefill, setPrefill] = useState<PitchingQuotePrefill | null>(null);

  const state = useWebQuotes();
  const priceState = useEventPriceItems('web');
  const galleryState = useQuoteGallery('web');
  const activeQuote = editing === 'new' ? null : editing;
  const showQuoteActions = editing == null && tab === 'quotes' && !state.missingSchema;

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

  const saveQuote = async (quote: WebQuote): Promise<WebQuote> => {
    const saved = quote.id
      ? await state.updateQuote(quote)
      : await state.createQuote(quote);
    setEditing(saved);
    if (prefill) {
      clearPitchingPrefillParam();
      setPrefill(null);
    }
    return saved;
  };

  const importQuote = async (quote: WebQuote): Promise<void> => {
    try {
      const saved = await state.createQuote(quote);
      setEditing(saved);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== '報價編號已存在') throw error;
      const no = suggestWebQuoteNo(
        [...state.quotes.map((item) => item.no), quote.no],
        quote.form.date,
      );
      const saved = await state.createQuote({ ...quote, no, form: { ...quote.form, no } });
      setEditing(saved);
    }
  };

  return (
    <div className="space-y-6">
      {isModern ? (
        <PageHero
          kicker="工具中心"
          title="開發項目清單生成"
          description="網站及系統開發報價；支援 AI 按總價拆分項目、匯入過往報價、月費方案與 A4 分頁預覽。"
          actions={showQuoteActions ? (
            <div className="flex flex-wrap items-center gap-2">
              <WebImportButton
                existingNos={state.quotes.map((quote) => quote.no)}
                onImported={importQuote}
              />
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
          <h1 className="text-[32px] font-bold tracking-tight text-[#0d1a2d]">開發項目清單生成</h1>
          <p className="text-[14px] text-muted-foreground mt-1">
            網站及系統開發報價；支援 AI 按總價拆分項目、匯入過往報價、月費方案與 A4 分頁預覽。
          </p>
        </div>
        {showQuoteActions && (
          <div className="flex flex-wrap items-center gap-2">
            <WebImportButton
              existingNos={state.quotes.map((quote) => quote.no)}
              onImported={importQuote}
            />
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
        <WebQuoteBuilder
          key={activeQuote?.id || 'new'}
          quote={activeQuote}
          prefill={activeQuote ? null : prefill}
          existingNos={state.quotes.map((quote) => quote.no)}
          prices={priceState.items}
          images={galleryState.images}
          categories={galleryState.categories}
          onClose={() => setEditing(null)}
          onSave={saveQuote}
          onReplaced={(next) => {
            setEditing(next);
            void state.reload();
          }}
        />
      ) : (
        <>
          <FeatureTabs
            items={[...TABS]}
            value={tab}
            onChange={(next) => setTab(next)}
            ariaLabel="開發項目清單生成分頁"
          />

          {tab === 'quotes' && (
            <WebQuoteList
              quotes={state.quotes}
              loading={state.loading}
              missingSchema={state.missingSchema}
              error={state.error}
              onOpen={(quote) => setEditing(quote)}
              onDelete={state.deleteQuote}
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
