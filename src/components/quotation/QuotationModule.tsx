import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { QuotationSectionProvider } from '@/context/QuotationSectionContext';
import { ModuleWorkspace } from '@/components/workspace/ModuleWorkspace';
import { lazyNamed } from '@/lib/lazyNamed';
import type { QuotationSectionModule } from '@/lib/quotationSectionScope';

const CRMModule = lazyNamed(() => import('@/components/crm/CRMModule'), 'CRMModule');
const PitchingModule = lazyNamed(() => import('@/components/quotation/PitchingModule'), 'PitchingModule');
const ProjectModule = lazyNamed(() => import('@/components/quotation/ProjectModule'), 'ProjectModule');
const AsanaPendingModule = lazyNamed(() => import('@/components/quotation/AsanaPendingModule'), 'AsanaPendingModule');
const ImportantDatesModule = lazyNamed(() => import('@/components/quotation/ImportantDatesModule'), 'ImportantDatesModule');
const QuotationDocTypesSettings = lazyNamed(() => import('@/components/quotation/QuotationDocTypesSettings'), 'QuotationDocTypesSettings');
const QuotationProjectTypesSettings = lazyNamed(() => import('@/components/quotation/QuotationProjectTypesSettings'), 'QuotationProjectTypesSettings');
const QuotationDocsList = lazyNamed(() => import('@/components/quotation/QuotationDocsList'), 'QuotationDocsList');
const QuotationBvAllocationPage = lazyNamed(() => import('@/components/quotation/QuotationBvAllocationPage'), 'QuotationBvAllocationPage');
const DevRulesPage = lazyNamed(() => import('@/components/quotation/DevRulesPage'), 'DevRulesPage');

function QuotationSectionPages({
  subModule,
  sectionModule,
}: {
  subModule?: string;
  sectionModule: QuotationSectionModule;
}) {
  if (subModule === 'overview') {
    return <ModuleWorkspace moduleId={sectionModule} />;
  }

  if (sectionModule === 'system-dev' && subModule === 'dev-rules') {
    return <DevRulesPage />;
  }

  if (subModule === 'asana-pending') {
    return <AsanaPendingModule />;
  }

  if (subModule === 'pitching') {
    return <PitchingModule />;
  }

  if (subModule === 'projects') {
    return <ProjectModule />;
  }

  if (subModule === 'clients') {
    return <CRMModule subModule="list" />;
  }

  if (subModule === 'important-dates') {
    return <ImportantDatesModule />;
  }

  if (subModule === 'bv-allocation') {
    return <QuotationBvAllocationPage />;
  }

  if (subModule === 'doc-types') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-[32px] font-bold tracking-tight">文件類型</h1>
          <p className="text-[14px] text-muted-foreground mt-1">
            管理項目文件可選用的類型。
          </p>
        </div>
        <QuotationDocTypesSettings />
      </div>
    );
  }

  if (subModule === 'project-types') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-[32px] font-bold tracking-tight">項目類型</h1>
          <p className="text-[14px] text-muted-foreground mt-1">
            管理項目可選用的類型，以及 Pitching 編號前綴。
          </p>
        </div>
        <QuotationProjectTypesSettings />
      </div>
    );
  }

  return <QuotationDocsList />;
}

function SectionFallback() {
  return (
    <div className="flex items-center gap-2 text-[14px] text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />
      正在開啟頁面…
    </div>
  );
}

export function QuotationModule({
  subModule,
  sectionModule = 'quotation',
}: {
  subModule?: string;
  sectionModule?: QuotationSectionModule;
}) {
  return (
    <QuotationSectionProvider moduleId={sectionModule}>
      <Suspense fallback={<SectionFallback />}>
        <QuotationSectionPages subModule={subModule} sectionModule={sectionModule} />
      </Suspense>
    </QuotationSectionProvider>
  );
}
