/**
 * 文章編輯器（左欄：所見即所得閱讀與編輯區）
 *
 * 設計書 §四 模組 2：
 *   - 打開就是乾淨的官網排版，點段落直接改字，完全看不到 `##` 或 `![alt](mps-asset:…)`；
 *   - 封面大圖（由工作室傳入，含 Hover 的「AI 重畫／換圖／上傳」）；
 *   - 可點擊直接改的大標題 H1；
 *   - 「摘要 / 搜尋結果摘要 / 文章網址尾段 / 標準網址」收進預設折疊的
 *     `▸ 進階：摘要與搜尋設定`；SEO 體檢卡要修時會自動展開並聚焦。
 *
 * 資料契約不變：所有變更以 patch 回傳（`onChange`），由工作室決定何時存草稿；
 * Markdown ⇄ 所見即即所得轉換由 `@/lib/contentRichText.ts` 負責（mps-asset 零遺失）。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ChevronDown, ChevronRight, Hash, Link2, RotateCcw, Sparkles, Type } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ContentArticle, ContentSeoDefaults } from '@/lib/contentTypes.ts';
import type { ContentArticleDraftPatch } from '@/hooks/useContentArticles';
import {
  canonicalUrl,
  countCharacters,
  countWords,
  normalizeSlug,
  slugifyTitle,
} from '@/lib/contentFormat.ts';
import { parseAssetMarker } from '@/lib/contentImagePlacement';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RequiredMark } from '@/components/ui/required-mark';
import { Textarea } from '@/components/ui/textarea';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ContentEmptyState } from '../shell/ContentEmptyState';
import { VisualArticleEditor } from '../shared/VisualArticleEditor';

// ============================================================
// 型別與純函式（供工作室共用）
// ============================================================

/** 編輯器可編輯欄位（也是 QA 面板可以跳轉的目標欄位） */
export interface ArticleDraftValues {
  title: string;
  slug: string;
  excerpt: string;
  body_md: string;
  meta_title: string;
  meta_description: string;
  canonical: string;
}

export type ArticleEditableField = keyof ArticleDraftValues;

export interface ArticleFocusRequest {
  field: ArticleEditableField;
  /** 每次點擊遞增，讓同一個欄位可以重複觸發 focus */
  nonce: number;
}

/** 文章列 → 編輯器初值（缺欄位一律給空字串，避免 controlled/uncontrolled 警告） */
export function articleDraftFromArticle(article: ContentArticle): ArticleDraftValues {
  return {
    title: article.title ?? '',
    slug: article.slug ?? '',
    excerpt: article.excerpt ?? '',
    body_md: article.body_md ?? article.body_html ?? '',
    meta_title: article.meta_title ?? '',
    meta_description: article.meta_description ?? '',
    canonical: article.canonical ?? '',
  };
}

/** 只回傳真正變更的欄位，避免把未動到的欄位（含其他分頁改的）蓋回去 */
export function diffArticleDraft(
  draft: ArticleDraftValues,
  article: ContentArticle,
): ContentArticleDraftPatch {
  const base = articleDraftFromArticle(article);
  const patch: ContentArticleDraftPatch = {};
  (Object.keys(draft) as ArticleEditableField[]).forEach((field) => {
    if ((draft[field] ?? '') !== (base[field] ?? '')) {
      patch[field] = draft[field];
    }
  });
  return patch;
}

export function isDraftDirty(draft: ArticleDraftValues, article: ContentArticle): boolean {
  return Object.keys(diffArticleDraft(draft, article)).length > 0;
}

// ============================================================
// Markdown 預覽（仍保留給需要唯讀渲染的地方）
// ============================================================

const markdownComponents: Components = {
  h1: ({ children }) => (
    <h1 className="mb-3 mt-6 font-heading text-[26px] font-bold leading-snug text-[#0d1a2d]">{children}</h1>
  ),
  h2: ({ children }) => (
    <h2 className="mb-2.5 mt-6 border-l-[3px] border-teal-500 pl-3 font-heading text-[21px] font-bold leading-snug text-[#0d1a2d]">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mb-2 mt-5 text-[17px] font-bold text-[#0d1a2d]">{children}</h3>
  ),
  p: ({ children }) => (
    <p className="mb-3 text-[14px] leading-[1.85] text-slate-700">{children}</p>
  ),
  ul: ({ children }) => <ul className="mb-3 list-disc space-y-1.5 pl-5 text-[14px] leading-[1.8] text-slate-700">{children}</ul>,
  ol: ({ children }) => <ol className="mb-3 list-decimal space-y-1.5 pl-5 text-[14px] leading-[1.8] text-slate-700">{children}</ol>,
  li: ({ children }) => <li className="pl-0.5">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="mb-3 rounded-r-md border-l-[3px] border-teal-300 bg-teal-50/50 px-3 py-2 text-[13.5px] leading-[1.8] text-slate-600">
      {children}
    </blockquote>
  ),
  strong: ({ children }) => <strong className="font-bold text-[#0d1a2d]">{children}</strong>,
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="font-medium text-teal-700 underline decoration-teal-300 underline-offset-2 hover:text-teal-800"
    >
      {children}
    </a>
  ),
  img: ({ src, alt }) => (
    <img
      src={typeof src === 'string' ? src : undefined}
      alt={alt ?? ''}
      loading="lazy"
      className="my-3 w-full rounded-md border border-[rgba(13,26,45,0.08)]"
    />
  ),
  code: ({ children }) => (
    <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[12.5px] text-slate-700">{children}</code>
  ),
  pre: ({ children }) => (
    <pre className="mb-3 overflow-x-auto rounded-md bg-[#0d1a2d] p-3 font-mono text-[12px] leading-relaxed text-slate-100">
      {children}
    </pre>
  ),
  hr: () => <hr className="my-5 border-[rgba(13,26,45,0.08)]" />,
  table: ({ children }) => (
    <div className="mb-3 overflow-x-auto">
      <table className="w-full border-collapse text-[13px]">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border border-[rgba(13,26,45,0.1)] bg-slate-50 px-2 py-1.5 text-left font-semibold text-[#0d1a2d]">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border border-[rgba(13,26,45,0.1)] px-2 py-1.5 text-slate-700">{children}</td>
  ),
};

/** react-markdown 會丟掉帶自訂協定的網址；mps-asset 要留著，後面才換得成簽名圖。 */
function keepPreviewUrl(url: string): string {
  const value = url.trim();
  if (/^mps-asset:/i.test(value)) return value;
  if (/^(https?:|mailto:|tel:)/i.test(value)) return value;
  if (!value.includes(':')) return value;
  return '';
}

export interface ArticleBodyPreviewProps {
  markdown: string | null | undefined;
  className?: string;
  /** asset id → 簽名網址，用來顯示正文裡的 mps-asset 圖片 */
  assetUrls?: Record<string, string | null | undefined>;
  /** 點擊正文裡的配圖。slotId 為 cover / inline-1 … inline-5 */
  onImageClick?: (slotId: string) => void;
}

/** 文章正文唯讀渲染（預覽、內容包檢查用） */
export function ArticleBodyPreview({ markdown, className, assetUrls, onImageClick }: ArticleBodyPreviewProps) {
  const text = (markdown ?? '').trim();
  if (!text) {
    return (
      <div className={cn('rounded-md border border-dashed border-slate-200 px-4 py-10 text-center text-[13px] text-slate-400', className)}>
        還沒有正文內容；直接點編輯區開始撰寫。
      </div>
    );
  }
  const components: Components = {
    ...markdownComponents,
    img: ({ src, alt }) => {
      const raw = typeof src === 'string' ? src : '';
      const marker = parseAssetMarker(raw);
      const resolved = marker ? assetUrls?.[marker.assetId] || undefined : raw || undefined;
      const image = (
        <img
          src={resolved}
          alt={alt ?? ''}
          loading="lazy"
          className="my-3 w-full rounded-md border border-[rgba(13,26,45,0.08)]"
        />
      );
      if (!onImageClick || !marker) return image;
      return (
        <button type="button" onClick={() => onImageClick(marker.slotId)} className="block w-full text-left">
          {image}
        </button>
      );
    },
  };
  return (
    <div className={cn('max-w-none', className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} urlTransform={keepPreviewUrl} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
}

// ============================================================
// 編輯器
// ============================================================

function counterTone(ok: boolean): string {
  return ok ? 'text-emerald-600' : 'text-amber-600';
}

export interface ArticleEditorProps {
  value: ArticleDraftValues;
  onChange: (patch: Partial<ArticleDraftValues>) => void;
  seoDefaults: ContentSeoDefaults;
  /** 唯讀（已發佈或沒有寫入權限） */
  disabled?: boolean;
  /** 來自體檢卡／檢查面板的跳轉請求 */
  focusRequest?: ArticleFocusRequest | null;
  assetUrls?: Record<string, string | null | undefined>;
  /** 內文圖「AI 重畫」 */
  onImageClick?: (slotId: string) => void;
  /** 內文圖「從素材庫換圖」 */
  onImageReplace?: (slotId: string) => void;
  /** 正在生成的圖片槽位 */
  busySlots?: ReadonlySet<string>;
  /** 封面（由工作室組好，含 Hover 操作） */
  cover?: ReactNode;
  /** 「進階：摘要與搜尋設定」是否展開（受控） */
  advancedOpen?: boolean;
  onAdvancedOpenChange?: (open: boolean) => void;
  className?: string;
}

export function ArticleEditor({
  value,
  onChange,
  seoDefaults,
  disabled = false,
  focusRequest = null,
  assetUrls,
  onImageClick,
  onImageReplace,
  busySlots,
  cover,
  advancedOpen,
  onAdvancedOpenChange,
  className,
}: ArticleEditorProps) {
  const [innerAdvanced, setInnerAdvanced] = useState(false);
  const isControlled = advancedOpen !== undefined;
  const advanced = isControlled ? Boolean(advancedOpen) : innerAdvanced;
  const setAdvanced = (next: boolean) => {
    if (!isControlled) setInnerAdvanced(next);
    onAdvancedOpenChange?.(next);
  };

  const fieldRefs = useRef<Partial<Record<ArticleEditableField, HTMLElement | null>>>({});
  const bodyRef = useRef<HTMLDivElement>(null);
  const registerField = useCallback(
    (field: ArticleEditableField) => (node: HTMLElement | null) => {
      fieldRefs.current[field] = node;
    },
    [],
  );

  // 體檢卡／檢查面板點「去修改」→ 展開進階區、捲動並 focus 對應欄位
  useEffect(() => {
    if (!focusRequest) return;
    const field = focusRequest.field;
    const inAdvanced =
      field === 'excerpt' ||
      field === 'meta_title' ||
      field === 'meta_description' ||
      field === 'slug' ||
      field === 'canonical';
    if (inAdvanced) setAdvanced(true);
    const timer = window.setTimeout(() => {
      const node =
        field === 'body_md' ? bodyRef.current : fieldRefs.current[field];
      if (!node) return;
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (typeof (node as HTMLInputElement).focus === 'function') {
        (node as HTMLInputElement).focus({ preventScroll: true });
      }
    }, inAdvanced ? 180 : 60);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest]);

  const wordCount = countWords(value.body_md);
  const charCount = countCharacters(value.body_md);
  const titleLength = value.title.trim().length;
  const metaLength = value.meta_description.trim().length;
  const slugNormalized = normalizeSlug(value.slug);
  const slugValid = value.slug.length > 0 && slugNormalized === value.slug;
  const metaTitleLength = value.meta_title.trim().length;
  const excerptLength = value.excerpt.trim().length;

  const applySlugFromTitle = () => {
    const next = slugifyTitle(value.title, 8);
    if (next) onChange({ slug: next });
  };

  const applyCanonicalFromSlug = () => {
    if (!value.slug.trim()) return;
    onChange({ canonical: canonicalUrl(seoDefaults.canonicalBase, value.slug.trim()) });
  };

  return (
    <div className={cn('space-y-2.5', className)}>
      {cover}

      {/* 主標題：直接點擊改字 */}
      <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-4 py-3 shadow-card">
        <div className="mb-1 flex items-center justify-between gap-2">
          <Label htmlFor="article-title" className="flex items-center gap-1 text-[11.5px] font-semibold text-slate-500">
            <Type size={12} /> 文章標題<RequiredMark />
          </Label>
          <span className={cn('text-[10.5px] tabular-nums', counterTone(titleLength >= 10 && titleLength <= 70))}>
            {titleLength} / 10–70 字
          </span>
        </div>
        <Input
          id="article-title"
          ref={registerField('title')}
          value={value.title}
          disabled={disabled}
          onChange={(event) => onChange({ title: event.target.value })}
          placeholder="一篇好文章的標題：具體、可搜尋、不誇大"
          className="h-auto border-0 border-b border-transparent bg-transparent px-0 py-1 text-[23px] font-bold leading-snug text-[#0d1a2d] shadow-none focus-visible:border-teal-300 focus-visible:ring-0"
        />
        {value.excerpt && (
          <p className="mt-1.5 border-l-[3px] border-teal-200 pl-2.5 text-[12.5px] leading-relaxed text-slate-500">
            {value.excerpt}
          </p>
        )}
      </div>

      {/* 正文：所見即所得 */}
      <div ref={bodyRef}>
        <VisualArticleEditor
          value={value.body_md}
          onChange={(next) => onChange({ body_md: next })}
          readOnly={disabled}
          assetUrls={assetUrls}
          onImageRegenerate={onImageClick}
          onImageReplace={onImageReplace}
          busySlots={busySlots}
          wordCountMin={seoDefaults.wordCountMin}
          wordCountMax={seoDefaults.wordCountMax}
          minHeightClass="min-h-[460px]"
        />
      </div>

      {/* 進階：摘要與搜尋設定（預設收合） */}
      <Collapsible open={advanced} onOpenChange={setAdvanced}>
        <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex w-full items-center gap-1.5 px-3.5 py-2.5 text-left text-[12px] font-semibold text-slate-600 hover:text-[#0d1a2d]"
            >
              {advanced ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              進階：摘要與搜尋設定
              <span className="ml-1 font-normal text-slate-400">
                （Google 搜尋結果長怎樣、網址怎麼取；平常可以不用管）
              </span>
              <span className="ml-auto flex items-center gap-2 text-[10.5px] font-normal text-muted-foreground">
                <Hash size={11} /> {wordCount} 字
                <span className="tabular-nums text-slate-400">{charCount} 字元</span>
              </span>
            </button>
          </CollapsibleTrigger>

          <CollapsibleContent>
            <div className="space-y-3 border-t border-[rgba(13,26,45,0.06)] p-3.5">
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <Label htmlFor="article-excerpt" className="text-[11.5px] font-medium text-slate-600">
                    摘要 <span className="font-normal text-slate-400">（列表與分享卡片用）</span>
                  </Label>
                  <span className={cn('text-[10.5px] tabular-nums', counterTone(excerptLength >= 60 && excerptLength <= 200))}>
                    {excerptLength} / 60–200 字元
                  </span>
                </div>
                <Textarea
                  id="article-excerpt"
                  ref={registerField('excerpt')}
                  value={value.excerpt}
                  disabled={disabled}
                  onChange={(event) => onChange({ excerpt: event.target.value })}
                  placeholder="用 1–2 句說清楚讀者能得到什麼"
                  className="min-h-[58px] resize-y text-[12.5px] leading-relaxed"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <Label htmlFor="article-meta-title" className="text-[11.5px] font-medium text-slate-600">
                    搜尋標題 <span className="font-normal text-slate-400">（可留空，系統會用文章標題）</span>
                  </Label>
                  <span className={cn('text-[10.5px] tabular-nums', counterTone(metaTitleLength > 0 && metaTitleLength <= 70))}>
                    {metaTitleLength} / 建議 ≤ 70 字元
                  </span>
                </div>
                <Input
                  id="article-meta-title"
                  ref={registerField('meta_title')}
                  value={value.meta_title}
                  disabled={disabled}
                  onChange={(event) => onChange({ meta_title: event.target.value })}
                  placeholder="留空即可；以站點範本組出"
                  className="h-8 text-[12.5px]"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <Label htmlFor="article-meta-description" className="text-[11.5px] font-medium text-slate-600">
                    搜尋結果摘要 <span className="font-normal text-rose-500">（必要，50–160 字元）</span>
                  </Label>
                  <span className={cn('text-[10.5px] tabular-nums', counterTone(metaLength >= 50 && metaLength <= 160))}>
                    {metaLength} / 50–160 字元
                  </span>
                </div>
                <Textarea
                  id="article-meta-description"
                  ref={registerField('meta_description')}
                  value={value.meta_description}
                  disabled={disabled}
                  onChange={(event) => onChange({ meta_description: event.target.value })}
                  placeholder="Google 搜尋結果看到的那段話：說清楚痛點與收穫，不要堆關鍵字"
                  className="min-h-[58px] resize-y text-[12.5px] leading-relaxed"
                />
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <Label htmlFor="article-slug" className="text-[11.5px] font-medium text-slate-600">
                      文章網址尾段
                    </Label>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={applySlugFromTitle}
                      className="inline-flex items-center gap-1 text-[10.5px] font-medium text-teal-700 hover:text-teal-800 disabled:opacity-50"
                    >
                      <Sparkles size={10} />由標題產生
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-[12px] text-slate-400">/</span>
                    <Input
                      id="article-slug"
                      ref={registerField('slug')}
                      value={value.slug}
                      disabled={disabled}
                      onChange={(event) => onChange({ slug: event.target.value })}
                      placeholder="english-kebab-case"
                      className={cn('h-8 font-mono text-[12px]', !slugValid && value.slug.length > 0 && 'border-amber-300')}
                    />
                  </div>
                  <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">
                    小寫英文與連字號、最多 8 個詞、站內不重複
                    {value.slug.length > 0 && !slugValid && (
                      <span className="ml-1 text-amber-600">（含不合法字元，建議 {slugNormalized || '—'}）</span>
                    )}
                  </p>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <Label htmlFor="article-canonical" className="text-[11.5px] font-medium text-slate-600">
                      標準網址
                    </Label>
                    <button
                      type="button"
                      disabled={disabled || !value.slug.trim()}
                      onClick={applyCanonicalFromSlug}
                      className="inline-flex items-center gap-1 text-[10.5px] font-medium text-teal-700 hover:text-teal-800 disabled:opacity-50"
                    >
                      <Link2 size={10} />由網址尾段產生
                    </button>
                  </div>
                  <Input
                    id="article-canonical"
                    ref={registerField('canonical')}
                    value={value.canonical}
                    disabled={disabled}
                    onChange={(event) => onChange({ canonical: event.target.value })}
                    placeholder="https://your-site.com/slug"
                    className="h-8 font-mono text-[11.5px]"
                  />
                  <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">
                    這篇文章的正式網址（必要）。站點網域：
                    <span className="ml-1 font-mono">{seoDefaults.canonicalBase || '（未設定）'}</span>
                  </p>
                </div>
              </div>
            </div>
          </CollapsibleContent>
        </div>
      </Collapsible>
    </div>
  );
}

/** 空文章狀態（工作室在 route.id 缺失時用） */
export function ArticleEditorEmpty() {
  return (
    <ContentEmptyState
      icon={RotateCcw}
      title="尚未選擇文章"
      description="從「今日待辦」挑一篇，或請系統先為排程時段生成草稿。"
    />
  );
}
