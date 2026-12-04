import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, RefreshCw, Sparkles } from 'lucide-react';

import { ModelUsagePill } from '@/components/tools-center/ModelUsagePill';
import {
  VideoPromptRequestError,
  checkVideoPromptService,
  generateVoPrompt,
  type VideoPromptServiceStatus,
} from '@/lib/videoPromptApi';
import {
  VO_EPHEMERAL_NOTICE,
  VO_PLATFORM_DISCLAIMER,
  VO_SOURCE_MAX_CODE_POINTS,
  countCodePoints,
  createDefaultVoDraft,
  validateVoInput,
  type VoPromptDraft,
  type VoPromptResult,
} from '@/lib/voPrompt';
import type { AltModelUsagePoint } from '@/lib/altModels';
import { Textarea } from '@/components/ui/textarea';
import { VoPromptResult as VoPromptResultView } from './VoPromptResult';

function signature(draft: VoPromptDraft): string {
  return JSON.stringify([draft.source, draft.style, draft.pace, draft.emphasisNotes]);
}

export function VoPromptTool() {
  const [draft, setDraft] = useState<VoPromptDraft>(() => createDefaultVoDraft());
  const [result, setResult] = useState<VoPromptResult | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [generating, setGenerating] = useState(false);
  const [service, setService] = useState<VideoPromptServiceStatus>('unknown');
  const [checking, setChecking] = useState(true);
  const [usage, setUsage] = useState<AltModelUsagePoint[]>([]);
  const [attempted, setAttempted] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const busyRef = useRef(false);

  const validation = useMemo(() => validateVoInput(draft), [draft]);
  const stale = Boolean(result) && (!validation.ok || !validation.input || signature(validation.input) !== signature(result.input));

  useEffect(() => {
    let cancelled = false;
    void checkVideoPromptService().then((status) => {
      if (!cancelled) {
        setService(status);
        setChecking(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const patch = (next: Partial<VoPromptDraft>) => {
    setDraft((previous) => ({ ...previous, ...next }));
  };

  const generate = async () => {
    if (generating || busyRef.current) return;
    setAttempted(true);
    const current = validateVoInput(draft);
    if (!current.ok || !current.input) {
      setError(null);
      return;
    }
    busyRef.current = true;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setGenerating(true);
    setError(null);
    try {
      const next = await generateVoPrompt(current.input, { signal: controller.signal });
      if (requestIdRef.current !== requestId) return;
      setResult(next);
      if (next.model && next.generatedAt) {
        setUsage((previous) => [...previous, { model: next.model, createdAt: next.generatedAt }]);
      }
      setService('ready');
    } catch (caught) {
      if (requestIdRef.current !== requestId) return;
      if (caught instanceof VideoPromptRequestError) {
        if (caught.code === 'aborted') return;
        if (caught.code === 'not_deployed') setService('missing');
        setError({ code: caught.code, message: caught.message });
        return;
      }
      setError({ code: 'unknown', message: '生成失敗，請重試。' });
    } finally {
      if (requestIdRef.current === requestId) {
        busyRef.current = false;
        setGenerating(false);
      }
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const cancel = () => {
    requestIdRef.current += 1;
    busyRef.current = false;
    abortRef.current?.abort();
    setGenerating(false);
  };

  const loadExample = () => {
    setDraft({
      source: '今朝落雨，我行到街口先記得帶遮。算啦，買杯熱咖啡，慢慢行返公司。',
      style: '平靜，像講給朋友聽',
      pace: '中等，句號稍停',
      emphasisNotes: '「慢慢」可以稍為放慢',
    });
    setError(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-900">
          {VO_EPHEMERAL_NOTICE}
        </p>
        <ModelUsagePill modelUsage={usage} />
      </div>

      {service === 'missing' && (
        <section className="rounded-md border border-amber-200 bg-amber-50 p-4 text-[12px] leading-relaxed text-amber-950">
          生成服務尚未部署。部署 <code className="rounded bg-white/80 px-1">video-prompt-writer</code> 後再試。不會產生示範結果。
        </section>
      )}
      {checking && service === 'unknown' && (
        <p className="flex items-center gap-2 text-[12px] text-muted-foreground">
          <RefreshCw size={12} className="animate-spin" />
          檢查生成服務…
        </p>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <section className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-5">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="vo-source" className="text-[13px] font-medium">廣東話旁白</label>
            <span className="text-[11px] text-muted-foreground">
              {countCodePoints(draft.source)} / {VO_SOURCE_MAX_CODE_POINTS}
            </span>
          </div>
          <Textarea
            id="vo-source"
            value={draft.source}
            onChange={(event) => patch({ source: event.target.value })}
            placeholder="貼上要標註的旁白。空白和換行都會保留，系統不會改寫原句。"
            className="mt-1 min-h-[180px] resize-y bg-[#fbfdff] text-[13px] leading-relaxed"
          />
          <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">{VO_PLATFORM_DISCLAIMER}</p>

          <label htmlFor="vo-style" className="mt-4 block text-[13px] font-medium">
            整體聲演風格 <span className="font-normal text-muted-foreground">選填，單人旁白</span>
          </label>
          <Textarea
            id="vo-style"
            value={draft.style}
            onChange={(event) => patch({ style: event.target.value })}
            className="mt-1 min-h-[72px] resize-y text-[13px]"
          />
          <label htmlFor="vo-pace" className="mt-4 block text-[13px] font-medium">
            語速 <span className="font-normal text-muted-foreground">選填</span>
          </label>
          <Textarea
            id="vo-pace"
            value={draft.pace}
            onChange={(event) => patch({ pace: event.target.value })}
            className="mt-1 min-h-[72px] resize-y text-[13px]"
          />
          <label htmlFor="vo-emphasis" className="mt-4 block text-[13px] font-medium">
            重音備註 <span className="font-normal text-muted-foreground">選填</span>
          </label>
          <Textarea
            id="vo-emphasis"
            value={draft.emphasisNotes}
            onChange={(event) => patch({ emphasisNotes: event.target.value })}
            className="mt-1 min-h-[72px] resize-y text-[13px]"
          />

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
            <button
              type="button"
              onClick={loadExample}
              disabled={generating}
              className="inline-flex h-8 items-center rounded-md border border-border bg-white px-3 text-[12px] font-medium text-muted-foreground hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700 disabled:opacity-50"
            >
              載入示例
            </button>
            <div className="flex items-center gap-2">
              {generating && (
                <button
                  type="button"
                  onClick={cancel}
                  className="inline-flex h-9 items-center rounded-md border border-border bg-white px-3 text-[12px] font-medium text-muted-foreground"
                >
                  取消
                </button>
              )}
              <button
                type="button"
                onClick={() => void generate()}
                disabled={generating || !validation.ok || service === 'missing'}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-teal-600 px-4 text-[13px] font-semibold text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {generating ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                {generating ? '生成中…' : '生成聲演提示詞'}
              </button>
            </div>
          </div>
          {(attempted || draft.source.length > 0) && validation.issues[0] && (
            <p className="mt-3 flex items-start gap-1.5 text-[12px] leading-relaxed text-rose-600">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              {validation.issues[0].message}
            </p>
          )}
          <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
            只生成標註稿，不呼叫配音服務，也不寫入資料庫。原句裡的字、標點和空白都不會被改。
          </p>
        </section>

        <div className="space-y-4">
          {generating && (
            <section className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-5">
              <p className="flex items-center gap-2 text-[14px] font-semibold">
                <Loader2 size={16} className="animate-spin text-teal-600" />
                正在標註聲演，不會改寫原句
              </p>
              <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">
                可以取消。取消不會自動重試，也不會清掉上一份成功結果。
              </p>
              <button
                type="button"
                onClick={cancel}
                className="mt-3 inline-flex h-8 items-center rounded-md border border-border bg-white px-3 text-[12px] font-medium"
              >
                取消生成
              </button>
            </section>
          )}
          {error && (
            <section className="rounded-md border border-rose-200 bg-rose-50 p-4 text-rose-900" role="alert">
              <p className="text-[13px] font-semibold">這次沒有生成完成</p>
              <p className="mt-1 text-[12px] leading-relaxed">{error.message}</p>
              <button
                type="button"
                onClick={() => void generate()}
                className="mt-3 inline-flex h-8 items-center rounded-md border border-rose-200 bg-white px-3 text-[12px] font-medium"
              >
                再試一次
              </button>
            </section>
          )}
          {result && <VoPromptResultView key={result.generatedAt} result={result} stale={stale} />}
          {!result && !generating && !error && (
            <p className="rounded-md border border-dashed border-border px-4 py-8 text-center text-[13px] text-muted-foreground">
              生成後會在這裡顯示原文保留檢查、完整標註稿和逐段說明。
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
