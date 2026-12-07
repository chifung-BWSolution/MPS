/**
 * SEO 雷達 · 採納確認（PRD §6.3 / §8）
 *
 * 採納只寫入關鍵字庫。查無頁面、待核對與既有頁都不會排入自動寫稿。
 */

import { Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface AdoptDialogProps {
  open: boolean;
  count: number;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export function AdoptDialog({ open, count, busy, onClose, onConfirm }: AdoptDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-[16px]">採納到關鍵字庫</DialogTitle>
          <DialogDescription className="text-[13px]">
            只會影響你已勾選的 <strong>{count}</strong> 個詞；既有關鍵字不會被改寫。
          </DialogDescription>
        </DialogHeader>

        <p className="text-[13px] leading-relaxed text-muted-foreground">
          只會寫進關鍵字庫。查無頁面、待核對頁面，以及已確認的既有頁，都不會排入自動寫稿。
        </p>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button size="sm" onClick={() => onConfirm()} disabled={busy || count === 0}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
            確認採納 {count} 個
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
