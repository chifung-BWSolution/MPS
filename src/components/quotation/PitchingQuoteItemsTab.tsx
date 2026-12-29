import { useMemo, useState } from 'react';
import { ArrowUp, Loader2, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { EventAIPanel } from '@/components/tools-center/quote-event/EventAIPanel';
import { DevQuoteAIPanel } from '@/components/tools-center/quote-web/DevQuoteAIPanel';
import { fmt } from '@/lib/eventQuote';
import {
  quoteItemSubtotal,
  quoteItemsTotal,
  type PitchingQuoteItem,
} from '@/data/pitchingData';
import type { EventQuoteItem } from '@/types/eventQuote';

interface Props {
  items: PitchingQuoteItem[];
  onChange: (items: PitchingQuoteItem[]) => void;
  onSave: () => void | Promise<void>;
  saving: boolean;
  /** AI 助手的預設需求描述：提案描述＋活動資料，PM 可再改。 */
  aiContext: string;
  /** system-dev：開發語義與開發拆項助手；其餘沿用市場活動語義。 */
  moduleId?: string;
}

const emptyItem = (): PitchingQuoteItem => ({
  name: '',
  description: '',
  quantity: 1,
  unit: '',
  unit_price: 0,
  source: 'manual',
});

/** AI 回傳的報價項目只有總價，這裡換算成 1 項 × 單價，保留分類與描述。 */
function fromAiItem(item: EventQuoteItem, isDev = false): PitchingQuoteItem {
  const price = Number(item.price);
  return {
    name: (item.name || '').trim() || '未命名項目',
    description: item.description || '',
    ...(item.category?.trim() ? { category: item.category.trim() } : {}),
    quantity: 1,
    unit: isDev ? '人天 / 項' : '項',
    unit_price: Number.isFinite(price) && price > 0 ? price : 0,
    source: 'ai_assistant',
  };
}

/**
 * Pitching 詳情 → 提案項目。
 *
 * 項目在 Pitching 端維持結構化（數量／單位／建議單價），開報價單時才折算成
 * 報價單的單行總價；報價單型別與版面完全不動。
 */
export function PitchingQuoteItemsTab({ items, onChange, onSave, saving, aiContext, moduleId = 'quotation' }: Props) {
  const [aiOpen, setAiOpen] = useState(false);
  const total = useMemo(() => quoteItemsTotal(items), [items]);
  const isDev = moduleId === 'system-dev';

  const update = (index: number, patch: Partial<PitchingQuoteItem>) => {
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };
  const remove = (index: number) => {
    onChange(items.filter((_, i) => i !== index));
  };
  const moveUp = (index: number) => {
    if (!index) return;
    const next = [...items];
    [next[index - 1], next[index]] = [next[index], next[index - 1]];
    onChange(next);
  };

  const importAi = (result: { overview: string; items: EventQuoteItem[] }) => {
    const generated = result.items.map((item) => fromAiItem(item, isDev)).filter((item) => item.name !== '未命名項目');
    if (!generated.length) {
      setAiOpen(false);
      return;
    }
    onChange([...items, ...generated]);
    setAiOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[rgba(13,26,45,0.08)] bg-white px-5 py-3.5 shadow-card">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-foreground">提案項目明細</p>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            {items.length} 項 · 合計 <span className="font-medium text-foreground">{fmt(total)}</span>
            <span className="ml-2">開報價單時折算成報價單項目（總價 = 數量 × 建議單價）</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 text-[12px]"
            onClick={() => setAiOpen(true)}
          >
            <Sparkles size={13} /> AI 助手
          </Button>
          <Button
            size="sm"
            className="h-8 gap-1.5 bg-teal-600 text-[12px] text-white hover:bg-teal-700"
            disabled={saving}
            onClick={() => void onSave()}
          >
            {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
            儲存項目
          </Button>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="rounded-md border border-dashed border-[rgba(13,26,45,0.14)] bg-white px-5 py-10 text-center">
          <p className="text-[13px] text-muted-foreground">還沒有提案項目。</p>
          <p className="mt-1 text-[12px] text-muted-foreground">
            {isDev
              ? '用 AI 開發拆項助手依開發需求拆解模組與功能，或手動新增項目後填人天與建議單價。'
              : '用 AI 助手依活動需求生成，或手動新增項目後填數量與建議單價。'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item, index) => {
            const subtotal = quoteItemSubtotal(item);
            return (
              <div
                key={index}
                className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-4 shadow-card"
              >
                <div className="flex flex-wrap items-start gap-2">
                  <Input
                    className="h-8 w-40 text-[13px]"
                    placeholder={isDev ? '分類（例：後台模組）' : '分類（例：場地佈置）'}
                    value={item.category ?? ''}
                    onChange={(e) => update(index, { category: e.target.value })}
                  />
                  <Input
                    className="h-8 min-w-0 flex-1 text-[13px]"
                    placeholder={isDev ? '項目名稱（例：會員管理模組）' : '項目名稱（例：Backdrop）'}
                    value={item.name}
                    onChange={(e) => update(index, { name: e.target.value })}
                  />
                  {item.source === 'ai_assistant' ? (
                    <span className="inline-flex h-8 shrink-0 items-center rounded border border-teal-200 bg-teal-50 px-2 text-[10.5px] font-medium text-teal-700">
                      AI 生成
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => moveUp(index)}
                    className="p-2 text-slate-400 hover:text-[#0d1a2d]"
                    title="上移"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(index)}
                    className="p-2 text-slate-400 hover:text-destructive"
                    title="刪除"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <Textarea
                  className="mt-2 text-[13px]"
                  rows={2}
                  placeholder={
                    isDev
                      ? '規格說明（欄位、流程、權限、驗收條件…）'
                      : '項目描述（材質、尺寸、安裝拆卸…）'
                  }
                  value={item.description ?? ''}
                  onChange={(e) => update(index, { description: e.target.value })}
                />

                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                    數量
                    <Input
                      type="number"
                      min={0}
                      className="h-8 w-24 text-[13px]"
                      value={item.quantity === 0 ? '' : item.quantity}
                      onChange={(e) => update(index, { quantity: Number(e.target.value) || 0 })}
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                    單位
                    <Input
                      className="h-8 w-20 text-[13px]"
                      placeholder={isDev ? '人天 / 項' : '個 / 隻'}
                      value={item.unit ?? ''}
                      onChange={(e) => update(index, { unit: e.target.value })}
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                    建議單價 HK$
                    <Input
                      type="number"
                      min={0}
                      className="h-8 w-32 text-[13px]"
                      value={item.unit_price === 0 ? '' : item.unit_price}
                      onChange={(e) => update(index, { unit_price: Number(e.target.value) || 0 })}
                    />
                  </label>
                  <span className="ml-auto text-[12.5px] text-muted-foreground">
                    小計 <span className="font-medium text-foreground">{fmt(subtotal)}</span>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Button
        type="button"
        variant="outline"
        className="gap-1.5"
        onClick={() => onChange([...items, emptyItem()])}
      >
        <Plus size={14} /> 新增項目
      </Button>

      {isDev ? (
        <DevQuoteAIPanel
          open={aiOpen}
          onClose={() => setAiOpen(false)}
          prices={[]}
          defaultPrompt={aiContext}
          importLabel="加入提案項目"
          onImport={importAi}
        />
      ) : (
        <EventAIPanel
          open={aiOpen}
          onClose={() => setAiOpen(false)}
          prices={[]}
          defaultPrompt={aiContext}
          importLabel="加入提案項目"
          onImport={importAi}
        />
      )}
    </div>
  );
}
