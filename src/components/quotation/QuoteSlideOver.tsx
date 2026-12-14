import { useEffect, type ReactNode } from 'react';
import { Maximize2, X } from 'lucide-react';

/**
 * 右側 Slide-over 容器。
 *
 * 用於 Pitching 詳情頁開報價單：保留左側 Pitching 內容作對照，
 * 右上角可切到完整報價頁。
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
  title: string;
  subtitle?: string;
  /** 全螢幕展開目標（完整報價頁 hash）。 */
  expandHref?: string;
  /** wide：報價編輯器；narrow：AI 填表等窄面板。 */
  size?: 'wide' | 'narrow';
  onClose: () => void;
  children: ReactNode;
}) {
  const widthClass = size === 'narrow' ? 'w-[min(480px,94vw)]' : 'w-[min(1100px,max(520px,55vw))]';
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <>
      <div
        className={`fixed inset-0 z-[60] bg-black/30 transition-opacity duration-200 ${
          open ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        aria-hidden={!open}
        className={`fixed right-0 top-0 bottom-0 z-[61] flex ${widthClass} flex-col border-l border-[rgba(13,26,45,0.1)] bg-[#f7f7f5] shadow-2xl transition-transform duration-300 ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="flex shrink-0 items-center gap-3 border-b border-[rgba(13,26,45,0.08)] bg-white px-5 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-semibold text-[#0d1a2d]">{title}</p>
            {subtitle ? (
              <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">{subtitle}</p>
            ) : null}
          </div>
          {expandHref ? (
            <a
              href={expandHref}
              className="inline-flex items-center gap-1 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#0d1a2d] no-underline transition-colors hover:border-teal-300 hover:text-teal-700"
              title="在完整報價頁開啟"
            >
              <Maximize2 size={13} /> 全螢幕
            </a>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label="關閉"
          >
            <X size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
      </aside>
    </>
  );
}
