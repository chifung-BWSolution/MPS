import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { lazyNamed } from '@/lib/lazyNamed';
import { AnnualFeesPage } from '@/components/finance/AnnualFeesPage';
import { BadDebtsPage } from '@/components/finance/BadDebtsPage';
import { BvAllocationPage } from '@/components/finance/BvAllocationPage';
import { DueSoonExpensesPage } from '@/components/finance/DueSoonExpensesPage';
import { PayablesPage } from '@/components/finance/PayablesPage';
import { ReceivablesPage } from '@/components/finance/ReceivablesPage';
import { RecurringExpensesPage } from '@/components/finance/RecurringExpensesPage';
import { ModuleWorkspace } from '@/components/workspace/ModuleWorkspace';

// 供應商自「供應管理」併入，只在打開該分組時下載，不拖累其餘財務頁。
const SupplierModule = lazyNamed(
  () => import('@/components/finance/supplier/SupplierModule'),
  'SupplierModule',
);

function SupplierFallback() {
  return (
    <div className="flex items-center justify-center gap-2 py-20 text-[13px] text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />
      正在載入供應商頁面…
    </div>
  );
}

export function FinanceModule({ subModule }: { subModule?: string }) {
  switch (subModule) {
    case 'overview':
      return <ModuleWorkspace moduleId="finance" />;
    case 'due-soon':
      return <DueSoonExpensesPage />;
    case 'receivables':
      return <ReceivablesPage />;
    case 'payables':
      return <PayablesPage />;
    case 'bad-debts':
      return <BadDebtsPage />;
    case 'recurring':
      return <RecurringExpensesPage />;
    case 'annual-fees':
      return <AnnualFeesPage />;
    case 'suppliers':
    case 'supplier-types':
      // 供應商自「供應管理」一級模塊併入會計財務，id 與頁面內容不變。
      return (
        <Suspense fallback={<SupplierFallback />}>
          <SupplierModule subModule={subModule} />
        </Suspense>
      );
    case 'bv-allocation':
    default:
      return <BvAllocationPage />;
  }
}
