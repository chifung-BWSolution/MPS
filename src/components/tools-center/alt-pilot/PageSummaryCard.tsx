import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Globe2,
  Link2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type {
  AltKeywordOption,
  AltPageContext,
  AltRunRow,
  AltVerifyResult,
} from '@/lib/altTypes.ts';

export interface AltCoverageInfo {
  covered: number;
  total: number;
  hasMore: boolean;
}

export interface PageSummaryCardProps {
  page: AltPageContext;
  run: AltRunRow | null;
  keywords: AltKeywordOption[];
  keyword: string;
  onKeywordChange: (keyword: string) => void;
  onReanalyze: () => void;
  reanalyzing: boolean;
  onVerify: () => void;
  verifying: boolean;
  verifyResult: AltVerifyResult | null;
  /** v2：這一頁的圖片實例覆蓋情況（不再在第 40 張靜默截斷）。 */
  coverage?: AltCoverageInfo | null;
  onLoadMore?: () => void;
  loadingMore?: boolean;
  /**
   * null：還在向後端確認。
   * true：雲端 GrokBot 或本機 Login Chrome 在線。
   * false：兩邊都沒有，視為未登入。
   */
  grokbotLoggedIn?: boolean | null;
}

export function PageSummaryCard({
  page,
  run,
  keywords,
  keyword,
  onKeywordChange,
  onReanalyze,
  reanalyzing,
  onVerify,
  verifying,
  verifyResult,
  coverage,
  onLoadMore,
  loadingMore,
  grokbotLoggedIn = false,
}: PageSummaryCardProps) {
  const keywordValues = new Set(keywords.map((option) => option.keyword));
  const hasCurrentKeyword = keyword && !keywordValues.has(keyword);
  const renderMode = page.renderMode || run?.render_mode;

  return (
    <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-4 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-[#f0fdfa] text-[#0D9488]">
            <Globe2 size={18} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold text-[#0d1a2d]">
              {page.title || run?.page_url || '未命名頁面'}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Link2 size={11} />
                <a
                  href={page.url}
                  target="_blank"
                  rel="noreferrer"
                  className="max-w-[360px] truncate hover:text-[#0D9488] hover:underline"
                >
                  {page.url}
                </a>
              </span>
              <span>·</span>
              <span>{page.lang || '未知語言'}</span>
              <span>·</span>
              <span>{page.wordCount > 0 ? `${page.wordCount} 字` : '字數未計算'}</span>
              <span>·</span>
              <span>{page.imageCount} 張可處理圖片</span>
              {coverage ? (
                <>
                  <span>·</span>
                  <span className={coverage.hasMore ? 'text-amber-700' : undefined}>
                    已建檔 {coverage.covered}/{coverage.total}
                  </span>
                </>
              ) : null}
              {renderMode === 'rendered' ? (
                <>
                  <span>·</span>
                  <span className="text-[#0D9488]">已用瀏覽器渲染</span>
                </>
              ) : null}
            </div>
            {page.h1 ? (
              <p className="mt-1.5 line-clamp-1 text-[12px] text-[#0d1a2d]">
                <span className="text-muted-foreground">H1：</span>
                {page.h1}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {keywords.length > 0 ? (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-muted-foreground">主關鍵字</span>
              <Select
                value={keyword || '__none__'}
                onValueChange={(value) => onKeywordChange(value === '__none__' ? '' : value)}
              >
                <SelectTrigger className="h-8 w-[210px] bg-white text-[12px]" aria-label="主關鍵字">
                  <SelectValue placeholder="不使用關鍵字" />
                </SelectTrigger>
                <SelectContent className="z-[120]">
                  <SelectItem value="__none__">不使用關鍵字</SelectItem>
                  {hasCurrentKeyword ? (
                    <SelectItem value={keyword}>{keyword}</SelectItem>
                  ) : null}
                  {keywords.map((option) => (
                    <SelectItem key={option.id} value={option.keyword}>
                      {option.keyword}
                      {option.level === 'level_1' ? ' · S1' : option.level === 'level_2' ? ' · S2' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <span className="text-[11px] text-muted-foreground" title="這是頁面內容分析用的 SEO 關鍵字，不是遠端網站填入的 ALT。">
              此站未設定頁面 SEO 關鍵字
            </span>
          )}

          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] ${
              grokbotLoggedIn === true
                ? 'border-teal-200 bg-[#f0fdfa] text-teal-700'
                : grokbotLoggedIn === false
                  ? 'border-amber-200 bg-amber-50 text-amber-800'
                  : 'border-slate-200 bg-slate-50 text-slate-500'
            }`}
            title={
              grokbotLoggedIn === true
                ? '雲端 GrokBot 或本機 Login Chrome 在線，可以填入 ALT。'
                : grokbotLoggedIn === false
                  ? 'GrokBot 未登入。請讓雲端 GrokBot 保持登入，或啟動本機 Chrome Login Bridge。'
                  : '正在確認 GrokBot 是否已登入。'
            }
          >
            {grokbotLoggedIn === true ? <CheckCircle2 size={11} /> : <Ban size={11} />}
            {grokbotLoggedIn === true ? '已可雲端直填' : grokbotLoggedIn === false ? 'GrokBot 未登入' : '檢測 GrokBot…'}
          </span>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onReanalyze}
            disabled={reanalyzing}
            className="h-8 gap-1.5 text-[12px]"
          >
            <RefreshCw size={13} className={reanalyzing ? 'animate-spin' : ''} />
            重新分析
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onVerify}
            disabled={verifying || !run}
            className="h-8 gap-1.5 bg-white text-[12px]"
          >
            <ShieldCheck size={13} />
            {verifying ? '驗證中…' : '驗證填寫生效'}
          </Button>
          {coverage?.hasMore && onLoadMore ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onLoadMore}
              disabled={loadingMore}
              className="h-8 gap-1.5 border-amber-200 bg-amber-50 text-[12px] text-amber-800 hover:bg-amber-100"
            >
              <RefreshCw size={13} className={loadingMore ? 'animate-spin' : ''} />
              {loadingMore
                ? '載入中…'
                : `載入其餘 ${Math.max(0, coverage.total - coverage.covered)} 張`}
            </Button>
          ) : null}
        </div>
      </div>

      {verifyResult ? (
        <div
          className={`mt-3 flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-[12px] ${
            verifyResult.missing.length === 0
              ? 'border-teal-200 bg-teal-50 text-teal-800'
              : 'border-amber-200 bg-amber-50 text-amber-800'
          }`}
        >
          {verifyResult.missing.length === 0 ? (
            <CheckCircle2 size={14} />
          ) : (
            <AlertTriangle size={14} />
          )}
          {verifyResult.checked === 0
            ? '沒有可驗證的 ALT。'
            : `已寫回 ${verifyResult.matched}/${verifyResult.checked} 張。`}
          {verifyResult.missing.length > 0
            ? ` 仍有 ${verifyResult.missing.length} 張是舊值或找不到圖片。`
            : ''}
        </div>
      ) : null}

      {page.description ? (
        <p className="mt-3 line-clamp-2 border-t border-border pt-3 text-[12px] leading-relaxed text-muted-foreground">
          {page.description}
        </p>
      ) : null}
    </div>
  );
}
