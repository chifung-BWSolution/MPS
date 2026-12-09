import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { mainMenuItems } from '@/context/AppContext';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  FEEDBACK_CATEGORY_LABELS,
  FEEDBACK_FORM_CATEGORIES,
  FEEDBACK_RANGES,
  FEEDBACK_STATUS_LABELS,
  feedbackErrorMessage,
  feedbackToolLabel,
  fetchAdminFeedback,
  fetchFeedbackImages,
  fetchSubmitterNames,
  filterFeedbackRows,
  formatAverageRating,
  formatContextEntries,
  feedbackSinceIso,
  rowInScope,
  saveAdminFeedback,
  summarizeFeedback,
  type AdminFeedbackRow,
} from '@/lib/systemFeedback';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 20;
const submittedTime = new Intl.DateTimeFormat('zh-HK', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Hong_Kong',
});
const statusColors: Record<string, string> = {
  new: 'bg-slate-100 text-slate-700',
  in_progress: 'bg-amber-50 text-amber-800',
  resolved: 'bg-teal-50 text-teal-700',
  closed: 'bg-slate-100 text-slate-600',
};

const scopes = [
  { id: 'all', label: '全站' },
  ...mainMenuItems.filter((item) => !item.retired).map((item) => ({ id: item.id, label: item.label })),
];

export function SystemFeedbackSettings() {
  const [rangeId, setRangeId] = useState('30');
  const [scope, setScope] = useState('all');
  const [toolKey, setToolKey] = useState('all');
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState('open');
  const [showPureUp, setShowPureUp] = useState(false);
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<AdminFeedbackRow[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [truncated, setTruncated] = useState(false);
  const [selected, setSelected] = useState<AdminFeedbackRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const range = FEEDBACK_RANGES.find((item) => item.id === rangeId) ?? FEEDBACK_RANGES[1];
    try {
      const result = await fetchAdminFeedback(feedbackSinceIso(range.days));
      setRows(result.rows);
      setTruncated(result.truncated);
      setNames(await fetchSubmitterNames(result.rows.map((row) => row.submitted_by)));
    } catch (loadError) {
      setRows([]);
      setError(loadErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, [rangeId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    setPage(0);
  }, [scope, toolKey, category, status, showPureUp, rangeId]);

  const scoped = useMemo(() => rows.filter((row) => rowInScope(row, scope)), [rows, scope]);
  const summary = useMemo(() => summarizeFeedback(scoped), [scoped]);
  const filtered = useMemo(
    () => filterFeedbackRows(rows, { scope, toolKey, category, status, showPureUp }),
    [rows, scope, toolKey, category, status, showPureUp],
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <Filter label="範圍" value={scope} onChange={(value) => { setScope(value); setToolKey('all'); }}>
            {scopes.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </Filter>
          <Filter label="時間" value={rangeId} onChange={setRangeId}>
            {FEEDBACK_RANGES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </Filter>
        </div>
        <Button type="button" variant="outline" disabled={loading} onClick={() => void load()}>重新載入</Button>
      </div>

      {error ? <p role="alert" className="text-sm text-rose-700">{error}</p> : null}
      {truncated ? <p className="text-sm text-amber-800">這個時間範圍只統計最新 5000 筆。</p> : null}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Kpi title="待處理反饋" value={`${summary.pending} 則`} detail={summary.urgent > 0 ? `含 ${summary.urgent} 緊急` : '沒有緊急項目'} />
        <Kpi
          title="工具整體平均評分"
          value={summary.averageRating == null ? '—' : `★ ${formatAverageRating(summary.averageRating)} / 5.0`}
          detail={`共 ${summary.ratingCount} 筆星級評價`}
        />
        <Kpi
          title="AI 產出 👍 滿意率"
          value={summary.satisfaction == null ? '—' : `${summary.satisfaction}%`}
          detail={summary.up + summary.down > 0 ? `👍 ${summary.up} / 👎 ${summary.down}` : '這個範圍還沒有微反饋'}
        />
        <Kpi
          title="已解決閉環數"
          value={`${summary.resolved} 則`}
          detail={summary.replyRate == null ? '尚未有需要回覆的反饋' : `平均回覆率 ${summary.replyRate}%`}
        />
      </div>

      <section className="overflow-hidden rounded-md border border-border/50">
        <div className="border-b bg-muted/40 px-4 py-2 text-sm font-medium">各工具健康度一覽（點擊任一列可快速篩選下方明細）</div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="px-4">工具名稱</TableHead>
                <TableHead className="px-4">平均星級</TableHead>
                <TableHead className="px-4">AI 👍 滿意率</TableHead>
                <TableHead className="px-4">待處理</TableHead>
                <TableHead className="px-4">累計反饋</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.tools.map((tool) => (
                <TableRow key={tool.key} className={toolKey === tool.key ? 'bg-teal-50/70' : undefined}>
                  <TableCell className="px-4">
                    <button
                      type="button"
                      className="text-left font-medium hover:text-teal-700 hover:underline"
                      onClick={() => setToolKey(tool.key)}
                    >
                      {tool.label}
                    </button>
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-4">
                    {tool.averageRating == null ? '—' : `★ ${formatAverageRating(tool.averageRating)} (${tool.ratingCount})`}
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-4">
                    {tool.workbench ? '—（工作台）' : tool.satisfaction == null ? '—' : `${tool.satisfaction}%（${tool.up}/${tool.up + tool.down}）`}
                  </TableCell>
                  <TableCell className="px-4">{tool.pending}</TableCell>
                  <TableCell className="px-4">{tool.total}</TableCell>
                </TableRow>
              ))}
              {summary.tools.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="px-4 py-6 text-muted-foreground">
                    {loading ? '載入中…' : '這個範圍未有反饋'}
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>
      </section>

      <div className="flex flex-wrap items-end gap-3">
        <Filter label="工具" value={toolKey} onChange={setToolKey}>
          <option value="all">全部工具</option>
          {summary.tools.map((tool) => <option key={tool.key} value={tool.key}>{tool.label}</option>)}
        </Filter>
        <Filter label="分類" value={category} onChange={setCategory}>
          <option value="all">全部分類</option>
          {FEEDBACK_FORM_CATEGORIES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          <option value="micro_rating">AI 微反饋</option>
          <option value="general">一般意見</option>
        </Filter>
        <Filter label="狀態" value={status} onChange={setStatus}>
          <option value="open">待處理＋處理中</option>
          <option value="new">待處理</option>
          <option value="in_progress">處理中</option>
          <option value="resolved">已解決</option>
          <option value="closed">已關閉</option>
          <option value="all">全部狀態</option>
        </Filter>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" checked={showPureUp} onChange={(event) => setShowPureUp(event.target.checked)} />
          顯示純 👍 打卡紀錄
        </label>
      </div>

      <div className="overflow-hidden rounded-md border border-border/50">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="px-4">工具／頁面</TableHead>
                <TableHead className="px-4">分類</TableHead>
                <TableHead className="px-4">評價</TableHead>
                <TableHead className="min-w-48 px-4">意見摘要</TableHead>
                <TableHead className="px-4">狀態</TableHead>
                <TableHead className="px-4">提交人</TableHead>
                <TableHead className="px-4">時間</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="px-4">{feedbackToolLabel(item)}</TableCell>
                  <TableCell className="whitespace-nowrap px-4">{FEEDBACK_CATEGORY_LABELS[item.category] ?? item.category}</TableCell>
                  <TableCell className="whitespace-nowrap px-4">{ratingLabel(item)}</TableCell>
                  <TableCell className="px-4">
                    <button
                      type="button"
                      className="line-clamp-2 break-all text-left font-medium hover:text-teal-700 hover:underline"
                      onClick={() => setSelected(item)}
                    >
                      {summaryText(item)}
                      {item.urgency >= 3 ? <span className="ml-2 rounded-full bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-700">緊急</span> : null}
                    </button>
                  </TableCell>
                  <TableCell className="px-4">
                    <span className={cn('inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', statusColors[item.status] ?? 'bg-slate-100')}>
                      {FEEDBACK_STATUS_LABELS[item.status] ?? item.status}
                    </span>
                  </TableCell>
                  <TableCell className="px-4 text-muted-foreground">{personLabel(item, names)}</TableCell>
                  <TableCell className="whitespace-nowrap px-4 text-muted-foreground">{formatTime(item.created_at)}</TableCell>
                </TableRow>
              ))}
              {visible.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="px-4 py-6 text-muted-foreground">
                    {loading ? '載入中…' : error ? '暫時無法顯示反饋' : '這個篩選沒有反饋'}
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 text-sm">
        <p className="text-muted-foreground">共 {filtered.length} 筆</p>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" disabled={safePage <= 0} onClick={() => setPage(safePage - 1)}>上一頁</Button>
          <span>{safePage + 1} / {pageCount}</span>
          <Button type="button" variant="outline" disabled={safePage + 1 >= pageCount} onClick={() => setPage(safePage + 1)}>下一頁</Button>
        </div>
      </div>

      {selected ? (
        <StatusDialog
          item={selected}
          names={names}
          onClose={() => setSelected(null)}
          onSaved={(updated) => {
            setRows((current) => current.map((row) => row.id === updated.id ? updated : row));
            setSelected(updated);
          }}
        />
      ) : null}
    </div>
  );
}

function Filter({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="grid gap-1 text-xs font-medium text-muted-foreground">
      {label}
      <select
        className="h-9 rounded-md border bg-background px-2 text-sm font-medium text-[#0d1a2d]"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {children}
      </select>
    </label>
  );
}

function Kpi({ title, value, detail }: { title: string; value: string; detail: string }) {
  return (
    <section className="rounded-md border border-border/60 bg-white px-4 py-3">
      <p className="text-xs text-muted-foreground">{title}</p>
      <p className="mt-1 text-xl font-semibold text-[#0d1a2d]">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </section>
  );
}

function StatusDialog({
  item,
  names,
  onClose,
  onSaved,
}: {
  item: AdminFeedbackRow;
  names: Map<string, string>;
  onClose: () => void;
  onSaved: (row: AdminFeedbackRow) => void;
}) {
  const [current, setCurrent] = useState(item);
  const [status, setStatus] = useState(item.status);
  const [reply, setReply] = useState(item.admin_reply ?? '');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [stale, setStale] = useState(false);
  const [images, setImages] = useState<string[] | null>(null);
  const [imageError, setImageError] = useState(false);
  const [zoomed, setZoomed] = useState<string | null>(null);
  const context = formatContextEntries(current.context_meta);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const loaded = await fetchFeedbackImages(item.id);
        if (!controller.signal.aborted) setImages(loaded);
      } catch {
        if (!controller.signal.aborted) {
          setImageError(true);
          setImages([]);
        }
      }
    })();
    return () => controller.abort();
  }, [item.id]);

  async function save() {
    if (pending || stale) return;
    const unchanged = status === current.status && (reply.trim() || '') === (current.admin_reply?.trim() || '');
    if (unchanged) {
      setMessage('沒有需要保存的變更。');
      return;
    }
    setPending(true);
    setMessage('');
    try {
      const saved = await saveAdminFeedback({
        id: current.id,
        revision: current.revision,
        status,
        adminReply: reply,
      });
      if (!saved) {
        setStale(true);
        setMessage('狀態已變更或權限已更新。請關閉詳情並重新載入列表。');
        return;
      }
      const updated: AdminFeedbackRow = {
        ...current,
        status: saved.status,
        revision: saved.revision,
        admin_reply: saved.admin_reply,
        replied_at: saved.replied_at,
        replied_by_email: saved.replied_by_email,
        status_updated_at: saved.status_updated_at,
      };
      setCurrent(updated);
      onSaved(updated);
      toast.success('已保存');
    } catch (saveError) {
      setMessage(feedbackErrorMessage(saveError));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next && !pending) onClose(); }}>
      <DialogContent aria-describedby={undefined} className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>反饋詳情</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-left text-sm">
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <p>提交人：{personLabel(current, names)}</p>
            <p className="mt-1">工具：{feedbackToolLabel(current)}</p>
            <p className="mt-1 break-all text-xs text-muted-foreground">
              module_id：{current.module_id ?? '—'}　sub_module_id：{current.sub_module_id ?? '—'}
              {current.page_label ? `　當時頁面：${current.page_label}` : ''}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-white px-2 py-0.5 text-xs">{FEEDBACK_CATEGORY_LABELS[current.category] ?? current.category}</span>
              {current.urgency >= 3 ? <span className="rounded-full bg-rose-50 px-2 py-0.5 text-xs text-rose-700">緊急</span> : null}
              <span>{ratingLabel(current)}</span>
              <span className="text-xs text-muted-foreground">{formatTime(current.created_at)}</span>
            </div>
          </div>
          {current.body ? <p className="whitespace-pre-wrap break-words text-base leading-7">{current.body}</p> : null}
          {context.length > 0 ? (
            <details className="rounded-md border border-slate-200 px-3 py-2">
              <summary className="cursor-pointer font-medium">AI 上下文（{context.length}）</summary>
              <dl className="mt-2 grid gap-2 sm:grid-cols-2">
                {context.map((entry) => (
                  <div key={entry.label}>
                    <dt className="text-xs text-muted-foreground">{entry.label}</dt>
                    <dd className="break-words">{entry.value}</dd>
                  </div>
                ))}
              </dl>
            </details>
          ) : null}
          {images === null ? <p className="text-muted-foreground">載入圖片中…</p> : null}
          {imageError ? <p role="alert" className="text-rose-700">未能載入圖片。</p> : null}
          {images && images.length > 0 ? (
            <ul className="flex flex-wrap gap-2">
              {images.map((image, index) => (
                <li key={`${index}-${image.slice(0, 32)}`}>
                  <button type="button" onClick={() => setZoomed(image)} className="block overflow-hidden rounded-md border">
                    <img src={image} alt={`附圖 ${index + 1}`} className="h-24 w-24 object-cover" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <label htmlFor="mps-feedback-admin-reply" className="font-semibold">回覆提交同事（選填，保存後員工將於反饋紀錄看到此回覆）</label>
          <textarea
            id="mps-feedback-admin-reply"
            rows={4}
            maxLength={2000}
            value={reply}
            disabled={pending || stale}
            className="w-full rounded-md border p-2"
            onChange={(event) => setReply(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">{[...reply].length} / 2000</p>
          {message ? <p role="alert" className="text-rose-700">{message}</p> : null}
        </div>
        <DialogFooter className="gap-3 sm:space-x-0">
          <select
            aria-label="處理狀態"
            className="h-9 rounded-md border bg-background px-3 text-sm font-medium disabled:opacity-60"
            value={status}
            disabled={pending || stale}
            onChange={(event) => setStatus(event.target.value)}
          >
            {Object.entries(FEEDBACK_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <Button type="button" disabled={pending || stale} onClick={() => void save()}>
            {pending ? '保存中…' : '保存變更'}
          </Button>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>關閉</Button>
        </DialogFooter>
        {zoomed ? createPortal(
          <button
            type="button"
            className="fixed inset-0 z-[140] flex items-center justify-center bg-black/80 p-6"
            aria-label="關閉放大圖片"
            onClick={() => setZoomed(null)}
          >
            <img src={zoomed} alt="放大附圖" className="max-h-full max-w-full object-contain" />
          </button>,
          document.body,
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ratingLabel(row: AdminFeedbackRow): string {
  const parts: string[] = [];
  if (row.sentiment === 'up') parts.push(row.category === 'micro_rating' ? '👍' : '💐');
  if (row.sentiment === 'down') parts.push(row.category === 'micro_rating' ? '👎' : '🥚');
  if (row.rating != null) parts.push(`★ ${row.rating}/5`);
  return parts.length > 0 ? parts.join(' ') : '—';
}

function summaryText(row: AdminFeedbackRow): string {
  const tags = Array.isArray(row.context_meta?.dissatisfaction_tags)
    ? row.context_meta.dissatisfaction_tags.filter((item): item is string => typeof item === 'string')
    : [];
  const body = row.body.trim();
  const prefix = tags.length > 0 ? `[${tags.join('、')}]` : '';
  if (prefix && body) return `${prefix} ${body}`;
  return prefix || body || '—';
}

function personLabel(row: AdminFeedbackRow, names: Map<string, string>): string {
  const name = names.get(row.submitted_by);
  if (name && row.submitter_email) return `${name} (${row.submitter_email})`;
  return name || row.submitter_email || '—';
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return submittedTime.format(date);
}

function loadErrorMessage(error: unknown): string {
  const raw = error instanceof Error
    ? error.message
    : typeof error === 'object' && error && 'message' in error
      ? String((error as { message: unknown }).message ?? '')
      : '';
  const code = typeof error === 'object' && error && 'code' in error ? String((error as { code: unknown }).code ?? '') : '';
  if (code === '42501' || /permission|row-level|policy/i.test(raw)) {
    return '未能載入反饋。只有管理層可以查看。';
  }
  return feedbackErrorMessage(error) === '未能完成，請再試。' ? '未能載入反饋。請再試。' : feedbackErrorMessage(error);
}
