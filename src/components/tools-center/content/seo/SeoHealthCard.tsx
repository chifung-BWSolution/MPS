/**
 * 白話「發佈前體檢卡」（設計書 §四 模組 2-2、執行清單 UX-07）
 *
 * 取代原本右欄 15 條紅綠清單：
 *   - 全部硬檢查通過 → 只給一張精簡綠卡（字數＋簡化評級）＋ 折疊的完整檢查；
 *   - 有硬檢查未過 → 只列沒過的項目，用白話說明，並提供「一鍵補齊 / 去修改」。
 *
 * 規則本身永遠來自 `evaluateSeoQa()`（本檔不重新實作任何檢查）。
 */

import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ContentQaCheck, ContentQaReport } from '@/lib/contentTypes.ts';
import { Button } from '@/components/ui/button';
import { SeoQaPanel } from './SeoQaPanel';
import type { ArticleEditableField } from './ArticleEditor';

export type SeoAutoFixKind = 'slug' | 'canonical' | 'meta';

const CHECK_FIELD: Record<string, ArticleEditableField> = {
  title_present: 'title',
  title_length: 'title',
  meta_present: 'meta_description',
  meta_length: 'meta_description',
  slug_valid: 'slug',
  slug_unique: 'slug',
  canonical_present: 'canonical',
  word_count_min: 'body_md',
  banned_words: 'body_md',
};

/** 硬檢查 id → 白話說明（一線運營看得懂，且說清楚「怎麼修」） */
function plainReason(check: ContentQaCheck, report: ContentQaReport): string {
  switch (check.id) {
    case 'title_present':
      return '還沒有填主標題。';
    case 'title_length':
      return `主標題要 10–70 個字，目前 ${check.detail.replace(/\D+/g, '') || '—'} 個字。`;
    case 'meta_present':
      return '還沒有填「搜尋結果摘要」，Google 會抓不到這篇的重點。';
    case 'meta_length':
      return `搜尋結果摘要要 50–160 個字，目前 ${check.detail.replace(/\D+/g, '') || '—'} 個字。`;
    case 'slug_valid':
      return '文章網址尾段格式不對：只能用英文小寫與連字號，最多 8 個詞。';
    case 'slug_unique':
      return '文章網址尾段和站內其他文章重複了，會蓋掉舊文章。';
    case 'canonical_present':
      return '還沒有設定「標準網址」，搜尋引擎會不知道哪一個網址才是正本。';
    case 'word_count_min':
      return `正文只有 ${report.wordCount} 字，還不到站點要求的 ${check.detail.replace(/\D+/g, '') || '—'} 字。`;
    case 'banned_words':
      return `文中出現站點不想用的詞：${check.detail.replace(/^命中：/, '')}。`;
    default:
      return check.detail;
  }
}

function autoFixFor(checkId: string): SeoAutoFixKind | null {
  if (checkId === 'slug_valid' || checkId === 'slug_unique') return 'slug';
  if (checkId === 'canonical_present') return 'canonical';
  if (checkId === 'meta_present' || checkId === 'meta_length') return 'meta';
  return null;
}

const AUTOFIX_LABEL: Record<SeoAutoFixKind, string> = {
  slug: '一鍵自動產生網址',
  canonical: '一鍵補齊標準網址',
  meta: '一鍵由內文產生摘要',
};

function qualityLabel(score: number): { label: string; tone: string } {
  if (score >= 85) return { label: '品質優良', tone: 'text-emerald-700' };
  if (score >= 60) return { label: '品質不錯', tone: 'text-teal-700' };
  if (score >= 40) return { label: '還可以更好', tone: 'text-amber-700' };
  return { label: '建議再潤飾', tone: 'text-rose-700' };
}

export interface SeoHealthCardProps {
  report: ContentQaReport;
  wordCountMin?: number;
  wordCountMax?: number;
  canEdit?: boolean;
  /** 點「去修改」跳到對應欄位 */
  onFocusField?: (field: ArticleEditableField) => void;
  /** 一鍵補齊（由工作室實際套用 patch，補完仍要 evaluateSeoQa 重驗） */
  onAutoFix?: (kind: SeoAutoFixKind) => void;
  /** 從紅卡點進來時，順便展開左欄「摘要與搜尋設定」 */
  onRevealAdvanced?: () => void;
  className?: string;
}

export function SeoHealthCard({
  report,
  wordCountMin,
  wordCountMax,
  canEdit = true,
  onFocusField,
  onAutoFix,
  onRevealAdvanced,
  className,
}: SeoHealthCardProps) {
  const [showFull, setShowFull] = useState(false);

  const failing = report.hard.filter((check) => !check.passed);
  const quality = qualityLabel(report.softScore);
  const rangeLabel =
    typeof wordCountMin === 'number' && typeof wordCountMax === 'number'
      ? `${wordCountMin}–${wordCountMax}`
      : null;

  if (failing.length === 0) {
    return (
      <div className={cn('rounded-lg border border-emerald-200 bg-emerald-50/60 p-3', className)}>
        <div className="flex items-start gap-2">
          <CheckCircle2 size={16} className="mt-[1px] shrink-0 text-emerald-600" />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-bold text-emerald-900">內容與網站格式已就緒</p>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-emerald-800">
              <span className="tabular-nums">
                字數 <strong className="font-semibold">{report.wordCount}</strong>
                {rangeLabel ? `（目標 ${rangeLabel}）` : ''}
              </span>
              <span className={cn('font-semibold', quality.tone)}>{quality.label}</span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-emerald-700/80">
              可以直接「通過並安排發佈」；系統會先自動存草稿再排期。
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowFull((current) => !current)}
          className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800/80 hover:text-emerald-900 hover:underline"
        >
          {showFull ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          查看完整檢查
        </button>
        {showFull && (
          <div className="mt-1.5 rounded-md border border-emerald-200/70 bg-white">
            <SeoQaPanel
              embedded
              report={report}
              wordCountMin={wordCountMin}
              wordCountMax={wordCountMax}
              onFocusField={onFocusField}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={cn('rounded-lg border border-rose-200 bg-rose-50/50 p-3', className)}>
      <div className="flex items-start gap-2">
        <ShieldAlert size={16} className="mt-[1px] shrink-0 text-rose-600" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-bold text-rose-900">
            發佈前還有 {failing.length} 處小問題需要修好
          </p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-rose-700/90">
            修好之後「通過並安排發佈」才會亮燈；這些都是網站發佈的必要條件。
          </p>
        </div>
      </div>

      <ul className="mt-2 space-y-1.5">
        {failing.map((check) => {
          const fix = autoFixFor(check.id);
          const field = CHECK_FIELD[check.id];
          return (
            <li
              key={check.id}
              className="rounded-md border border-rose-200/80 bg-white px-2.5 py-2"
            >
              <div className="flex items-start gap-1.5">
                <AlertTriangle size={12} className="mt-[2px] shrink-0 text-rose-500" />
                <p className="min-w-0 flex-1 text-[11.5px] leading-relaxed text-rose-800">
                  {plainReason(check, report)}
                </p>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-[18px]">
                {fix && canEdit && onAutoFix && (
                  <Button
                    type="button"
                    size="sm"
                    className="h-6 gap-1 bg-teal-600 px-2 text-[10.5px] hover:bg-teal-700"
                    onClick={() => onAutoFix(fix)}
                  >
                    <Wand2 size={10} />
                    {AUTOFIX_LABEL[fix]}
                  </Button>
                )}
                {field && canEdit && onFocusField && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 gap-1 bg-white px-2 text-[10.5px]"
                    onClick={() => {
                      onRevealAdvanced?.();
                      onFocusField(field);
                    }}
                  >
                    <Sparkles size={10} />
                    去修改
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-rose-800/80">
        <span className="inline-flex items-center gap-1 tabular-nums">
          <ShieldCheck size={11} />
          字數 {report.wordCount}
          {rangeLabel ? `（目標 ${rangeLabel}）` : ''} · {quality.label}
        </span>
        <button
          type="button"
          onClick={() => setShowFull((current) => !current)}
          className="inline-flex items-center gap-1 font-semibold hover:underline"
        >
          {showFull ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          看完整檢查
        </button>
      </div>
      {showFull && (
        <div className="mt-1.5 rounded-md border border-rose-200/70 bg-white">
          <SeoQaPanel
            embedded
            report={report}
            wordCountMin={wordCountMin}
            wordCountMax={wordCountMax}
            onFocusField={onFocusField}
          />
        </div>
      )}
    </div>
  );
}

/** 由內文純文字截出合規的搜尋摘要（50–160 字元） */
export function buildMetaDescriptionFromText(...sources: (string | null | undefined)[]): string {
  const cleaned = sources
    .map((value) => String(value ?? '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ');
  const plain = cleaned
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return '';
  if (plain.length < 50) return plain;
  // 盡量在句號處斷句，避免切在半個詞中間
  const window = plain.slice(0, 160);
  const lastStop = Math.max(
    window.lastIndexOf('。'),
    window.lastIndexOf('！'),
    window.lastIndexOf('？'),
    window.lastIndexOf('. '),
  );
  if (lastStop >= 49) return window.slice(0, lastStop + 1).trim();
  return window.slice(0, 158).trim();
}
