import { useMemo, useState } from 'react';
import { PageFilterResultBar } from '@/components/layout/PageControls';
import { Eye, RefreshCw, RotateCcw, Search, Trash2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import type { FilmPromptRecord } from '@/lib/filmPromptHistoryApi';

export function FilmPromptHistoryView({
  records,
  loading,
  error,
  available,
  canDelete,
  detailOf,
  emptyHint,
  onOpen,
  onReuse,
  onDelete,
  onRefresh,
}: {
  records: FilmPromptRecord[];
  loading: boolean;
  error: string | null;
  available: boolean;
  /** 只有管理員可以看到刪除按鈕（高風險操作） */
  canDelete: boolean;
  detailOf: (record: FilmPromptRecord) => string;
  emptyHint: string;
  onOpen: (record: FilmPromptRecord) => void;
  onReuse: (record: FilmPromptRecord) => void;
  onDelete: (id: string) => Promise<void>;
  onRefresh: () => void;
}) {
  const [query, setQuery] = useState('');
  const [pendingDelete, setPendingDelete] = useState<FilmPromptRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return records;
    return records.filter((record) =>
      [record.title, detailOf(record), record.model || ''].some((text) => text.toLowerCase().includes(keyword)),
    );
  }, [detailOf, query, records]);

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await onDelete(pendingDelete.id);
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-bold text-[#0d1a2d]">歷史紀錄</h2>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            最近 50 次生成；可重開結果、重用輸入{canDelete ? '或刪除' : ''}。
          </p>
        </div>
        <div className="page-filter-controls flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜尋標題或摘要…"
              aria-label="搜尋歷史紀錄"
              className="w-[220px] rounded-md border border-border bg-white py-1.5 pl-8 pr-3 text-[12px] outline-none focus:border-teal-500"
            />
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="flex items-center gap-1.5 rounded-md border border-border bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#0d1a2d]/75 transition-colors hover:bg-muted/30"
          >
            <RefreshCw size={13} />
            重新整理
          </button>
        </div>
      </div>
      <PageFilterResultBar
        filteredCount={filtered.length}
        totalCount={records.length}
        onReset={() => setQuery('')}
      />

      {!available ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-4 text-[13px] text-amber-800">
          歷史功能尚未啟用（資料表未建立）。生成仍可使用，寫入歷史會失敗；完成 migration 後重新整理即可。
        </div>
      ) : error ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-rose-200 bg-rose-50 p-4 text-[13px] text-rose-700">
          <span className="min-w-0 break-words">載入歷史失敗：{error}</span>
          <button type="button" onClick={onRefresh} className="rounded border border-rose-300 bg-white px-2 py-1 text-[12px] font-medium hover:bg-rose-100">
            重試
          </button>
        </div>
      ) : loading && records.length === 0 ? (
        <div className="space-y-2">
          {[0, 1, 2].map((key) => (
            <div key={key} className="h-12 animate-pulse rounded-md border border-border/50 bg-white" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-md border border-dashed border-border bg-white p-10 text-center">
          <p className="text-[14px] font-medium text-[#0d1a2d]">{records.length === 0 ? '還沒有生成紀錄' : '沒有符合搜尋的紀錄'}</p>
          <p className="mt-1 text-[12px] text-muted-foreground">{records.length === 0 ? emptyHint : '試試其他關鍵字。'}</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
          <table className="w-full min-w-[720px] text-[13px]">
            <thead>
              <tr className="border-b border-border bg-muted/30 text-left text-[12px] text-muted-foreground">
                <th className="px-3 py-2 font-medium">標題</th>
                <th className="px-3 py-2 font-medium">摘要</th>
                <th className="px-3 py-2 font-medium">模型</th>
                <th className="px-3 py-2 font-medium">建立時間</th>
                <th className="px-3 py-2 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((record) => (
                <tr key={record.id} className="border-b border-border/50 last:border-b-0 hover:bg-muted/20">
                  <td className="max-w-[240px] px-3 py-2">
                    <p className="truncate font-medium text-[#0d1a2d]" title={record.title}>{record.title}</p>
                  </td>
                  <td className="max-w-[280px] px-3 py-2">
                    <p className="truncate text-[#0d1a2d]/75" title={detailOf(record)}>{detailOf(record)}</p>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-[#0d1a2d]/75">{record.model || '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-[12px] text-muted-foreground">{formatDateTime(record.createdAt)}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <div className="flex items-center justify-end gap-1">
                      <button type="button" onClick={() => onOpen(record)} className="flex items-center gap-1 rounded px-2 py-1 text-[12px] text-teal-700 hover:bg-teal-50">
                        <Eye size={12} />
                        開啟
                      </button>
                      <button type="button" onClick={() => onReuse(record)} className="flex items-center gap-1 rounded px-2 py-1 text-[12px] text-[#0d1a2d]/75 hover:bg-muted/40">
                        <RotateCcw size={12} />
                        重用輸入
                      </button>
                      {canDelete ? (
                        <button type="button" onClick={() => setPendingDelete(record)} className="flex items-center gap-1 rounded px-2 py-1 text-[12px] text-rose-600 hover:bg-rose-50">
                          <Trash2 size={12} />
                          刪除
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <AlertDialog open={Boolean(pendingDelete)} onOpenChange={(open) => { if (!open && !deleting) setPendingDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>刪除這次生成？</AlertDialogTitle>
            <AlertDialogDescription>「{pendingDelete?.title ?? '這次紀錄'}」會從歷史刪除，無法復原。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(event) => {
                event.preventDefault();
                void confirmDelete();
              }}
            >
              {deleting ? '刪除中…' : '刪除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-HK', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
