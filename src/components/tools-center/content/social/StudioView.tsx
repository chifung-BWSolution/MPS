import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  ImagePlus,
  Loader2,
  Pencil,
  Send,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { contentErrorMessage } from '@/lib/contentApi';
import { can } from '@/lib/contentPermissions.ts';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';
import { formatZoneDateTime, HONG_KONG_TIME_ZONE } from '@/lib/contentFormat.ts';
import { nextPublishAtHkt, socialPlatformLabel } from '@/lib/contentSocialGenerate.ts';
import { toZoneInputValue, fromZoneInputValue } from '@/lib/contentPlanner.ts';
import {
  findSocialPost,
  groupTargetsByPlatform,
  useSocialWorkspace,
} from '@/hooks/useSocialWorkspace.ts';
import type { SocialDeskPost } from '@/hooks/useSocialDesk.ts';
import type { ContentViewProps } from '@/lib/contentNavigation.ts';
import { ContentPageHeader } from '../shell/ContentPageHeader';
import { ContentEmptyState } from '../shell/ContentEmptyState';
import { ContentStatusPill } from '../shell/ContentStatusPill';
import { ArticleBodyPreview } from '../seo/ArticleEditor';
import { socialPostStatusMeta } from './socialStatus';
import {
  mediaHasFailure,
  parseMediaManifest,
  slotImageInFlight,
  type MediaSlot,
} from '@/lib/contentDomains.ts';
import { imagePromptContext, imagePromptCopiesSource, imagePromptCopyGuard } from '@/lib/contentImagePlacement';
import { ImagePromptRewriteFields, requestImagePromptRewrite } from '../ImagePromptRewrite';
import { RegenerateContentDialog } from '../RegenerateContentDialog';

type PlatformGroup = ReturnType<typeof groupTargetsByPlatform>[number];

function sourceArticleUrl(value: string | null | undefined): string | null {
  const raw = (value || '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** 由中心向外擴散的等待動畫；生圖未完成時放在圖片正中 */
function RadialPulse() {
  return (
    <span className="relative flex size-16 items-center justify-center" aria-hidden>
      <span className="absolute inset-0 animate-ping rounded-full bg-teal-400/40" />
      <span className="absolute inset-[6px] animate-ping rounded-full bg-teal-500/35 [animation-delay:350ms]" />
      <span className="absolute inset-3 animate-ping rounded-full bg-teal-600/30 [animation-delay:700ms]" />
      <span className="relative size-2.5 rounded-full bg-teal-600 shadow-[0_0_14px_rgba(13,148,136,0.9)]" />
    </span>
  );
}

function MediaFrame({
  slot,
  busy,
  disabled,
  onGenerate,
}: {
  slot: MediaSlot;
  busy: boolean;
  disabled?: boolean;
  onGenerate: () => void;
}) {
  const ready = Boolean(slot.signed_url);
  const inFlight = busy || slotImageInFlight(slot);
  const staleGenerating = slot.status === 'generating' && !slotImageInFlight(slot);
  const label = slot.status === 'queued'
    ? '排隊中，上一張完成後自動生成'
    : inFlight
      ? '生成中'
      : '此處應為圖片';
  return (
    <button
      type="button"
      onClick={onGenerate}
      disabled={busy || disabled || inFlight}
      title={inFlight ? '圖片生成中' : ready ? '點擊重新生成這張圖' : '點擊生成圖片'}
      className={cn(
        'block w-full overflow-hidden rounded-md border text-left transition-colors',
        ready
          ? 'border-[rgba(13,26,45,0.08)] bg-slate-50'
          : 'border-dashed border-slate-300 bg-[repeating-linear-gradient(135deg,#f8fafc,#f8fafc_8px,#e2e8f0_8px,#e2e8f0_16px)] hover:border-teal-400',
        'disabled:cursor-wait',
      )}
    >
      {ready ? (
        <span className="relative block">
          <img src={slot.signed_url ?? undefined} alt={slot.alt} className="aspect-video w-full object-cover" />
          {inFlight && (
            <span className="absolute inset-0 flex items-center justify-center bg-slate-900/20">
              <RadialPulse />
            </span>
          )}
          {slot.status === 'failed' && slot.error && (
            <span className="absolute bottom-2 left-2 right-2 line-clamp-2 rounded bg-rose-700/90 px-2 py-1 text-[10.5px] text-white">{slot.error}</span>
          )}
        </span>
      ) : (
        <span className="flex aspect-video flex-col items-center justify-center gap-2 px-3 text-center">
          {inFlight ? <RadialPulse /> : <ImagePlus size={16} className="text-slate-500" />}
          <span className="text-[12px] font-semibold text-slate-700">{label}</span>
          <span className="text-[11px] text-slate-500">{slot.alt}</span>
          {slot.status === 'failed' && slot.error && (
            <span className="line-clamp-2 text-[10.5px] text-rose-700">{slot.error}</span>
          )}
          {staleGenerating && (
            <span className="line-clamp-2 text-[10.5px] text-rose-700">生圖逾時，請再試一次</span>
          )}
        </span>
      )}
    </button>
  );
}

export function StudioView({ route, navigate }: ContentViewProps) {
  const workspace = useSocialWorkspace();
  const { data, loading, error, missingSchema } = workspace;
  const post = findSocialPost(data, route.id);

  if (missingSchema) {
    return <ContentEmptyState title="功能尚未啟用" description="資料表尚未建立；請先執行 content migration。" />;
  }
  if (loading && !data) {
    return <div className="h-72 animate-pulse rounded-lg border bg-white" />;
  }
  if (error && !data) {
    return (
      <ContentEmptyState
        tone="error"
        title="讀取批次失敗"
        description={error}
        action={<Button size="sm" variant="outline" onClick={() => void workspace.refresh()}>重試</Button>}
      />
    );
  }
  if (!post) {
    return (
      <ContentEmptyState
        title="請選擇一批稿件"
        description="從進度看板點一張卡片，或先到熱點雷達產生內容。"
        action={
          <div className="flex gap-2">
            <Button size="sm" onClick={() => navigate('social', 'queue')}>進度看板</Button>
            <Button size="sm" variant="outline" onClick={() => navigate('social', 'radar')}>熱點雷達</Button>
          </div>
        }
      />
    );
  }

  return <StudioBody post={post} workspace={workspace} navigate={navigate} />;
}

interface StudioBodyProps {
  post: SocialDeskPost;
  workspace: ReturnType<typeof useSocialWorkspace>;
  navigate: ContentViewProps['navigate'];
}

function StudioBody({ post, workspace, navigate }: StudioBodyProps) {
  const { systemUser } = useAuth();
  const canWrite = can({ role: systemUser?.role ?? null }, 'write');
  const canApprove = can({ role: systemUser?.role ?? null }, 'approve');
  const { acting, mediaActing, refresh, updatePost, updateTarget, review, buildPackage, markPublished, generateMedia, regenerateContent } = workspace;
  const meta = socialPostStatusMeta(post.status);
  const groups = useMemo(() => groupTargetsByPlatform(post.targets), [post.targets]);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(post.title);
  const [bodyMd, setBodyMd] = useState(post.body_md);
  const [copies, setCopies] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [contentRegenOpen, setContentRegenOpen] = useState(false);

  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleValue, setScheduleValue] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [markOpen, setMarkOpen] = useState(false);
  const [markUrl, setMarkUrl] = useState('');
  const [pendingSlotId, setPendingSlotId] = useState<string | null>(null);
  const [promptDraft, setPromptDraft] = useState('');
  const [promptDirection, setPromptDirection] = useState('');
  const [rewritingPrompt, setRewritingPrompt] = useState(false);
  const [submittedPrompts, setSubmittedPrompts] = useState<Record<string, string>>({});
  const promptRequestRef = useRef(0);

  useEffect(() => {
    setTitle(post.title);
    setBodyMd(post.body_md);
    setEditing(false);
    setCopies({});
    setSubmittedPrompts({});
    // 只在切換批次時重置；輪詢更新不覆蓋正在編輯的內容
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post.id]);

  // 內容被重新生成／其他使用者改稿後，非編輯狀態要同步本地草稿；
  // 否則再按「編輯長文」會拿到上一版，儲存時把新內容蓋回去。
  useEffect(() => {
    if (editing) return;
    setTitle(post.title);
    setBodyMd(post.body_md);
  }, [post.title, post.body_md, editing]);

  useEffect(() => {
    setCopies((previous) => {
      const next: Record<string, string> = {};
      for (const group of groups) {
        next[group.platform] = previous[group.platform] ?? group.copyText;
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups.map((group) => `${group.platform}:${group.copyText}`).join('|')]);

  const approvable = ['pending_review', 'changes_requested'].includes(post.status);
  const deployable = ['approved', 'scheduled', 'publishing'].includes(post.status);
  const reviewBusy = acting === `review:${post.id}`;
  const packageBusy = acting === `package:${post.id}`;
  const manifest = parseMediaManifest(post.media_manifest);
  const imagePending = manifest.slots.some((slot) => slotImageInFlight(slot));
  const mediaFailed = mediaHasFailure(manifest);

  // 生圖還在排隊或生成時加密輪詢，完成後封面會自己換上，動畫也會停。
  useEffect(() => {
    if (!imagePending) return;
    const timer = window.setInterval(() => {
      void refresh();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [imagePending, refresh]);
  const retryingFailed = mediaActing.has(`media:failed:${post.id}`);
  const slotBusy = (slotId: string) => mediaActing.has(`media:${slotId}:${post.id}`);
  const mediaEditable = !['published', 'publishing', 'cancelled'].includes(post.status);
  const regeneratingContent = acting === `regenerate:${post.id}`;
  const sourceUrl = sourceArticleUrl(
    post.event_url || workspace.data?.events.find((event) => event.id === post.event_id)?.url,
  );

  const rewritePrompt = async (slotId: string, direction: string) => {
    const requestId = promptRequestRef.current + 1;
    promptRequestRef.current = requestId;
    setRewritingPrompt(true);
    try {
      const prompt = await requestImagePromptRewrite({
        markdown: editing ? bodyMd : post.body_md,
        slotId,
        title: post.title,
        direction,
        postId: post.id,
      });
      if (promptRequestRef.current !== requestId) return;
      setPromptDraft(prompt);
    } catch (error) {
      if (promptRequestRef.current !== requestId) return;
      toast.error(contentErrorMessage(error));
    } finally {
      if (promptRequestRef.current === requestId) setRewritingPrompt(false);
    }
  };

  const openRegenerate = (slotId: string) => {
    const slot = manifest.slots.find((item) => item.id === slotId);
    setPromptDraft(slot?.prompt?.trim() || submittedPrompts[slotId] || '');
    setPromptDirection('');
    setPendingSlotId(slotId);
  };

  const closePromptDialog = () => {
    promptRequestRef.current += 1;
    setRewritingPrompt(false);
    setPendingSlotId(null);
  };

  const confirmRegenerate = () => {
    if (!pendingSlotId) return;
    const slotId = pendingSlotId;
    const prompt = promptDraft.trim();
    const context = imagePromptContext(editing ? bodyMd : post.body_md, slotId, post.title);
    if (context.anchor === 'missing') {
      toast.error('找不到這張內文圖的插入位置，不能改用文章開頭');
      return;
    }
    if (imagePromptCopiesSource(prompt, imagePromptCopyGuard(context))) {
      toast.error('提示詞不能直接貼上正文，請先按「重新生成 Prompt」');
      return;
    }
    setSubmittedPrompts((previous) => ({ ...previous, [slotId]: prompt }));
    setPendingSlotId(null);
    void generateMedia(post.id, { slotId, prompt }).catch((thrown) => {
      toast.error(thrown instanceof Error ? thrown.message : '生成圖片失敗');
    });
  };

  const openContentRegenerate = () => {
    if (!canWrite) {
      toast.error('你的角色沒有重新生成內容的權限。');
      return;
    }
    if (editing) {
      toast.info('請先儲存或取消編輯，再重新生成內容。');
      return;
    }
    if (!mediaEditable) {
      toast.info('已發佈或已取消的批次不能重新生成內容。');
      return;
    }
    setContentRegenOpen(true);
  };

  const submitContentRegenerate = async (direction: string) => {
    try {
      const result = await regenerateContent(post.id, direction || undefined);
      // 右欄的 textarea 有自己的本地 state；用回應的新文案直接覆蓋，
      // 避免下一次 groups 同步時把舊文案保留成「使用者未儲存的編輯」。
      if (result.copies && Object.keys(result.copies).length > 0) {
        setCopies(result.copies);
      }
      const labels = result.platforms.map((platform) => socialPlatformLabel(platform));
      const description = !result.post_updated
        ? '社媒稿已發佈，平台文案保持不變。'
        : labels.length > 0
          ? `長文與 ${labels.length} 個平台文案已更新：${labels.join('、')}。`
          : '長文已更新；這批尚未綁定平台帳號。';
      toast.success('已重新生成內容', { description });
      setContentRegenOpen(false);
    } catch (thrown) {
      toast.error(contentErrorMessage(thrown));
    }
  };

  const saveArticle = async () => {
    if (!title.trim() || !bodyMd.trim()) {
      toast.error('標題與正文不可空白');
      return;
    }
    try {
      await updatePost(post.id, { title: title.trim(), body_md: bodyMd });
      toast.success('已儲存長文');
      setEditing(false);
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '儲存失敗');
    }
  };

  const saveCopy = async (group: PlatformGroup) => {
    const text = (copies[group.platform] ?? '').trim();
    if (!text) {
      toast.error('文案不可空白');
      return;
    }
    try {
      for (const target of group.targets) {
        await updateTarget(target.id, text);
      }
      toast.success(`${socialPlatformLabel(group.platform)} 文案已更新`);
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '更新文案失敗');
    }
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 1600);
      toast.success('已複製');
    } catch {
      toast.error('瀏覽器阻擋了剪貼簿，請手動選取複製');
    }
  };

  const openSchedule = () => {
    const suggested = post.scheduled_at ?? nextPublishAtHkt();
    setScheduleValue(toZoneInputValue(suggested, HONG_KONG_TIME_ZONE));
    setScheduleOpen(true);
  };

  const submitSchedule = async () => {
    const iso = fromZoneInputValue(scheduleValue, HONG_KONG_TIME_ZONE);
    if (!iso) {
      toast.error('請選擇有效的時間');
      return;
    }
    try {
      await review(post.id, 'approve', { scheduledAt: iso });
      setScheduleOpen(false);
      toast.success('已批准並排期');
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '批准失敗');
    }
  };

  const submitReject = async () => {
    try {
      await review(post.id, 'reject', { reason: rejectReason.trim() || undefined });
      setRejectOpen(false);
      setRejectReason('');
      toast.success('已退回修改');
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '退回失敗');
    }
  };

  const downloadPackage = async () => {
    try {
      const result = await buildPackage(post.id);
      window.open(result.signed_url, '_blank', 'noopener,noreferrer');
      toast.success(`已產生內容包 ${result.filename}`);
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '產生內容包失敗');
    }
  };

  const submitMarkAll = async () => {
    try {
      await markPublished(post.id, undefined, markUrl.trim() || undefined);
      setMarkOpen(false);
      setMarkUrl('');
      toast.success('已標記全部帳號為已發佈');
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '標記失敗');
    }
  };

  return (
    <div className="space-y-4">
      <ContentPageHeader
        eyebrow={
          <button
            type="button"
            onClick={() => navigate('social', 'queue')}
            className="inline-flex items-center gap-1 hover:text-teal-700"
          >
            <ArrowLeft size={12} /> 進度看板
          </button>
        }
        title={post.title || '（未命名批次）'}
        subtitle={`${post.group_name ?? '全品牌組'} · 熱點：${post.event_title || '—'}`}
        meta={
          <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-muted-foreground">
            <ContentStatusPill label={meta.label} tone={meta.tone} />
            <span>{post.scheduled_at ? `排定 ${formatZoneDateTime(post.scheduled_at, HONG_KONG_TIME_ZONE)}` : '未排期'}</span>
            <span>· {post.targets.length} 個帳號</span>
            <span>
              · {post.generator === 'gemini' || post.generator === 'grok' ? 'AI 生成' : '模板草稿'}
            </span>
          </div>
        }
        actions={
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={!sourceUrl}
            title={sourceUrl ? '打開這篇用來參考、洗稿的原文' : '這篇沒有參考來源連結'}
            asChild={Boolean(sourceUrl)}
          >
            {sourceUrl ? (
              <a href={sourceUrl} target="_blank" rel="noopener noreferrer">
                <ArrowUpRight size={13} /> 參考來源
              </a>
            ) : (
              <>
                <ArrowUpRight size={13} /> 參考來源
              </>
            )}
          </Button>
        }
      />

      {mediaFailed && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12.5px] text-rose-800">
          <span className="font-semibold">該文章有媒體生成失敗，請檢查模型。</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 border-rose-200 bg-white text-[11.5px] text-rose-700 hover:bg-rose-100"
            disabled={!!acting}
            onClick={() => {
              void generateMedia(post.id, { failedOnly: true }).catch((thrown) => {
                toast.error(thrown instanceof Error ? thrown.message : '重新生成失敗');
              });
            }}
          >
            {retryingFailed ? <Loader2 size={12} className="animate-spin" /> : <ImagePlus size={12} />}
            重新生成媒體
          </Button>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(320px,1fr)]">
        <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-4 shadow-card">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-[13px] font-bold text-[#0d1a2d]">
              <FileText size={14} className="text-teal-600" /> 站內長文
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2 text-[11.5px]"
                disabled={!canApprove}
                onClick={() => setEditing((current) => !current)}
                title={canApprove ? '編輯社媒長文' : '只有總編輯／管理層可以修改社媒長文'}
              >
                <Pencil size={12} /> {editing ? '取消編輯' : '編輯長文'}
              </Button>
              {canWrite && (
                <Button
                  type="button"
                  className="h-9 gap-2 bg-[#0D9488] px-4 text-white hover:bg-[#0b8076]"
                  disabled={!!acting || regeneratingContent || editing || !mediaEditable}
                  onClick={openContentRegenerate}
                  title={
                    !mediaEditable
                      ? '已發佈或已取消的批次不能重新生成內容'
                      : editing
                        ? '請先儲存或取消編輯，再重新生成內容'
                        : '用同一個熱點重寫這篇長文，並一併重寫各平台導流文案'
                  }
                >
                  {regeneratingContent ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                  內容重新生成
                </Button>
              )}
            </div>
          </div>
          {editing ? (
            <div className="space-y-2">
              <Input value={title} onChange={(event) => setTitle(event.target.value)} className="h-9 bg-white text-[14px] font-semibold" />
              <Textarea
                value={bodyMd}
                onChange={(event) => setBodyMd(event.target.value)}
                className="min-h-[420px] bg-white font-mono text-[12.5px]"
              />
              <div className="flex justify-end">
                <Button size="sm" onClick={() => void saveArticle()}>
                  儲存變更
                </Button>
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-[820px]">
              <MediaFrame
                slot={manifest.slots[0]}
                busy={slotBusy(manifest.slots[0].id) || (retryingFailed && manifest.slots[0].status === 'failed')}
                disabled={slotBusy(manifest.slots[0].id) || !mediaEditable}
                onGenerate={() => openRegenerate(manifest.slots[0].id)}
              />
              <h1 className="mt-3 text-[24px] font-bold leading-snug text-[#0d1a2d]">{post.title}</h1>
              <div className="mt-3 text-[14px] leading-7 text-[#1f2937]">
                <ArticleBodyPreview
                  markdown={post.body_md}
                  assetUrls={Object.fromEntries(
                    manifest.slots.filter((slot) => slot.asset_id).map((slot) => [slot.asset_id, slot.signed_url]),
                  )}
                  onImageClick={mediaEditable ? openRegenerate : undefined}
                />
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {manifest.slots.filter((slot) => slot.role === 'inline' && !(post.body_md || '').includes(`mps-asset:${slot.id}:`)).map((slot) => (
                  <MediaFrame
                    key={slot.id}
                    slot={slot}
                    busy={slotBusy(slot.id) || (retryingFailed && slot.status === 'failed')}
                    disabled={slotBusy(slot.id) || !mediaEditable}
                    onGenerate={() => openRegenerate(slot.id)}
                  />
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="space-y-3">
          <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
            <h2 className="mb-2 text-[13px] font-bold text-[#0d1a2d]">平台導流文案</h2>
            {groups.length === 0 ? (
              <p className="text-[11.5px] text-muted-foreground">這批尚未綁定帳號。</p>
            ) : (
              <div className="space-y-2.5">
                {groups.map((group) => {
                  const key = `${post.id}:${group.platform}`;
                  return (
                    <div key={group.platform} className="rounded-md border border-[rgba(13,26,45,0.08)] bg-[#fbfdff] p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-bold text-[#0d1a2d]">
                          {socialPlatformLabel(group.platform)}
                          <span className="ml-1 font-normal text-slate-400">{group.targets.length} 個帳號</span>
                        </span>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 px-1.5 text-[10.5px]"
                            onClick={() => void copyText(key, copies[group.platform] ?? group.copyText)}
                          >
                            {copied === key ? <Check size={11} /> : <Copy size={11} />}
                            {copied === key ? '已複製' : '複製'}
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-6 px-1.5 text-[10.5px]"
                            disabled={!!acting}
                            onClick={() => void saveCopy(group)}
                          >
                            儲存文案
                          </Button>
                        </div>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {group.targets.map((target) => (
                          <span
                            key={target.id}
                            className="rounded border border-[rgba(13,26,45,0.08)] bg-white px-1.5 py-[1px] text-[10.5px] text-slate-600"
                          >
                            @{target.handle || '—'}
                            {target.status === 'published' && (
                              <span className="ml-1 text-teal-700">已發</span>
                            )}
                          </span>
                        ))}
                      </div>
                      <Textarea
                        value={copies[group.platform] ?? group.copyText}
                        onChange={(event) =>
                          setCopies((previous) => ({ ...previous, [group.platform]: event.target.value }))
                        }
                        className="mt-1.5 min-h-[110px] bg-white text-[12px]"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
            <h2 className="mb-2 text-[13px] font-bold text-[#0d1a2d]">帳號狀態</h2>
            <ul className="space-y-1">
              {post.targets.map((target) => (
                <li key={target.id} className="flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="truncate text-slate-600">
                    {socialPlatformLabel(target.platform)} · @{target.handle || '—'}
                  </span>
                  <span className={cn('shrink-0 text-[10.5px]', target.status === 'published' ? 'text-teal-700' : 'text-slate-400')}>
                    {target.status === 'published' ? '已發佈' : '待發'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>

      <div className="sticky bottom-2 z-10 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
        <div className="text-[11.5px] text-muted-foreground">
          {approvable
            ? '通過後會排入發佈佇列；未批准前不會上線。'
            : deployable
              ? '內容包可交付人工貼上；貼好後回 MPS 標記已發。'
              : '這批已完成，可回去看其他批次。'}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {approvable && canApprove && (
            <>
              <Button variant="outline" size="sm" onClick={() => setRejectOpen(true)} disabled={!!acting}>
                <XCircle size={13} /> 退回修改
              </Button>
              <Button size="sm" className="gap-1.5" onClick={openSchedule} disabled={reviewBusy}>
                {reviewBusy ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                通過並排期
              </Button>
            </>
          )}
          {deployable && (
            <>
              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => void downloadPackage()} disabled={packageBusy}>
                {packageBusy ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                下載內容包
              </Button>
              <Button size="sm" className="gap-1.5" onClick={() => setMarkOpen(true)} disabled={!!acting}>
                <Check size={13} /> 標記全部已發
              </Button>
            </>
          )}
          {post.status === 'published' && post.targets[0]?.published_url && (
            <a
              href={post.targets[0].published_url}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1 text-[12px] text-teal-700 hover:underline"
            >
              <ExternalLink size={12} /> 已發佈連結
            </a>
          )}
        </div>
      </div>

      <Dialog open={scheduleOpen} onOpenChange={setScheduleOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>通過並排期</DialogTitle>
            <DialogDescription>選一個香港時間；到點前仍可在日曆改期。</DialogDescription>
          </DialogHeader>
          <Input
            type="datetime-local"
            value={scheduleValue}
            onChange={(event) => setScheduleValue(event.target.value)}
            className="h-10 bg-white text-[13px]"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setScheduleOpen(false)}>取消</Button>
            <Button onClick={() => void submitSchedule()} disabled={reviewBusy}>確認批准</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>退回修改</DialogTitle>
            <DialogDescription>寫下原因，下一輪編輯會看到。</DialogDescription>
          </DialogHeader>
          <Textarea
            value={rejectReason}
            onChange={(event) => setRejectReason(event.target.value)}
            placeholder="例如：第二段需要更具體的例子"
            className="min-h-[90px] bg-white text-[13px]"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRejectOpen(false)}>取消</Button>
            <Button onClick={() => void submitReject()} disabled={reviewBusy}>確認退回</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={markOpen} onOpenChange={setMarkOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>標記全部已發</DialogTitle>
            <DialogDescription>貼上已發佈的連結（可留空）；標記後這批會進「已發佈」。</DialogDescription>
          </DialogHeader>
          <Input
            value={markUrl}
            onChange={(event) => setMarkUrl(event.target.value)}
            placeholder="https://www.instagram.com/p/…"
            className="h-9 bg-white text-[13px]"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setMarkOpen(false)}>取消</Button>
            <Button onClick={() => void submitMarkAll()} disabled={!!acting}>確認標記</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={pendingSlotId !== null} onOpenChange={(open) => { if (!open) closePromptDialog(); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>重新生成圖片？</DialogTitle>
            <DialogDescription>這裡是上次用來生圖的提示詞。新提示詞用中文寫畫面。送出後關掉視窗，生圖仍會繼續，完成後自動換上新圖。</DialogDescription>
          </DialogHeader>
          <ImagePromptRewriteFields
            direction={promptDirection}
            onDirection={setPromptDirection}
            onRewrite={() => { if (pendingSlotId) void rewritePrompt(pendingSlotId, promptDirection); }}
            rewriting={rewritingPrompt}
            prompt={promptDraft}
            onPrompt={setPromptDraft}
            imageBusy={pendingSlotId ? slotBusy(pendingSlotId) : false}
          />
          <DialogFooter>
            <Button variant="ghost" onClick={closePromptDialog}>關閉</Button>
            <Button onClick={confirmRegenerate} disabled={(pendingSlotId ? slotBusy(pendingSlotId) : false) || rewritingPrompt || !promptDraft.trim()}>重新生成</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <RegenerateContentDialog
        open={contentRegenOpen}
        onOpenChange={setContentRegenOpen}
        busy={regeneratingContent}
        platforms={groups.map((group) => group.platform)}
        onConfirm={submitContentRegenerate}
      />
    </div>
  );
}
