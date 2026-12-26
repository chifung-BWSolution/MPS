import type { ReactNode } from 'react';
import { Maximize2 } from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from '@/components/ui/sheet';

/**
 * 右側 Slide-over 容器。
 *
 * 用 Radix Sheet（Portal 到 body），避免祖先 transform 令 fixed 定位失效：
 * 面板上下貼齊視窗、遮罩蓋住整頁，樣式與發佈助手／分組管理抽屜一致。
 */
export function QuoteSlideOver({
  open,
  title,
  subtitle,
  expandHref,
  size = 'wide',
  onClose,
  children,
}: {
  open: boolean;
  title: ReactNode;
  subtitle?: ReactNode;
  /** 全螢幕展開目標（完整報價頁 hash）。 */
  expandHref?: string;
  /** wide：報價編輯器；narrow：AI 填表等窄面板。 */
  size?: 'wide' | 'narrow';
  onClose: () => void;
  children: ReactNode;
}) {
  const maxWidth = size === 'narrow' ? 'sm:max-w-[480px]' : 'sm:max-w-[min(880px,92vw)]';

  return (
    <Sheet open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <SheetContent
        side="right"
        overlayClassName="bg-[#0d1a2d]/35"
        className={`flex w-full flex-col gap-0 overflow-hidden p-0 ${maxWidth}`}
      >
        <div className="shrink-0 border-b border-[rgba(13,26,45,0.08)] bg-white px-5 py-3.5 pr-14">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <SheetTitle className="truncate text-[15px] font-semibold text-[#0d1a2d]">
                {title}
              </SheetTitle>
              {subtitle ? (
                <SheetDescription className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
                  {subtitle}
                </SheetDescription>
              ) : null}
            </div>
            {expandHref ? (
              <a
                href={expandHref}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#0d1a2d] no-underline transition-colors hover:border-teal-300 hover:text-teal-700"
                title="在完整報價頁開啟"
              >
                <Maximize2 size={13} /> 全螢幕
              </a>
            ) : null}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto bg-[#f7f7f5] p-4">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
