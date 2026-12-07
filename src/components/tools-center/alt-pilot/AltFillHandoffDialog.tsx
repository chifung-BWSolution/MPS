import { CheckCircle2, Copy, ExternalLink, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { copyTextToClipboard } from '@/lib/altCsv.ts';
import { buildAltHandoffTsv, type AltFillHandoffItem } from '@/lib/altFillTargets.ts';
import { ALT_PLATFORM_LABELS } from '@/lib/altTypes.ts';

export interface AltFillHandoffDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: AltFillHandoffItem[];
  canFillFramer?: boolean;
  onFillFramer?: (suggestionIds: string[]) => void;
}

function platformLabel(item: AltFillHandoffItem): string {
  return ALT_PLATFORM_LABELS[item.target.platform] || item.target.platform;
}

async function copyText(text: string, successMessage: string): Promise<void> {
  const copied = await copyTextToClipboard(text);
  if (copied) toast.success(successMessage);
  else toast.warning('剪貼簿被瀏覽器拒絕，請手動選取 ALT 複製。');
}

export function AltFillHandoffDialog({
  open,
  onOpenChange,
  items,
  canFillFramer = false,
  onFillFramer,
}: AltFillHandoffDialogProps) {
  const openable = items.filter((item) => Boolean(item.target.url));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[760px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[16px]">
            <CheckCircle2 size={17} className="text-[#0D9488]" />
            已批准，前往平台填寫
          </DialogTitle>
          <DialogDescription className="text-[12px] leading-relaxed">
            批准已完成；先按「複製」取得 ALT，再按「開啟」到平台後台貼上。
            這裡不會自動寫入平台。
          </DialogDescription>
        </DialogHeader>

        <div className="mt-3 max-h-[52vh] space-y-2 overflow-y-auto pr-1">
          {items.map((item) => {
            const isDecorative = !item.alt;
            return (
              <div
                key={item.id}
                className="rounded-lg border border-border bg-[#f8fafc] px-3 py-2.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-[#0d1a2d]" title={item.filename}>
                    {item.filename || '未命名圖片'}
                  </span>
                  <span className="rounded-full border border-border bg-white px-2 py-0.5 text-[10px] text-muted-foreground">
                    {platformLabel(item)}
                  </span>
                  <span
                    className={
                      item.target.exact
                        ? 'rounded-full border border-teal-200 bg-[#f0fdfa] px-2 py-0.5 text-[10px] text-teal-800'
                        : 'rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] text-amber-800'
                    }
                  >
                    {item.target.exact ? '已定位具體資源' : '未定位具體資源'}
                  </span>
                </div>

                <p className="mt-1 break-words text-[12px] leading-relaxed text-[#0d1a2d]">
                  {isDecorative ? '（裝飾圖，ALT 留空 alt=""）' : item.alt}
                </p>
                <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                  {item.target.label}：{item.target.reason}
                </p>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {item.target.url ? (
                    <Button
                      asChild
                      size="sm"
                      className="h-7 gap-1 bg-[#0D9488] px-2.5 text-[11px] text-white hover:bg-[#0b8076]"
                    >
                      <a href={item.target.url} target="_blank" rel="noreferrer">
                        <ExternalLink size={11} />
                        開啟 {item.target.label}
                      </a>
                    </Button>
                  ) : (
                    <span className="text-[10px] text-rose-600">沒有可開啟的頁面</span>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1 bg-white px-2.5 text-[11px]"
                    onClick={() => void copyText(item.alt, '已複製 ALT')}
                  >
                    <Copy size={11} />
                    複製
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <p className="text-[10px] text-muted-foreground">
            共 {items.length} 張；可開啟 {openable.length} 張。
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {canFillFramer && onFillFramer ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 border-teal-200 bg-[#f0fdfa] text-[11px] text-teal-800 hover:bg-teal-50"
                onClick={() => onFillFramer(items.map((item) => item.id))}
                disabled={items.length === 0}
                title="寫入 Framer 專案，但不 Publish；完成後請在 Framer 手動發佈"
              >
                <ShieldCheck size={12} />
                填入 Framer（不發佈）
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 bg-white text-[11px]"
              onClick={() => void copyText(buildAltHandoffTsv(items), '已複製全部（檔名 + ALT）')}
            >
              <Copy size={12} />
              複製全部（TSV）
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-8 bg-[#0D9488] px-3 text-[11px] text-white hover:bg-[#0b8076]"
              onClick={() => onOpenChange(false)}
            >
              完成
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
