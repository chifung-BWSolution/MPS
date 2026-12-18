import { useState, useMemo, useEffect } from 'react';
import { Search, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import { useQuotationSection } from '@/context/QuotationSectionContext';
import { filterBySectionProjectTypes } from '@/lib/quotationSectionScope';
import { useQuotationClientProjects, type QuotationClientProjectUpdate } from '@/hooks/useQuotationClientProjects';
import { useQuotationClientList } from '@/hooks/useQuotationClientList';
import { useActiveStaffOptions } from '@/hooks/useActiveStaffOptions';
import { toQuotationClientSelectOption } from '@/data/quotationClientList';
import { useQuotationClientDetailId } from '@/hooks/useQuotationClientDetailId';
import { useQuotationListQuery } from '@/hooks/useQuotationListQuery';
import { appHrefClickProps } from '@/lib/appNavigation';
import { buildQuotationProjectHref, openQuotationProjectDetail, quotationProjectSubModule, readQuotationClientPage } from '@/lib/quotationProjectNavigation';
import {
  PitchingDetail,
  PitchingFormModal,
  pitchingFormToUpdate,
  RemainingDaysCell,
  PitchingStatusBadge,
  ProjectDisplayNameCell,
  ProjectListActionCell,
  type PitchingFormValues,
} from '@/components/quotation/PitchingModule';
import {
  clientProjectProgressConfig,
  projectListCardCounts,
  formatProjectTypes,
  formatMainPmName,
  formatRelatedClientName,
  matchesProjectTypeFilter,
  matchesClientProjectProgressFilter,
  matchesProjectPageStatusFilter,
  isProjectPageRecord,
  type ClientProjectProgressFilter,
  type PitchingRecord,
  type ProjectPageStatusFilter,
} from '@/data/pitchingData';
import {
  QuotationClientProjectTableHeaders,
  QuotationDeveloperCell,
  QuotationListMoneyCells,
  useQuotationListSort,
} from '@/components/quotation/QuotationListSortHeader';
import { useClientProjectTopDevelopers } from '@/hooks/useClientProjectTopDevelopers';
import { useQuotationProjectActuals } from '@/hooks/useQuotationProjectActuals';
import { projectActualsFor, QUOTATION_PROJECT_LIST_COLUMN_COUNT } from '@/lib/quotationListMoney';

function ProjectList({
  records,
  onView,
  onEdit,
}: {
  records: PitchingRecord[];
  onView: (record: PitchingRecord) => void;
  onEdit: (record: PitchingRecord) => void;
}) {
  const { typeOptions, moduleId } = useQuotationSection();
  const showDeveloper = moduleId === 'system-dev';
  const { query, setQuery } = useQuotationListQuery('projects');
  const searchQuery = query.q;
  const projectTypeFilter = query.type;
  const statusFilter = query.projectState;
  const progressFilter = query.progress;
  const { actuals, loading: actualsLoading, error: actualsError } = useQuotationProjectActuals();
  const developerIds = useMemo(() => records.map((record) => record.id), [records]);
  const { names: developerNames } = useClientProjectTopDevelopers(developerIds, showDeveloper);

  const withMoney = useMemo(
    () =>
      records.map((record) => {
        const developerName = showDeveloper ? developerNames[record.id] || '' : '';
        if (actualsLoading || actualsError) {
          return { ...record, income: null, expense: null, gp: null, labourCost: null, projectReturn: null, developerName };
        }
        return { ...record, ...projectActualsFor(record.id, actuals), developerName };
      }),
    [records, actuals, actualsLoading, actualsError, developerNames, showDeveloper],
  );

  const filtered = useMemo(() => {
    return withMoney.filter((p) => {
      if (!matchesProjectTypeFilter(p.projectTypeId, projectTypeFilter)) return false;
      if (!matchesProjectPageStatusFilter(p.status, statusFilter)) return false;
      if (!matchesClientProjectProgressFilter(p.signedDate, p.handoverDate, progressFilter)) return false;
      if (searchQuery) {
        const query = searchQuery.toLowerCase();
        return (
          p.pitchingId.toLowerCase().includes(query) ||
          p.clientName.toLowerCase().includes(query) ||
          p.displayName.toLowerCase().includes(query) ||
          formatProjectTypes(p.projectTypeId).toLowerCase().includes(query) ||
          formatMainPmName(p).toLowerCase().includes(query) ||
          p.assignedPmName.toLowerCase().includes(query) ||
          (p.developerName || '').toLowerCase().includes(query)
        );
      }
      return true;
    });
  }, [withMoney, searchQuery, projectTypeFilter, statusFilter, progressFilter]);
  const { sorted, sortKey, sortDir, onSort } = useQuotationListSort(filtered, {
    sortKey: query.sort,
    sortDir: query.dir,
    onSortChange: (key, dir) => setQuery({ sort: key, dir }),
  });

  const cards = useMemo(() => projectListCardCounts(filtered), [filtered]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
        <div className="m-stat-cell bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card p-5">
          <span className="m-stat-cell-label block text-[13px] font-medium text-muted-foreground">Project 總數</span>
          <span className="m-stat-cell-value block mt-1 text-[22px] font-bold">{cards.total}</span>
        </div>
        <div className="m-stat-cell bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card p-5">
          <span className="m-stat-cell-label block text-[13px] font-medium text-muted-foreground">{clientProjectProgressConfig.pending.label}</span>
          <span className={`m-stat-cell-value block mt-1 text-[22px] font-bold ${clientProjectProgressConfig.pending.color}`}>{cards.pending}</span>
        </div>
        <div className="m-stat-cell bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card p-5">
          <span className="m-stat-cell-label block text-[13px] font-medium text-muted-foreground">{clientProjectProgressConfig.in_progress.label}</span>
          <span className={`m-stat-cell-value block mt-1 text-[22px] font-bold ${clientProjectProgressConfig.in_progress.color}`}>{cards.inProgress}</span>
        </div>
        <div className="m-stat-cell bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card p-5">
          <span className="m-stat-cell-label block text-[13px] font-medium text-muted-foreground">{clientProjectProgressConfig.completed.label}</span>
          <span className={`m-stat-cell-value block mt-1 text-[22px] font-bold ${clientProjectProgressConfig.completed.color}`}>{cards.completed}</span>
        </div>
      </div>

      <div className="m-toolbar flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={14} />
          <input
            type="text"
            placeholder="搜尋客戶、顯示名稱、項目類型..."
            value={searchQuery}
            onChange={(e) => setQuery({ q: e.target.value })}
            className="w-full pl-9 pr-4 py-2 text-[13px] border border-border rounded-md bg-white focus:outline-none focus:ring-1 focus:ring-teal-500"
          />
        </div>
        <select
          value={projectTypeFilter}
          onChange={(e) => setQuery({ type: e.target.value })}
          className="text-[13px] border border-border rounded-md px-3 py-2 bg-white focus:outline-none focus:ring-1 focus:ring-teal-500"
        >
          <option value="all">全部項目類型</option>
          {typeOptions.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          aria-label="項目狀態"
          onChange={(e) => setQuery({ projectState: e.target.value as ProjectPageStatusFilter })}
          className="text-[13px] border border-border rounded-md px-3 py-2 bg-white focus:outline-none focus:ring-1 focus:ring-teal-500"
        >
          <option value="all">所有狀態</option>
          <option value="confirmed">已確認</option>
          <option value="closed">已結案</option>
        </select>
        <select
          value={progressFilter}
          onChange={(e) => setQuery({ progress: e.target.value as ClientProjectProgressFilter })}
          className="text-[13px] border border-border rounded-md px-3 py-2 bg-white focus:outline-none focus:ring-1 focus:ring-teal-500"
        >
          <option value="all">全部工程進度</option>
          <option value="pending">{clientProjectProgressConfig.pending.label}</option>
          <option value="in_progress">{clientProjectProgressConfig.in_progress.label}</option>
          <option value="completed">{clientProjectProgressConfig.completed.label}</option>
        </select>
      </div>

      <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <QuotationClientProjectTableHeaders
                sortKey={sortKey}
                sortDir={sortDir}
                onSort={onSort}
                moneyColumns="actual"
                remainingDaysLabel="項目進度"
                showDeveloper={showDeveloper}
              />
            </thead>
            <tbody>
              {sorted.map((record) => (
                  <tr
                    key={record.id}
                    {...appHrefClickProps(buildQuotationProjectHref(record.id, record.status), () => onView(record))}
                    className="border-b border-border/50 hover:bg-muted/20 transition-colors cursor-pointer"
                  >
                    <td className="px-4 py-3 text-[13px] text-muted-foreground tabular-nums">{record.inquiryDate}</td>
                    <td className="px-4 py-3 text-[13px]">
                      <RemainingDaysCell
                        inquiryDate={record.inquiryDate}
                        status={record.status}
                        signedDate={record.signedDate}
                        handoverDate={record.handoverDate}
                      />
                    </td>
                    <td className="px-4 py-3 text-[13px] max-w-[180px]">{formatProjectTypes(record.projectTypeId)}</td>
                    <ProjectDisplayNameCell record={record} />
                    <td className="px-4 py-3 text-[13px]">{formatRelatedClientName(record)}</td>
                    <td className="px-4 py-3 text-[13px]">{formatMainPmName(record)}</td>
                    {showDeveloper && <QuotationDeveloperCell name={record.developerName} />}
                    <QuotationListMoneyCells
                      income={record.income}
                      expense={record.expense}
                      gp={record.gp}
                      labourCost={record.labourCost}
                      projectReturn={record.projectReturn}
                      moneyColumns="actual"
                    />
                    <td className="px-4 py-3 whitespace-nowrap">
                      <PitchingStatusBadge status={record.status} />
                    </td>
                    <ProjectListActionCell record={record} onEdit={onEdit} />
                  </tr>
                ))}
              {sorted.length === 0 && (
                <tr>
                  <td colSpan={QUOTATION_PROJECT_LIST_COLUMN_COUNT + (showDeveloper ? 1 : 0)} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                    沒有找到符合條件的 Project 紀錄
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function ProjectModule() {
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const { allowedTypes, moduleId } = useQuotationSection();
  const sectionKicker = moduleId === 'system-dev' ? '開發項目' : '市場項目';
  const { records, loading, error, lastSyncedAt, refresh, updateRecord } = useQuotationClientProjects();
  const { records: clientListRecords, addClient } = useQuotationClientList();
  const { detailId, openDetail, closeDetail } = useQuotationClientDetailId('projects');
  const selectedRecord = useMemo(
    () => (detailId ? records.find((r) => r.id === detailId) ?? null : null),
    [detailId, records],
  );
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<PitchingRecord | null>(null);
  const { options: staffOptions } = useActiveStaffOptions([
    editingRecord?.mainPmId,
    selectedRecord?.mainPmId,
  ]);

  const projectRecords = useMemo(
    () => filterBySectionProjectTypes(records.filter(isProjectPageRecord), allowedTypes),
    [records, allowedTypes],
  );

  const pitchingClientOptions = useMemo(
    () => clientListRecords.map(toQuotationClientSelectOption),
    [clientListRecords],
  );

  useEffect(() => {
    if (!selectedRecord) return;
    if (readQuotationClientPage() === quotationProjectSubModule(selectedRecord.status)) return;
    openQuotationProjectDetail(selectedRecord.id, selectedRecord.status);
  }, [selectedRecord]);

  const handleView = (record: PitchingRecord) => {
    if (openQuotationProjectDetail(record.id, record.status)) return;
    if (isProjectPageRecord(record)) openDetail(record.id);
  };

  const openEditModal = (record: PitchingRecord) => {
    setEditingRecord(record);
    setFormModalOpen(true);
  };

  const closeFormModal = () => {
    setFormModalOpen(false);
    setEditingRecord(null);
  };

  const handleFormSubmit = async (form: PitchingFormValues) => {
    if (!editingRecord) return;
    const selectedStaff = staffOptions.find((s) => s.value === form.mainPmId);
    const payload = {
      ...pitchingFormToUpdate(form),
      projectTypeId: form.projectTypeId,
      assignedPmName: selectedStaff?.label || '',
      mainPmName: selectedStaff?.label || undefined,
    };
    const { error: saveErr } = await updateRecord(editingRecord.id, payload);
    if (saveErr) {
      toast.error(`儲存失敗：${saveErr.message}`);
      return;
    }
    closeFormModal();
    toast.success('Project 已更新');
  };

  const handleSaveRecord = async (id: string, data: QuotationClientProjectUpdate) => {
    const result = await updateRecord(id, data);
    if (!result.error) {
      await refresh();
    }
    return result;
  };

  const formModal = (
    <PitchingFormModal
      isOpen={formModalOpen}
      onClose={closeFormModal}
      onSubmit={handleFormSubmit}
      clientOptions={pitchingClientOptions}
      staffOptions={staffOptions}
      initialRecord={editingRecord}
      onCreateClient={addClient}
    />
  );

  if (detailId) {
    if (loading && !selectedRecord) {
      return <div className="text-[13px] text-muted-foreground py-12 text-center">載入中…</div>;
    }
    if (!selectedRecord) {
      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={closeDetail}
            className="flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft size={14} /> 返回 Project 列表
          </button>
          <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">
            找不到此 Project 紀錄（id: {detailId}）
          </div>
        </div>
      );
    }
    return (
      <>
        <PitchingDetail
          record={selectedRecord}
          clientOptions={pitchingClientOptions}
          onBack={closeDetail}
          onEdit={() => openEditModal(selectedRecord)}
          onSave={handleSaveRecord}
        />
        {formModal}
      </>
    );
  }

  return (
    <div className="space-y-6">
      {isModern ? (
        <PageHero
          kicker={sectionKicker}
          title="Project"
          badge={lastSyncedAt ? `最後更新 ${new Date(lastSyncedAt).toLocaleString('zh-HK', { hour12: false })}` : undefined}
          description="顯示狀態為「已確認」或「已結案」的專案，預設只顯示已確認（與 Pitching 共用 quotation_client_project 資料表）。"
        />
      ) : (
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-[22px] font-bold">Project</h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            顯示狀態為「已確認」或「已結案」的專案，預設只顯示已確認（與 Pitching 共用 quotation_client_project 資料表）。
          </p>
          {lastSyncedAt && (
            <p className="text-[11px] text-muted-foreground mt-1">
              最後更新：{new Date(lastSyncedAt).toLocaleString('zh-HK', { hour12: false })}
            </p>
          )}
        </div>
      </div>
      )}

      {error && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">
          載入失敗：{error}
        </div>
      )}

      {loading ? (
        <div className="text-[13px] text-muted-foreground py-12 text-center">載入中…</div>
      ) : (
        <ProjectList
          records={projectRecords}
          onView={handleView}
          onEdit={openEditModal}
        />
      )}

      {formModal}
    </div>
  );
}
