import { FormEvent, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessageSquarePlus } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const labels = { 1: '一般', 2: '優先', 3: '緊急' } as const;
const statuses = { new: '待處理', in_progress: '處理中', resolved: '已解決', closed: '已關閉' } as const;
type Urgency = keyof typeof labels;
type Status = keyof typeof statuses;
type Row = {
  id: string; body: string; urgency: Urgency; status: Status; revision: number;
  page_label: string | null; submitter_email: string | null; created_at: string; rating: number | null;
};

export function SystemFeedbackButton({ pageLabel, tone = 'light' }: { pageLabel: string; tone?: 'light' | 'dark' }) {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const [urgency, setUrgency] = useState<Urgency>(1);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const requestId = useRef<string | null>(null);
  const source = useRef(pageLabel);

  function changeOpen(next: boolean) {
    if (pending) return;
    if (next) { source.current = pageLabel.slice(0, 160); setBody(''); setUrgency(1); setError(false); requestId.current = null; }
    setOpen(next);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const text = body.trim();
    if (!text || pending) return;
    requestId.current ??= crypto.randomUUID();
    setPending(true);
    const { error: submitError } = await supabase.rpc('mps_submit_system_feedback', {
      p_request_id: requestId.current, p_body: text, p_urgency: urgency, p_page_label: source.current,
    });
    setPending(false);
    if (submitError) { setError(true); return; }
    setOpen(false);
    toast.success('意見已提交');
  }

  return <>
    <button
      type="button"
      className={tone === 'dark'
        ? 'inline-flex items-center gap-1.5 rounded-md px-1.5 py-1.5 text-[12px] text-white/70 transition-colors duration-200 hover:bg-white/10 hover:text-white'
        : 'inline-flex items-center gap-1.5 rounded-md px-2 py-2 text-sm hover:bg-muted'}
      aria-label="提供意見"
      title="提供意見"
      onClick={() => changeOpen(true)}
    >
      <MessageSquarePlus size={tone === 'dark' ? 16 : 18} className={tone === 'dark' ? undefined : 'text-muted-foreground'} />
      <span className={tone === 'dark' ? 'hidden md:inline' : 'hidden lg:inline'}>提供意見</span>
    </button>
    <Dialog open={open} onOpenChange={(next) => { if (!next && !pending) changeOpen(false); }}>
      <DialogContent
        onPointerDownOutside={(event) => {
          const target = event.target;
          if (target instanceof Element && target.closest("[role='menu']")) event.preventDefault();
        }}
      >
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
          {error && <p role="alert" className="text-sm text-rose-700">未能提交意見，請再試。</p>}
        </form>
        <DialogFooter className="gap-3 sm:space-x-0">
          <Button type="button" variant="outline" disabled={pending} onClick={() => changeOpen(false)}>取消</Button>
          <Button type="submit" form="mps-feedback-form" disabled={!body.trim() || pending}>提交意見</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}

export function SystemFeedbackSettings() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<Row | null>(null);

  async function load() {
    setError(false);
    const { data, error: loadError } = await supabase.from('mps_system_feedback')
      .select('id,body,urgency,status,revision,page_label,submitter_email,created_at,rating')
      .order('urgency', { ascending: false }).order('created_at', { ascending: false }).limit(15);
    if (loadError) { setError(true); setRows([]); return; }
    setRows((data ?? []) as Row[]);
  }

  return <div className="space-y-4">
    <button type="button" className="rounded-md border px-3 py-2 text-sm" onClick={() => void load()}>{rows ? '重新載入' : '載入反饋'}</button>
    {error && <p role="alert" className="text-sm text-rose-700">未能載入反饋。只有管理層可以查看。</p>}
    {rows?.length === 0 && !error && <p className="text-sm text-muted-foreground">未有反饋</p>}
    {rows && rows.length > 0 && <ul className="divide-y rounded-md border text-sm">
      {rows.map((item) => <li key={item.id} className="p-3">
        <button type="button" className="text-left font-semibold" onClick={() => setSelected(item)}>{item.rating != null ? `評分 ${item.rating}／5 ${item.body}` : item.body}</button>
        <p className="text-muted-foreground">{labels[item.urgency]} · {statuses[item.status]} · {item.submitter_email ?? '—'}</p>
      </li>)}
    </ul>}
    {selected && <StatusDialog item={selected} onClose={(reload) => { setSelected(null); if (reload) void load(); }} />}
  </div>;
}

function StatusMenu({ label, pending, onPick }: { label: string; pending: boolean; onPick: (status: Status) => void }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<{ top: number; left: number } | null>(null);
  return <>
    <button
      ref={buttonRef}
      type="button"
      className="inline-flex h-9 items-center rounded-md bg-teal-700 px-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
      aria-haspopup="menu"
      aria-expanded={menu !== null}
      aria-label="處理狀態"
      disabled={pending}
      onClick={() => {
        const rect = buttonRef.current?.getBoundingClientRect();
        if (!rect) return;
        setMenu((current) => current ? null : { top: rect.top - 4, left: rect.right });
      }}
    >{label}</button>
    {menu && createPortal(
      <div role="menu" className="fixed z-[140] grid min-w-32 rounded-md border bg-white p-1 text-sm shadow-lg" style={{ top: menu.top, left: menu.left, transform: 'translate(-100%, -100%)' }}>
        {(Object.entries(statuses) as [Status, string][]).map(([value, text]) => (
          <button key={value} type="button" role="menuitem" className="rounded px-2 py-1.5 text-left hover:bg-slate-100" onClick={() => { setMenu(null); onPick(value); }}>{text}</button>
        ))}
      </div>,
      document.body,
    )}
  </>;
}

function StatusDialog({ item, onClose }: { item: Row; onClose: (reload: boolean) => void }) {
  const [current, setCurrent] = useState(item);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const changed = useRef(false);
  async function save(status: Status) {
    if (status === current.status || pending) return;
    setPending(true);
    const { data, error } = await supabase.from('mps_system_feedback').update({ status })
      .eq('id', current.id).eq('revision', current.revision).select('id,status,revision').maybeSingle();
    setPending(false);
    if (error || !data) { setMessage(error ? '未能保存狀態，請再試。' : '狀態已變更或權限已更新。請關閉並重新開啟。'); return; }
    changed.current = true;
    setCurrent({ ...current, status: data.status as Status, revision: data.revision as number });
    setMessage('');
    toast.success('狀態已更新');
  }
  return <Dialog open onOpenChange={(next) => { if (!next && !pending) onClose(changed.current); }}>
    <DialogContent
      onPointerDownOutside={(event) => {
        const target = event.target;
        if (target instanceof Element && target.closest("[role='menu']")) event.preventDefault();
      }}
    >
      <DialogHeader>
        <DialogTitle>反饋詳情</DialogTitle>
      </DialogHeader>
      <div className="space-y-2 text-left">
        <p className="text-xs text-muted-foreground">{labels[current.urgency]} · {current.submitter_email ?? '—'}{current.page_label ? ` · ${current.page_label}` : ''}{current.rating != null ? ` · 評分 ${current.rating}／5` : ''}</p>
        <p className="whitespace-pre-wrap text-base leading-7">{current.body}</p>
        {message && <p role="alert" className="text-sm text-rose-700">{message}</p>}
      </div>
      <DialogFooter className="gap-3 sm:space-x-0">
        <StatusMenu label={statuses[current.status]} pending={pending} onPick={(status) => void save(status)} />
        <Button type="button" variant="outline" disabled={pending} onClick={() => onClose(changed.current)}>關閉</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
