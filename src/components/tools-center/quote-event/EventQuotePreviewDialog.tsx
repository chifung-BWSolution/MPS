import { useEffect, useState, type RefObject } from 'react';
import { Download, Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { buildQuotePdf, waitForPreviewImages } from '@/lib/eventQuotePdf';
import type { EventQuote } from '@/types/eventQuote';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  previewRef: RefObject<HTMLDivElement>;
  quote: EventQuote;
  filename: string;
}

/** 全屏 A4 分頁預覽：預覽保留未填提示；下載的 PDF 會自動隱藏提示 */
export function EventQuotePreviewDialog({
  open,
  onOpenChange,
  previewRef,
  quote,
  filename,
}: Props) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let objectUrl = '';

    setBusy(true);
    setError('');
    setUrl('');
    void (async () => {
      try {
        const root = previewRef.current;
        if (!root) throw new Error('找不到報價預覽，請稍後再試');
        await waitForPreviewImages(root);
        const pdf = await buildQuotePdf(root, { hideMissingMarks: false });
        if (cancelled) return;
        objectUrl = String(pdf.output('bloburl'));
        setUrl(objectUrl);
      } catch (buildError) {
        if (!cancelled) {
          setError(buildError instanceof Error ? buildError.message : '生成預覽失敗');
        }
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [open, previewRef, quote]);

  const downloadPdf = async () => {
    if (!previewRef.current) return;
    setDownloading(true);
    try {
      const pdf = await buildQuotePdf(previewRef.current);
      pdf.save(filename);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'PDF 匯出失敗');
    }
    setDownloading(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-screen max-w-none h-screen max-h-screen rounded-none sm:rounded-none p-0">
        <DialogHeader className="border-b px-6 py-4">
          <div className="flex items-center justify-between gap-4 pr-8">
            <DialogTitle>報價單預覽 · {quote.title || '未命名報價'}</DialogTitle>
            <Button
              variant="outline"
              size="sm"
              disabled={!url || downloading}
              onClick={() => void downloadPdf()}
            >
              {downloading ? (
                <Loader2 className="w-4 h-4 mr-1 animate-spin" />
              ) : (
                <Download className="w-4 h-4 mr-1" />
              )}
              下載 PDF
            </Button>
          </div>
        </DialogHeader>
        <div className="h-[calc(100vh-150px)] w-full">
          {busy && (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-muted-foreground text-sm">
              <Loader2 className="w-6 h-6 animate-spin" />
              正在生成 A4 分頁預覽…
            </div>
          )}
          {!busy && error && (
            <div className="flex h-full items-center justify-center text-sm text-destructive">
              {error}
            </div>
          )}
          {!busy && !error && url && (
            <iframe src={`${url}#view=FitH`} title="A4 預覽" className="w-full h-full border-0" />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
