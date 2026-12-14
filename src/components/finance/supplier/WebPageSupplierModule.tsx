import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search, Plus, Edit } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { formatMoney } from '@/lib/currency';
import { applyLocationHash } from '@/lib/appNavigation';
import type { SupplierJumpContext } from '@/lib/supplierJump';
import { useWebPageSuppliers } from '@/hooks/useWebPageSuppliers';
import { useSupplierExpenseStats } from '@/hooks/useSupplierExpenseStats';
import { useSupplierTypes } from '@/hooks/useSupplierTypes';
import type { WebPageSupplier } from '@/types/marketingOps';
import { CrudModal } from '@/components/ui/crud-modal';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { VchannelLoginMethodPicker } from '@/components/video/VchannelLoginMethodPicker';
import { useApp } from '@/context/AppContext';
import { RequiredMark } from '@/components/ui/required-mark';

const emptyForm: Omit<WebPageSupplier, 'id'> = {
  supplierTypesId: null,
  displayName: '',
  description: '',
  companyName: '',
  contactPerson: '',
  phone: '',
  email: '',
  remarks: '',
  url: '',
  isActive: true,
  loginMethodIds: [],
  linkedLoginMethods: [],
};

export function WebPageSupplierModule({ jump = null }: { jump?: SupplierJumpContext | null }) {
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const {
    suppliers: webPageSuppliers,
    loading: suppliersLoading,
    addSupplier,
    updateSupplier,
  } = useWebPageSuppliers();
  const { types: supplierTypes } = useSupplierTypes();
  const { bySupplierId, ready: expenseStatsReady } = useSupplierExpenseStats();

  const targetName = jump?.name?.trim() ?? '';
  const [searchQuery, setSearchQuery] = useState(() => targetName);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editing, setEditing] = useState<WebPageSupplier | null>(null);
  const [form, setForm] = useState<Omit<WebPageSupplier, 'id'>>(emptyForm);
  const [saving, setSaving] = useState(false);
  const targetRowRef = useRef<HTMLTableRowElement | null>(null);

  const typeMap = useMemo(
    () => new Map(supplierTypes.map((t) => [t.id, t])),
    [supplierTypes],
  );

  const typeOptions = useMemo(
    () => supplierTypes.filter((t) => t.isActive || t.id === form.supplierTypesId || t.id === editing?.supplierTypesId),
    [supplierTypes, form.supplierTypesId, editing?.supplierTypesId],
  );

  /** 由支出頁帶入的類型名稱，用於新增時預選與提示。 */
  const jumpTypeId = useMemo(() => {
    const jumpType = jump?.type?.trim();
    if (!jumpType) return null;
    return supplierTypes.find((t) => t.displayName.trim() === jumpType)?.id ?? null;
  }, [supplierTypes, jump?.type]);

  const createDefaults = useCallback(
    (prefill: boolean): Omit<WebPageSupplier, 'id'> =>
      prefill
        ? { ...emptyForm, displayName: targetName, supplierTypesId: jumpTypeId }
        : { ...emptyForm },
    [targetName, jumpTypeId],
  );

  const filtered = webPageSuppliers.filter((s) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    const type = s.supplierTypesId ? typeMap.get(s.supplierTypesId) : undefined;
    const loginNames = (s.linkedLoginMethods ?? []).map((m) => m.displayName.toLowerCase()).join(' ');
    return (
      s.displayName.toLowerCase().includes(q) ||
      s.companyName.toLowerCase().includes(q) ||
      s.contactPerson.toLowerCase().includes(q) ||
      s.phone.toLowerCase().includes(q) ||
      s.email.toLowerCase().includes(q) ||
      s.url.toLowerCase().includes(q) ||
      (type?.displayName || '').toLowerCase().includes(q) ||
      loginNames.includes(q)
    );
  });

  const targetSupplier = targetName
    ? webPageSuppliers.find((s) => s.displayName.trim() === targetName) ?? null
    : null;
  // 查無資料時不報錯：搜尋框已帶入名稱，並提供一鍵新增（名稱、類型已預填）。
  const showNotFound = Boolean(targetName) && !suppliersLoading && !targetSupplier;

  useEffect(() => {
    if (!targetSupplier) return;
    targetRowRef.current?.scrollIntoView?.({ block: 'center' });
  }, [targetSupplier?.id]);

  const openCreate = (prefill: boolean) => {
    setForm(createDefaults(prefill));
    setShowAddModal(true);
  };

  const handleAdd = async (returnAfter = false) => {
    if (!form.displayName.trim() || !form.supplierTypesId || saving) return;
    setSaving(true);
    const { error } = await addSupplier(form);
    setSaving(false);
    if (error) {
      toast.error(`新增失敗：${error.message}`);
      return;
    }
    setForm(emptyForm);
    setShowAddModal(false);
    toast.success('已新增供應商');
    if (returnAfter && jump) applyLocationHash(jump.returnTo);
  };

  const handleEdit = (supplier: WebPageSupplier) => {
    setEditing({ ...supplier });
    setShowEditModal(true);
  };

  const handleSaveEdit = async (returnAfter = false) => {
    if (!editing || !editing.displayName.trim() || !editing.supplierTypesId || saving) return;
    setSaving(true);
    const error = await updateSupplier(editing.id, editing);
    setSaving(false);
    if (error) {
      toast.error(`更新失敗：${error.message}`);
      return;
    }
    setShowEditModal(false);
    setEditing(null);
    toast.success('已更新供應商，支出頁會顯示最新名稱');
    if (returnAfter && jump) applyLocationHash(jump.returnTo);
  };

  const renderFormFields = (
    data: Omit<WebPageSupplier, 'id'> | WebPageSupplier,
    onChange: (next: Omit<WebPageSupplier, 'id'> | WebPageSupplier) => void,
  ) => (
    <div className="space-y-4">
      <div>
        <label className="text-[12px] font-medium text-muted-foreground block mb-1">供應商類型<RequiredMark /></label>
        <div className="flex flex-wrap gap-2">
          {typeOptions.map((t) => {
            const selected = data.supplierTypesId === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChange({ ...data, supplierTypesId: t.id })}
                className={cn(
                  'px-3 py-1.5 rounded-md text-[13px] border transition-colors',
                  selected
                    ? 'bg-teal-600 text-white border-teal-600'
                    : 'bg-white text-foreground border-border hover:border-teal-600 hover:text-teal-700',
                )}
              >
                {t.displayName}
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <label className="text-[12px] font-medium text-muted-foreground block mb-1">顯示名稱<RequiredMark /></label>
        <Input
          value={data.displayName}
          onChange={(e) => onChange({ ...data, displayName: e.target.value })}
          className="h-9 text-[13px]"
          placeholder="例如 Yoast SEO"
        />
      </div>
      <div>
        <label className="text-[12px] font-medium text-muted-foreground block mb-1">說明</label>
        <Textarea
          value={data.description}
          onChange={(e) => onChange({ ...data, description: e.target.value })}
          className="min-h-[80px] text-[13px]"
          placeholder="供應商說明"
        />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="text-[12px] font-medium text-muted-foreground block mb-1">公司名稱</label>
          <Input
            value={data.companyName}
            onChange={(e) => onChange({ ...data, companyName: e.target.value })}
            className="h-9 text-[13px]"
          />
        </div>
        <div>
          <label className="text-[12px] font-medium text-muted-foreground block mb-1">聯絡人</label>
          <Input
            value={data.contactPerson}
            onChange={(e) => onChange({ ...data, contactPerson: e.target.value })}
            className="h-9 text-[13px]"
          />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="text-[12px] font-medium text-muted-foreground block mb-1">電話</label>
          <Input
            value={data.phone}
            onChange={(e) => onChange({ ...data, phone: e.target.value })}
            className="h-9 text-[13px]"
          />
        </div>
        <div>
          <label className="text-[12px] font-medium text-muted-foreground block mb-1">電郵</label>
          <Input
            type="email"
            value={data.email}
            onChange={(e) => onChange({ ...data, email: e.target.value })}
            className="h-9 text-[13px]"
          />
        </div>
      </div>
      <div>
        <label className="text-[12px] font-medium text-muted-foreground block mb-1">網址</label>
        <Input
          value={data.url}
          onChange={(e) => onChange({ ...data, url: e.target.value })}
          className="h-9 text-[13px]"
          placeholder="https://..."
        />
      </div>
      <div>
        <label className="text-[12px] font-medium text-muted-foreground block mb-1">登入方式</label>
        <VchannelLoginMethodPicker
          value={data.loginMethodIds ?? []}
          onChange={(loginMethodIds) => onChange({ ...data, loginMethodIds })}
        />
      </div>
      <div>
        <label className="text-[12px] font-medium text-muted-foreground block mb-1">備註</label>
        <Textarea
          value={data.remarks}
          onChange={(e) => onChange({ ...data, remarks: e.target.value })}
          className="min-h-[80px] text-[13px]"
        />
      </div>
      <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5">
        <div>
          <div className="text-[13px] font-medium">狀態</div>
          <div className="text-[11px] text-muted-foreground">
            {data.isActive ? '啟用中，可在各模組選用' : '已停用'}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={cn('text-[12px] font-medium', data.isActive ? 'text-teal-700' : 'text-amber-700')}>
            {data.isActive ? '啟用' : '停用'}
          </span>
          <Switch
            checked={data.isActive}
            onCheckedChange={(checked) => onChange({ ...data, isActive: checked })}
          />
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="m-toolbar flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 max-w-[280px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜尋名稱、公司、聯絡人、網址..."
            className="w-full pl-9 pr-3 py-2 border border-border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600 bg-white"
          />
        </div>
        <button
          onClick={() => openCreate(false)}
          className={
            isModern
              ? 'm-btn m-btn-primary ml-auto'
              : 'ml-auto flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 text-white rounded text-[12px] font-medium hover:bg-teal-700 transition-colors duration-200'
          }
        >
          <Plus size={12} /> 新增供應商
        </button>
      </div>

      {showNotFound && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12px] text-amber-900">
          <span>
            查無「{targetName}」這筆供應商，已帶入搜尋。
            {jump?.type && !jumpTypeId ? ` 請先建立「${jump.type}」類型，或改選其他類型。` : ''}
            建立後可用「儲存並返回」直接回到{jump?.returnLabel ?? '來源頁'}。
          </span>
          <button
            type="button"
            onClick={() => openCreate(true)}
            className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2.5 py-1 text-[12px] font-medium text-amber-900 transition-colors hover:bg-amber-100"
          >
            <Plus size={12} /> 新增「{targetName}」
          </button>
        </div>
      )}

      <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card overflow-hidden">
        <table className="w-full text-[13px]">
          <thead className="bg-muted/30">
            <tr>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">類型</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">顯示名稱</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">公司</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">聯絡人</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">電話</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">電郵</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">登入方式</th>
              <th className="text-right px-4 py-2.5 font-medium text-muted-foreground">項目數</th>
              <th className="text-right px-4 py-2.5 font-medium text-muted-foreground">合作金額</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">狀態</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">操作</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((supplier) => {
              const type = supplier.supplierTypesId ? typeMap.get(supplier.supplierTypesId) : undefined;
              const expenseStats = expenseStatsReady ? bySupplierId.get(supplier.id) : undefined;
              const projectCount = expenseStats?.projectCount ?? 0;
              const cooperationAmount = expenseStats?.cooperationAmount ?? 0;
              const isTarget = targetSupplier?.id === supplier.id;
              return (
                <tr
                  key={supplier.id}
                  ref={isTarget ? targetRowRef : undefined}
                  className={cn(
                    'border-t border-border/50 hover:bg-muted/10 transition-colors duration-200',
                    isTarget && 'bg-amber-50/70',
                  )}
                >
                  <td className="px-4 py-3 text-muted-foreground">{type?.displayName || '—'}</td>
                  <td className="px-4 py-3 font-medium">
                    {supplier.displayName}
                    {isTarget && (
                      <span className="ml-2 rounded-full border border-amber-200 bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                        由支出頁定位
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{supplier.companyName || '—'}</td>
                  <td className="px-4 py-3 text-muted-foreground">{supplier.contactPerson || '—'}</td>
                  <td className="px-4 py-3 text-muted-foreground">{supplier.phone || '—'}</td>
                  <td className="px-4 py-3 text-muted-foreground">{supplier.email || '—'}</td>
                  <td className="px-4 py-3 max-w-[220px]">
                    {(supplier.linkedLoginMethods ?? []).length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {supplier.linkedLoginMethods.map((method) => (
                          <span
                            key={method.id}
                            className={cn(
                              'inline-flex items-center rounded border px-1.5 py-0.5 text-[11px]',
                              method.isActive
                                ? 'border-teal-200 bg-teal-50 text-teal-800'
                                : 'border-slate-200 bg-slate-50 text-slate-600',
                            )}
                          >
                            {method.displayName}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                    {expenseStatsReady ? projectCount : '—'}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                    {expenseStatsReady ? formatMoney(cooperationAmount) : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <span className={cn('text-[12px]', supplier.isActive ? 'text-teal-700' : 'text-amber-700')}>
                      {supplier.isActive ? '啟用' : '停用'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <button onClick={() => handleEdit(supplier)} className="p-1 hover:bg-muted rounded transition-colors" title="編輯">
                        <Edit size={12} className="text-teal-600" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <div className="text-center py-8 text-[13px] text-muted-foreground">沒有符合條件的供應商</div>
        )}
      </div>

      <CrudModal isOpen={showAddModal} onClose={() => setShowAddModal(false)} title="新增供應商" size="lg">
        {renderFormFields(form, setForm)}
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => setShowAddModal(false)}>取消</Button>
          {jump?.hasReturn && (
            <Button
              variant="secondary"
              onClick={() => void handleAdd(true)}
              disabled={!form.displayName.trim() || !form.supplierTypesId || saving}
            >
              儲存並返回{jump.returnLabel}
            </Button>
          )}
          <Button
            className="bg-teal-600 hover:bg-teal-700 text-white"
            onClick={() => void handleAdd(false)}
            disabled={!form.displayName.trim() || !form.supplierTypesId || saving}
          >
            新增
          </Button>
        </div>
      </CrudModal>

      <CrudModal isOpen={showEditModal} onClose={() => setShowEditModal(false)} title="編輯供應商" size="lg">
        {editing && renderFormFields(editing, (next) => setEditing(next as WebPageSupplier))}
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => setShowEditModal(false)}>取消</Button>
          {jump?.hasReturn && (
            <Button
              variant="secondary"
              onClick={() => void handleSaveEdit(true)}
              disabled={!editing?.displayName.trim() || !editing?.supplierTypesId || saving}
            >
              儲存並返回{jump.returnLabel}
            </Button>
          )}
          <Button
            className="bg-teal-600 hover:bg-teal-700 text-white"
            onClick={() => void handleSaveEdit(false)}
            disabled={!editing?.displayName.trim() || !editing?.supplierTypesId || saving}
          >
            儲存
          </Button>
        </div>
      </CrudModal>
    </div>
  );
}
