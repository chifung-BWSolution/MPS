import type { MediaManifest, MediaSlot } from './contentDomains.ts';

/** 社媒自動營運生圖在本地素材庫的保留時間。 */
export const SOCIAL_ASSET_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const PUBLISHED_SITE_ARTICLE_STATUSES = ['published', 'manual_done'] as const;

export function isPublishedSiteArticleStatus(status: string | null | undefined): boolean {
  return (PUBLISHED_SITE_ARTICLE_STATUSES as readonly string[]).includes(status || '');
}

/**
 * 是否可以清掉這一筆本地素材。
 * 只處理社媒生圖路徑 social/。已發佈站點文章仍引用的、以及手動上傳，都留下。
 */
export function isPurgeableSocialAsset(input: {
  storagePath: string | null | undefined;
  source?: string | null;
  createdAt: string | null | undefined;
  now: number;
  referencedByPublishedArticle: boolean;
}): boolean {
  const path = (input.storagePath || '').trim();
  if (!path.startsWith('social/')) return false;
  if (input.source === 'upload') return false;
  if (input.referencedByPublishedArticle) return false;
  const created = Date.parse(input.createdAt || '');
  if (!Number.isFinite(created)) return false;
  return input.now - created >= SOCIAL_ASSET_TTL_MS;
}

export function detachAssetFromMarkdown(markdown: string, assetId: string): string {
  if (!markdown || !assetId) return markdown || '';
  const escaped = assetId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return markdown
    .replace(new RegExp(`!\\[[^\\]]*\\]\\(mps-asset:[^)\\s]+:${escaped}\\)\\n?`, 'g'), '')
    .replace(/\n{3,}/g, '\n\n');
}

export function detachAssetFromManifest(manifest: MediaManifest, assetId: string): MediaManifest {
  return {
    slots: manifest.slots.map((slot) => (
      slot.asset_id === assetId
        ? { ...slot, asset_id: null, status: 'empty' as MediaSlot['status'], error: null, signed_url: null }
        : slot
    )),
  };
}

export function publishedArticleReferencesAsset(input: {
  status: string | null | undefined;
  coverAssetId: string | null | undefined;
  imageAssetIds: readonly string[] | null | undefined;
  assetId: string;
}): boolean {
  if (!isPublishedSiteArticleStatus(input.status)) return false;
  if (input.coverAssetId === input.assetId) return true;
  return (input.imageAssetIds ?? []).includes(input.assetId);
}
