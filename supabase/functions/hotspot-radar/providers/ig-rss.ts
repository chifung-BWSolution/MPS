import type { HotspotItemDraft, HotspotKind } from '../../../../src/lib/hotspotRadar.ts';
import {
  HOTSPOT_ACCOUNT_ITEMS,
  classifyInstagramMediaType,
} from '../../../../src/lib/hotspotRadar.ts';
import { HotspotProviderError, type HotspotProvider } from './types.ts';

/**
 * IG 帳號 → RSS（免費、免 key、免登入）
 *
 * 來源：公共 RSSHub 實例的 IG user 路由 `${base}/instagram/user/{handle}`
 * 限制：
 *   - 只有 user 路由可用；tag 路由需要 IG cookie（503），所以本 provider 只支援 account 類
 *   - RSS 沒有讚／留言 → engagement=0、relative_heat 由 persist 依樣本算（全 0 → NULL）
 *   - 圖片不一定在 RSS 內；沒有時退回 `https://www.instagram.com/p/{code}/media/?size=l`
 *
 * 已實測（2026-11-26）：be_hk 最新 0.5 天、_jessica.see_ 0.8 天、hkwatsons 1.0 天、
 * sephorahk 1.2 天。每次掃描只讀一次 feed，失敗由目標排程退避後重試。
 */

const DEFAULT_BASE = "https://rsshub.liumingye.cn";
const FEED_TIMEOUT_MS = 16_000;
const IG_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
function baseUrl(): string {
  return (Deno.env.get("HOTSPOT_IG_RSS_BASE") || DEFAULT_BASE).replace(/\/+$/, "");
}

/** CDATA / HTML entity 解碼 */
function decodeEntities(raw: string): string {
  return String(raw ?? "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, code: string) => {
      try {
        return String.fromCodePoint(Number(code));
      } catch {
        return "";
      }
    })
    .replace(/&amp;/g, "&");
}

interface ParsedPost {
  shortcode: string;
  url: string;
  caption: string;
  thumbnail: string | null;
  postedAt: string | null;
  hasRssImage: boolean;
}

function pickTag(itemXml: string, tag: string): string {
  const match = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i").exec(itemXml);
  return decodeEntities(match?.[1] ?? "").trim();
}

function parseFeed(xml: string, limit: number): ParsedPost[] {
  const posts: ParsedPost[] = [];
  const seen = new Set<string>();
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)];

  for (const match of items) {
    if (posts.length >= limit) break;
    const itemXml = match[1];
    const link = pickTag(itemXml, "link");
    const [, route, shortcode] = /https?:\/\/(?:www\.)?instagram\.com\/(p|reel|tv)\/([A-Za-z0-9_-]{5,})/i.exec(link) ?? [];
    if (!shortcode || seen.has(shortcode)) continue;
    seen.add(shortcode);

    const description = pickTag(itemXml, "description");
    const imageMatch = /<img[^>]+src="([^"]+)"/i.exec(description);
    const caption = description
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const pubDate = pickTag(itemXml, "pubDate");
    const parsedTime = pubDate ? Date.parse(pubDate) : Number.NaN;

    posts.push({
      shortcode,
      url: `https://www.instagram.com/${route.toLowerCase()}/${shortcode}/`,
      caption,
      // RSS 沒圖時退回升解像度端點（免登入，實測回 200 image/jpeg）
      thumbnail: imageMatch?.[1]?.trim() || `https://www.instagram.com/p/${shortcode}/media/?size=l`,
      postedAt: Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : null,
      hasRssImage: Boolean(imageMatch?.[1]),
    });
  }

  return posts;
}

async function fetchFeed(handle: string): Promise<string> {
  const url = `${baseUrl()}/instagram/user/${encodeURIComponent(handle)}`;
  try {
    const response = await fetch(url, {
      headers: {
        "user-agent": IG_USER_AGENT,
        accept: "application/rss+xml,application/xml,text/xml",
      },
      signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new HotspotProviderError(
        response.status === 429 ? "provider_rate_limited" : "provider_unavailable",
        `IG 帳號 @${handle} 的 RSS 回應 ${response.status}`,
        response.status === 429 ? 429 : 502,
      );
    }
    const xml = await response.text();
    if (/<rss\b/i.test(xml)) return xml;
    throw new HotspotProviderError("provider_unavailable", "IG 來源沒有返回 RSS");
  } catch (error) {
    if (error instanceof HotspotProviderError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new HotspotProviderError("provider_unavailable", `抓取 @${handle} RSS 失敗：${message}`);
  }
}

function toDraft(handle: string, post: ParsedPost): HotspotItemDraft {
  // RSS 內的 CDN 圖片 URL 被 HTML 轉義成 &amp;（簽名會失效 → 403）；
  // 而且 CDN 簽名會過期。因此縮圖一律用 IG 的穩定 media 端點（免登入、不需存檔）：
  //   https://www.instagram.com/p/{shortcode}/media/?size=m
  const cdnImage = post.thumbnail && !post.thumbnail.includes("/media/?size=")
    ? post.thumbnail.replace(/&amp;/g, "&")
    : null;

  return {
    platform: "instagram",
    source_kind: "account",
    external_id: post.shortcode,
    url: post.url,
    media_type: classifyInstagramMediaType({ permalink: post.url, thumbnailUrl: cdnImage }),
    caption: post.caption || null,
    thumbnail_url: `https://www.instagram.com/p/${post.shortcode}/media/?size=m`,
    author_handle: handle,
    author_name: null,
    author_followers: null,
    posted_at: post.postedAt,
    likes: 0,
    comments: 0,
    plays: null,
    ad_started_at: null,
    ad_active_days: null,
    ad_status: null,
    raw: {
      provider: "ig_rss",
      shortcode: post.shortcode,
      feed: `${baseUrl()}/instagram/user/${handle}`,
      has_rss_image: post.hasRssImage,
      // CDN 原始連結（可能過期，只作後備）
      cdn_image: cdnImage,
      // 明確標記：這個來源沒有讚／留言，前端不可用互動門檻篩走
      engagement_available: false,
      media_type_signal: "rss",
    },
  };
}

export function createIgRssProvider(): HotspotProvider {
  return {
    name: "ig_rss",
    // 免費 RSS 渠道可並行；4 路避免同時打爆實例又被限流
    maxConcurrency: 4,

    supports(kind: HotspotKind): boolean {
      // RSSHub 的 IG tag 路由需要 cookie → 免費模式下只支援帳號
      return kind === "account";
    },

    async fetchAccount(handle: string, limit: number): Promise<HotspotItemDraft[]> {
      const effectiveLimit = Math.min(limit > 0 ? limit : HOTSPOT_ACCOUNT_ITEMS, 50);
      const xml = await fetchFeed(handle);
      const posts = parseFeed(xml, effectiveLimit);
      if (posts.length === 0) {
        throw new HotspotProviderError("provider_unavailable", `IG @${handle} 的 RSS 沒有可讀貼文`);
      }
      return posts.map((post) => toDraft(handle, post));
    },

    async fetchHashtag(): Promise<HotspotItemDraft[]> {
      throw new HotspotProviderError(
        "provider_unavailable",
        "IG RSS 渠道不支援 Hashtag（RSSHub tag 路由需要 IG cookie）",
        502,
        true,
      );
    },

    async fetchAds(): Promise<HotspotItemDraft[]> {
      throw new HotspotProviderError(
        "provider_unavailable",
        "IG RSS 渠道不支援廣告（廣告需 FB 廣告庫）",
        502,
        true,
      );
    },

    unitPricePer1000(): number {
      // 免費渠道，不計費
      return 0;
    },
  };
}
