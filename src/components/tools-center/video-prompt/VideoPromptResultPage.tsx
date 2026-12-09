import { useState } from 'react';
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
  VIDEO_MANUAL_REVIEW_NOTE,
  VIDEO_OUTPUT_DISCLAIMER,
  characterAnchor,
  propAnchor,
  sceneAnchor,
  styleAnchor,
  type VideoPromptResult as VideoPromptResultData,
} from '@/lib/videoPrompt';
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

function formatSeconds(value: number): string {
  const tenths = Math.round(value * 10);
  return tenths % 10 === 0 ? String(tenths / 10) : (tenths / 10).toFixed(1);
}

function padShotNumber(value: number): string {
  return String(value).padStart(2, '0');
}

export function VideoPromptResultPage({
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
  result: VideoPromptResultData | null;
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
  const [modes, setModes] = useState<Record<number, 'full' | 'concise'>>({});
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
              onClick={() => downloadUtf8Text('分鏡提示詞生成.txt', result.exportText)}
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
          title="正在拆鏡與整理連貫設定"
          description="模型會先切分原文，再逐鏡寫好英文提示詞。可以取消；取消不會寫入歷史，也不會保存這次結果。"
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
          description="這次沒有寫入歷史。你可以返回修改腳本，或直接再生成一次。"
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

          <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[220px_minmax(0,1fr)]">
            <ResultRail result={result} />
            <div className="min-w-0 space-y-4">
              <VideoSummarySection result={result} />
              <VideoBibleSection result={result} />

              <div className={`${RESULT_SECTION_OFFSET} flex flex-wrap items-end justify-between gap-2 pt-1`} id="video-shots">
                <div>
                  <h3 className="text-[15px] font-bold text-[#0d1a2d]">逐鏡提示詞</h3>
                  <p className="mt-0.5 text-[12px] text-muted-foreground">
                    每鏡可切換完整版與精簡版；卡片上的複製會用目前選取的版本。
                  </p>
                </div>
                <span className="rounded-full border border-[rgba(13,26,45,0.08)] bg-white px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                  共 {result.shots.length} 鏡
                </span>
              </div>

              {result.shots.map((shot) => {
                const mode = modes[shot.shotNumber] ?? 'full';
                const prompt = mode === 'full' ? shot.fullPrompt : shot.concisePrompt;
                return (
                  <article
                    key={shot.shotNumber}
                    id={`video-shot-${shot.shotNumber}`}
                    className={`${RESULT_SECTION_OFFSET} overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card`}
                  >
                    <header className="flex flex-wrap items-start gap-3 border-b border-[rgba(13,26,45,0.06)] bg-[#fbfdff] px-4 py-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#0d1a2d] text-[12px] font-bold tabular-nums text-white">
                        {padShotNumber(shot.shotNumber)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-[13px] font-bold text-[#0d1a2d]">鏡頭 {shot.shotNumber}</span>
                          <span className="text-[11px] text-muted-foreground">{formatSeconds(shot.durationSeconds)} 秒</span>
                        </p>
                        <p className="mt-0.5 text-[13px] leading-relaxed text-[#0d1a2d]/85">{shot.summaryZh}</p>
                      </div>
                      <CopyButton text={prompt} label="複製此鏡" />
                    </header>

                    <div className="grid gap-4 p-4 2xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.65fr)]">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">對應原文</p>
                        <blockquote className="mt-2 whitespace-pre-wrap break-words border-l-2 border-teal-200 bg-[#f8fbfb] px-3 py-2 text-[12px] leading-[1.8] text-[#0d1a2d]/80">
                          {shot.sourceText}
                        </blockquote>
                        {shot.visualAssumptions.length > 0 ? (
                          <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
                            <span className="font-semibold">視覺假設：</span>
                            {shot.visualAssumptions.join('；')}
                          </p>
                        ) : null}
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="inline-flex rounded-full bg-[#eef3f7] p-0.5" role="group" aria-label="提示詞版本">
                            {(['full', 'concise'] as const).map((item) => (
                              <button
                                key={item}
                                type="button"
                                aria-pressed={mode === item}
                                onClick={() => setModes((previous) => ({ ...previous, [shot.shotNumber]: item }))}
                                className={cn(
                                  'rounded-full px-3 py-1 text-[11px] font-semibold transition-colors',
                                  mode === item
                                    ? 'bg-white text-teal-700 shadow-sm'
                                    : 'text-muted-foreground hover:text-[#0d1a2d]',
                                )}
                              >
                                {item === 'full' ? '完整英文' : '精簡英文'}
                              </button>
                            ))}
                          </div>
                          <span className="text-[11px] text-muted-foreground">
                            {mode === 'full' ? `${shot.fullPrompt.length} 字元` : `${shot.concisePrompt.length} 字元`}
                          </span>
                        </div>
                        <pre className="mt-2 whitespace-pre-wrap break-words rounded-md bg-[#0d1a2d] px-3.5 py-3 font-mono text-[12px] leading-[1.75] text-slate-100">
                          {prompt}
                        </pre>
                      </div>
                    </div>
                  </article>
                );
              })}
              {/* 品質檢查是驗收資訊，放在所有可複製內容之後，避免一進頁面就被警告淹沒。 */}
              <VideoChecksSection result={result} />
              <AiOutputFeedbackBar
                generationKey={result.generatedAt}
                subModuleId="ai-video-prompt"
                contextMeta={{
                  generation_id: result.generatedAt,
                  shot_count: result.shots.length,
                  styles: result.input.visualStyle,
                  model: result.model,
                }}
              />
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function ResultRail({ result }: { result: VideoPromptResultData }) {
  const warningCount = result.checks.filter((check) => check.level === 'warn').length;
  return (
    <aside className="hidden xl:block">
      <div className="space-y-4 xl:sticky xl:top-[calc(48px+var(--app-banner-h)+16px)]">
        <nav aria-label="結果頁目錄" className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
          <p className="px-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">目錄</p>
          <div className="mt-2 space-y-0.5">
            {[
              { id: 'video-summary', label: '全片摘要' },
              { id: 'video-bible', label: '連貫設定' },
              { id: 'video-shots', label: '逐鏡提示詞' },
              { id: 'video-checks', label: '品質檢查' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => scrollToResultSection(item.id)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] font-medium text-[#0d1a2d]/75 transition-colors hover:bg-teal-50 hover:text-teal-700"
              >
                <span aria-hidden className="h-1 w-1 rounded-full bg-teal-500" />
                {item.label}
                {/* 品質檢查移到頁尾後，用目錄上的計數保留「還有幾項要留意」的可見性。 */}
                {item.id === 'video-checks' && warningCount > 0 ? (
                  <span className="ml-auto rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-amber-800">
                    {warningCount}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </nav>

        <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
          <div className="flex items-center justify-between px-2">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">鏡頭</p>
            <span className="text-[11px] text-muted-foreground">{result.shots.length}</span>
          </div>
          <div className="mt-2 grid grid-cols-5 gap-1.5">
            {result.shots.map((shot) => (
              <button
                key={shot.shotNumber}
                type="button"
                title={`跳到鏡頭 ${shot.shotNumber}`}
                onClick={() => scrollToResultSection(`video-shot-${shot.shotNumber}`)}
                className="grid h-8 place-items-center rounded-md border border-[rgba(13,26,45,0.08)] bg-[#fbfdff] text-[11px] font-semibold tabular-nums text-[#0d1a2d]/75 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700"
              >
                {shot.shotNumber}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 text-[11px] leading-relaxed text-muted-foreground shadow-card">
          <p className="px-2 text-[10px] font-semibold uppercase tracking-[0.16em]">設定</p>
          <dl className="mt-2 space-y-1.5 px-2">
            <div>
              <dt className="text-muted-foreground/80">目標片長</dt>
              <dd className="font-medium text-[#0d1a2d]/80">{formatSeconds(result.input.durationSeconds)} 秒</dd>
            </div>
            <div>
              <dt className="text-muted-foreground/80">畫面比例</dt>
              <dd className="font-medium text-[#0d1a2d]/80">{result.input.aspectRatio}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground/80">視覺風格</dt>
              <dd className="font-medium text-[#0d1a2d]/80">{result.input.visualStyle || '未指定'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground/80">固定元素</dt>
              <dd className="font-medium text-[#0d1a2d]/80">{result.input.lockedRequirements || '無'}</dd>
            </div>
          </dl>
        </div>
      </div>
    </aside>
  );
}

function VideoSummarySection({ result }: { result: VideoPromptResultData }) {
  return (
    <section
      id="video-summary"
      className={`${RESULT_SECTION_OFFSET} overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(13,26,45,0.06)] px-5 py-3">
        <h3 className="text-[15px] font-bold text-[#0d1a2d]">全片摘要</h3>
        <div className="flex flex-wrap gap-1.5">
          <MetaChip value={`${result.shots.length} 鏡`} />
          <MetaChip value={`${formatSeconds(result.input.durationSeconds)} 秒`} />
          <MetaChip value={result.input.aspectRatio} />
          {result.model ? <MetaChip value={result.model} /> : null}
        </div>
      </div>
      <div className="space-y-4 px-5 py-4">
        <p className="text-[15px] leading-[1.85] text-[#0d1a2d]">{result.summaryZh}</p>
        <div className="grid gap-2 rounded-md bg-[#f8fafc] p-3 text-[11px] leading-relaxed text-muted-foreground sm:grid-cols-2">
          <p>{VIDEO_OUTPUT_DISCLAIMER}</p>
          <p>{VIDEO_MANUAL_REVIEW_NOTE}</p>
        </div>
      </div>
    </section>
  );
}

function VideoChecksSection({ result }: { result: VideoPromptResultData }) {
  const warningCount = result.checks.filter((check) => check.level === 'warn').length;
  return (
    <section
      id="video-checks"
      className={`${RESULT_SECTION_OFFSET} overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(13,26,45,0.06)] px-5 py-3">
        <h3 className="text-[15px] font-bold text-[#0d1a2d]">品質檢查</h3>
        <span
          className={cn(
            'rounded-full px-2.5 py-1 text-[11px] font-medium',
            warningCount > 0 ? 'bg-amber-50 text-amber-800' : 'bg-teal-50 text-teal-700',
          )}
        >
          {warningCount > 0 ? `${warningCount} 項要留意` : '全部通過'}
        </span>
      </div>
      <ul className="grid gap-2 px-5 py-4 sm:grid-cols-2">
        {result.checks.map((check) => (
          <li
            key={`${check.code}-${check.message}`}
            className={cn(
              'flex items-start gap-2 rounded-md px-3 py-2 text-[12px] leading-relaxed',
              check.level === 'warn' ? 'bg-amber-50 text-amber-900' : 'bg-[#f7fafc] text-[#0d1a2d]/80',
            )}
          >
            {check.level === 'warn' ? (
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
            ) : (
              <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-teal-600" />
            )}
            <span>{check.message}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function VideoBibleSection({ result }: { result: VideoPromptResultData }) {
  const rows = [
    { label: '風格', text: styleAnchor(result.bible.style) },
    ...result.bible.characters.map((character) => ({ label: '角色', text: characterAnchor(character) })),
    ...result.bible.scenes.map((scene) => ({ label: '場景', text: sceneAnchor(scene) })),
    ...result.bible.props.map((prop) => ({ label: '道具', text: propAnchor(prop) })),
  ];

  return (
    <section
      id="video-bible"
      className={`${RESULT_SECTION_OFFSET} overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card`}
    >
      <div className="border-b border-[rgba(13,26,45,0.06)] px-5 py-3">
        <h3 className="text-[15px] font-bold text-[#0d1a2d]">連貫設定</h3>
        <p className="mt-0.5 text-[12px] text-muted-foreground">同一角色、場景與道具在每個鏡頭都沿用這份設定。</p>
      </div>
      <dl className="grid gap-x-6 gap-y-3 px-5 py-4 sm:grid-cols-2">
        {rows.map((row, index) => (
          <div key={`${row.label}-${index}`} className="min-w-0">
            <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-teal-700">{row.label}</dt>
            <dd className="mt-1 text-[12px] leading-relaxed text-[#0d1a2d]/80">{row.text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function MetaChip({ value }: { value: string }) {
  return (
    <span className="inline-flex items-center rounded-full border border-[rgba(13,26,45,0.08)] bg-[#fbfdff] px-2.5 py-1 text-[11px] font-medium text-[#0d1a2d]/75">
      {value}
    </span>
  );
}
