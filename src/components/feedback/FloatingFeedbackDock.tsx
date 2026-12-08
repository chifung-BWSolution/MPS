import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
<<<<<<< Updated upstream
import {
  AlertCircle,
  ArrowLeft,
  Bug,
  Check,
  Egg,
  Flower2,
  ImagePlus,
  Inbox,
  Lightbulb,
  Loader2,
  MapPin,
  MessageCircle,
  MessageSquare,
  MousePointerClick,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
=======
import { AlertCircle, Loader2, X } from 'lucide-react';
>>>>>>> Stashed changes
import { toast } from 'sonner';
import { useApp } from '@/context/AppContext';
import { useReaddyConversionJob } from '@/context/ReaddyConversionJobContext';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  FEEDBACK_CATEGORY_LABELS,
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

const STATUS_STYLES: Record<string, { badge: string; dot: string }> = {
  new: { badge: 'bg-slate-100 text-slate-700', dot: 'bg-slate-400' },
  in_progress: { badge: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200/70', dot: 'bg-amber-500' },
  resolved: { badge: 'bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-200/70', dot: 'bg-teal-500' },
  closed: { badge: 'bg-slate-100 text-slate-500', dot: 'bg-slate-300' },
};

const CATEGORY_META: Record<string, {
<<<<<<< Updated upstream
  icon: LucideIcon;
=======
>>>>>>> Stashed changes
  prompt: string;
  placeholder: string;
}> = {
  bug: {
<<<<<<< Updated upstream
    icon: Bug,
=======
>>>>>>> Stashed changes
    prompt: '發生了什麼？',
    placeholder: '剛才點了哪個按鈕？出現什麼錯誤畫面或提示？',
  },
  ai_quality: {
<<<<<<< Updated upstream
    icon: Sparkles,
=======
>>>>>>> Stashed changes
    prompt: '哪裡的產出不對？',
    placeholder: '哪一段產出不符合預期？你原本期待什麼結果？',
  },
  ux: {
<<<<<<< Updated upstream
    icon: MousePointerClick,
=======
>>>>>>> Stashed changes
    prompt: '哪一步讓你卡住？',
    placeholder: '哪個功能難找、流程不順，或操作起來很費力？',
  },
  feature_wish: {
<<<<<<< Updated upstream
    icon: Lightbulb,
    prompt: '你想增加什麼？',
    placeholder: '想要什麼功能？它會幫你解決什麼問題？',
  },
=======
    prompt: '你想增加什麼？',
    placeholder: '想要什麼功能？它會幫你解決什麼問題？',
  },
};

const CATEGORY_EMOJI: Record<string, string> = {
  bug: '🐛',
  ai_quality: '🤖',
  ux: '🎨',
  feature_wish: '💡',
  micro_rating: '👍',
  general: '💬',
>>>>>>> Stashed changes
};

export function FloatingFeedbackDock() {
  const { currentModule, currentSubModule } = useApp();
  const readdyPhase = useReaddyConversionJob().phase;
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
          'fixed right-4 z-[65] transition-[bottom] duration-200',
          lifted ? 'bottom-[68px]' : 'bottom-4',
        )}
        title={hint}
      >
        <div className="group flex h-9 items-stretch overflow-hidden rounded-full border border-slate-200/90 bg-white/95 text-[#0d1a2d] shadow-md backdrop-blur transition-colors hover:border-teal-300 focus-within:border-teal-300">
          <button
            type="button"
            className="inline-flex items-center text-sm font-medium hover:text-teal-700"
            aria-label={unread > 0 ? hint : '意見反饋'}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => setOpen(true)}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center text-[15px] leading-none" aria-hidden="true">
              💬
            </span>
            <span aria-hidden="true" className="max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-all duration-200 group-hover:max-w-[4.75rem] group-hover:pr-3 group-hover:opacity-100 group-focus-within:max-w-[4.75rem] group-focus-within:pr-3 group-focus-within:opacity-100">
              意見反饋
            </span>
          </button>
        </div>
        {unread > 0 ? <UnreadDot /> : null}
      </div>
      <FeedbackDialog
        open={open}
        unread={unread}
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
  moduleId,
  subModuleId,
  onOpenChange,
  onSeen,
}: {
  open: boolean;
  unread: number;
  moduleId: string;
  subModuleId: string;
  onOpenChange: (open: boolean) => void;
  onSeen: () => void;
}) {
  const [view, setView] = useState<'submit' | 'records'>('submit');
  const [location, setLocation] = useState<FeedbackLocation>(() => resolveFeedbackLocation(moduleId, subModuleId));
  const [category, setCategory] = useState<FeedbackFormCategory>('bug');
  const [sentiment, setSentiment] = useState<'up' | 'down' | null>(null);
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
    setSentiment(null);
    setBody('');
    setBlocked(false);
    setImages([]);
    setImageError('');
    setError('');
    setDragging(false);
    setView('submit');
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
    setView('records');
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
    if (pending || compressing || !feedbackContentValid({ rating: null, sentiment, body })) return;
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
        rating: null,
        moduleId: location.moduleId,
        subModuleId: location.subModuleId,
        category,
        sentiment,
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
  const textRequired = sentiment == null;
  const canSubmit = feedbackContentValid({ rating: null, sentiment, body }) && !pending && !compressing;
  const activeCategory = CATEGORY_META[category] ?? CATEGORY_META.bug;
  const heading = view === 'submit' ? '意見反饋' : '我的反饋';
<<<<<<< Updated upstream
  const HeaderIcon = view === 'submit' ? MessageSquare : Inbox;
=======
>>>>>>> Stashed changes

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!pending) onOpenChange(next); }}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[92vh] max-w-[560px] gap-0 overflow-hidden border-slate-200/80 shadow-[0_24px_80px_-24px_rgba(15,23,42,0.35)] sm:rounded-2xl"
      >
        <DialogHeader className="space-y-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
<<<<<<< Updated upstream
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-100">
                <HeaderIcon size={17} aria-hidden="true" />
=======
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-[20px] leading-none ring-1 ring-inset ring-teal-100" aria-hidden="true">
                {view === 'submit' ? '💬' : '📬'}
>>>>>>> Stashed changes
              </span>
              <div className="min-w-0">
                <DialogTitle className="text-[17px] font-semibold leading-6 tracking-[-0.01em] text-slate-900">
                  {heading}
                </DialogTitle>
                <p className="mt-0.5 text-[12px] leading-5 text-slate-500">
                  {view === 'submit'
                    ? '遇到問題、卡住，或想許願，都可以直接說。'
                    : '查看處理進度與團隊回覆。'}
                </p>
              </div>
            </div>
            <button
              type="button"
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/30',
                view === 'submit' && unread > 0
                  ? 'border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900',
              )}
              aria-label={view === 'submit' ? '查看我的反饋紀錄' : '返回提交反饋'}
              onClick={() => {
                if (view === 'submit') void showRecords();
                else setView('submit');
              }}
            >
<<<<<<< Updated upstream
              {view === 'submit' ? <Inbox size={13} aria-hidden="true" /> : <ArrowLeft size={13} aria-hidden="true" />}
=======
              <span className="text-[13px] leading-none" aria-hidden="true">{view === 'submit' ? '📥' : '↩️'}</span>
>>>>>>> Stashed changes
              <span>{view === 'submit' ? '我的紀錄' : '返回表單'}</span>
              {view === 'submit' && unread > 0 ? (
                <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-teal-600 px-1 text-[9px] font-semibold text-white">
                  {unread > 9 ? '9+' : unread}
                </span>
              ) : null}
            </button>
          </div>
        </DialogHeader>

        {view === 'submit' ? (
          <form id="mps-feedback-dock-form" className="space-y-4 text-left" onSubmit={(event) => void submit(event)}>
            <div className="flex min-w-0 items-center gap-2 rounded-lg border border-slate-200/70 bg-slate-50/80 px-3 py-2">
<<<<<<< Updated upstream
              <MapPin size={14} className="shrink-0 text-teal-600" aria-hidden="true" />
=======
              <span className="shrink-0 text-[13px] leading-none" aria-hidden="true">📍</span>
>>>>>>> Stashed changes
              <span className="shrink-0 text-[11px] text-slate-500">目前位置</span>
              <span className="h-3 w-px shrink-0 bg-slate-200" aria-hidden="true" />
              <span className="truncate text-xs font-medium text-slate-700" title={location.pageLabel}>
                {location.pageLabel}
              </span>
            </div>

            <fieldset className="min-w-0">
              <legend className="text-sm font-semibold text-slate-900">這次想反映什麼？</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {categories.map((item) => {
<<<<<<< Updated upstream
                  const Icon = CATEGORY_META[item.id]?.icon ?? MessageSquare;
=======
>>>>>>> Stashed changes
                  const selected = category === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={selected}
                      disabled={pending}
                      className={cn(
                        'group relative flex min-w-0 items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/30 disabled:cursor-not-allowed disabled:opacity-60',
                        selected
                          ? 'border-teal-600 bg-teal-50 text-teal-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:bg-teal-50/40',
                      )}
                      onClick={() => {
                        requestId.current = null;
                        setCategory(item.id);
                      }}
                    >
                      <span
                        className={cn(
<<<<<<< Updated upstream
                          'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors',
                          selected
                            ? 'bg-teal-600 text-white'
                            : 'bg-slate-100 text-slate-500 group-hover:bg-teal-100 group-hover:text-teal-700',
                        )}
                      >
                        <Icon size={14} aria-hidden="true" />
                      </span>
                      <span className="truncate">{item.label}</span>
                      {selected ? <Check size={13} className="ml-auto shrink-0 text-teal-700" aria-hidden="true" /> : null}
=======
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[19px] leading-none transition-transform',
                          selected
                            ? 'scale-110 bg-white shadow-sm ring-1 ring-teal-200'
                            : 'bg-white/70 ring-1 ring-slate-100 group-hover:scale-105',
                        )}
                        aria-hidden="true"
                      >
                        {item.icon}
                      </span>
                      <span className="truncate">{item.label}</span>
                      {selected ? <span className="ml-auto shrink-0 text-[12px] font-semibold text-teal-700" aria-hidden="true">✓</span> : null}
>>>>>>> Stashed changes
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div
              className={cn('rounded-xl transition-shadow', dragging && 'ring-2 ring-teal-400/70 ring-offset-2')}
              onDragOver={(event) => {
                event.preventDefault();
                if (!pending && !compressing) setDragging(true);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
              }}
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
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <label htmlFor="mps-feedback-dock-body" className="text-sm font-semibold text-slate-900">
                  {activeCategory.prompt}
                </label>
                <span className={cn('text-[11px]', textRequired ? 'text-slate-500' : 'text-slate-400')}>
                  {textRequired ? '必填' : '可選'}
                </span>
              </div>
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white transition-colors focus-within:border-teal-500 focus-within:ring-4 focus-within:ring-teal-500/10">
                <textarea
                  id="mps-feedback-dock-body"
                  rows={4}
                  maxLength={4000}
                  required={textRequired}
                  disabled={pending}
                  value={body}
                  placeholder={activeCategory.placeholder}
                  className="block min-h-[104px] w-full resize-none border-0 bg-transparent px-3.5 py-3 text-sm leading-6 text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                  onChange={(event) => {
                    requestId.current = null;
                    setBody(event.target.value);
                  }}
                />
                <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-3 py-1.5">
                  <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-slate-500">
<<<<<<< Updated upstream
                    <ImagePlus size={12} className="shrink-0" aria-hidden="true" />
=======
                    <span className="shrink-0 text-[12px] leading-none" aria-hidden="true">📎</span>
>>>>>>> Stashed changes
                    <span className="truncate">可貼上或拖曳截圖</span>
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    <kbd className="hidden rounded border border-slate-200 bg-white px-1.5 py-0.5 font-sans text-[10px] text-slate-400 sm:inline">
                      Ctrl V
                    </kbd>
                    <button
                      type="button"
                      className="rounded-md px-1 py-0.5 text-[11px] font-medium text-teal-700 transition-colors hover:bg-teal-50 hover:text-teal-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/30 disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={pending || compressing}
                      onClick={() => fileInput.current?.click()}
                    >
                      {compressing ? (
                        <span className="inline-flex items-center gap-1">
                          <Loader2 size={11} className="animate-spin" aria-hidden="true" />
                          處理中
                        </span>
                      ) : '加入圖片'}
                    </button>
                  </div>
                </div>
              </div>

              {images.length > 0 ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {images.map((image) => (
                    <div key={image.id} className="group relative h-14 w-14 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                      <img src={image.dataUrl} alt={image.name} className="h-full w-full object-cover" />
                      <button
                        type="button"
                        className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-slate-900/75 text-white opacity-0 transition-opacity hover:bg-slate-900 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white group-hover:opacity-100"
                        aria-label={`移除圖片 ${image.name}`}
                        disabled={pending}
                        onClick={() => {
                          requestId.current = null;
                          setImages((current) => current.filter((item) => item.id !== image.id));
                        }}
                      >
                        <X size={11} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                  <span className="text-[11px] text-slate-400">{images.length}/{FEEDBACK_IMAGE_LIMIT}</span>
                </div>
              ) : null}
              {imageError ? (
                <p role="alert" className="mt-2 flex items-start gap-1.5 text-xs text-rose-700">
                  <AlertCircle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                  {imageError}
                </p>
              ) : null}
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
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900" id="mps-feedback-reaction-label">這次體驗如何？</p>
                <p className="mt-0.5 text-[11px] text-slate-500">可選，不影響提交</p>
              </div>
              <div className="flex items-center gap-2" role="group" aria-labelledby="mps-feedback-reaction-label">
                <button
                  type="button"
                  aria-pressed={sentiment === 'up'}
                  disabled={pending}
                  className={cn(
                    'inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/30 disabled:cursor-not-allowed disabled:opacity-60',
                    sentiment === 'up'
                      ? 'border-teal-600 bg-teal-50 text-teal-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-teal-300 hover:bg-teal-50/40',
                  )}
                  onClick={() => {
                    requestId.current = null;
                    setSentiment((current) => (current === 'up' ? null : 'up'));
                  }}
                >
<<<<<<< Updated upstream
                  <Flower2 size={15} className={sentiment === 'up' ? 'text-teal-600' : 'text-slate-400'} aria-hidden="true" />
=======
                  <span className="text-[17px] leading-none" aria-hidden="true">💐</span>
>>>>>>> Stashed changes
                  送鮮花
                </button>
                <button
                  type="button"
                  aria-pressed={sentiment === 'down'}
                  disabled={pending}
                  className={cn(
                    'inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/30 disabled:cursor-not-allowed disabled:opacity-60',
                    sentiment === 'down'
                      ? 'border-rose-300 bg-rose-50 text-rose-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-rose-200 hover:bg-rose-50/40',
                  )}
                  onClick={() => {
                    requestId.current = null;
                    setSentiment((current) => (current === 'down' ? null : 'down'));
                  }}
                >
<<<<<<< Updated upstream
                  <Egg size={15} className={sentiment === 'down' ? 'text-rose-500' : 'text-slate-400'} aria-hidden="true" />
=======
                  <span className="text-[17px] leading-none" aria-hidden="true">🥚</span>
>>>>>>> Stashed changes
                  丟雞蛋
                </button>
              </div>
            </div>

            {category === 'bug' ? (
              <label
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors',
                  blocked
                    ? 'border-rose-200 bg-rose-50/60'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60',
                )}
              >
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-rose-600 disabled:cursor-not-allowed"
                  checked={blocked}
                  disabled={pending}
                  onChange={(event) => {
                    requestId.current = null;
                    setBlocked(event.target.checked);
                  }}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-800">
                    這件事完全卡住我的工作
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 text-[10px] font-semibold',
                        blocked ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-500',
                      )}
                    >
<<<<<<< Updated upstream
                      緊急
=======
                      🚨 緊急
>>>>>>> Stashed changes
                    </span>
                  </span>
                  <span className="mt-0.5 block text-xs leading-5 text-slate-500">勾選後，我們會優先處理。</span>
                </span>
              </label>
            ) : null}

            {error ? (
              <p role="alert" className="flex items-start gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">
                <AlertCircle size={13} className="mt-1 shrink-0" aria-hidden="true" />
                {error}
              </p>
            ) : null}
          </form>
        ) : (
          <div className="space-y-3 text-left">
            {recordsLoading ? (
              <div className="space-y-2" aria-label="載入紀錄中">
                {[0, 1].map((item) => (
                  <div key={item} className="h-28 animate-pulse rounded-xl border border-slate-100 bg-slate-50/80" />
                ))}
              </div>
            ) : null}
            {recordsError ? (
              <p role="alert" className="flex items-start gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">
                <AlertCircle size={13} className="mt-1 shrink-0" aria-hidden="true" />
                {recordsError}
              </p>
            ) : null}
            {!recordsLoading && records.length === 0 && !recordsError ? (
              <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-6 py-8 text-center">
<<<<<<< Updated upstream
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-slate-400 shadow-sm ring-1 ring-inset ring-slate-100">
                  <Inbox size={18} aria-hidden="true" />
=======
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-[24px] leading-none shadow-sm ring-1 ring-inset ring-slate-100" aria-hidden="true">
                  📭
>>>>>>> Stashed changes
                </span>
                <p className="mt-3 text-sm font-medium text-slate-800">還沒有反饋紀錄</p>
                <p className="mt-1 max-w-[260px] text-xs leading-5 text-slate-500">
                  提交後，處理進度與團隊回覆會出現在這裡。
                </p>
                <Button type="button" size="sm" className="mt-4" onClick={() => setView('submit')}>
                  寫一則反饋
                </Button>
              </div>
            ) : null}
            {records.map((row) => {
<<<<<<< Updated upstream
              const meta = CATEGORY_META[row.category];
              const CategoryIcon = meta?.icon ?? MessageSquare;
=======
              const categoryEmoji = CATEGORY_EMOJI[row.category] ?? '💬';
>>>>>>> Stashed changes
              const statusStyle = STATUS_STYLES[row.status] ?? STATUS_STYLES.new;
              const rowUnread = isFeedbackUnread(row);
              return (
                <article
                  key={row.id}
                  className={cn(
                    'rounded-xl border bg-white p-3.5',
                    rowUnread ? 'border-teal-200 shadow-[0_1px_2px_rgba(13,148,136,0.06)]' : 'border-slate-200',
                  )}
                >
                  <div className="flex items-start gap-3">
<<<<<<< Updated upstream
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                      <CategoryIcon size={15} aria-hidden="true" />
=======
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-[20px] leading-none ring-1 ring-inset ring-slate-100" aria-hidden="true">
                      {categoryEmoji}
>>>>>>> Stashed changes
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="min-w-0 truncate text-sm font-medium text-slate-900">{feedbackToolLabel(row)}</p>
                        {rowUnread ? (
                          <span className="shrink-0 rounded-full bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 ring-1 ring-inset ring-teal-200/70">
                            新動態
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                        <span>{FEEDBACK_CATEGORY_LABELS[row.category] ?? row.category}</span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <time dateTime={row.created_at}>{formatTime(row.created_at)}</time>
                        {row.sentiment != null || row.rating != null ? (
                          <>
                            <span className="text-slate-300" aria-hidden="true">·</span>
                            {row.sentiment === 'up' ? (
                              <span className="inline-flex items-center gap-0.5 text-teal-700">
<<<<<<< Updated upstream
                                <Flower2 size={10} aria-hidden="true" />
=======
                                <span className="text-[11px] leading-none" aria-hidden="true">💐</span>
>>>>>>> Stashed changes
                                鮮花
                              </span>
                            ) : row.sentiment === 'down' ? (
                              <span className="inline-flex items-center gap-0.5 text-rose-700">
<<<<<<< Updated upstream
                                <Egg size={10} aria-hidden="true" />
=======
                                <span className="text-[11px] leading-none" aria-hidden="true">🥚</span>
>>>>>>> Stashed changes
                                雞蛋
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-0.5 text-amber-700">
<<<<<<< Updated upstream
                                <Star size={10} className="fill-amber-400 text-amber-500" aria-hidden="true" />
=======
                                <span className="text-[11px] leading-none" aria-hidden="true">⭐</span>
>>>>>>> Stashed changes
                                {row.rating}/5
                              </span>
                            )}
                          </>
                        ) : null}
                      </div>
                    </div>
                    <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium', statusStyle.badge)}>
                      <span className={cn('h-1.5 w-1.5 rounded-full', statusStyle.dot)} aria-hidden="true" />
                      {FEEDBACK_STATUS_LABELS[row.status] ?? row.status}
                    </span>
                  </div>
                  {row.body ? (
                    <p className="mt-3 whitespace-pre-wrap break-words text-[13px] leading-6 text-slate-700">{row.body}</p>
                  ) : null}
                  {row.admin_reply ? (
                    <div className="mt-3 rounded-lg border border-teal-100 bg-teal-50/60 px-3 py-2.5">
                      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-teal-800">
<<<<<<< Updated upstream
                        <MessageCircle size={12} aria-hidden="true" />
=======
                        <span className="text-[12px] leading-none" aria-hidden="true">💬</span>
>>>>>>> Stashed changes
                        開發團隊回覆
                        {row.replied_at ? (
                          <span className="ml-auto font-normal text-teal-700/70">{formatTime(row.replied_at)}</span>
                        ) : null}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-6 text-teal-900">{row.admin_reply}</p>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}

        {view === 'submit' ? (
          <DialogFooter className="gap-3 sm:flex-row sm:items-center sm:justify-between sm:space-x-0">
            <p className="hidden text-[11px] leading-5 text-slate-500 sm:block">
              {compressing
                ? '正在處理圖片…'
                : !canSubmit
                  ? '填寫說明或給個反應即可提交'
                  : '提交後可在「我的紀錄」查看進度'}
            </p>
            <div className="flex w-full gap-2 sm:w-auto">
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                className="h-10 flex-1 border-slate-200 px-4 sm:flex-none"
                onClick={() => onOpenChange(false)}
              >
                取消
              </Button>
              <Button
                type="submit"
                form="mps-feedback-dock-form"
                disabled={!canSubmit}
                className="h-10 min-w-[112px] flex-1 gap-2 px-5 shadow-sm sm:flex-none"
              >
                {pending ? (
                  <>
                    <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                    提交中…
                  </>
                ) : '提交反饋'}
              </Button>
            </div>
          </DialogFooter>
        ) : (
          <DialogFooter className="gap-3 sm:flex-row sm:items-center sm:justify-between sm:space-x-0">
            <p className="hidden text-[11px] text-slate-500 sm:block">
              {records.length > 0 ? `共 ${records.length} 筆紀錄` : ''}
            </p>
            <Button type="button" variant="outline" className="h-10 border-slate-200 px-5" onClick={() => onOpenChange(false)}>
              關閉
            </Button>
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
