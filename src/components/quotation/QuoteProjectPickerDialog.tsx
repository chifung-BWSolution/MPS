import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Building2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { CrudModal } from '@/components/ui/crud-modal';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useAuth } from '@/context/AuthContext';
import { QuotationSectionProvider } from '@/context/QuotationSectionContext';
import { useActiveStaffOptions } from '@/hooks/useActiveStaffOptions';
import { useQuotationClientList } from '@/hooks/useQuotationClientList';
import { useQuotationClientProjects } from '@/hooks/useQuotationClientProjects';
import { useQuotationProjectTypes } from '@/hooks/useQuotationProjectTypes';
import { toQuotationClientSelectOption } from '@/data/quotationClientList';
import { allowedProjectTypesForSection } from '@/lib/quotationSectionScope';
import { toQuotationClientProjectSelectOptions } from '@/lib/quotationDocs';
import {
  QUOTE_PROJECT_REQUIRED_MESSAGE,
  filterProjectsForQuoteKind,
  quoteProjectPickerCopy,
  quoteProjectSectionForKind,
  type QuoteProjectKind,
  type QuoteProjectPickerMode,
} from '@/lib/quoteProjectGuard';
import { parseServicePeriods } from '@/lib/servicePeriods';
import { parseEstimatedPax } from '@/lib/pitchingProjectForm';
import type { PitchingFormValues } from '@/components/quotation/PitchingModule';

const PitchingFormModal = lazy(async () => {
  const mod = await import('@/components/quotation/PitchingModule');
  return { default: mod.PitchingFormModal };
});

export interface QuoteProjectPickerDialogProps {
  open: boolean;
  kind: QuoteProjectKind;
  mode: QuoteProjectPickerMode;
  defaultProjectId?: string | null;
  defaultNewProjectName?: string;
  onConfirm: (projectId: string) => void | Promise<void>;
  onClose: () => void;
}

/** 新增／匯入／複製／補綁報價單的前置閘門：一定要選到或新建一個客戶項目。 */
export function QuoteProjectPickerDialog({
  open,
  kind,
  mode,
  defaultProjectId,
  defaultNewProjectName,
  onConfirm,
  onClose,
}: QuoteProjectPickerDialogProps) {
  const { systemUser } = useAuth();
  const { records, loading, addRecord } = useQuotationClientProjects();
  const { records: clientListRecords, addClient } = useQuotationClientList();
  const { types, loading: typesLoading } = useQuotationProjectTypes();
  const { options: staffOptions } = useActiveStaffOptions([systemUser?.staff_id]);

  const [selectedId, setSelectedId] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const section = quoteProjectSectionForKind(kind);
  const copy = quoteProjectPickerCopy(mode, kind);

  useEffect(() => {
    if (!open) return;
    setSelectedId((defaultProjectId || '').trim());
    setShowAll(false);
    setShowCreate(false);
  }, [open, defaultProjectId]);

  const allowedTypes = useMemo(() => {
    const refs = types
      .filter((type) => type.section === section)
      .flatMap((type) => [type.id, type.code]);
    return refs.length > 0 ? refs : [...allowedProjectTypesForSection(section)];
  }, [section, types]);

  const filteredProjects = useMemo(
    () => filterProjectsForQuoteKind(records, allowedTypes, showAll),
    [records, allowedTypes, showAll],
  );

  const selectedRecord = useMemo(
    () => records.find((record) => record.id === selectedId) ?? null,
    [records, selectedId],
  );

  const options = useMemo(
    () => toQuotationClientProjectSelectOptions(filteredProjects, selectedRecord),
    [filteredProjects, selectedRecord],
  );

  const clientOptions = useMemo(
    () => clientListRecords.map(toQuotationClientSelectOption),
    [clientListRecords],
  );

  const handleConfirm = async () => {
    const projectId = selectedId.trim();
    if (!projectId) {
      toast.error(QUOTE_PROJECT_REQUIRED_MESSAGE);
      return;
    }
    setSubmitting(true);
    try {
      await onConfirm(projectId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '操作失敗');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateProject = async (form: PitchingFormValues) => {
    const selectedStaff = staffOptions.find((staff) => staff.value === form.mainPmId);
    const { data, error } = await addRecord({
      clientId: form.clientId.trim(),
      clientName: form.clientName.trim(),
      displayName: form.displayName.trim(),
      inquiryDate: form.inquiryDate,
      signedDate: form.signedDate || undefined,
      handoverDate: form.handoverDate || undefined,
      contractStartDate: form.contractStartDate || undefined,
      contractEndDate: form.contractEndDate || undefined,
      servicePeriods: parseServicePeriods(form.servicePeriods),
      description: form.description.trim() || undefined,
      projectTypeId: form.projectTypeId,
      assignedPm: '',
      assignedPmName: selectedStaff?.label || '',
      mainPmId: form.mainPmId.trim() || undefined,
      mainPmName: selectedStaff?.label || undefined,
      status: 'initial',
      webandsystemListId: form.webandsystemListId.trim() || undefined,
      asanaLink: form.asanaLink.trim() || undefined,
      eventTime: form.eventTime.trim() || undefined,
      eventVenue: form.eventVenue.trim() || undefined,
      estimatedPax: parseEstimatedPax(form.estimatedPax),
    });
    if (error || !data) {
      toast.error('新增客戶項目失敗', { description: error?.message });
      return;
    }
    toast.success('客戶項目已新增');
    setShowCreate(false);
    setSelectedId(data.id);
    await onConfirm(data.id);
  };

  const defaultValues = defaultNewProjectName?.trim()
    ? { displayName: defaultNewProjectName.trim() }
    : undefined;

  return (
    <>
      <CrudModal
        isOpen={open}
        onClose={onClose}
        title={copy.title}
        size="md"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>
              取消
            </Button>
            <Button type="button" onClick={() => void handleConfirm()} disabled={submitting || loading}>
              {copy.confirmLabel}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="text-[13px] text-muted-foreground">{copy.description}</p>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-[12.5px] text-slate-600">
              <input
                type="checkbox"
                checked={showAll}
                onChange={(event) => setShowAll(event.target.checked)}
                className="h-3.5 w-3.5 accent-teal-600"
              />
              顯示全部項目（跨市場／開發分類）
            </label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 border-teal-200 bg-teal-50 text-[12px] text-teal-700 hover:bg-teal-100"
              onClick={() => setShowCreate(true)}
            >
              <Plus size={13} /> 新增客戶項目
            </Button>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
              關聯客戶項目 <span className="text-rose-600">*</span>
            </label>
            <SearchableSelect
              value={selectedId}
              onValueChange={setSelectedId}
              options={options}
              placeholder={loading || typesLoading ? '載入客戶項目中…' : '搜尋項目名稱、編號或客戶…'}
              searchPlaceholder="搜尋項目名稱、編號或客戶…"
              emptyText={loading || typesLoading ? '載入中…' : '找不到客戶項目；可改用「新增客戶項目」'}
              disabled={loading || typesLoading || submitting}
            />
            {selectedRecord && (
              <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-slate-500">
                <Building2 size={12} className="shrink-0" />
                <span className="truncate">
                  {selectedRecord.clientName}
                  {selectedRecord.pitchingId && selectedRecord.pitchingId !== selectedRecord.id
                    ? ` · ${selectedRecord.pitchingId}`
                    : ''}
                </span>
              </p>
            )}
          </div>
        </div>
      </CrudModal>

      {showCreate && open && (
        <Suspense fallback={null}>
          <QuotationSectionProvider moduleId={section}>
            <PitchingFormModal
              isOpen
              onClose={() => setShowCreate(false)}
              onSubmit={handleCreateProject}
              clientOptions={clientOptions}
              staffOptions={staffOptions}
              defaultMainPmId={systemUser?.staff_id}
              defaultValues={defaultValues}
              createTitle="新增客戶項目"
              onCreateClient={addClient}
            />
          </QuotationSectionProvider>
        </Suspense>
      )}
    </>
  );
}
