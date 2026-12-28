import { useMemo, useState } from 'react';
import { AlertTriangle, Building2, Link2 } from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { Button } from '@/components/ui/button';
import { useQuotationClientProjects } from '@/hooks/useQuotationClientProjects';
import { quotationProjectSubModule } from '@/lib/quotationProjectNavigation';
import {
  isQuoteProjectLinked,
  quoteProjectSectionForKind,
  type QuoteProjectKind,
} from '@/lib/quoteProjectGuard';
import { QuoteProjectPickerDialog } from './QuoteProjectPickerDialog';

/** 報價編輯器頂部的「關聯客戶項目」膠囊：可點跳轉，也可改綁到另一個項目。 */
export function QuoteProjectChip({
  kind,
  projectId,
  onProjectChange,
}: {
  kind: QuoteProjectKind;
  projectId: string | null | undefined;
  onProjectChange: (projectId: string) => void;
}) {
  const { records } = useQuotationClientProjects();
  const [pickerOpen, setPickerOpen] = useState(false);
  const linked = isQuoteProjectLinked(projectId);
  const project = useMemo(
    () => (linked ? records.find((record) => record.id === projectId) ?? null : null),
    [records, projectId, linked],
  );
  const section = quoteProjectSectionForKind(kind);
  const page = quotationProjectSubModule(project?.status);

  if (!linked || !project) {
    return (
      <>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11.5px] font-medium text-rose-700">
          <AlertTriangle size={12} />
          未關聯客戶項目
        </span>
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="inline-flex items-center gap-1 text-[11.5px] font-medium text-teal-700 underline-offset-2 hover:underline"
        >
          <Link2 size={12} /> 選擇項目
        </button>
        <QuoteProjectPickerDialog
          open={pickerOpen}
          kind={kind}
          mode="bind"
          defaultProjectId={projectId}
          onConfirm={(nextId) => {
            onProjectChange(nextId);
            setPickerOpen(false);
          }}
          onClose={() => setPickerOpen(false)}
        />
      </>
    );
  }

  return (
    <>
      <AppLink
        module={section}
        subModule={page}
        query={`id=${encodeURIComponent(project.id)}`}
        className="inline-flex min-w-0 max-w-[320px] items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11.5px] font-medium text-teal-800 no-underline hover:bg-teal-100"
        title="開啟關聯客戶項目"
      >
        <Building2 size={12} className="shrink-0" />
        <span className="truncate">{project.displayName}</span>
      </AppLink>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-6 shrink-0 whitespace-nowrap px-1.5 text-[11.5px] text-slate-500 hover:text-teal-700"
        onClick={() => setPickerOpen(true)}
      >
        改綁
      </Button>
      <QuoteProjectPickerDialog
        open={pickerOpen}
        kind={kind}
        mode="bind"
        defaultProjectId={projectId}
        onConfirm={(nextId) => {
          onProjectChange(nextId);
          setPickerOpen(false);
        }}
        onClose={() => setPickerOpen(false)}
      />
    </>
  );
}
