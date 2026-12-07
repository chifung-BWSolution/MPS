/**
 * 發佈助手（右側滑出抽屜；設計書 §4 模組 1-2、執行清單 UX-06）
 *
 * 取代原本窄小的 `publishPost` Dialog。運營留在「今日待辦 · 待我發佈」即可
 * 連續完成「存圖 → 複製文案 → 貼網址 → 打勾」，不必跳頁、不必猜。
 *
 * V2 版面容：
 *   1. 頂部：主文狀態（自動發佈時間／手動回填網址）＋封面圖
 *   2. 分組切換 Pill（美妝組 2/4｜生活組 0/2），切換後只顯示該組帳號
 *   3. 圖片素材帶：封面＋所有配圖，可單張下載／下載全部
 *   4. 逐平台發佈清單：官網長文卡（舊資料）＋ 每個社媒帳號 ①②③ 步驟卡
 *
 * 相容性：上層尚未傳 `articleId / groups` 時自動退回舊版單 post 版面容。
 */

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  ExternalLink,
  FileText,
  ImageIcon,
  Loader2,
  PartyPopper,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { contentErrorMessage } from '@/lib/contentApi.ts';
import { downloadUrlFile, safeFileName } from '@/lib/fileDownload.ts';
import { formatZoneDateTime, HONG_KONG_TIME_ZONE } from '@/lib/contentFormat.ts';
import { parseMediaManifest } from '@/lib/contentDomains.ts';
import { socialPlatformLabel } from '@/lib/contentSocialGenerate.ts';
import { ARTICLE_STATUS_TEXT } from '@/lib/contentWorkbench.ts';
import type { SocialDeskPost, SocialDeskSiteArticle, SocialDeskTarget } from '@/hooks/useSocialDesk.ts';

export interface PublishAssistantArticle {
  id: string;
  title: string;
  status: string;
  scheduled_publish_at: string | null;
  live_url: string | null;
  cover_url: string | null;
}

/** 同一篇主文底下的其中一個分組分流包。 */
export interface PublishAssistantGroup {
  /** content_social_posts.id（標記已發要用） */
  postId: string;
  groupName: string;
  /** 主站固定標籤（鎖定） */
  lockedTag?: string | null;
  groupTags?: string[];
  scheduledAt?: string | null;
  targets: SocialDeskTarget[];
}

export interface PublishAssistantSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  post: SocialDeskPost | null;
  /** 標記單一帳號已發（可回填連結）；舊版單 post 模式使用 */
  onMarkPublished: (targetId: string, url: string) => Promise<void>;
  /** V2 分組模式標記已發（content-social:mark 需要 post_id） */
  onMarkPublishedForPost?: (postId: string, targetId: string, url: string) => Promise<void>;
  /** 下載整包內容（含文案與圖片）；沒有提供就不顯示「下載內容包」 */
  onBuildPackage?: (postId: string) => Promise<{ signed_url: string; filename: string }>;
  /** 打開社媒審核室 */
  onOpenStudio?: (postId: string) => void;
  /** 打開官網專文審核室 */
  onOpenArticle?: (articleId: string) => void;
  /** 回填官網文章已發網址（呼叫既有 content-publish:manual_publish） */
  onManualPublishArticle?: (articleId: string, liveUrl: string) => Promise<void>;
  /** 是否有權限回填官網網址（沒有就顯示引導） */
  canManualPublish?: boolean;
  /** 處理下一批待發佈；null = 沒有下一批 */
  nextPost?: { id: string; title: string } | null;
  onNextBatch?: (postId: string) => void;
  /** V2：主文 id（有值且 groups 非空時顯示「主文 + 分組 Pill」版面容） */
  articleId?: string | null;
  /** V2：主文摘要資料（標題／狀態／排期／封面） */
  article?: PublishAssistantArticle | null;
  /** V2：同一主文底下的全部分組；空陣列或未提供時退回舊版單 post 版面容 */
  groups?: readonly PublishAssistantGroup[] | null;
}

/** 下載一張圖：失敗時退回新分頁，至少讓運營存得到圖 */
async function downloadFile(url: string, filename: string): Promise<void> {
  try {
    await downloadUrlFile(url, filename);
  } catch {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export function PublishAssistantSheet({
  open,
  onOpenChange,
  post,
  onMarkPublished,
  onMarkPublishedForPost,
  onBuildPackage,
  onOpenStudio,
  onOpenArticle,
  onManualPublishArticle,
  canManualPublish = false,
  nextPost,
  onNextBatch,
  articleId,
  article,
  groups,
}: PublishAssistantSheetProps) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [doneIds, setDoneIds] = useState<ReadonlySet<string>>(new Set());
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedCopy, setExpandedCopy] = useState<ReadonlySet<string>>(new Set());
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [packageBusy, setPackageBusy] = useState(false);
  const [articleUrl, setArticleUrl] = useState('');
  const [articleBusy, setArticleBusy] = useState<string | null>(null);
  const [activeGroupIndex, setActiveGroupIndex] = useState(0);

  useEffect(() => {
    if (!open) return;
    setUrls({});
    setDoneIds(new Set());
    setMarkingId(null);
    setCopiedId(null);
    setExpandedCopy(new Set());
    setArticleUrl('');
    setActiveGroupIndex(0);
  }, [open, post?.id, articleId]);

  const groupedGroups = groups && groups.length > 0 ? groups : null;
  /** 有 articleId 且有分組 → V2「主文 + 分組 Pill」版面容；否則沿用舊版單 post 面容 */
  const groupedMode = Boolean(articleId && groupedGroups);
  const resolvedArticleId = (articleId ?? article?.id ?? '').trim() || null;
  const displayTitle = (groupedMode ? article?.title : post?.title) || '（未命名內容）';
  const groupIndex = groupedGroups ? Math.min(activeGroupIndex, groupedGroups.length - 1) : 0;
  const activeGroup = groupedGroups ? groupedGroups[groupIndex] : null;
  const activePostId = (activeGroup?.postId ?? post?.id ?? '').trim();

  const manifest = useMemo(() => parseMediaManifest(post?.media_manifest), [post?.media_manifest]);
  const manifestSlots = useMemo(
    () => manifest.slots.filter((slot) => Boolean(slot.signed_url)),
    [manifest],
  );
  const groupedCoverUrl = groupedMode
    ? (article?.cover_url ??
      post?.media_manifest?.slots?.find((slot) => slot.role === 'cover')?.signed_url ??
      null)
    : null;
  const imageSlots: {
    id: string;
    alt: string;
    role: string;
    signed_url: string | null | undefined;
  }[] = groupedMode
    ? groupedCoverUrl
      ? [
          {
            id: 'article-cover',
            alt: article?.title || post?.title || '主文封面',
            role: 'cover',
            signed_url: groupedCoverUrl,
          },
        ]
      : []
    : manifestSlots.map((slot) => ({
        id: slot.id,
        alt: slot.alt,
        role: String(slot.role),
        signed_url: slot.signed_url,
      }));

  const targets: SocialDeskTarget[] = activeGroup ? activeGroup.targets : (post?.targets ?? []);
  const isDone = (target: SocialDeskTarget) =>
    target.status === 'published' || doneIds.has(target.id);
  const completed = targets.filter(isDone).length;
  const total = targets.length;
  const allDone = total > 0 && completed === total;
  const progressPercent = total === 0 ? 0 : Math.round((completed / total) * 100);

  const copyText = async (key: string, text: string) => {
    if (!text.trim()) {
      toast.error('這則還沒有文案');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId((current) => (current === key ? null : current)), 2000);
    } catch {
      toast.error('瀏覽器阻擋了剪貼簿，請手動選取複製');
    }
  };

  const markPublished = async (target: SocialDeskTarget) => {
    const ownerPostId = activeGroup?.postId ?? post?.id ?? '';
    if (!ownerPostId) {
      toast.error('找不到要標記的社媒分流包');
      return;
    }
    setMarkingId(target.id);
    try {
      const url = (urls[target.id] ?? target.published_url ?? '').trim();
      if (groupedMode) {
        if (onMarkPublishedForPost) {
          await onMarkPublishedForPost(ownerPostId, target.id, url);
        } else {
          // 上層尚未接分組回呼時退回既有單 post 回呼（target id 全域唯一）
          await onMarkPublished(target.id, url);
        }
      } else {
        await onMarkPublished(target.id, url);
      }
      setDoneIds((current) => new Set(current).add(target.id));
      toast.success(`已記下 ${socialPlatformLabel(target.platform)} 發佈`);
    } catch (thrown) {
      toast.error(contentErrorMessage(thrown) || '標記失敗');
    } finally {
      setMarkingId(null);
    }
  };

  const downloadAll = async () => {
    if (imageSlots.length === 0) return;
    setDownloadingAll(true);
    try {
      const base = safeFileName(displayTitle, 'publish');
      for (let index = 0; index < imageSlots.length; index += 1) {
        const slot = imageSlots[index];
        await downloadFile(
          String(slot.signed_url),
          `${base}-${String(index + 1).padStart(2, '0')}-${safeFileName(slot.alt, 'image')}.jpg`,
        );
        // 讓瀏覽器有時間處理連續下載
        await new Promise((resolve) => window.setTimeout(resolve, 350));
      }
      toast.success(`已下載 ${imageSlots.length} 張圖`);
    } finally {
      setDownloadingAll(false);
    }
  };

  const downloadPackage = async () => {
    const packagePostId = activePostId;
    if (!packagePostId || !onBuildPackage) return;
    setPackageBusy(true);
    try {
      const result = await onBuildPackage(packagePostId);
      window.open(result.signed_url, '_blank', 'noopener,noreferrer');
      toast.success(`已產生內容包 ${result.filename}`);
    } catch (thrown) {
      toast.error(contentErrorMessage(thrown) || '產生內容包失敗');
    } finally {
      setPackageBusy(false);
    }
  };

  const submitArticleUrl = async (siteArticle: SocialDeskSiteArticle) => {
    if (!onManualPublishArticle) return;
    const url = articleUrl.trim();
    if (!/^https?:\/\//i.test(url)) {
      toast.error('請貼上完整的 http(s) 網址');
      return;
    }
    setArticleBusy(siteArticle.article_id);
    try {
      await onManualPublishArticle(siteArticle.article_id, url);
      toast.success('官網文章已標記為已手動上線');
      setArticleUrl('');
    } catch (thrown) {
      toast.error(contentErrorMessage(thrown) || '回填失敗');
    } finally {
      setArticleBusy(null);
    }
  };

  /** V2 分組模式：回填主文已發網址 */
  const submitArticleLiveUrl = async () => {
    if (!onManualPublishArticle || !resolvedArticleId) return;
    const url = articleUrl.trim();
    if (!/^https?:\/\//i.test(url)) {
      toast.error('請貼上完整的 http(s) 網址');
      return;
    }
    setArticleBusy(resolvedArticleId);
    try {
      await onManualPublishArticle(resolvedArticleId, url);
      toast.success('主文已標記為已發佈');
      setArticleUrl('');
    } catch (thrown) {
      toast.error(contentErrorMessage(thrown) || '回填失敗');
    } finally {
      setArticleBusy(null);
    }
  };

  const nextLabel = nextPost ? nextPost.title : null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        overlayClassName="bg-[#0d1a2d]/35"
        className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[620px]"
      >
        <SheetHeader className="shrink-0 space-y-1 border-b border-[rgba(13,26,45,0.08)] px-4 py-3 pr-10">
          <SheetTitle className="flex items-center gap-2 text-[15px]">
            <ClipboardCopy size={15} className="text-teal-600" />
            發佈助手
          </SheetTitle>
          <SheetDescription className="line-clamp-2 text-[12.5px] leading-relaxed">
            {displayTitle}
          </SheetDescription>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11.5px] text-muted-foreground">
            <span className="font-semibold text-[#0d1a2d]">
              已完成 {completed} / {total} 個管道
            </span>
            {groupedMode && article?.status && (
              <span>主文 {ARTICLE_STATUS_TEXT[article.status] ?? article.status}</span>
            )}
            {(groupedMode ? article?.scheduled_publish_at : post?.scheduled_at) && (
              <span>
                排定{' '}
                {formatZoneDateTime(
                  (groupedMode ? article?.scheduled_publish_at : post?.scheduled_at) as string,
                  HONG_KONG_TIME_ZONE,
                )}
              </span>
            )}
            {(activeGroup?.groupName || post?.group_name) && (
              <span>{activeGroup?.groupName || post?.group_name}</span>
            )}
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={cn(
                'h-full rounded-full transition-all duration-500',
                allDone ? 'bg-emerald-500' : 'bg-teal-500',
              )}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {/* V2：主文狀態卡（自動發佈時間／手動回填網址） */}
          {groupedMode && (
            <section className="rounded-lg border border-blue-200 bg-blue-50/50 p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 text-[10.5px] font-bold text-blue-700">
                  <FileText size={10} /> 主文
                </span>
                <span className="rounded-full border border-teal-200 bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-teal-700">
                  {ARTICLE_STATUS_TEXT[article?.status ?? ''] ?? article?.status ?? '未設定狀態'}
                </span>
                {article?.scheduled_publish_at && (
                  <span className="text-[10.5px] text-slate-500">
                    自動發佈 {formatZoneDateTime(article.scheduled_publish_at, HONG_KONG_TIME_ZONE)}
                  </span>
                )}
                {article?.live_url && /^https?:\/\//i.test(article.live_url) && (
                  <a
                    href={article.live_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2"
                  >
                    已上線網址 <ExternalLink size={10} />
                  </a>
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {canManualPublish && onManualPublishArticle && resolvedArticleId ? (
                  <>
                    <Input
                      value={articleUrl}
                      onChange={(event) => setArticleUrl(event.target.value)}
                      placeholder="貼上已發佈的主文網址（手動回填）"
                      className="h-7 min-w-[180px] flex-1 bg-white text-[11.5px]"
                    />
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 gap-1 px-2 text-[11px]"
                      disabled={articleBusy === resolvedArticleId || !articleUrl.trim()}
                      onClick={() => void submitArticleLiveUrl()}
                    >
                      {articleBusy === resolvedArticleId ? (
                        <Loader2 size={11} className="animate-spin" />
                      ) : (
                        <Check size={11} />
                      )}
                      回填並標記主文已發
                    </Button>
                  </>
                ) : (
                  <p className="text-[10.5px] leading-relaxed text-slate-500">
                    主文由總編輯在審核室回填網址；這裡先處理下方各分組的社媒文案。
                  </p>
                )}
                {onOpenArticle && resolvedArticleId && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 bg-white px-2 text-[11px]"
                    onClick={() => onOpenArticle(resolvedArticleId)}
                  >
                    <FileText size={11} /> 打開主文審核室
                  </Button>
                )}
              </div>
            </section>
          )}

          {/* V2：分組切換 Pill */}
          {groupedMode && groupedGroups && (
            <section>
              <h3 className="mb-1.5 text-[12.5px] font-bold text-[#0d1a2d]">
                社媒分組
                <span className="ml-1 font-normal text-slate-400">（點選切換要處理的分組）</span>
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {groupedGroups.map((group, index) => {
                  const groupDone = group.targets.filter(
                    (target) => target.status === 'published' || doneIds.has(target.id),
                  ).length;
                  const active = index === groupIndex;
                  return (
                    <button
                      key={group.postId}
                      type="button"
                      onClick={() => setActiveGroupIndex(index)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition-colors',
                        active
                          ? 'border-teal-600 bg-teal-600 text-white'
                          : 'border-[rgba(13,26,45,0.12)] bg-white text-slate-600 hover:border-teal-300',
                      )}
                    >
                      <span>{group.groupName || '未命名分組'}</span>
                      {group.lockedTag ? (
                        <span
                          className={cn(
                            'rounded-full px-1 text-[10px]',
                            active ? 'bg-white/20 text-white' : 'bg-teal-50 text-teal-700',
                          )}
                        >
                          🔒 {group.lockedTag}
                        </span>
                      ) : null}
                      <span className={cn('tabular-nums', active ? 'text-white/90' : 'text-slate-400')}>
                        {groupDone}/{group.targets.length}
                      </span>
                    </button>
                  );
                })}
              </div>
              {activeGroup?.groupTags && activeGroup.groupTags.length > 0 && (
                <p className="mt-1 text-[10.5px] text-muted-foreground">
                  本組切角：{activeGroup.groupTags.join(' · ')}
                </p>
              )}
            </section>
          )}

          {/* 圖片素材帶 */}
          <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-[12.5px] font-bold text-[#0d1a2d]">
                <ImageIcon size={13} className="text-teal-600" />
                圖片素材
                <span className="font-normal text-slate-400">{imageSlots.length} 張</span>
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                {onBuildPackage && activePostId && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 px-2 text-[11px]"
                    disabled={packageBusy}
                    onClick={() => void downloadPackage()}
                  >
                    {packageBusy ? (
                      <Loader2 size={11} className="animate-spin" />
                    ) : (
                      <Download size={11} />
                    )}
                    下載內容包
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  className="h-7 gap-1 bg-teal-600 px-2 text-[11px] hover:bg-teal-700"
                  disabled={imageSlots.length === 0 || downloadingAll}
                  onClick={() => void downloadAll()}
                >
                  {downloadingAll ? (
                    <Loader2 size={11} className="animate-spin" />
                  ) : (
                    <Download size={11} />
                  )}
                  下載全部圖片
                </Button>
              </div>
            </div>

            {imageSlots.length === 0 ? (
              <p className="rounded-md border border-dashed border-slate-200 px-3 py-4 text-center text-[11.5px] text-slate-400">
                這批還沒有生成圖片；可以到審核室按「AI 重畫」補圖。
              </p>
            ) : (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {imageSlots.map((slot, index) => (
                  <div
                    key={slot.id}
                    className="group relative h-[84px] w-[148px] shrink-0 overflow-hidden rounded-md border border-[rgba(13,26,45,0.08)] bg-slate-100"
                  >
                    <img
                      src={String(slot.signed_url)}
                      alt={slot.alt}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                    <div className="pointer-events-none absolute inset-0 flex items-end justify-center bg-gradient-to-t from-slate-900/70 to-transparent opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() =>
                          void downloadFile(
                            String(slot.signed_url),
                            `${safeFileName(displayTitle, 'image')}-${String(index + 1).padStart(2, '0')}.jpg`,
                          )
                        }
                        className="mb-1.5 inline-flex items-center gap-1 rounded bg-white/95 px-2 py-0.5 text-[10.5px] font-semibold text-[#0d1a2d] shadow"
                      >
                        <Download size={10} /> 下載這張
                      </button>
                    </div>
                    <span className="absolute left-1 top-1 rounded bg-slate-900/60 px-1 text-[9.5px] font-semibold text-white">
                      {slot.role === 'cover' ? '封面' : `圖 ${index}`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 官網長文卡（置頂；舊版單 post 資料） */}
          {!groupedMode &&
            (post?.site_articles ?? []).map((siteArticle) => (
              <section
                key={siteArticle.article_id}
                className="rounded-lg border border-blue-200 bg-blue-50/50 p-3"
              >
                <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 text-[10.5px] font-bold text-blue-700">
                    <FileText size={10} /> 官網長文
                  </span>
                  <span className="text-[11.5px] font-semibold text-[#0d1a2d]">
                    {siteArticle.site_name}
                  </span>
                  <span className="text-[10.5px] text-slate-500">{siteArticle.channel_label}</span>
                </div>
                <p className="line-clamp-2 text-[13px] font-semibold leading-snug text-[#0d1a2d]">
                  {siteArticle.title || '（尚未命名）'}
                </p>
                {siteArticle.excerpt && (
                  <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-slate-600">
                    {siteArticle.excerpt}
                  </p>
                )}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 bg-white px-2 text-[11px]"
                    onClick={() => void copyText(`article-title:${siteArticle.article_id}`, siteArticle.title)}
                  >
                    {copiedId === `article-title:${siteArticle.article_id}` ? (
                      <Check size={11} className="text-emerald-600" />
                    ) : (
                      <ClipboardCopy size={11} />
                    )}
                    複製標題
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 bg-white px-2 text-[11px]"
                    onClick={() => void copyText(`article-excerpt:${siteArticle.article_id}`, siteArticle.excerpt)}
                    disabled={!siteArticle.excerpt}
                  >
                    <ClipboardCopy size={11} /> 複製摘要
                  </Button>
                  {siteArticle.planned_url && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 bg-white px-2 text-[11px]"
                      asChild
                    >
                      <a href={siteArticle.planned_url} target="_blank" rel="noopener noreferrer">
                        <ExternalLink size={11} /> 開啟官網
                      </a>
                    </Button>
                  )}
                  {onOpenArticle && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 bg-white px-2 text-[11px]"
                      onClick={() => onOpenArticle(siteArticle.article_id)}
                    >
                      <FileText size={11} /> 打開審核室
                    </Button>
                  )}
                </div>

                {canManualPublish && onManualPublishArticle ? (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Input
                      value={articleUrl}
                      onChange={(event) => setArticleUrl(event.target.value)}
                      placeholder="貼上已發佈的官網網址"
                      className="h-7 min-w-[180px] flex-1 bg-white text-[11.5px]"
                    />
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 gap-1 px-2 text-[11px]"
                      disabled={articleBusy === siteArticle.article_id || !articleUrl.trim()}
                      onClick={() => void submitArticleUrl(siteArticle)}
                    >
                      {articleBusy === siteArticle.article_id ? (
                        <Loader2 size={11} className="animate-spin" />
                      ) : (
                        <Check size={11} />
                      )}
                      回填並標記已發
                    </Button>
                  </div>
                ) : (
                  <p className="mt-2 text-[10.5px] leading-relaxed text-slate-500">
                    官網文章由總編輯在審核室回填網址；這裡可以先複製標題與摘要貼到官網。
                  </p>
                )}
              </section>
            ))}

          {/* 逐帳號清單 */}
          <section className="space-y-2">
            <h3 className="text-[12.5px] font-bold text-[#0d1a2d]">
              逐個平台發佈
              <span className="ml-1 font-normal text-slate-400">（複製文案 → 貼上 → 打勾）</span>
            </h3>

            {targets.length === 0 && (
              <p className="rounded-md border border-dashed border-slate-200 px-3 py-6 text-center text-[12px] text-slate-400">
                {groupedMode
                  ? '這個分組還沒有可發佈帳號；請到「品牌與帳號」加入帳號後重新生成分流。'
                  : '這批還沒有社媒賬號。可以到審核室確認長文，或檢查賬號分組。'}
              </p>
            )}

            {targets.map((target) => {
              const done = isDone(target);
              const key = target.id;
              const copy = target.copy_text || '';
              const expanded = expandedCopy.has(key);
              const publishedUrl = urls[key] ?? target.published_url ?? '';

              if (done) {
                return (
                  <div
                    key={target.id}
                    className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-[12px]"
                  >
                    <CheckCircle2 size={14} className="shrink-0 text-emerald-600" />
                    <span className="font-semibold text-emerald-800">
                      {socialPlatformLabel(target.platform)} @
                      {target.handle || target.display_name || '帳號'} 已發佈
                    </span>
                    {publishedUrl && /^https?:\/\//i.test(publishedUrl) && (
                      <a
                        href={publishedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 underline decoration-emerald-300 underline-offset-2"
                      >
                        查看連結 <ExternalLink size={10} />
                      </a>
                    )}
                  </div>
                );
              }

              return (
                <article
                  key={target.id}
                  className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-[0_1px_2px_rgba(13,26,45,0.04)]"
                >
                  <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10.5px] font-bold text-teal-700">
                      {socialPlatformLabel(target.platform)}
                    </span>
                    <span className="text-[11.5px] font-semibold text-[#0d1a2d]">
                      @{target.handle || target.display_name || '帳號'}
                    </span>
                    {target.display_name && target.handle && (
                      <span className="text-[10.5px] text-slate-400">{target.display_name}</span>
                    )}
                    <span className="ml-auto text-[10.5px] text-slate-400">{copy.length} 字</span>
                  </div>

                  <div
                    className={cn(
                      'whitespace-pre-wrap rounded-md bg-slate-50 px-2.5 py-2 text-[12px] leading-relaxed text-slate-700',
                      !expanded && 'line-clamp-4',
                    )}
                  >
                    {copy || '這則還沒有文案'}
                  </div>
                  {copy.length > 120 && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCopy((current) => {
                          const next = new Set(current);
                          if (next.has(key)) next.delete(key);
                          else next.add(key);
                          return next;
                        })
                      }
                      className="mt-0.5 text-[10.5px] font-semibold text-teal-700 hover:underline"
                    >
                      {expanded ? '收起文案' : '展開全部文案'}
                    </button>
                  )}

                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant={copiedId === key ? 'default' : 'outline'}
                      className={cn(
                        'h-8 gap-1.5 px-2.5 text-[11.5px]',
                        copiedId === key && 'bg-emerald-600 hover:bg-emerald-700',
                      )}
                      onClick={() => void copyText(key, copy)}
                    >
                      {copiedId === key ? <Check size={12} /> : <ClipboardCopy size={12} />}
                      {copiedId === key ? '✓ 已複製' : '① 複製文案'}
                    </Button>
                    <Input
                      value={publishedUrl}
                      onChange={(event) =>
                        setUrls((current) => ({ ...current, [key]: event.target.value }))
                      }
                      placeholder="② 貼上已發佈網址（選填）"
                      className="h-8 min-w-[160px] flex-1 text-[11.5px]"
                    />
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 gap-1 px-2.5 text-[11.5px]"
                      disabled={markingId === target.id}
                      onClick={() => void markPublished(target)}
                    >
                      {markingId === target.id ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <Check size={12} />
                      )}
                      ③ 我已發佈
                    </Button>
                  </div>
                </article>
              );
            })}
          </section>

          {/* 完成畫面 */}
          {allDone && (
            <section className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-4 text-center">
              <PartyPopper size={22} className="mx-auto text-emerald-600" />
              <p className="mt-1 text-[13.5px] font-bold text-emerald-800">這批全部發完了 🎉</p>
              <p className="mt-0.5 text-[11.5px] text-emerald-700">
                已經記在發佈紀錄裡，可以接著處理下一批。
              </p>
            </section>
          )}
        </div>

        <div className="shrink-0 border-t border-[rgba(13,26,45,0.08)] bg-white px-4 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
              <RefreshCw size={11} />
              <span className="truncate">
                標記後會即時同步；未貼網址也能先打勾，之後可在發佈紀錄補。
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {onOpenStudio && activePostId && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 px-2.5 text-[11.5px]"
                  onClick={() => onOpenStudio(activePostId)}
                >
                  回到審核室
                </Button>
              )}
              {nextPost && onNextBatch && (
                <Button
                  type="button"
                  size="sm"
                  className="h-8 gap-1 px-2.5 text-[11.5px]"
                  title={nextLabel ? `下一批：${nextLabel}` : undefined}
                  onClick={() => onNextBatch(nextPost.id)}
                >
                  處理下一批待發佈 <ArrowRight size={12} />
                </Button>
              )}
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
