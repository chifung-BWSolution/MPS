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
  /** 開啟時預填的開發需求（提案描述／服務範圍），PM 可再修改。 */
  defaultPrompt?: string;
  importLabel?: string;
}

/**
 * 開發項目提案助手：把網站／系統需求拆成後台模組、功能項目與規格說明。
 * 與活動專用 EventAIPanel 分開，提示詞與回傳語義都是開發領域。
 */
export function DevQuoteAIPanel({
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
        action: 'dev_generate_items',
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
      className={`fixed top-[var(--app-top-h)] right-0 bottom-0 z-40 flex w-full flex-col border-l border-[rgba(13,26,45,0.08)] bg-white transition-transform duration-300 sm:w-[400px] ${
        open ? 'translate-x-0 shadow-2xl' : 'translate-x-full'
      }`}
      aria-hidden={!open}
    >
      <div className="flex h-14 shrink-0 items-center justify-between border-b px-5">
        <span className="flex items-center gap-2 font-semibold">
          <Sparkles className="h-4 w-4 text-teal-600" />AI 開發拆項助手
        </span>
        <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        <Textarea
          rows={6}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="描述開發需求，如：需要一個會員後台，包含會員分級、積分、優惠券及報表匯出，約 8 位同事使用"
        />
        <Button className="w-full" disabled={loading || !prompt.trim()} onClick={generate}>
          {loading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />生成中…
            </>
          ) : (
            '拆解開發項目'
          )}
        </Button>
        {error && <p className="text-xs text-destructive">{error}</p>}
        {result && (
          <div className="space-y-3">
            {result.overview && (
              <p className="whitespace-pre-line rounded-lg bg-slate-50 p-3 text-xs">{result.overview}</p>
            )}
            {result.items.map((item, index) => (
              <div key={index} className="rounded-lg border border-[rgba(13,26,45,0.08)] p-3 text-xs">
                <div className="flex justify-between text-sm font-medium">
                  <span>{item.category}｜{item.name}</span>
                  <span>{fmt(item.price)}</span>
                </div>
                <p className="mt-1 whitespace-pre-line text-muted-foreground">{item.description}</p>
              </div>
            ))}
            <AiOutputFeedbackBar
              generationKey={generationKey || String(result.items.length)}
              subModuleId="quote-web"
              contextMeta={{ quote_scope: 'web', generated_items_count: result.items.length }}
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
