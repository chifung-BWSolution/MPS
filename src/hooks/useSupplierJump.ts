import { useEffect, useState } from 'react';
import { parseSupplierJumpContext, type SupplierJumpContext } from '@/lib/supplierJump';

/**
 * 讀取目前網址的供應商跳轉上下文（來源頁、要定位的名稱、返回路徑）。
 * 監聽 hashchange，讓供應商管理 ↔ 供應商類型之間切換時提示列與定位同步更新。
 */
export function useSupplierJumpContext(): SupplierJumpContext | null {
  const [context, setContext] = useState<SupplierJumpContext | null>(() => parseSupplierJumpContext());

  useEffect(() => {
    const sync = () => setContext(parseSupplierJumpContext());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  return context;
}
