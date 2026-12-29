import { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { CrudModal } from '@/components/ui/crud-modal';
import { Button } from '@/components/ui/button';
import { CurrencyPicker, StoredHkdHint } from '@/components/ui/currency-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  PITCHING_CURRENCY,
  optionalIsoDate,
  pitchingStatusConfig,
  type PitchingExpenseItem,
  type PitchingRecord,
  type PitchingStatus,
} from '@/data/pitchingData';
import {
  DEFAULT_CURRENCY,
  convertMoneyInput,
  formatMoney,
  moneyInputFromHkd,
  toHkd,
  type SystemCurrency,
} from '@/lib/currency';
import {
  hasQualifyingQuotationDoc,
  missingConfirmedFields,
  missingFollowingUpFields,
} from '@/lib/clientProjectStatus';
import {
  SIGNED_QUOTATION_CONTRACT_DOC_TYPE_ID,
  addDaysIso,
  contractDatesFromProject,
  isQuotationListDocType,
  signedContractProjectDates,
  validateContractDates,
  validateQuotationDocDates,
} from '@/lib/quotationDocs';
import { isBwtSystemOrWebProjectType } from '@/lib/quotationProjectTypes';
import { fetchProjectSignedPdf } from '@/lib/quoteEsignApi';
import { useQuotationDocs } from '@/hooks/useQuotationDocs';
import { useQuotationDocTypes } from '@/hooks/useQuotationDocTypes';
import { useQuotationProjectTypes } from '@/hooks/useQuotationProjectTypes';
import {
  useQuotationClientProjects,
  type QuotationClientProjectUpdate,
} from '@/hooks/useQuotationClientProjects';
import {
  QuotationDocFormDialog,
  emptyQuotationDocFormDraft,
  type QuotationDocFormDraft,
} from '@/components/quotation/QuotationDocFormDialog';
import { RequiredMark } from '@/components/ui/required-mark';
import { useQuotationSection } from '@/context/QuotationSectionContext';
import { handoverDateLabel } from '@/lib/pitchingProjectForm';

function nextExpenseId() {
  return `exp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function parseDraftAmount(raw: string): number | undefined {
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

export function PitchingStatusConversionModal({
  record,
  target,
  saving,
  onClose,
  onConfirm,
}: {
  record: PitchingRecord;
  target: PitchingStatus;
  saving: boolean;
  onClose: () => void;
  onConfirm: (patch: QuotationClientProjectUpdate) => Promise<boolean>;
}) {
  const isConfirmed = target === 'confirmed';
  const { rows: docs, loading: docsLoading, addDoc } = useQuotationDocs(isConfirmed ? record.id : undefined);
  const { types } = useQuotationDocTypes();
  const { types: projectTypes } = useQuotationProjectTypes();
  const { moduleId } = useQuotationSection();
  const handoverLabel = handoverDateLabel(moduleId, record.projectTypeId, projectTypes);
  const requireContractDates =
    isConfirmed && isBwtSystemOrWebProjectType(record.projectTypeId, projectTypes);
  const { updateRecord } = useQuotationClientProjects();
  const listTypes = useMemo(
    () => types.filter((type) => isQuotationListDocType(type.id)),
    [types],
  );

  const [incomeDraft, setIncomeDraft] = useState({
    amount: record.estimatedIncome != null ? moneyInputFromHkd(record.estimatedIncome, DEFAULT_CURRENCY) : '',
    currency: DEFAULT_CURRENCY as SystemCurrency,
  });
  const [expenses, setExpenses] = useState<PitchingExpenseItem[]>(record.estimatedExpenses ?? []);
  const [expenseDraft, setExpenseDraft] = useState({
    name: '',
    amount: '',
    notes: '',
    currency: DEFAULT_CURRENCY as SystemCurrency,
  });
  const [signedDate, setSignedDate] = useState(record.signedDate ?? '');
  const [handoverDate, setHandoverDate] = useState(record.handoverDate ?? '');
  const [contractStartDate, setContractStartDate] = useState(
    () => optionalIsoDate(record.contractStartDate) ?? '',
  );
  const [contractEndDate, setContractEndDate] = useState(
    () => optionalIsoDate(record.contractEndDate) ?? '',
  );
  const [docDialogOpen, setDocDialogOpen] = useState(false);
  const [docDraft, setDocDraft] = useState<QuotationDocFormDraft>(() => ({
    ...emptyQuotationDocFormDraft(),
    projectId: record.id,
    docTypeId: listTypes[0]?.id ?? '',
  }));
  const [docSaving, setDocSaving] = useState(false);

  const qualifyingDocs = docs.filter((doc) => isQuotationListDocType(doc.docTypeId));
  const parsedAmount = parseDraftAmount(incomeDraft.amount);
  const parsedIncome = parsedAmount == null ? undefined : toHkd(parsedAmount, incomeDraft.currency);
  const draftRecord = {
    estimatedIncome: parsedIncome,
    estimatedExpenses: expenses,
    signedDate,
    handoverDate,
    contractStartDate,
    contractEndDate,
  };

  const addExpense = () => {
    const parsed = parseDraftAmount(expenseDraft.amount);
    if (!expenseDraft.name.trim() || parsed == null) {
      toast.error('請填寫費用名稱與有效金額');
      return;
    }
    setExpenses((prev) => [
      ...prev,
      {
        id: nextExpenseId(),
        name: expenseDraft.name.trim(),
        amount: toHkd(parsed, expenseDraft.currency),
        currency: PITCHING_CURRENCY,
        notes: expenseDraft.notes.trim() || undefined,
      },
    ]);
    setExpenseDraft({ name: '', amount: '', notes: '', currency: DEFAULT_CURRENCY });
  };

  const openDocDialog = () => {
    setDocDraft({
      ...emptyQuotationDocFormDraft(),
      projectId: record.id,
      docTypeId: listTypes[0]?.id ?? '',
      ...contractDatesFromProject(
        requireContractDates ? { contractStartDate, contractEndDate } : record,
      ),
    });
    setDocDialogOpen(true);
  };

  const handleDocSave = async () => {
    const docTypeId = docDraft.docTypeId.trim();
    if (!docTypeId) {
      toast.error('請選擇文件類型');
      return;
    }
    if (!docDraft.file) {
      toast.error('請選擇檔案');
      return;
    }
    const dateError = validateQuotationDocDates(docDraft.documentDate, docDraft.expiryDate);
    if (dateError) {
      toast.error(dateError);
      return;
    }
    const contractPatch = signedContractProjectDates(docDraft);
    const contractError = contractPatch
      ? validateContractDates(contractPatch.contractStartDate, contractPatch.contractEndDate)
      : null;
    if (contractError) {
      toast.error(contractError);
      return;
    }
    setDocSaving(true);
    const { error } = await addDoc({
      docTypeId,
      fileName: docDraft.file.name,
      fileUrl: '',
      storagePath: '',
      documentDate: docDraft.documentDate,
      expiryDate: docDraft.expiryDate,
      file: docDraft.file,
    });
    if (error) {
      setDocSaving(false);
      toast.error(`上傳失敗：${error.message}`);
      return;
    }
    if (contractPatch) {
      setContractStartDate(optionalIsoDate(contractPatch.contractStartDate) ?? '');
      setContractEndDate(optionalIsoDate(contractPatch.contractEndDate) ?? '');
      const { error: projectErr } = await updateRecord(record.id, contractPatch);
      setDocSaving(false);
      if (projectErr) {
        toast.error(`文件已儲存，但合約日期更新失敗：${projectErr.message}`);
        return;
      }
    } else {
      setDocSaving(false);
    }
    toast.success('已上傳文件');
    setDocDialogOpen(false);
  };

  const importSignedQuote = async () => {
    if (docSaving) return;
    setDocSaving(true);
    try {
      const ticket = await fetchProjectSignedPdf(record.id);
      if (!ticket) {
        toast.error('這個專案還沒有雙方已簽署的報價 PDF');
        return;
      }
      const response = await fetch(ticket.url);
      if (!response.ok) throw new Error('下載留檔 PDF 失敗');
      const file = new File([await response.blob()], ticket.file_name, { type: 'application/pdf' });
      const documentDate = new Date().toISOString().slice(0, 10);
      const expiryDate = /^\d{4}-\d{2}-\d{2}$/.test(ticket.quote_date) ? addDaysIso(ticket.quote_date, 30) : '';
      const { error } = await addDoc({
        docTypeId: SIGNED_QUOTATION_CONTRACT_DOC_TYPE_ID,
        fileName: file.name,
        fileUrl: '',
        storagePath: '',
        documentDate,
        expiryDate,
        file,
      });
      if (error) throw new Error(error.message);
      toast.success('已帶入已簽署報價單');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '帶入失敗');
    } finally {
      setDocSaving(false);
    }
  };

  const handleConfirm = async () => {
    if (isConfirmed) {
      const missing = missingConfirmedFields(draftRecord, docs, { requireContractDates });
      if (missing.includes('estimated_income')) {
        toast.error('請填寫預計收入');
        return;
      }
      if (missing.includes('estimated_expenses')) {
        toast.error('請至少新增一筆預計支出');
        return;
      }
      if (missing.includes('signed_date')) {
        toast.error('請選擇簽約日期');
        return;
      }
      if (missing.includes('handover_date')) {
        toast.error(`請選擇${handoverLabel}`);
        return;
      }
      if (missing.includes('contract_start_date')) {
        toast.error('請選擇合約開始日期');
        return;
      }
      if (missing.includes('contract_end_date')) {
        toast.error('請選擇合約結束日期');
        return;
      }
      if (requireContractDates) {
        const contractError = validateContractDates(contractStartDate, contractEndDate);
        if (contractError) {
          toast.error(contractError);
          return;
        }
      }
      if (missing.includes('quotation_doc') || !hasQualifyingQuotationDoc(docs)) {
        toast.error('請上傳至少一份報價單或已簽署報價單／合約');
        return;
      }
      const ok = await onConfirm({
        status: target,
        estimatedIncome: parsedIncome,
        estimatedExpenses: expenses,
        signedDate,
        handoverDate,
        ...(requireContractDates
          ? {
              contractStartDate: optionalIsoDate(contractStartDate),
              contractEndDate: optionalIsoDate(contractEndDate),
            }
          : {}),
      });
      if (ok) onClose();
      return;
    }

    const missing = missingFollowingUpFields(draftRecord);
    if (missing.includes('estimated_income')) {
      toast.error('請填寫預計收入');
      return;
    }
    if (missing.includes('estimated_expenses')) {
      toast.error('請至少新增一筆預計支出');
      return;
    }
    const ok = await onConfirm({
      status: target,
      estimatedIncome: parsedIncome,
      estimatedExpenses: expenses,
    });
    if (ok) onClose();
  };

  const title = `轉為${pitchingStatusConfig[target].label}`;
  const showBudget = !isConfirmed || missingFollowingUpFields(record).length > 0;

  return (
    <>
      <CrudModal
        isOpen
        onClose={onClose}
        title={title}
        size={isConfirmed ? 'lg' : 'md'}
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
              取消
            </Button>
            <Button
              type="button"
              className="bg-teal-600 hover:bg-teal-700 text-white"
              disabled={saving || (isConfirmed && docsLoading)}
              onClick={() => void handleConfirm()}
            >
              {saving ? '儲存中…' : '確認轉換'}
            </Button>
          </div>
        }
      >
        <div className="space-y-5">
          <p className="text-[13px] text-muted-foreground">
            {isConfirmed
              ? requireContractDates
                ? `確認項目前請補齊預計收支、簽約／${handoverLabel}、合約開始／結束日期，以及至少一份報價單或已簽署報價單／合約。`
                : `確認項目前請補齊預計收支、簽約／${handoverLabel}，以及至少一份報價單或已簽署報價單／合約。`
              : '跟進中前請補齊預計收入與至少一筆預計支出。'}
          </p>

          {showBudget && (
            <div className="space-y-4">
              <div className="space-y-3">
                <Label className="text-[12px]">預計收入<RequiredMark /></Label>
                <CurrencyPicker
                  value={incomeDraft.currency}
                  onChange={(currency) =>
                    setIncomeDraft((prev) => ({
                      ...prev,
                      currency,
                      amount: convertMoneyInput(prev.amount, prev.currency, currency),
                    }))
                  }
                  disabled={saving}
                />
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={incomeDraft.amount}
                  onChange={(e) => setIncomeDraft((prev) => ({ ...prev, amount: e.target.value }))}
                  placeholder="20000"
                  className="h-9 text-[13px]"
                  disabled={saving}
                />
                <StoredHkdHint amount={parsedAmount ?? null} currency={incomeDraft.currency} />
              </div>
              <div className="space-y-2">
                <Label className="text-[12px]">預計支出<RequiredMark /></Label>
                {expenses.length === 0 ? (
                  <p className="text-[12px] text-muted-foreground">尚無費用項目，請新增至少一筆。</p>
                ) : (
                  <div className="space-y-2">
                    {expenses.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 rounded-md border border-border/60 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium truncate">{item.name}</p>
                          {item.notes && (
                            <p className="text-[11px] text-muted-foreground truncate">{item.notes}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[13px] tabular-nums">
                            {formatMoney(item.amount, PITCHING_CURRENCY)}
                          </span>
                          <button
                            type="button"
                            onClick={() => setExpenses((prev) => prev.filter((row) => row.id !== item.id))}
                            className="p-1 rounded hover:bg-rose-50 text-muted-foreground hover:text-rose-600"
                            title="刪除"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <CurrencyPicker
                  value={expenseDraft.currency}
                  onChange={(currency) =>
                    setExpenseDraft((prev) => ({
                      ...prev,
                      currency,
                      amount: convertMoneyInput(prev.amount, prev.currency, currency),
                    }))
                  }
                  disabled={saving}
                />
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_120px_1fr_auto] gap-2">
                  <Input
                    value={expenseDraft.name}
                    onChange={(e) => setExpenseDraft((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="費用名稱"
                    className="h-9 text-[13px]"
                    disabled={saving}
                  />
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={expenseDraft.amount}
                    onChange={(e) => setExpenseDraft((prev) => ({ ...prev, amount: e.target.value }))}
                    placeholder="金額"
                    className="h-9 text-[13px]"
                    disabled={saving}
                  />
                  <Input
                    value={expenseDraft.notes}
                    onChange={(e) => setExpenseDraft((prev) => ({ ...prev, notes: e.target.value }))}
                    placeholder="備註（選填）"
                    className="h-9 text-[13px]"
                    disabled={saving}
                  />
                  <Button type="button" variant="secondary" className="h-9 gap-1" onClick={addExpense} disabled={saving}>
                    <Plus size={13} /> 新增
                  </Button>
                </div>
                <StoredHkdHint
                  amount={parseDraftAmount(expenseDraft.amount) ?? null}
                  currency={expenseDraft.currency}
                />
              </div>
            </div>
          )}

          {isConfirmed && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label className="text-[12px]">簽約日期<RequiredMark /></Label>
                  <Input
                    type="date"
                    value={signedDate}
                    onChange={(e) => setSignedDate(e.target.value)}
                    className="mt-1 h-9 text-[13px]"
                    disabled={saving}
                  />
                </div>
                <div>
                  <Label className="text-[12px]">{handoverLabel}<RequiredMark /></Label>
                  <Input
                    type="date"
                    value={handoverDate}
                    onChange={(e) => setHandoverDate(e.target.value)}
                    className="mt-1 h-9 text-[13px]"
                    disabled={saving}
                  />
                </div>
              </div>
              {requireContractDates && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label className="text-[12px]">合約開始日期<RequiredMark /></Label>
                    <Input
                      type="date"
                      value={contractStartDate}
                      onChange={(e) => setContractStartDate(e.target.value)}
                      className="mt-1 h-9 text-[13px]"
                      disabled={saving}
                    />
                  </div>
                  <div>
                    <Label className="text-[12px]">合約結束日期<RequiredMark /></Label>
                    <Input
                      type="date"
                      value={contractEndDate}
                      onChange={(e) => setContractEndDate(e.target.value)}
                      className="mt-1 h-9 text-[13px]"
                      disabled={saving}
                    />
                  </div>
                </div>
              )}
              <div className="space-y-2">
                <Label className="text-[12px]">報價單 / 已簽署報價單／合約<RequiredMark /></Label>
                {docsLoading ? (
                  <p className="text-[12px] text-muted-foreground">載入文件中…</p>
                ) : qualifyingDocs.length > 0 ? (
                  <ul className="space-y-1.5">
                    {qualifyingDocs.map((doc) => (
                      <li
                        key={doc.id}
                        className="text-[13px] rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800"
                      >
                        {doc.docTypeDisplay || '文件'} · {doc.fileName}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[12px] text-muted-foreground">
                    尚未有符合的報價文件，請先上傳一份報價單或已簽署報價單／合約。
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" className="h-9" onClick={openDocDialog} disabled={saving}>
                  上傳文件
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="h-9"
                  disabled={saving || docsLoading || docSaving}
                  onClick={() => void importSignedQuote()}
                >
                  從系統帶入已簽署報價單
                </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </CrudModal>

      {isConfirmed && (
        <QuotationDocFormDialog
          isOpen={docDialogOpen}
          onClose={() => setDocDialogOpen(false)}
          editing={null}
          draft={docDraft}
          onDraftChange={setDocDraft}
          types={listTypes}
          saving={docSaving}
          onSave={() => void handleDocSave()}
        />
      )}
    </>
  );
}
