import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { lazyNamed } from '@/lib/lazyNamed';

const UsageManagementPage = lazyNamed(
  () => import('@/components/website/UsageManagementPage'),
  'UsageManagementPage',
);
const DevRulesPage = lazyNamed(
  () => import('@/components/quotation/DevRulesPage'),
  'DevRulesPage',
);

function SuperAdminFallback() {
  return (
    <div className="flex items-center gap-2 text-[14px] text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />
      正在開啟頁面…
    </div>
  );
}

export function SuperAdminModule({ subModule }: { subModule?: string }) {
  const page = subModule === 'dev-rules' ? <DevRulesPage /> : <UsageManagementPage />;
  return <Suspense fallback={<SuperAdminFallback />}>{page}</Suspense>;
}
