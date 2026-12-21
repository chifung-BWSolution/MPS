import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Pencil, Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import { DAY_REPORT_OUTPUT_TYPE_MAX_LENGTH } from '@/lib/dayReportOutput';
import { useDayReportOutputTypes, type DayReportOutputTypeRow } from '@/hooks/useDayReportOutputTypes';
import { Button } from '@/components/ui/button';
import { PageFilterResultBar } from '@/components/layout/PageControls';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { CrudModal } from '@/components/ui/crud-modal';
import { cn } from '@/lib/utils';
import { RequiredMark } from '@/components/ui/required-mark';

type TypeForm = {
  label: string;
  isActive: boolean;
};

const emptyForm = (): TypeForm => ({
  label: '',
  isActive: true,
});

export function OutputTypesSettings() {
  const { types, loading, error, addType, updateType, reorder } = useDayReportOutputTypes();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DayReportOutputTypeRow | null>(null);
  const [form, setForm] = useState<TypeForm>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [movingId, setMovingId] = useState<string | null>(null);

  const searching = search.trim().length > 0;
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return types.filter((type) => !q || type.label.toLowerCase().includes(q));
  }, [types, search]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setModalOpen(true);
  };

  const openEdit = (type: DayReportOutputTypeRow) => {
    setEditing(type);
    setForm({ label: type.label, isActive: type.isActive });
    setModalOpen(true);
  };

  const handleSave = async () => {
    const label = form.label.trim();
    if (!label) {
      toast.error('請輸入名稱');
      return;
    }
    if (label.length > DAY_REPORT_OUTPUT_TYPE_MAX_LENGTH) {
      toast.error(`名稱最多 ${DAY_REPORT_OUTPUT_TYPE_MAX_LENGTH} 字`);
      return;
    }
    setSaving(true);
    const result = editing
      ? await updateType(editing.id, { label, isActive: form.isActive })
      : await addType({ label, isActive: form.isActive });
    setSaving(false);
    if (!result.ok) {
      toast.error(editing ? '更新成果類型失敗' : '新增成果類型失敗', { description: result.error });
      return;
    }
    toast.success(editing ? '已更新成果類型' : '已新增成果類型');
    setModalOpen(false);
    setEditing(null);
  };

  const handleToggleActive = async (type: DayReportOutputTypeRow) => {
    const result = await updateType(type.id, { isActive: !type.isActive });
    if (!result.ok) {
      toast.error('更新狀態失敗', { description: result.error });
      return;
    }
    toast.success(type.isActive ? '已停用類型' : '已啟用類型');
  };

  const handleMove = async (id: string, direction: -1 | 1) => {
    const index = types.findIndex((type) => type.id === id);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= types.length) return;
    const ordered = [...types];
    const [item] = ordered.splice(index, 1);
    ordered.splice(nextIndex, 0, item);
    setMovingId(id);
    const result = await reorder(ordered.map((type) => type.id));
    setMovingId(null);
    if (!result.ok) toast.error('調整順序失敗', { description: result.error });
  };

  return (
    <div className="space-y-5">
      <div className="page-filter-controls flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 max-w-[280px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜尋成果類型…"
            className="w-full pl-9 pr-3 py-2 border border-border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600 bg-white"
          />
        </div>
        <Button size="sm" className="ml-auto bg-teal-600 hover:bg-teal-700 text-white" onClick={openCreate}>
          <Plus size={14} className="mr-1.5" />
          新增類型
        </Button>
      </div>
      <PageFilterResultBar
        filteredCount={filtered.length}
        totalCount={types.length}
        onReset={() => setSearch('')}
      />
      {error ? <p className="text-[12px] text-red-600">{error}</p> : null}
      <p className="text-[12px] text-muted-foreground">
        日報的成果類型下拉會依這個順序顯示已啟用的項目。改名會一併更新已儲存的匯報。停用後不再出現在新的選擇，已填過的匯報仍保留原名稱。
      </p>

      <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card overflow-hidden">
        <table className="w-full text-[13px]">
          <thead className="bg-muted/30">
            <tr>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground w-[88px]">順序</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">名稱</th>
              <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">狀態</th>
              <th className="text-right px-4 py-2.5 font-medium text-muted-foreground">操作</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
                  載入中…
                </td>
              </tr>
            )}
            {!loading && filtered.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
                  {search.trim() ? '沒有符合的成果類型' : '尚未建立成果類型。請按「新增類型」。'}
                </td>
              </tr>
            )}
            {!loading &&
              filtered.map((type) => {
                const index = types.findIndex((item) => item.id === type.id);
                const moveDisabled = searching || movingId != null;
                return (
                  <tr key={type.id} className="border-t border-border/50 hover:bg-muted/10 transition-colors duration-200">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={moveDisabled || index <= 0}
                          onClick={() => void handleMove(type.id, -1)}
                          className="p-1 rounded hover:bg-muted disabled:opacity-30 disabled:hover:bg-transparent"
                          title={searching ? '清除搜尋後才能調整順序' : '上移'}
                          aria-label="上移"
                        >
                          <ChevronUp size={14} />
                        </button>
                        <button
                          type="button"
                          disabled={moveDisabled || index < 0 || index >= types.length - 1}
                          onClick={() => void handleMove(type.id, 1)}
                          className="p-1 rounded hover:bg-muted disabled:opacity-30 disabled:hover:bg-transparent"
                          title={searching ? '清除搜尋後才能調整順序' : '下移'}
                          aria-label="下移"
                        >
                          <ChevronDown size={14} />
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-medium">{type.label}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={type.isActive}
                          onCheckedChange={() => void handleToggleActive(type)}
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
                          aria-label="編輯"
                        >
                          <Pencil size={12} className="text-teal-600" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>

      <CrudModal
        isOpen={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editing ? '編輯成果類型' : '新增成果類型'}
        size="sm"
      >
        <div className="space-y-4">
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1">名稱<RequiredMark /></label>
            <Input
              value={form.label}
              onChange={(e) => setForm((prev) => ({ ...prev, label: e.target.value }))}
              placeholder="例如 海報"
              maxLength={DAY_REPORT_OUTPUT_TYPE_MAX_LENGTH}
              className="h-9 text-[13px]"
            />
          </div>
          <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5">
            <div>
              <div className="text-[13px] font-medium">狀態</div>
              <div className="text-[11px] text-muted-foreground">
                {form.isActive ? '啟用中，可在日報選擇' : '已停用，不會出現在新的選擇'}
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
            <Button variant="secondary" disabled={saving} onClick={() => setModalOpen(false)}>
              取消
            </Button>
            <Button
              className="bg-teal-600 hover:bg-teal-700 text-white"
              disabled={saving || !form.label.trim()}
              onClick={() => void handleSave()}
            >
              {saving ? '儲存中…' : '儲存'}
            </Button>
          </div>
        </div>
      </CrudModal>
    </div>
  );
}
