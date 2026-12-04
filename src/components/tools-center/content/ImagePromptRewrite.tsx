import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { invokeContentFunction } from '@/lib/contentApi';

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

export function ImagePromptRewriteFields({
  direction,
  onDirection,
  onRewrite,
  rewriting,
  prompt,
  onPrompt,
  imageBusy,
}: {
  direction: string;
  onDirection: (value: string) => void;
  onRewrite: () => void;
  rewriting: boolean;
  prompt: string;
  onPrompt: (value: string) => void;
  imageBusy: boolean;
}) {
  const locked = rewriting || imageBusy;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Input
          value={direction}
          onChange={(event) => onDirection(event.target.value)}
          placeholder="提示詞改寫方向，例如：改成產品特寫"
          className="h-9 min-w-0 flex-1 bg-white text-[13px]"
          disabled={locked}
        />
        <Button type="button" variant="outline" className="shrink-0 whitespace-nowrap" disabled={locked} onClick={onRewrite}>
          {rewriting ? <Loader2 className="size-3.5 animate-spin" /> : null}
          重新生成 Prompt
        </Button>
      </div>
      <Textarea
        value={prompt}
        onChange={(event) => onPrompt(event.target.value)}
        placeholder={rewriting ? 'AI 正在依這一段寫畫面提示詞…' : '畫面提示詞'}
        className="min-h-[140px] bg-white text-[13px] leading-relaxed"
        disabled={locked}
      />
    </div>
  );
}
