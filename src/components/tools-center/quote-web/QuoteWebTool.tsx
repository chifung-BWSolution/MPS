import { useState } from 'react';
import { useWebQuotes } from '@/hooks/useWebQuotes';
import type { WebQuote } from '@/types/webQuote';
import { WebQuoteBuilder } from './WebQuoteBuilder';
import { WebQuoteList } from './WebQuoteList';

/**
 * 工具中心 → 活動策劃 → 開發項目清單生成（BWT）
 *
 * 列表 ↔ 編輯器（local state 切換）。編輯器左側 440px 表單、右側即時 A4 預覽。
 */
export function QuoteWebTool() {
  const [editing, setEditing] = useState<WebQuote | 'new' | null>(null);
  const state = useWebQuotes();
  const activeQuote = editing === 'new' ? null : editing;

  const saveQuote = async (quote: WebQuote): Promise<WebQuote> => {
    const saved = quote.id
      ? await state.updateQuote(quote)
      : await state.createQuote(quote);
    setEditing(saved);
    return saved;
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[32px] font-bold tracking-tight text-[#0d1a2d]">開發項目清單生成</h1>
        <p className="text-[14px] text-muted-foreground mt-1">
          網站及系統開發報價；支援 AI 按總價拆分項目、月費方案與 A4 分頁預覽。
        </p>
      </div>

      {activeQuote || editing === 'new' ? (
        <WebQuoteBuilder
          key={activeQuote?.id || 'new'}
          quote={activeQuote}
          existingNos={state.quotes.map((quote) => quote.no)}
          onClose={() => setEditing(null)}
          onSave={saveQuote}
        />
      ) : (
        <WebQuoteList
          quotes={state.quotes}
          loading={state.loading}
          missingSchema={state.missingSchema}
          error={state.error}
          onNew={() => setEditing('new')}
          onOpen={(quote) => setEditing(quote)}
          onDelete={state.deleteQuote}
        />
      )}
    </div>
  );
}
