import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, Download, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageFilterResultBar, PageMetricCard, PageMetricGrid, PageMoreFilters } from '@/components/layout/PageControls';
import { useQuotationSection } from '@/context/QuotationSectionContext';
import { asanaProjectTypesMatchSection } from '@/lib/quotationSectionScope';
import { useAsanaSyncedTasks, type AsanaSyncedTask } from '@/hooks/useAsanaSyncedTasks';
import { useQuotationClientProjects } from '@/hooks/useQuotationClientProjects';
import { useQuotationClientList } from '@/hooks/useQuotationClientList';
import { useActiveStaffOptions } from '@/hooks/useActiveStaffOptions';
import {
  toQuotationClientSelectOption,
  type QuotationClientSelectOption,
} from '@/data/quotationClientList';
import {
  formatProjectTypes,
  matchesProjectTypeFilter,
} from '@/data/pitchingData';
import {
  ASANA_CASE_CLOSED_REASONS,
  type AsanaCaseClosedFilter,
  type AsanaImportFilter,
  matchesAsanaPendingFilters,
} from '@/lib/asanaPendingFilters';
import { assignedNameMatchesDisplayName } from '@/lib/mainPmMatch';
import {
  RemainingDaysCell,
} from '@/components/quotation/PitchingModule';
import { QuoteSlideOver } from '@/components/quotation/QuoteSlideOver';
import { PitchingProjectForm } from '@/components/quotation/PitchingProjectForm';
import { Button } from '@/components/ui/button';
import {
  emptyForm,
  parseEstimatedPax,
  validatePitchingForm,
  type ClientCreator,
  type PitchingFormValues,
} from '@/lib/pitchingProjectForm';
import type { StaffSelectOption } from '@/hooks/useActiveStaffOptions';

function matchClientOption(
  parsedName: string,
  options: QuotationClientSelectOption[],
): QuotationClientSelectOption | undefined {
  const name = parsedName.trim().toLowerCase();
  if (!name) return undefined;
  return options.find((option) => {
    if (option.label.trim().toLowerCase() === name) return true;
    if ((option.companyNameZh || '').trim().toLowerCase() === name) return true;
    if ((option.companyNameEn || '').trim().toLowerCase() === name) return true;
    return (option.keywords || '').toLowerCase().split(/\s+/).includes(name);
  });
}

function formDefaultsFromTask(
  task: AsanaSyncedTask,
  clientOptions: QuotationClientSelectOption[],
  staffOptions: { value: string; label: string }[],
  fallbackPmId: string,
): PitchingFormValues {
  const matched = matchClientOption(task.clientName, clientOptions);
  const matchedPm =
    staffOptions.find((staff) => assignedNameMatchesDisplayName(task.assignedPmName, staff.label))
      ?.value ?? '';
  return {
    clientId: matched?.value ?? '',
    clientName: matched?.label ?? '',
    displayName: task.displayName,
    inquiryDate: task.inquiryDate,
    signedDate: '',
    handoverDate: '',
    contractStartDate: '',
    contractEndDate: '',
    servicePeriods: {},
    description: task.description,
    projectTypeId: '',
    mainPmId: matchedPm || fallbackPmId,
    webandsystemListId: '',
    asanaLink: task.asanaLink,
    eventTime: '',
    eventVenue: '',
    estimatedPax: '',
  };
}

export function AsanaPendingModule() {
  const { systemUser } = useAuth();
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const { allowedCodes, typeOptions, moduleId } = useQuotationSection();
  const sectionKicker = moduleId === 'system-dev' ? '開發項目' : '市場項目';
  const {
    tasks,
    loading,
    syncing,
    error,
    lastSyncedAt: _lastSyncedAt,
    syncSources,
    refresh,
    syncNow,
    updateCaseClosedReason,
  } = useAsanaSyncedTasks();
  const { addRecord } = useQuotationClientProjects();
  const { records: clientListRecords, addClient } = useQuotationClientList();
  const { options: staffOptions } = useActiveStaffOptions([systemUser?.staff_id]);

  const [importFilter, setImportFilter] = useState<AsanaImportFilter>('pending');
  const [caseClosedFilter, setCaseClosedFilter] = useState<AsanaCaseClosedFilter>('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [projectTypeFilter, setProjectTypeFilter] = useState('all');
  const [asanaProjectFilter, setAsanaProjectFilter] = useState('all');
  const [importingTask, setImportingTask] = useState<AsanaSyncedTask | null>(null);
  const [savingReasonGid, setSavingReasonGid] = useState<string | null>(null);

  const clientOptions = useMemo(
    () => clientListRecords.map(toQuotationClientSelectOption),
    [clientListRecords],
  );

  const defaultValues = useMemo(
    () =>
      importingTask
        ? formDefaultsFromTask(
            importingTask,
            clientOptions,
            staffOptions,
            systemUser?.staff_id ?? '',
          )
        : null,
    [importingTask, clientOptions, staffOptions, systemUser?.staff_id],
  );

  const projectTypesByGid = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const source of syncSources) {
      if (source.projectGid) map.set(source.projectGid, source.projectTypes);
    }
    return map;
  }, [syncSources]);

  const sectionSources = useMemo(
    () => syncSources.filter((source) => asanaProjectTypesMatchSection(source.projectTypes, allowedCodes)),
    [syncSources, allowedCodes],
  );

  const sectionTasks = useMemo(
    () =>
      tasks.filter((task) =>
        asanaProjectTypesMatchSection(projectTypesByGid.get(task.asanaProjectGid), allowedCodes),
      ),
    [tasks, projectTypesByGid, allowedCodes],
  );
  useEffect(() => {
    if (asanaProjectFilter === 'all') return;
    if (!sectionSources.some((source) => source.projectGid === asanaProjectFilter)) {
      setAsanaProjectFilter('all');
    }
  }, [asanaProjectFilter, sectionSources]);

  const sectionPendingCount = sectionTasks.filter((task) => !task.imported).length;
  const sectionImportedCount = sectionTasks.filter((task) => task.imported).length;

  const visible = useMemo(() => {
    return sectionTasks.filter((task) => {
      if (
        !matchesAsanaPendingFilters(task, {
          importFilter,
          caseClosedFilter,
        })
      ) {
        return false;
      }
      if (asanaProjectFilter !== 'all' && task.asanaProjectGid !== asanaProjectFilter) return false;
      const sourceTypes = projectTypesByGid.get(task.asanaProjectGid) ?? [];
      if (!matchesProjectTypeFilter(sourceTypes, projectTypeFilter)) return false;
      if (!searchQuery.trim()) return true;
      const query = searchQuery.toLowerCase();
      return (
        task.displayName.toLowerCase().includes(query) ||
        task.clientName.toLowerCase().includes(query) ||
        task.asanaProjectName.toLowerCase().includes(query) ||
        task.asanaSectionName.toLowerCase().includes(query) ||
        task.assignedPmName.toLowerCase().includes(query) ||
        task.caseClosedReason.toLowerCase().includes(query) ||
        formatProjectTypes(sourceTypes).toLowerCase().includes(query)
      );
    });
  }, [
    sectionTasks,
    projectTypesByGid,
    importFilter,
    caseClosedFilter,
    asanaProjectFilter,
    projectTypeFilter,
    searchQuery,
  ]);

  const handleSync = async () => {
    try {
      const result = await syncNow();
      if (result.errors?.length) {
        toast.warning(`已同步，但有 ${result.errors.length} 筆錯誤`);
      } else {
        toast.success(`已同步 ${result.records_upserted ?? 0} 筆 Asana 項目`);
      }
    } catch (e) {
      toast.error(`同步失敗：${(e as Error).message}`);
    }
  };

  const handleFormSubmit = async (form: PitchingFormValues) => {
    if (!importingTask) return;
    const selectedStaff = staffOptions.find((s) => s.value === form.mainPmId);
    const { error: addErr } = await addRecord({
      clientId: form.clientId.trim(),
      clientName: form.clientName.trim(),
      displayName: form.displayName.trim(),
      inquiryDate: form.inquiryDate,
      signedDate: form.signedDate || undefined,
      handoverDate: form.handoverDate || undefined,
      contractStartDate: form.contractStartDate || undefined,
      contractEndDate: form.contractEndDate || undefined,
      servicePeriods: form.servicePeriods,
      description: form.description.trim() || undefined,
      projectTypeId: form.projectTypeId,
      assignedPm: importingTask.assignedPm,
      assignedPmName: selectedStaff?.label || importingTask.assignedPmName || '',
      mainPmId: form.mainPmId.trim() || undefined,
      mainPmName: selectedStaff?.label || undefined,
      asanaTaskGid: importingTask.asanaTaskGid,
      asanaProjectGid: importingTask.asanaProjectGid || undefined,
      asanaProjectName: importingTask.asanaProjectName || undefined,
      asanaSectionName: importingTask.asanaSectionName || undefined,
      asanaLink: form.asanaLink.trim() || undefined,
      webandsystemListId: form.webandsystemListId.trim() || undefined,
      eventTime: form.eventTime.trim() || undefined,
      eventVenue: form.eventVenue.trim() || undefined,
      estimatedPax: parseEstimatedPax(form.estimatedPax),
      status: importingTask.mappedStatus,
    });
    if (addErr) {
      const duplicate = addErr.code === '23505' || /asana_task_gid|duplicate/i.test(addErr.message);
      toast.error(duplicate ? '此 Asana 項目已匯入' : `新增失敗：${addErr.message}`);
      await refresh();
      return;
    }
    toast.success('已建立報價客戶項目');
    setImportingTask(null);
    await refresh();
  };

  const handleCaseClosedReasonChange = async (task: AsanaSyncedTask, reason: string) => {
    setSavingReasonGid(task.asanaTaskGid);
    const { error: saveErr } = await updateCaseClosedReason(task.asanaTaskGid, reason);
    setSavingReasonGid(null);
    if (saveErr) {
      toast.error(`無法儲存取消跟進原因：${saveErr.message}`);
      return;
    }
    toast.success(reason ? '已在 Asana 標記完成並寫入取消跟進原因' : '已在 Asana 取消完成並清除取消跟進原因');
  };

  const asanaHeaderDescription = sectionSources.length
    ? `只同步這些 Asana 專案：${sectionSources.map((s) => s.projectName).join('、')}。${
        sectionSources.some((s) => s.syncDateMode === 'all')
          ? `${sectionSources.filter((s) => s.syncDateMode === 'all').map((s) => s.projectName).join('、')} 同步全部任務；其餘專案依建立日 ${sectionSources.find((s) => s.syncYearFrom && s.syncDateMode !== 'all')?.syncYearFrom ?? 2026} 年起篩選。`
          : `任務依各專案日期規則篩選（目前為建立日 ${sectionSources.find((s) => s.syncYearFrom)?.syncYearFrom ?? 2026} 年起）。`
      } 尚未匯入的項目需透過表單建立報價客戶項目。`
    : '只同步已啟用的 Asana 專案，並依各專案的日期規則篩選任務。尚未匯入的項目需透過表單建立報價客戶項目。';

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={sectionKicker}
        title="Asana 待匯入"
        description={asanaHeaderDescription}
        actions={
          isModern ? (
            <button
              type="button"
              onClick={() => void handleSync()}
              disabled={syncing}
              className="m-btn m-btn-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw className={cn(syncing && 'animate-spin')} />
              {syncing ? '同步中…' : '同步 Asana'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleSync()}
              disabled={syncing}
              className="flex items-center gap-1.5 px-4 py-2 bg-teal-600 text-white rounded-md text-[13px] font-medium hover:bg-teal-700 transition-colors duration-200 active:scale-[0.97] disabled:opacity-60"
            >
              <RefreshCw size={14} className={cn(syncing && 'animate-spin')} />
              {syncing ? '同步中…' : '同步 Asana'}
            </button>
          )
        }
      />

      {error && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
          無法載入 Asana 清單：{error}（請確認已執行 Supabase migration）
        </div>
      )}
      <PageMetricGrid>
        <PageMetricCard label="待匯入" value={sectionPendingCount} valueClassName="text-amber-600" />
        <PageMetricCard label="已匯入" value={sectionImportedCount} valueClassName="text-teal-600" />
        <PageMetricCard label="Asana 總數" value={sectionTasks.length} />
      </PageMetricGrid>

      <div className="m-toolbar flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={14} />
          <input
            type="text"
            placeholder="搜尋名稱、客戶、Asana 專案..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-[13px] border border-border rounded-md bg-white focus:outline-none focus:ring-1 focus:ring-teal-500"
          />
        </div>
        <select
          value={importFilter}
          onChange={(e) => setImportFilter(e.target.value as AsanaImportFilter)}
          className="text-[13px] border border-border rounded-md px-3 py-2 bg-white focus:outline-none focus:ring-1 focus:ring-teal-500"
        >
          <option value="pending">待匯入</option>
          <option value="imported">已匯入</option>
          <option value="all">全部匯入狀態</option>
        </select>
        <select
          value={caseClosedFilter}
          onChange={(e) => setCaseClosedFilter(e.target.value as AsanaCaseClosedFilter)}
          className="text-[13px] border border-border rounded-md px-3 py-2 bg-white focus:outline-none focus:ring-1 focus:ring-teal-500"
        >
          <option value="pending">未取消</option>
          <option value="closed">已取消跟進</option>
          <option value="all">全部取消狀態</option>
        </select>
        <select
          value={asanaProjectFilter}
          onChange={(e) => setAsanaProjectFilter(e.target.value)}
          className="text-[13px] border border-border rounded-md px-3 py-2 bg-white focus:outline-none focus:ring-1 focus:ring-teal-500 max-w-[280px]"
        >
          <option value="all">全部 Asana 專案</option>
          {sectionSources.map((source) => (
            <option key={source.projectGid} value={source.projectGid}>
              {source.projectName || source.projectGid}
            </option>
          ))}
        </select>
        <PageMoreFilters count={1}>
          <select
            value={projectTypeFilter}
            onChange={(e) => setProjectTypeFilter(e.target.value)}
            className="text-[13px] border border-border rounded-md px-3 py-2 bg-white focus:outline-none focus:ring-1 focus:ring-teal-500"
          >
            <option value="all">全部項目類型</option>
            {typeOptions.map((opt) => (
              <option key={opt.id} value={opt.code}>
                {opt.label}
              </option>
            ))}
          </select>
        </PageMoreFilters>
      </div>
      <PageFilterResultBar
        filteredCount={visible.length}
        totalCount={sectionTasks.length}
        onReset={() => {
          setSearchQuery('');
          setImportFilter('pending');
          setCaseClosedFilter('pending');
          setAsanaProjectFilter('all');
          setProjectTypeFilter('all');
        }}
      />

      {loading ? (
        <div className="text-center py-12 text-[13px] text-muted-foreground">載入 Asana 清單中…</div>
      ) : (
        <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">
                    查詢日期
                  </th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">
                    剩餘天數
                  </th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">
                    Asana 專案
                  </th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">
                    顯示名稱
                  </th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">
                    客戶
                  </th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">
                    負責 PM
                  </th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3 whitespace-nowrap">
                    取消跟進
                  </th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3 whitespace-nowrap">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((task) => {
                  const reasonOptions = ASANA_CASE_CLOSED_REASONS.includes(
                    task.caseClosedReason as (typeof ASANA_CASE_CLOSED_REASONS)[number],
                  )
                    ? ASANA_CASE_CLOSED_REASONS
                    : task.caseClosedReason
                      ? [task.caseClosedReason, ...ASANA_CASE_CLOSED_REASONS]
                      : ASANA_CASE_CLOSED_REASONS;
                  return (
                    <tr key={task.asanaTaskGid} className="border-b border-border/50 hover:bg-muted/20 transition-colors">
                      <td className="px-4 py-3 text-[13px] text-muted-foreground tabular-nums">{task.inquiryDate}</td>
                      <td className="px-4 py-3 text-[13px]">
                        {task.imported ? (
                          <span className="text-emerald-600 font-medium">已匯入</span>
                        ) : (
                          <RemainingDaysCell inquiryDate={task.inquiryDate} status="initial" />
                        )}
                      </td>
                      <td className="px-4 py-3 text-[13px] max-w-[180px]">{task.asanaProjectName || '—'}</td>
                      <td className="px-4 py-3 text-[14px] font-medium">{task.displayName}</td>
                      <td className="px-4 py-3 text-[13px]">{task.clientName || '—'}</td>
                      <td className="px-4 py-3 text-[13px]">{task.assignedPmName || '—'}</td>
                      <td className="px-4 py-3">
                        <select
                          value={task.caseClosedReason}
                          disabled={savingReasonGid === task.asanaTaskGid}
                          onChange={(e) => void handleCaseClosedReasonChange(task, e.target.value)}
                          className="max-w-[220px] text-[12px] border border-border rounded-md px-2 py-1.5 bg-white focus:outline-none focus:ring-1 focus:ring-teal-500 disabled:opacity-60"
                        >
                          <option value="">請選擇</option>
                          {reasonOptions.map((reason) => (
                            <option key={reason} value={reason}>
                              {reason}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {task.imported ? (
                          <span className="text-[12px] text-muted-foreground whitespace-nowrap">已匯入</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setImportingTask(task)}
                            className="inline-flex items-center gap-1 whitespace-nowrap text-[12px] text-teal-600 font-medium hover:text-teal-700"
                          >
                            <Download size={12} className="shrink-0" />
                            匯入
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                      沒有找到符合條件的 Asana 項目
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {importingTask && defaultValues ? (
        <AsanaImportDrawer
          key={importingTask.asanaTaskGid}
          task={importingTask}
          defaultValues={defaultValues}
          defaultMainPmId={systemUser?.staff_id}
          clientOptions={clientOptions}
          staffOptions={staffOptions}
          onCreateClient={addClient}
          onClose={() => setImportingTask(null)}
          onSubmit={handleFormSubmit}
        />
      ) : null}
    </div>
  );
}

/**
 * 決策 B1：Asana 待匯入的右側寬抽屜。
 *
 * 以可視化寬抽屜核對預填欄位；儲存後只關抽屜與刷新該列，
 * 不離開清單、不重設篩選或捲動位置，方便連續匯入下一筆。
 */
function AsanaImportDrawer({
  task,
  defaultValues,
  defaultMainPmId,
  clientOptions,
  staffOptions,
  onCreateClient,
  onClose,
  onSubmit,
}: {
  task: AsanaSyncedTask;
  defaultValues: PitchingFormValues;
  defaultMainPmId?: string;
  clientOptions: QuotationClientSelectOption[];
  staffOptions: StaffSelectOption[];
  onCreateClient: ClientCreator;
  onClose: () => void;
  onSubmit: (form: PitchingFormValues) => void | Promise<void>;
}) {
  const { moduleId } = useQuotationSection();
  const [form, setForm] = useState<PitchingFormValues>(() => ({
    ...emptyForm(defaultMainPmId ?? ''),
    ...defaultValues,
    servicePeriods: defaultValues.servicePeriods ?? {},
    mainPmId: defaultValues.mainPmId?.trim() || defaultMainPmId || '',
  }));
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (submitting) return;
    const error = validatePitchingForm(form, {
      requireClient: true,
      showServicePeriods: moduleId === 'system-dev',
    });
    if (error) {
      toast.error(error);
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(form);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <QuoteSlideOver
      open
      size="wide"
      title="從 Asana 新增項目"
      subtitle={`${task.asanaProjectName || 'Asana 任務'} · 已預填任務名稱、日期、PM、描述與 Asana 連結，核對後建立即可繼續匯入下一筆`}
      onClose={onClose}
    >
      <div className="space-y-4">
        <PitchingProjectForm
          form={form}
          setForm={setForm}
          clientOptions={clientOptions}
          staffOptions={staffOptions}
          onCreateClient={onCreateClient}
          disabled={submitting}
        />
        <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 rounded-md border border-[rgba(13,26,45,0.08)] bg-white/95 px-4 py-3 shadow-card backdrop-blur">
          <p className="mr-auto text-[12px] text-muted-foreground">
            建立後抽屜會自動關閉，留在原清單與捲動位置。
          </p>
          <Button type="button" variant="secondary" onClick={onClose} disabled={submitting}>
            取消
          </Button>
          <Button
            type="button"
            className="gap-1.5 bg-teal-600 text-white hover:bg-teal-700"
            onClick={() => void submit()}
            disabled={submitting}
          >
            {submitting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            {submitting ? '建立中…' : '建立並標記已匯入'}
          </Button>
        </div>
      </div>
    </QuoteSlideOver>
  );
}
