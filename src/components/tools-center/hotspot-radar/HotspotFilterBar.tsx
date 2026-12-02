import { Activity, Flame } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { HotspotBoardRow, HotspotSortKey } from '@/types/hotspotRadar';
import { cn } from '@/lib/utils';
import {
  HOTSPOT_VIEW_TABS,
  boardDomainOptions,
  isRankView,
  type HotspotFeedCounts,
  type HotspotFilters,
} from '@/lib/hotspotFeed';

export type { HotspotFilters } from '@/lib/hotspotFeed';
export { DEFAULT_FILTERS } from '@/lib/hotspotFeed';

const SORT_LABEL: Record<HotspotSortKey, string> = {
  composite: '綜合',
  engagement: '熱度總量',
  relative: '相對熱度',
  newest: '最新',
  ad_days: '廣告投放天數',
};

function viewHint(filters: HotspotFilters): string {
  if (filters.view === 'today') {
    return '每日選題須符合領域、可開稿，並有同一原帖三次實測，顯示最近一段時間的讚數增長加快。';
  }
  if (filters.view === 'recent') {
    return `近 ${Math.max(7, filters.days)} 日可開稿。移走待查事項後仍然成立，才算可開稿。`;
  }
  if (filters.view === 'needs_evidence') {
    return '待補＝有選題價值但缺一項材料；每張卡都寫明缺哪一項。';
  }
  if (filters.view === 'ungated') {
    return '這裡可查看已抓到的原帖。按「篩選可寫選題」，找出有足夠材料的貼文。';
  }
  if (filters.view === 'excluded') {
    return '排除＝題材不相關、沒有具體內容或原帖對不上。保留這個分頁是為了核對錯殺。';
  }
  return '收藏＝團隊共享的素材庫；規則重跑不會改動你的收藏與更正。';
}

export function HotspotFilterBar({
  filters,
  counts,
  boards,
  onChange,
  onShowSources,
}: {
  filters: HotspotFilters;
  counts: HotspotFeedCounts | null;
  boards: readonly HotspotBoardRow[];
  onChange: (patch: Partial<HotspotFilters>) => void;
  onShowSources: () => void;
}) {
  const domains = boardDomainOptions(boards);
  const rankMode = isRankView(filters);
  const chronologicalOnly = filters.platform === 'instagram';
  const sortKeys = (Object.keys(SORT_LABEL) as HotspotSortKey[]).filter((key) => {
    if (chronologicalOnly) return key === 'newest';
    if (filters.platform === 'facebook') return key === 'ad_days' || key === 'newest';
    return true;
  });
  if (!sortKeys.includes(filters.sort)) sortKeys.push(filters.sort);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {HOTSPOT_VIEW_TABS.map((tab) => {
          const active = filters.view === tab.id;
          const count = counts ? (counts[tab.id] ?? 0) : null;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChange({ view: tab.id })}
              className={cn(
                'rounded-full border px-2.5 py-1 text-[12px] transition-colors',
                active
                  ? 'border-teal-600 bg-teal-600 text-white'
                  : 'border-border bg-white text-muted-foreground hover:text-foreground',
              )}
            >
              {tab.label}
              <span className={cn('ml-1 tabular-nums', active ? 'text-white/80' : 'opacity-70')}>
                {count === null ? '–' : count}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onShowSources}
          className="ml-auto inline-flex items-center gap-1 rounded-full border border-border bg-white px-2.5 py-1 text-[12px] text-muted-foreground hover:text-foreground"
        >
          <Activity size={12} />
          來源狀態
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select value={filters.board} onValueChange={(value) => onChange({ board: value })}>
          <SelectTrigger className="h-8 w-[210px] text-[12px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {domains.map((domain) => (
              <SelectItem key={domain.slug} value={domain.slug}>
                {domain.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={filters.platform}
          onValueChange={(value) => onChange({ platform: value as HotspotFilters['platform'] })}
        >
          <SelectTrigger className="h-8 w-[132px] text-[12px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部平台</SelectItem>
            <SelectItem value="youtube">YouTube</SelectItem>
            <SelectItem value="threads">Threads</SelectItem>
            <SelectItem value="instagram">Instagram（無互動數）</SelectItem>
            <SelectItem value="facebook">Facebook</SelectItem>
          </SelectContent>
        </Select>

        <Select
          value={String(filters.days)}
          onValueChange={(value) => onChange({ days: Number(value) as HotspotFilters['days'] })}
        >
          <SelectTrigger className="h-8 w-[104px] text-[12px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="1">24 小時</SelectItem>
            <SelectItem value="7">近 7 天</SelectItem>
            <SelectItem value="30">近 30 天</SelectItem>
            <SelectItem value="90">近 90 天</SelectItem>
          </SelectContent>
        </Select>

        <Select
          value={filters.media}
          onValueChange={(value) => onChange({ media: value as HotspotFilters['media'] })}
        >
          <SelectTrigger className="h-8 w-[104px] text-[12px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部媒體</SelectItem>
            <SelectItem value="reel">Reel</SelectItem>
            <SelectItem value="video">影片</SelectItem>
            <SelectItem value="image">圖文</SelectItem>
            <SelectItem value="carousel">輪播</SelectItem>
            <SelectItem value="ad">廣告</SelectItem>
          </SelectContent>
        </Select>

        {filters.view !== 'today' && <label
          className={cn(
            'inline-flex items-center gap-1.5 rounded border border-[rgba(13,26,45,0.08)] bg-white px-2 py-1 text-[12px] text-slate-600',
            chronologicalOnly ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
          )}
          title="只看相對熱度 ≥2×（廣告：投放 ≥21 天）"
        >
          <input
            type="checkbox"
            checked={chronologicalOnly ? false : filters.onlyHot}
            disabled={chronologicalOnly}
            onChange={(event) => onChange({ onlyHot: event.target.checked })}
            className="h-3.5 w-3.5 accent-teal-600"
          />
          <Flame size={12} className="text-rose-500" />
          只看爆款
        </label>}

        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[rgba(13,26,45,0.08)] bg-white px-2 py-1 text-[12px] text-slate-600">
          <input
            type="checkbox"
            checked={filters.onlyUnfavorited}
            onChange={(event) => onChange({ onlyUnfavorited: event.target.checked })}
            className="h-3.5 w-3.5 accent-teal-600"
          />
          只看未收藏
        </label>

        <Select
          value={filters.sort}
          onValueChange={(value) => onChange({ sort: value as HotspotSortKey })}
        >
          <SelectTrigger className={cn('ml-auto h-8 w-[150px] text-[12px]', !rankMode && 'opacity-70')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {sortKeys.map((key) => (
              <SelectItem key={key} value={key}>
                排序：{SORT_LABEL[key]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <p className="text-[12px] leading-relaxed text-muted-foreground">
        {viewHint(filters)}
        {rankMode ? ' 目前用熱榜排序（選了非綜合排序或特定平台）；切回全部平台＋綜合即回到出卡順序。' : ''}
      </p>
    </div>
  );
}
