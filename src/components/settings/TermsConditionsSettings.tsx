import { useMemo, useState } from 'react';
import { Copy, Pencil, Plus, Search, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  termsTemplates as initialTemplates,
  TermsTemplate,
  quotationTypes,
} from '@/data/quotationData';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CrudModal } from '@/components/ui/crud-modal';
import { PageFilterResultBar } from '@/components/layout/PageControls';
import { RequiredMark } from '@/components/ui/required-mark';
import { appConfirm } from '@/lib/appDialog';
import { cn } from '@/lib/utils';

type TemplateForm = {
  name: string;
  content: string;
  quotationTypeId: string;
  isDefault: boolean;
};

const emptyForm = (): TemplateForm => ({
  name: '',
  content: '',
  quotationTypeId: 'all',
  isDefault: false,
});

function typeName(typeId: string) {
  if (typeId === 'all') return '通用（所有類型適用）';
  const qt = quotationTypes.find((item) => item.id === typeId);
  return qt ? `${qt.name} (${qt.nameEn})` : '未知';
}

export function TermsConditionsSettings() {
  const [templates, setTemplates] = useState<TermsTemplate[]>(initialTemplates);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all-types');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TermsTemplate | null>(null);
  const [form, setForm] = useState<TemplateForm>(emptyForm());

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return templates.filter((template) => {
      if (typeFilter !== 'all-types' && template.quotationTypeId !== typeFilter) return false;
      if (!q) return true;
      return (
        template.name.toLowerCase().includes(q)
        || template.content.toLowerCase().includes(q)
        || typeName(template.quotationTypeId).toLowerCase().includes(q)
      );
    });
  }, [templates, search, typeFilter]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setModalOpen(true);
  };

  const openEdit = (template: TermsTemplate) => {
    setEditing(template);
    setForm({
      name: template.name,
      content: template.content,
      quotationTypeId: template.quotationTypeId,
      isDefault: template.isDefault,
    });
    setModalOpen(true);
  };

  const handleDuplicate = (template: TermsTemplate) => {
    const today = new Date().toISOString().split('T')[0];
    setTemplates((prev) => [
      ...prev,
      {
        ...template,
        id: `tt${Date.now()}`,
        name: `${template.name} (副本)`,
        isDefault: false,
        createdAt: today,
        updatedAt: today,
      },
    ]);
    toast.success('已複製條款範本');
  };

  const handleDelete = async (template: TermsTemplate) => {
    if (!(await appConfirm(`確定要刪除「${template.name}」嗎？`))) return;
    setTemplates((prev) => prev.filter((item) => item.id !== template.id));
    toast.success('已刪除條款範本');
  };

  const handleSetDefault = (template: TermsTemplate) => {
    setTemplates((prev) =>
      prev.map((item) => {
        if (item.quotationTypeId !== template.quotationTypeId) return item;
        return { ...item, isDefault: item.id === template.id };
      }),
    );
    toast.success('已設為預設條款');
  };

  const handleSave = () => {
    const name = form.name.trim();
    const content = form.content.trim();
    if (!name || !content) {
      toast.error('請輸入範本名稱及條款內容');
      return;
    }
    const today = new Date().toISOString().split('T')[0];
    if (editing) {
      setTemplates((prev) =>
        prev.map((item) => {
          if (item.id === editing.id) {
            return {
              ...item,
              name,
              content,
              quotationTypeId: form.quotationTypeId,
              isDefault: form.isDefault,
              updatedAt: today,
            };
          }
          if (form.isDefault && item.quotationTypeId === form.quotationTypeId) {
            return { ...item, isDefault: false };
          }
          return item;
        }),
      );
      toast.success('已更新條款範本');
    } else {
      const created: TermsTemplate = {
        id: `tt${Date.now()}`,
        name,
        content,
        quotationTypeId: form.quotationTypeId,
        isDefault: form.isDefault,
        createdAt: today,
        updatedAt: today,
      };
      setTemplates((prev) => {
        const next = form.isDefault
          ? prev.map((item) =>
              item.quotationTypeId === form.quotationTypeId ? { ...item, isDefault: false } : item,
            )
          : prev;
        return [...next, created];
      });
      toast.success('已新增條款範本');
    }
    setModalOpen(false);
    setEditing(null);
  };

  return (
    <div className="space-y-5">
      <div className="page-filter-controls flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 max-w-[280px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜尋範本名稱或內容…"
            className="w-full pl-9 pr-3 py-2 border border-border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600 bg-white"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="h-9 px-3 border border-border rounded-md text-[13px] bg-white focus:outline-none focus:ring-1 focus:ring-teal-600"
        >
          <option value="all-types">全部報價類型</option>
          <option value="all">通用條款</option>
          {quotationTypes.map((type) => (
            <option key={type.id} value={type.id}>
              {type.name}
            </option>
          ))}
        </select>
        <Button size="sm" className="ml-auto bg-teal-600 hover:bg-teal-700 text-white" onClick={openCreate}>
          <Plus size={14} className="mr-1.5" />
          新增條款範本
        </Button>
      </div>
      <PageFilterResultBar
        filteredCount={filtered.length}
        totalCount={templates.length}
        onReset={() => {
          setSearch('');
          setTypeFilter('all-types');
        }}
      />

      <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="bg-muted/30">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">範本名稱</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">適用報價類型</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">預設</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">更新</th>
                <th className="text-right px-4 py-2.5 font-medium text-muted-foreground">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                    {search.trim() || typeFilter !== 'all-types'
                      ? '沒有符合的條款範本'
                      : '尚未建立條款範本。請按「新增條款範本」。'}
                  </td>
                </tr>
              )}
              {filtered.map((template) => (
                <tr key={template.id} className="border-t border-border/50 hover:bg-muted/10 transition-colors duration-200">
                  <td className="px-4 py-3">
                    <div className="font-medium">{template.name}</div>
                    <div className="text-[11px] text-muted-foreground mt-0.5 line-clamp-1">{template.content}</div>
                  </td>
                  <td className="px-4 py-3">{typeName(template.quotationTypeId)}</td>
                  <td className="px-4 py-3">
                    {template.isDefault ? (
                      <span className="inline-flex items-center gap-1 text-[12px] text-amber-700">
                        <Star size={11} />
                        預設
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSetDefault(template)}
                        className="text-[12px] text-muted-foreground hover:text-amber-700"
                      >
                        設為預設
                      </button>
                    )}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground tabular-nums">{template.updatedAt}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(template)}
                        className="p-1 hover:bg-muted rounded transition-colors"
                        title="編輯"
                      >
                        <Pencil size={12} className="text-teal-600" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDuplicate(template)}
                        className="p-1 hover:bg-muted rounded transition-colors"
                        title="複製"
                      >
                        <Copy size={12} className="text-muted-foreground" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(template)}
                        className="p-1 hover:bg-muted rounded transition-colors"
                        title="刪除"
                      >
                        <Trash2 size={12} className="text-rose-500" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <CrudModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? '編輯條款範本' : '新增條款範本'}
        size="lg"
      >
        <div className="space-y-4">
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1">
              範本名稱
              <RequiredMark />
            </label>
            <Input
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="如：標準網站設計條款"
              className="h-9 text-[13px]"
            />
          </div>
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1">
              適用報價類型
              <RequiredMark />
            </label>
            <select
              value={form.quotationTypeId}
              onChange={(e) => setForm((prev) => ({ ...prev, quotationTypeId: e.target.value }))}
              className="w-full h-9 px-3 border border-border rounded-md text-[13px] bg-white focus:outline-none focus:ring-1 focus:ring-teal-600"
            >
              <option value="all">通用（所有類型適用）</option>
              {quotationTypes.map((type) => (
                <option key={type.id} value={type.id}>
                  {type.name} ({type.nameEn})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1">
              條款內容
              <RequiredMark />
            </label>
            <textarea
              value={form.content}
              onChange={(e) => setForm((prev) => ({ ...prev, content: e.target.value }))}
              className="w-full px-3 py-2 border border-border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600 min-h-[180px] leading-relaxed bg-white"
              placeholder={'每行為一條條款，例如：\n1. 本報價有效期為30天。\n2. 設計稿修改不超過3次。'}
            />
            <p className="text-[11px] text-muted-foreground mt-1">每行為一條條款，建議以數字編號開頭。</p>
          </div>
          <label className="flex items-center gap-2 text-[12px] font-medium text-muted-foreground">
            <input
              type="checkbox"
              checked={form.isDefault}
              onChange={(e) => setForm((prev) => ({ ...prev, isDefault: e.target.checked }))}
              className="w-4 h-4 rounded border-border text-teal-600 focus:ring-teal-600"
            />
            設為此類型的預設條款（建立新報價時自動套用）
          </label>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              取消
            </Button>
            <Button
              className={cn('bg-teal-600 hover:bg-teal-700 text-white')}
              disabled={!form.name.trim() || !form.content.trim()}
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
