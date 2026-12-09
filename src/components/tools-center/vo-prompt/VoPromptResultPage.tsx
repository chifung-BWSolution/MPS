import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Download,
  FileQuestion,
  Loader2,
  RefreshCw,
} from 'lucide-react';

import {
  countCodePoints,
  voTagBySyntax,
  type VoAnnotatedSegment,
  type VoPromptResult as VoPromptResultData,
} from '@/lib/voPrompt';
import { cn } from '@/lib/utils';
import { isNonRetryableAiError } from '@/lib/videoPromptApi';
import { AiOutputFeedbackBar } from '@/components/feedback/AiOutputFeedbackBar';
import { CopyButton } from '../shared/CopyButton';
import { downloadUtf8Text } from '../shared/downloadText';
import { ToolHeaderActions } from '../ToolHeaderActions';
import {
  RESULT_PRIMARY_BUTTON,
  RESULT_SECONDARY_BUTTON,
  RESULT_SECTION_OFFSET,
  ResultStateCard,
  scrollToResultSection,
} from '../shared/ResultPageChrome';

const SEGMENT_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,40}$/;

function segmentAnchorId(id: string): string {
  return `vo-segment-${SEGMENT_ID_PATTERN.test(id) ? id : 'item'}`;
}

function firstLine(text: string, max = 22): string {
  const line = text.split(/\r?\n/).map((part) => part.trim()).find(Boolean) || '';
  const chars = Array.from(line);
  return chars.length <= max ? chars.join('') : `${chars.slice(0, max).join('')}…`;
}

/** 把白名單標籤上色，原文一個字都不動；複製仍用原始字串。 */
function AnnotatedText({ text, className }: { text: string; className?: string }) {
  const parts = text.split(/(\[[^\]\n]{1,40}\])/g);
  return (
    <p className={cn('whitespace-pre-wrap break-words', className)}>
      {parts.map((part, index) => {
        if (part.startsWith('[') && part.endsWith(']') && voTagBySyntax(part)) {
          return (
            <span
              key={`${index}-${part}`}
              className="mx-0.5 rounded bg-teal-50 px-1 py-0.5 font-medium text-teal-700 ring-1 ring-inset ring-teal-100"
            >
              {part}
            </span>
          );
        }
        return <span key={`${index}-${part.slice(0, 12)}`}>{part}</span>;
      })}
    </p>
  );
}

export function VoPromptResultPage({
  result,
  hydrating,
  generating,
  cancelled,
  error,
  saveError,
  stale,
  onBack,
  onRetry,
  onCancel,
}: {
  result: VoPromptResultData | null;
  hydrating: boolean;
  generating: boolean;
  cancelled: boolean;
  error: { code: string; message: string } | null;
  saveError: string | null;
  stale: boolean;
  onBack: () => void;
  onRetry: () => void;
  onCancel: () => void;
}) {
  const canRetry = !error || !isNonRetryableAiError(error.code);
  return (
    <div className="space-y-5">
      {/* 返回編輯在頁首左側；複製、下載與重新生成直接放進頁首右側。 */}
      <ToolHeaderActions>
        {result ? (
          <>
            <CopyButton text={result.exportText} label="全部複製" />
            <button
              type="button"
              onClick={() => downloadUtf8Text('聲演提示詞生成.txt', result.exportText)}
              className={RESULT_SECONDARY_BUTTON}
            >
              <Download size={12} />
              下載
            </button>
            <button type="button" onClick={onRetry} disabled={generating} className={RESULT_SECONDARY_BUTTON}>
              <RefreshCw size={12} />
              重新生成
            </button>
          </>
        ) : null}
      </ToolHeaderActions>

      {!result && generating ? (
        <ResultStateCard
          tone="loading"
          icon={<Loader2 size={22} className="animate-spin" />}
          title="正在標註聲演，不會改寫原句"
          description="系統只在句界前後加入白名單標籤，原文逐字保留。可以取消；取消不會寫入歷史，也不會保存這次結果。"
        >
          <button type="button" onClick={onCancel} className={RESULT_SECONDARY_BUTTON}>
            取消生成
          </button>
        </ResultStateCard>
      ) : null}

      {!result && !generating && error ? (
        <ResultStateCard
          tone="error"
          icon={<AlertTriangle size={22} />}
          title="這次沒有生成完成"
          description={error.message}
        >
          {canRetry ? (
            <button type="button" onClick={onRetry} className={RESULT_PRIMARY_BUTTON}>
              <RefreshCw size={13} />
              再試一次
            </button>
          ) : (
            <p className="text-[12px] leading-relaxed text-rose-800">
              這是帳務或 API key 問題，重試不會成功；請聯絡管理員更新 key 或充值後再試。
            </p>
          )}
          <button type="button" onClick={onBack} className={RESULT_SECONDARY_BUTTON}>
            返回編輯
          </button>
        </ResultStateCard>
      ) : null}

      {!result && !generating && !error && cancelled ? (
        <ResultStateCard
          icon={<Ban size={22} />}
          title="已取消生成"
          description="這次沒有寫入歷史。你可以返回修改旁白或聲演設定，再生成一次。"
        >
          <button type="button" onClick={onRetry} className={RESULT_PRIMARY_BUTTON}>
            <RefreshCw size={13} />
            再生成
          </button>
          <button type="button" onClick={onBack} className={RESULT_SECONDARY_BUTTON}>
            返回編輯
          </button>
        </ResultStateCard>
      ) : null}

      {!result && !generating && !error && !cancelled && hydrating ? (
        <ResultStateCard
          tone="loading"
          icon={<Loader2 size={22} className="animate-spin" />}
          title="正在載入結果"
          description="正在從這個分頁的暫存取回上一次生成。"
        />
      ) : null}

      {!result && !generating && !error && !cancelled && !hydrating ? (
        <ResultStateCard
          icon={<FileQuestion size={22} />}
          title="找不到這次結果"
          description="結果只保留在產生它的瀏覽器分頁。重新整理不會消失，但換了分頁、裝置或已超過保留數量就要重新生成，或從歷史紀錄開啟。"
        >
          <button type="button" onClick={onBack} className={RESULT_PRIMARY_BUTTON}>
            返回編輯
          </button>
        </ResultStateCard>
      ) : null}

      {result ? (
        <>
          {stale ? (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-900">
              這份結果對應上一版輸入；複製與下載仍使用那一版，不會混入目前未生成的內容。
            </p>
          ) : null}
          {saveError ? (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-900">
              結果沒有寫入歷史：{saveError}
            </p>
          ) : null}

          <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[260px_minmax(0,1fr)]">
            <ResultRail result={result} />
            <div className="min-w-0 space-y-4">
              {result.warnings.length > 0 ? (
                <section className="rounded-lg border border-amber-200 bg-amber-50 px-5 py-4">
                  <h3 className="flex items-center gap-2 text-[14px] font-bold text-amber-950">
                    <AlertTriangle size={15} />
                    要留意
                  </h3>
                  <ul className="mt-2 space-y-1.5">
                    {result.warnings.map((warning) => (
                      <li key={`${warning.code}-${warning.message}`} className="flex items-start gap-2 text-[12px] leading-relaxed text-amber-900">
                        <span aria-hidden className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-amber-500" />
                        <span>{warning.message}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              <section className="rounded-lg border border-teal-200 bg-teal-50/70 px-5 py-3 xl:hidden">
                <p className="flex items-start gap-2 text-[12px] leading-relaxed text-teal-900">
                  <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-teal-600" />
                  <span>
                    <span className="font-semibold">原文逐字保留。 </span>
                    {result.verbatim.message}
                  </span>
                </p>
              </section>

              <section
                id="vo-script"
                className={`${RESULT_SECTION_OFFSET} overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(13,26,45,0.06)] px-5 py-3">
                  <div>
                    <h3 className="text-[15px] font-bold text-[#0d1a2d]">完整標註稿</h3>
                    <p className="mt-0.5 text-[12px] text-muted-foreground">
                      青色的是聲演標籤；其餘文字與原文完全一致。
                    </p>
                  </div>
                  <CopyButton text={result.annotatedText} label="複製標註稿" />
                </div>
                <div className="px-5 py-4">
                  <div className="rounded-md border border-[rgba(13,26,45,0.06)] bg-[#fbfdff] px-4 py-4">
                    <AnnotatedText
                      text={result.annotatedText}
                      className="max-w-[74ch] text-[15px] leading-[1.95] text-[#0d1a2d]"
                    />
                  </div>
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    <SettingChip label="風格" value={result.input.style || '未指定'} />
                    <SettingChip label="語速" value={result.input.pace || '未指定'} />
                    <SettingChip label="重音" value={result.input.emphasisNotes || '未指定'} />
                  </div>
                </div>
              </section>

              <section
                id="vo-notes"
                className={`${RESULT_SECTION_OFFSET} overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card`}
              >
                <div className="border-b border-[rgba(13,26,45,0.06)] px-5 py-3">
                  <h3 className="text-[15px] font-bold text-[#0d1a2d]">處理說明</h3>
                </div>
                <p className="whitespace-pre-wrap break-words px-5 py-4 text-[13px] leading-[1.85] text-[#0d1a2d]/85">
                  {result.notesZh || '模型沒有提供繁體中文處理說明。'}
                </p>
              </section>

              <div id="vo-segments" className={`${RESULT_SECTION_OFFSET} flex flex-wrap items-end justify-between gap-2 pt-1`}>
                <div>
                  <h3 className="text-[15px] font-bold text-[#0d1a2d]">逐段說明</h3>
                  <p className="mt-0.5 text-[12px] text-muted-foreground">按原文切分；每段可單獨複製。</p>
                </div>
                <span className="rounded-full border border-[rgba(13,26,45,0.08)] bg-white px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                  共 {result.segments.length} 段
                </span>
              </div>

              {result.segments.map((segment) => (
                <SegmentCard key={segment.id} segment={segment} />
              ))}
              <AiOutputFeedbackBar
                generationKey={result.generatedAt}
                subModuleId="cantonese-vo-prompt"
                contextMeta={{
                  generation_id: result.generatedAt,
                  style: result.input.style,
                  pace: result.input.pace,
                  emphasis: result.input.emphasisNotes,
                  char_count: countCodePoints(result.input.source),
                }}
              />
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function ResultRail({ result }: { result: VoPromptResultData }) {
  return (
    <aside className="hidden xl:block">
      <div className="space-y-4 xl:sticky xl:top-[calc(48px+var(--app-banner-h)+16px)]">
        <section className="rounded-lg border border-teal-200 bg-teal-50/70 p-4 shadow-card">
          <p className="flex items-center gap-2 text-[13px] font-bold text-teal-900">
            <CheckCircle2 size={15} className="shrink-0 text-teal-600" />
            原文逐字保留
          </p>
          <p className="mt-1.5 text-[11px] leading-relaxed text-teal-900/80">{result.verbatim.message}</p>
        </section>

        <nav aria-label="結果頁目錄" className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
          <p className="px-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">目錄</p>
          <div className="mt-2 space-y-0.5">
            {[
              ['vo-script', '完整標註稿'],
              ['vo-notes', '處理說明'],
              ['vo-segments', '逐段說明'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => scrollToResultSection(id)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] font-medium text-[#0d1a2d]/75 transition-colors hover:bg-teal-50 hover:text-teal-700"
              >
                <span aria-hidden className="h-1 w-1 rounded-full bg-teal-500" />
                {label}
              </button>
            ))}
          </div>
        </nav>

        <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
          <div className="flex items-center justify-between px-2">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">段落</p>
            <span className="text-[11px] text-muted-foreground">{result.segments.length}</span>
          </div>
          <div className="mt-2 max-h-[42vh] space-y-0.5 overflow-y-auto pr-0.5">
            {result.segments.map((segment) => (
              <button
                key={segment.id}
                type="button"
                onClick={() => scrollToResultSection(segmentAnchorId(segment.id))}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-teal-50"
              >
                <span className="shrink-0 font-mono text-[10px] font-semibold uppercase text-teal-700">{segment.id}</span>
                <span className="min-w-0 flex-1 truncate text-[11px] text-[#0d1a2d]/70">{firstLine(segment.sourceText)}</span>
                {segment.missing ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" title="未標註" /> : null}
              </button>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}

function SegmentCard({ segment }: { segment: VoAnnotatedSegment }) {
  return (
    <article
      id={segmentAnchorId(segment.id)}
      className={`${RESULT_SECTION_OFFSET} overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card`}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(13,26,45,0.06)] bg-[#fbfdff] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="rounded bg-[#0d1a2d] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-white">
            {segment.id}
          </span>
          <p className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground" title={firstLine(segment.sourceText, 60)}>
            {firstLine(segment.sourceText, 36)}
          </p>
          {segment.missing ? (
            <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800">
              未標註
            </span>
          ) : null}
        </div>
        <CopyButton text={segment.annotatedText} label="複製此段" />
      </header>
      <div className="grid gap-3 px-4 py-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.9fr)]">
        <div className="min-w-0 rounded-md bg-[#fbfdff] px-3 py-2.5">
          <AnnotatedText text={segment.annotatedText} className="text-[13px] leading-[1.9] text-[#0d1a2d]" />
        </div>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">這段的說明</p>
          <p className="mt-1.5 text-[12px] leading-relaxed text-[#0d1a2d]/75">
            {segment.noteZh || '沒有這段的說明。'}
          </p>
        </div>
      </div>
    </article>
  );
}

function SettingChip({ label, value }: { label: string; value: string }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[rgba(13,26,45,0.08)] bg-white px-2.5 py-1 text-[11px]">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate font-medium text-[#0d1a2d]/80" title={value}>{value}</span>
    </span>
  );
}
