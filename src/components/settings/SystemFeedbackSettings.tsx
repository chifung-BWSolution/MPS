import { FormEvent, useRef, useState } from 'react';
import { MessageSquarePlus } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';

const labels = { 1: '一般', 2: '優先', 3: '緊急' } as const;
const statuses = { new: '待處理', in_progress: '處理中', resolved: '已解決', closed: '已關閉' } as const;
type Urgency = keyof typeof labels;
type Status = keyof typeof statuses;
type Row = {
  id: string; body: string; urgency: Urgency; status: Status; revision: number;
  page_label: string | null; submitter_email: string | null; created_at: string;
};

export function SystemFeedbackButton({ pageLabel }: { pageLabel: string }) {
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
    <button type="button" className="p-2 rounded-md hover:bg-muted" aria-label="意見反饋" title="意見反饋" onClick={() => changeOpen(true)}>
      <MessageSquarePlus size={18} className="text-muted-foreground" />
    </button>
    {open && <div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) changeOpen(false); }}>
      <form className="grid w-full max-w-lg gap-3 rounded-2xl bg-white p-5 text-left" role="dialog" aria-modal="true" aria-labelledby="mps-feedback-title" onSubmit={(event) => void submit(event)}>
        <h2 id="mps-feedback-title" className="text-lg font-bold">意見反饋</h2>
        <label htmlFor="mps-feedback-body" className="text-sm font-semibold">意見</label>
        <textarea id="mps-feedback-body" required maxLength={4000} rows={5} className="rounded-md border p-2 text-sm" value={body} disabled={pending} onChange={(event) => { requestId.current = null; setBody(event.target.value); }} />
        <label htmlFor="mps-feedback-urgency" className="text-sm font-semibold">緊急程度</label>
        <select id="mps-feedback-urgency" className="h-10 rounded-md border px-2" value={urgency} disabled={pending} onChange={(event) => { requestId.current = null; setUrgency(Number(event.target.value) as Urgency); }}>
          {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        {error && <p role="alert" className="text-sm text-rose-700">未能提交意見，請再試。</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="rounded-md border px-3 py-2 text-sm" disabled={pending} onClick={() => changeOpen(false)}>取消</button>
          <button type="submit" className="rounded-md bg-teal-600 px-3 py-2 text-sm text-white" disabled={!body.trim() || pending}>提交意見</button>
        </div>
      </form>
    </div>}
  </>;
}

export function SystemFeedbackSettings() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<Row | null>(null);

  async function load() {
    setError(false);
    const { data, error: loadError } = await supabase.from('mps_system_feedback')
      .select('id,body,urgency,status,revision,page_label,submitter_email,created_at')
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
        <button type="button" className="text-left font-semibold" onClick={() => setSelected(item)}>{item.body}</button>
        <p className="text-muted-foreground">{labels[item.urgency]} · {statuses[item.status]} · {item.submitter_email ?? '—'}</p>
      </li>)}
    </ul>}
    {selected && <StatusDialog item={selected} onClose={(reload) => { setSelected(null); if (reload) void load(); }} />}
  </div>;
}

function StatusDialog({ item, onClose }: { item: Row; onClose: (reload: boolean) => void }) {
  const [status, setStatus] = useState(item.status);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  async function save() {
    setPending(true);
    const { data, error } = await supabase.from('mps_system_feedback').update({ status })
      .eq('id', item.id).eq('revision', item.revision).select('id').maybeSingle();
    setPending(false);
    if (error || !data) { setMessage(error ? '未能保存狀態，請再試。' : '狀態已變更或權限已更新。請關閉並重新開啟。'); return; }
    toast.success('狀態已更新');
    onClose(true);
  }
  return <div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/50 p-4">
    <div className="grid w-full max-w-lg gap-3 rounded-2xl bg-white p-5" role="dialog" aria-modal="true" aria-labelledby="mps-feedback-detail">
      <h2 id="mps-feedback-detail" className="text-lg font-bold">反饋詳情</h2>
      <p className="whitespace-pre-wrap text-sm">{item.body}</p>
      <label htmlFor="mps-feedback-status">處理狀態</label>
      <select id="mps-feedback-status" value={status} disabled={pending} onChange={(event) => setStatus(event.target.value as Status)}>
        {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      {message && <p role="alert" className="text-sm text-rose-700">{message}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="rounded-md border px-3 py-2 text-sm" disabled={pending} onClick={() => onClose(false)}>關閉</button>
        <button type="button" className="rounded-md bg-teal-600 px-3 py-2 text-sm text-white" disabled={pending || status === item.status} onClick={() => void save()}>保存狀態</button>
      </div>
    </div>
  </div>;
}
