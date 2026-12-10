/**
 * 供應商頁的來源提示列：說明由哪一頁跳轉過來，並提供保留篩選的一鍵返回。
 * 只有網址帶 `from` 或 `returnTo` 時才顯示，一般瀏覽不會出現。
 */

import { ArrowLeft, Crosshair } from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { splitAppHashTarget, type SupplierJumpContext } from '@/lib/supplierJump';

export function SupplierJumpBanner({ jump }: { jump: SupplierJumpContext | null }) {
  if (!jump?.hasReturn) return null;

  const { module, subModule, query } = splitAppHashTarget(jump.returnTo);
  const target = jump.type ?? jump.name;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <AppLink
        module={module}
        subModule={subModule}
        query={query || undefined}
        aria-label={`返回${jump.returnLabel}`}
        title={`返回${jump.returnLabel}`}
        className="inline-flex items-center gap-1.5 rounded border border-[rgba(13,26,45,0.18)] bg-white px-2.5 py-1 text-[12px] font-medium text-[#0d1a2d]/80 no-underline transition-colors hover:border-[rgba(13,26,45,0.32)] hover:bg-[#f5f8fc] hover:text-[#0d1a2d]"
      >
        <ArrowLeft size={13} />
        返回
      </AppLink>
      <span className="text-[12px] text-muted-foreground">
        {jump.from === 'marketing'
          ? '與市場項目共用同一份供應商主檔；新增或修改後即時套用到支出與報價。'
          : `由「${jump.returnLabel}」前往；返回時會保留原本的搜尋、項目類型與篩選條件。`}
      </span>
      {target && (
        <span className="ml-auto inline-flex items-center gap-1 rounded-full border border-border bg-white px-2 py-0.5 text-[11px] text-muted-foreground">
          <Crosshair size={11} />
          定位：{target}
        </span>
      )}
    </div>
  );
}
