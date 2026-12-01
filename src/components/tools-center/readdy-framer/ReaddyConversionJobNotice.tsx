import { CheckCircle2, ChevronLeft, CircleAlert, Loader2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useApp } from '@/context/AppContext';
import { useReaddyConversionJob, type ReaddyConversionJobView } from '@/context/ReaddyConversionJobContext';

export function ReaddyConversionJobNotice() {
  const job = useReaddyConversionJob();
  if (job.phase === 'idle') return null;

  return <ConversionNotice job={job} />;
}

function ConversionNotice({ job }: { job: ReaddyConversionJobView }) {
  const { navigateTo, currentModule, currentSubModule } = useApp();
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const onWorkbench = currentModule === 'tools-center' && currentSubModule === 'readdy-framer';
  const running = job.phase === 'running';
  const ok = job.phase === 'success' && !job.emailError;
  const title = running ? 'Readdy 轉換在後台進行' : ok ? 'Readdy 轉換完成' : 'Readdy 轉換未完成';
  const progress = job.total > 0 ? `${job.done}/${job.total}` : '';
  const dockLabel = running ? progress || '轉換中' : ok ? '已完成' : '未完成';
  const StatusIcon = running ? Loader2 : ok ? CheckCircle2 : CircleAlert;

  return (
    <div
      className="fixed bottom-[calc(env(safe-area-inset-bottom)+0.5rem)] right-0 z-[70]"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !expanded) return;
        event.stopPropagation();
        setExpanded(false);
        toggleRef.current?.focus();
      }}
    >
      <button
        ref={toggleRef}
        type="button"
        onClick={() => setExpanded((open) => !open)}
        aria-label={`${expanded ? '收合' : '展開'}轉換通知，${title}${progress ? `，${progress}` : ''}`}
        aria-expanded={expanded}
        aria-controls={panelId}
        className="flex min-h-12 w-12 flex-col items-center justify-center gap-0.5 rounded-l-xl border border-r-0 border-slate-200 bg-white py-1.5 text-slate-600 hover:border-teal-300 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal-600"
      >
        <span className="flex items-center gap-0.5" aria-hidden="true">
          <ChevronLeft
            size={12}
            className={`text-slate-500 transition-transform duration-200 motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`}
          />
          <StatusIcon
            size={16}
            className={running ? 'text-teal-700 motion-safe:animate-spin' : ok ? 'text-teal-700' : 'text-rose-600'}
          />
        </span>
        <span aria-hidden="true" className="text-[10px] font-semibold leading-tight tabular-nums">{dockLabel}</span>
      </button>

      <section
        id={panelId}
        aria-label={title}
        aria-hidden={!expanded}
        className={`absolute bottom-0 right-full mr-2 max-h-[calc(100dvh-env(safe-area-inset-bottom)-1.5rem)] w-[min(360px,calc(100vw-4.5rem))] overflow-y-auto rounded-xl bg-white px-4 py-3 shadow-lg transition-[opacity,transform,visibility] [transition-timing-function:cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
          expanded ? 'visible translate-x-0 opacity-100 duration-200' : 'pointer-events-none invisible translate-x-2 opacity-0 duration-150'
        }`}
      >
        <div className="text-[13px] font-semibold text-[#101B2D]">{title}</div>
        <p className="mt-0.5 break-words text-[12px] leading-5 text-slate-600">
          {job.siteName || '未命名網站'}
          {job.readdyCode ? ` · Readdy-${job.readdyCode}` : ''}
          {progress ? ` · ${progress}` : ''}
        </p>
        {job.currentLabel && (
          <p className="mt-1 break-words text-[12px] leading-5 text-[#101B2D]">{job.currentLabel}</p>
        )}
        <div className="mt-2 flex flex-wrap gap-2">
          {!onWorkbench && (
            <button
              type="button"
              disabled={!expanded}
              onClick={() => navigateTo('tools-center', 'readdy-framer')}
              className="min-h-8 rounded-md bg-[#101B2D] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
            >
              回到轉換工作台
            </button>
          )}
          <button
            type="button"
            disabled={!expanded}
            onClick={running ? job.cancel : job.dismiss}
            className="min-h-8 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
          >
            {running ? '中止' : '關閉'}
          </button>
        </div>
      </section>
    </div>
  );
}
