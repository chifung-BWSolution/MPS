import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Info,
  Loader2,
  PanelRightOpen,
  RefreshCw,
  Sparkles,
  Tags,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverArrow, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { AltKeywordCandidate } from '@/lib/altTypes.ts';
import { cn } from '@/lib/utils';

/**
 * 列尾操作（第二版：統一成「✓」的圓形描邊按鈕）
 *
 * 五顆同一尺寸、同一圓形描邊、同一 hover／focus 語言：
 * 依據（滑過即可預覽關鍵詞）→ 複製 → 詳情 → 重新生成 → 批准（唯一 teal 圖示）。
 * - hover：淡綠底 + teal 邊框
 * - focus-visible：淡綠底 + teal ring（鍵盤可達）
 * - 批准維持 teal 描邊＋teal 勾，仍是唯一有色彩的動作
 */
export interface AltRowActionsProps {
  hasSuggestion: boolean;
  alt: string;
  generated: boolean;
  approved: boolean;
  failed: boolean;
  hardIssue: boolean;
  busy: boolean;
  directFillEnabled: boolean;
  /** 裝飾圖允許空 ALT 直接批准。 */
  allowEmptyApprove?: boolean;
  primaryKeyword: AltKeywordCandidate | null;
  hotKeywords: AltKeywordCandidate[];
  competitorAlts: AltKeywordCandidate[];
  onOpenDetail: () => void;
  onCopy: () => void;
  onApprove: (alt: string, options?: { openFill?: boolean }) => void;
  onUnapprove: () => void;
  onRegenerate: () => void;
  onApplyKeyword: (keyword: string) => void;
}

type ActionTone = 'neutral' | 'approve';

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]/30 focus-visible:ring-offset-1 focus-visible:ring-offset-white';

/** 與 ✓ 按鈕完全相同的外觀：28px 圓形、1px 描邊、白底、淡綠 hover／focus。 */
const CIRCLE_BASE = cn(
  'relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full border bg-white p-0',
  'transition-[background-color,border-color,color,box-shadow] duration-150',
  // 視覺 28px，可點擊區域擴到 32px（間距 4px，剛好相接不互相搶點擊）。
  'after:absolute after:-inset-[2px] after:content-[""]',
  // Button 基底帶 [&_svg]:size-4，這裡用 !important 收回到 13px，維持圓形比例。
  '[&_svg]:!size-[13px]',
  FOCUS_RING,
  'focus-visible:bg-[#f0fdfa]',
);

const CIRCLE_NEUTRAL = cn(
  'border-[#0d1a2d]/15 text-[#64748b]',
  'hover:border-[#0D9488]/45 hover:bg-[#f0fdfa] hover:text-[#0f766e]',
  'active:border-[#0D9488]/60 active:bg-[#dcf7f2]',
);

const CIRCLE_APPROVE = cn(
  'border-[#0D9488]/50 text-[#0D9488]',
  'hover:border-[#0D9488] hover:bg-[#f0fdfa] hover:text-[#0b7f76]',
  'active:border-[#0D9488] active:bg-[#dcf7f2]',
);

const CIRCLE_DISABLED = cn(
  'cursor-not-allowed border-[#0d1a2d]/[0.08] text-[#cbd5e1]',
  'hover:border-[#0d1a2d]/[0.08] hover:bg-white hover:text-[#cbd5e1] active:bg-white',
);

function IconAction({
  label,
  hint,
  onClick,
  disabled,
  tone = 'neutral',
  className,
  children,
}: {
  label: string;
  hint?: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  tone?: ActionTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={label}
          aria-disabled={disabled || undefined}
          onClick={(event) => {
            if (disabled) {
              event.preventDefault();
              return;
            }
            onClick(event);
          }}
          className={cn(
            CIRCLE_BASE,
            tone === 'approve' ? CIRCLE_APPROVE : CIRCLE_NEUTRAL,
            disabled && CIRCLE_DISABLED,
            className,
          )}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-[210px] text-center">
        <span className="text-[11px] font-medium">{label}</span>
        {hint ? (
          <span className="mt-0.5 block text-[10px] leading-snug opacity-70">{hint}</span>
        ) : null}
      </TooltipContent>
    </Tooltip>
  );
}

function SectionLabel({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <p className="mb-1.5 flex items-center justify-between gap-2">
      <span className="text-[10px] font-medium text-[#475569]">{children}</span>
      {aside ? <span className="text-[10px] text-muted-foreground/70">{aside}</span> : null}
    </p>
  );
}

export function AltRowActions({
  hasSuggestion,
  alt,
  generated,
  approved,
  failed,
  hardIssue,
  busy,
  directFillEnabled,
  allowEmptyApprove = false,
  primaryKeyword,
  hotKeywords,
  competitorAlts,
  onOpenDetail,
  onCopy,
  onApprove,
  onUnapprove,
  onRegenerate,
  onApplyKeyword,
}: AltRowActionsProps) {
  const [copied, setCopied] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  // 點擊會「釘住」面板：釘住後滑鼠離開不再收起，要再點一次／點外面／Esc 才關。
  const pinned = useRef(false);
  const copyTimer = useRef<number | undefined>(undefined);
  const hoverOpenTimer = useRef<number | undefined>(undefined);
  const hoverCloseTimer = useRef<number | undefined>(undefined);
  const openedByKeyboard = useRef(false);
  const suppressFocusOpenUntil = useRef(0);

  useEffect(
    () => () => {
      window.clearTimeout(copyTimer.current);
      window.clearTimeout(hoverOpenTimer.current);
      window.clearTimeout(hoverCloseTimer.current);
    },
    [],
  );

  // 懸浮菜單：hover 預覽、focus 開啟、click 釘住；離開延遲收起，移到面板內不會斷。
  const openEvidenceSoon = () => {
    window.clearTimeout(hoverCloseTimer.current);
    if (evidenceOpen) return;
    hoverOpenTimer.current = window.setTimeout(() => setEvidenceOpen(true), 140);
  };
  const scheduleEvidenceClose = () => {
    window.clearTimeout(hoverOpenTimer.current);
    window.clearTimeout(hoverCloseTimer.current);
    if (pinned.current) return;
    hoverCloseTimer.current = window.setTimeout(() => setEvidenceOpen(false), 220);
  };
  const keepEvidenceOpen = () => {
    window.clearTimeout(hoverOpenTimer.current);
    window.clearTimeout(hoverCloseTimer.current);
  };
  const closeEvidence = (suppressFocus = 400) => {
    if (suppressFocus > 0) suppressFocusOpenUntil.current = Date.now() + suppressFocus;
    pinned.current = false;
    setEvidenceOpen(false);
  };

  const currentAlt = alt.trim();
  const evidenceCount = (primaryKeyword ? 1 : 0) + hotKeywords.length + competitorAlts.length;
  const hasEvidence = evidenceCount > 0;

  const approveDisabled =
    busy || failed || !generated || hardIssue || (!currentAlt && !allowEmptyApprove);
  const approveHint = busy
    ? '處理中，請稍候'
    : failed
      ? '生成失敗，請先重新生成'
      : hardIssue
        ? '先修正硬性品質問題'
        : !generated
          ? '尚未生成建議 ALT'
          : directFillEnabled
            ? 'Shift+點擊＝只批准，不自動填入'
            : '未授權時會提供 OAuth 授權連結';

  const handleCopy = () => {
    onCopy();
    setCopied(true);
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), 1400);
  };

  const evidenceButton = (
    <button
      type="button"
      onMouseEnter={hasEvidence ? openEvidenceSoon : undefined}
      onMouseLeave={hasEvidence ? scheduleEvidenceClose : undefined}
      onFocus={
        hasEvidence
          ? (event) => {
              openedByKeyboard.current = event.currentTarget.matches(':focus-visible');
              if (Date.now() < suppressFocusOpenUntil.current) return;
              setEvidenceOpen(true);
            }
          : undefined
      }
      onClick={
        hasEvidence
          ? (event) => {
              // 一定要 preventDefault：Radix Trigger 見 defaultPrevented 才會跳過自己的 toggle，
              // 否則「hover 已開 → click」會被它當成使用者要關掉，面板一閃即收。
              event.preventDefault();
              keepEvidenceOpen();
              if (evidenceOpen && pinned.current) {
                // 再點一次＝取消釘住並收起。
                closeEvidence();
                return;
              }
              pinned.current = true;
              setEvidenceOpen(true);
            }
          : hasSuggestion
            ? onOpenDetail
            : undefined
      }
      aria-disabled={hasSuggestion ? undefined : true}
      tabIndex={hasSuggestion ? undefined : -1}
      aria-label={
        hasEvidence
          ? `查看 ${evidenceCount} 項 ALT 優化依據`
          : hasSuggestion
            ? '沒有外部關鍵詞依據，查看詳情'
            : '尚無 ALT 優化依據'
      }
      title={
        hasEvidence
          ? evidenceOpen
            ? '再點一次收起'
            : '滑過預覽，點擊釘住'
          : hasSuggestion
            ? '這張圖沒有外部關鍵詞依據，可查看完整詳情'
            : undefined
      }
      aria-expanded={hasEvidence ? evidenceOpen : undefined}
      className={cn(
        CIRCLE_BASE,
        hasEvidence ? CIRCLE_NEUTRAL : hasSuggestion ? CIRCLE_NEUTRAL : CIRCLE_DISABLED,
        hasEvidence && evidenceOpen && 'border-[#0D9488] bg-[#f0fdfa] text-[#0f766e]',
      )}
    >
      <Info size={13} />
    </button>
  );

  return (
    <div className="flex items-center justify-end gap-1">
      {hasEvidence ? (
        <Popover
          open={evidenceOpen}
          onOpenChange={(next) => {
            // 由 Radix 發起的關閉（點外面／Esc）：解除釘住，並短暫抑制 focus 自動開啟，避免一關就彈回。
            if (!next) closeEvidence(400);
            else setEvidenceOpen(true);
          }}
        >
          <PopoverTrigger asChild>{evidenceButton}</PopoverTrigger>
          <PopoverContent
            align="end"
            side="bottom"
            sideOffset={8}
            collisionPadding={12}
            onOpenAutoFocus={(event) => {
              // 只有鍵盤開啟才把焦點移進面板，滑鼠 hover 不要搶走輸入框焦點。
              if (!openedByKeyboard.current) event.preventDefault();
            }}
            onMouseEnter={keepEvidenceOpen}
            onMouseLeave={scheduleEvidenceClose}
            className="w-[340px] rounded-xl border-[#0d1a2d]/10 p-0 shadow-[0_18px_44px_-16px_rgba(13,26,45,0.35)]"
          >
            <PopoverArrow width={12} height={6} className="fill-white" />
            <div className="flex items-center gap-2.5 rounded-t-xl border-b border-[#0d1a2d]/[0.06] bg-gradient-to-b from-[#f8fafc] to-white px-3 py-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-[#0D9488] shadow-sm ring-1 ring-[#0d1a2d]/[0.06]">
                <Tags size={15} />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[12px] font-semibold text-[#0d1a2d]">ALT 優化依據</p>
                <p className="truncate text-[10px] text-muted-foreground">
                  同行同類圖 ALT · 商業熱搜詞
                </p>
              </div>
              <span className="ml-auto shrink-0 rounded-full bg-[#f0fdfa] px-1.5 py-0.5 text-[10px] font-medium text-[#0f766e] ring-1 ring-inset ring-[#0D9488]/20">
                {evidenceCount} 項
              </span>
            </div>

            <div className="max-h-[284px] space-y-3 overflow-y-auto px-3 py-3">
              {primaryKeyword ? (
                <section>
                  <SectionLabel>主優化詞</SectionLabel>
                  <span className="inline-flex max-w-full items-center rounded-full bg-[#0D9488] px-2 py-0.5 text-[10px] font-medium text-white shadow-sm">
                    <span className="truncate">{primaryKeyword.keyword}</span>
                  </span>
                  {primaryKeyword.reason ? (
                    <p className="mt-1.5 line-clamp-2 text-[10px] leading-relaxed text-muted-foreground">
                      {primaryKeyword.reason}
                    </p>
                  ) : null}
                </section>
              ) : null}

              {hotKeywords.length > 0 ? (
                <section>
                  <SectionLabel aside="點擊融入">同類圖熱搜詞</SectionLabel>
                  <div className="flex flex-wrap gap-1">
                    {hotKeywords.map((candidate) => {
                      const used = (alt || '').includes(candidate.keyword);
                      return (
                        <button
                          key={candidate.id}
                          type="button"
                          title={candidate.reason || candidate.keyword}
                          disabled={busy || used}
                          onClick={() => onApplyKeyword(candidate.keyword)}
                          className={cn(
                            'max-w-full truncate rounded-full border px-2 py-0.5 text-[10px] transition-[background-color,border-color,color,box-shadow] duration-150',
                            FOCUS_RING,
                            'focus-visible:bg-[#f0fdfa]',
                            used
                              ? 'cursor-default border-teal-200 bg-[#f0fdfa] text-teal-800'
                              : 'border-[#0d1a2d]/10 bg-white text-[#0d1a2d] hover:border-[#0D9488]/45 hover:bg-[#f0fdfa] hover:text-[#0f766e] hover:shadow-sm active:bg-[#dcf7f2]',
                            busy && !used ? 'cursor-not-allowed opacity-50' : undefined,
                          )}
                        >
                          {used ? '✓ ' : ''}
                          {candidate.keyword}
                        </button>
                      );
                    })}
                  </div>
                  {busy ? (
                    <p className="mt-1.5 text-[10px] text-muted-foreground">生成中，暫不可融入</p>
                  ) : null}
                </section>
              ) : null}

              {competitorAlts.length > 0 ? (
                <section>
                  <SectionLabel aside={`${competitorAlts.length} 條`}>同行 ALT 參考</SectionLabel>
                  <ul className="space-y-1">
                    {competitorAlts.slice(0, 3).map((candidate) => (
                      <li
                        key={candidate.id}
                        title={candidate.reason || candidate.keyword}
                        className="rounded-md border border-[#0d1a2d]/[0.05] bg-[#f8fafc] px-2 py-1 text-[10px] leading-relaxed text-[#475569]"
                      >
                        <span className="line-clamp-2">{candidate.keyword}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>

            <div className="rounded-b-xl border-t border-[#0d1a2d]/[0.06] bg-[#fafbfc] px-2 py-1.5">
              <button
                type="button"
                onClick={() => {
                  // 收起面板，同時抑制「焦點回到觸發鈕」造成的自動重開（否則抽屜一開、面板又彈出來）。
                  closeEvidence(600);
                  onOpenDetail();
                }}
                className={cn(
                  'group flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[11px] font-medium text-[#0f766e] transition-colors duration-150 hover:bg-white hover:text-[#0b5f59] hover:shadow-sm',
                  FOCUS_RING,
                  'focus-visible:bg-[#f0fdfa]',
                )}
              >
                查看完整證據與詳情
                <ArrowRight
                  size={12}
                  className="transition-transform duration-150 group-hover:translate-x-0.5"
                />
              </button>
            </div>
          </PopoverContent>
        </Popover>
      ) : (
        evidenceButton
      )}

      <IconAction
        label={copied ? '已複製' : '複製 ALT'}
        hint={currentAlt ? undefined : '目前沒有可複製的 ALT'}
        onClick={handleCopy}
        disabled={!currentAlt}
        className={copied ? 'border-[#0D9488] bg-[#f0fdfa] text-[#0D9488]' : undefined}
      >
        {copied ? <Check size={13} /> : <Copy size={13} />}
      </IconAction>

      <IconAction label="詳情" hint="圖片、證據與同行 ALT 參考" onClick={onOpenDetail}>
        <PanelRightOpen size={13} />
      </IconAction>

      <IconAction
        label={generated ? '重新生成' : '生成 ALT'}
        hint={generated ? '會用新結果覆蓋目前草稿' : undefined}
        onClick={onRegenerate}
        disabled={busy || !hasSuggestion}
      >
        {busy ? (
          <Loader2 size={13} className="animate-spin" />
        ) : generated ? (
          <RefreshCw size={13} />
        ) : (
          <Sparkles size={13} />
        )}
      </IconAction>

      {approved ? (
        <IconAction label="解除批准" onClick={onUnapprove} disabled={busy}>
          <Undo2 size={13} />
        </IconAction>
      ) : (
        <IconAction
          label="批准"
          hint={approveDisabled ? approveHint : '批准並交給 GrokBot 填入'}
          onClick={(event) => onApprove(currentAlt, { openFill: !event.shiftKey })}
          disabled={approveDisabled}
          tone="approve"
        >
          <Check size={13} />
        </IconAction>
      )}
    </div>
  );
}
