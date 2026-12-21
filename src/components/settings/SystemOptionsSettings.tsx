import { useMemo, useState } from 'react';
import { DragDropContext, Draggable, Droppable, type DropResult } from '@hello-pangea/dnd';
import { GripVertical, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useSystemOptions, type SystemOption } from '@/hooks/useSystemOptions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CrudModal } from '@/components/ui/crud-modal';
import { PageFilterResultBar } from '@/components/layout/PageControls';
import { RequiredMark } from '@/components/ui/required-mark';
import { appConfirm } from '@/lib/appDialog';

type OptionForm = {
  value: string;
  sortOrder: string;
};

const emptyForm = (sortOrder: number): OptionForm => ({ value: '', sortOrder: String(sortOrder) });

function parseSortOrder(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isInteger(value) ? value : null;
}

function nextSortOrder(items: SystemOption[]): number {
  return items.reduce((max, item) => Math.max(max, item.sortOrder), 0) + 1;
}

export function SystemOptionsSettings() {
  const { byCategory, loading, addOption, updateOption, reorderOptions, deleteOption } = useSystemOptions();
  const items = byCategory('platform');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SystemOption | null>(null);
  const [form, setForm] = useState<OptionForm>(emptyForm(1));
  const [saving, setSaving] = useState(false);
  const [reordering, setReordering] = useState(false);

  const searching = search.trim().length > 0;
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => !q || item.value.toLowerCase().includes(q));
  }, [items, search]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm(nextSortOrder(items)));
    setModalOpen(true);
  };

  const openEdit = (item: SystemOption) => {
    setEditing(item);
    setForm({ value: item.value, sortOrder: String(item.sortOrder) });
    setModalOpen(true);
  };

  const handleSave = async () => {
    const value = form.value.trim();
    if (!value) {
      toast.error('請輸入選項名稱');
      return;
    }
    const sortOrder = parseSortOrder(form.sortOrder);
    if (sortOrder === null) {
      toast.error('請輸入整數排序');
      return;
    }
    setSaving(true);
    const err = editing
      ? await updateOption(editing.id, value, sortOrder)
      : await addOption('platform', value, sortOrder);
    setSaving(false);
    if (err) {
      toast.error(editing ? '更新失敗' : '新增失敗', { description: (err as { message?: string }).message });
      return;
    }
    toast.success(editing ? '已更新開發平台選項' : '已新增開發平台選項');
    setModalOpen(false);
    setEditing(null);
  };

  const handleDelete = async (item: SystemOption) => {
    if (!(await appConfirm(`確定要刪除「${item.value}」嗎？`))) return;
    const err = await deleteOption(item.id);
    if (err) {
      toast.error('刪除失敗', { description: (err as { message?: string }).message });
      return;
    }
    toast.success('已刪除開發平台選項');
  };

  const handleDragEnd = async (result: DropResult) => {
    const destination = result.destination;
    if (!destination || searching || reordering) return;
    if (destination.index === result.source.index) return;
    const ordered = [...items];
    const [moved] = ordered.splice(result.source.index, 1);
    if (!moved) return;
    ordered.splice(destination.index, 0, moved);
    setReordering(true);
    const err = await reorderOptions(ordered.map((item) => item.id));
    setReordering(false);
    if (err) {
      toast.error('調整排序失敗', { description: (err as { message?: string }).message });
    }
  };

  const dragDisabled = searching || reordering || loading;

  return (
    <div className="space-y-5">
      <div className="page-filter-controls flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 max-w-[280px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜尋開發平台…"
            className="w-full pl-9 pr-3 py-2 border border-border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600 bg-white"
          />
        </div>
        <Button size="sm" className="ml-auto bg-teal-600 hover:bg-teal-700 text-white" onClick={openCreate}>
          <Plus size={14} className="mr-1.5" />
          新增選項
        </Button>
      </div>
      <PageFilterResultBar
        filteredCount={filtered.length}
        totalCount={items.length}
        onReset={() => setSearch('')}
      />
      <p className="text-[12px] text-muted-foreground">
        {searching ? '清除搜尋後可拖曳調整排序。' : '拖曳左側把手可調整排序；編輯時也可直接修改排序數字。'}
      </p>

      <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card overflow-hidden">
        <DragDropContext onDragEnd={(result) => void handleDragEnd(result)}>
          <table className="w-full text-[13px]">
            <thead className="bg-muted/30">
              <tr>
                <th className="w-10 px-2 py-2.5" aria-label="拖曳排序" />
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">開發平台選項</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">排序</th>
                <th className="text-right px-4 py-2.5 font-medium text-muted-foreground">操作</th>
              </tr>
            </thead>
            <Droppable droppableId="platform-options">
              {(dropProvided) => (
                <tbody ref={dropProvided.innerRef} {...dropProvided.droppableProps}>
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
                        {search.trim() ? '沒有符合的開發平台選項' : '尚未建立開發平台選項。請按「新增選項」。'}
                      </td>
                    </tr>
                  )}
                  {!loading &&
                    filtered.map((item, index) => (
                      <Draggable
                        key={item.id}
                        draggableId={item.id}
                        index={index}
                        isDragDisabled={dragDisabled}
                      >
                        {(dragProvided, snapshot) => (
                          <tr
                            ref={dragProvided.innerRef}
                            {...dragProvided.draggableProps}
                            className={`border-t border-border/50 hover:bg-muted/10 transition-colors duration-200 ${
                              snapshot.isDragging ? 'bg-white shadow-md' : ''
                            }`}
                            style={{
                              ...dragProvided.draggableProps.style,
                              ...(snapshot.isDragging ? { display: 'table', width: '100%' } : {}),
                            }}
                          >
                            <td className="px-2 py-3">
                              <button
                                type="button"
                                className="p-1 rounded text-muted-foreground/50 hover:bg-muted hover:text-muted-foreground cursor-grab active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-30"
                                title={searching ? '清除搜尋後才能調整排序' : '拖曳調整排序'}
                                aria-label={`拖曳調整「${item.value}」的排序`}
                                disabled={dragDisabled}
                                {...dragProvided.dragHandleProps}
                              >
                                <GripVertical size={14} />
                              </button>
                            </td>
                            <td className="px-4 py-3 font-medium">{item.value}</td>
                            <td className="px-4 py-3 text-muted-foreground tabular-nums">{item.sortOrder}</td>
                            <td className="px-4 py-3">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEdit(item)}
                                  className="p-1 hover:bg-muted rounded transition-colors"
                                  title="編輯"
                                >
                                  <Pencil size={12} className="text-teal-600" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(item)}
                                  className="p-1 hover:bg-muted rounded transition-colors"
                                  title="刪除"
                                >
                                  <Trash2 size={12} className="text-rose-500" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Draggable>
                    ))}
                  {dropProvided.placeholder}
                </tbody>
              )}
            </Droppable>
          </table>
        </DragDropContext>
      </div>

      <CrudModal
        isOpen={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editing ? '編輯開發平台選項' : '新增開發平台選項'}
        size="sm"
      >
        <div className="space-y-4">
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1">
              選項名稱
              <RequiredMark />
            </label>
            <Input
              value={form.value}
              onChange={(e) => setForm((prev) => ({ ...prev, value: e.target.value }))}
              placeholder="例如 WordPress"
              className="h-9 text-[13px]"
            />
          </div>
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1">
              排序
              <RequiredMark />
            </label>
            <Input
              type="number"
              inputMode="numeric"
              step={1}
              value={form.sortOrder}
              onChange={(e) => setForm((prev) => ({ ...prev, sortOrder: e.target.value }))}
              placeholder="例如 1"
              className="h-9 text-[13px]"
            />
          </div>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" disabled={saving} onClick={() => setModalOpen(false)}>
              取消
            </Button>
            <Button
              className="bg-teal-600 hover:bg-teal-700 text-white"
              disabled={saving || !form.value.trim() || parseSortOrder(form.sortOrder) === null}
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
