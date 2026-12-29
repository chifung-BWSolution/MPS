import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  INQUIRY_FORM_COPY_PARTS,
  inquiryFormCopyHasPart,
  type InquiryFormCopyParts,
} from '@/lib/inquiryFormCopy';

export function FormCopyDialog({
  open,
  formName,
  parts,
  onPartsChange,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  formName: string;
  parts: InquiryFormCopyParts;
  onPartsChange: (parts: InquiryFormCopyParts) => void;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  const canConfirm = inquiryFormCopyHasPart(parts);
  const allChecked = INQUIRY_FORM_COPY_PARTS.every((part) => parts[part.id]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>複製表格</DialogTitle>
          <DialogDescription>
            從「{formName.trim() || '未命名表格'}」揀要複製的內容。確認後會開一份新表，你可以再改，儲存後才會生效。
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="flex min-h-11 items-center gap-2 text-[14px] font-medium text-slate-900">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={allChecked}
              onChange={(event) => {
                const checked = event.target.checked;
                onPartsChange({
                  fields: checked,
                  settings: checked,
                  notifications: checked,
                  asana: checked,
                  links: checked,
                });
              }}
            />
            全部
          </label>
          <ul className="space-y-2">
            {INQUIRY_FORM_COPY_PARTS.map((part) => (
              <li key={part.id}>
                <label className="flex min-h-11 items-start gap-2 rounded-md border border-slate-200 px-3 py-2 text-[14px] text-slate-900">
                  <input
                    type="checkbox"
                    className="mt-1 h-4 w-4"
                    checked={parts[part.id]}
                    onChange={(event) => onPartsChange({ ...parts, [part.id]: event.target.checked })}
                  />
                  <span>
                    <span className="font-medium">{part.label}</span>
                    <span className="mt-0.5 block text-[13px] text-slate-600">{part.hint}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {!canConfirm && <p className="text-[13px] text-amber-800">最少揀一項先可以複製。</p>}
        </div>
        <DialogFooter>
          <button
            type="button"
            className="inline-flex min-h-11 items-center rounded-md border border-slate-300 bg-white px-4 text-[14px] font-medium text-slate-900 hover:bg-slate-50"
            onClick={() => onOpenChange(false)}
          >
            取消
          </button>
          <button
            type="button"
            className="inline-flex min-h-11 items-center rounded-md bg-slate-900 px-4 text-[14px] font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            disabled={!canConfirm}
            onClick={onConfirm}
          >
            確認複製
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
