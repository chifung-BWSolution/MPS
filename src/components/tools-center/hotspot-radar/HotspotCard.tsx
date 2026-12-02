import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  Flame,
  Heart,
  ListOrdered,
  Play,
  RotateCcw,
  ShieldQuestion,
  Star,
  StickyNote,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  HOTSPOT_AD_LONG_RUNNING_DAYS,
  HOTSPOT_KIND_LABEL,
  HOTSPOT_RELATIVE_HEAT_MIN,
  safeExternalUrl,
} from '@/lib/hotspotRadar';
import {
  HOTSPOT_VERDICT_LABEL,
  boardCategoryPath,
  buildMaterialCard,
  engagementDisplay,
  effectiveVerdict,
  type VelocityResult,
} from '@/lib/hotspotEditorial';
import { cn } from '@/lib/utils';
import type {
  HotspotBoardRow,
  HotspotFavoriteStatus,
  HotspotFeedItem,
  HotspotMediaType,
  HotspotVerdict,
} from '@/types/hotspotRadar';

const PLATFORM_LABEL = {
  instagram: 'IG',
  facebook: 'FB',
  threads: 'Threads',
  youtube: 'YouTube',
} as const;

const MEDIA_LABEL: Record<HotspotMediaType, string> = {
  reel: 'Reel',
  video: '影片',
  image: '圖文',
  carousel: '輪播',
  ad: '廣告',
  unknown: '內容',
};

const VERDICT_STYLE: Record<HotspotVerdict, string> = {
  publishable: 'border-teal-200 bg-teal-50 text-teal-700',
  needs_evidence: 'border-amber-200 bg-amber-50 text-amber-700',
  excluded: 'border-slate-200 bg-slate-100 text-slate-600',
};

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return '時間不詳';
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '時間不詳';
  const diff = Date.now() - time;
  if (diff < 60_000) return '剛剛';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes} 分鐘前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小時前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  if (days < 365) return `${Math.floor(days / 30)} 個月前`;
  return `${Math.floor(days / 365)} 年前`;
}

function kindLabel(kind: HotspotFeedItem['source_kind']): string {
  return HOTSPOT_KIND_LABEL[kind];
}

function formatCompact(value: number): string {
  const rounded = Math.max(0, Math.round(value));
  return rounded >= 10_000 ? `${Math.round(rounded / 1000) / 10} 萬` : rounded.toLocaleString('en-US');
}

/**
 * IG 縮圖代理 URL（不存檔）：瀏覽器直連 IG 偶爾會被熱鏈／限流擋成非圖片，
 * 改由我們 Edge Function 即時取圖轉發（回應有 6 小時 cache，重看不打函數）。
 */
function proxyImageUrl(code: string | null | undefined): string | null {
  if (!code || !/^[A-Za-z0-9_-]{5,40}$/.test(code)) return null;
  try {
    const env = (import.meta as ImportMeta & { env?: { VITE_SUPABASE_URL?: string } }).env;
    const base = (env?.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
    return base ? `${base}/functions/v1/hotspot-image?code=${encodeURIComponent(code)}&size=m` : null;
  } catch {
    return null;
  }
}

export function HotspotCard({
  item,
  boards,
  velocity,
  canWrite,
  busy,
  onFavorite,
  onUnfavorite,
  onEditNote,
  onReview,
}: {
  item: HotspotFeedItem;
  boards?: readonly HotspotBoardRow[];
  /** 兩次可比觀測算出的日內增速；null＝觀測不足，不顯示 */
  velocity?: VelocityResult | null;
  canWrite: boolean;
  busy: boolean;
  onFavorite: (itemId: string, status: HotspotFavoriteStatus) => void;
  onUnfavorite: (itemId: string) => void;
  onEditNote: (item: HotspotFeedItem) => void;
  onReview: (itemId: string, verdict: HotspotVerdict | null) => void;
}) {
  const [thumbnailBroken, setThumbnailBroken] = useState(false);
  const [thumbIndex, setThumbIndex] = useState(0);
  const [expanded, setExpanded] = useState(false);

  const favorite = item.favorite;
  const verdict = effectiveVerdict(item);
  const engagement = engagementDisplay(item);
  const isAd = item.source_kind === 'ad_keyword';
  const isHot = isAd
    ? (item.ad_active_days ?? 0) >= HOTSPOT_AD_LONG_RUNNING_DAYS
    : item.platform !== 'instagram' &&
      item.raw?.engagement_available !== false &&
      (item.relative_heat ?? 0) >= HOTSPOT_RELATIVE_HEAT_MIN;
  const repostCount = item.repost_count ?? 1;
  const postedAt = item.first_posted_at || item.posted_at;
  const points = item.verified_points ?? [];
  const outline = item.outline ?? [];
  const questions = item.open_questions ?? [];
  const evidence = item.evidence ?? [];
  const reviewed = item.reviewed_verdict != null;
  const caption = item.caption_translated || item.caption;

  const thumbCandidates = (() => {
    const list: string[] = [];
    const push = (value: unknown) => {
      const safe = typeof value === 'string' ? safeExternalUrl(value) : null;
      if (safe && !list.includes(safe)) list.push(safe);
    };
    push(item.thumbnail_url);
    const providerName = String(item.raw?.provider ?? '');
    if (item.source_kind === 'account' && item.external_id && ['ig_rss', 'apify'].includes(providerName)) {
      push(proxyImageUrl(item.external_id));
      push(`https://www.instagram.com/p/${item.external_id}/media/?size=l`);
    }
    push(item.raw?.cdn_image);
    return list;
  })();
  const thumbSrc = thumbCandidates[thumbIndex] ?? null;
  const href = safeExternalUrl(item.url);

  const toggleStatus = (status: HotspotFavoriteStatus) => {
    if (!canWrite || busy) return;
    if (favorite?.status === status) {
      onUnfavorite(item.id);
      return;
    }
    onFavorite(item.id, status);
  };

  const copyMaterial = async () => {
    const text = buildMaterialCard(item);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        toast.success('已複製素材卡');
        return;
      }
      throw new Error('clipboard unavailable');
    } catch {
      toast.error('瀏覽器不允許複製，請長按選取卡片文字');
    }
  };

  return (
    <article
      className={cn(
        'flex flex-col overflow-hidden rounded-lg border bg-white shadow-card transition-shadow hover:shadow-card-hover',
        verdict === 'excluded' ? 'border-slate-200' : 'border-[rgba(13,26,45,0.08)]',
      )}
    >
      <div className="flex items-start gap-3 p-3">
        <div className="h-[72px] w-[56px] shrink-0 overflow-hidden rounded bg-slate-100">
          {thumbSrc && !thumbnailBroken ? (
            <img
              src={thumbSrc}
              alt={item.caption ?? item.author_handle ?? '熱門內容'}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
              onError={() => {
                if (thumbIndex + 1 < thumbCandidates.length) setThumbIndex(thumbIndex + 1);
                else setThumbnailBroken(true);
              }}
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-slate-400">
              <Play size={16} />
              <span className="text-[10px]">{MEDIA_LABEL[item.media_type]}</span>
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-semibold',
                VERDICT_STYLE[verdict],
              )}
              title={item.verdict_reason ?? ''}
            >
              {verdict === 'publishable' ? (
                <CheckCircle2 size={11} />
              ) : verdict === 'needs_evidence' ? (
                <ShieldQuestion size={11} />
              ) : (
                <XCircle size={11} />
              )}
              {HOTSPOT_VERDICT_LABEL[verdict]}
            </span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-600">
              {PLATFORM_LABEL[item.platform]} · {kindLabel(item.source_kind)}
            </span>
            {item.board_slug && (
              <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10.5px] font-medium text-teal-700">
                {boardCategoryPath(boards ?? [], item.board_slug).join(' › ') || item.board_slug}
              </span>
            )}
            {item.backfilled && (
              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10.5px] font-medium text-indigo-700">
                補收
              </span>
            )}
            {repostCount > 1 && (
              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10.5px] font-medium text-indigo-700">
                同源轉載 {repostCount}
              </span>
            )}
            {isHot && (
              <span className="inline-flex items-center gap-0.5 rounded bg-rose-600 px-1.5 py-0.5 text-[10.5px] font-semibold text-white">
                <Flame size={10} />
                {isAd ? '長投爆款' : '爆款'}
              </span>
            )}
            {reviewed && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10.5px] font-medium text-amber-800">
                已人工更正
              </span>
            )}
          </div>

          <h3 className="mt-1.5 line-clamp-2 text-[14px] font-semibold leading-snug text-[#0d1a2d]">
            {item.draft_title || (
              <span className="text-muted-foreground">
                {item.gate_version ? '尚未擬題' : '尚未判讀'}
              </span>
            )}
          </h3>

          {item.subject && (
            <p className="mt-1 text-[11.5px] text-slate-600">
              <span className="font-medium text-slate-500">對象：</span>
              {item.subject}
            </p>
          )}
          {item.reader_question && (
            <p className="mt-0.5 line-clamp-2 text-[11.5px] text-slate-600">
              <span className="font-medium text-slate-500">讀者問題：</span>
              {item.reader_question}
            </p>
          )}
          {caption && (
            <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-muted-foreground">
              {caption}
            </p>
          )}
        </div>
      </div>

      {item.verdict_reason && (
        <p
          className={cn(
            'mx-3 mb-2 rounded px-2 py-1 text-[11px] leading-relaxed',
            verdict === 'publishable'
              ? 'bg-teal-50 text-teal-800'
              : verdict === 'needs_evidence'
                ? 'bg-amber-50 text-amber-800'
                : 'bg-slate-50 text-slate-600',
          )}
        >
          {item.verdict_reason}
        </p>
      )}

      {points.length > 0 && (
        <div className="mx-3 mb-2">
          <div className="mb-0.5 text-[11px] font-semibold text-slate-500">已核實要點</div>
          <ul className="space-y-0.5">
            {(expanded ? points : points.slice(0, 2)).map((point, index) => (
              <li key={`${point.point}-${index}`} className="text-[11.5px] leading-relaxed text-slate-700">
                · {point.point}
                {point.evidence && (
                  <span className="text-slate-400">（原文：{point.evidence}）</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {expanded && outline.length > 0 && (
        <div className="mx-3 mb-2">
          <div className="mb-0.5 flex items-center gap-1 text-[11px] font-semibold text-slate-500">
            <ListOrdered size={11} />
            文章骨架
          </div>
          <ol className="list-inside list-decimal space-y-0.5">
            {outline.map((section, index) => (
              <li key={`${section.heading}-${index}`} className="text-[11.5px] leading-relaxed text-slate-700">
                {section.heading}
                {section.points.length > 0 && (
                  <span className="text-slate-500">：{section.points.join('；')}</span>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}

      {questions.length > 0 && (
        <div className="mx-3 mb-2 flex items-start gap-1.5 rounded bg-amber-50 px-2 py-1.5 text-[11px] leading-relaxed text-amber-800">
          <AlertTriangle size={12} className="mt-0.5 shrink-0" />
          <div>
            <span className="font-semibold">待查：</span>
            {questions.join('；')}
          </div>
        </div>
      )}

      <div className="mt-auto space-y-2 p-3 pt-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
          <span>{formatRelativeTime(postedAt)}</span>
          <span>· 發現 {formatRelativeTime(item.first_seen_at)}</span>
          {item.gate_at && <span>· 判讀 {formatRelativeTime(item.gate_at)}</span>}
          {isAd ? (
            <span className="font-medium text-amber-700">
              投放 {item.ad_active_days ?? 0} 天{item.ad_status === 'active' ? '（進行中）' : ''}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1">
              {engagement.available ? (
                <>
                  {engagement.metric === 'views' ? (
                    <Play size={11} className="text-slate-400" />
                  ) : (
                    <Heart size={11} className="text-rose-400" />
                  )}
                  {engagement.label}
                </>
              ) : (
                <span className="text-slate-400" title="來源沒有提供互動數">
                  互動：未提供
                </span>
              )}
            </span>
          )}
          {item.evidence.length > 0 && (
            <span className="inline-flex items-center gap-1">
              · 證據 {evidence.length}
            </span>
          )}
          {item.rising_evidence && (
            <span className="text-teal-700">
              升溫依據（香港時間）{' '}
              {[
                [item.rising_evidence.first_at, item.rising_evidence.first_likes],
                [item.rising_evidence.middle_at, item.rising_evidence.middle_likes],
                [item.rising_evidence.last_at, item.rising_evidence.last_likes],
              ].map(([at, likes]) =>
                new Date(at).toLocaleString('zh-HK', { timeZone: 'Asia/Hong_Kong', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' ' + likes + ' 讚'
              ).join(' → ')}
            </span>
          )}
          {velocity && !item.rising_evidence && (
            <span className="inline-flex items-center gap-1 text-teal-700">
              · 增速 +{formatCompact(velocity.per_hour)}／小時（{velocity.hours} 小時兩次觀測）
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant={favorite?.status === 'saved' ? 'default' : 'outline'}
            className={cn(
              'h-7 shrink-0 gap-1 px-2 text-[11.5px]',
              favorite?.status === 'saved' && 'bg-teal-600 text-white hover:bg-teal-700',
            )}
            disabled={!canWrite || busy}
            onClick={() => toggleStatus('saved')}
            title={canWrite ? '收藏' : '需要文案／市場推廣／管理層等角色'}
          >
            <Star size={12} />
            {favorite?.status === 'saved' ? '已收藏' : '收藏'}
          </Button>
          <Button
            size="sm"
            variant={favorite?.status === 'used' ? 'default' : 'ghost'}
            className={cn(
              'h-7 shrink-0 gap-1 px-2 text-[11.5px]',
              favorite?.status === 'used' && 'bg-slate-800 text-white hover:bg-slate-900',
            )}
            disabled={!canWrite || busy}
            onClick={() => toggleStatus('used')}
          >
            已用
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 shrink-0 gap-1 px-2 text-[11.5px] text-slate-500"
            disabled={!canWrite || busy}
            onClick={() => onEditNote(item)}
            title="加備註"
          >
            <StickyNote size={12} />
            備註
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 shrink-0 gap-1 px-2 text-[11.5px] text-slate-500"
            onClick={() => void copyMaterial()}
            title="複製擬題、要點、骨架、證據與待查事項"
          >
            <Copy size={12} />
            複製素材卡
          </Button>

          {canWrite ? (
            <Select
              value={verdict}
              onValueChange={(value) => {
                if (value === 'restore') onReview(item.id, null);
                else onReview(item.id, value as HotspotVerdict);
              }}
            >
              <SelectTrigger className="ml-auto h-7 w-[112px] text-[11.5px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="publishable">可開稿</SelectItem>
                <SelectItem value="needs_evidence">待補</SelectItem>
                <SelectItem value="excluded">排除</SelectItem>
                <SelectItem value="restore">
                  <span className="inline-flex items-center gap-1">
                    <RotateCcw size={11} />
                    還原判讀
                  </span>
                </SelectItem>
              </SelectContent>
            </Select>
          ) : null}

          <a
            href={href ?? undefined}
            target="_blank"
            rel="noreferrer noopener"
            className={cn(
              'inline-flex h-7 shrink-0 items-center gap-1 rounded border border-[rgba(13,26,45,0.08)] px-2 text-[11.5px] text-slate-600 hover:border-teal-600 hover:text-teal-700',
              !href && 'pointer-events-none opacity-50',
            )}
            title="開原帖"
          >
            <ExternalLink size={12} />
            原帖
          </a>
        </div>

        {favorite?.note && (
          <p className="rounded bg-amber-50 px-2 py-1 text-[11px] leading-relaxed text-amber-800">
            {favorite.note}
          </p>
        )}

        {item.review_note && (
          <p className="rounded bg-slate-50 px-2 py-1 text-[11px] leading-relaxed text-slate-600">
            更正備註：{item.review_note}
          </p>
        )}

        {(points.length > 2 || outline.length > 0) && (
          <button
            type="button"
            className="text-[11px] text-teal-700 underline-offset-2 hover:underline"
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? '收起要點與骨架' : '展開要點與骨架'}
          </button>
        )}
      </div>
    </article>
  );
}
