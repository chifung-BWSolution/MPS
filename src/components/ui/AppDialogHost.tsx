import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Info, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  appDialogTitle,
  isDestructiveDialogMessage,
  registerAppDialogHost,
  type AppDialogRequest,
} from '@/lib/appDialog';

function toneOf(request: AppDialogRequest): 'info' | 'warning' | 'danger' {
  if (request.kind === 'confirm' && isDestructiveDialogMessage(request.message)) return 'danger';
  if (request.kind === 'alert' && /失敗/.test(request.message)) return 'danger';
  if (request.kind === 'alert') return 'warning';
  return 'info';
}

function cancelRequest(request: AppDialogRequest) {
  if (request.kind === 'alert') request.resolve();
  else if (request.kind === 'confirm') request.resolve(false);
  else request.resolve(null);
}

function acceptRequest(request: AppDialogRequest, promptValue: string) {
  if (request.kind === 'alert') request.resolve();
  else if (request.kind === 'confirm') request.resolve(true);
  else request.resolve(promptValue);
}

export function AppDialogHost() {
  const [queue, setQueue] = useState<AppDialogRequest[]>([]);
  const queueRef = useRef<AppDialogRequest[]>([]);
  const promptRef = useRef('');
  const seenIdRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const current = queue[0] ?? null;

  if (current && seenIdRef.current !== current.id) {
    seenIdRef.current = current.id;
    promptRef.current = current.kind === 'prompt' ? current.defaultValue : '';
  }

  const finish = useCallback((request: AppDialogRequest, action: 'accept' | 'cancel') => {
    queueRef.current = queueRef.current.filter((item) => item.id !== request.id);
    setQueue(queueRef.current);
    if (action === 'accept') acceptRequest(request, promptRef.current);
    else cancelRequest(request);
  }, []);

  useEffect(() => {
    const unregister = registerAppDialogHost((request) => {
      queueRef.current = [...queueRef.current, request];
      setQueue(queueRef.current);
    });
    return () => {
      unregister();
      for (const request of queueRef.current) cancelRequest(request);
      queueRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (!current) return;
    const frame = window.requestAnimationFrame(() => {
      if (current.kind === 'prompt') {
        inputRef.current?.focus();
        inputRef.current?.select();
      } else {
        confirmRef.current?.focus();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [current]);

  useEffect(() => {
    if (!current) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Tab' && panelRef.current) {
        const focusable = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>('button, input, [href], [tabindex]:not([tabindex="-1"])'),
        ).filter((el) => !el.hasAttribute('disabled'));
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || !panelRef.current.contains(active))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (active === last || !panelRef.current.contains(active))) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      if (event.isComposing) return;
      if (event.key !== 'Escape' && event.key !== 'Enter') return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        finish(current, 'cancel');
        return;
      }
      finish(current, 'accept');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [current, finish]);

  if (!current || typeof document === 'undefined') return null;

  const tone = toneOf(current);
  const title = appDialogTitle(current.kind, current.message);
  const destructive = tone === 'danger' && current.kind === 'confirm';
  const Icon = tone === 'danger' ? TriangleAlert : tone === 'warning' ? AlertTriangle : Info;

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-[#0d1a2d]/45 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) finish(current, current.kind === 'alert' ? 'accept' : 'cancel');
      }}
    >
      <div
        ref={panelRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="app-dialog-title"
        aria-describedby="app-dialog-message"
        className="w-full max-w-[440px] overflow-hidden rounded-xl border border-[rgba(13,26,45,0.08)] bg-white shadow-2xl"
      >
        <div className="flex items-start gap-3 px-5 pb-4 pt-5">
          <div
            className={cn(
              'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
              tone === 'danger' && 'bg-rose-50 text-rose-600',
              tone === 'warning' && 'bg-amber-50 text-amber-600',
              tone === 'info' && 'bg-teal-50 text-teal-700',
            )}
          >
            <Icon size={18} strokeWidth={2.2} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="app-dialog-title" className="text-[16px] font-bold text-[#0d1a2d]">
              {title}
            </h2>
            <p id="app-dialog-message" className="mt-1.5 whitespace-pre-wrap text-[13px] leading-6 text-slate-600">
              {current.message}
            </p>
            {current.kind === 'prompt' ? (
              <Input
                ref={inputRef}
                key={current.id}
                defaultValue={current.defaultValue}
                onChange={(event) => {
                  promptRef.current = event.target.value;
                }}
                className="mt-3"
                aria-label={current.message}
              />
            ) : null}
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-[rgba(13,26,45,0.06)] bg-[#f7f9fc] px-5 py-3">
          {current.kind !== 'alert' ? (
            <Button type="button" variant="outline" onClick={() => finish(current, 'cancel')}>
              取消
            </Button>
          ) : null}
          <Button
            ref={confirmRef}
            type="button"
            variant={destructive ? 'destructive' : 'default'}
            onClick={() => finish(current, 'accept')}
          >
            確定
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
