import { useRef, useState, type ChangeEvent } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { invokeContentFunction } from '@/lib/contentApi';
import { webQuoteFromImport, type WebQuoteImportDraft } from '@/lib/webQuoteTemplates';
import type { WebQuote } from '@/types/webQuote';

const MAX_IMPORT_BYTES = 15 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);
const BUCKET = 'quote-imports';

function extensionFor(file: File): string {
  if (file.type === 'image/png') return 'png';
  if (file.type === 'image/webp') return 'webp';
  if (file.type === 'image/jpeg' || file.type === 'image/jpg') return 'jpg';
  return 'pdf';
}

interface Props {
  existingNos: readonly string[];
  onImported: (quote: WebQuote) => Promise<void> | void;
  disabled?: boolean;
}

/** 上傳舊開發報價 PDF／圖片 → AI 讀取 → 建新草稿並開啟編輯器 */
export function WebImportButton({ existingNos, onImported, disabled = false }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (!ALLOWED_TYPES.has(file.type)) {
      toast.error('只支援 PDF、JPG、PNG、WEBP');
      return;
    }
    if (file.size > MAX_IMPORT_BYTES) {
      toast.error('檔案超過 15MB，請先壓縮或分頁後再匯入');
      return;
    }

    setBusy(true);
    const path = `imports/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${extensionFor(file)}`;
    try {
      const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, file, {
        contentType: file.type === 'image/jpg' ? 'image/jpeg' : file.type,
        upsert: false,
      });
      if (uploadError) throw new Error(`上傳失敗：${uploadError.message}`);

      const data = await invokeContentFunction<WebQuoteImportDraft>('quote-studio', {
        action: 'web_import_file',
        storage_path: path,
      });
      await onImported(webQuoteFromImport(data, { fileName: file.name, existingNos }));
    } catch (importError) {
      toast.error(
        importError instanceof Error ? importError.message : '導入失敗，請再試一次',
      );
    } finally {
      void supabase.storage.from(BUCKET).remove([path]);
      setBusy(false);
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleFile}
      />
      <Button
        variant="outline"
        size="sm"
        className="h-8 gap-1.5 px-3 text-[12px]"
        disabled={busy || disabled}
        onClick={() => inputRef.current?.click()}
      >
        {busy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
        {busy ? 'AI 讀取中…' : '導入過往報價單'}
      </Button>
    </>
  );
}
