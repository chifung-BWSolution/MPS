import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { READDY_CONVERSION_RESULT_TO } from '@/lib/readdyConversionMail';
import { isTemplateRoutePath } from '@/lib/readdyFramerProgress';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { ReaddyDiscoveredPage, ReaddyPageKind } from '@/types/readdyFramer';

const KIND_LABELS: Record<ReaddyPageKind, string> = {
  home: '主頁',
  page: '頁面',
  'layout-page': 'Layout頁',
  article: '文章',
  'locale-mirror': '簡中映射',
  'not-found': '404',
  'single-file': '單檔',
};

export interface ConvertPagesConfirmOptions {
  sendEmail: boolean;
}

interface ConvertPagesDialogProps {
  open: boolean;
  pages: ReaddyDiscoveredPage[];
  activePageId: string | null;
  parsing: boolean;
  running: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectPage: (page: ReaddyDiscoveredPage) => void;
  onParse: () => void;
  onConfirm: (pageIds: string[], options: ConvertPagesConfirmOptions) => void;
}

function selectablePages(pages: ReaddyDiscoveredPage[]) {
  return pages.filter((page) => !isTemplateRoutePath(page.path));
}

export function ConvertPagesDialog({
  open,
  pages,
  activePageId,
  parsing,
  running,
  onOpenChange,
  onSelectPage,
  onParse,
  onConfirm,
}: ConvertPagesDialogProps) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('all');
  const [hideDone, setHideDone] = useState(false);
  const [sendEmail, setSendEmail] = useState(true);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setSelected(new Set(selectablePages(pagesRef.current).map((page) => page.id)));
      setSearch('');
      setKindFilter('all');
      setHideDone(false);
      setSendEmail(true);
    }
    wasOpenRef.current = open;
  }, [open]);

  const filteredPages = useMemo(() => {
    const query = search.trim().toLowerCase();
    return pages.filter((page) => {
      if (kindFilter === 'core' && (page.pageKind === 'article' || page.pageKind === 'locale-mirror')) {
        return false;
      }
      if (kindFilter === 'article' && page.pageKind !== 'article') return false;
      if (kindFilter === 'mirror' && page.pageKind !== 'locale-mirror') return false;
      if (hideDone && (page.migrationStatus === 'migrated' || page.migrationStatus === 'skipped')) {
        return false;
      }
      if (query) {
        const haystack = `${page.path} ${page.title} ${page.sourceFile}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [pages, search, kindFilter, hideDone]);

  const visibleSelectable = filteredPages.filter((page) => !isTemplateRoutePath(page.path));
  const selectedCount = pages.filter((page) => selected.has(page.id)).length;
  const allVisibleChecked =
    visibleSelectable.length > 0 && visibleSelectable.every((page) => selected.has(page.id));

  const toggle = (pageId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(pageId)) next.delete(pageId);
      else next.add(pageId);
      return next;
    });
  };

  const toggleVisible = () => {
    setSelected((current) => {
      const next = new Set(current);
      if (allVisibleChecked) {
        for (const page of visibleSelectable) next.delete(page.id);
      } else {
        for (const page of visibleSelectable) next.add(page.id);
      }
      return next;
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl bg-white border-slate-200">
        <DialogHeader>
          <DialogTitle className="text-[16px] font-bold text-[#101B2D]">選擇轉換頁面</DialogTitle>
          <DialogDescription className="text-[12px] text-slate-500">
            勾選要寫進 Framer 的頁面，打開時已全選。點頁名可切到該頁，再按「解析此頁」。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2.5">
          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 focus-within:border-[#0BB59B] focus-within:bg-white">
            <Search size={13} className="text-slate-400 shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜尋路由、標題或檔名…"
              className="w-full bg-transparent text-[12px] text-[#101B2D] outline-none placeholder:text-slate-400"
            />
          </div>

          <div className="flex items-center gap-1">
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
              {[
                { id: 'all', label: '全類型' },
                { id: 'core', label: '核心頁面' },
                { id: 'article', label: '文章頁' },
                { id: 'mirror', label: '語言映射' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setKindFilter(tab.id)}
                  className={cn(
                    'shrink-0 px-2 py-0.5 rounded text-[10.5px] font-medium transition-colors whitespace-nowrap',
                    kindFilter === tab.id
                      ? 'bg-teal-50 text-[#08967F] border border-teal-200 font-semibold'
                      : 'text-slate-500 hover:text-[#101B2D] border border-transparent',
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <label className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[10.5px] text-slate-500 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hideDone}
                onChange={(event) => setHideDone(event.target.checked)}
                className="rounded border-slate-300 accent-[#0BB59B]"
              />
              <span>隱藏已搬/跳過</span>
            </label>
          </div>

          <div className="rounded-lg border border-slate-200/90 overflow-hidden">
            <label className="flex items-center gap-2 px-3 py-2 border-b border-slate-100 bg-slate-50/80 text-[11.5px] text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={allVisibleChecked}
                onChange={toggleVisible}
                className="rounded border-slate-300 accent-[#0BB59B]"
              />
              <span>全選目前列表</span>
              <span className="ml-auto font-mono tabular-nums text-slate-400">
                {selectedCount}/{selectablePages(pages).length}
              </span>
            </label>
            <div className="max-h-[360px] overflow-y-auto divide-y divide-slate-100">
              {filteredPages.length === 0 ? (
                <div className="p-6 text-center text-[11.5px] text-slate-400">找不到符合條件的頁面</div>
              ) : (
                filteredPages.map((page) => {
                  const blocked = isTemplateRoutePath(page.path);
                  const checked = selected.has(page.id);
                  const active = activePageId === page.id;
                  return (
                    <div
                      key={page.id}
                      className={cn(
                        'flex items-start gap-2.5 px-3 py-2.5',
                        blocked && 'opacity-50',
                        active ? 'bg-teal-50/80' : checked && 'bg-teal-50/40',
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={blocked}
                        aria-label={`轉換 ${page.title}`}
                        onChange={() => toggle(page.id)}
                        className="mt-0.5 rounded border-slate-300 accent-[#0BB59B] disabled:cursor-not-allowed"
                      />
                      <button
                        type="button"
                        onClick={() => onSelectPage(page)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[12px] font-semibold text-[#101B2D] truncate">{page.title}</span>
                          <span className="px-1.5 py-0.2 rounded bg-teal-50 text-[#08967F] text-[9.5px] font-medium shrink-0">
                            {KIND_LABELS[page.pageKind] || page.pageKind}
                          </span>
                          {blocked && (
                            <span className="text-[9.5px] text-slate-400 shrink-0">模板頁不可轉</span>
                          )}
                        </span>
                        <span className="block text-[10.5px] font-mono text-slate-400 truncate mt-0.5">
                          {page.path}
                        </span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/90 bg-slate-50/70 px-3 py-2">
            <label className="inline-flex items-center gap-2 text-[11.5px] text-[#101B2D] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={sendEmail}
                disabled={running}
                onChange={(event) => setSendEmail(event.target.checked)}
                className="rounded border-slate-300 accent-[#0BB59B] disabled:cursor-not-allowed"
              />
              <span>轉換完成後寄送通知郵件</span>
            </label>
            <span className="text-[10.5px] font-mono text-slate-400 truncate">
              {sendEmail ? READDY_CONVERSION_RESULT_TO : '不寄送'}
            </span>
          </div>
        </div>

        <DialogFooter className="sm:justify-between sm:space-x-3">
          <span className="text-[11px] text-slate-400 sm:self-center">已勾選 {selectedCount} 頁</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={parsing || running}
              onClick={() => {
                onOpenChange(false);
                onParse();
              }}
              className="inline-flex items-center justify-center rounded-lg bg-[#101B2D] px-3 py-2 text-[12px] font-semibold text-white transition-colors hover:bg-[#192842] disabled:opacity-45"
            >
              {parsing ? '解析中…' : '解析此頁'}
            </button>
            <button
              type="button"
              disabled={running || selectedCount === 0}
              onClick={() => onConfirm([...selected], { sendEmail })}
              className="inline-flex items-center justify-center rounded-lg bg-[#0BB59B] px-3 py-2 text-[12px] font-semibold text-white transition-colors hover:bg-[#09a78e] disabled:opacity-50"
            >
              開始轉換
            </button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
