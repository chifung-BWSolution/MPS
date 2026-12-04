import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Copy,
  Download,
  FileQuestion,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';

import {
  PLATFORM_ORDER,
  PLATFORM_RULES,
  countChars,
  deriveSetTitle,
  evaluateVariant,
  languageLabel,
  platformRuleSummary,
  toMarkdown,
  toPlainText,
  variantClipboardText,
  type CopyBrief,
  type CopyPlatform,
  type CopyVariant,
} from '@/lib/crosspost';
import { cn } from '@/lib/utils';
import { CopyButton } from '../shared/CopyButton';
import { copyTextToClipboard } from './clipboard';
import { PlatformVariantCard } from './PlatformVariantCard';
import type { CrosspostGenerationState } from './types';
import {
  ResultPageBar,
  RESULT_PRIMARY_BUTTON,
  RESULT_SECONDARY_BUTTON,
  RESULT_SECTION_OFFSET,
  ResultStateCard,
  formatResultMoment,
  scrollToResultSection,
} from '../shared/ResultPageChrome';

function dateStamp(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
}

function downloadText(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function ProviderBadge({ provider }: { provider: 'grok' | 'gemini' | null }) {
  if (!provider) {
    return (
      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
        歷史紀錄
      </span>
    );
  }
  const isGemini = provider === 'gemini';
  return (
    <span
      className={cn(
        'rounded px-2 py-0.5 text-[11px] font-semibold',
        isGemini ? 'bg-amber-50 text-amber-700' : 'bg-teal-50 text-teal-700',
      )}
    >
      {isGemini ? '由 Gemini 後備生成' : '由 Grok 生成'}
    </span>
  );
}

function SaveStatus({
  generation,
  saving,
  onRetrySave,
}: {
  generation: CrosspostGenerationState;
  saving: boolean;
  onRetrySave: () => void;
}) {
  if (generation.savedId) {
    return (
      <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-600">
        <CheckCircle2 size={12} />
        已存入歷史
        {generation.savedAt ? (
          <span className="font-normal text-muted-foreground">（{formatResultMoment(generation.savedAt)}）</span>
        ) : null}
      </span>
    );
  }
  if (saving) {
    return <span className="text-[11px] text-muted-foreground">儲存中…</span>;
  }
  return (
    <span className="flex items-center gap-2 text-[11px] font-medium text-amber-600">
      未儲存
      <button
        type="button"
        onClick={onRetrySave}
        className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
      >
        重試儲存
      </button>
    </span>
  );
}

export function CrosspostResultPage({
  brief,
  generation,
  hydrating,
  generating,
  cancelled,
  error,
  saving,
  onBack,
  onRegenerate,
  onCancel,
  onRetrySave,
}: {
  brief: CopyBrief;
  generation: CrosspostGenerationState | null;
  hydrating: boolean;
  generating: boolean;
  cancelled: boolean;
  error: { code: string; message: string } | null;
  saving: boolean;
  onBack: () => void;
  onRegenerate: () => void;
  onCancel: () => void;
  onRetrySave: () => void;
}) {
  const meta = generation
    ? [
        `${generation.variants.length}/${PLATFORM_ORDER.length} 平台`,
        generation.model,
        formatResultMoment(generation.generatedAt || generation.savedAt),
      ].filter(Boolean).join(' · ')
    : generating
      ? '正在生成，完成後會自動顯示'
      : hydrating
        ? '正在載入這次結果'
        : '跨平台文案結果';

  const handleDownload = () => {
    if (!generation) return;
    const markdown = toMarkdown({
      brief,
      variants: generation.variants,
      provider: generation.provider,
      model: generation.model,
      createdAt: generation.savedAt ?? generation.generatedAt,
    });
    const safeTitle = deriveSetTitle(brief.coreInfo).replace(/[\\/:*?"<>|]/g, '_');
    downloadText(`跨平台文案_${safeTitle}_${dateStamp()}.md`, markdown);
    toast.success('已下載 Markdown');
  };

  const handleCopyAll = async () => {
    if (!generation) return;
    const ok = await copyTextToClipboard(toPlainText(generation.variants));
    if (ok) toast.success('全部平台文案已複製');
    else toast.error('無法存取剪貼板，請手動選取文字');
  };

  return (
    <div className="space-y-5">
      <ResultPageBar
        eyebrow="AI跨平台一稿多發"
        title="跨平台文案結果"
        meta={meta}
        onBack={onBack}
        actions={
          generation ? (
            <>
              <button
                type="button"
                onClick={() => { void handleCopyAll(); }}
                className={RESULT_SECONDARY_BUTTON}
              >
                <Copy size={12} />
                全部複製
              </button>
              <button type="button" onClick={handleDownload} className={RESULT_SECONDARY_BUTTON}>
                <Download size={12} />
                下載 .md
              </button>
              <button type="button" onClick={onRegenerate} disabled={generating} className={RESULT_SECONDARY_BUTTON}>
                <RefreshCw size={12} />
                重新生成
              </button>
            </>
          ) : generating ? (
            <span className="inline-flex h-8 items-center gap-1.5 rounded-md border border-teal-200 bg-teal-50 px-3 text-[12px] font-medium text-teal-700">
              <Loader2 size={13} className="animate-spin" />
              生成中
            </span>
          ) : null
        }
      />

      {!generation && generating ? (
        <ResultStateCard
          tone="loading"
          icon={<Loader2 size={22} className="animate-spin" />}
          title="正在按平台改寫"
          description="同一份活動資訊會寫成 IG、FB、Threads、小紅書與 eDM 五個版本，通常 20–40 秒。可以取消；取消不會寫入歷史。"
        >
          <button type="button" onClick={onCancel} className={RESULT_SECONDARY_BUTTON}>
            取消生成
          </button>
        </ResultStateCard>
      ) : null}

      {!generation && !generating && error ? (
        <ResultStateCard
          tone="error"
          icon={<AlertTriangle size={22} />}
          title="這次沒有生成完成"
          description={error.message}
        >
          <button type="button" onClick={onRegenerate} className={RESULT_PRIMARY_BUTTON}>
            <RefreshCw size={13} />
            再試一次
          </button>
          <button type="button" onClick={onBack} className={RESULT_SECONDARY_BUTTON}>
            返回編輯
          </button>
        </ResultStateCard>
      ) : null}

      {!generation && !generating && !error && cancelled ? (
        <ResultStateCard
          icon={<Ban size={22} />}
          title="已取消生成"
          description="這次沒有寫入歷史。你可以返回修改 brief，或直接再生成一次。"
        >
          <button type="button" onClick={onRegenerate} className={RESULT_PRIMARY_BUTTON}>
            <RefreshCw size={13} />
            再生成
          </button>
          <button type="button" onClick={onBack} className={RESULT_SECONDARY_BUTTON}>
            返回編輯
          </button>
        </ResultStateCard>
      ) : null}

      {!generation && !generating && !error && !cancelled && hydrating ? (
        <ResultStateCard
          tone="loading"
          icon={<Loader2 size={22} className="animate-spin" />}
          title="正在載入結果"
          description="正在從這個分頁的暫存取回上一次生成。"
        />
      ) : null}

      {!generation && !generating && !error && !cancelled && !hydrating ? (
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

      {generation ? (
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[240px_minmax(0,1fr)]">
          <ResultRail brief={brief} generation={generation} />
          <div className="min-w-0 space-y-4">
            <OverviewSection
              brief={brief}
              generation={generation}
              saving={saving}
              onRetrySave={onRetrySave}
            />

            {generation.missingPlatforms.length > 0 ? (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-4 py-2.5 text-[12px] leading-relaxed text-amber-900">
                本次未生成：
                {generation.missingPlatforms.map((platform) => PLATFORM_RULES[platform].label).join('、')}
                。可按「重新生成」補齊，其他平台版本不受影響。
              </p>
            ) : null}

            <div className={`${RESULT_SECTION_OFFSET} flex flex-wrap items-end justify-between gap-2 pt-1`} id="crosspost-platforms">
              <div>
                <h3 className="text-[15px] font-bold text-[#0d1a2d]">各平台版本</h3>
                <p className="mt-0.5 text-[12px] text-muted-foreground">
                  由上而下是五個平台；每版可單獨複製，Hashtag 也可逐個點擊複製。
                </p>
              </div>
              <span className="rounded-full border border-[rgba(13,26,45,0.08)] bg-white px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                {generation.variants.length} / {PLATFORM_ORDER.length} 已生成
              </span>
            </div>

            {PLATFORM_ORDER.map((platform) => {
              const variant = generation.variants.find((item) => item.platform === platform);
              return variant ? (
                <PlatformSection key={platform} platform={platform} variant={variant} />
              ) : (
                <MissingPlatformSection key={platform} platform={platform} />
              );
            })}

            <p className="pt-1 text-[11px] leading-relaxed text-muted-foreground">
              字數以 Unicode 字元計（含標點與換行），Hashtag 另計；超標只提示，不會自動裁剪。
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ResultRail({ brief, generation }: { brief: CopyBrief; generation: CrosspostGenerationState }) {
  return (
    <aside className="hidden xl:block">
      <div className="space-y-4 xl:sticky xl:top-[calc(48px+var(--app-banner-h)+84px)]">
        <nav aria-label="平台索引" className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
          <p className="px-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">平台</p>
          <div className="mt-2 space-y-0.5">
            {PLATFORM_ORDER.map((platform) => {
              const variant = generation.variants.find((item) => item.platform === platform);
              const evaluation = variant ? evaluateVariant(variant) : null;
              return (
                <button
                  key={platform}
                  type="button"
                  onClick={() => scrollToResultSection(`crosspost-${platform}`)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left transition-colors hover:bg-teal-50"
                >
                  <span className="grid h-6 w-9 shrink-0 place-items-center rounded bg-[#0d1a2d] text-[10px] font-bold text-white">
                    {PLATFORM_RULES[platform].label}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[11px] text-[#0d1a2d]/70">
                    {evaluation
                      ? `${evaluation.charCount.toLocaleString()} / ${evaluation.bodyLimit.toLocaleString()}`
                      : '未生成'}
                  </span>
                  {!evaluation ? (
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" title="未生成" />
                  ) : evaluation.overBody ? (
                    <AlertTriangle size={12} className="shrink-0 text-rose-500" />
                  ) : (
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-teal-500" />
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 text-[11px] leading-relaxed shadow-card">
          <p className="px-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Brief</p>
          <dl className="mt-2 space-y-1.5 px-2">
            <div>
              <dt className="text-muted-foreground/80">目標受眾</dt>
              <dd className="break-words font-medium text-[#0d1a2d]/80">{brief.audience || '—'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground/80">行動號召</dt>
              <dd className="break-words font-medium text-[#0d1a2d]/80">{brief.cta || '—'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground/80">品牌</dt>
              <dd className="font-medium text-[#0d1a2d]/80">{brief.brandName || '未指定'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground/80">語氣</dt>
              <dd className="font-medium text-[#0d1a2d]/80">{brief.tone || '專業可信'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground/80">語言</dt>
              <dd className="font-medium text-[#0d1a2d]/80">{languageLabel(brief.language)}</dd>
            </div>
          </dl>
        </div>
      </div>
    </aside>
  );
}

function OverviewSection({
  brief,
  generation,
  saving,
  onRetrySave,
}: {
  brief: CopyBrief;
  generation: CrosspostGenerationState;
  saving: boolean;
  onRetrySave: () => void;
}) {
  const latency = typeof generation.latencyMs === 'number' && generation.latencyMs > 0
    ? `${(generation.latencyMs / 1000).toFixed(1)} 秒`
    : null;

  return (
    <section
      id="crosspost-overview"
      className={`${RESULT_SECTION_OFFSET} overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[rgba(13,26,45,0.06)] px-5 py-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <ProviderBadge provider={generation.provider} />
            {generation.model ? (
              <span className="text-[11px] text-muted-foreground" title={generation.model}>
                {generation.model}
              </span>
            ) : null}
            {latency ? <span className="text-[11px] text-muted-foreground">· {latency}</span> : null}
            <SaveStatus generation={generation} saving={saving} onRetrySave={onRetrySave} />
          </div>
          <h3 className="mt-1.5 text-[18px] font-bold leading-snug text-[#0d1a2d]">
            {deriveSetTitle(brief.coreInfo)}
          </h3>
        </div>
      </div>

      <div className="space-y-4 px-5 py-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">核心資訊</p>
          <p className="mt-1.5 whitespace-pre-wrap break-words text-[13px] leading-[1.85] text-[#0d1a2d]">
            {brief.coreInfo}
          </p>
        </div>

        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
          <BriefItem label="目標受眾" value={brief.audience || '—'} />
          <BriefItem label="行動號召" value={brief.cta || '—'} />
          <BriefItem label="品牌" value={brief.brandName || '未指定'} />
          <BriefItem label="語氣" value={brief.tone || '專業可信'} />
          <BriefItem label="語言" value={languageLabel(brief.language)} />
          <BriefItem label="補充限制" value={brief.extraNotes || '無'} />
        </dl>

        {generation.saveError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
            <span className="min-w-0 break-words">文案已生成，但未能存入歷史：{generation.saveError}</span>
            <button
              type="button"
              onClick={onRetrySave}
              disabled={saving}
              className="shrink-0 rounded border border-amber-300 bg-white px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-60"
            >
              {saving ? '儲存中…' : '重試儲存'}
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function BriefItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-teal-700">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-[#0d1a2d]/80">{value}</dd>
    </div>
  );
}

function PlatformSection({ platform, variant }: { platform: CopyPlatform; variant: CopyVariant }) {
  const rule = PLATFORM_RULES[platform];
  const evaluation = evaluateVariant(variant);
  return (
    <section
      id={`crosspost-${platform}`}
      className={`${RESULT_SECTION_OFFSET} overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card`}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(13,26,45,0.06)] bg-[#fbfdff] px-5 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#0d1a2d] text-[10px] font-bold text-white">
            {rule.label}
          </span>
          <div className="min-w-0">
            <h3 className="text-[15px] font-bold text-[#0d1a2d]">{rule.fullName}</h3>
            <p className="text-[11px] text-muted-foreground">{platformRuleSummary(platform)}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {evaluation.overBody ? (
            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-600">
              超出上限
            </span>
          ) : null}
          <span className="text-[11px] text-muted-foreground">
            {countChars(variant.body).toLocaleString()} 字元
          </span>
          <CopyButton text={variantClipboardText(variant)} label="此版文案" />
        </div>
      </header>
      <div className="px-5 py-4">
        <PlatformVariantCard variant={variant} showHeader={false} />
      </div>
    </section>
  );
}

function MissingPlatformSection({ platform }: { platform: CopyPlatform }) {
  const rule = PLATFORM_RULES[platform];
  return (
    <section
      id={`crosspost-${platform}`}
      className={`${RESULT_SECTION_OFFSET} overflow-hidden rounded-lg border border-dashed border-border bg-white`}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-200 text-[10px] font-bold text-slate-600">
            {rule.label}
          </span>
          <div>
            <h3 className="text-[15px] font-bold text-[#0d1a2d]">{rule.fullName}</h3>
            <p className="text-[11px] text-muted-foreground">{platformRuleSummary(platform)}</p>
          </div>
        </div>
        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-700">
          本次未生成
        </span>
      </header>
      <p className="px-5 pb-4 text-[12px] leading-relaxed text-muted-foreground">
        AI 回覆缺少此平台，或格式不合格。按「重新生成」可補齊；其他平台版本不受影響。
      </p>
    </section>
  );
}
