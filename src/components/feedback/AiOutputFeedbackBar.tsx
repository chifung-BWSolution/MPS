import { useRef, useState } from 'react';
import { Check, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import {
  compactContext,
  feedbackErrorMessage,
  resolveFeedbackLocation,
  submitSystemFeedback,
  type FeedbackSentiment,
} from '@/lib/systemFeedback';
import { cn } from '@/lib/utils';

const REASONS = [
  '語氣／港式用字不自然',
  '格式／字數不符',
  '偏離輸入重點',
  '內容太罐頭／不夠準確',
] as const;

export function AiOutputFeedbackBar({
  generationKey,
  subModuleId,
  contextMeta,
}: {
  generationKey: string;
  subModuleId: string;
  contextMeta: Record<string, unknown>;
}) {
  return (
    <AiOutputFeedbackForm
      key={generationKey}
      subModuleId={subModuleId}
      contextMeta={contextMeta}
    />
  );
}

function AiOutputFeedbackForm({
  subModuleId,
  contextMeta,
}: {
  subModuleId: string;
  contextMeta: Record<string, unknown>;
}) {
  const [phase, setPhase] = useState<'idle' | 'down' | 'done'>('idle');
  const [sentiment, setSentiment] = useState<FeedbackSentiment | null>(null);
  const [reasons, setReasons] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef<string | null>(null);
  const location = resolveFeedbackLocation('tools-center', subModuleId);

  async function send(nextSentiment: FeedbackSentiment, selected: string[], extra: string) {
    if (pending || phase === 'done') return;
    requestId.current ??= crypto.randomUUID();
    setPending(true);
    setError('');
    const meta = compactContext({
      ...contextMeta,
      ...(nextSentiment === 'down' && selected.length > 0 ? { dissatisfaction_tags: selected } : {}),
    });
    try {
      await submitSystemFeedback({
        requestId: requestId.current,
        body: extra.trim(),
        urgency: 1,
        pageLabel: location.pageLabel,
        rating: null,
        moduleId: 'tools-center',
        subModuleId: location.subModuleId,
        category: 'micro_rating',
        sentiment: nextSentiment,
        contextMeta: meta,
        images: [],
      });
      setSentiment(nextSentiment);
      setPhase('done');
    } catch (submitError) {
      setError(feedbackErrorMessage(submitError));
    } finally {
      setPending(false);
    }
  }

  if (phase === 'done' && sentiment) {
    return (
      <p className="mt-3 flex items-center gap-1.5 text-[13px] font-medium text-teal-700" role="status">
        <Check size={15} aria-hidden="true" />
        {sentiment === 'up' ? '已記錄「👍 有用」，感謝幫團隊優化模型！' : '已記錄「👎 需改進」，感謝幫團隊優化模型！'}
      </p>
    );
  }

  return (
    <div className="mt-3">
      {phase === 'idle' ? (
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-[#0d1a2d]">
          <span>這次 AI 產出結果合用嗎？</span>
          <button
            type="button"
            disabled={pending}
            className="inline-flex h-8 items-center gap-1 rounded-full border border-slate-200 bg-white px-3 font-medium hover:border-teal-300 hover:text-teal-700 disabled:opacity-60"
            onClick={() => void send('up', [], '')}
          >
            <ThumbsUp size={14} aria-hidden="true" />
            有用
          </button>
          <button
            type="button"
            disabled={pending}
            className="inline-flex h-8 items-center gap-1 rounded-full border border-slate-200 bg-white px-3 font-medium hover:border-teal-300 hover:text-teal-700 disabled:opacity-60"
            onClick={() => {
              requestId.current = null;
              setError('');
              setPhase('down');
            }}
          >
            <ThumbsDown size={14} aria-hidden="true" />
            需改進
          </button>
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[13px] font-medium text-[#0d1a2d]">哪裡需要改進？（可多選）</p>
            <button
              type="button"
              className="rounded-md p-1 text-slate-500 hover:bg-slate-100"
              aria-label="關閉改進表單"
              disabled={pending}
              onClick={() => {
                requestId.current = null;
                setPhase('idle');
                setError('');
              }}
            >
              <X size={14} />
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {REASONS.map((reason) => {
              const selected = reasons.includes(reason);
              return (
                <button
                  key={reason}
                  type="button"
                  aria-pressed={selected}
                  disabled={pending}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-[12px]',
                    selected ? 'border-teal-600 bg-teal-50 text-teal-800' : 'border-slate-200 bg-white text-[#0d1a2d]',
                  )}
                  onClick={() => {
                    requestId.current = null;
                    setReasons((current) => (
                      current.includes(reason) ? current.filter((item) => item !== reason) : [...current, reason]
                    ));
                  }}
                >
                  {selected ? '✓ ' : ''}{reason}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor={`ai-feedback-note-${subModuleId}`}>補充一句具體問題（選填）</label>
            <input
              id={`ai-feedback-note-${subModuleId}`}
              value={note}
              maxLength={4000}
              disabled={pending}
              placeholder="補充一句具體問題（選填）"
              className="h-9 min-w-0 flex-1 rounded-md border border-slate-200 px-2 text-[13px]"
              onChange={(event) => {
                requestId.current = null;
                setNote(event.target.value);
              }}
            />
            <button
              type="button"
              disabled={pending}
              className="h-9 rounded-md bg-[#0d1a2d] px-3 text-[13px] font-medium text-white disabled:opacity-60"
              onClick={() => void send('down', reasons, note)}
            >
              {pending ? '送出中…' : '送出'}
            </button>
          </div>
        </div>
      )}
      {error ? <p role="alert" className="mt-2 text-[12px] text-rose-700">{error}</p> : null}
    </div>
  );
}
