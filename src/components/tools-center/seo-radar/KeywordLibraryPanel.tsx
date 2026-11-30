/**
 * SEO 雷達 · 關鍵字庫分頁（純呈現）
 *
 * 這裡刻意不碰 supabase：資料由 `useSeoKeywordLibrary` 提供、以 props 傳入，
 * 讓面板可以被 SSR/測試直接渲染。搜尋／排序／分頁交給 `ContentTable`，
 * 匯入交給 `KeywordImportDialog`，只保留本頁真正需要的「複製／匯出／刪除」。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Download, FolderOpen, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { keywordSourceLabel } from '@/hooks/useContentKeywords';
import { formatNumber, formatZoneDate } from '@/lib/contentFormat';
import {
  csvFileName,
  downloadCsv,
  filterKeywordsBySource,
  formatKeywordsForCopy,
  keywordsToCsv,
  type KeywordSourceFilter,
} from '@/lib/seoKeywordCopy';
import type {
  ContentKeyword,
  ContentKeywordImportResult,
  ContentKeywordImportRow,
} from '@/lib/contentTypes';
import { cn } from '@/lib/utils';
import { ContentEmptyState } from '../content/shell/ContentEmptyState';
import { ContentTable, type ContentTableColumn } from '../content/shared/ContentTable';
import { KeywordImportDialog } from '../content/seo/KeywordImportDialog';
import { ConfirmActionDialog } from './ConfirmActionDialog';

const SOURCE_OPTIONS: { value: KeywordSourceFilter; label: string }[] = [
  { value: 'all', label: '全部來源' },
  { value: 'gsc', label: 'GSC' },
  { value: 'import', label: '匯入' },
  { value: 'manual', label: '手動' },
  { value: 'ads', label: '廣告' },
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export interface KeywordLibraryPanelProps {
  siteId: string | null;
  siteName: string | null;
  /** 站點清單（讓使用者在這個分頁就能換站，不必退回候選詞） */
  sites: { id: string; websiteName: string }[];
  onChangeSite: (siteId: string) => void;
  keywords: ContentKeyword[];
  loading: boolean;
  error: string | null;
  missingSchema: boolean;
  canWrite: boolean;
  onRefresh: () => void;
  onImport: (rows: ContentKeywordImportRow[]) => Promise<ContentKeywordImportResult>;
  onRemove: (ids: string[]) => Promise<{ removed: number; error: string | null }>;
}

export function KeywordLibraryPanel({
  siteId,
  siteName,
  sites,
  onChangeSite,
  keywords,
  loading,
  error,
  missingSchema,
  canWrite,
  onRefresh,
  onImport,
  onRemove,
}: KeywordLibraryPanelProps) {
  const [sourceFilter, setSourceFilter] = useState<KeywordSourceFilter>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [importOpen, setImportOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // 換站點就清空選取，避免把 A 站的選取帶到 B 站（id 不存在會變成幽靈選取）
  useEffect(() => {
    setSelectedIds(new Set());
  }, [siteId]);

  const visible = useMemo(
    () => filterKeywordsBySource(keywords, sourceFilter),
    [keywords, sourceFilter],
  );

  // 已選但可能被篩選隱藏：動作一律以「已選且仍存在」為準，避免幽靈列
  const selectedRows = useMemo(
    () => keywords.filter((keyword) => selectedIds.has(keyword.id)),
    [keywords, selectedIds],
  );

  const visibleIds = useMemo(() => visible.map((keyword) => keyword.id), [visible]);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));

  const toggleOne = useCallback((id: string) => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAllVisible = useCallback(
    (next: boolean) => {
      setSelectedIds((previous) => {
        const updated = new Set(previous);
        for (const id of visibleIds) {
          if (next) updated.add(id);
          else updated.delete(id);
        }
        return updated;
      });
    },
    [visibleIds],
  );

  const copyToClipboard = useCallback(async (text: string, successMessage: string) => {
    if (!text.trim()) {
      toast.error('沒有可複製的關鍵字');
      return;
    }
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard_unavailable');
      await navigator.clipboard.writeText(text);
      toast.success(successMessage);
    } catch {
      toast.error('瀏覽器不允許自動複製，請改用「匯出」CSV');
    }
  }, []);

  const copyOne = useCallback(
    (keyword: ContentKeyword) => {
      void copyToClipboard(keyword.keyword, `已複製「${keyword.keyword}」`);
    },
    [copyToClipboard],
  );

  const copySelected = useCallback(() => {
    void copyToClipboard(
      formatKeywordsForCopy(selectedRows),
      `已複製 ${selectedRows.length} 個關鍵字`,
    );
  }, [copyToClipboard, selectedRows]);

  const exportCsv = useCallback(() => {
    if (visible.length === 0) return;
    const csv = keywordsToCsv(visible, keywordSourceLabel);
    downloadCsv(csvFileName(siteName, todayIso()), csv);
    toast.success(`已匯出 ${visible.length} 個關鍵字`);
  }, [siteName, visible]);

  const confirmDelete = useCallback(async () => {
    setDeleting(true);
    try {
      const result = await onRemove(selectedRows.map((keyword) => keyword.id));
      if (result.error) {
        toast.error(`刪除失敗：${result.error}`);
        return;
      }
      setSelectedIds(new Set());
      toast.success(`已刪除 ${result.removed} 個關鍵字`);
    } finally {
      setDeleting(false);
      setDeleteOpen(false);
    }
  }, [onRemove, selectedRows]);

  const columns = useMemo<ContentTableColumn<ContentKeyword>[]>(
    () => [
      {
        key: 'select',
        header: (
          <Checkbox
            checked={allVisibleSelected}
            disabled={visibleIds.length === 0}
            onCheckedChange={(checked) => toggleAllVisible(checked === true)}
            aria-label="全選目前篩選的關鍵字"
          />
        ),
        width: '40px',
        render: (row) => (
          <Checkbox
            checked={selectedIds.has(row.id)}
            onCheckedChange={() => toggleOne(row.id)}
            aria-label={`選取 ${row.keyword}`}
          />
        ),
      },
      {
        key: 'keyword',
        header: '關鍵字',
        sortable: true,
        sortValue: (row) => row.normalized_keyword || row.keyword,
        render: (row) => (
          <div className="text-[13px] font-medium text-foreground">{row.keyword}</div>
        ),
      },
      {
        key: 'source',
        header: '來源',
        sortable: true,
        sortValue: (row) => row.source,
        render: (row) => (
          <Badge variant="outline" className="text-[10px] font-medium">
            {keywordSourceLabel(row.source)}
          </Badge>
        ),
      },
      {
        key: 'search_volume',
        header: '搜尋量',
        align: 'right',
        sortable: true,
        defaultSortDirection: 'desc',
        sortValue: (row) => row.search_volume ?? -1,
        render: (row) => (
          <span className="tabular-nums text-[13px]">
            {row.search_volume == null ? (
              <span className="text-muted-foreground">—</span>
            ) : (
              formatNumber(row.search_volume)
            )}
          </span>
        ),
      },
      {
        key: 'current_ranking',
        header: '目前排名',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.current_ranking ?? Number.POSITIVE_INFINITY,
        render: (row) => (
          <span className="tabular-nums text-[13px] text-muted-foreground">
            {row.current_ranking == null ? '—' : Number(row.current_ranking).toFixed(1)}
          </span>
        ),
      },
      {
        key: 'created_at',
        header: '建立日期',
        sortable: true,
        defaultSortDirection: 'desc',
        sortValue: (row) => row.created_at,
        render: (row) => (
          <span className="text-[12px] text-muted-foreground">{formatZoneDate(row.created_at)}</span>
        ),
      },
      {
        key: 'actions',
        header: '',
        align: 'right',
        width: '92px',
        render: (row) => (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 gap-1 px-2 text-[12px] text-slate-600 hover:text-slate-900"
            onClick={() => copyOne(row)}
          >
            <Copy size={12} />
            複製
          </Button>
        ),
      },
    ],
    [allVisibleSelected, copyOne, selectedIds, toggleAllVisible, toggleOne, visibleIds.length],
  );

  const toolbar = (
    <div className="flex flex-wrap items-center gap-2">
      {sites.length > 0 && (
        <Select value={siteId ?? ''} onValueChange={onChangeSite}>
          <SelectTrigger className="h-8 w-[190px] text-[12px]" aria-label="切換站點">
            <SelectValue placeholder="選擇站點" />
          </SelectTrigger>
          <SelectContent>
            {sites.map((site) => (
              <SelectItem key={site.id} value={site.id} className="text-[12px]">
                {site.websiteName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      <Select
        value={sourceFilter}
        onValueChange={(value) => setSourceFilter(value as KeywordSourceFilter)}
      >
        <SelectTrigger className="h-8 w-[128px] text-[12px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SOURCE_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value} className="text-[12px]">
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {canWrite && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 gap-1.5"
          onClick={() => setImportOpen(true)}
        >
          <Plus size={13} />
          匯入 CSV
        </Button>
      )}

      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-8 gap-1.5"
        onClick={exportCsv}
        disabled={visible.length === 0}
      >
        <Download size={13} />
        匯出
      </Button>

      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-8 gap-1.5"
        onClick={copySelected}
        disabled={selectedRows.length === 0}
      >
        <Copy size={13} />
        複製已選（{selectedRows.length}）
      </Button>

      {canWrite && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 gap-1.5 border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
          onClick={() => setDeleteOpen(true)}
          disabled={selectedRows.length === 0}
        >
          <Trash2 size={13} />
          刪除（{selectedRows.length}）
        </Button>
      )}

      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-8 gap-1.5 px-2 text-muted-foreground"
        onClick={onRefresh}
        disabled={loading}
        title="重新載入關鍵字"
      >
        <RefreshCw size={13} className={loading ? 'animate-spin' : undefined} />
      </Button>
    </div>
  );

  const body = () => {
    if (!siteId) {
      return (
        <ContentEmptyState
          title="先選一個站點"
          description="在上方選好站點後，這裡會顯示該站已收進詞庫的關鍵字。"
        />
      );
    }

    if (missingSchema) {
      return (
        <ContentEmptyState
          tone="warning"
          title="功能尚未啟用"
          description="關鍵字庫的資料表還沒建立（Postgres 42P01）。請先推送 migration，再重新載入。"
          action={
            <Button size="sm" variant="outline" onClick={onRefresh}>
              <RefreshCw size={13} />
              重新檢查
            </Button>
          }
        />
      );
    }

    if (error) {
      return (
        <ContentEmptyState
          tone="error"
          title="關鍵字載入失敗"
          description={error}
          action={
            <Button size="sm" variant="outline" onClick={onRefresh}>
              <RefreshCw size={13} />
              重試
            </Button>
          }
        />
      );
    }

    return (
      <ContentTable
        columns={columns}
        rows={visible}
        rowKey={(row) => row.id}
        loading={loading}
        searchable
        searchText={(row) => `${row.keyword} ${row.normalized_keyword}`}
        searchPlaceholder="搜尋關鍵字…"
        pageSize={20}
        initialSort={{ key: 'created_at', direction: 'desc' }}
        toolbar={toolbar}
        empty={
          <ContentEmptyState
            icon={FolderOpen}
            title="關鍵字庫還是空的"
            description="回到「候選詞」分頁勾選後按「採納到關鍵字庫」，或直接匯入 CSV。"
          />
        }
        emptyFiltered={
          <div className={cn('px-4 py-10 text-center text-[13px] text-muted-foreground')}>
            沒有符合條件的關鍵字
          </div>
        }
      />
    );
  };

  return (
    <div id="seo-radar-panel-library" role="tabpanel" className="space-y-4">
      {body()}

      <KeywordImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        siteId={siteId}
        siteName={siteName}
        onImport={onImport}
        existingKeywords={keywords}
        onImported={(result) => {
          toast.success(`匯入完成：新增 ${result.inserted}、略過 ${result.skipped}`);
        }}
      />

      <ConfirmActionDialog
        open={deleteOpen}
        title={`刪除 ${selectedRows.length} 個關鍵字？`}
        description="刪除後無法復原；已生成的文章會保留，但與這些關鍵字的關聯會清空。"
        confirmLabel={`確認刪除 ${selectedRows.length} 個`}
        tone="danger"
        busy={deleting}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
