import { useMemo, useState } from 'react';
import { Pencil, Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import { quotationTypes as seedQuotationTypes } from '@/data/quotationData';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { CrudModal } from '@/components/ui/crud-modal';
import { PageFilterResultBar } from '@/components/layout/PageControls';
import { RequiredMark } from '@/components/ui/required-mark';
import { cn } from '@/lib/utils';

interface QuotationTypeRow {
  id: string;
  name: string;
  nameEn: string;
  servicesCount: number;
  isActive: boolean;
}

type TypeForm = {
  name: string;
  nameEn: string;
  isActive: boolean;
};

const emptyForm = (): TypeForm => ({
  name: '',
  nameEn: '',
  isActive: true,
});

function seedRows(): QuotationTypeRow[] {
  return seedQuotationTypes.map((type) => ({
    id: type.id,
    name: type.name,
    nameEn: type.nameEn,
    servicesCount: type.defaultServices.length,
    isActive: type.isActive,
  }));
}

export function QuotationSettingsPage() {
  const [quotationTypes, setQuotationTypes] = useState<QuotationTypeRow[]>(seedRows);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<QuotationTypeRow | null>(null);
  const [form, setForm] = useState<TypeForm>(emptyForm());

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return quotationTypes.filter((type) =>
      !q
      || type.name.toLowerCase().includes(q)
      || type.nameEn.toLowerCase().includes(q),
    );
  }, [quotationTypes, search]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setModalOpen(true);
  };

  const openEdit = (type: QuotationTypeRow) => {
    setEditing(type);
    setForm({
      name: type.name,
      nameEn: type.nameEn,
      isActive: type.isActive,
    });
    setModalOpen(true);
  };

  const handleSave = () => {
    const name = form.name.trim();
    const nameEn = form.nameEn.trim();
    if (!name || !nameEn) {
      toast.error('請輸入中文及英文名稱');
      return;
    }
    if (editing) {
      setQuotationTypes((prev) =>
        prev.map((type) =>
          type.id === editing.id ? { ...type, name, nameEn, isActive: form.isActive } : type,
        ),
      );
      toast.success('已更新報價類型');
    } else {
      setQuotationTypes((prev) => [
        ...prev,
        {
          id: `qt${Date.now()}`,
          name,
          nameEn,
          servicesCount: 0,
          isActive: form.isActive,
        },
      ]);
      toast.success('已新增報價類型');
    }
    setModalOpen(false);
    setEditing(null);
  };

  const handleToggleActive = (type: QuotationTypeRow) => {
    setQuotationTypes((prev) =>
      prev.map((item) => (item.id === type.id ? { ...item, isActive: !item.isActive } : item)),
    );
    toast.success(type.isActive ? '已停用報價類型' : '已啟用報價類型');
  };

  return (
    <div className="space-y-5">
      <div className="page-filter-controls flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 max-w-[280px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜尋中文或英文名稱…"
            className="w-full pl-9 pr-3 py-2 border border-border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600 bg-white"
          />
        </div>
        <Button size="sm" className="ml-auto bg-teal-600 hover:bg-teal-700 text-white" onClick={openCreate}>
          <Plus size={14} className="mr-1.5" />
          新增報價類型
        </Button>
      </div>
      <PageFilterResultBar
        filteredCount={filtered.length}
        totalCount={quotationTypes.length}
        onReset={() => setSearch('')}
      />

      <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card overflow-hidden">
        <table className="w-full text-[13px]">
          <thead className="bg-muted/30">
            <tr>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">中文名稱</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">英文名稱</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">預設服務項目</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">狀態</th>
              <th className="text-right px-4 py-2.5 font-medium text-muted-foreground">操作</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                  {search.trim() ? '沒有符合的報價類型' : '尚未建立報價類型。請按「新增報價類型」。'}
                </td>
              </tr>
            )}
            {filtered.map((type) => (
              <tr key={type.id} className="border-t border-border/50 hover:bg-muted/10 transition-colors duration-200">
                <td className="px-4 py-3 font-medium">{type.name}</td>
                <td className="px-4 py-3 text-muted-foreground">{type.nameEn}</td>
                <td className="px-4 py-3 tabular-nums">{type.servicesCount} 項</td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={type.isActive}
                      onCheckedChange={() => handleToggleActive(type)}
                    />
                    <span className={cn('text-[12px]', type.isActive ? 'text-teal-700' : 'text-amber-700')}>
                      {type.isActive ? '啟用' : '停用'}
                    </span>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(type)}
                      className="p-1 hover:bg-muted rounded transition-colors"
                      title="編輯"
                    >
                      <Pencil size={12} className="text-teal-600" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <CrudModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? '編輯報價類型' : '新增報價類型'}
        size="sm"
      >
        <div className="space-y-4">
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1">
              中文名稱
              <RequiredMark />
            </label>
            <Input
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="如：網站設計"
              className="h-9 text-[13px]"
            />
          </div>
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1">
              英文名稱
              <RequiredMark />
            </label>
            <Input
              value={form.nameEn}
              onChange={(e) => setForm((prev) => ({ ...prev, nameEn: e.target.value }))}
              placeholder="如：Web Design"
              className="h-9 text-[13px]"
            />
          </div>
          <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5">
            <div>
              <div className="text-[13px] font-medium">狀態</div>
              <div className="text-[11px] text-muted-foreground">
                {form.isActive ? '啟用中，可在報價選用' : '已停用，不會出現在新的選單'}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className={cn('text-[12px] font-medium', form.isActive ? 'text-teal-700' : 'text-amber-700')}>
                {form.isActive ? '啟用' : '停用'}
              </span>
              <Switch
                checked={form.isActive}
                onCheckedChange={(checked) => setForm((prev) => ({ ...prev, isActive: checked }))}
              />
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              取消
            </Button>
            <Button
              className="bg-teal-600 hover:bg-teal-700 text-white"
              disabled={!form.name.trim() || !form.nameEn.trim()}
              onClick={handleSave}
            >
              儲存
            </Button>
          </div>
        </div>
      </CrudModal>
    </div>
  );
}
