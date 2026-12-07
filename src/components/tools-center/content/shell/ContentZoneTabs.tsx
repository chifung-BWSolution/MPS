import {
  ZONE_DESCRIPTION,
  ZONE_LABEL,
} from '@/lib/contentNavigation.ts';
import type { ContentZone } from '@/lib/contentTypes.ts';
import { FeatureTabs, type FeatureTabItem } from '../../FeatureTabs';

export interface ContentZoneTabsProps {
  zone: ContentZone;
  onChange: (zone: ContentZone) => void;
  /** 待處理數量（可選，顯示在 tab 上） */
  counts?: Partial<Record<ContentZone, number>>;
  className?: string;
}

/**
 * @deprecated 雙區切換已從社媒自動化營運移除。保留檔案只為避免舊引用在合併期間直接消失。
 * 新殼層使用 SocialSubNav 的六格菜單。
 */
export function ContentZoneTabs({ zone, onChange, counts, className }: ContentZoneTabsProps) {
  const zones: ContentZone[] = ['social', 'seo'];
  const items: FeatureTabItem<ContentZone>[] = zones.map((item) => ({
    id: item,
    label: ZONE_LABEL[item],
    dot: true,
    badge: counts?.[item],
    title: ZONE_DESCRIPTION[item],
  }));

  return (
    <FeatureTabs
      items={items}
      value={zone}
      onChange={onChange}
      ariaLabel="內容自動化分區"
      className={className}
    />
  );
}
