import { DatabaseZap } from 'lucide-react';
import { QUOTE_SCHEMA_MISSING_MESSAGE } from '@/lib/quoteToolErrors';

/** 資料表未建立時的降級畫面（不白屏、不報錯） */
export function QuoteMissingSchema({ message }: { message?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-[rgba(13,26,45,0.16)] bg-white px-6 py-16 text-center">
      <DatabaseZap className="h-8 w-8 text-slate-400" />
      <p className="text-sm font-semibold text-[#0d1a2d]">功能尚未啟用</p>
      <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
        {message || QUOTE_SCHEMA_MISSING_MESSAGE}
      </p>
    </div>
  );
}
