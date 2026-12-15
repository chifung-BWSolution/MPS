/**
 * 素材庫（設計書 §四 模組 5；執行清單 UX-14）
 *
 * 一線運營最常做的事是「把圖存下來」與「改圖片說明」，所以：
 *   - 卡片主動作是 `⬇️ 下載` 與 `✏️ 編輯`；「複製暫時連結（1 小時有效）」與「刪除」收進 ⋯；
 *   - 工具列有來源膠囊（全部／手動上傳／AI 生成），標籤超過 10 個可展開全部；
 *   - 大圖預覽時可以順手改「圖片說明＋標籤」，也能直接下載原圖。
 */

import { useMemo, useRef, useState } from 'react';
import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ImageOff,
  Images,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type { ContentAsset } from '@/lib/contentTypes.ts';
import { downloadUrlFile, safeFileName } from '@/lib/fileDownload.ts';
import { useSocialLibrary } from '@/hooks/useSocialLibrary.ts';
import type { ContentViewProps } from '@/lib/contentNavigation.ts';
import { ContentEmptyState } from '../shell/ContentEmptyState';

const SOURCE_LABEL: Record<string, string> = {
  upload: '手動上傳',
  ai_generated: 'AI 生成',
  vector: '圖卡',
  social: '社媒生成',
};

const TAGS_VISIBLE = 10;

type SourceFilter = 'all' | 'upload' | 'ai_generated';

export function LibraryView({}: ContentViewProps) {
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const { assets, urls, loading, error, missingSchema, acting, refresh, upload, updateMeta, remove } =
    useSocialLibrary();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [activeTags, setActiveTags] = useState<string[]>([]);
  const [showAllTags, setShowAllTags] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState<ContentAsset | null>(null);
  const [tagsDraft, setTagsDraft] = useState('');
  const [altDraft, setAltDraft] = useState('');
  const [pendingDelete, setPendingDelete] = useState<ContentAsset | null>(null);
  const [preview, setPreview] = useState<ContentAsset | null>(null);
  const [previewTags, setPreviewTags] = useState('');
  const [previewAlt, setPreviewAlt] = useState('');
  const [previewSaving, setPreviewSaving] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const asset of assets) for (const tag of asset.tags) set.add(tag);
    return [...set].sort((left, right) => left.localeCompare(right));
  }, [assets]);

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return assets.filter((asset) => {
      if (activeTags.length > 0 && !activeTags.every((tag) => asset.tags.includes(tag))) return false;
      if (sourceFilter !== 'all' && asset.source !== sourceFilter) return false;
      if (!keyword) return true;
      return (
        (asset.filename ?? '').toLowerCase().includes(keyword) ||
        (asset.alt ?? '').toLowerCase().includes(keyword)
      );
    });
  }, [assets, activeTags, search, sourceFilter]);

  const handleFiles = async (files: FileList | File[]) => {
    const result = await upload(files);
    if (result.uploaded > 0) toast.success(`已上傳 ${result.uploaded} 張`);
    if (result.failed > 0) toast.error(`${result.failed} 張上傳失敗`);
  };

  const openEdit = (asset: ContentAsset) => {
    setEditing(asset);
    setTagsDraft(asset.tags.join(', '));
    setAltDraft(asset.alt ?? '');
  };

  const parseTags = (value: string) =>
    value
      .split(/[,，]/)
      .map((tag) => tag.trim())
      .filter(Boolean);

  const saveMeta = async () => {
    if (!editing) return;
    try {
      await updateMeta(editing.id, { tags: parseTags(tagsDraft), alt: altDraft.trim() || null });
      toast.success('圖片說明與標籤已更新');
      setEditing(null);
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '更新失敗');
    }
  };

  const openPreview = (asset: ContentAsset) => {
    setPreview(asset);
    setPreviewTags(asset.tags.join(', '));
    setPreviewAlt(asset.alt ?? '');
  };

  const savePreviewMeta = async () => {
    if (!preview) return;
    setPreviewSaving(true);
    try {
      await updateMeta(preview.id, { tags: parseTags(previewTags), alt: previewAlt.trim() || null });
      toast.success('已儲存');
      setPreview(null);
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '更新失敗');
    } finally {
      setPreviewSaving(false);
    }
  };

  const download = async (asset: ContentAsset) => {
    const url = urls[asset.id];
    if (!url) {
      toast.error('這張圖還沒取得下載連結，請按「重新整理」');
      return;
    }
    setDownloadingId(asset.id);
    try {
      const extension = (asset.filename || '').split('.').pop() || 'jpg';
      const base = safeFileName(asset.filename?.replace(/\.[^.]+$/, '') || asset.alt, 'image');
      const outcome = await downloadUrlFile(url, `${base}.${extension}`);
      toast.success(outcome === 'downloaded' ? '已開始下載' : '已在新分頁開啟，可另存圖片');
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '下載失敗');
    } finally {
      setDownloadingId(null);
    }
  };

  const copyUrl = async (asset: ContentAsset) => {
    const url = urls[asset.id];
    if (!url) {
      toast.error('尚未取得連結，請重新整理');
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success('已複製暫時連結（1 小時後失效）');
    } catch {
      toast.error('瀏覽器阻擋了剪貼簿');
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await remove(pendingDelete.id);
      toast.success('已刪除素材');
      setPendingDelete(null);
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '刪除失敗');
    }
  };

  const renderBody = () => {
    if (missingSchema) {
      return <ContentEmptyState title="功能尚未啟用" description="資料表尚未建立；請先執行 content migration。" />;
    }
    if (loading && assets.length === 0) {
      return (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="h-48 animate-pulse rounded-lg border bg-white" />
          ))}
        </div>
      );
    }
    if (error && assets.length === 0) {
      return (
        <ContentEmptyState
          tone="error"
          title="讀取素材失敗"
          description={error}
          action={<Button size="sm" variant="outline" onClick={() => void refresh()}>重試</Button>}
        />
      );
    }
    if (assets.length === 0) {
      return (
        <ContentEmptyState
          icon={Images}
          title="還沒有素材"
          description="上傳品牌圖片；文章封面與導流圖都會從這裡挑。"
          action={
            <Button size="sm" onClick={() => inputRef.current?.click()}>
              <Upload size={13} /> 上傳第一張
            </Button>
          }
        />
      );
    }
    if (filtered.length === 0) {
      return (
        <ContentEmptyState
          title="沒有符合條件的素材"
          description="清除搜尋、來源或標籤篩選再試一次。"
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSearch('');
                setActiveTags([]);
                setSourceFilter('all');
              }}
            >
              清除篩選
            </Button>
          }
        />
      );
    }
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {filtered.map((asset) => (
          <article
            key={asset.id}
            className="group overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card"
          >
            <button
              type="button"
              onClick={() => openPreview(asset)}
              className="relative block h-36 w-full overflow-hidden bg-slate-50"
            >
              {urls[asset.id] ? (
                <img
                  src={urls[asset.id]}
                  alt={asset.alt ?? asset.filename ?? ''}
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                  loading="lazy"
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-slate-300">
                  <ImageOff size={22} />
                </span>
              )}
              <span className="absolute left-1.5 top-1.5 rounded bg-black/55 px-1.5 py-[1px] text-[10px] font-semibold text-white">
                {SOURCE_LABEL[asset.source] ?? asset.source}
              </span>
            </button>

            <div className="space-y-1.5 p-2.5">
              <p className="truncate text-[12px] font-semibold text-[#0d1a2d]" title={asset.filename ?? ''}>
                {asset.filename || '（未命名）'}
              </p>
              <p
                className={cn('truncate text-[10.5px]', asset.alt ? 'text-slate-600' : 'text-slate-400')}
                title={asset.alt ?? ''}
              >
                {asset.alt || '尚無說明'}
              </p>

              {asset.tags.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {asset.tags.slice(0, 4).map((tag) => (
                    <span key={tag} className="rounded bg-slate-100 px-1.5 py-[1px] text-[10px] text-slate-600">
                      {tag}
                    </span>
                  ))}
                  {asset.tags.length > 4 && (
                    <span className="text-[10px] text-slate-400">+{asset.tags.length - 4}</span>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-0.5 pt-0.5">
                <Button
                  size="sm"
                  className="h-6 gap-1 px-1.5 text-[10.5px]"
                  onClick={() => void download(asset)}
                  disabled={downloadingId === asset.id}
                  title="下載原圖"
                >
                  {downloadingId === asset.id ? (
                    <Loader2 size={11} className="animate-spin" />
                  ) : (
                    <Download size={11} />
                  )}
                  下載
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 gap-1 px-1.5 text-[10.5px]"
                  onClick={() => openEdit(asset)}
                >
                  <Pencil size={11} /> 編輯
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm" className="h-6 w-6 px-0 text-slate-400" aria-label="更多操作">
                      <MoreHorizontal size={13} />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem onSelect={() => void copyUrl(asset)} className="text-[12px]">
                      <Copy size={12} className="mr-1.5" /> 複製暫時連結
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => setPendingDelete(asset)}
                      className="text-[12px] text-rose-600 focus:text-rose-700"
                    >
                      <Trash2 size={12} className="mr-1.5" /> 刪除
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </article>
        ))}
      </div>
    );
  };

  const visibleTags = showAllTags ? allTags : allTags.slice(0, TAGS_VISIBLE);

  return (
    <div
      className="space-y-3"
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (event.dataTransfer.files.length > 0) void handleFiles(event.dataTransfer.files);
      }}
    >
      {isModern ? (
        <PageHero
          kicker="工具中心"
          title="素材庫"
          description={`共 ${assets.length} 張 · 拖放圖片到頁面任何位置就能上傳，文章封面與導流圖都從這裡挑。`}
        />
      ) : null}
      <div className={isModern ? 'm-toolbar flex flex-wrap items-center justify-end gap-2' : 'flex flex-wrap items-center justify-between gap-2'}>
        {isModern ? null : (
        <div>
          <h1 className="text-[17px] font-bold text-[#0d1a2d]">素材庫</h1>
          <p className="text-[11.5px] text-muted-foreground">
            共 {assets.length} 張 · 拖放圖片到頁面任何位置就能上傳，文章封面與導流圖都從這裡挑。
          </p>
        </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" className="gap-1.5" onClick={() => inputRef.current?.click()} disabled={acting === 'upload'}>
            {acting === 'upload' ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
            上傳圖片
          </Button>
          <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => void refresh()} disabled={loading}>
            <Loader2 size={13} className={loading ? 'animate-spin' : 'hidden'} />
            重新整理
          </Button>
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(event) => {
          if (event.target.files?.length) void handleFiles(event.target.files);
          event.target.value = '';
        }}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜尋檔名或圖片說明"
            className="h-8 bg-white pl-8 pr-7 text-[12.5px]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100"
              aria-label="清除搜尋"
            >
              <X size={12} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-0.5">
          {([
            { id: 'all' as const, label: '全部' },
            { id: 'upload' as const, label: '手動上傳' },
            { id: 'ai_generated' as const, label: 'AI 生成' },
          ]).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSourceFilter(item.id)}
              className={cn(
                'rounded px-2 py-1 text-[11.5px] font-semibold transition-colors',
                sourceFilter === item.id
                  ? 'bg-[#0d1a2d] text-white'
                  : 'text-slate-500 hover:bg-slate-50 hover:text-[#0d1a2d]',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        {allTags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {visibleTags.map((tag) => {
              const active = activeTags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() =>
                    setActiveTags((previous) =>
                      previous.includes(tag) ? previous.filter((item) => item !== tag) : [...previous, tag],
                    )
                  }
                  className={cn(
                    'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
                    active
                      ? 'border-teal-600 bg-teal-600 text-white'
                      : 'border-[rgba(13,26,45,0.12)] bg-white text-slate-600 hover:border-teal-300',
                  )}
                >
                  {tag}
                </button>
              );
            })}
            {allTags.length > TAGS_VISIBLE && (
              <button
                type="button"
                onClick={() => setShowAllTags((current) => !current)}
                className="inline-flex items-center gap-1 rounded-md border border-transparent px-1.5 py-1 text-[11px] font-semibold text-teal-700 hover:underline"
              >
                {showAllTags ? (
                  <>
                    收起標籤 <ChevronUp size={11} />
                  </>
                ) : (
                  <>
                    展開全部標籤（{allTags.length}） <ChevronDown size={11} />
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </div>

      {dragging && (
        <div className="rounded-lg border-2 border-dashed border-teal-400 bg-teal-50/60 px-4 py-6 text-center text-[12px] font-semibold text-teal-700">
          放開即可上傳
        </div>
      )}

      {renderBody()}

      {/* 編輯（卡片 ⋯ 或 ✏️） */}
      <Dialog open={Boolean(editing)} onOpenChange={(open) => (!open ? setEditing(null) : undefined)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>編輯素材資訊</DialogTitle>
            <DialogDescription>
              標籤用逗號分隔；圖片說明會用於無障礙與搜尋，也會顯示在素材卡片上。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="asset-tags" className="text-[12px] font-semibold text-slate-600">
                標籤
              </Label>
              <Input
                id="asset-tags"
                value={tagsDraft}
                onChange={(event) => setTagsDraft(event.target.value)}
                placeholder="辦公室, 封面"
                className="mt-1 h-9 bg-white text-[13px]"
              />
            </div>
            <div>
              <Label htmlFor="asset-alt" className="text-[12px] font-semibold text-slate-600">
                圖片說明
              </Label>
              <Textarea
                id="asset-alt"
                value={altDraft}
                onChange={(event) => setAltDraft(event.target.value)}
                placeholder="用一句話說明這張圖（例如：主推產品在木桌上的特寫）"
                className="mt-1 min-h-[70px] bg-white text-[13px]"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>取消</Button>
            <Button onClick={() => void saveMeta()}>儲存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 刪除 */}
      <Dialog open={Boolean(pendingDelete)} onOpenChange={(open) => (!open ? setPendingDelete(null) : undefined)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>刪除這張素材？</DialogTitle>
            <DialogDescription>
              刪除後無法復原（不影響已發佈文章裡用到的圖）。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPendingDelete(null)}>取消</Button>
            <Button className="bg-rose-600 hover:bg-rose-700" onClick={() => void confirmDelete()} disabled={!!acting}>
              刪除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 大圖預覽＋就地編輯 */}
      <Dialog open={Boolean(preview)} onOpenChange={(open) => (!open ? setPreview(null) : undefined)}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle className="truncate text-[15px]">{preview?.filename || '素材預覽'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 md:grid-cols-[minmax(0,1.6fr)_minmax(240px,1fr)]">
            <div className="min-w-0 rounded-md border border-[rgba(13,26,45,0.08)] bg-slate-50">
              {preview && urls[preview.id] ? (
                <img
                  src={urls[preview.id]}
                  alt={preview.alt ?? ''}
                  className="max-h-[56vh] w-full object-contain"
                />
              ) : (
                <p className="px-3 py-8 text-center text-[12px] text-muted-foreground">沒有可預覽的圖片。</p>
              )}
            </div>

            <div className="min-w-0 space-y-2.5">
              <Button
                type="button"
                size="sm"
                className="h-8 w-full gap-1.5"
                onClick={() => preview && void download(preview)}
                disabled={!preview || downloadingId === preview.id}
              >
                {preview && downloadingId === preview.id ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Download size={12} />
                )}
                ⬇️ 下載原圖
              </Button>

              <div>
                <Label htmlFor="preview-alt" className="text-[11.5px] font-semibold text-slate-600">
                  圖片說明
                </Label>
                <Textarea
                  id="preview-alt"
                  value={previewAlt}
                  onChange={(event) => setPreviewAlt(event.target.value)}
                  placeholder="用一句話說明這張圖"
                  className="mt-1 min-h-[70px] bg-white text-[12.5px]"
                />
              </div>

              <div>
                <Label htmlFor="preview-tags" className="text-[11.5px] font-semibold text-slate-600">
                  標籤（逗號分隔）
                </Label>
                <Input
                  id="preview-tags"
                  value={previewTags}
                  onChange={(event) => setPreviewTags(event.target.value)}
                  placeholder="封面, 產品"
                  className="mt-1 h-8 bg-white text-[12.5px]"
                />
              </div>

              <div className="flex items-center justify-between gap-1.5 pt-0.5">
                <span className="text-[10.5px] text-muted-foreground">
                  {preview ? SOURCE_LABEL[preview.source] ?? preview.source : ''}
                </span>
                <Button
                  type="button"
                  size="sm"
                  className="h-8 gap-1 px-2.5 text-[11.5px]"
                  onClick={() => void savePreviewMeta()}
                  disabled={previewSaving || !preview}
                >
                  {previewSaving ? <Loader2 size={12} className="animate-spin" /> : null}
                  儲存說明與標籤
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
