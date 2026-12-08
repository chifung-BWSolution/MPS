import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, MessageSquare, Star } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/context/AppContext';
import { useReaddyConversionJob } from '@/context/ReaddyConversionJobContext';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  FEEDBACK_CATEGORY_LABELS,
  FEEDBACK_DOCK_STORAGE_KEY,
  FEEDBACK_IMAGE_LIMIT,
  FEEDBACK_STATUS_LABELS,
  countMyFeedbackUpdates,
  defaultFeedbackCategory,
  feedbackContentValid,
  feedbackErrorMessage,
  feedbackToolLabel,
  feedbackUrgency,
  imageFilesFromClipboard,
  isFeedbackUnread,
  listMyFeedback,
  markMyFeedbackSeen,
  prepareFeedbackImage,
  resolveFeedbackLocation,
  submitSystemFeedback,
  visibleFeedbackCategories,
  type FeedbackFormCategory,
  type FeedbackLocation,
  type MyFeedbackRow,
} from '@/lib/systemFeedback';
import { cn } from '@/lib/utils';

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

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(FEEDBACK_DOCK_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeCollapsed(collapsed: boolean) {
  try {
    localStorage.setItem(FEEDBACK_DOCK_STORAGE_KEY, collapsed ? '1' : '0');
  } catch {
    // The dock still works for this visit when storage is blocked.
  }
}

export function FloatingFeedbackDock() {
  const { user, currentModule, currentSubModule } = useApp();
  const readdyPhase = useReaddyConversionJob().phase;
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const lifted = readdyPhase !== 'idle';

  const refreshUnread = useCallback(async () => {
    try {
      setUnread(await countMyFeedbackUpdates());
    } catch {
      // The badge stays quiet when the count cannot be read.
    }
  }, []);

  useEffect(() => {
    void refreshUnread();
    const timer = window.setInterval(() => void refreshUnread(), 60_000);
    const onFocus = () => void refreshUnread();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshUnread]);

  const hint = unread > 0 ? `您有 ${unread} 則反饋已更新進度` : '意見反饋';

  return (
    <>
      <div
        className={cn(
          'fixed z-[65] transition-[bottom] duration-200',
          lifted ? 'bottom-[68px]' : 'bottom-4',
          collapsed ? 'right-0' : 'right-4',
        )}
        title={hint}
      >
        {collapsed ? (
          <button
            type="button"
            className="relative flex h-9 w-8 items-center justify-center rounded-l-md border border-slate-200/90 bg-white/95 text-[#0d1a2d] shadow-md backdrop-blur hover:border-teal-300 hover:text-teal-700"
            aria-label={unread > 0 ? `展開意見反饋，${hint}` : '展開意見反饋'}
            onClick={() => {
              setCollapsed(false);
              writeCollapsed(false);
            }}
          >
            <ChevronLeft size={12} aria-hidden="true" />
            <MessageSquare size={14} aria-hidden="true" />
          </button>
        ) : (
          <div className="group flex h-9 items-stretch overflow-hidden rounded-full border border-slate-200/90 bg-white/95 text-[#0d1a2d] shadow-md backdrop-blur transition-colors hover:border-teal-300 focus-within:border-teal-300">
            <button
              type="button"
              className="inline-flex items-center text-sm font-medium hover:text-teal-700"
              aria-label={unread > 0 ? hint : '意見反饋'}
              aria-haspopup="dialog"
              aria-expanded={open}
              onClick={() => setOpen(true)}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center">
                <MessageSquare size={15} aria-hidden="true" />
              </span>
              <span aria-hidden="true" className="max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-all duration-200 group-hover:max-w-[4.75rem] group-hover:pr-3 group-hover:opacity-100 group-focus-within:max-w-[4.75rem] group-focus-within:pr-3 group-focus-within:opacity-100">
                意見反饋
              </span>
            </button>
            <button
              type="button"
              tabIndex={-1}
              className="inline-flex w-0 items-center justify-center overflow-hidden border-l-0 opacity-0 pointer-events-none transition-all duration-200 hover:text-teal-700 group-hover:pointer-events-auto group-hover:w-8 group-hover:border-l group-hover:border-slate-200/90 group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:w-8 group-focus-within:border-l group-focus-within:border-slate-200/90 group-focus-within:opacity-100"
              aria-label="收合意見反饋"
              onClick={() => {
                setCollapsed(true);
                writeCollapsed(true);
              }}
            >
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </div>
        )}
        {unread > 0 ? <UnreadDot /> : null}
      </div>
      <FeedbackDialog
        open={open}
        unread={unread}
        userName={user.name}
        userEmail={user.email}
        moduleId={currentModule}
        subModuleId={currentSubModule}
        onOpenChange={setOpen}
        onSeen={() => setUnread(0)}
      />
    </>
  );
}

function UnreadDot() {
  return <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-teal-500" />;
}

function FeedbackDialog({
  open,
  unread,
  userName,
  userEmail,
  moduleId,
  subModuleId,
  onOpenChange,
  onSeen,
}: {
  open: boolean;
  unread: number;
  userName: string;
  userEmail: string;
  moduleId: string;
  subModuleId: string;
  onOpenChange: (open: boolean) => void;
  onSeen: () => void;
}) {
  const [tab, setTab] = useState<'submit' | 'records'>('submit');
  const [location, setLocation] = useState<FeedbackLocation>(() => resolveFeedbackLocation(moduleId, subModuleId));
  const [category, setCategory] = useState<FeedbackFormCategory>('bug');
  const [rating, setRating] = useState<number | null>(null);
  const [body, setBody] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [images, setImages] = useState<Array<{ id: string; name: string; dataUrl: string }>>([]);
  const [imageError, setImageError] = useState('');
  const [compressing, setCompressing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [records, setRecords] = useState<MyFeedbackRow[]>([]);
  const [recordsError, setRecordsError] = useState('');
  const [recordsLoading, setRecordsLoading] = useState(false);
  const requestId = useRef<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const imageBatch = useRef(0);
  const imagesRef = useRef(images);
  const pendingRef = useRef(false);
  const compressingRef = useRef(false);
  const moduleRef = useRef(moduleId);
  const subRef = useRef(subModuleId);
  imagesRef.current = images;
  moduleRef.current = moduleId;
  subRef.current = subModuleId;

  const resetForm = useCallback((nextModule: string, nextSub: string) => {
    const nextLocation = resolveFeedbackLocation(nextModule, nextSub);
    imageBatch.current += 1;
    compressingRef.current = false;
    requestId.current = null;
    setCompressing(false);
    setLocation(nextLocation);
    setCategory(defaultFeedbackCategory(nextLocation));
    setRating(null);
    setBody('');
    setBlocked(false);
    setImages([]);
    setImageError('');
    setError('');
    setDragging(false);
    setTab('submit');
  }, []);

  useEffect(() => {
    if (!open) {
      imageBatch.current += 1;
      compressingRef.current = false;
      return;
    }
    resetForm(moduleRef.current, subRef.current);
    let cancelled = false;
    setRecords([]);
    setRecordsLoading(true);
    setRecordsError('');
    void listMyFeedback()
      .then((rows) => {
        if (!cancelled) setRecords(rows);
      })
      .catch((loadError) => {
        if (!cancelled) setRecordsError(feedbackErrorMessage(loadError));
      })
      .finally(() => {
        if (!cancelled) setRecordsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, resetForm]);

  const addImages = useCallback(async (files: File[]) => {
    if (pendingRef.current || compressingRef.current || files.length === 0) return;
    const room = FEEDBACK_IMAGE_LIMIT - imagesRef.current.length;
    if (room <= 0 || files.length > room) {
      setImageError('最多可附加 3 張圖片。');
      return;
    }
    const batch = imageBatch.current;
    compressingRef.current = true;
    setCompressing(true);
    setImageError('');
    try {
      const next: Array<{ id: string; name: string; dataUrl: string }> = [];
      for (const file of files) {
        next.push({
          id: crypto.randomUUID(),
          name: file.name || '截圖',
          dataUrl: await prepareFeedbackImage(file),
        });
      }
      if (imageBatch.current !== batch) return;
      requestId.current = null;
      setImages((current) => [...current, ...next].slice(0, FEEDBACK_IMAGE_LIMIT));
    } catch (prepareError) {
      if (imageBatch.current === batch) setImageError(feedbackErrorMessage(prepareError));
    } finally {
      if (imageBatch.current === batch) {
        compressingRef.current = false;
        setCompressing(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPaste = (event: ClipboardEvent) => {
      const files = imageFilesFromClipboard(event.clipboardData);
      if (files.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      void addImages(files);
    };
    window.addEventListener('paste', onPaste, true);
    return () => window.removeEventListener('paste', onPaste, true);
  }, [open, addImages]);

  async function showRecords() {
    setTab('records');
    try {
      await markMyFeedbackSeen();
      onSeen();
      setRecords((current) => current.map((row) => (
        isFeedbackUnread(row) ? { ...row, staff_seen_at: new Date().toISOString() } : row
      )));
    } catch (markError) {
      setRecordsError(feedbackErrorMessage(markError));
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending || compressing || !feedbackContentValid({ rating, sentiment: null, body })) return;
    requestId.current ??= crypto.randomUUID();
    pendingRef.current = true;
    setPending(true);
    setError('');
    try {
      await submitSystemFeedback({
        requestId: requestId.current,
        body,
        urgency: feedbackUrgency(category, blocked),
        pageLabel: location.pageLabel,
        rating,
        moduleId: location.moduleId,
        subModuleId: location.subModuleId,
        category,
        sentiment: null,
        contextMeta: null,
        images: images.map((image) => image.dataUrl),
      });
      toast.success('意見已提交');
      onOpenChange(false);
    } catch (submitError) {
      setError(feedbackErrorMessage(submitError));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  const categories = visibleFeedbackCategories(location.moduleId);
  const textRequired = rating == null;
  const canSubmit = feedbackContentValid({ rating, sentiment: null, body }) && !pending && !compressing;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!pending) onOpenChange(next); }}>
      <DialogContent aria-describedby={undefined} className="max-w-[500px]">
        <DialogHeader>
          <DialogTitle>意見反饋與紀錄</DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className={cn('rounded-md border px-2 py-2 text-sm font-medium', tab === 'submit' ? 'border-teal-600 bg-teal-50 text-teal-800' : 'border-slate-200')}
            onClick={() => setTab('submit')}
          >
            提交反饋
          </button>
          <button
            type="button"
            className={cn('rounded-md border px-2 py-2 text-sm font-medium', tab === 'records' ? 'border-teal-600 bg-teal-50 text-teal-800' : 'border-slate-200')}
            onClick={() => void showRecords()}
          >
            我的紀錄{unread > 0 ? `（${unread} 則新更新）` : ''}
            {unread > 0 ? <span aria-hidden="true" className="ml-1 inline-block h-2 w-2 rounded-full bg-teal-500" /> : null}
          </button>
        </div>

        {tab === 'submit' ? (
          <form id="mps-feedback-dock-form" className="grid gap-3 text-left" onSubmit={(event) => void submit(event)}>
            <p className="text-sm text-[#0d1a2d]">📍 當前位置：{location.pageLabel}</p>
            <p className="text-sm text-[#0d1a2d]">👤 提交同事：{userName}{userEmail ? ` (${userEmail})` : ''}</p>
            <fieldset className="grid gap-2">
              <legend className="text-sm font-semibold">反饋類型</legend>
              <div className="flex flex-wrap gap-2">
                {categories.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={category === item.id}
                    disabled={pending}
                    className={cn(
                      'rounded-full border px-2.5 py-1 text-[13px]',
                      category === item.id ? 'border-teal-600 bg-teal-50 text-teal-800' : 'border-slate-200',
                    )}
                    onClick={() => {
                      requestId.current = null;
                      setCategory(item.id);
                    }}
                  >
                    {item.icon} {item.label}
                  </button>
                ))}
              </div>
            </fieldset>
            <div>
              <p className="text-sm font-semibold" id="mps-feedback-rating-label">工具整體評分（選填，僅供內部開發團隊參考）</p>
              <div className="mt-1 flex gap-1" role="group" aria-labelledby="mps-feedback-rating-label">
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-label={rating === value ? `取消 ${value} 星` : `${value} 星`}
                    aria-pressed={rating === value}
                    disabled={pending}
                    className="rounded-md p-1 hover:bg-slate-100"
                    onClick={() => {
                      requestId.current = null;
                      setRating((current) => (current === value ? null : value));
                    }}
                  >
                    <Star size={20} className={rating != null && value <= rating ? 'fill-amber-400 text-amber-500' : 'text-slate-300'} />
                  </button>
                ))}
              </div>
            </div>
            <label htmlFor="mps-feedback-dock-body" className="text-sm font-semibold">
              具體說明{textRequired ? '' : '（選填）'}
            </label>
            <textarea
              id="mps-feedback-dock-body"
              rows={4}
              maxLength={4000}
              required={textRequired}
              disabled={pending}
              value={body}
              placeholder="請簡述剛才點了哪個按鈕、出現什麼錯誤畫面…"
              className="w-full rounded-md border p-2 text-sm"
              onChange={(event) => {
                requestId.current = null;
                setBody(event.target.value);
              }}
            />
            {category === 'bug' ? (
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={blocked}
                  disabled={pending}
                  onChange={(event) => {
                    requestId.current = null;
                    setBlocked(event.target.checked);
                  }}
                />
                此問題完全卡住我目前的工作（標為緊急）
              </label>
            ) : null}
            <div>
              <p className="text-sm font-semibold">畫面截圖（選填）</p>
              <p className="text-xs text-muted-foreground">支援直接按 Ctrl+V 貼上截圖、拖放或點擊上傳。最多 3 張。</p>
            </div>
            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              hidden
              disabled={pending || compressing}
              onChange={(event) => {
                const list = event.currentTarget.files;
                if (list) void addImages(Array.from(list));
                event.currentTarget.value = '';
              }}
            />
            <div className="flex flex-wrap gap-2">
              {images.map((image) => (
                <div key={image.id} className="relative h-16 w-16 overflow-hidden rounded-md border">
                  <img src={image.dataUrl} alt={image.name} className="h-full w-full object-cover" />
                  <button
                    type="button"
                    className="absolute right-0.5 top-0.5 rounded bg-white/90 px-1 text-xs"
                    aria-label={`移除圖片 ${image.name}`}
                    disabled={pending}
                    onClick={() => {
                      requestId.current = null;
                      setImages((current) => current.filter((item) => item.id !== image.id));
                    }}
                  >
                    ✕
                  </button>
                </div>
              ))}
              {images.length < FEEDBACK_IMAGE_LIMIT ? (
                <button
                  type="button"
                  disabled={pending || compressing}
                  className={cn(
                    'flex h-16 min-w-36 items-center justify-center rounded-md border border-dashed px-3 text-xs',
                    dragging && 'border-teal-600 bg-teal-50',
                  )}
                  onClick={() => fileInput.current?.click()}
                  onDragOver={(event) => {
                    event.preventDefault();
                    if (!pending && !compressing) setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragging(false);
                    const pasted = imageFilesFromClipboard(event.dataTransfer);
                    const files = pasted.length > 0
                      ? pasted
                      : Array.from(event.dataTransfer.files).filter((file) => file.type.startsWith('image/'));
                    void addImages(files);
                  }}
                >
                  {compressing ? '正在壓縮圖片…' : `+ 貼上 / 新增圖片 (${images.length}/${FEEDBACK_IMAGE_LIMIT})`}
                </button>
              ) : null}
            </div>
            {imageError ? <p role="alert" className="text-sm text-rose-700">{imageError}</p> : null}
            {error ? <p role="alert" className="text-sm text-rose-700">{error}</p> : null}
          </form>
        ) : (
          <div className="space-y-3 text-left">
            {recordsLoading ? <p className="text-sm text-muted-foreground">載入紀錄中…</p> : null}
            {recordsError ? <p role="alert" className="text-sm text-rose-700">{recordsError}</p> : null}
            {!recordsLoading && records.length === 0 && !recordsError ? (
              <p className="text-sm text-muted-foreground">你還沒有提交過反饋。</p>
            ) : null}
            {records.map((row) => (
              <article key={row.id} className="rounded-lg border border-slate-200 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium text-[#0d1a2d]">{feedbackToolLabel(row)}</p>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">{FEEDBACK_CATEGORY_LABELS[row.category] ?? row.category}</span>
                  {row.rating != null ? <span className="text-xs text-amber-700">★ {row.rating}/5</span> : null}
                  <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', statusColors[row.status] ?? 'bg-slate-100')}>
                    {FEEDBACK_STATUS_LABELS[row.status] ?? row.status}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{formatTime(row.created_at)}</p>
                {row.body ? <p className="mt-2 whitespace-pre-wrap break-words text-sm">{row.body}</p> : null}
                {row.admin_reply ? (
                  <div className="mt-2 rounded-md bg-teal-50 px-3 py-2 text-sm text-teal-900">
                    💬 開發團隊回覆：{row.admin_reply}
                    {row.replied_at ? `（${formatTime(row.replied_at)}）` : ''}
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        )}

        {tab === 'submit' ? (
          <DialogFooter className="gap-3 sm:space-x-0">
            <Button type="button" variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>取消</Button>
            <Button type="submit" form="mps-feedback-dock-form" disabled={!canSubmit}>
              {pending ? '提交中…' : '提交反饋'}
            </Button>
          </DialogFooter>
        ) : (
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>關閉</Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return submittedTime.format(date);
}
