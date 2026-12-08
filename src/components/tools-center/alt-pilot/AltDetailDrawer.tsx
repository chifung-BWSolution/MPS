import { useEffect, useState } from 'react';
import { CheckCircle2, Copy, ImageOff, RefreshCw, RotateCcw, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { splitGrokbotKeywordRoles } from '@/lib/altPrompt.ts';
import type { AltImageCandidate, AltRow } from '@/lib/altTypes.ts';
import {
  ALT_GROKBOT_KEYWORD_SOURCE,
  ALT_MAPPING_STATUS_LABELS,
  ALT_SYNC_STATUS_LABELS,
} from '@/lib/altTypes.ts';
import { cn } from '@/lib/utils';
import { AltIssueHint, AltLocationBadge, AltRiskBadge, AltStatusPill } from './AltBadges';
import { displayAlt, formatDateTime, formatPercent, hasGeneratedAlt } from './AltPilotUtils';

function mappingLabel(status: string): string {
  const key = status as keyof typeof ALT_MAPPING_STATUS_LABELS;
  return ALT_MAPPING_STATUS_LABELS[key] || status || '未映射';
}

function syncLabel(status: string | undefined | null): string {
  if (!status || status === 'unsynced') return '未同步';
  if (status === 'synced') return '已同步';
  if (status === 'conflict') return '內容衝突';
  if (status === 'unsupported') return '不支援自動寫入';
  if (status === 'failed') return '同步失敗';
  if (status === 'pending') return '待同步';
  const key = status as keyof typeof ALT_SYNC_STATUS_LABELS;
  return ALT_SYNC_STATUS_LABELS[key] || status;
}

export interface AltDetailDrawerProps {
  row: AltRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCopy: (text: string) => void;
  onApprove: (id: string, alt: string, options?: { openFill?: boolean }) => void;
  onReject: (id: string) => void;
  onUnapprove: (id: string) => void;
  onRegenerate: (id: string) => void;
  onGenerateOne: (image: AltImageCandidate) => void;
  onSaveAlt: (id: string, alt: string) => void;
  busy: boolean;
  /** 由外殼依平台提供，例如「批准並開啟 Shopify」。 */
  approveLabel?: string;
  directFillEnabled?: boolean;
}

export function AltDetailDrawer({
  row,
  open,
  onOpenChange,
  onCopy,
  onApprove,
  onReject,
  onUnapprove,
  onRegenerate,
  onGenerateOne,
  onSaveAlt,
  busy,
  approveLabel = '填入',
  directFillEnabled = false,
}: AltDetailDrawerProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const suggestion = row?.suggestion || null;

  useEffect(() => {
    setImageFailed(false);
  }, [row?.image.url]);

  const approved = suggestion?.status === 'approved';
  const generated = hasGeneratedAlt(suggestion);
  const savedAlt = displayAlt(suggestion);
  const draftAlt = suggestion?.suggested_alt || '';
  const pageEvidence = suggestion?.page_evidence ?? null;
  const candidateKeywords = suggestion?.keyword_candidates ?? [];
  const keywordRoles = splitGrokbotKeywordRoles(candidateKeywords);
  const externalSeoKeywords = keywordRoles.hotKeywords;
  const competitorAlts = keywordRoles.competitorAlts;
  const primaryKeyword = keywordRoles.primary;
  const internalKeywords = candidateKeywords.filter(
    (item) => item.source !== ALT_GROKBOT_KEYWORD_SOURCE,
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-[620px]">
        <SheetHeader className="shrink-0 space-y-1 border-b border-border px-6 py-4 pr-12 text-left">
          <SheetTitle className="text-[16px]">ALT 詳情</SheetTitle>
          <SheetDescription className="text-[12px]">
            {row?.image.filename || '圖片'} · {row ? formatDateTime(suggestion?.created_at) : '—'}
          </SheetDescription>
        </SheetHeader>

        {!row ? (
          <div className="flex flex-1 items-center justify-center text-[13px] text-muted-foreground">
            尚未選擇圖片。
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
              <div className="overflow-hidden rounded-lg border border-border bg-[#f5f8fc]">
                {imageFailed ? (
                  <div className="flex h-[220px] items-center justify-center text-muted-foreground">
                    <ImageOff size={28} />
                  </div>
                ) : (
                  <img
                    src={row.image.url}
                    alt=""
                    className="max-h-[300px] w-full object-contain"
                    referrerPolicy="no-referrer"
                    onError={() => setImageFailed(true)}
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <AltStatusPill status={generated ? suggestion?.status || 'empty' : 'empty'} />
                {generated && suggestion && suggestion.status !== 'failed' ? (
                  <AltRiskBadge risk={suggestion.risk} />
                ) : null}
                <AltLocationBadge location={row.image.location} />
                {generated && suggestion ? (
                  <span className="rounded-full border border-border bg-white px-2 py-0.5 text-[10px] text-muted-foreground">
                    置信度 {formatPercent(suggestion.confidence)} · {suggestion.provider || '—'}
                  </span>
                ) : null}
                {suggestion?.issues.length ? <AltIssueHint issues={suggestion.issues} /> : null}
              </div>

              <section className="space-y-2">
                <h3 className="text-[12px] font-semibold text-[#0d1a2d]">現有 ALT</h3>
                <p className="rounded-md border border-border bg-[#f8fafc] p-3 text-[12px] leading-relaxed text-muted-foreground">
                  {row.image.currentAlt || '（空白）'}
                </p>
              </section>

              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-[12px] font-semibold text-[#0d1a2d]">建議 ALT</h3>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1 px-2 text-[11px]"
                    disabled={!(approved ? savedAlt : draftAlt)}
                    onClick={() => onCopy(approved ? savedAlt : draftAlt)}
                  >
                    <Copy size={11} />
                    複製
                  </Button>
                </div>
                <p className="rounded-md border border-teal-200 bg-[#f0fdfa] p-3 text-[13px] leading-relaxed text-[#0d1a2d]">
                  {approved
                    ? savedAlt || '（裝飾圖，alt=""）'
                    : draftAlt ||
                      (suggestion?.decorative
                        ? '（裝飾圖，建議 alt=""）'
                        : generated
                          ? '可在此修改 ALT'
                          : '尚未生成；可按下方「生成」。')}
                </p>
                <p className={cn('text-[10px]', Array.from(draftAlt).length > 125 ? 'text-rose-600' : 'text-muted-foreground')}>
                  {Array.from(draftAlt).length}/125 字元 · 目標 20–60 字（中文）
                </p>
              </section>

              {suggestion?.alternatives?.length ? (
                <section className="space-y-2">
                  <h3 className="text-[12px] font-semibold text-[#0d1a2d]">備選（點擊套用）</h3>
                  <div className="space-y-1.5">
                    {suggestion.alternatives.map((alternative) => (
                      <button
                        key={alternative}
                        type="button"
                        onClick={() => onSaveAlt(suggestion.id, alternative)}
                        className="w-full rounded-md border border-border bg-white p-2.5 text-left text-[12px] leading-relaxed text-[#0d1a2d] transition-colors hover:border-teal-300 hover:bg-[#f0fdfa]"
                      >
                        {alternative}
                      </button>
                    ))}
                  </div>
                </section>
              ) : null}

              {suggestion?.rationale ? (
                <section className="space-y-2">
                  <h3 className="text-[12px] font-semibold text-[#0d1a2d]">為什麼這樣寫</h3>
                  <p className="rounded-md border border-border bg-[#f8fafc] p-3 text-[12px] leading-relaxed text-muted-foreground">
                    {suggestion.rationale}
                  </p>
                </section>
              ) : null}

              <section className="space-y-2">
                <h3 className="text-[12px] font-semibold text-[#0d1a2d]">
                  局部上下文（前 {row.image.contextBeforeChars} 字 · 後 {row.image.contextAfterChars} 字）
                </h3>
                {row.image.localContextLimited ? (
                  <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                    局部上下文不足：這張圖前後沒有可讀文字，建議保守描述或人工確認。
                  </p>
                ) : null}
                <div className="space-y-1.5">
                  <div className="rounded-md border border-border bg-[#f8fafc] p-3">
                    <p className="mb-1 text-[10px] font-medium text-muted-foreground">前文（最多 200 字）</p>
                    <p className="text-[12px] leading-relaxed text-[#0d1a2d]">
                      {row.image.contextBefore || '（沒有前文）'}
                    </p>
                  </div>
                  <div className="rounded-md border border-border bg-[#f8fafc] p-3">
                    <p className="mb-1 text-[10px] font-medium text-muted-foreground">後文（最多 200 字）</p>
                    <p className="text-[12px] leading-relaxed text-[#0d1a2d]">
                      {row.image.contextAfter || '（沒有後文）'}
                    </p>
                  </div>
                </div>
              </section>

              {row.image.localEvidence.length > 0 ? (
                <section className="space-y-2">
                  <h3 className="text-[12px] font-semibold text-[#0d1a2d]">局部證據</h3>
                  <ul className="space-y-1.5">
                    {row.image.localEvidence.map((evidence) => {
                      const used = suggestion?.used_local_evidence_ids.includes(evidence.id);
                      return (
                        <li
                          key={evidence.id}
                          className={cn(
                            'rounded-md border px-3 py-2 text-[11px] leading-relaxed',
                            used
                              ? 'border-teal-200 bg-[#f0fdfa] text-[#0d1a2d]'
                              : 'border-border bg-[#f8fafc] text-muted-foreground',
                          )}
                        >
                          <span className="mr-1 rounded bg-white px-1 font-mono text-[10px] text-muted-foreground">
                            {evidence.id}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            {evidence.kind} · {evidence.chars} 字
                          </span>
                          <p className="mt-0.5">{evidence.text}</p>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="text-[10px] text-muted-foreground">
                    綠色代表模型宣稱使用；實際採用與否仍以 ALT 內容與品質規則為準。
                  </p>
                </section>
              ) : null}

              {pageEvidence ? (
                <section className="space-y-2">
                  <h3 className="text-[12px] font-semibold text-[#0d1a2d]">全頁證據</h3>
                  <div className="space-y-1.5 rounded-md border border-border bg-[#f8fafc] p-3 text-[11px] leading-relaxed text-muted-foreground">
                    <p>
                      <span className="text-[#0d1a2d]">ID：</span>
                      <span className="font-mono text-[10px]">{pageEvidence.id}</span>
                    </p>
                    <p>
                      <span className="text-[#0d1a2d]">意圖／受眾：</span>
                      {pageEvidence.intent} · {pageEvidence.audience}
                    </p>
                    <p>
                      <span className="text-[#0d1a2d]">主題：</span>
                      {pageEvidence.topics.join('、') || '（無）'}
                    </p>
                    {pageEvidence.entities.length > 0 ? (
                      <p>
                        <span className="text-[#0d1a2d]">實體：</span>
                        {pageEvidence.entities.join('、')}
                      </p>
                    ) : null}
                    {pageEvidence.sectionSummaries.length > 0 ? (
                      <p>
                        <span className="text-[#0d1a2d]">章節：</span>
                        {pageEvidence.sectionSummaries
                          .map((section) => `${section.heading}${section.summary ? `（${section.summary}）` : ''}`)
                          .join('；')}
                      </p>
                    ) : null}
                  </div>
                </section>
              ) : null}

              {competitorAlts.length > 0 ? (
                <section className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[12px] font-semibold text-[#0d1a2d]">
                      同類圖片 · 同行網站 ALT 參考
                    </h3>
                    <span className="rounded-full border border-border bg-[#f8fafc] px-2 py-0.5 text-[10px] text-muted-foreground">
                      {competitorAlts.length} 條
                    </span>
                  </div>
                  <ul className="space-y-1.5">
                    {competitorAlts.map((candidate) => (
                      <li
                        key={candidate.id}
                        className="rounded-md border border-border bg-[#f8fafc] px-3 py-2 text-[12px] leading-relaxed text-[#0d1a2d]"
                      >
                        {candidate.keyword}
                      </li>
                    ))}
                  </ul>
                  <p className="text-[10px] text-muted-foreground">
                    這些是同類圖片在公開頁面上的真實 alt 或圖片標題，用來對照我們的建議是否寫成可搜尋的商業方案。
                  </p>
                </section>
              ) : null}

              {primaryKeyword || externalSeoKeywords.length > 0 ? (
                <section className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[12px] font-semibold text-[#0d1a2d]">
                      核心優化詞與同類圖熱搜
                    </h3>
                    <span className="rounded-full border border-teal-200 bg-[#f0fdfa] px-2 py-0.5 text-[10px] font-medium text-teal-800">
                      共 {externalSeoKeywords.length} 個同類圖熱搜詞
                    </span>
                  </div>
                  {primaryKeyword ? (
                    <p className="text-[12px] text-[#0d1a2d]">
                      <span className="mr-1 text-[10px] text-muted-foreground">🎯 主優化詞</span>
                      <span className="rounded-full bg-teal-700 px-2 py-0.5 text-[11px] font-medium text-white">
                        {primaryKeyword.keyword}
                      </span>
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-1.5">
                    {externalSeoKeywords.map((candidate) => {
                      const used =
                        suggestion?.used_keyword_candidate_ids.includes(candidate.id) ||
                        draftAlt.toLowerCase().includes(candidate.keyword.toLowerCase());
                      return (
                        <button
                          key={candidate.id}
                          type="button"
                          disabled={!suggestion || busy}
                          onClick={() => {
                            if (!suggestion) return;
                            if (draftAlt.includes(candidate.keyword)) {
                              onCopy(candidate.keyword);
                              return;
                            }
                            const blended = draftAlt
                              ? `${candidate.keyword}・${draftAlt}`.slice(0, 120)
                              : candidate.keyword;
                            onSaveAlt(suggestion.id, blended);
                          }}
                          title={
                            draftAlt.includes(candidate.keyword)
                              ? '建議 ALT 已包含此詞（點擊複製關鍵詞）'
                              : `${candidate.reason}（點擊加入建議 ALT）`
                          }
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] transition-colors',
                            used
                              ? 'border-teal-300 bg-[#f0fdfa] font-medium text-teal-900'
                              : 'border-border bg-white text-[#0d1a2d] hover:border-teal-300 hover:bg-[#f0fdfa]',
                          )}
                        >
                          <span>{candidate.keyword}</span>
                          {used ? <span className="text-[9px] text-teal-700">✓ 已採用</span> : null}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    綠底代表建議 ALT 已融入該外部熱搜詞；點擊未採用的標籤可快速前置套用（或點擊已採用標籤複製）。
                  </p>
                </section>
              ) : null}

              {internalKeywords.length > 0 ? (
                <section className="space-y-2">
                  <h3 className="text-[12px] font-semibold text-[#0d1a2d]">站內關鍵詞候選與來源</h3>
                  <ul className="space-y-1.5">
                    {internalKeywords.map((candidate) => {
                      const used = suggestion?.used_keyword_candidate_ids.includes(candidate.id);
                      return (
                        <li
                          key={candidate.id}
                          className={cn(
                            'rounded-md border px-3 py-2 text-[11px] leading-relaxed',
                            used
                              ? 'border-teal-200 bg-[#f0fdfa] text-[#0d1a2d]'
                              : 'border-border bg-[#f8fafc] text-muted-foreground',
                          )}
                        >
                          <p className="font-medium text-[#0d1a2d]">{candidate.keyword}</p>
                          <p className="text-[10px] text-muted-foreground">
                            {candidate.match} · {candidate.level} · source={candidate.source}
                            {candidate.search_volume == null ? '' : ` · search_volume=${candidate.search_volume}`}
                            {candidate.impressions == null ? '' : ` · GSC impressions=${candidate.impressions}`}
                          </p>
                          <p className="mt-0.5 text-[10px]">{candidate.reason}</p>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="text-[10px] text-muted-foreground">
                    GSC 數字如實標為 impressions，不當成搜尋量；候選可以完全不用。
                  </p>
                </section>
              ) : null}

              {suggestion?.uncertainties.length ? (
                <section className="space-y-2">
                  <h3 className="text-[12px] font-semibold text-[#0d1a2d]">模型標示的不確定處</h3>
                  <ul className="list-disc space-y-1 pl-5 text-[11px] leading-relaxed text-amber-800">
                    {suggestion.uncertainties.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {suggestion?.issues?.length ? (
                <section className="space-y-2">
                  <h3 className="text-[12px] font-semibold text-[#0d1a2d]">品質提示</h3>
                  <ul className="space-y-1.5">
                    {suggestion.issues.map((issue, index) => (
                      <li
                        key={`${issue.id}-${index}`}
                        className={cn(
                          'rounded-md border px-3 py-2 text-[11px] leading-relaxed',
                          issue.severity === 'hard'
                            ? 'border-rose-200 bg-rose-50 text-rose-700'
                            : 'border-amber-200 bg-amber-50 text-amber-700',
                        )}
                      >
                        {issue.message}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              <section className="space-y-2">
                <h3 className="text-[12px] font-semibold text-[#0d1a2d]">頁面上下文</h3>
                <div className="space-y-1.5 rounded-md border border-border bg-[#f8fafc] p-3 text-[11px] leading-relaxed text-muted-foreground">
                  <p>
                    <span className="text-[#0d1a2d]">圖片 URL：</span>
                    <span className="break-all">{row.image.url}</span>
                  </p>
                  {row.image.nearbyHeading ? (
                    <p>
                      <span className="text-[#0d1a2d]">最近標題：</span>
                      {row.image.nearbyHeading}
                    </p>
                  ) : null}
                  {row.image.nearbyCaption ? (
                    <p>
                      <span className="text-[#0d1a2d]">圖片 caption：</span>
                      {row.image.nearbyCaption}
                    </p>
                  ) : null}
                  {row.image.nearbyParagraph ? (
                    <p>
                      <span className="text-[#0d1a2d]">前一段文字：</span>
                      {row.image.nearbyParagraph}
                    </p>
                  ) : null}
                  {suggestion?.keyword ? (
                    <p>
                      <span className="text-[#0d1a2d]">本次關鍵字：</span>
                      {suggestion.keyword}
                    </p>
                  ) : null}
                  <p>
                    <span className="text-[#0d1a2d]">圖片實例：</span>
                    第 {row.image.occurrenceIndex + 1} 個 ·{' '}
                    <span className="font-mono text-[10px]">{row.image.imageKey || '（舊資料）'}</span>
                  </p>
                  {row.image.domPath ? (
                    <p>
                      <span className="text-[#0d1a2d]">DOM 路徑：</span>
                      <span className="break-all font-mono text-[10px]">{row.image.domPath}</span>
                    </p>
                  ) : null}
                  {row.image.decorative ? (
                    <p>
                      <span className="text-[#0d1a2d]">裝飾圖原因：</span>
                      {row.image.decorativeReason || '由模型判定，請確認畫面沒有資訊價值'}
                    </p>
                  ) : null}
                </div>
              </section>

              <section className="space-y-2">
                <h3 className="text-[12px] font-semibold text-[#0d1a2d]">平台映射與同步</h3>
                <div className="space-y-1.5 rounded-md border border-border bg-[#f8fafc] p-3 text-[11px] leading-relaxed text-muted-foreground">
                  <p>
                    <span className="text-[#0d1a2d]">映射狀態：</span>
                    {mappingLabel(row.image.platformMappingStatus)}
                  </p>
                  {suggestion?.mapping_method ? (
                    <p>
                      <span className="text-[#0d1a2d]">映射方式：</span>
                      {suggestion.mapping_method}
                    </p>
                  ) : null}
                  {suggestion?.external_object_id ? (
                    <p>
                      <span className="text-[#0d1a2d]">外部物件：</span>
                      <span className="break-all font-mono text-[10px]">{suggestion.external_object_id}</span>
                    </p>
                  ) : null}
                  <p>
                    <span className="text-[#0d1a2d]">同步狀態：</span>
                    {syncLabel(suggestion?.sync_status)}
                  </p>
                  <p className="text-[10px]">
                    自動寫入前一定要先在下方 Preflight 檢查目標物件、現有 ALT 與衝突；映射不明或衝突時只會提供
                    CSV／手動指引。
                  </p>
                </div>
              </section>
            </div>

            <div className="shrink-0 border-t border-border bg-white px-6 py-3">
              <div className="flex flex-wrap items-center justify-end gap-2">
                {suggestion && generated ? (
                  <>
                    {suggestion.status === 'approved' ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="gap-1.5 bg-white"
                        onClick={() => onUnapprove(suggestion.id)}
                        disabled={busy}
                      >
                        <RotateCcw size={13} />
                        解除批准
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        className={`gap-1.5 ${
                          directFillEnabled
                            ? 'bg-[#0D9488] text-white hover:bg-[#0b8076]'
                            : 'border border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-100'
                        }`}
                        onClick={(event) => onApprove(suggestion.id, draftAlt || savedAlt, { openFill: !event.shiftKey })}
                        disabled={
                          busy ||
                          suggestion.status === 'failed' ||
                          (!draftAlt && !savedAlt && !suggestion.decorative) ||
                          suggestion.issues.some((issue) => issue.severity === 'hard')
                        }
                        title={
                          suggestion.issues.some((issue) => issue.severity === 'hard')
                            ? '有硬性品質問題，修正後才可批准'
                            : '批准後會複製 ALT 並開新分頁；不會自動寫入平台。Shift+click 只批准'
                        }
                      >
                        <CheckCircle2 size={13} />
                        {approveLabel}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-1.5 bg-white"
                      onClick={() => onRegenerate(suggestion.id)}
                      disabled={busy}
                    >
                      <RefreshCw size={13} className={busy ? 'animate-spin' : ''} />
                      重新生成
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    className="gap-1.5 bg-[#0D9488] text-white hover:bg-[#0b8076]"
                    onClick={() => onGenerateOne(row.image)}
                    disabled={busy}
                  >
                    <Sparkles size={13} />
                    生成
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
