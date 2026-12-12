import { useState } from 'react';
import { Loader2, Sparkles, X } from 'lucide-react';
import { AiOutputFeedbackBar } from '@/components/feedback/AiOutputFeedbackBar';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { invokeContentFunction } from '@/lib/contentApi';
import { fmt } from '@/lib/eventQuote';
import type { EventQuoteItem, PriceItem } from '@/types/eventQuote';

interface AiResult {
  overview: string;
  items: EventQuoteItem[];
}

interface Props {
  open: boolean;
  onClose: () => void;
  prices: PriceItem[];
  onImport: (result: AiResult) => void;
  /** 開啟時預填的需求描述（提案描述＋活動資料），PM 可再修改。 */
  defaultPrompt?: string;
  /** 匯入按鈕文案；Pitching 提案項目用「加入提案項目」。 */
  importLabel?: string;
}

/**
 * AI 提案助手：依活動需求生成建議項目，交給 Pitching 的提案項目清單。
 * 原本掛在活動報價編輯器，現已遷到 Pitching。
 */
export function EventAIPanel({
  open,
  onClose,
  prices,
  onImport,
  defaultPrompt = '',
  importLabel = '加入提案項目',
}: Props) {
  const [prompt, setPrompt] = useState(defaultPrompt);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AiResult | null>(null);
  const [generationKey, setGenerationKey] = useState('');
  const [error, setError] = useState('');

  const generate = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await invokeContentFunction<AiResult>('quote-studio', {
        action: 'event_generate_items',
        prompt,
        priceList: prices.map(({ category, name, price }) => ({ category, name, price })),
      });
      setGenerationKey(crypto.randomUUID());
      setResult({
        overview: String(response?.overview || ''),
        items: Array.isArray(response?.items) ? response.items : [],
      });
    } catch (generateError) {
      setError(generateError instanceof Error ? generateError.message : '生成失敗，請再試一次');
    }
    setLoading(false);
  };

  return (
    <aside
      className={`fixed top-[calc(48px+var(--app-banner-h))] right-0 bottom-0 w-full sm:w-[400px] bg-white border-l border-[rgba(13,26,45,0.08)] z-40 flex flex-col transition-transform duration-300 ${
        open ? 'translate-x-0 shadow-2xl' : 'translate-x-full'
      }`}
      aria-hidden={!open}
    >
      <div className="flex items-center justify-between px-5 h-14 border-b shrink-0">
        <span className="flex items-center gap-2 font-semibold">
          <Sparkles className="w-4 h-4 text-teal-600" />AI 提案助手
        </span>
        <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        <Textarea
          rows={6}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="描述活動需求，如：50人辦公室 Kick off party，需要 backdrop、簽到板、茶歇、攝影師及 5 名工作人員"
        />
        <Button className="w-full" disabled={loading || !prompt.trim()} onClick={generate}>
          {loading ? (
            <><Loader2 className="w-4 h-4 mr-2 animate-spin" />生成中…</>
          ) : (
            '生成項目'
          )}
        </Button>
        {error && <p className="text-xs text-destructive">{error}</p>}
        {result && (
          <div className="space-y-3">
            {result.overview && (
              <p className="text-xs whitespace-pre-line bg-slate-50 rounded-lg p-3">{result.overview}</p>
            )}
            {result.items.map((item, index) => (
              <div key={index} className="border border-[rgba(13,26,45,0.08)] rounded-lg p-3 text-xs">
                <div className="flex justify-between font-medium text-sm">
                  <span>{item.category}｜{item.name}</span>
                  <span>{fmt(item.price)}</span>
                </div>
                <p className="whitespace-pre-line text-muted-foreground mt-1">{item.description}</p>
              </div>
            ))}
            <AiOutputFeedbackBar
              generationKey={generationKey || String(result.items.length)}
              subModuleId="quote-event"
              contextMeta={{ quote_scope: 'event', generated_items_count: result.items.length }}
            />
            <Button
              variant="outline"
              className="w-full"
              onClick={() => {
                onImport(result);
                setResult(null);
              }}
            >
              {importLabel}
            </Button>
          </div>
        )}
      </div>
    </aside>
  );
}
