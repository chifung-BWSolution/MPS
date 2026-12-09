/**
 * 支出頁 → 供應商主檔的快速入口。
 *
 * - `SupplierQuickLinks`：篩選列右側的「供應商管理」「供應商類型」按鈕。
 * - `FinanceSupplierLink`／`FinanceSupplierTypeLink`：表格欄位內的定位連結。
 *
 * 三者都會帶 `from` 與 `returnTo`，返回時回到原本的支出頁並保留篩選。
 * 點擊行為沿用 `appHrefClickProps`：一般點擊留在本頁，Ctrl/⌘ 或中鍵另開分頁。
 */

import type { ReactNode } from 'react';
import { Building2, Tags } from 'lucide-react';
import { applyLocationHash, appHrefClickProps, buildSameOriginHref } from '@/lib/appNavigation';
import { buildSupplierJumpHash, type SupplierJumpFrom } from '@/lib/supplierJump';
import { cn } from '@/lib/utils';

/** 主檔查無對應資料時顯示的佔位文字，不應做成連結。 */
const EMPTY_TYPE_LABELS = new Set(['未分類', '—']);
const EMPTY_SUPPLIER_LABELS = new Set(['未指定供應商', '—']);

const cellLinkClass =
  'text-left text-[13px] text-teal-700 underline decoration-teal-400/70 decoration-dotted underline-offset-2 transition-colors hover:text-teal-800 hover:decoration-teal-600 hover:decoration-solid';

const quickLinkClass =
  'inline-flex items-center gap-1.5 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2.5 py-2 text-[12px] font-medium text-[#0d1a2d]/75 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700';

function SupplierJumpAnchor({
  target,
  name,
  type,
  from,
  returnTo,
  className,
  title,
  ariaLabel,
  children,
}: {
  target: 'suppliers' | 'supplier-types';
  name?: string | null;
  type?: string | null;
  from: SupplierJumpFrom;
  returnTo: string;
  className?: string;
  title: string;
  ariaLabel?: string;
  children: ReactNode;
}) {
  const hash = buildSupplierJumpHash({ target, name, type, from, returnTo });
  const href = buildSameOriginHref(hash);
  return (
    <button
      type="button"
      {...appHrefClickProps(href, () => applyLocationHash(hash))}
      className={cn(className)}
      title={title}
      aria-label={ariaLabel ?? title}
    >
      {children}
    </button>
  );
}

export function FinanceSupplierTypeLink({
  label,
  from,
  returnTo,
}: {
  label: string | null | undefined;
  from: SupplierJumpFrom;
  returnTo: string;
}) {
  const value = label?.trim() ?? '';
  if (!value || EMPTY_TYPE_LABELS.has(value)) {
    return <span className="text-[13px] text-muted-foreground">{value || '—'}</span>;
  }
  return (
    <SupplierJumpAnchor
      target="supplier-types"
      type={value}
      from={from}
      returnTo={returnTo}
      className={cellLinkClass}
      title={`在供應商類型查看「${value}」（Ctrl/⌘ 或中鍵可另開分頁）`}
    >
      {value}
    </SupplierJumpAnchor>
  );
}

export function FinanceSupplierLink({
  label,
  typeLabel,
  from,
  returnTo,
}: {
  label: string | null | undefined;
  /** 一併帶到供應商頁，新增同類型供應商時可預選。 */
  typeLabel?: string | null;
  from: SupplierJumpFrom;
  returnTo: string;
}) {
  const value = label?.trim() ?? '';
  if (!value || EMPTY_SUPPLIER_LABELS.has(value)) {
    return <span className="text-[13px] text-muted-foreground">{value || '—'}</span>;
  }
  const type = typeLabel?.trim() ?? '';
  return (
    <SupplierJumpAnchor
      target="suppliers"
      name={value}
      type={!type || EMPTY_TYPE_LABELS.has(type) ? null : type}
      from={from}
      returnTo={returnTo}
      className={cellLinkClass}
      title={`在供應商管理查看「${value}」（Ctrl/⌘ 或中鍵可另開分頁）`}
    >
      {value}
    </SupplierJumpAnchor>
  );
}

export function SupplierQuickLinks({
  from,
  returnTo,
}: {
  from: SupplierJumpFrom;
  returnTo: string;
}) {
  return (
    <div className="ml-auto flex items-center gap-2 border-l border-[rgba(13,26,45,0.08)] pl-3">
      <span className="hidden text-[11px] font-medium text-muted-foreground lg:inline">供應商主檔</span>
      <SupplierJumpAnchor
        target="suppliers"
        from={from}
        returnTo={returnTo}
        className={quickLinkClass}
        title="開啟供應商管理，返回時保留目前的搜尋與篩選"
      >
        <Building2 size={13} />
        供應商管理
      </SupplierJumpAnchor>
      <SupplierJumpAnchor
        target="supplier-types"
        from={from}
        returnTo={returnTo}
        className={quickLinkClass}
        title="開啟供應商類型，返回時保留目前的搜尋與篩選"
      >
        <Tags size={13} />
        供應商類型
      </SupplierJumpAnchor>
    </div>
  );
}
