import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { ImagePlus, MessageSquarePlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const labels = { 1: '一般', 2: '優先', 3: '緊急' } as const;
const statuses = { new: '待處理', in_progress: '處理中', resolved: '已解決', closed: '已關閉' } as const;
const statusColors = {
  new: 'bg-slate-100 text-slate-700',
  in_progress: 'bg-amber-50 text-amber-800',
  resolved: 'bg-teal-50 text-teal-700',
  closed: 'bg-slate-100 text-slate-600',
};
const imageTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const maxImages = 3;
const maxImageSize = 2 * 1024 * 1024;
const submittedTime = new Intl.DateTimeFormat('zh-HK', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Hong_Kong',
});
type Urgency = keyof typeof labels;
type Status = keyof typeof statuses;
type Row = {
  id: string; body: string; urgency: Urgency; status: Status; revision: number;
  page_label: string | null; submitter_email: string | null; created_at: string; rating: number | null;
};

function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function SystemFeedbackButton({ pageLabel, tone = 'light' }: { pageLabel: string; tone?: 'light' | 'dark' }) {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const [urgency, setUrgency] = useState<Urgency>(1);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [images, setImages] = useState<File[]>([]);
  const [imageError, setImageError] = useState('');
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const requestId = useRef<string | null>(null);
  const source = useRef(pageLabel);

  function changeOpen(next: boolean) {
    if (pending) return;
    if (next) {
      source.current = pageLabel.slice(0, 160);
      setBody('');
      setUrgency(1);
      setImages([]);
      setImageError('');
      setDragging(false);
      setError(false);
      requestId.current = null;
    }
    setOpen(next);
  }

  function addImages(files: FileList) {
    if (pending || files.length === 0) return;
    const incoming = Array.from(files);
    if (incoming.some((file) => !imageTypes.includes(file.type) || file.size === 0 || file.size > maxImageSize)) {
      setImageError('請選擇不超過 2 MB 的 PNG、JPG、WebP 或 GIF 圖片。');
      return;
    }
    if (images.length + incoming.length > maxImages) {
      setImageError('最多可附加 3 張圖片。');
      return;
    }
    requestId.current = null;
    setImageError('');
    setImages([...images, ...incoming]);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const text = body.trim();
    if (!text || pending) return;
    requestId.current ??= crypto.randomUUID();
    setPending(true);
    setError(false);
    const args = {
      p_request_id: requestId.current, p_body: text, p_urgency: urgency, p_page_label: source.current,
    };
    try {
      const { error: submitError } = images.length
        ? await supabase.rpc('mps_submit_system_feedback_with_images', {
          ...args, p_images: await Promise.all(images.map(readImage)),
        })
        : await supabase.rpc('mps_submit_system_feedback', args);
      if (submitError) throw submitError;
      setOpen(false);
      toast.success('意見已提交');
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  return <>
    <button
      type="button"
      className={tone === 'dark'
        ? 'inline-flex items-center rounded-md p-1.5 text-white/70 transition-colors duration-200 hover:bg-white/10 hover:text-white'
        : 'inline-flex items-center rounded-md p-2 hover:bg-muted'}
      aria-label="提供意見"
      title="提供意見"
      onClick={() => changeOpen(true)}
    >
      <MessageSquarePlus size={tone === 'dark' ? 16 : 18} className={tone === 'dark' ? undefined : 'text-muted-foreground'} />
    </button>
    <Dialog open={open} onOpenChange={(next) => { if (!next && !pending) changeOpen(false); }}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>提供意見</DialogTitle>
        </DialogHeader>
        <form id="mps-feedback-form" className="grid gap-3 text-left" onSubmit={(event) => void submit(event)}>
          <label htmlFor="mps-feedback-urgency" className="text-sm font-semibold">緊急程度</label>
          <select id="mps-feedback-urgency" className="h-10 w-full rounded-md border px-2" value={urgency} disabled={pending} onChange={(event) => { requestId.current = null; setUrgency(Number(event.target.value) as Urgency); }}>
            {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <label htmlFor="mps-feedback-body" className="text-sm font-semibold">意見</label>
          <textarea id="mps-feedback-body" required maxLength={4000} rows={5} className="w-full rounded-md border p-2 text-sm" value={body} disabled={pending} onChange={(event) => { requestId.current = null; setBody(event.target.value); }} />
          <input
            ref={fileInput}
            type="file"
            accept={imageTypes.join(',')}
            multiple
            hidden
            disabled={pending}
            onChange={(event) => {
              if (event.currentTarget.files) addImages(event.currentTarget.files);
              event.currentTarget.value = '';
            }}
          />
          <button
            type="button"
            disabled={pending}
            aria-describedby="mps-feedback-image-limit"
            className={cn(
              'flex w-full items-center justify-center gap-2 rounded-md border border-dashed px-3 py-4 text-sm hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60',
              dragging && 'border-teal-600 bg-teal-50',
            )}
            onClick={() => fileInput.current?.click()}
            onDragOver={(event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = pending ? 'none' : 'copy';
              if (!pending) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              addImages(event.dataTransfer.files);
            }}
          >
            <ImagePlus size={18} aria-hidden="true" />
            拖放圖片到此處，或點擊選擇
          </button>
          <p id="mps-feedback-image-limit" className="text-xs text-muted-foreground">PNG、JPG、WebP 或 GIF，最多 3 張，每張 2 MB。</p>
          {images.length > 0 && <ul className="space-y-1 text-sm">
            {images.map((file, index) => (
              <li key={`${file.name}-${index}`} className="flex items-center justify-between gap-2 rounded-md border px-2 py-1">
                <span className="truncate">{file.name}</span>
                <Button
                  type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0"
                  aria-label={`移除圖片 ${file.name}`} disabled={pending}
                  onClick={() => {
                    requestId.current = null;
                    setImageError('');
                    setImages(images.filter((_, position) => position !== index));
                  }}
                ><X size={14} /></Button>
              </li>
            ))}
          </ul>}
          {imageError && <p role="alert" className="text-sm text-rose-700">{imageError}</p>}
          {error && <p role="alert" className="text-sm text-rose-700">未能提交意見，請再試。</p>}
        </form>
        <DialogFooter className="gap-3 sm:space-x-0">
          <Button type="button" variant="outline" disabled={pending} onClick={() => changeOpen(false)}>取消</Button>
          <Button type="submit" form="mps-feedback-form" disabled={!body.trim() || pending}>{pending ? '提交中…' : '提交意見'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}

export function SystemFeedbackSettings() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<Row | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    const { data, error: loadError } = await supabase.from('mps_system_feedback')
      .select('id,body,urgency,status,revision,page_label,submitter_email,created_at,rating')
      .order('urgency', { ascending: false }).order('created_at', { ascending: false }).order('id').limit(15);
    setLoading(false);
    if (loadError) { setError(true); return; }
    setRows((data ?? []) as Row[]);
  }, []);

  useEffect(() => { void load(); }, [load]);

  return <div className="space-y-4">
    <Button type="button" variant="outline" disabled={loading} onClick={() => void load()}>重新載入</Button>
    {error && <p role="alert" className="text-sm text-rose-700">未能載入反饋。只有管理層可以查看。</p>}
    <div className="overflow-hidden rounded-md border border-border/50">
      <Table>
        <TableHeader className="bg-muted/50">
          <TableRow>
            <TableHead className="min-w-48 px-4">意見</TableHead>
            <TableHead className="whitespace-nowrap px-4">緊急程度</TableHead>
            <TableHead className="whitespace-nowrap px-4">狀態</TableHead>
            <TableHead className="whitespace-nowrap px-4">提交人</TableHead>
            <TableHead className="whitespace-nowrap px-4">提交時間（香港）</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((item) => <TableRow key={item.id}>
            <TableCell className="px-4">
              <button
                type="button"
                className="line-clamp-2 break-all text-left font-medium hover:text-teal-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                onClick={() => setSelected(item)}
              >{item.rating != null ? `評分 ${item.rating}／5 ${item.body}` : item.body}</button>
            </TableCell>
            <TableCell className="whitespace-nowrap px-4">{labels[item.urgency]}</TableCell>
            <TableCell className="px-4">
              <span className={cn('inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', statusColors[item.status])}>
                {statuses[item.status]}
              </span>
            </TableCell>
            <TableCell className="px-4 text-muted-foreground">{item.submitter_email ?? '—'}</TableCell>
            <TableCell className="whitespace-nowrap px-4 text-muted-foreground">{submittedTime.format(new Date(item.created_at))}</TableCell>
          </TableRow>)}
          {rows.length === 0 && <TableRow>
            <TableCell colSpan={5} className="px-4 py-6 text-muted-foreground">
              {loading ? '載入中…' : error ? '暫時無法顯示反饋' : '未有反饋'}
            </TableCell>
          </TableRow>}
        </TableBody>
      </Table>
    </div>
    {selected && <StatusDialog item={selected} onClose={() => setSelected(null)} onSaved={(updated) => {
      setRows((previous) => previous.map((row) => row.id === updated.id ? updated : row));
    }} />}
  </div>;
}

function StatusDialog({ item, onClose, onSaved }: { item: Row; onClose: () => void; onSaved: (row: Row) => void }) {
  const [current, setCurrent] = useState(item);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [stale, setStale] = useState(false);
  const [images, setImages] = useState<string[] | null>(null);
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const { data, error } = await supabase.from('mps_system_feedback_images').select('images')
        .eq('feedback_id', item.id).abortSignal(controller.signal).maybeSingle();
      if (controller.signal.aborted) return;
      if (error) setImageError(true);
      setImages((data?.images ?? []) as string[]);
    })();
    return () => controller.abort();
  }, [item.id]);

  async function save(status: Status) {
    if (status === current.status || pending || stale) return;
    setPending(true);
    setMessage('');
    const { data, error } = await supabase.from('mps_system_feedback').update({ status })
      .eq('id', current.id).eq('revision', current.revision).select('id,status,revision').maybeSingle();
    setPending(false);
    if (error || !data) {
      setStale(!error);
      setMessage(error ? '未能保存狀態，請再試。' : '狀態已變更或權限已更新。請關閉詳情並重新載入列表。');
      return;
    }
    const updated = { ...current, status: data.status as Status, revision: data.revision as number };
    setCurrent(updated);
    onSaved(updated);
    toast.success('狀態已更新');
  }
  return <Dialog open onOpenChange={(next) => { if (!next && !pending) onClose(); }}>
    <DialogContent aria-describedby={undefined}>
      <DialogHeader>
        <DialogTitle>反饋詳情</DialogTitle>
      </DialogHeader>
      <div className="space-y-2 text-left">
        <p className="text-xs text-muted-foreground">{labels[current.urgency]} · {current.submitter_email ?? '—'}{current.page_label ? ` · ${current.page_label}` : ''}{current.rating != null ? ` · 評分 ${current.rating}／5` : ''}</p>
        {current.body && <p className="whitespace-pre-wrap break-words text-base leading-7">{current.body}</p>}
        {images === null && <p role="status" className="text-sm text-muted-foreground">載入圖片中…</p>}
        {imageError && <p role="alert" className="text-sm text-rose-700">未能載入圖片。</p>}
        {images && images.length > 0 && <ul className="space-y-3">
          {images.map((image, index) => (
            <li key={index}><img src={image} alt={`附圖 ${index + 1}`} className="max-w-full rounded-md border" /></li>
          ))}
        </ul>}
        {message && <p role="alert" className="text-sm text-rose-700">{message}</p>}
      </div>
      <DialogFooter className="gap-3 sm:space-x-0">
        <select
          aria-label="處理狀態"
          className="h-9 rounded-md border bg-background px-3 text-sm font-medium disabled:opacity-60"
          value={current.status}
          disabled={pending || stale}
          onChange={(event) => void save(event.target.value as Status)}
        >
          {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <Button type="button" variant="outline" disabled={pending} onClick={onClose}>關閉</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
