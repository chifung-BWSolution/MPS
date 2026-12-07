import { useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { invokeContentFunction } from '@/lib/contentApi';
import { cn } from '@/lib/utils';

export async function requestImagePromptRewrite(input: {
  markdown: string;
  slotId: string;
  title: string;
  direction: string;
  siteId?: string | null;
  postId?: string | null;
}): Promise<string> {
  const result = await invokeContentFunction<{ prompt?: string }>('content-social', {
    action: 'rewrite_image_prompt',
    markdown: input.markdown,
    slot_id: input.slotId,
    title: input.title,
    direction: input.direction,
    ...(input.siteId ? { site_id: input.siteId } : {}),
    ...(input.postId ? { post_id: input.postId } : {}),
  });
  const prompt = result.prompt?.trim();
  if (!prompt) throw new Error('沒有產生新的提示詞');
  return prompt;
}

/** 一鍵畫面風格膠囊（設計書 §四 模組 2-3） */
export const IMAGE_STYLE_CHIPS = [
  '產品特寫',
  '香港生活感',
  '乾淨明亮棚拍',
  '溫馨人物場景',
  '極簡質感',
] as const;

export interface ImagePromptRewriteFieldsProps {
  /** 白話方向（一句話） */
  direction: string;
  onDirection: (value: string) => void;
  /** 進階：重新產生繪圖指令 */
  onRewrite: () => void;
  rewriting: boolean;
  /** 進階：繪圖指令本體（Prompt） */
  prompt: string;
  onPrompt: (value: string) => void;
  imageBusy: boolean;
}

/**
 * 白話 AI 重畫表單：
 *   - 上方：一句話「想怎麼調整這張圖？」＋ 5 個風格膠囊，運營完全不必懂 Prompt；
 *   - 下方：預設折疊的「▸ 進階：檢視／手動編輯 AI 繪圖指令」，技術人員才需要打開。
 */
export function ImagePromptRewriteFields({
  direction,
  onDirection,
  onRewrite,
  rewriting,
  prompt,
  onPrompt,
  imageBusy,
}: ImagePromptRewriteFieldsProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const locked = rewriting || imageBusy;

  const toggleChip = (chip: string) => {
    if (locked) return;
    const parts = direction
      .split(/[、,，]/)
      .map((part) => part.trim())
      .filter(Boolean);
    const next = parts.includes(chip)
      ? parts.filter((part) => part !== chip)
      : [...parts, chip];
    onDirection(next.join('、'));
  };

  const activeChips = new Set(
    direction
      .split(/[、,，]/)
      .map((part) => part.trim())
      .filter(Boolean),
  );

  return (
    <div className="space-y-3">
      <div>
        <p className="text-[11.5px] font-semibold text-slate-600">選一個畫面感覺（可多選）</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {IMAGE_STYLE_CHIPS.map((chip) => {
            const active = activeChips.has(chip);
            return (
              <button
                key={chip}
                type="button"
                disabled={locked}
                onClick={() => toggleChip(chip)}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition-colors',
                  active
                    ? 'border-teal-500 bg-teal-50 text-teal-700'
                    : 'border-[rgba(13,26,45,0.12)] bg-white text-slate-600 hover:border-teal-300 hover:text-teal-700',
                  locked && 'cursor-not-allowed opacity-60',
                )}
              >
                {active ? '✓ ' : ''}
                {chip}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label htmlFor="image-direction" className="text-[11.5px] font-semibold text-slate-600">
          想怎麼調整這張圖？
        </label>
        <Textarea
          id="image-direction"
          value={direction}
          onChange={(event) => onDirection(event.target.value)}
          placeholder="例如：光線再亮一點、改成桌面上擺放兩瓶精華"
          className="mt-1 min-h-[64px] resize-y bg-white text-[12.5px] leading-relaxed"
          disabled={locked}
        />
        <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">
          用中文寫畫面就好，系統會自動把它變成繪圖指令；不用自己寫 Prompt。
        </p>
      </div>

      <div className="rounded-md border border-[rgba(13,26,45,0.08)] bg-slate-50/60">
        <button
          type="button"
          onClick={() => setAdvancedOpen((current) => !current)}
          className="flex w-full items-center gap-1 px-2.5 py-1.5 text-left text-[11px] font-semibold text-slate-500 hover:text-slate-700"
        >
          {advancedOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          進階：檢視／手動編輯 AI 繪圖指令
        </button>
        {advancedOpen && (
          <div className="space-y-2 border-t border-[rgba(13,26,45,0.06)] p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-[10.5px] text-slate-500">
                這是一段給繪圖模型的技術指令；通常不需要改。
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1 px-2 text-[11px]"
                disabled={locked}
                onClick={onRewrite}
              >
                {rewriting ? <Loader2 size={11} className="animate-spin" /> : <Wand2 size={11} />}
                依上面的方向重新產生
              </Button>
            </div>
            <Textarea
              value={prompt}
              onChange={(event) => onPrompt(event.target.value)}
              placeholder={
                rewriting
                  ? 'AI 正在依這一段寫畫面指令…'
                  : '留空也可以：按「開始重畫」時系統會依上面的方向自動產生指令。'
              }
              className="min-h-[110px] bg-white font-mono text-[11.5px] leading-relaxed"
              disabled={locked}
            />
          </div>
        )}
      </div>
    </div>
  );
}
