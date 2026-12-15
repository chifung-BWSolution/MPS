import { useMemo, useState } from 'react';
import { ExternalLink, FileSignature, FileText, FolderOpen, Pencil, Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import { AppLink } from '@/components/AppLink';
import { useQuotationClientProjects } from '@/hooks/useQuotationClientProjects';
import { useQuotationDocTypes } from '@/hooks/useQuotationDocTypes';
import { useQuotationDocsList } from '@/hooks/useQuotationDocs';
import {
  COMPLETION_PHOTO_DOC_TYPE_ID,
  contractDatesFromProject,
  formatDocDate,
  formatFileSize,
  isImageDoc,
  quotationDocExpiryStatus,
  signedContractProjectDates,
  toQuotationClientProjectSelectOptions,
  validateContractDates,
  validateQuotationDocDates,
  type QuotationListDoc,
} from '@/lib/quotationDocs';
import { buildQuotationProjectHref } from '@/lib/quotationProjectNavigation';
import { pitchingStatusConfig } from '@/data/pitchingData';
import { useQuotationSection } from '@/context/QuotationSectionContext';
import { filterBySectionProjectTypes } from '@/lib/quotationSectionScope';
import {
  QuotationDocFormDialog,
  emptyQuotationDocFormDraft,
  type QuotationDocFormDraft,
} from '@/components/quotation/QuotationDocFormDialog';
import { QuotationOnlineQuotesTab } from '@/components/quotation/QuotationOnlineQuotesTab';

function expiryBadge(status: ReturnType<typeof quotationDocExpiryStatus>) {
  if (status === 'expired') return { label: '已過期', className: 'bg-rose-50 text-rose-700' };
  if (status === 'expiring') return { label: '即將到期', className: 'bg-amber-50 text-amber-800' };
  return null;
}

export function QuotationDocsList() {
  const { layoutTheme } = useApp();
  const { allowedTypes, moduleId } = useQuotationSection();
  const { rows, loading, error, addDoc, updateDoc } = useQuotationDocsList();
  const { types } = useQuotationDocTypes();
  const { records: projects, loading: projectsLoading, updateRecord } = useQuotationClientProjects();
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<QuotationListDoc | null>(null);
  const [draft, setDraft] = useState<QuotationDocFormDraft>(emptyQuotationDocFormDraft());
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<'online' | 'docs'>('online');
  const [onlineCount, setOnlineCount] = useState<number | null>(null);

  const typeById = useMemo(() => new Map(types.map((type) => [type.id, type])), [types]);

  const dialogTypes = useMemo(() => {
    const active = types.filter((type) => type.isActive && type.id !== COMPLETION_PHOTO_DOC_TYPE_ID);
    if (
      draft.docTypeId &&
      draft.docTypeId !== COMPLETION_PHOTO_DOC_TYPE_ID &&
      !active.some((type) => type.id === draft.docTypeId)
    ) {
      const current = typeById.get(draft.docTypeId);
      if (current) return [current, ...active];
    }
    return active;
  }, [draft.docTypeId, typeById, types]);

  const scopedProjects = useMemo(
    () => filterBySectionProjectTypes(projects, allowedTypes),
    [projects, allowedTypes],
  );
  const outOfScopeProjectIds = useMemo(() => {
    const scopedIds = new Set(scopedProjects.map((project) => project.id));
    return new Set(projects.filter((project) => !scopedIds.has(project.id)).map((project) => project.id));
  }, [projects, scopedProjects]);
  const docsCount = useMemo(
    () => rows.filter((row) => !outOfScopeProjectIds.has(row.quotationClientProjectId)).length,
    [rows, outOfScopeProjectIds],
  );

  const projectOptions = useMemo(
    () =>
      toQuotationClientProjectSelectOptions(
        scopedProjects,
        editing
          ? {
              id: editing.quotationClientProjectId,
              displayName: editing.projectDisplayName,
              clientName: editing.projectClientName,
            }
          : null,
      ),
    [editing, scopedProjects],
  );

  const typeOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: { id: string; display: string }[] = [];
    for (const row of rows) {
      if (outOfScopeProjectIds.has(row.quotationClientProjectId)) continue;
      if (!row.docTypeId || seen.has(row.docTypeId)) continue;
      seen.add(row.docTypeId);
      options.push({
        id: row.docTypeId,
        display: typeById.get(row.docTypeId)?.display || row.docTypeDisplay || '—',
      });
    }
    return options;
  }, [rows, typeById, outOfScopeProjectIds]);

  const filtered = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (outOfScopeProjectIds.has(row.quotationClientProjectId)) return false;
      if (typeFilter !== 'all' && row.docTypeId !== typeFilter) return false;
      if (!query) return true;
      return (
        row.fileName.toLowerCase().includes(query) ||
        row.projectDisplayName.toLowerCase().includes(query) ||
        row.projectClientName.toLowerCase().includes(query) ||
        row.docTypeDisplay.toLowerCase().includes(query)
      );
    });
  }, [rows, searchQuery, typeFilter, outOfScopeProjectIds]);

  const openCreate = () => {
    setEditing(null);
    setDraft(emptyQuotationDocFormDraft());
    setModalOpen(true);
  };

  const openEdit = (row: QuotationListDoc) => {
    setEditing(row);
    const project = projects.find((item) => item.id === row.quotationClientProjectId);
    setDraft({
      projectId: row.quotationClientProjectId,
      docTypeId: row.docTypeId,
      documentDate: row.documentDate ?? '',
      expiryDate: row.expiryDate ?? '',
      file: null,
      ...contractDatesFromProject(project),
    });
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditing(null);
    setDraft(emptyQuotationDocFormDraft());
  };

  const handleSave = async () => {
    const projectId = draft.projectId.trim();
    if (!projectId) {
      toast.error('請選擇客戶項目');
      return;
    }
    const docTypeId = draft.docTypeId.trim();
    if (!docTypeId) {
      toast.error('請選擇文件類型');
      return;
    }
    if (!editing && !draft.file) {
      toast.error('請選擇檔案');
      return;
    }
    const dateError = validateQuotationDocDates(draft.documentDate, draft.expiryDate);
    if (dateError) {
      toast.error(dateError);
      return;
    }
    const contractPatch = signedContractProjectDates(draft);
    const contractError = contractPatch
      ? validateContractDates(contractPatch.contractStartDate, contractPatch.contractEndDate)
      : null;
    if (contractError) {
      toast.error(contractError);
      return;
    }

    setSaving(true);
    if (editing) {
      const { error: saveErr } = await updateDoc(editing.id, {
        projectId,
        docTypeId,
        documentDate: draft.documentDate,
        expiryDate: draft.expiryDate,
        file: draft.file ?? undefined,
      });
      if (saveErr) {
        setSaving(false);
        toast.error(`更新失敗：${saveErr.message}`);
        return;
      }
    } else if (draft.file) {
      const { error: addErr } = await addDoc({
        projectId,
        docTypeId,
        fileName: draft.file.name,
        fileUrl: '',
        storagePath: '',
        documentDate: draft.documentDate,
        expiryDate: draft.expiryDate,
        file: draft.file,
      });
      if (addErr) {
        setSaving(false);
        toast.error(`新增失敗：${addErr.message}`);
        return;
      }
    }
    if (contractPatch) {
      const { error: projectErr } = await updateRecord(projectId, contractPatch);
      setSaving(false);
      if (projectErr) {
        toast.error(`文件已儲存，但合約日期更新失敗：${projectErr.message}`);
        return;
      }
    } else {
      setSaving(false);
    }
    toast.success(editing ? '已更新文件' : '已上傳文件');
    closeModal();
  };

  return (
    <div className="space-y-6">
      {layoutTheme === 'modern' ? (
        <PageHero
          kicker={moduleId === 'system-dev' ? '開發項目 · 報價與財務' : '市場項目 · 報價與財務'}
          title="報價單列表"
          description="管理線上報價單與已上傳的報價單文件，全部連結到客戶項目。"
        />
      ) : (
        <div>
          <h1 className="text-[32px] font-bold tracking-tight">報價單列表</h1>
          <p className="text-[14px] text-muted-foreground mt-1">
            管理線上報價單與已上傳的報價單文件，全部連結到客戶項目。
          </p>
        </div>
      )}

      <div role="tablist" aria-label="報價單類型分頁" className="inline-flex w-fit items-center gap-1 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-1 shadow-card">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'online'}
          onClick={() => setActiveTab('online')}
          className={cn(
            'inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-[13px] font-semibold transition-colors',
            activeTab === 'online' ? 'bg-[#0d1a2d] text-white' : 'text-slate-500 hover:bg-slate-50 hover:text-[#0d1a2d]',
          )}
        >
          線上報價單
          <span className={cn('inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold leading-4 tabular-nums', activeTab === 'online' ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-600')}>
            {onlineCount == null ? '…' : onlineCount}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'docs'}
          onClick={() => setActiveTab('docs')}
          className={cn(
            'inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-[13px] font-semibold transition-colors',
            activeTab === 'docs' ? 'bg-[#0d1a2d] text-white' : 'text-slate-500 hover:bg-slate-50 hover:text-[#0d1a2d]',
          )}
        >
          已上傳文件
          <span className={cn('inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold leading-4 tabular-nums', activeTab === 'docs' ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-600')}>
            {docsCount}
          </span>
        </button>
      </div>

      {activeTab === 'online' ? (
        <QuotationOnlineQuotesTab moduleId={moduleId} onCountChange={setOnlineCount} />
      ) : (
        <>
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-2 px-3 py-1.5 border border-border rounded-md text-sm flex-1 max-w-[280px] bg-white">
          <Search size={14} className="text-muted-foreground" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="bg-transparent border-none outline-none text-sm w-full placeholder:text-muted-foreground"
            placeholder="搜尋檔案、項目或客戶..."
            aria-label="搜尋報價單"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="篩選文件類型"
          className="px-3 py-1.5 border border-border rounded-md text-[13px] bg-white"
        >
          <option value="all">所有類型</option>
          {typeOptions.map((type) => (
            <option key={type.id} value={type.id}>
              {type.display}
            </option>
          ))}
        </select>
        <span className="text-[12px] text-muted-foreground">共 {filtered.length} 份</span>
        <AppLink
          module="tools-center"
          subModule="quote-esign"
          className="ml-auto flex items-center gap-1.5 px-3 py-2 border border-border rounded-md text-[13px] font-medium text-emerald-700 no-underline hover:bg-emerald-50 transition-colors"
          title="集中處理已發出報價的簽署與待辦"
        >
          <FileSignature size={14} /> 報價簽署台
        </AppLink>
        <button
          type="button"
          onClick={openCreate}
          className="flex items-center gap-1.5 px-3 py-2 bg-teal-600 text-white rounded-md text-[13px] font-medium hover:bg-teal-700 transition-colors active:scale-[0.97]"
        >
          <Plus size={14} /> 新增文件
        </button>
      </div>

      {error && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          無法載入報價單：{error}
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card p-10 text-center text-[13px] text-muted-foreground">
          載入報價單中…
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card p-8 text-center">
          <FolderOpen size={24} className="mx-auto text-muted-foreground/50 mb-2" />
          <p className="text-[13px] text-muted-foreground">尚未上傳報價單</p>
          <p className="text-[12px] text-muted-foreground/70 mt-1">
            按「新增文件」上傳並連結到客戶項目
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">類型</th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">檔案</th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">項目</th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">客戶</th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">文件日期</th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">到期日</th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">操作</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => {
                  const status = quotationDocExpiryStatus(row.expiryDate);
                  const badge = expiryBadge(status);
                  const projectStatus = pitchingStatusConfig[row.projectStatus as keyof typeof pitchingStatusConfig];
                  return (
                    <tr key={row.id} className="border-b border-border/50 hover:bg-muted/20">
                      <td className="px-4 py-3 text-[13px] font-medium whitespace-nowrap">
                        {typeById.get(row.docTypeId)?.display || row.docTypeDisplay || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 min-w-0">
                          {isImageDoc(row.mimeType, row.fileName) ? (
                            <img
                              src={row.fileUrl}
                              alt=""
                              className="h-9 w-9 rounded object-cover border border-border/60 bg-muted shrink-0"
                            />
                          ) : (
                            <div className="h-9 w-9 rounded bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                              <FileText size={14} />
                            </div>
                          )}
                          <div className="min-w-0">
                            <a
                              href={row.fileUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[13px] font-medium text-teal-700 hover:text-teal-800 truncate block"
                            >
                              {row.fileName}
                            </a>
                            <p className="text-[11px] text-muted-foreground">{formatFileSize(row.fileSize)}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {row.quotationClientProjectId ? (
                          <a
                            href={buildQuotationProjectHref(row.quotationClientProjectId, row.projectStatus)}
                            className="text-[13px] font-medium text-teal-700 hover:text-teal-800"
                          >
                            {row.projectDisplayName}
                          </a>
                        ) : (
                          <span className="text-[13px]">{row.projectDisplayName}</span>
                        )}
                        {projectStatus && (
                          <span className={cn('ml-2 text-[11px] font-medium px-1.5 py-0.5 rounded', projectStatus.bgColor, projectStatus.color)}>
                            {projectStatus.label}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[13px] whitespace-nowrap">{row.projectClientName}</td>
                      <td className="px-4 py-3 text-[13px] tabular-nums text-muted-foreground whitespace-nowrap">
                        {formatDocDate(row.documentDate)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] tabular-nums">{formatDocDate(row.expiryDate)}</span>
                          {badge && (
                            <span className={cn('text-[11px] font-medium px-1.5 py-0.5 rounded', badge.className)}>
                              {badge.label}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          <a
                            href={row.fileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors inline-flex"
                            aria-label={`開啟 ${row.fileName}`}
                          >
                            <ExternalLink size={13} />
                          </a>
                          <button
                            type="button"
                            onClick={() => openEdit(row)}
                            className="p-1.5 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                            aria-label={`編輯 ${row.fileName}`}
                          >
                            <Pencil size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
        </>
      )}

      <QuotationDocFormDialog
        isOpen={modalOpen}
        onClose={closeModal}
        editing={editing}
        draft={draft}
        onDraftChange={(next) => {
          if (next.projectId === draft.projectId) {
            setDraft(next);
            return;
          }
          const project = projects.find((item) => item.id === next.projectId);
          setDraft({ ...next, ...contractDatesFromProject(project) });
        }}
        types={dialogTypes}
        saving={saving}
        onSave={() => void handleSave()}
        projectSelect={{
          options: projectOptions,
          disabled: projectsLoading,
        }}
      />
    </div>
  );
}
