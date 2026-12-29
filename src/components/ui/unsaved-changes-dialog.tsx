import { useEffect } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function UnsavedChangesDialog({
  open,
  onStay,
  onDiscard,
}: {
  open: boolean;
  onStay: () => void;
  onDiscard: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onStay();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onStay]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[220] grid place-items-center p-4" role="presentation">
      <div
        className="absolute inset-0 bg-slate-950/55 backdrop-blur-[2px]"
        onClick={onStay}
        aria-hidden="true"
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="unsaved-changes-title"
        aria-describedby="unsaved-changes-description"
        className="relative w-full max-w-[440px] rounded-[18px] border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="mb-3.5 grid h-[42px] w-[42px] place-items-center rounded-xl bg-amber-50 text-amber-600">
          <TriangleAlert size={21} strokeWidth={2} aria-hidden="true" />
        </div>
        <h2 id="unsaved-changes-title" className="m-0 text-[18px] font-bold tracking-[-0.01em] text-[#0d1a2d]">
          有未儲存的變更
        </h2>
        <p id="unsaved-changes-description" className="mt-2 text-[13.5px] leading-[1.68] text-slate-600">
          這張報價單有尚未儲存的修改。離開後，未儲存的內容會遺失。
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
            onClick={onDiscard}
          >
            放棄變更並離開
          </Button>
          <Button type="button" autoFocus onClick={onStay}>
            留在本頁
          </Button>
        </div>
      </div>
    </div>
  );
}
