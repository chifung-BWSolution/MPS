import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Eye } from 'lucide-react';

/**
 * 報價抽屜的雙欄外殼：左側可按三角形展開 A4 預覽，右側保留原本編輯器。
 * 只用於從專案詳情開啟的 compact 抽屜；完整工具頁維持原本左右並排。
 */
export function SplitDrawerPreview({
  onClose,
  preview,
  previewCode,
  previewLoading = false,
  ariaLabel,
  children,
}: {
  onClose: () => void;
  preview: ReactNode;
  previewCode?: string | null;
  previewLoading?: boolean;
  ariaLabel: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (event.defaultPrevented || document.querySelector('[role="alertdialog"]')) return;
      if (open) setOpen(false);
      else onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex justify-end bg-[#0d1a2d]/35"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        className={`relative inset-y-0 flex h-full flex-col bg-[#f7f7f5] shadow-2xl transition-[width] duration-500 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          open ? 'w-[min(1740px,100vw)]' : 'w-full max-w-[min(880px,92vw)]'
        }`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-label={open ? '收起單據預覽' : '展開單據預覽'}
          aria-expanded={open}
          title={open ? '收起單據預覽' : '展開單據預覽'}
          className="group absolute inset-y-0 left-0 z-30 flex w-5 items-center justify-center bg-transparent text-[#26364a]"
        >
          <svg
            className={`block transition-transform duration-300 group-active:scale-90 ${open ? 'rotate-180' : ''}`}
            width="9"
            height="11"
            viewBox="0 0 12 14"
            aria-hidden="true"
          >
            <path d="M10 1.5 2 7l8 5.5z" fill="currentColor" />
          </svg>
        </button>

        <div className="flex h-full min-h-0 w-full">
          <section
            aria-label="單據預覽面板"
            aria-hidden={!open}
            className={`relative h-full shrink-0 overflow-hidden bg-[#ececea] transition-[width,border-color] duration-500 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
              open ? 'w-[860px] border-r border-[rgba(13,26,45,0.08)]' : 'w-0 border-r border-transparent'
            }`}
          >
            <div className={`flex h-full w-[860px] flex-col transition-[transform,opacity] duration-500 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
              open ? 'translate-x-0 opacity-100' : 'pointer-events-none -translate-x-6 opacity-0'
            }`}>
              <div className="flex h-[54px] shrink-0 items-center justify-between gap-3 border-b border-[rgba(13,26,45,0.08)] bg-[#ececea] pl-5 pr-4">
                <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#0d1a2d]">
                  <Eye size={15} className="text-teal-700" />
                  單據預覽
                </span>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    即時同步
                  </span>
                  {previewCode ? (
                    <span className="rounded border border-[rgba(13,26,45,0.1)] bg-slate-50 px-1.5 py-0.5 font-mono text-[10.5px] text-slate-500">
                      {previewCode}
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="scrollbar-hide min-h-0 flex-1 overflow-auto bg-[#ececea] py-5 pl-5 pr-4">
                {previewLoading ? (
                  <p className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-3 py-2 text-[12px] text-slate-500">
                    正在準備預覽…
                  </p>
                ) : (
                  <div className="quote-preview-clean mx-auto" style={{ width: 794 }}>
                    {preview}
                  </div>
                )}
              </div>
            </div>
          </section>

          <section className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className={`scrollbar-hide min-h-0 flex-1 overflow-y-auto py-4 pl-5 pr-4 transition-colors duration-500 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
              open ? 'bg-[#ececea]' : 'bg-[#fbfbfa]'
            }`}>
              <div className="space-y-4">{children}</div>
            </div>
          </section>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
