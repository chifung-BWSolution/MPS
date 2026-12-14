/**
 * 共用「貼上新熱點」彈窗（設計書 §5.6、執行清單 UX-03）
 *
 * 今日待辦與內容熱點共用同一套介面：
 *   - 必填：熱點標題（大輸入框＋靈感範例）
 *   - 選填：參考連結、一句補充重點（可收合）
 *   - 雙明確按鈕：`先存進熱點庫`（只進熱點，不產稿）／`立即幫我寫稿 ✨`（create_event）
 *
 * 「立即幫我寫稿」不能直接點。滑過才展開主站，點哪一站就只用那個站的風格寫稿。
 */

import { useEffect, useState } from 'react';
import { Info, Lightbulb, Loader2, Sparkles, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { contentErrorMessage, ContentApiError } from '@/lib/contentApi.ts';
import { cn } from '@/lib/utils';
import { GenerateSiteStyleMenu, usePrimaryGenerationSites } from './GenerateSiteStyleMenu';
import { RequiredMark } from '@/components/ui/required-mark';

export interface QuickPasteHotspotInput {
  title: string;
  url?: string;
  summary?: string;
}

export interface QuickPasteHotspotDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 先存進熱點庫（content-social:import_events），不立刻產稿 */
  onSaveToLibrary: (input: QuickPasteHotspotInput) => Promise<void>;
  /**
   * 舊版單站產稿（content-social:create_event + site_id）。
   * 有提供 `onGenerateWithSites` 時不會使用。
   */
  onGenerate?: (
    input: QuickPasteHotspotInput,
    siteId: string,
  ) => Promise<{ postId: string | null }>;
  /** V2 多主站產稿（content-social:create_event + site_ids） */
  onGenerateWithSites?: (
    input: QuickPasteHotspotInput,
    siteIds: string[],
  ) => Promise<{ postId: string | null }>;
  /** 產稿後直達審核室；不傳就只顯示成功提示 */
  onOpenStudio?: (postId: string) => void;
  /** 前往賬號分組（沒有可用帳號時的引導） */
  onOpenAccounts?: () => void;
  /** 外部忙碌狀態（例如 hook 的 acting） */
  busy?: boolean;
  /** 觸發按鈕的文案，兩個入口都寫「貼上新熱點」 */
  title?: string;
}

const TITLE_EXAMPLES = [
  '秋冬轉季敏感肌點樣換潔面？3 個最易踩中嘅洗臉誤區',
  '2026 必備 5 款秋冬保濕精華實測比較',
  '香港女生最常忽略的防曬步驟',
];

/** 舊版：滑過展開的單站選單（只有未提供多選 callback 的呼叫端才會用到）。 */
function SingleSiteGenerateMenu({
  sites,
  busy,
  disabled,
  onSelect,
}: {
  sites: { id: string; label: string }[];
  busy: boolean;
  disabled: boolean;
  onSelect: (siteId: string) => void;
}) {
  return (
    <GenerateSiteStyleMenu
      label="立即幫我寫稿"
      sites={sites}
      busy={busy}
      disabled={disabled}
      icon={<Wand2 size={13} />}
      className="bg-teal-600 text-white hover:bg-teal-700"
      onSelect={onSelect}
    />
  );
}

export function QuickPasteHotspotDialog({
  open,
  onOpenChange,
  onSaveToLibrary,
  onGenerate,
  onGenerateWithSites,
  onOpenStudio,
  onOpenAccounts,
  busy = false,
  title = '貼上新熱點',
}: QuickPasteHotspotDialogProps) {
  const [titleValue, setTitleValue] = useState('');
  const [url, setUrl] = useState('');
  const [summary, setSummary] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [pending, setPending] = useState<'save' | 'generate' | null>(null);
  const [example, setExample] = useState(TITLE_EXAMPLES[0]);

  useEffect(() => {
    if (!open) return;
    setTitleValue('');
    setUrl('');
    setSummary('');
    setMoreOpen(false);
    setPending(null);
    setExample(TITLE_EXAMPLES[Math.floor(Math.random() * TITLE_EXAMPLES.length)]);
  }, [open]);

  const handleNoAccounts = (thrown: unknown) => {
    if (thrown instanceof ContentApiError && thrown.code === 'no_accounts') {
      toast.error('還沒有可產稿的賬號分組', {
        description: '先到「賬號分組」建立組與社媒賬號，再回來貼熱點。',
        action: onOpenAccounts
          ? { label: '去賬號分組', onClick: onOpenAccounts }
          : undefined,
      });
      return true;
    }
    return false;
  };

  const buildInput = (): QuickPasteHotspotInput | null => {
    const cleanTitle = titleValue.trim();
    if (cleanTitle.length < 2) {
      toast.error('請至少填 2 個字的熱點標題');
      return null;
    }
    return {
      title: cleanTitle,
      ...(url.trim() ? { url: url.trim() } : {}),
      ...(summary.trim() ? { summary: summary.trim() } : {}),
    };
  };

  const handleSave = async () => {
    const input = buildInput();
    if (!input) return;
    setPending('save');
    try {
      await onSaveToLibrary(input);
      toast.success('已存進熱點庫', {
        description: '還沒產稿。想寫的時候到「內容熱點」，滑過「幫我寫稿」再選主站。',
      });
      onOpenChange(false);
    } catch (thrown) {
      if (!handleNoAccounts(thrown)) {
        toast.error(contentErrorMessage(thrown) || '存進熱點庫失敗');
      }
    } finally {
      setPending(null);
    }
  };

  const finishGenerate = async (siteIds: string[]) => {
    if (siteIds.length === 0) {
      toast.error('請至少選一個主站');
      return;
    }
    const input = buildInput();
    if (!input) return;
    setPending('generate');
    try {
      const generate = onGenerateWithSites
        ? () => onGenerateWithSites(input, siteIds)
        : onGenerate
          ? () => onGenerate(input, siteIds[0])
          : null;
      if (!generate) {
        toast.error('尚未設定產稿入口，請重新整理後再試');
        return;
      }
      const { postId } = await generate();
      toast.success('已開始寫稿', {
        description: postId
          ? '稿件已產出，直接進審核工作室看內容。'
          : '正在生成，完成後會出現在「今日待辦 · 待審核」。',
        action:
          postId && onOpenStudio
            ? { label: '立即去審核 →', onClick: () => onOpenStudio(postId) }
            : undefined,
      });
      onOpenChange(false);
      if (postId && onOpenStudio) onOpenStudio(postId);
    } catch (thrown) {
      if (!handleNoAccounts(thrown)) {
        toast.error(contentErrorMessage(thrown) || '寫稿失敗，請再試一次');
      }
    } finally {
      setPending(null);
    }
  };

  const working = busy || pending !== null;

  return (
    <Dialog open={open} onOpenChange={(next) => (!working ? onOpenChange(next) : undefined)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[16px]">
            <Sparkles size={16} className="text-teal-600" />
            {title}
          </DialogTitle>
          <DialogDescription className="text-[12.5px] leading-relaxed">
            貼上一個標題就能開始。系統會為所選主站寫好官網主文，並依分組標籤同步產生社媒導流。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div>
            <label htmlFor="quick-paste-title" className="text-[12px] font-semibold text-slate-600">
              熱點標題 <RequiredMark />
            </label>
            <Textarea
              id="quick-paste-title"
              value={titleValue}
              onChange={(event) => setTitleValue(event.target.value)}
              placeholder={`例如：${example}`}
              className="mt-1 min-h-[76px] resize-y bg-white text-[13.5px] leading-relaxed"
              disabled={working}
              autoFocus
            />
            <p className="mt-1 flex items-start gap-1 text-[11px] leading-relaxed text-muted-foreground">
              <Lightbulb size={11} className="mt-[2px] shrink-0 text-amber-500" />
              越具體越好：寫清楚「對象＋情境＋想知道的事」，寫出來的稿會更貼題。
            </p>
          </div>

          {!moreOpen ? (
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              className="text-[11.5px] font-semibold text-teal-700 hover:text-teal-800 hover:underline"
            >
              ＋ 加參考連結或補充重點（選填）
            </button>
          ) : (
            <div className="space-y-2.5 rounded-md border border-[rgba(13,26,45,0.08)] bg-slate-50/60 p-2.5">
              <div>
                <label htmlFor="quick-paste-url" className="text-[11.5px] font-semibold text-slate-600">
                  參考連結（選填）
                </label>
                <Input
                  id="quick-paste-url"
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  placeholder="https://…"
                  className="mt-1 h-8 bg-white text-[12.5px]"
                  disabled={working}
                />
              </div>
              <div>
                <label htmlFor="quick-paste-summary" className="text-[11.5px] font-semibold text-slate-600">
                  一句補充重點（選填）
                </label>
                <Textarea
                  id="quick-paste-summary"
                  value={summary}
                  onChange={(event) => setSummary(event.target.value)}
                  placeholder="例如：想主打敏感肌、要提到三款潔面產品"
                  className="mt-1 min-h-[56px] resize-y bg-white text-[12.5px] leading-relaxed"
                  disabled={working}
                />
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="text-[11px] text-slate-500 hover:text-slate-700"
              >
                收起選填欄位
              </button>
            </div>
          )}

        </div>

        <DialogFooter className={cn('gap-2 sm:justify-between')}>
          <p className="hidden items-center gap-1 text-[10.5px] text-muted-foreground sm:flex">
            <Info size={10} />
            存進熱點庫不會立即花費 AI 額度
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleSave()}
              disabled={working}
              className="gap-1.5"
            >
              {pending === 'save' ? <Loader2 size={13} className="animate-spin" /> : null}
              先存進熱點庫
            </Button>
            <LegacySingleSiteMenu
              busy={pending === 'generate'}
              disabled={working || titleValue.trim().length < 2}
              onSelect={(siteId) => void finishGenerate([siteId])}
            />
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 舊版單站選單：把 hook 收在子元件，只有真的需要時才查站點。 */
function LegacySingleSiteMenu({
  busy,
  disabled,
  onSelect,
}: {
  busy: boolean;
  disabled: boolean;
  onSelect: (siteId: string) => void;
}) {
  const generationSites = usePrimaryGenerationSites();
  return (
    <SingleSiteGenerateMenu
      sites={generationSites}
      busy={busy}
      disabled={disabled}
      onSelect={onSelect}
    />
  );
}
